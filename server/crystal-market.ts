// The crystal market at the crystal merchant (rules: docs/systems/crystal-economy.md, settings, types and chart
// numbers: src/shared/crystalMarket.ts). Players trade sellable crystals for gold with buy and sell orders.
//
// Orders live only in the database. A sell order holds its crystals (taken off the account when placed), a buy order
// holds price × quantity gold (taken off the character). Every match is made in one transaction with the acting
// character's save, so crystals and gold can't end up in two places or nowhere. Gold owed to someone who isn't acting
// (a resting sell order that matched, a buy order cancelled or out of time) waits in the claim box: an offline
// character is never written to. Crystals go straight to the account, online or not.
import type { CrystalOrderDbRow, CrystalTradeDbRow, Db } from './db';
import type { MarketActor } from './market';
import { currentBalance } from '../src/shared/balance';
import { CURRENCY } from '../src/shared/cashShop';
import {
  candleFrom, CMK_QTY_MAX, crystalCandles, crystalTax,
  type CrystalCandle, type CrystalInterval, type CrystalOrder, type CrystalQuote, type CrystalReply, type CrystalSide, type CrystalStats, type CrystalView,
} from '../src/shared/crystalMarket';

/** What matched of resting orders, for one owner (to tell them). */
export interface CrystalNote { text: string; sub: string }

export interface CrystalOutcome {
  reply: CrystalReply;
  /** Accounts whose crystal balance changed. */
  crystalsChanged?: number[];
  /** Accounts whose resting orders just matched. */
  filled?: number[];
  /** Accounts whose claim box changed. */
  boxChanged?: number[];
}

/** An order ended because its time was up. `qty` = what was still unmatched. */
export interface CrystalExpired { account: number; side: CrystalSide; qty: number; price: number }

const GUEST_MSG = 'Guest ใช้ตลาดคริสตัลไม่ได้ — สมัครสมาชิกก่อน (ตัวละครนี้จะย้ายไปอยู่ในบัญชีใหม่)';
const FAR_MSG = 'ต้องยืนใกล้พ่อค้าคริสตัลก่อน';
const CLOSED_MSG = 'ตลาดคริสตัลยังไม่เปิด';
const OWN_MSG = 'คำสั่งนี้จะจับคู่กับคำสั่งของคุณเอง — ยกเลิกคำสั่งเดิมก่อน';
const MOVED_MSG = 'ราคาเปลี่ยนแล้ว ลองอีกครั้ง';
const NONE_MSG: Record<CrystalSide, string> = { buy: 'ตอนนี้ยังไม่มีคนตั้งราคาขาย', sell: 'ตอนนี้ยังไม่มีคนตั้งราคาซื้อ' };
/** How long the chart and the 24-hour numbers are kept before working them out again (a new match clears them). */
const CHART_CACHE_MS = 5000;

const fail = (msg: string): CrystalOutcome => ({ reply: { ok: false, msg } });
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const isSide = (v: unknown): v is CrystalSide => v === 'buy' || v === 'sell';
const other = (s: CrystalSide): CrystalSide => (s === 'buy' ? 'sell' : 'buy');
const fmt = (n: number) => n.toLocaleString('en-US');

/** Thrown inside a transaction to roll it back with a reason for the player. */
class Refused extends Error {}

/** One step of matching: `n` crystals against a resting order, at its price. */
interface Step { order: CrystalOrderDbRow; n: number; gold: number; tax: number }

export class CrystalMarket {
  private readonly cache = new Map<CrystalInterval, { at: number; stats: CrystalStats; candles: CrystalCandle[] }>();

  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  /** One request; every value from the browser is checked here. */
  handle(a: MarketActor, call: unknown): CrystalOutcome {
    if (!call || typeof call !== 'object') return fail('คำสั่งไม่ถูกต้อง');
    const c = call as { op?: unknown; side?: unknown; qty?: unknown; price?: unknown; gold?: unknown; id?: unknown; iv?: unknown };
    // Looking is fine for guests; trading is not.
    if (a.guest && c.op !== 'view') return fail(GUEST_MSG);
    if (!a.sim.near(a.player, 'crystal')) return fail(FAR_MSG);
    const iv: CrystalInterval = c.iv === 'd' ? 'd' : 'h';
    switch (c.op) {
      case 'view': return { reply: { ok: true, view: this.view(a.accountId, iv) } };
      case 'place': return this.place(a, c.side, c.price, c.qty, iv);
      case 'quote': return this.quote(a, c.side, c.qty);
      case 'instant': return this.instant(a, c.side, c.qty, c.gold, iv);
      case 'cancel': return this.cancel(a, c.id, iv);
      case 'claim': return this.claim(a, c.id, iv);
      default: return fail('คำสั่งไม่ถูกต้อง');
    }
  }

