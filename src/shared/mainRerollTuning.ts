// The blacksmith's "สุ่มค่าหลัก" (owner 2026-12-05, docs/systems/items-and-forge.md): one main row of an item becomes a new
// stat, paid in gold and one "หินสุ่มค่าหลัก". Tuned on /admin → ปรับสมดุล → card "สุ่มค่าหลัก", saved inside the balance
// tuning (`BalanceTuning.mainReroll`), only what differs from the code. Imports only types: balance.ts depends on this.
import { STAT_KEYS, STAT_LABEL, type StatKey } from './types';

export interface MainRerollConfig {
  /** The whole menu. Off = no menu at the blacksmith, the server refuses it, and bosses drop no stone. */
  on: boolean;
  /** Times the enhancement base cost (15 + iLv × 6) × the rarity's cost (like ×3 values, ×6 stat). */
  gold: number;
  /** Chance in % that a boss drops one stone, per key (drop scrolls count). */
  bossPct: number;
  /** How likely each stat is as the new stat, relative to the others (0 = never; missing = 1). */
  weight: Partial<Record<StatKey, number>>;
}

export interface MainRerollTuning {
  on?: boolean;
  gold?: number;
  bossPct?: number;
  weight?: Partial<Record<StatKey, number>>;
}

export const MAIN_REROLL_RANGE = {
  gold: [0, 1000],
  bossPct: [0, 100],
  weight: [0, 100],
} as const satisfies Record<string, readonly [number, number]>;

/** The code's numbers (owner 2026-12-05: on, ×10 gold, bosses 5% per key, every stat weight 1). */
export function codeMainReroll(): MainRerollConfig {
  return { on: true, gold: 10, bossPct: 5, weight: {} };
}
const CODE = codeMainReroll();

export function mergeMainReroll(t: MainRerollTuning | undefined): MainRerollConfig {
  const c = codeMainReroll();
  if (!t) return c;
  if (t.on !== undefined) c.on = t.on;
  if (t.gold !== undefined) c.gold = t.gold;
  if (t.bossPct !== undefined) c.bossPct = t.bossPct;
  if (t.weight) c.weight = { ...t.weight };
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const KEYS = ['on', 'gold', 'bossPct', 'weight'] as const;
const NAME = 'สุ่มค่าหลัก';

/**
 * Checks the `mainReroll` part of a balance tuning (see checkBalance): strict = errors for anything wrong, else wrong
 * entries are dropped. Values equal to the code are left out. Returns the clean tuning (undefined = nothing differs).
 */
export function checkMainRerollTuning(x: unknown, strict: boolean): { tuning: MainRerollTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: `ค่า${NAME}ไม่ถูกต้อง` } : { tuning: undefined };
  if (strict) {
    const extra = Object.keys(x).find((k) => !(KEYS as readonly string[]).includes(k));
    if (extra) return { error: `${NAME}: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const out: MainRerollTuning = {};
  if (x.on !== undefined) {
    if (typeof x.on !== 'boolean') {
      if (strict) return { error: `${NAME}: สวิตช์ต้องเป็นเปิด/ปิด` };
    } else if (x.on !== CODE.on) out.on = x.on;
  }
  for (const k of ['gold', 'bossPct'] as const) {
    const v = x[k];
    if (v === undefined) continue;
    const [lo, hi] = MAIN_REROLL_RANGE[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
      if (strict) return { error: `${NAME}: ${k === 'gold' ? 'ตัวคูณทอง' : 'โอกาสดรอปจากบอส'}ต้องอยู่ระหว่าง ${lo}–${hi}` };
      continue;
    }
    const r = round(v, k === 'gold' ? 2 : 3);
    if (r !== CODE[k]) out[k] = r;
  }
  if (x.weight !== undefined) {
    if (!isObj(x.weight)) {
      if (strict) return { error: `${NAME}: น้ำหนักสุ่มไม่ถูกต้อง` };
    } else {
      const w: Partial<Record<StatKey, number>> = {};
      const [lo, hi] = MAIN_REROLL_RANGE.weight;
      for (const [k, v] of Object.entries(x.weight)) {
        if (!(STAT_KEYS as readonly string[]).includes(k) || typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
          if (strict) return { error: `${NAME}: น้ำหนักสุ่มต้องเป็นตัวเลข ${lo}–${hi}` };
          continue;
        }
        const r = round(v, 2);
        if (r !== 1) w[k as StatKey] = r;
      }
      if (Object.keys(w).length) out.weight = w;
    }
  }
  const ordered: MainRerollTuning = {};
  for (const k of KEYS) if (out[k] !== undefined) (ordered as Record<string, unknown>)[k] = out[k];
  return { tuning: Object.keys(ordered).length ? ordered : undefined };
}

/** Audit lines of what differs between two configs. */
export function mainRerollChanges(a: MainRerollConfig, b: MainRerollConfig): string[] {
  const out: string[] = [];
  if (a.on !== b.on) out.push(`${NAME} ${a.on ? 'เปิด' : 'ปิด'} → ${b.on ? 'เปิด' : 'ปิด'}`);
  if (a.gold !== b.gold) out.push(`${NAME} ตัวคูณทอง ×${a.gold} → ×${b.gold}`);
  if (a.bossPct !== b.bossPct) out.push(`${NAME} หินดรอปจากบอส ${a.bossPct}% → ${b.bossPct}%`);
  for (const k of STAT_KEYS) {
    const x = a.weight[k] ?? 1, y = b.weight[k] ?? 1;
    if (x !== y) out.push(`${NAME} น้ำหนัก ${STAT_LABEL[k]} ${x} → ${y}`);
  }
  return out;
}
