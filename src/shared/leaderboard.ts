// Leaderboards (owner 2026-11-29, rules: docs/systems/leaderboard.md): level, fastest boss kill, cards registered
// and gold, plus a weekly boss board that mails the rewards the owner set to its top places. The server computes and
// caches them (server/leaderboard.ts). Pure rules, no DOM.
import { DAILY_TZ_OFFSET_MS } from './daily';
import { BOSS_GATES } from './data/bossGates';
import { MONSTERS } from './data/monsters';
import { cleanAttach, type MailAttachItem } from './mail';
import type { ClassId } from './types';

export const LB_BOARDS = ['level', 'boss', 'cards', 'gold'] as const;
export type LbBoard = (typeof LB_BOARDS)[number];
export const LB_BOARD_NAME: Record<LbBoard, string> = { level: 'เลเวล', boss: 'บอสเร็วสุด', cards: 'สะสมการ์ด', gold: 'ทอง' };

export const LB_MODES = ['solo', 'party'] as const;
export type LbMode = (typeof LB_MODES)[number];
export const LB_MODE_NAME: Record<LbMode, string> = { solo: 'เดี่ยว', party: 'ปาร์ตี้' };

export const LB_PERIODS = ['week', 'all'] as const;
export type LbPeriod = (typeof LB_PERIODS)[number];
export const LB_PERIOD_NAME: Record<LbPeriod, string> = { week: 'สัปดาห์นี้', all: 'ตลอดกาล' };

/** The bosses with a board, in level order. */
export const lbBosses = (): string[] => BOSS_GATES.map((g) => g.boss).filter((id) => !!MONSTERS[id]);

/** Only runs with this many keys count: more keys make a stronger boss (owner 2026-11-29). */
export const LB_BOSS_KEYS = 1;
/** The last place a weekly reward may reach, and the most rows one reward table may have. */
export const LB_RANK_MAX = 100;
export const LB_TIERS_MAX = 20;
export const LB_TOP_MIN = 10;
export const LB_TOP_MAX = 100;
export const LB_MINUTES_MIN = 1;
export const LB_MINUTES_MAX = 1440;
/** How long a boss record removed on the admin page can be put back. */
export const LB_TRASH_DAYS = 7;
/** Most boss records the admin page lists at once (deleting by filter covers all of them). */
export const LB_ADMIN_ROWS = 500;
/** Longest name the admin page searches for. */
export const LB_QUERY_MAX = 40;
/** The server setting holding the owner's changes (only what differs from LB_DEFAULT). */
export const LB_SETTING = 'leaderboard';
/** Who the weekly reward mail says it is from. */
export const LB_SENDER = 'อันดับรายสัปดาห์';

/**
 * One row of a weekly reward table: the places after the row above up to `to` get this mail (gold, potions and
 * stack items: stones, keys, scrolls, cards; never gear). Nothing in it = those places get nothing.
 */
export interface LbTier { to: number; gold: number; items: MailAttachItem[] }
/** The weekly reward tables, one for every boss's solo board and one for the party boards (a party member each). */
export type LbRewards = Record<LbMode, LbTier[]>;

export interface LbConfig {
  /** The whole system: the button, the window, the boss altar's tab and the weekly rewards. */
  on: boolean;
  boards: Record<LbBoard, boolean>;
  /** Places listed on each board. */
  top: number;
  /** A board older than this is computed again when someone next opens it. */
  minutes: number;
  /** Accounts with an admin role are neither listed nor rewarded. */
  hideAdmins: boolean;
  /** A boss run with an admin or a test account in the room is not stored at all. */
  skipStaffRuns: boolean;
  weekly: boolean;
  rewards: LbRewards;
}

/** The code's table (owner 2026-11-29): 50,000 / 30,000 / 15,000, then 5,000 up to the tenth place. */
const codeTiers = (): LbTier[] => [[1, 50_000], [2, 30_000], [3, 15_000], [10, 5000]].map(([to, gold]) => ({ to, gold, items: [] }));

export const LB_DEFAULT: LbConfig = {
  on: true,
  boards: { level: true, boss: true, cards: true, gold: true },
  top: 10,
  minutes: 30,
  hideAdmins: true,
  skipStaffRuns: true,
  weekly: true,
  rewards: { solo: codeTiers(), party: codeTiers() },
};

export type LbOverrides = Partial<Omit<LbConfig, 'boards' | 'rewards'>> & { boards?: Partial<Record<LbBoard, boolean>>; rewards?: Partial<LbRewards> };