  view(accountId: number, iv: CrystalInterval): CrystalView {
    const cfg = currentBalance().crystalMarket;
    const now = this.now();
    const { stats, candles } = this.chart(iv);
    return {
      bids: this.db.crystalLevels('buy', now, cfg.depth),
      asks: this.db.crystalLevels('sell', now, cfg.depth),
      stats,
      interval: iv,
      candles: cfg.chart ? candles : [],
      mine: this.db.crystalOrdersOf(accountId).map((o): CrystalOrder => ({
        id: o.id, side: o.side, price: o.price, qty: o.qty, left: o.qty_left, createdAt: o.created_at, expiresAt: o.expires_at,
      })),
      box: this.db.crystalBox(accountId).map((r) => ({ id: r.id, kind: r.kind, qty: r.qty, price: r.price, gold: r.gold, tax: r.tax, at: r.at })),
    };
  }

  private chart(iv: CrystalInterval): { stats: CrystalStats; candles: CrystalCandle[] } {
    const now = this.now();
    const hit = this.cache.get(iv);
    if (hit && now >= hit.at && now - hit.at < CHART_CACHE_MS) return hit;
    const day = now - 86_400_000;
    const last = this.db.crystalLastPrice();
    const before = this.db.crystalLastPrice(day);
    const stats: CrystalStats = {
      last, ...this.db.crystalRange(day),
      change: last !== null && before !== null ? Math.round(((last - before) / before) * 1000) / 10 : null,
    };
    const from = candleFrom(now, iv);
    const out = { at: now, stats, candles: crystalCandles(this.db.crystalPrints(from), this.db.crystalLastPrice(from), now, iv) };
    this.cache.set(iv, out);
    return out;
  }

  /** Why this character may not send an order now, or null. */
  private blocked(a: MarketActor): string | null {
    const cfg = currentBalance().crystalMarket;
    if (!cfg.on) return CLOSED_MSG;
    if (a.player.level < cfg.minLevel) return `ต้องเลเวล ${cfg.minLevel} ขึ้นไปจึงใช้ตลาดคริสตัลได้`;
    return null;
  }

  /**
   * What an order of `side` for `qty` would match now at `limit` or better (null = any price): the steps in order.
   * `own` = matching would reach one of the account's own orders.
   */
  private plan(accountId: number, side: CrystalSide, qty: number, limit: number | null): { steps: Step[]; filled: number; gold: number; tax: number; own: boolean } {
    const pct = currentBalance().crystalMarket.taxPct;
    const steps: Step[] = [];
    let filled = 0;
    let gold = 0;
    let tax = 0;
    for (const order of this.db.crystalMatchable(other(side), limit, this.now())) {
      if (filled >= qty) break;
      if (order.account_id === accountId) return { steps, filled, gold, tax, own: true };
      const n = Math.min(qty - filled, order.qty_left);
      const g = n * order.price;
      const t = crystalTax(g, pct);
      steps.push({ order, n, gold: g, tax: t });
      filled += n;
      gold += g;
      tax += t;
    }
    return { steps, filled, gold, tax, own: false };
  }

  /**
   * Makes the planned matches (inside the caller's transaction): the resting order shrinks, the crystals go to the
   * buyer's account, the match is recorded, and a resting seller's gold goes to their claim box. The acting
   * character's gold is the caller's to move.
   */
  private match(accountId: number, side: CrystalSide, steps: readonly Step[], now: number): void {
    for (const s of steps) {
      // The WHERE still checks the order is open with that many left.
      if (!this.db.crystalOrderTake(s.order.id, s.n, now)) throw new Refused(MOVED_MSG);
      const buyer = side === 'buy' ? accountId : s.order.account_id;
      const seller = side === 'sell' ? accountId : s.order.account_id;
      this.db.crystalTradeInsert({ buyAccount: buyer, sellAccount: seller, price: s.order.price, qty: s.n, tax: s.tax, taker: side, at: now });
      if (this.db.crystalsAdd(buyer, s.n) === null) throw new Error('crystal market: buyer account missing');
      if (side === 'buy') this.db.crystalPayoutInsert({ accountId: seller, kind: 'sale', qty: s.n, price: s.order.price, gold: s.gold, tax: s.tax, at: now });
    }
  }

