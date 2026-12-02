// Power (owner 2026-11-30, docs/systems/power.md): one number for each item and each character, plus a recommended
// Power for every farm map and boss. These are its /admin numbers ("ปรับสมดุล" tab, card "Power"), saved inside the
// balance tuning (`BalanceTuning.power`), only what differs from the code. The formula itself is src/shared/power.ts.
import { CARD_FX, CARD_FX_NAME, type CardFx } from './data/cards';
import { RARITIES, STAT_KEYS, STAT_LABEL, type Rarity, type StatKey } from './types';

export interface PowerConfig {
  /** Server-wide switch: off = no Power shown anywhere (and no boss-room question). */
  on: boolean;
  /** Players see the recommended Power of maps and bosses (colours, warnings, the boss-room question). Off while real fights
   * are being collected (owner 2026-11-30); the /admin table always shows it. */
  showRec: boolean;
  /** Ask before starting a boss room when someone in it is in the red. */
  bossConfirm: boolean;
  /** Power per point of each stat (before the class multipliers). */
  w: Record<StatKey, number>;
  /** Power per point (%) of each card effect. */
  card: Record<CardFx, number>;
  /** The reference character of a farm map: entry level, the previous map's gear at this rarity and +. */
  farmRarity: Rarity;
  farmPlus: number;
  /** The reference character of a boss: the boss's level, its map's gear at this rarity and +. */
  bossRarity: Rarity;
  bossPlus: number;
  /** Colours: at least `green` % of the recommended Power = green, at least `yellow` % = yellow, below = red. */
  green: number;
  yellow: number;
}

/** What is saved: only what differs from the code. */
export interface PowerTuning {
  on?: boolean;
  showRec?: boolean;
  bossConfirm?: boolean;
  w?: Partial<Record<StatKey, number>>;
  card?: Partial<Record<CardFx, number>>;
  farmRarity?: Rarity;
  farmPlus?: number;
  bossRarity?: Rarity;
  bossPlus?: number;
  green?: number;
  yellow?: number;
}

/** Owner 2026-11-30 (the plan's table): attack and the % stats weigh most, MP least. */
export const CODE_POWER_W: Readonly<Record<StatKey, number>> = {
  maxHp: 0.4, maxMp: 0.1, atk: 4, def: 3, crit: 6, critDmg: 1.5, atkSpeed: 5, moveSpeed: 2, hpRegen: 1, mpRegen: 0.5,
  cdr: 6, buffDur: 2, armorPen: 6, dotRate: 3,
};
/** Per 1% of a card effect. EXP and gold don't make a character stronger. */
export const CODE_POWER_CARD: Readonly<Record<CardFx, number>> = {
  atkPct: 25, defPct: 15, hpPct: 15, mpPct: 2, pierce: 6, lifesteal: 20, dmgReduce: 25, bossDmg: 8, cdr: 6, potion: 1,
  expPct: 0, goldPct: 0, normalAtkPct: 8,
};

export const POWER_RANGE = {
  w: [0, 100],
  card: [0, 1000],
  farmPlus: [0, 15],
  bossPlus: [0, 15],
  green: [1, 300],
  yellow: [1, 300],
} as const satisfies Record<string, readonly [number, number]>;
export const POWER_NUM_NAME = {
  farmPlus: 'Power แนะนำแมพฟาร์ม: ตีบวกของตัวอ้างอิง',
  bossPlus: 'Power แนะนำบอส: ตีบวกของตัวอ้างอิง',
  green: 'สีเขียวเมื่อ Power ≥ (% ของค่าแนะนำ)',
  yellow: 'สีเหลืองเมื่อ Power ≥ (% ของค่าแนะนำ)',
} as const;
export const POWER_FLAG_NAME = {
  on: 'ระบบ Power (ทั้งเซิร์ฟ)',
  showRec: 'ผู้เล่นเห็น Power แนะนำของแมพ/บอส',
  bossConfirm: 'ถามยืนยันก่อนเริ่มห้องบอสเมื่อมีคน Power สีแดง',
} as const;
export const POWER_RARITY_NAME = {
  farmRarity: 'Power แนะนำแมพฟาร์ม: ความหายากของตัวอ้างอิง',
  bossRarity: 'Power แนะนำบอส: ความหายากของตัวอ้างอิง',
} as const;
type Flag = keyof typeof POWER_FLAG_NAME;
type Num = keyof typeof POWER_NUM_NAME;
type RarityKey = keyof typeof POWER_RARITY_NAME;
const FLAGS = Object.keys(POWER_FLAG_NAME) as Flag[];
const NUMS = Object.keys(POWER_NUM_NAME) as Num[];
const RKEYS = Object.keys(POWER_RARITY_NAME) as RarityKey[];
const WHOLE: ReadonlySet<string> = new Set(['farmPlus', 'bossPlus']);

/** The code's own numbers (a fresh copy). */
export function codePower(): PowerConfig {
  return {
    on: true, showRec: false, bossConfirm: true, w: { ...CODE_POWER_W }, card: { ...CODE_POWER_CARD },
    farmRarity: 'rare', farmPlus: 3, bossRarity: 'epic', bossPlus: 5, green: 100, yellow: 80,
  };
}
const CODE = codePower();

