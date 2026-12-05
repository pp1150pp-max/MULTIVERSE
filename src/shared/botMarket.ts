// Bots listing gear on the consignment market (docs/systems/bots.md, plan docs/plans/BOT_PLAYERS_PLAN.md §12): the /admin
// settings, their checks, and the pure price / plus helpers. Server and /admin page only: NEVER import this from src/client
// or src/shared/sim (plan §0.1, checked by tests/bots.test.ts).
import { RARITIES, SLOTS, type Rarity, type SlotId } from './types';

/** `settings` key: only the values that differ from BOT_MARKET_DEFAULTS. The on/off switch is `market` in bots_config. */
export const BOT_MARKET_SETTING = 'bots_market';

/** Every bot listing has this account as its seller (plan §12.3): no login, no character, hidden everywhere. */
export const SYSTEM_USERNAME = '~market';

/** Plus odds (owner 2026-12-05, "ทั่วไป"): +0 40 · +1 22 · +2 15 · +3 10 · +4 8 · +5 5 (out of 100). */
export const BOT_PLUS_WEIGHT: readonly number[] = [40, 22, 15, 10, 8, 5];

export interface BotMarketConfig {
  /** Bot listings up at once (at the busiest hour; the bots_config hour graph scales it). */
  max: number;
  /** Listings per bot name (never over a real account's MARKET_SLOTS). */
  perSeller: number;
  /** Listings of one item kind (baseId) at once. */
  perItem: number;
  /** Listings per grade at once; 0 = that grade is never listed. */
  rarityCap: Record<Rarity, number>;
  /** Start price per grade = NPC buy price × this (±15%), used when no real player has listed or sold that kind. */
  mult: Record<Rarity, number>;
  /** When a real player has the same kind up: bot price = their highest price × a random number in this range. */
  overReal: [number, number];
  /** Slots whose gear may be listed. */
  slots: Record<SlotId, boolean>;
  /** Item kinds (baseId) never listed. */
  banned: string[];
  /** A listing is pulled after a random time in this range, hours (the shown end time is the real 48 h). */
  hours: [number, number];
  /** Minutes between the checks that pull a bot listing a real player now prices above. */
  checkMin: number;
}

export const BOT_MARKET_RANGES = {
  max: [0, 500], perSeller: [1, 10], perItem: [1, 50], rarityCap: [0, 500], mult: [0.1, 1000], overReal: [1, 10], hours: [1, 48], checkMin: [1, 60],
} as const satisfies Record<string, readonly [number, number]>;

/** Owner 2026-12-05: only rare ×10, epic ×20, legendary ×30; common/uncommon off (cap 0). */
export const BOT_MARKET_DEFAULTS: Readonly<BotMarketConfig> = {
  max: 60, perSeller: 3, perItem: 2,
  rarityCap: { common: 0, uncommon: 0, rare: 60, epic: 6, legendary: 2 },
  mult: { common: 2, uncommon: 3, rare: 10, epic: 20, legendary: 30 },
  overReal: [1.5, 2],
  slots: Object.fromEntries(SLOTS.map((s) => [s, true])) as Record<SlotId, boolean>,
  banned: [],
  hours: [12, 48],
  checkMin: 5,
};

/** The /admin card's data (GET /api/admin/bots/market). */
export interface AdminBotMarket {
  config: BotMarketConfig;
  defaults: BotMarketConfig;
  /** The market switch from bots_config. */
  on: boolean;
  /** Active roster names (0 = nothing gets listed). */
  sellers: number;
  /** Bot listings up now, by grade. */
  active: number;
  activeBy: Partial<Record<Rarity, number>>;
  /** Thai days (newest first, last 14): pieces sold and gold that left the game. */
  days: { day: string; sold: number; gold: number }[];
  /** Item kinds for the banned list. */
  kinds: { id: string; name: string; slot: SlotId; minLevel: number }[];
}

const copy = (c: Readonly<BotMarketConfig>): BotMarketConfig => ({
  ...c, rarityCap: { ...c.rarityCap }, mult: { ...c.mult }, overReal: [...c.overReal], slots: { ...c.slots }, banned: [...c.banned], hours: [...c.hours],
});

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const inRange = (v: unknown, [lo, hi]: readonly [number, number], int = true): v is number =>
  isNum(v) && v >= lo && v <= hi && (!int || Number.isInteger(v));
const pair = (v: unknown, r: readonly [number, number], int: boolean): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && inRange(v[0], r, int) && inRange(v[1], r, int) && v[0] <= v[1];

