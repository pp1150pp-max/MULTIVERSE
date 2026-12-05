// The consignment market run by the market broker in town (rules and limits: src/shared/sim/market.ts).
//
// Listings live only in the database, never in a character's save. Every move of an item or gold
// between a character and the market writes the listing change AND that character's save in one
// transaction, so a crash can't leave an item both listed and in the old save (or in neither).
// Node runs one message at a time and node:sqlite is synchronous, so two buyers can't interleave;
// the `status = 'active'` check in the UPDATE still guards against anything already sold or ended.
// What sold, expired or was cancelled waits in the seller's claim box, so nothing ever has to change
// a character that isn't online.
import type { Db, MarketDbRow } from './db';
import type { Player } from '../src/shared/sim/Player';
import type { Sim } from '../src/shared/sim/Sim';
import { entryName } from '../src/shared/data/potions';
import { STONE_NAME } from '../src/shared/data/stones';
import { plusOf } from '../src/shared/data/enhance';
import { isItem, isStone, type Item, type StoneStack } from '../src/shared/types';
import { upgradeItem } from '../src/shared/data/items';
import {
  cleanQuery, listingClass, listingFee, marketKind, marketListable, marketSellable, saleTax, searchStats, soldGets,
  MARKET_MS, MARKET_PAGE, MARKET_PRICE_MAX, MARKET_PRICE_MIN, MARKET_SLOTS,
  type MarketCall, type MarketMine, type MarketQuery, type MarketReply, type MarketRow,
} from '../src/shared/sim/market';
import { addGotEntry, emptyGot } from '../src/shared/claimGot';
import { BOUND_ACTION_MSG, lockedFor } from '../src/shared/boundRules';
import { SearchBuckets, SearchCache, SEARCH_THROTTLE_MSG } from './market-throttle';

/** Who is using the market: an online character (the world's session). */
export interface MarketActor {
  accountId: number;
  charId: number;
  guest: boolean;
  player: Player;
  sim: Sim;
}

/** A message for a seller: something of theirs sold or expired. */
export interface MarketNote { text: string; sub?: string }

export interface MarketOutcome {
  reply: MarketReply;
  /** A listing that just sold (to tell its seller). */
  sold?: MarketDbRow;
  /** Accounts whose claim box changed. */
  boxChanged?: number[];
}

export const GUEST_MARKET_MSG = 'Guest ซื้อขายในตลาดไม่ได้ — สมัครสมาชิกเพื่อใช้ตลาด (ตัวละครนี้จะย้ายไปอยู่ในบัญชีใหม่)';
const FAR_MSG = 'ต้องยืนใกล้นายหน้าตลาดก่อน';

const fail = (msg: string): MarketOutcome => ({ reply: { ok: false, msg } });

function parseEntry(json: string): Item | StoneStack | null {
  try {
    const e = JSON.parse(json) as Item | StoneStack;
    // Listings made before the current tier tables show and come back with today's tiers (values kept).
    return marketListable(e) ? upgradeItem(e) : null;
  } catch {
    return null;
  }
}

/** A stored row as the browser sees it. Rows whose entry can't be read are left out. */
export function toRow(r: MarketDbRow, viewer: number): MarketRow | null {
  const entry = parseEntry(r.entry);
  if (!entry) return null;
  const row: MarketRow = {
    id: r.id, entry, price: r.price, fee: r.fee, seller: r.seller_name, createdAt: r.created_at, expiresAt: r.expires_at, status: r.status,
  };
  if (r.buyer_name) row.buyer = r.buyer_name;
  if (r.sold_at !== null) row.soldAt = r.sold_at;
  if (r.tax !== null) row.tax = r.tax;
  if (r.seller_account === viewer) row.mine = true;
  if (r.unit_price !== null && r.unit_price !== undefined) row.unit = r.unit_price;
  return row;
}

const rows = (list: MarketDbRow[], viewer: number): MarketRow[] => list.map((r) => toRow(r, viewer)).filter((r): r is MarketRow => !!r);

/** The display name of a stored listing. */
function rowName(r: MarketDbRow): string {
  const e = parseEntry(r.entry);
  return e ? entryName(e) : r.name;
}

export class Market {
  private readonly buckets: SearchBuckets;
  private readonly cache: SearchCache<MarketReply>;

  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {
    this.buckets = new SearchBuckets(now);
    this.cache = new SearchCache<MarketReply>(now);
  }