export function lbConfig(o: LbOverrides = {}): LbConfig {
  return { ...LB_DEFAULT, ...o, boards: { ...LB_DEFAULT.boards, ...o.boards }, rewards: structuredClone({ ...LB_DEFAULT.rewards, ...o.rewards }) };
}

const intIn = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** One mode's reward table, checked like a mail's attachments, or a Thai error. */
function cleanTiers(raw: unknown, mode: LbMode): LbTier[] | string {
  const table = `รางวัลกระดาน${LB_MODE_NAME[mode]}`;
  if (!Array.isArray(raw) || raw.length > LB_TIERS_MAX) return `${table}มีได้ไม่เกิน ${LB_TIERS_MAX} ช่วงอันดับ`;
  const out: LbTier[] = [];
  let last = 0;
  for (const x of raw as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object' || !intIn(x.to, last + 1, LB_RANK_MAX)) return `${table}: อันดับท้ายของแต่ละช่วงต้องมากกว่าช่วงก่อน และไม่เกิน ${LB_RANK_MAX}`;
    const a = cleanAttach({ gold: x.gold, items: x.items });
    if (typeof a === 'string') return `${table} อันดับ ${last + 1}–${x.to}: ${a}`;
    if (a.items.some((i) => i.kind === 'equip')) return `${table}: ใส่อุปกรณ์สวมใส่เป็นรางวัลไม่ได้`;
    out.push({ to: x.to, gold: a.gold, items: a.items });
    last = x.to;
  }
  return out;
}

/** A clean copy of the owner's changes (values equal to the code's dropped), or a Thai error. */
export function cleanLbOverrides(raw: unknown): LbOverrides | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'ค่าอันดับไม่ถูกต้อง';
  const r = raw as Record<string, unknown>;
  const out: LbOverrides = {};
  for (const k of ['on', 'hideAdmins', 'skipStaffRuns', 'weekly'] as const) {
    if (r[k] === undefined) continue;
    if (typeof r[k] !== 'boolean') return 'ค่าสวิตช์ไม่ถูกต้อง';
    if (r[k] !== LB_DEFAULT[k]) out[k] = r[k] as boolean;
  }
  if (r.boards !== undefined) {
    const b = r.boards as Record<string, unknown> | null;
    if (!b || typeof b !== 'object') return 'ค่าสวิตช์กระดานไม่ถูกต้อง';
    const boards: Partial<Record<LbBoard, boolean>> = {};
    for (const id of LB_BOARDS) {
      if (b[id] === undefined) continue;
      if (typeof b[id] !== 'boolean') return 'ค่าสวิตช์กระดานไม่ถูกต้อง';
      if (b[id] !== LB_DEFAULT.boards[id]) boards[id] = b[id] as boolean;
    }
    if (Object.keys(boards).length) out.boards = boards;
  }
  if (r.top !== undefined) {
    if (!intIn(r.top, LB_TOP_MIN, LB_TOP_MAX)) return `จำนวนอันดับต้องเป็น ${LB_TOP_MIN}–${LB_TOP_MAX}`;
    if (r.top !== LB_DEFAULT.top) out.top = r.top;
  }
  if (r.minutes !== undefined) {
    if (!intIn(r.minutes, LB_MINUTES_MIN, LB_MINUTES_MAX)) return `นาทีรีเฟรชต้องเป็น ${LB_MINUTES_MIN}–${LB_MINUTES_MAX}`;
    if (r.minutes !== LB_DEFAULT.minutes) out.minutes = r.minutes;
  }
  if (r.rewards !== undefined) {
    const t = r.rewards as Record<string, unknown> | null;
    if (!t || typeof t !== 'object') return 'ตารางรางวัลไม่ถูกต้อง';
    const rewards: Partial<LbRewards> = {};
    for (const mode of LB_MODES) {
      if (t[mode] === undefined) continue;
      const tiers = cleanTiers(t[mode], mode);
      if (typeof tiers === 'string') return tiers;
      if (JSON.stringify(tiers) !== JSON.stringify(LB_DEFAULT.rewards[mode])) rewards[mode] = tiers;
    }
    if (Object.keys(rewards).length) out.rewards = rewards;
  }
  return out;
}

// ------------------------------------------------------------ weeks (Thai time, Monday 00:00)

const DAY_MS = 24 * 60 * 60 * 1000;

/** The week a moment falls in, named by its Monday ('YYYY-MM-DD', Thai time). */
export function lbWeek(ms: number): string {
  const d = new Date(ms + DAILY_TZ_OFFSET_MS);
  const monday = d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS;
  return new Date(monday).toISOString().slice(0, 10);
}

/** When this moment's week ends (the next Monday 00:00 Thai time), as epoch ms. */
export const lbWeekEnd = (ms: number): number => Date.parse(`${lbWeek(ms)}T00:00:00Z`) - DAILY_TZ_OFFSET_MS + 7 * DAY_MS;

