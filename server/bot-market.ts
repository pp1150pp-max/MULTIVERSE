// Bots listing gear on the consignment market (plan docs/plans/BOT_PLAYERS_PLAN.md §12, docs/systems/bots.md).
//
// Every minute (tick): takes down bot listings whose time is up, every `checkMin` minutes takes down any that a real
// player now prices above (the bots never undercut real players and never change a price), and while the market switch
// is on adds at most one new listing, up to the hour graph's share of `max`. A listing looks exactly like a player's
// to everyone (same fields, fee, 48 h end); only the `bot` column, never sent, tells them apart. What sells: the buyer
// gets the item, the gold leaves the game (Db.marketMarkSold settles bot rows at once, no claim box, no mail).
import type { Db } from './db';
import { BOTS_SETTING, botLevel, botMaps, readBotConfig } from '../src/shared/bots';
import {
  BOT_MARKET_SETTING, SYSTEM_USERNAME, humanPrice, readBotMarket, rollPlus, thaiHour, type BotMarketConfig,
} from '../src/shared/botMarket';
import { ITEM_BASES, RARITY_WEIGHT, rollItem, upgradeItem } from '../src/shared/data/items';
import { maxPlus, plusOf, sellValue } from '../src/shared/data/enhance';
import { CLASS_IDS } from '../src/shared/data/classes';
import { RARITIES, type Item, type Rarity } from '../src/shared/types';
import {
  listingClass, listingFee, marketKind, marketSellable, searchStats, MARKET_MS, MARKET_PRICE_MAX, MARKET_SLOTS,
} from '../src/shared/sim/market';

/** Highest plus a bot listing gets (plan §12.1). */
export const BOT_PLUS_MAX = 5;
/** "Same item" for the no-undercut rule: plus within this many (owner 2026-12-05). */
export const PLUS_NEAR = 1;
/** Chance a tick under the target adds its one listing (so new ones come in at uneven times). */
const ADD_CHANCE = 0.6;

export const botItemKinds = (): Set<string> => new Set(ITEM_BASES.map((b) => b.id));
export const botMarketConfig = (db: Db): BotMarketConfig => readBotMarket(db.getSetting(BOT_MARKET_SETTING), botItemKinds());

export class BotMarket {
  private lastCheck = -Infinity;

  constructor(
    private readonly db: Db,
    /** Something on sale changed (the market's search cache is out of date). */
    private readonly onChange: () => void = () => {},
    private readonly now: () => number = Date.now,
    private readonly rand: () => number = Math.random,
  ) {}

  /** One round (the world runs it every minute). Returns how many listings went up and came down. */
  tick(): { added: number; pulled: number } {
    const now = this.now();
    const cfg = botMarketConfig(this.db);
    let pulled = 0;
    // Time's up (before the 48 h shown): taken down like an owner's cancel.
    for (const r of this.db.marketBotActive()) if (r.bot_pull !== null && r.bot_pull <= now && this.db.marketBotPull(r.id, now)) pulled++;
    if (now - this.lastCheck >= cfg.checkMin * 60_000) {
      this.lastCheck = now;
      pulled += this.pullUndercuts(now);
    }
    let added = 0;
    const bots = readBotConfig(this.db.getSetting(BOTS_SETTING));
    if (bots.market) {
      const target = Math.round((cfg.max * (bots.hours[thaiHour(now)] ?? 100)) / 100);
      if (this.db.marketBotActive().length < target && this.rand() < ADD_CHANCE && this.addOne(cfg, now)) added++;
    }
    if (added || pulled) this.onChange();
    return { added, pulled };
  }

  /** Takes down every bot listing a real player now prices above (the same kind, grade, plus ±1). */
  pullUndercuts(now = this.now()): number {
    let n = 0;
    for (const r of this.db.marketBotActive()) {
      if (!r.base_id || !r.rarity) continue;
      const real = this.db.marketRealPrices(r.base_id, r.rarity, r.plus, PLUS_NEAR, now);
      if (real.high !== null && real.high > r.price && this.db.marketBotPull(r.id, now)) n++;
    }
    return n;
  }

  /** The price for a new listing of this item (plan §12.2, owner 2026-12-05). Never below a real player's. */
  priceFor(item: Item, cfg: BotMarketConfig, now = this.now()): number {
    const span = ([lo, hi]: readonly [number, number]): number => lo + (hi - lo) * this.rand();
    const real = this.db.marketRealPrices(item.baseId, item.rarity, plusOf(item), PLUS_NEAR, now);
    let p: number;
    if (real.high !== null) p = real.high * span(cfg.overReal);
    else if (real.median !== null) p = real.median * span([0.85, 1.15]);
    else p = sellValue(item) * cfg.mult[item.rarity] * span([0.85, 1.15]);
    return Math.min(MARKET_PRICE_MAX, humanPrice(Math.max(p, real.high ?? 0, 1), this.rand));
  }

