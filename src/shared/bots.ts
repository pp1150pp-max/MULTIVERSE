// Player bots (docs/systems/bots.md, plan docs/plans/BOT_PLAYERS_PLAN.md): the /admin settings, their checks, and the
// roster generators (names, class, level, habit). Server and /admin page only: NEVER import this from src/client or
// src/shared/sim, because players must not find anything about bots in the game's browser code (plan §0.1).
import type { ClassId } from './types';
import { CLASS_IDS } from './data/classes';
import { checkCharacterName } from './api';
import { isHub, ZONES } from './data/zones';
import { MAX_LEVEL } from './formulas';

/** `settings` key: only the values that differ from BOT_DEFAULTS. */
export const BOTS_SETTING = 'bots_config';

/** What a bot likes doing (plan §3.2): stays in town, farms, or plays long sessions. */
export const BOT_HABITS = ['town', 'farm', 'long'] as const;
export type BotHabit = (typeof BOT_HABITS)[number];
export const BOT_HABIT_NAME: Record<BotHabit, string> = { town: 'ชอบอยู่เมือง', farm: 'ชอบฟาร์ม', long: 'เล่นนาน' };
/** How often each habit is rolled for a new bot (out of 100). */
const HABIT_WEIGHT: Record<BotHabit, number> = { town: 30, farm: 50, long: 20 };

/** One CH holds this many (real players + bots; CH_SOLO_CAP in src/shared/channels.ts). */
export const BOT_CH_MAX = 20;
export const BOT_MAP_MAX = 100;
export const BOT_TOTAL_MAX = 300;
/** Roster size the page may build up to (names reserved for real players). */
export const BOT_ROSTER_MAX = 500;
/** One "สุ่มเพิ่ม" press adds at most this many. */
export const BOT_GENERATE_MAX = 100;
/** A retired name (it sold on the market, PR 6) stays reserved this long (plan §12.3). */
export const BOT_RETIRE_DAYS = 30;

/** Every number the /admin card sets (plan §7). The main switch and the market switch start OFF in the code. */
export interface BotConfig {
  /** Main switch: bots come into the game. */
  on: boolean;
  /** Bots list gear on the consignment market (plan §12, PR 6). */
  market: boolean;
  /** Bots per CH, town and farm maps (0–20; real players + bots in a CH never go over 20). */
  perChTown: number;
  perChFarm: number;
  /** Bots per map over all its CHs (0–100), by map id. A map left out uses mapDefault(). */
  maps: Record<string, number>;
  /** Bots on the whole server (0–300). */
  total: number;
  /** % of the targets online at each hour, Thai time, 0–23 (0–100 each). */
  hours: number[];
  /** Fewer bots once this many real players are online (0 = not used). */
  reduceAt: number;
  /** One play session, minutes [shortest, longest]. */
  sessionMin: [number, number];
  /** A bot lets go of a monster when a real player comes this close (world units). */
  releaseR: number;
  /** Respawn time of a monster a bot killed, × the normal time. */
  respawnMult: number;
  /** % of bots that may wear one cash-shop piece (only pieces real players have bought, plan §4.4). */
  cashPct: number;
  /** % of bots that may wear a gender swap / special skin. */
  skinPct: number;
  /**
   * Server load guard (plan §6, owner 2026-12-05: 2 ms): when bots take more than this many ms per game tick on average over
   * a minute, the server halves the bots shown in CHs with real players and logs it (0 = never).
   */
  perfMs: number;
  /** % of bots that "play in a party" for a session: party search shows them in one, inviting one is refused (owner 2026-12-05: 25). */
  partyPct: number;
  /** A bot keeps this far (world units) from anyone who blocked it, and walks off when they come nearer (owner 2026-12-05: 6). */
  blockKeep: number;
  /** Minutes on one farm map before it may move to another or back to town (plan §3.3: 10–40). */
  farmMin: [number, number];
  /** A rest on a farm map, seconds (plan §3.3: 20–120), and minutes of farming between two rests. */
  restSec: [number, number];
  restEvery: [number, number];
  /**
   * Switching bots off (the main switch, or "ทยอยปิด"): they leave one by one at random times over this many minutes, so
   * nobody sees a crowd vanish at once (plan §7, §9.1). 0 = all at once. "ปิดบอททั้งหมดทันที" never waits.
   */
  drainMin: number;
  /** Each bot that played on a Thai day goes up this many levels [fewest, most] at midnight (owner 2026-12-06: 0–2). */
  levelDay: [number, number];
  /** From this level up, each of those levels comes only half the time (higher levels take longer, like for real players). */
  levelSlow: number;
  /** While farming, a bot uses one of its class's Q/E/R skills every [shortest, longest] seconds (looks only; 0–0 = never). */
  skillSec: [number, number];
  /**
   * Monsters a bot hits chase it and swing back (owner 2026-12-06, docs/systems/bots.md): for show only, its HP bar drops with
   * their hits down to its floor, and nobody else is ever touched. Off = they stand still, then walk home (as before).
   */
  fightBack: boolean;
  /** With fightBack: their own moves too (charge, leap, throw, chain shock, fade, song, dive, wave, curse ring, shell, chain-break). */
  fightMoves: boolean;
}