/** A kill time: "42.35 วินาที" or "3:05.20". */
export function lbTime(ms: number): string {
  const cs = Math.round(ms / 10);
  const m = Math.floor(cs / 6000);
  const s = (cs % 6000) / 100;
  return m ? `${m}:${s.toFixed(2).padStart(5, '0')}` : `${s.toFixed(2)} วินาที`;
}

// ------------------------------------------------------------ what travels

export type LbQuery =
  | { board: 'level' | 'cards' | 'gold' }
  | { board: 'boss'; boss: string; mode: LbMode; period: LbPeriod };

/** A query from a browser, checked; null = not one. */
export function cleanLbQuery(raw: unknown): LbQuery | null {
  if (!raw || typeof raw !== 'object') return null;
  const q = raw as Record<string, unknown>;
  if (q.board === 'level' || q.board === 'cards' || q.board === 'gold') return { board: q.board };
  if (q.board !== 'boss' || typeof q.boss !== 'string' || !lbBosses().includes(q.boss)) return null;
  const mode = LB_MODES.find((m) => m === q.mode);
  const period = LB_PERIODS.find((p) => p === q.period);
  return mode && period ? { board: 'boss', boss: q.boss, mode, period } : null;
}

export interface LbRow {
  rank: number;
  /** One character name; a party's record lists everyone. */
  names: string[];
  /** Level, cards registered, gold, or the kill time in ms. */
  value: number;
  /** Level board: how far into the level (0–100) and the class. */
  exp?: number;
  cls?: ClassId;
  /** This is the viewer's own row. */
  mine?: true;
}

export interface LbView {
  q: LbQuery;
  rows: LbRow[];
  /** The viewer's best row, listed or not; null = not ranked. */
  mine: LbRow | null;
  /** When this board was computed (epoch ms). */
  at: number;
  /** Weekly boss board: when the week ends, and this board's reward table (empty while rewards are off). */
  weekEnds?: number;
  rewards?: LbTier[];
}

/** What every browser is told, so it can show or hide the button and the tabs. */
export interface LbPublic { on: boolean; boards: Record<LbBoard, boolean> }

/**
 * Which boss records the admin page lists or deletes: every part narrows it, none = all of them. `q` = part of a
 * member's character name or account name; `account` / `char` = exactly that one; `from` / `to` = the Thai days
 * (YYYY-MM-DD, both included) the run was made.
 */
export interface LbRecordFilter { boss?: string; mode?: LbMode; q?: string; account?: number; char?: number; from?: string; to?: string }

/** The start of a Thai day as epoch ms, or null when it isn't a real date. */
export function lbDayStart(day: string): number | null {
  const utc = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  return Number.isFinite(utc) && new Date(utc).toISOString().startsWith(day) ? utc - DAILY_TZ_OFFSET_MS : null;
}

/**
 * A filter from the admin page, or a Thai error. Anything unknown or unreadable is refused, never dropped: a delete
 * with a part left out would take more than was asked. Empty strings mean "not set".
 */
export function cleanLbFilter(raw: unknown): LbRecordFilter | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'ตัวกรองไม่ถูกต้อง';
  const out: LbRecordFilter = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === undefined || v === '') continue;
    if (k === 'boss') {
      if (typeof v !== 'string' || !lbBosses().includes(v)) return 'ไม่รู้จักบอสนี้';
      out.boss = v;
    } else if (k === 'mode') {
      const mode = LB_MODES.find((m) => m === v);
      if (!mode) return 'เลือกเดี่ยวหรือปาร์ตี้';
      out.mode = mode;
    } else if (k === 'q') {
      if (typeof v !== 'string' || v.trim().length > LB_QUERY_MAX) return `คำค้นยาวได้ไม่เกิน ${LB_QUERY_MAX} ตัวอักษร`;
      if (v.trim()) out.q = v.trim();
    } else if (k === 'account' || k === 'char') {
      const n = typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : v;
      if (!intIn(n, 1, Number.MAX_SAFE_INTEGER)) return 'รหัสบัญชีหรือตัวละครไม่ถูกต้อง';
      out[k] = n;
    } else if (k === 'from' || k === 'to') {
      if (typeof v !== 'string' || lbDayStart(v) === null) return 'วันที่ไม่ถูกต้อง';
      out[k] = v;
    } else return 'ตัวกรองไม่ถูกต้อง';
  }
  if (out.from && out.to && out.from > out.to) return 'วันเริ่มต้องไม่หลังวันสิ้นสุด';
  return out;
}