  /**
   * Answers from the cache if this account asked the same thing a moment ago (free), else takes a token
   * from the account's bucket (none left = a polite refusal) and runs `fn`; its good answer is cached.
   */
  private limited(a: MarketActor, key: string, fn: () => MarketOutcome): MarketOutcome {
    const k = `${a.accountId}|${key}`;
    const hit = this.cache.get(k);
    if (hit) return { reply: hit };
    if (!this.buckets.take(a.accountId)) return fail(SEARCH_THROTTLE_MSG);
    const out = fn();
    if (out.reply.ok) this.cache.set(k, out.reply);
    return out;
  }

  handle(a: MarketActor, call: MarketCall): MarketOutcome {
    // Browsing is fine for guests; trading is not (a guest is deleted after a day offline, and is free
    // to make, so it could carry gear or gold between accounts with no one to trace).
    if (a.guest && call.a !== 'mktSearch') return fail(GUEST_MARKET_MSG);
    if (!a.sim.near(a.player, 'broker')) return fail(FAR_MSG);
    switch (call.a) {
      case 'mktSearch': {
        const q = cleanQuery(call.q);
        return this.limited(a, `s${JSON.stringify(q)}`, () => this.search(a, q));
      }
      case 'mktPrice': return this.price(a, call.i);
      case 'mktMine': return { reply: { ok: true, mine: this.mine(a.accountId) } };
      case 'mktList': return this.changed(this.list(a, call.i, call.price, call.n, call.unit));
      case 'mktCancel': return this.changed(this.cancel(a, call.id));
      case 'mktBuy': return this.changed(this.buy(a, call.id, call.price, call.unit, call.n));
      case 'mktClaim': return this.claim(a, call.id);
      default: return fail('คำสั่งไม่ถูกต้อง');
    }
  }

  mine(accountId: number): MarketMine {
    const m = this.db.marketMine(accountId);
    return { active: rows(m.active, accountId), box: rows(m.box, accountId), slotsUsed: m.active.length };
  }

  private search(a: MarketActor, q: MarketQuery): MarketOutcome {
    const { rows: found, total } = this.db.marketSearch(q, this.now(), MARKET_PAGE);
    return { reply: { ok: true, page: { rows: rows(found, a.accountId), total, page: q.page ?? 0 } } };
  }

  /** Price hints for the item in bag slot `i` (read from the real bag, never from the browser). */
  private price(a: MarketActor, i: unknown): MarketOutcome {
    const e = typeof i === 'number' && Number.isInteger(i) ? a.player.bag[i] : null;
    if (!marketSellable(e)) return fail('เลือกอุปกรณ์หรือหินที่ลงขายได้ก่อน');
    const name = isItem(e) ? e.name : STONE_NAME[e.stone];
    const kind = marketKind(e);
    return this.limited(a, `p${kind}|${name}`, () => ({ reply: { ok: true, priceRef: this.db.marketPriceRef(name, kind, this.now()) } }));
  }

  /** Anything on sale changed: searches cached a moment ago would be out of date. */
  private changed(out: MarketOutcome): MarketOutcome {
    if (out.reply.ok) this.cache.clear();
    return out;
  }

  /** Saves the character (and its account's stash, as a normal save does) inside the current transaction. */
  private write(a: MarketActor): void {
    const data = a.player.toData();
    if (a.guest) this.db.saveCharacter(a.charId, data);
    else this.db.writeCharacterAndStash(a.charId, data, a.accountId, a.player.stash);
  }