export const BOT_RANGES = {
  perChTown: [0, BOT_CH_MAX], perChFarm: [0, BOT_CH_MAX], map: [0, BOT_MAP_MAX], total: [0, BOT_TOTAL_MAX],
  hour: [0, 100], reduceAt: [0, 1000], sessionMin: [5, 600], releaseR: [1, 60], respawnMult: [0.05, 1], cashPct: [0, 100], skinPct: [0, 100], perfMs: [0, 30],
  partyPct: [0, 100], blockKeep: [0, 30], farmMin: [1, 240], restSec: [5, 600], restEvery: [1, 60],
  drainMin: [0, 60], levelDay: [0, 10], levelSlow: [1, 80], skillSec: [0, 300],
} as const satisfies Record<string, readonly [number, number]>;

/** The hour graph (plan §4.6): 02–06 quiet, daytime about half, 19–22 full. */
export const BOT_HOURS_DEFAULT: readonly number[] = [
  60, 40, 15, 15, 15, 15, 15, 30, 45, 50, 50, 50, 55, 55, 50, 50, 50, 55, 75, 100, 100, 100, 100, 80,
];

export const BOT_DEFAULTS: Readonly<BotConfig> = {
  on: false, market: false,
  perChTown: 10, perChFarm: 5, maps: {}, total: 60,
  hours: [...BOT_HOURS_DEFAULT], reduceAt: 0, sessionMin: [20, 120],
  releaseR: 12, respawnMult: 0.3, cashPct: 10, skinPct: 10, perfMs: 2,
  partyPct: 25, blockKeep: 6, farmMin: [10, 40], restSec: [20, 120], restEvery: [3, 8],
  drainMin: 10, levelDay: [0, 2], levelSlow: 40, skillSec: [10, 30],
  fightBack: false, fightMoves: false,
};

/** The maps bots may be in (plan §1 #5): every floor's town and every farm map with channels; never boss rooms. */
export function botMaps(): { id: string; name: string; town: boolean; floor: number; levels: [number, number] }[] {
  return Object.values(ZONES)
    .filter((z) => !z.roomOf && (isHub(z) || z.channels))
    .map((z) => ({ id: z.id, name: z.nameTh, town: isHub(z), floor: z.floor ?? 1, levels: z.levels }));
}
/** A map's bot target when the page hasn't set one: town 10, farm map 4 (owner 2026-12-04). */
export const mapDefault = (town: boolean): number => (town ? 10 : 4);

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const inRange = (v: unknown, [lo, hi]: readonly [number, number], int = true): v is number =>
  isNum(v) && v >= lo && v <= hi && (!int || Number.isInteger(v));

/**
 * Checks a whole config from the page; a Thai error for the first bad value. Map ids must be bot maps of this
 * server; stored ids of maps this code doesn't know (another branch's) are kept by the caller.
 */