/** Checks a whole config from the page; a Thai error for the first bad value. `kinds` = known item kinds. */
export function cleanBotMarket(raw: unknown, kinds: ReadonlySet<string>): BotMarketConfig | string {
  if (!raw || typeof raw !== 'object') return 'ข้อมูลไม่ถูกต้อง';
  const r = raw as Record<string, unknown>;
  const R = BOT_MARKET_RANGES;
  if (!inRange(r.max, R.max)) return `จำนวนประกาศพร้อมกันต้องเป็นเลขเต็ม ${R.max[0]}–${R.max[1]}`;
  if (!inRange(r.perSeller, R.perSeller)) return `ต่อชื่อผู้ขายต้องเป็นเลขเต็ม ${R.perSeller[0]}–${R.perSeller[1]}`;
  if (!inRange(r.perItem, R.perItem)) return `ต่อของชนิดเดียวกันต้องเป็นเลขเต็ม ${R.perItem[0]}–${R.perItem[1]}`;
  const cap = r.rarityCap as Record<string, unknown> | undefined;
  const mult = r.mult as Record<string, unknown> | undefined;
  if (!cap || typeof cap !== 'object' || !RARITIES.every((k) => inRange(cap[k], R.rarityCap))) return `เพดานต่อเกรดต้องเป็นเลขเต็ม ${R.rarityCap[0]}–${R.rarityCap[1]}`;
  if (!mult || typeof mult !== 'object' || !RARITIES.every((k) => inRange(mult[k], R.mult, false))) return `ตัวคูณราคาต่อเกรดต้องอยู่ระหว่าง ${R.mult[0]}–${R.mult[1]}`;
  if (!pair(r.overReal, R.overReal, false)) return `ตัวคูณเมื่อมีของคนจริงต้องอยู่ระหว่าง ${R.overReal[0]}–${R.overReal[1]} และค่าแรกไม่เกินค่าหลัง`;
  const slots = r.slots as Record<string, unknown> | undefined;
  if (!slots || typeof slots !== 'object' || !SLOTS.every((s) => typeof slots[s] === 'boolean')) return 'ช่องอุปกรณ์ไม่ถูกต้อง';
  if (!Array.isArray(r.banned) || r.banned.length > 500 || !r.banned.every((b) => typeof b === 'string')) return 'รายการของที่ห้ามลงไม่ถูกต้อง';
  const bad = (r.banned as string[]).find((b) => !kinds.has(b));
  if (bad !== undefined) return `ไม่มีของชนิด "${bad.slice(0, 40)}"`;
  if (!pair(r.hours, R.hours, true)) return `อายุประกาศต้องเป็นชั่วโมงเต็ม ${R.hours[0]}–${R.hours[1]} และค่าแรกไม่เกินค่าหลัง`;
  if (!inRange(r.checkMin, R.checkMin)) return `รอบเช็กต้องเป็นนาที ${R.checkMin[0]}–${R.checkMin[1]}`;
  const round2 = (n: number): number => Math.round(n * 100) / 100;
  return {
    max: r.max, perSeller: r.perSeller, perItem: r.perItem,
    rarityCap: Object.fromEntries(RARITIES.map((k) => [k, cap[k] as number])) as Record<Rarity, number>,
    mult: Object.fromEntries(RARITIES.map((k) => [k, round2(mult[k] as number)])) as Record<Rarity, number>,
    overReal: [round2(r.overReal[0]), round2(r.overReal[1])],
    slots: Object.fromEntries(SLOTS.map((s) => [s, slots[s] as boolean])) as Record<SlotId, boolean>,
    banned: [...new Set(r.banned as string[])].sort(),
    hours: [r.hours[0], r.hours[1]], checkMin: r.checkMin,
  };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What to store: only what differs from the code. Null = nothing. */
export function botMarketDiff(c: BotMarketConfig): Partial<BotMarketConfig> | null {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(BOT_MARKET_DEFAULTS) as (keyof BotMarketConfig)[]) if (!same(c[k], BOT_MARKET_DEFAULTS[k])) out[k] = c[k];
  return Object.keys(out).length ? (out as Partial<BotMarketConfig>) : null;
}

/** The stored row over the code's values; a value that no longer passes the checks falls back to the code's. */
export function readBotMarket(stored: string | null, kinds: ReadonlySet<string>): BotMarketConfig {
  const base = copy(BOT_MARKET_DEFAULTS);
  if (!stored) return base;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(stored) as Record<string, unknown>;
  } catch {
    return base;
  }
  if (!o || typeof o !== 'object') return base;
  const out = base as unknown as Record<string, unknown>;
  for (const k of Object.keys(BOT_MARKET_DEFAULTS) as (keyof BotMarketConfig)[]) {
    if (!(k in o)) continue;
    const tryIt = cleanBotMarket({ ...base, [k]: o[k] }, kinds);
    if (typeof tryIt !== 'string') out[k] = tryIt[k];
  }
  return base;
}

/** Rolls +0..+`max` with BOT_PLUS_WEIGHT (the higher, the rarer). */
export function rollPlus(max: number, rand: () => number = Math.random): number {
  const w = BOT_PLUS_WEIGHT.slice(0, Math.max(0, Math.min(BOT_PLUS_WEIGHT.length - 1, max)) + 1);
  let r = rand() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) {
    r -= w[i];
    if (r < 0) return i;
  }
  return w.length - 1;
}

/**
 * A price a person would type, never below `p`: 2 significant figures, rounded UP to them (1,537 → 1,600), and
 * sometimes one unit under the next round number (1,600 → 1,590) as long as that is still ≥ p. Prices under 100 stay whole.
 */
export function humanPrice(p: number, rand: () => number = Math.random): number {
  const min = Math.max(1, Math.ceil(p));
  if (min < 100) return min;
  const step = 10 ** (Math.floor(Math.log10(min)) - 1);
  const up = Math.ceil(min / step) * step;
  const under = up - step / 10;
  return rand() < 0.4 && under >= min ? under : up;
}

/** The hour of the day in Thai time (UTC+7), 0–23. */
export const thaiHour = (now: number): number => new Date(now + 7 * 3_600_000).getUTCHours();
/** The Thai calendar day `YYYY-MM-DD` of a time. */
export const thaiDay = (now: number): string => new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