  private list(a: MarketActor, i: unknown, rawPrice: unknown, n?: unknown, rawUnit?: unknown): MarketOutcome {
    const p = a.player;
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= p.bag.length) return fail('ช่องกระเป๋าไม่ถูกต้อง');
    const slotEntry = p.bag[i];
    if (!marketSellable(slotEntry)) {
      if (lockedFor(slotEntry, 'market')) return fail(BOUND_ACTION_MSG.market);
      return fail(slotEntry ? 'ยาลงขายในตลาดไม่ได้ (ขายให้พ่อค้าแทน)' : 'ช่องนี้ว่าง');
    }
    // Part of a stone stack: n must be 1..count (n = count is the whole stack). The listing holds a copy of n stones.
    if (n !== undefined && (!isStone(slotEntry) || typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > slotEntry.count)) {
      return fail('จำนวนไม่ถูกต้อง');
    }
    const part = n !== undefined && isStone(slotEntry) && n < slotEntry.count ? n : 0;
    const entry = part && isStone(slotEntry) ? { ...slotEntry, count: part } : slotEntry;
    const count = isStone(entry) ? entry.count : 1;
    // Per piece (a `unit` price, stacks of 2+): the total is worked out here. Else `price` is the total for the lot.
    let unit: number | null = null;
    let price: number;
    if (rawUnit !== undefined) {
      if (count < 2) return fail('ขายแยกชิ้นได้เฉพาะของที่มี 2 ชิ้นขึ้นไป');
      if (typeof rawUnit !== 'number' || !Number.isInteger(rawUnit) || rawUnit < MARKET_PRICE_MIN || rawUnit * count > MARKET_PRICE_MAX) {
        return fail(`ราคาต่อชิ้นต้องอย่างน้อย ${MARKET_PRICE_MIN} G และราคารวมไม่เกิน ${MARKET_PRICE_MAX.toLocaleString()} G`);
      }
      unit = rawUnit;
      price = rawUnit * count;
    } else {
      if (typeof rawPrice !== 'number' || !Number.isInteger(rawPrice) || rawPrice < MARKET_PRICE_MIN || rawPrice > MARKET_PRICE_MAX) {
        return fail(`ราคาต้องอยู่ระหว่าง ${MARKET_PRICE_MIN.toLocaleString()} – ${MARKET_PRICE_MAX.toLocaleString()} G`);
      }
      price = rawPrice;
    }
    if (isItem(entry) && this.db.marketUidListed(entry.uid)) return fail('ของชิ้นนี้ลงขายอยู่แล้ว');
    if (this.db.marketActiveCount(a.accountId) >= MARKET_SLOTS) return fail(`ลงขายได้พร้อมกันสูงสุด ${MARKET_SLOTS} ชิ้นต่อบัญชี`);
    const fee = listingFee(price);
    if (p.gold < fee) return fail(`ทองไม่พอจ่ายค่าลงขาย ${fee.toLocaleString()} G`);
    const now = this.now();
    if (part && isStone(slotEntry)) slotEntry.count -= part;
    else p.bag[i] = null;
    p.gold -= fee;
    try {
      this.db.transaction(() => {
        this.db.marketInsert({
          sellerAccount: a.accountId, sellerChar: a.charId, sellerName: p.name, entry: JSON.stringify(entry),
          uid: isItem(entry) ? entry.uid : null, name: isItem(entry) ? entry.name : STONE_NAME[entry.stone],
          kind: marketKind(entry), rarity: isItem(entry) ? entry.rarity : null, level: isItem(entry) ? entry.level : 0,
          plus: isItem(entry) ? plusOf(entry) : 0, cls: listingClass(entry), count,
          price, fee, createdAt: now, expiresAt: now + MARKET_MS, stats: searchStats(entry), unit,
        });
        this.write(a);
      });
    } catch (e) {
      if (part && isStone(slotEntry)) slotEntry.count += part;
      else p.bag[i] = entry;
      p.gold += fee;
      console.error('[market] listing failed', e);
      return fail('ลงขายไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
    a.sim.inventoryChanged(p);
    const msg = unit === null
      ? `ลงขาย ${entryName(entry)} ราคา ${price.toLocaleString()} G แล้ว (ค่าลงขาย ${fee.toLocaleString()} G)`
      : `ลงขาย ${entryName(entry)} แบบแยกชิ้น ชิ้นละ ${unit.toLocaleString()} G (รวม ${price.toLocaleString()} G) แล้ว (ค่าลงขาย ${fee.toLocaleString()} G)`;
    return { reply: { ok: true, msg, mine: this.mine(a.accountId) } };
  }

  private cancel(a: MarketActor, id: unknown): MarketOutcome {
    if (typeof id !== 'number' || !Number.isInteger(id)) return fail('ไม่พบรายการนี้');
    if (!this.db.marketCancel(id, a.accountId)) return fail('ยกเลิกไม่ได้ — ขายไปแล้วหรือหมดเวลาแล้ว');
    const r = this.db.marketGet(id);
    return {
      reply: { ok: true, msg: `ยกเลิกการขาย ${r ? rowName(r) : ''} แล้ว — ของอยู่ในกล่องรับของ`, mine: this.mine(a.accountId) },
      boxChanged: [a.accountId],
    };
  }

  /**
   * Buys a listing: everything left at `price` (the total the buyer saw), or on a per-piece listing `n` pieces at
   * `unit` each (the unit price the buyer saw). What is paid is always worked out here from the stored listing.
   */
  private buy(a: MarketActor, id: unknown, price: unknown, unit?: unknown, n?: unknown): MarketOutcome {
    const p = a.player;
    if (typeof id !== 'number' || !Number.isInteger(id)) return fail('ไม่พบรายการนี้');
    const now = this.now();
    const r = this.db.marketGet(id);
    if (!r || r.status !== 'active' || r.expires_at <= now) return fail('ของชิ้นนี้ขายไปแล้ว หรือหมดเวลาแล้ว');
    if (r.seller_account === a.accountId) return fail('ซื้อของที่บัญชีตัวเองลงขายไม่ได้');
    const listed = parseEntry(r.entry);
    if (!listed) return fail('ของชิ้นนี้เสียหาย ซื้อไม่ได้');
    // How many and for how much: all of it, or (per piece) n of what is left.
    let take = r.count;
    let cost = r.price;
    if (n !== undefined) {
      if (r.unit_price === null || !isStone(listed)) return fail('รายการนี้ขายยกกองเท่านั้น — ต้องซื้อทั้งหมด');
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) return fail('จำนวนไม่ถูกต้อง');
      if (n > r.count) return fail(`เหลือแค่ ${r.count.toLocaleString()} ชิ้น — กดค้นหาใหม่`);
      if (unit !== r.unit_price) return fail('ราคาไม่ตรงกับที่ลงขายไว้ — กดค้นหาใหม่');
      take = n;
      cost = n * r.unit_price;
    } else if (price !== r.price) return fail('ราคาไม่ตรงกับที่ลงขายไว้ — กดค้นหาใหม่');
    const entry: Item | StoneStack = isStone(listed) ? { ...listed, count: take } : listed;
    const partial = take < r.count;
    if (p.gold < cost) return fail(`ทองไม่พอ (ต้องใช้ ${cost.toLocaleString()} G)`);
    if (isItem(entry) ? !p.hasBagSpace('gear') : p.stoneRoom(entry.stone) < entry.count) return fail(isItem(entry) ? 'กระเป๋าเต็ม' : 'ช่องประเภทใช้งานเต็ม');
    p.gold -= cost;
    if (isItem(entry)) p.addToBag(entry);
    else p.addStones(entry.stone, entry.count);
    const tax = saleTax(cost, r.unit_price !== null);
    let soldId = id;
    try {
      this.db.transaction(() => {
        // Node runs one message at a time and node:sqlite is synchronous; the WHERE of each write still checks the
        // listing is up, at that price, with enough left, so a second buyer never gets more than there is.
        if (partial) {
          const part = this.db.marketSellPart(id, take, r.unit_price!, a.accountId, p.name, now, tax);
          if (part === null) throw new SoldOut();
          soldId = part;
        } else if (!this.db.marketMarkSold(id, a.accountId, p.name, now, tax)) throw new SoldOut();
        this.write(a);
      });
    } catch (e) {
      p.gold += cost;
      if (isItem(entry)) {
        const at = p.bag.indexOf(entry);
        if (at >= 0) p.bag[at] = null;
      } else p.takeStones(entry.stone, entry.count);
      if (e instanceof SoldOut) return fail('ของชิ้นนี้เพิ่งมีคนซื้อไป');
      console.error('[market] buying failed', e);
      return fail('ซื้อไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
    a.sim.inventoryChanged(p);
    const reply: MarketReply = { ok: true, msg: `ซื้อ ${entryName(entry)} ราคา ${cost.toLocaleString()} G แล้ว` };
    // A bot listing (plan §12.3): the gold left the game, its row is already settled; there is no seller to tell.
    if (r.bot) return { reply };
    // The row that sold (for a part, its own row: the seller is told about those pieces and that gold).
    const sold = this.db.marketGet(soldId) ?? r;
    return { reply, sold, boxChanged: [r.seller_account] };
  }

  /** Collects one claim box row, or (id -1) every one that fits. */
  private claim(a: MarketActor, id: unknown): MarketOutcome {
    const p = a.player;
    if (typeof id !== 'number' || !Number.isInteger(id)) return fail('ไม่พบรายการนี้');
    const box = this.db.marketBox(a.accountId).filter((r) => id === -1 || r.id === id);
    if (!box.length) return fail('ไม่มีของรอรับ');
    const taken: MarketDbRow[] = [];
    const undo: (() => void)[] = [];
    const got = emptyGot();
    let gold = 0;
    let items = 0;
    let full = false;
    for (const r of box) {
      if (r.status === 'sold') {
        const g = soldGets(r);
        p.gold += g;
        gold += g;
        undo.push(() => (p.gold -= g));
      } else {
        const e = parseEntry(r.entry);
        if (!e) continue;
        if (isItem(e)) {
          if (!p.addToBag(e)) {
            full = true;
            continue;
          }
          undo.push(() => {
            const at = p.bag.indexOf(e);
            if (at >= 0) p.bag[at] = null;
          });
        } else {
          if (!p.addStones(e.stone, e.count)) {
            full = true;
            continue;
          }
          undo.push(() => p.takeStones(e.stone, e.count));
        }
        items++;
        addGotEntry(got, e);
      }
      taken.push(r);
    }
    if (!taken.length) return fail('กระเป๋าเต็ม — ทำช่องว่างก่อนแล้วค่อยรับของ');
    const now = this.now();
    try {
      this.db.transaction(() => {
        for (const r of taken) if (!this.db.marketMarkClaimed(r.id, a.accountId, now)) throw new SoldOut();
        this.write(a);
      });
    } catch (e) {
      for (const u of undo.reverse()) u();
      if (!(e instanceof SoldOut)) console.error('[market] claiming failed', e);
      return fail('รับของไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
    a.sim.inventoryChanged(p);
    const parts: string[] = [];
    if (gold) parts.push(`รับเงิน ${gold.toLocaleString()} G`);
    if (items) parts.push(`รับของคืน ${items} ชิ้น`);
    if (full) parts.push('กระเป๋าเต็ม ของบางชิ้นยังอยู่ในกล่อง');
    got.gold = gold;
    if (full) got.left = true;
    return { reply: { ok: true, msg: parts.join(' · '), got, mine: this.mine(a.accountId) }, boxChanged: [a.accountId] };
  }

  /** The message for one listing that just sold or expired. */
  note(r: MarketDbRow): MarketNote {
    return r.status === 'sold'
      ? { text: `💰 ขาย ${rowName(r)} ได้ ${soldGets(r).toLocaleString()} G`, sub: `ผู้ซื้อ ${r.buyer_name ?? ''} · รับเงินที่นายหน้าตลาดในเมือง` }
      : { text: `⌛ ${rowName(r)} หมดเวลาขาย`, sub: 'รับของคืนที่นายหน้าตลาดในเมือง' };
  }

  /**
   * What sold or expired while the account was away, as one message (null = nothing), marked as told.
   */
  awayNote(accountId: number): MarketNote | null {
    const list = this.db.marketUnnotified(accountId);
    if (!list.length) return null;
    this.db.marketSetNotified(list.map((r) => r.id), this.now());
    const sold = list.filter((r) => r.status === 'sold');
    const expired = list.length - sold.length;
    const gold = sold.reduce((n, r) => n + soldGets(r), 0);
    const parts: string[] = [];
    if (sold.length) parts.push(`ขายได้ ${sold.length} ชิ้น รวม ${gold.toLocaleString()} G`);
    if (expired) parts.push(`หมดเวลา ${expired} ชิ้น`);
    return { text: `💰 ตลาด: ระหว่างที่ไม่อยู่ ${parts.join(' · ')}`, sub: 'รับเงินและของที่นายหน้าตลาดในเมือง' };
  }

  markNotified(ids: readonly number[]): void {
    if (ids.length) this.db.marketSetNotified(ids, this.now());
  }

  boxCount(accountId: number): number {
    return this.db.marketBoxCount(accountId);
  }

  /** Ends listings whose time is up; returns the players' ones (bot listings are settled by the Db already). */
  expire(): MarketDbRow[] {
    const ended = this.db.marketExpire(this.now());
    if (ended.length) this.cache.clear();
    return ended.filter((r) => !r.bot);
  }

  /** Something on sale changed outside a player's action (the bot market): searches cached a moment ago are out of date. */
  clearCache(): void {
    this.cache.clear();
  }
}

/** Thrown inside a transaction when a listing was no longer there to buy or collect. */
class SoldOut extends Error {}