export function cleanBotConfig(raw: unknown): BotConfig | string {
  if (!raw || typeof raw !== 'object') return 'ข้อมูลไม่ถูกต้อง';
  const r = raw as Record<string, unknown>;
  if (typeof r.on !== 'boolean' || typeof r.market !== 'boolean') return 'ค่าสวิตช์ไม่ถูกต้อง';
  if (!inRange(r.perChTown, BOT_RANGES.perChTown) || !inRange(r.perChFarm, BOT_RANGES.perChFarm)) return `บอทต่อ CH ต้องเป็นเลขเต็ม 0–${BOT_CH_MAX}`;
  if (!inRange(r.total, BOT_RANGES.total)) return `บอทรวมทั้งเซิร์ฟต้องเป็นเลขเต็ม 0–${BOT_TOTAL_MAX}`;
  if (!r.maps || typeof r.maps !== 'object' || Array.isArray(r.maps)) return 'ตารางแมพไม่ถูกต้อง';
  const known = new Set(botMaps().map((m) => m.id));
  const maps: Record<string, number> = {};
  for (const [id, v] of Object.entries(r.maps as Record<string, unknown>)) {
    if (!known.has(id)) return `ไม่มีแมพ "${id.slice(0, 40)}" ที่บอทไปได้`;
    if (!inRange(v, BOT_RANGES.map)) return `บอทต่อแมพต้องเป็นเลขเต็ม 0–${BOT_MAP_MAX}`;
    maps[id] = v;
  }
  if (!Array.isArray(r.hours) || r.hours.length !== 24 || !r.hours.every((h) => inRange(h, BOT_RANGES.hour))) return 'กราฟเวลาของวันต้องมี 24 ช่อง ช่องละ 0–100%';
  if (!inRange(r.reduceAt, BOT_RANGES.reduceAt)) return `"ลดบอทเมื่อคนจริงถึง" ต้องเป็นเลขเต็ม 0–${BOT_RANGES.reduceAt[1]}`;
  const s = r.sessionMin;
  if (!Array.isArray(s) || s.length !== 2 || !inRange(s[0], BOT_RANGES.sessionMin) || !inRange(s[1], BOT_RANGES.sessionMin) || s[0] > s[1]) {
    return `เวลาเล่นต่อรอบต้องเป็นนาที ${BOT_RANGES.sessionMin[0]}–${BOT_RANGES.sessionMin[1]} และค่าแรกไม่เกินค่าหลัง`;
  }
  if (!inRange(r.releaseR, BOT_RANGES.releaseR)) return `ระยะ R ต้องเป็นเลขเต็ม ${BOT_RANGES.releaseR[0]}–${BOT_RANGES.releaseR[1]}`;
  if (!inRange(r.respawnMult, BOT_RANGES.respawnMult, false)) return `ตัวคูณเวลาเกิดต้องอยู่ระหว่าง ${BOT_RANGES.respawnMult[0]}–${BOT_RANGES.respawnMult[1]}`;
  if (!inRange(r.cashPct, BOT_RANGES.cashPct) || !inRange(r.skinPct, BOT_RANGES.skinPct)) return '% ต้องเป็นเลขเต็ม 0–100';
  if (!inRange(r.perfMs, BOT_RANGES.perfMs, false)) return `เกณฑ์ลดบอท (ms ต่อ tick) ต้องอยู่ระหว่าง ${BOT_RANGES.perfMs[0]}–${BOT_RANGES.perfMs[1]}`;
  if (!inRange(r.partyPct, BOT_RANGES.partyPct)) return '% บอทที่อยู่ในปาร์ตี้ต้องเป็นเลขเต็ม 0–100';
  if (!inRange(r.blockKeep, BOT_RANGES.blockKeep)) return `ระยะที่บอทหลบคนที่บล็อกต้องเป็นเลขเต็ม ${BOT_RANGES.blockKeep[0]}–${BOT_RANGES.blockKeep[1]}`;
  const pair = (v: unknown, k: 'farmMin' | 'restSec' | 'restEvery' | 'levelDay' | 'skillSec'): v is [number, number] =>
    Array.isArray(v) && v.length === 2 && inRange(v[0], BOT_RANGES[k]) && inRange(v[1], BOT_RANGES[k]) && v[0] <= v[1];
  if (!pair(r.farmMin, 'farmMin')) return `เวลาอยู่แมพฟาร์มต้องเป็นนาที ${BOT_RANGES.farmMin[0]}–${BOT_RANGES.farmMin[1]} และค่าแรกไม่เกินค่าหลัง`;
  if (!pair(r.restSec, 'restSec')) return `เวลาพักต้องเป็นวินาที ${BOT_RANGES.restSec[0]}–${BOT_RANGES.restSec[1]} และค่าแรกไม่เกินค่าหลัง`;
  if (!pair(r.restEvery, 'restEvery')) return `ช่วงระหว่างการพักต้องเป็นนาที ${BOT_RANGES.restEvery[0]}–${BOT_RANGES.restEvery[1]} และค่าแรกไม่เกินค่าหลัง`;
  if (!inRange(r.drainMin, BOT_RANGES.drainMin)) return `เวลาทยอยปิดต้องเป็นนาที ${BOT_RANGES.drainMin[0]}–${BOT_RANGES.drainMin[1]}`;
  if (!pair(r.levelDay, 'levelDay')) return `เลเวลที่ขึ้นต่อวันต้องเป็นเลขเต็ม ${BOT_RANGES.levelDay[0]}–${BOT_RANGES.levelDay[1]} และค่าแรกไม่เกินค่าหลัง`;
  if (!inRange(r.levelSlow, BOT_RANGES.levelSlow)) return `เลเวลที่เริ่มขึ้นช้าต้องเป็นเลขเต็ม ${BOT_RANGES.levelSlow[0]}–${BOT_RANGES.levelSlow[1]}`;
  if (!pair(r.skillSec, 'skillSec')) return `ช่วงใช้สกิลต้องเป็นวินาที ${BOT_RANGES.skillSec[0]}–${BOT_RANGES.skillSec[1]} และค่าแรกไม่เกินค่าหลัง`;
  if (typeof r.fightBack !== 'boolean' || typeof r.fightMoves !== 'boolean') return 'ค่าสวิตช์มอนสู้กลับไม่ถูกต้อง';
  return {
    on: r.on, market: r.market, perChTown: r.perChTown, perChFarm: r.perChFarm, maps, total: r.total,
    hours: [...(r.hours as number[])], reduceAt: r.reduceAt, sessionMin: [s[0] as number, s[1] as number],
    releaseR: r.releaseR, respawnMult: Math.round(r.respawnMult * 100) / 100, cashPct: r.cashPct, skinPct: r.skinPct,
    perfMs: Math.round(r.perfMs * 10) / 10, partyPct: r.partyPct, blockKeep: r.blockKeep,
    farmMin: [...r.farmMin], restSec: [...r.restSec], restEvery: [...r.restEvery],
    drainMin: r.drainMin, levelDay: [...r.levelDay], levelSlow: r.levelSlow, skillSec: [...r.skillSec],
    fightBack: r.fightBack, fightMoves: r.fightMoves,
  };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What to store: only what differs from the code (a map entry equal to its default is dropped too). Null = nothing. */
export function botConfigDiff(c: BotConfig): Partial<BotConfig> | null {
  const town = new Map(botMaps().map((m) => [m.id, m.town]));
  const out: Partial<BotConfig> = {};
  for (const k of Object.keys(BOT_DEFAULTS) as (keyof BotConfig)[]) {
    if (k === 'maps') continue;
    if (!same(c[k], BOT_DEFAULTS[k])) (out as Record<string, unknown>)[k] = c[k];
  }
  const maps: Record<string, number> = {};
  for (const [id, v] of Object.entries(c.maps)) if (!town.has(id) || v !== mapDefault(town.get(id)!)) maps[id] = v;
  if (Object.keys(maps).length) out.maps = maps;
  return Object.keys(out).length ? out : null;
}

/**
 * The stored row over the code's values. A value that no longer passes the checks falls back to the code's, so a bad
 * row can never switch bots on. Map ids this code doesn't know stay in `maps` (another branch may have them).
 */
export function readBotConfig(stored: string | null): BotConfig {
  const base: BotConfig = {
    ...BOT_DEFAULTS, hours: [...BOT_DEFAULTS.hours], sessionMin: [...BOT_DEFAULTS.sessionMin], maps: {},
    farmMin: [...BOT_DEFAULTS.farmMin], restSec: [...BOT_DEFAULTS.restSec], restEvery: [...BOT_DEFAULTS.restEvery],
    levelDay: [...BOT_DEFAULTS.levelDay], skillSec: [...BOT_DEFAULTS.skillSec],
  };
  if (!stored) return base;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(stored) as Record<string, unknown>;
  } catch {
    return base;
  }
  if (!o || typeof o !== 'object') return base;
  const out = { ...base };
  for (const k of Object.keys(BOT_DEFAULTS) as (keyof BotConfig)[]) {
    if (k === 'maps' || o[k] === undefined) continue;
    const c = cleanBotConfig({ ...out, maps: {}, [k]: o[k] });
    if (typeof c !== 'string') (out as Record<string, unknown>)[k] = c[k];
  }
  if (o.maps && typeof o.maps === 'object') {
    for (const [id, v] of Object.entries(o.maps as Record<string, unknown>)) if (inRange(v, BOT_RANGES.map) && /^[a-z0-9_]{1,40}$/.test(id)) out.maps[id] = v;
  }
  return out;
}

