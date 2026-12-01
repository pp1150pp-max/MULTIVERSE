// The crystal market at the crystal merchant (rules: docs/systems/crystal-economy.md, settings and types:
// src/shared/crystalMarket.ts). Players sell sellable crystals to each other for gold.
//
// Listings live only in the database. The crystals come off the seller's account when listing; every move of
// crystals or gold writes in one transaction (with the character's save when gold moves), so a crash can't leave
// them in two places or nowhere. Gold from a sale waits in the seller's claim box; crystals that don't sell
// (cancelled, time up) go straight back to the account, online or not.
import type { CrystalListingDbRow, CrystalSaleDbRow, Db } from './db';
import type { MarketActor } from './market';
import { currentBalance } from '../src/shared/balance';
import { CURRENCY } from '../src/shared/cashShop';
import { CMK_PAGE, CMK_QTY_MAX, crystalTax, type CrystalReply, type CrystalRow, type CrystalView } from '../src/shared/crystalMarket';

export interface CrystalOutcome {
  reply: CrystalReply;
  /** Accounts whose crystal balance changed. */
  crystalsChanged?: number[];
  /** A sale that just happened (to tell its seller). */
  sold?: CrystalSaleDbRow;
  /** Accounts whose claim box changed. */
  boxChanged?: number[];
}

/** A listing ended because its time was up. */
export interface CrystalExpired { account: number; qty: number }

const GUEST_MSG = `Guest ใช้ตลาดคริสตัลไม่ได้ — สมัครสมาชิกก่อน (ตัวละครนี้จะย้ายไปอยู่ในบัญชีใหม่)`;
const FAR_MSG = 'ต้องยืนใกล้พ่อค้าคริสตัลก่อน';
const CLOSED_MSG = 'ตลาดคริสตัลยังไม่เปิด';

const fail = (msg: string): CrystalOutcome => ({ reply: { ok: false, msg } });
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const fmt = (n: number) => n.toLocaleString('en-US');

/** Thrown inside a transaction to roll it back with a reason for the player. */
class Refused extends Error {}

export class CrystalMarket {
  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  /** One request; every value from the browser is checked here. */
  handle(a: MarketActor, call: unknown): CrystalOutcome {
    if (!call || typeof call !== 'object') return fail('คำสั่งไม่ถูกต้อง');
    const c = call as { op?: unknown; qty?: unknown; unit?: unknown; id?: unknown; page?: unknown };
    // Browsing is fine for guests; trading is not.
    if (a.guest && c.op !== 'list') return fail(GUEST_MSG);
    if (!a.sim.near(a.player, 'crystal')) return fail(FAR_MSG);
    const page = isInt(c.page, 0, 100_000) ? c.page : 0;
    switch (c.op) {
      case 'list': return { reply: { ok: true, view: this.view(a.accountId, page) } };
      case 'sell': return this.sell(a, c.qty, c.unit, page);
      case 'buy': return this.buy(a, c.id, c.qty, c.unit, page);
      case 'cancel': return this.cancel(a, c.id, page);
      case 'claim': return this.claim(a, c.id, page);
      default: return fail('คำสั่งไม่ถูกต้อง');
    }
  }

  view(accountId: number, page: number): CrystalView {
    const row = (r: CrystalListingDbRow): CrystalRow => ({
      id: r.id, seller: r.seller_name, qty: r.qty_left, unit: r.unit_price, createdAt: r.created_at, expiresAt: r.expires_at,
      ...(r.seller_account === accountId ? { mine: true } : {}),
    });
    const found = this.db.crystalListings(this.now(), page, CMK_PAGE);
    return {
      rows: found.rows.map(row), total: found.total, page,
      mine: this.db.crystalListingsOf(accountId).map(row),
      box: this.db.crystalBox(accountId).map((s) => ({ id: s.id, buyer: s.buyer_name, qty: s.qty, unit: s.unit_price, gold: s.gold, tax: s.tax, at: s.at })),
    };
  }

  /** Why this character may not list or buy now, or null. */
  private blocked(a: MarketActor): string | null {
    const cfg = currentBalance().crystalMarket;
    if (!cfg.on) return CLOSED_MSG;
    if (a.player.level < cfg.minLevel) return `ต้องเลเวล ${cfg.minLevel} ขึ้นไปจึงใช้ตลาดคริสตัลได้`;
    return null;
  }