export function mergePower(t: PowerTuning | undefined): PowerConfig {
  const c = codePower();
  if (!t) return c;
  for (const k of FLAGS) if (t[k] !== undefined) c[k] = t[k]!;
  for (const k of NUMS) if (t[k] !== undefined) c[k] = t[k]!;
  for (const k of RKEYS) if (t[k] !== undefined) c[k] = t[k]!;
  if (t.w) for (const k of STAT_KEYS) if (t.w[k] !== undefined) c.w[k] = t.w[k]!;
  if (t.card) for (const f of CARD_FX) if (t.card[f] !== undefined) c.card[f] = t.card[f]!;
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const okNum = (v: unknown, lo: number, hi: number, whole = false): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi && (!whole || Number.isInteger(v));

/**
 * Checks the `power` part of a balance tuning (see checkBalance): strict = errors for anything wrong, else wrong entries
 * are dropped. Values equal to the code are left out. Returns the clean tuning (undefined = nothing differs) or a Thai error.
 */
export function checkPowerTuning(x: unknown, strict: boolean): { tuning: PowerTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: 'ค่า Power ไม่ถูกต้อง' } : { tuning: undefined };
  const TOP: string[] = [...FLAGS, ...NUMS, ...RKEYS, 'w', 'card'];
  if (strict) {
    const extra = Object.keys(x).find((k) => !TOP.includes(k));
    if (extra) return { error: `Power: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const out: PowerTuning = {};
  for (const k of FLAGS) {
    const v = x[k];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      if (strict) return { error: `${POWER_FLAG_NAME[k]} ต้องเป็นเปิด/ปิด` };
      continue;
    }
    if (v !== CODE[k]) out[k] = v;
  }
  for (const k of NUMS) {
    const v = x[k];
    if (v === undefined) continue;
    const [lo, hi] = POWER_RANGE[k];
    if (!okNum(v, lo, hi, WHOLE.has(k))) {
      if (strict) return { error: `${POWER_NUM_NAME[k]} ต้องอยู่ระหว่าง ${lo} ถึง ${hi}` };
      continue;
    }
    const n = round3(v);
    if (n !== CODE[k]) out[k] = n;
  }
  for (const k of RKEYS) {
    const v = x[k];
    if (v === undefined) continue;
    if (typeof v !== 'string' || !RARITIES.includes(v as Rarity)) {
      if (strict) return { error: `${POWER_RARITY_NAME[k]} ไม่ถูกต้อง` };
      continue;
    }
    if (v !== CODE[k]) out[k] = v as Rarity;
  }
  const table = <K extends string>(key: 'w' | 'card', keys: readonly K[], name: (k: K) => string, code: Readonly<Record<K, number>>): string | null => {
    const v = x[key];
    if (v === undefined) return null;
    if (!isObj(v)) return strict ? `น้ำหนัก Power ไม่ถูกต้อง` : null;
    const [lo, hi] = POWER_RANGE[key];
    const res: Partial<Record<K, number>> = {};
    for (const [k, n] of Object.entries(v)) {
      if (!keys.includes(k as K)) {
        if (strict) return `Power: ไม่รู้จักน้ำหนัก "${k.slice(0, 20)}"`;
        continue;
      }
      if (!okNum(n, lo, hi)) {
        if (strict) return `น้ำหนัก Power ของ${name(k as K)} ต้องอยู่ระหว่าง ${lo} ถึง ${hi}`;
        continue;
      }
      const r = round3(n);
      if (r !== code[k as K]) res[k as K] = r;
    }
    if (Object.keys(res).length) (out as Record<string, unknown>)[key] = res;
    return null;
  };
  const e = table('w', STAT_KEYS, (k) => STAT_LABEL[k], CODE_POWER_W) ?? table('card', CARD_FX, (f) => `การ์ด${CARD_FX_NAME[f]}`, CODE_POWER_CARD);
  if (e) return { error: e };
  const g = out.green ?? CODE.green;
  const y = out.yellow ?? CODE.yellow;
  if (y > g) {
    if (strict) return { error: 'เกณฑ์สีเหลืองต้องไม่เกินเกณฑ์สีเขียว' };
    delete out.yellow;
    delete out.green;
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** Audit lines of what differs between two configs. */
export function powerChanges(a: PowerConfig, b: PowerConfig): string[] {
  const onOff = (v: boolean) => (v ? 'เปิด' : 'ปิด');
  const out: string[] = [];
  for (const k of FLAGS) if (a[k] !== b[k]) out.push(`${POWER_FLAG_NAME[k]} ${onOff(a[k])} → ${onOff(b[k])}`);
  for (const k of NUMS) if (a[k] !== b[k]) out.push(`${POWER_NUM_NAME[k]} ${a[k]} → ${b[k]}`);
  for (const k of RKEYS) if (a[k] !== b[k]) out.push(`${POWER_RARITY_NAME[k]} ${a[k]} → ${b[k]}`);
  for (const k of STAT_KEYS) if (a.w[k] !== b.w[k]) out.push(`น้ำหนัก Power ${STAT_LABEL[k]} ${a.w[k]} → ${b.w[k]}`);
  for (const f of CARD_FX) if (a.card[f] !== b.card[f]) out.push(`น้ำหนัก Power การ์ด${CARD_FX_NAME[f]} ${a.card[f]} → ${b.card[f]}`);
  return out;
}