/**
 * "ลดบอทเมื่อคนจริงถึง N" (owner 2026-12-06): the share of the targets kept with this many real players online. Under N
 * all of them; from N it falls in a straight line to none at 2×N (bots then leave one by one). N = 0: not used.
 */
export function busyShare(real: number, reduceAt: number): number {
  if (reduceAt <= 0 || real < reduceAt) return 1;
  return Math.max(0, 1 - (real - reduceAt) / reduceAt);
}

/**
 * How many levels a bot that played on a day reaches at Thai midnight (owner 2026-12-06): a roll in `levelDay`, each level
 * from `levelSlow` up kept only half the time, never past `cap` (the highest real level, plan §4.3) or MAX_LEVEL. Never
 * down: a bot already above the cap stays where it is.
 */
export function dailyLevel(level: number, c: Pick<BotConfig, 'levelDay' | 'levelSlow'>, cap: number, rand: () => number = Math.random): number {
  const top = Math.min(MAX_LEVEL, cap);
  let lv = level;
  const n = roll(rand, c.levelDay[0], c.levelDay[1]);
  for (let i = 0; i < n && lv < top; i++) if (lv < c.levelSlow || rand() < 0.5) lv++;
  return lv;
}

/** Every map's target: the page's value, else the code's default. */
export function mapTargets(c: BotConfig): Record<string, number> {
  return Object.fromEntries(botMaps().map((m) => [m.id, c.maps[m.id] ?? mapDefault(m.town)]));
}