  private sell(a: MarketActor, qty: unknown, unit: unknown, page: number): CrystalOutcome {
    const no = this.blocked(a);
    if (no) return fail(no);
    const cfg = currentBalance().crystalMarket;
    if (!isInt(qty, cfg.minLot, CMK_QTY_MAX)) return fail(`ลงขายได้ครั้งละอย่างน้อย ${fmt(cfg.minLot)} เม็ด`);
    if (!isInt(unit, cfg.priceMin, cfg.priceMax)) return fail(`ราคาต่อเม็ดต้องอยู่ระหว่าง ${fmt(cfg.priceMin)} – ${fmt(cfg.priceMax)} G`);
    const now = this.now();
    try {
      this.db.transaction(() => {
        if (this.db.crystalListingsOf(a.accountId).length >= cfg.slots) throw new Refused(`ลงขายได้พร้อมกันสูงสุด ${cfg.slots} รายการต่อบัญชี`);
        if (!this.db.crystalsTakeSellable(a.accountId, qty)) throw new Refused(`${CURRENCY}ที่ขายได้ไม่พอ`);
        this.db.crystalListingInsert({ sellerAccount: a.accountId, sellerName: a.player.name, qty, unit, at: now, expiresAt: now + cfg.hours * 3_600_000 });
      });
    } catch (e) {
      if (e instanceof Refused) return fail(e.message);
      throw e;
    }
    return {
      reply: { ok: true, msg: `ลงขาย ${fmt(qty)} เม็ด เม็ดละ ${fmt(unit)} G แล้ว`, view: this.view(a.accountId, page) },
      crystalsChanged: [a.accountId],
    };
  }