  /** What the outcome of a set of matches tells the server to refresh. */
  private after(accountId: number, side: CrystalSide, steps: readonly Step[]): Pick<CrystalOutcome, 'crystalsChanged' | 'filled' | 'boxChanged'> {
    if (steps.length) this.cache.clear();
    const makers = [...new Set(steps.map((s) => s.order.account_id))];
    return side === 'buy'
      ? { crystalsChanged: [accountId], filled: makers, boxChanged: makers }
      : { crystalsChanged: [accountId, ...makers], filled: makers };
  }

  /** Runs `fn` in a transaction with the character's gold moved by `gold` and saved; any failure puts it all back. */
  private commit(a: MarketActor, gold: number, fn: () => void): string | null {
    const p = a.player;
    p.gold += gold;
    try {
      this.db.transaction(() => {
        fn();
        this.write(a);
      });
    } catch (e) {
      p.gold -= gold;
      if (e instanceof Refused) return e.message;
      console.error('[crystal-market] failed', e);
      return 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง';
    }
    a.sim.inventoryChanged(p);
    return null;
  }

  /** A price order: matches what it can at once (at the resting orders' prices), the rest waits on the board. */
  private place(a: MarketActor, side: unknown, price: unknown, qty: unknown, iv: CrystalInterval): CrystalOutcome {
    const no = this.blocked(a);
    if (no) return fail(no);
    const cfg = currentBalance().crystalMarket;
    if (!isSide(side)) return fail('คำสั่งไม่ถูกต้อง');
    if (!isInt(qty, cfg.minLot, CMK_QTY_MAX)) return fail(`คำสั่งตั้งราคาต้องอย่างน้อย ${fmt(cfg.minLot)} เม็ด`);
    if (!isInt(price, cfg.priceMin, cfg.priceMax)) return fail(`ราคาต่อเม็ดต้องอยู่ระหว่าง ${fmt(cfg.priceMin)} – ${fmt(cfg.priceMax)} G`);
    const mine = this.db.crystalOrdersOf(a.accountId);
    if (mine.length >= cfg.slots) return fail(`มีคำสั่งค้างได้สูงสุด ${cfg.slots} รายการต่อบัญชี`);
    const now = this.now();
    // An own order on the other side at a price this one reaches (even behind others): refused, the board stays uncrossed.
    if (mine.some((o) => o.side !== side && o.expires_at > now && (side === 'buy' ? o.price <= price : o.price >= price))) return fail(OWN_MSG);
    const total = price * qty;
    if (side === 'buy' && a.player.gold < total) return fail(`ทองไม่พอ (ต้องใช้ ${fmt(total)} G)`);
    if (side === 'sell' && this.db.crystals(a.accountId) < qty) return fail(`${CURRENCY}ที่ขายได้ไม่พอ`);
    const plan = this.plan(a.accountId, side, qty, price);
    const left = qty - plan.filled;
    // Buying holds price × quantity and gets back the difference on what matched cheaper; selling is paid at once.
    const gold = side === 'buy' ? -(plan.gold + left * price) : plan.gold - plan.tax;
    const err = this.commit(a, gold, () => {
      if (side === 'sell' && !this.db.crystalsTakeSellable(a.accountId, qty)) throw new Refused(`${CURRENCY}ที่ขายได้ไม่พอ`);
      this.match(a.accountId, side, plan.steps, now);
      if (left > 0) this.db.crystalOrderInsert({ accountId: a.accountId, side, price, qty, left, at: now, expiresAt: now + cfg.hours * 3_600_000 });
    });
    if (err) return fail(err);
    const got = plan.gold - plan.tax;
    const msg = !plan.filled
      ? side === 'buy' ? `ตั้งราคาซื้อ ${fmt(qty)} เม็ด เม็ดละ ${fmt(price)} G แล้ว` : `ตั้งราคาขาย ${fmt(qty)} เม็ด เม็ดละ ${fmt(price)} G แล้ว`
      : side === 'buy'
        ? left > 0 ? `ซื้อได้ทันที ${fmt(plan.filled)} เม็ด จ่าย ${fmt(plan.gold)} G · รออีก ${fmt(left)} เม็ด` : `ซื้อได้ทันที ${fmt(plan.filled)} เม็ด จ่าย ${fmt(plan.gold)} G`
        : left > 0 ? `ขายได้ทันที ${fmt(plan.filled)} เม็ด ได้ ${fmt(got)} G · รออีก ${fmt(left)} เม็ด` : `ขายได้ทันที ${fmt(plan.filled)} เม็ด ได้ ${fmt(got)} G`;
    const done = this.after(a.accountId, side, plan.steps);
    // Placing a sell order takes crystals even when nothing matched.
    if (side === 'sell' && !plan.steps.length) done.crystalsChanged = [a.accountId];
    return { reply: { ok: true, msg, view: this.view(a.accountId, iv) }, ...done };
  }