// ------------------------------------------------------------ the roster

/** A bot's look seed: PR 3 picks weapon / armour / fashion from it and the bot's level, so the outfit follows level-ups. */
export interface BotLook { seed: number }

/** One `bot_roster` row as the /admin card shows it. */
export interface BotRow {
  id: number;
  name: string;
  classId: ClassId;
  level: number;
  habit: BotHabit;
  look: BotLook;
  /** 'retired' = deleted on the page, name still reserved until `retiredAt` + BOT_RETIRE_DAYS. */
  status: 'active' | 'retired';
  retiredAt: number | null;
  lastPlayed: number | null;
  createdAt: number;
}

/** A new roster entry before it has an id. */
export type BotDraft = Pick<BotRow, 'name' | 'classId' | 'level' | 'habit' | 'look'>;

/**
 * Name pools (plan §4.1, owner 2026-12-04): Thai, Thai written in English letters, and gamer style. Made-up nicknames
 * only: no real players' or famous people's names.
 */
export const BOT_NAMES_TH: readonly string[] = [
  'ต้นกล้า', 'หมูกรอบ', 'น้องเมฆ', 'เจ้าหญิงเมฆ', 'ข้าวปั้น', 'ส้มโอ', 'มะปราง', 'ชาไข่มุก', 'แมวส้ม', 'ลูกชุบ',
  'ขนมครก', 'ปลาทู', 'ใบเตย', 'น้ำหวาน', 'ฟ้าใส', 'ดาวเหนือ', 'ทะเลดาว', 'หมอกจาง', 'ลมหนาว', 'ไผ่ทอง',
  'เสือน้อย', 'หมีพูห์', 'กระต่ายขาว', 'จิ้งจอกแดง', 'นกฮูก', 'ข้าวโพด', 'มะม่วง', 'แตงโม', 'ชมพู่', 'ลำไย',
  'เด็กหญิงมะนาว', 'อัศวินส้ม', 'จอมเวทน้อย', 'มือปืนเก่า', 'คนเดินดิน', 'นักล่าเมฆ', 'พี่หมี', 'น้องปลา', 'ปิ่นโต', 'ถั่วแดง',
];
export const BOT_NAMES_EN: readonly string[] = [
  'NongBeam', 'MooKrob', 'Tonkla', 'KhaoPun', 'SomO', 'MaPrang', 'Bualoy', 'Kanom', 'PlaTu', 'BaiToey',
  'NamWan', 'FahSai', 'DaoNuea', 'Mok', 'LomNao', 'PaiThong', 'SueaNoi', 'Mhee', 'Kratai', 'Jingjok',
  'NokHook', 'KhaoPhot', 'Mamuang', 'Taengmo', 'Chompu', 'Lamyai', 'Manao', 'Ploy', 'Ice', 'Bank',
  'Fern', 'Mint', 'Pang', 'Nut', 'Bow', 'Gift', 'Toey', 'Earn', 'Aom', 'Mew', 'Film', 'Champ', 'Boss', 'Arm', 'Ohm',
];
const GAMER_TAILS = ['_99', '_88', '_07', '_x', 'Za', 'zaa', '555', '_th', 'TH', 'Jung', '_1', '_2', 'kung', 'Gamer', 'Pro'];