  private buy(a: MarketActor, id: unknown, qty: unknown, unit: unknown, page: number): CrystalOutcome {
    const no = this.blocked(a);
    if (no) return fail(no);
    if (!isInt(id, 1, Number.MAX_SAFE_INTEGER)) return fail('ไม่พบรายการนี้');
    const now = this.now();
    const r = this.db.crystalListingGet(id);
    if (!r || r.status !== 'active' || r.expires_at <= now) return fail('รายการนี้ขายหมดแล้ว หรือหมดเวลาแล้ว');
    if (r.seller_account === a.accountId) return fail('ซื้อของที่บัญชีตัวเองลงขายไม่ได้');
    if (!isInt(qty, 1, CMK_QTY_MAX)) return fail('จำนวนไม่ถูกต้อง');
    if (qty > r.qty_left) return fail(`เหลือแค่ ${fmt(r.qty_left)} เม็ด`);
    if (unit !== r.unit_price) return fail('ราคาเปลี่ยนแล้ว เปิดดูใหม่อีกครั้ง');
    const p = a.player;
    const cost = qty * r.unit_price;
    if (p.gold < cost) return fail(`ทองไม่พอ (ต้องใช้ ${fmt(cost)} G)`);
    const tax = crystalTax(cost, currentBalance().crystalMarket.taxPct);
    let saleId = 0;
    p.gold -= cost;
    try {
      this.db.transaction(() => {
        // The WHERE still checks the listing is up, at that price, with enough left.
        if (!this.db.crystalListingTake(r.id, qty, r.unit_price, now)) throw new Refused('รายการนี้เพิ่งมีคนซื้อไป');
        saleId = this.db.crystalSaleInsert({
          listingId: r.id, sellerAccount: r.seller_account, buyerAccount: a.accountId, buyerName: p.name, qty, unit: r.unit_price, gold: cost, tax, at: now,
        });
        if (this.db.crystalsAdd(a.accountId, qty) === null) throw new Error('crystal market: buyer account missing');
        this.write(a);
      });
    } catch (e) {
      p.gold += cost;
      if (e instanceof Refused) return fail(e.message);
      console.error('[crystal-market] buying failed', e);
      return fail('ซื้อไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
    a.sim.inventoryChanged(p);
    const sold = this.db.crystalBox(r.seller_account).find((s) => s.id === saleId);
    return {
      reply: { ok: true, msg: `ซื้อ ${fmt(qty)} เม็ด จ่าย ${fmt(cost)} G แล้ว`, view: this.view(a.accountId, page) },
      crystalsChanged: [a.accountId],
      sold,
      boxChanged: [r.seller_account],
    };
  }

  private cancel(a: MarketActor, id: unknown, page: number): CrystalOutcome {
    if (!isInt(id, 1, Number.MAX_SAFE_INTEGER)) return fail('ไม่พบรายการนี้');
    let back = 0;
    try {
      this.db.transaction(() => {
        const r = this.db.crystalListingGet(id);
        if (!r || !this.db.crystalListingEnd(id, a.accountId)) throw new Refused('ยกเลิกไม่ได้ — ขายหมดหรือหมดเวลาแล้ว');
        back = r.qty_left;
        if (this.db.crystalsAdd(a.accountId, back) === null) throw new Error('crystal market: seller account missing');
      });
    } catch (e) {
      if (e instanceof Refused) return fail(e.message);
      throw e;
    }
    return {
      reply: { ok: true, msg: `ยกเลิกการขายแล้ว — คืน ${fmt(back)} เม็ดเข้าบัญชี`, view: this.view(a.accountId, page) },
      crystalsChanged: [a.accountId],
    };
  }

  /** Collects one claim box row, or (id -1) all of them, into this character's gold. */
  private claim(a: MarketActor, id: unknown, page: number): CrystalOutcome {
    if (!isInt(id, -1, Number.MAX_SAFE_INTEGER)) return fail('ไม่พบรายการนี้');
    const rows = this.db.crystalBox(a.accountId).filter((s) => id === -1 || s.id === id);
    if (!rows.length) return fail('ไม่มีทองรอรับ');
    const p = a.player;
    const gold = rows.reduce((n, s) => n + s.gold - s.tax, 0);
    const now = this.now();
    p.gold += gold;
    try {
      this.db.transaction(() => {
        for (const s of rows) if (!this.db.crystalSaleClaim(s.id, a.accountId, now)) throw new Refused('รับไปแล้ว');
        this.write(a);
      });
    } catch (e) {
      p.gold -= gold;
      if (!(e instanceof Refused)) console.error('[crystal-market] claiming failed', e);
      return fail('รับทองไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
    a.sim.inventoryChanged(p);
    return { reply: { ok: true, msg: `รับเงิน ${fmt(gold)} G`, view: this.view(a.accountId, page) }, boxChanged: [a.accountId] };
  }

  /** Saves the character (with its account's stash, as a normal save does) inside the current transaction. */
  private write(a: MarketActor): void {
    this.db.writeCharacterAndStash(a.charId, a.player.toData(), a.accountId, a.player.stash);
  }

  /** Ends listings whose time is up and gives their crystals back (one transaction each). */
  expire(): CrystalExpired[] {
    const out: CrystalExpired[] = [];
    for (const r of this.db.crystalListingsDue(this.now())) {
      this.db.transaction(() => {
        if (!this.db.crystalListingEnd(r.id, r.seller_account)) return;
        if (this.db.crystalsAdd(r.seller_account, r.qty_left) === null) throw new Error('crystal market: seller account missing');
        out.push({ account: r.seller_account, qty: r.qty_left });
      });
    }
    return out;
  }

  /** The message for one sale (what the seller collects). */
  note(s: CrystalSaleDbRow): { text: string; sub: string } {
    return { text: `💎 ขาย${CURRENCY} ${fmt(s.qty)} เม็ด ได้ ${fmt(s.gold - s.tax)} G`, sub: `ผู้ซื้อ ${s.buyer_name} · รับเงินที่พ่อค้าคริสตัล` };
  }

  /** What sold while the account was away, as one message (null = nothing), marked as told. */
  awayNote(accountId: number): { text: string; sub: string } | null {
    const list = this.db.crystalSalesUnnotified(accountId);
    if (!list.length) return null;
    this.markNotified(list.map((s) => s.id));
    const qty = list.reduce((n, s) => n + s.qty, 0);
    const gold = list.reduce((n, s) => n + s.gold - s.tax, 0);
    return { text: `💎 ตลาดคริสตัล: ระหว่างที่ไม่อยู่ ขายได้ ${fmt(qty)} เม็ด รวม ${fmt(gold)} G`, sub: 'รับเงินที่พ่อค้าคริสตัล' };
  }

  markNotified(ids: readonly number[]): void {
    if (ids.length) this.db.crystalSalesSetNotified(ids, this.now());
  }

  boxCount(accountId: number): number {
    return this.db.crystalBoxCount(accountId);
  }
}