  /** The plan for buying / selling at once, or why it can't be. */
  private atOnce(a: MarketActor, side: unknown, qty: unknown): { side: CrystalSide; plan: ReturnType<CrystalMarket['plan']> } | string {
    const no = this.blocked(a);
    if (no) return no;
    if (!currentBalance().crystalMarket.instant) return 'ตอนนี้ปิดการซื้อขายทันที';
    if (!isSide(side)) return 'คำสั่งไม่ถูกต้อง';
    if (!isInt(qty, 1, CMK_QTY_MAX)) return 'จำนวนไม่ถูกต้อง';
    if (side === 'sell' && this.db.crystals(a.accountId) < qty) return `${CURRENCY}ที่ขายได้ไม่พอ`;
    const plan = this.plan(a.accountId, side, qty, null);
    if (plan.own) return OWN_MSG;
    if (!plan.filled) return NONE_MSG[side];
    return { side, plan };
  }

  private quote(a: MarketActor, side: unknown, qty: unknown): CrystalOutcome {
    const x = this.atOnce(a, side, qty);
    if (typeof x === 'string') return fail(x);
    const quote: CrystalQuote = { side: x.side, want: qty as number, qty: x.plan.filled, gold: x.plan.gold, tax: x.side === 'sell' ? x.plan.tax : 0 };
    return { reply: { ok: true, quote } };
  }

  /** Buys / sells exactly `qty` at once, only if it is no worse than the `gold` the player confirmed. */
  private instant(a: MarketActor, side: unknown, qty: unknown, gold: unknown, iv: CrystalInterval): CrystalOutcome {
    const x = this.atOnce(a, side, qty);
    if (typeof x === 'string') return fail(x);
    if (!isInt(gold, 0, Number.MAX_SAFE_INTEGER)) return fail('คำสั่งไม่ถูกต้อง');
    const { plan } = x;
    if (plan.filled !== qty || (x.side === 'buy' ? plan.gold > gold : plan.gold < gold)) return fail(MOVED_MSG);
    if (x.side === 'buy' && a.player.gold < plan.gold) return fail(`ทองไม่พอ (ต้องใช้ ${fmt(plan.gold)} G)`);
    const now = this.now();
    const err = this.commit(a, x.side === 'buy' ? -plan.gold : plan.gold - plan.tax, () => {
      if (x.side === 'sell' && !this.db.crystalsTakeSellable(a.accountId, plan.filled)) throw new Refused(`${CURRENCY}ที่ขายได้ไม่พอ`);
      this.match(a.accountId, x.side, plan.steps, now);
    });
    if (err) return fail(err);
    const msg = x.side === 'buy'
      ? `ซื้อได้ทันที ${fmt(plan.filled)} เม็ด จ่าย ${fmt(plan.gold)} G`
      : `ขายได้ทันที ${fmt(plan.filled)} เม็ด ได้ ${fmt(plan.gold - plan.tax)} G`;
    return { reply: { ok: true, msg, view: this.view(a.accountId, iv) }, ...this.after(a.accountId, x.side, plan.steps) };
  }

  /** Ends one open order and gives back what it holds (inside a transaction). False = it was no longer open. */
  private release(o: CrystalOrderDbRow, now: number): boolean {
    if (!this.db.crystalOrderEnd(o.id, o.account_id)) return false;
    if (o.side === 'sell') {
      if (this.db.crystalsAdd(o.account_id, o.qty_left) === null) throw new Error('crystal market: seller account missing');
    } else {
      this.db.crystalPayoutInsert({ accountId: o.account_id, kind: 'refund', qty: o.qty_left, price: o.price, gold: o.qty_left * o.price, tax: 0, at: now });
    }
    return true;
  }