/** A random int in [lo, hi]. */
const roll = (rand: () => number, lo: number, hi: number): number => lo + Math.floor(rand() * (hi - lo + 1));
const pick = <T>(rand: () => number, list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;

/** One name from the three styles (about 35% Thai, 35% English letters, 30% gamer). Always passes the character-name rules. */
export function botName(rand: () => number = Math.random): string {
  for (let i = 0; i < 20; i++) {
    const r = rand();
    let n: string;
    if (r < 0.35) n = pick(rand, BOT_NAMES_TH);
    else if (r < 0.7) n = pick(rand, BOT_NAMES_EN);
    else {
      const base = pick(rand, BOT_NAMES_EN);
      const s = rand();
      n = s < 0.15 ? `xX${base}Xx` : s < 0.4 ? `${base}${roll(rand, 1, 99)}` : `${base}${pick(rand, GAMER_TAILS)}`;
    }
    if (!checkCharacterName(n)) return n;
  }
  return `${pick(rand, BOT_NAMES_EN)}${roll(rand, 10, 99)}`;
}

/** Share of each class among real characters played lately, at least 15% each (plan §4.2). No data = even. */
export function classWeights(counts: Partial<Record<ClassId, number>>): Record<ClassId, number> {
  const total = CLASS_IDS.reduce((s, c) => s + (counts[c] ?? 0), 0);
  const raw = CLASS_IDS.map((c) => (total ? (counts[c] ?? 0) / total : 1 / CLASS_IDS.length));
  const MIN = 0.15;
  const lifted = raw.map((v) => Math.max(MIN, v));
  const over = lifted.reduce((s, v) => s + v, 0) - 1;
  // Take what the floor added back from the classes above it, in proportion to how far above the floor they are.
  const room = lifted.reduce((s, v) => s + (v > MIN ? v - MIN : 0), 0);
  const out = lifted.map((v) => (v > MIN && room > 0 ? v - (over * (v - MIN)) / room : v));
  return Object.fromEntries(CLASS_IDS.map((c, i) => [c, out[i]!])) as Record<ClassId, number>;
}

export function botClass(weights: Record<ClassId, number>, rand: () => number = Math.random): ClassId {
  let r = rand();
  for (const c of CLASS_IDS) {
    r -= weights[c];
    if (r < 0) return c;
  }
  return CLASS_IDS[CLASS_IDS.length - 1]!;
}

/**
 * A level near where real players are (plan §4.3): one of `realLevels` (characters played in the last 7 days) moved by
 * up to ±2, never above the highest real level. No real data: a level inside a random floor-1 farm map's range.
 */
export function botLevel(realLevels: readonly number[], rand: () => number = Math.random): number {
  if (realLevels.length) {
    const top = Math.max(...realLevels);
    return Math.max(1, Math.min(top, pick(rand, realLevels) + roll(rand, -2, 2)));
  }
  const farms = botMaps().filter((m) => !m.town && m.floor === 1);
  const [lo, hi] = farms.length ? pick(rand, farms).levels : [1, 10];
  return Math.max(1, Math.min(MAX_LEVEL, roll(rand, lo, hi)));
}

export function botHabit(rand: () => number = Math.random): BotHabit {
  let r = rand() * 100;
  for (const h of BOT_HABITS) {
    r -= HABIT_WEIGHT[h];
    if (r < 0) return h;
  }
  return 'farm';
}

/** A whole new roster entry; `taken(name)` says whether a real character or another bot has it (no case). */
export function botDraft(taken: (name: string) => boolean, classes: Record<ClassId, number>, realLevels: readonly number[], rand: () => number = Math.random): BotDraft | null {
  for (let i = 0; i < 60; i++) {
    const name = botName(rand);
    if (taken(name)) continue;
    return { name, classId: botClass(classes, rand), level: botLevel(realLevels, rand), habit: botHabit(rand), look: { seed: roll(rand, 1, 2 ** 31 - 1) } };
  }
  return null;
}

// ------------------------------------------------------------ the /admin card

/** What a bot online is doing (plan §3.3): in town, farming a farm map, or resting on one. */
export type BotState = 'town' | 'farm' | 'rest';
export const BOT_STATE_NAME: Record<BotState, string> = { town: 'เมือง', farm: 'ฟาร์ม', rest: 'พัก' };

/** The "ตอนนี้" block of the card (plan §7, §7.1): real players and bots kept apart. */
export interface BotLive {
  /** Bots online now (in a CH with real players or not). */
  online: number;
  /** Real players online now (sessions; bots never count here). */
  real: number;
  /** How many the hour graph and the caps want online now. */
  target: number;
  /** One row per bot map and CH that has real players or bots: `shown` = bots with a body there (the CH has real players). */
  maps: { id: string; name: string; ch: number; real: number; bots: number; shown: number }[];
  /** Every bot online, with where it is. */
  bots: { id: number; name: string; classId: ClassId; level: number; zone: string; ch: number; state: BotState; shown: boolean; since: number }[];
  /** Bots' share of the game tick over the last minute (ms per tick) and the load guard: 1 = all shown, 0.5 = halved… */
  ms: number;
  scale: number;
  /** "ลดบอทเมื่อคนจริงถึง N": share of the targets kept now (1 = no cut, 0 = all leaving). */
  busy: number;
  /** Switched off and leaving one by one: when the last one goes (null = not draining). */
  drainEnd: number | null;
}

/** GET /api/admin/bots (feature `bots`). */
export interface AdminBots {
  config: BotConfig;
  defaults: BotConfig;
  maps: { id: string; name: string; town: boolean; floor: number; def: number }[];
  roster: BotRow[];
  /** Bots in the game now (server/bots.ts BotDirector). */
  live: BotLive;
  limits: { rosterMax: number; generateMax: number; retireDays: number };
}