  /** Rolls and lists one piece within every cap. False = nothing fits (no free seller, grade or kind). */
  addOne(cfg: BotMarketConfig, now = this.now()): boolean {
    const active = this.db.marketBotActive();
    if (active.length >= cfg.max) return false;
    const count = (key: (r: (typeof active)[number]) => string | null): Map<string, number> => {
      const m = new Map<string, number>();
      for (const r of active) {
        const k = key(r);
        if (k !== null) m.set(k, (m.get(k) ?? 0) + 1);
      }
      return m;
    };
    const bySeller = count((r) => r.seller_name.toLowerCase());
    const byRarity = count((r) => r.rarity);
    const byKind = count((r) => r.base_id);
    const perSeller = Math.min(cfg.perSeller, MARKET_SLOTS);
    const sellers = this.db.botRoster().filter((b) => b.status === 'active' && (bySeller.get(b.name.toLowerCase()) ?? 0) < perSeller);
    if (!sellers.length) return false;
    const grades = RARITIES.filter((r) => cfg.rarityCap[r] > 0 && (byRarity.get(r) ?? 0) < cfg.rarityCap[r]);
    if (!grades.length) return false;
    const farms = botMaps().filter((m) => !m.town);
    if (!farms.length) return false;
    const levels = this.db.recentRealPlayers(7, now).levels;
    for (let tries = 0; tries < 30; tries++) {
      const rarity = this.pickGrade(grades);
      const level = botLevel(levels, this.rand);
      // A farm map whose levels cover it (else the nearest), so the piece is one that really drops at that level.
      const dist = (m: (typeof farms)[number]): number => Math.max(0, m.levels[0] - level, level - m.levels[1]);
      const best = Math.min(...farms.map(dist));
      const near = farms.filter((m) => dist(m) === best);
      const map = near[Math.floor(this.rand() * near.length)];
      const lv = Math.max(map.levels[0], Math.min(map.levels[1], level));
      const cls = CLASS_IDS[Math.floor(this.rand() * CLASS_IDS.length)];
      const item = rollItem(this.rand, lv, cls, 0, map.levels, rarity);
      if (!cfg.slots[item.slot] || cfg.banned.includes(item.baseId) || (byKind.get(item.baseId) ?? 0) >= cfg.perItem) continue;
      const plus = rollPlus(Math.min(BOT_PLUS_MAX, maxPlus()), this.rand);
      if (plus > 0) item.plus = plus;
      const entry = upgradeItem(item);
      if (!marketSellable(entry)) continue;
      // A real piece dropped some time before it was listed, and its uid starts with that time (newUid): give this one
      // an older uid in the same format, or anyone could read "made the moment it was listed" from it (plan §0.1).
      entry.uid = this.oldUid(now);
      const seller = sellers[Math.floor(this.rand() * sellers.length)];
      const price = this.priceFor(entry, cfg, now);
      const hours = cfg.hours[0] + (cfg.hours[1] - cfg.hours[0]) * this.rand();
      this.db.marketBotInsert({
        sellerAccount: this.db.systemAccountId(SYSTEM_USERNAME), sellerChar: -seller.id, sellerName: seller.name,
        entry: JSON.stringify(entry), uid: entry.uid, name: entry.name, kind: marketKind(entry), rarity: entry.rarity,
        level: entry.level, plus: plusOf(entry), cls: listingClass(entry), count: 1, price, fee: listingFee(price),
        createdAt: now, expiresAt: now + MARKET_MS, stats: searchStats(entry),
      }, now + Math.min(MARKET_MS, Math.round(hours * 3_600_000)));
      return true;
    }
    return false;
  }

  /** A uid like newUid() makes, from a time 10 minutes to 3 days before `now`. */
  private oldUid(now: number): string {
    const at = now - Math.round(600_000 + this.rand() * (3 * 86_400_000 - 600_000));
    return at.toString(36) + Math.floor(this.rand() * 2000).toString(36) + Math.floor(this.rand() * 1e6).toString(36);
  }

  /** A grade from the allowed ones, at the real drop rates between them (legendary stays rare). */
  private pickGrade(grades: readonly Rarity[]): Rarity {
    const w = grades.map((g) => RARITY_WEIGHT[RARITIES.indexOf(g)]);
    let r = this.rand() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < grades.length; i++) {
      r -= w[i];
      if (r < 0) return grades[i];
    }
    return grades[grades.length - 1];
  }
}