  private cancel(a: MarketActor, id: unknown, iv: CrystalInterval): CrystalOutcome {
    if (!isInt(id, 1, Number.MAX_SAFE_INTEGER)) return fail('ไม่พบคำสั่งนี้');
    let order: CrystalOrderDbRow | undefined;
    try {
      this.db.transaction(() => {
        order = this.db.crystalOrderGet(id);
        if (!order || order.account_id !== a.accountId || !this.release(order, this.now())) throw new Refused('ยกเลิกไม่ได้ — จับคู่ครบหรือหมดเวลาแล้ว');
      });
    } catch (e) {
      if (e instanceof Refused) return fail(e.message);
      throw e;
    }
    const sell = order!.side === 'sell';
    const msg = sell
      ? `ยกเลิกคำสั่งขายแล้ว — คืน ${fmt(order!.qty_left)} เม็ดเข้าบัญชี`
      : `ยกเลิกคำสั่งซื้อแล้ว — ทอง ${fmt(order!.qty_left * order!.price)} G อยู่ในกล่องรับเงิน`;
    return {
      reply: { ok: true, msg, view: this.view(a.accountId, iv) },
      ...(sell ? { crystalsChanged: [a.accountId] } : { boxChanged: [a.accountId] }),
    };
  }

  /** Collects one claim box row, or (id -1) all of them, into this character's gold. */
  private claim(a: MarketActor, id: unknown, iv: CrystalInterval): CrystalOutcome {
    if (!isInt(id, -1, Number.MAX_SAFE_INTEGER)) return fail('ไม่พบรายการนี้');
    const rows = this.db.crystalBox(a.accountId).filter((r) => id === -1 || r.id === id);
    if (!rows.length) return fail('ไม่มีทองรอรับ');
    const gold = rows.reduce((n, r) => n + r.gold - r.tax, 0);
    const now = this.now();
    const err = this.commit(a, gold, () => {
      for (const r of rows) if (!this.db.crystalPayoutClaim(r.id, a.accountId, now)) throw new Refused('รับไปแล้ว');
    });
    if (err) return fail(err);
    return { reply: { ok: true, msg: `รับเงิน ${fmt(gold)} G`, view: this.view(a.accountId, iv) }, boxChanged: [a.accountId] };
  }

  /** Saves the character (with its account's stash, as a normal save does) inside the current transaction. */
  private write(a: MarketActor): void {
    this.db.writeCharacterAndStash(a.charId, a.player.toData(), a.accountId, a.player.stash);
  }

  /** Ends orders whose time is up and gives back what they held (one transaction each). */
  expire(): CrystalExpired[] {
    const now = this.now();
    const out: CrystalExpired[] = [];
    for (const o of this.db.crystalOrdersDue(now)) {
      this.db.transaction(() => {
        if (this.release(o, now)) out.push({ account: o.account_id, side: o.side, qty: o.qty_left, price: o.price });
      });
    }
    return out;
  }

  /** What matched of the account's resting orders since it was last told, in one line each way; marked as told. */
  tell(accountId: number, away = false): CrystalNote[] {
    const rows = this.db.crystalUntold(accountId);
    if (!rows.length) return [];
    this.db.crystalSetTold(rows.map((r) => r.id), this.now());
    const sum = (list: CrystalTradeDbRow[], f: (r: CrystalTradeDbRow) => number) => list.reduce((n, r) => n + f(r), 0);
    const sold = rows.filter((r) => r.taker === 'buy');
    const bought = rows.filter((r) => r.taker === 'sell');
    const out: CrystalNote[] = [];
    if (sold.length) {
      const n = fmt(sum(sold, (r) => r.qty));
      const g = fmt(sum(sold, (r) => r.price * r.qty - r.tax));
      out.push({ text: away ? `💎 ตลาดคริสตัล: ระหว่างที่ไม่อยู่ ขายได้ ${n} เม็ด ได้ ${g} G` : `💎 ขายได้ ${n} เม็ด ได้ ${g} G`, sub: 'รับเงินที่พ่อค้าคริสตัล' });
    }
    if (bought.length) {
      const n = fmt(sum(bought, (r) => r.qty));
      const g = fmt(sum(bought, (r) => r.price * r.qty));
      out.push({ text: away ? `💎 ตลาดคริสตัล: ระหว่างที่ไม่อยู่ ซื้อได้ ${n} เม็ด จ่าย ${g} G` : `💎 ซื้อได้ ${n} เม็ด จ่าย ${g} G`, sub: 'คริสตัลเข้าบัญชีแล้ว' });
    }
    return out;
  }

  boxCount(accountId: number): number {
    return this.db.crystalBoxCount(accountId);
  }
}
