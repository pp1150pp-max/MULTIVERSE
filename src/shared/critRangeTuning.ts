// Crit lines on items: a fixed T1 top instead of growing with item level (owner 2026-11-30,
// docs/systems/items-and-forge.md). A crit line rolled under these rules carries `cv: 1` (StatLine); lines without it
// keep the old formula for good. The /admin "ปรับสมดุล" tab tunes it (BalanceTuning.critRange), saved only where it
// differs from the code. The switch only decides how NEW crit lines roll (drops, shops, chests, rerolls, admin-made);
// lines already marked are always measured with the numbers in use (owner: their labels follow the new numbers).
// No imports from data/items (it imports this).

export interface CritRangeConfig {
  /** New crit lines roll with these rules (off = the old formula: base × level growth × rarity). */
  on: boolean;
  /** T1's top in % for a main crit line (a necklace's own crit, a weapon's locked crit), legendary, full step. */
  main: number;
  /** T1's top in % for an extra crit line, legendary, full step. */
  extra: number;
  /** % of the top per rarity: common, uncommon, rare, epic, legendary. */
  rarity: number[];
  /** Item level edges: up to lv[0] uses pct[0], up to lv[1] pct[1], up to lv[2] pct[2], above pct[3]. */
  lv: number[];
  /** % of the top per level step (4: one more than `lv`). */
  pct: number[];
}

export type CritRangeTuning = Partial<CritRangeConfig>;

export function codeCritRange(): CritRangeConfig {
  return { on: true, main: 5, extra: 3, rarity: [60, 70, 80, 90, 100], lv: [10, 20, 30], pct: [40, 60, 80, 100] };
}
const CODE = codeCritRange();

export const CRIT_RANGE_RANGE = {
  top: [0.1, 100],
  rarity: [1, 200],
  lv: [1, 80],
  pct: [1, 200],
} as const;

export const CRIT_RARITY_NAME = ['ธรรมดา', 'ไม่ธรรมดา', 'หายาก', 'มหากาพย์', 'ตำนาน'] as const;

export function mergeCritRange(t: CritRangeTuning | undefined): CritRangeConfig {
  const c = codeCritRange();
  if (!t) return c;
  return {
    on: t.on ?? c.on,
    main: t.main ?? c.main,
    extra: t.extra ?? c.extra,
    rarity: [...(t.rarity ?? c.rarity)],
    lv: [...(t.lv ?? c.lv)],
    pct: [...(t.pct ?? c.pct)],
  };
}

/** % of the top at this item level (the level step it falls in). */
export function critLevelPct(c: CritRangeConfig, level: number): number {
  for (let i = 0; i < c.lv.length; i++) if (level <= c.lv[i]) return c.pct[i];
  return c.pct[c.lv.length];
}

/** The key of the numbers (not the switch) a marked line is measured with: '' = the code's, else names them. */
export function critRangeKey(c: CritRangeConfig): string {
  const same = c.main === CODE.main && c.extra === CODE.extra && sameArr(c.rarity, CODE.rarity) && sameArr(c.lv, CODE.lv) && sameArr(c.pct, CODE.pct);
  return same ? '' : `${c.main},${c.extra}|${c.rarity.join(',')}|${c.lv.join(',')}|${c.pct.join(',')}`;
}

const sameArr = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const round2 = (n: number) => Math.round(n * 100) / 100;
const KEYS = ['on', 'main', 'extra', 'rarity', 'lv', 'pct'];

/** Checks `BalanceTuning.critRange`: strict = errors for anything wrong, else wrong entries are dropped. Code values are left out. */
export function checkCritRangeTuning(x: unknown, strict: boolean): { tuning: CritRangeTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: 'ค่าช่วงคริบนไอเทมไม่ถูกต้อง' } : { tuning: undefined };
  if (strict) {
    const extra = Object.keys(x).find((k) => !KEYS.includes(k));
    if (extra) return { error: `ช่วงคริบนไอเทม: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const out: CritRangeTuning = {};
  const fail = (msg: string) => (strict ? { error: `ช่วงคริบนไอเทม: ${msg}` } : null);
  if (x.on !== undefined) {
    if (typeof x.on !== 'boolean') { const f = fail('สวิตช์ต้องเป็นเปิด/ปิด'); if (f) return f; }
    else if (x.on !== CODE.on) out.on = x.on;
  }
  for (const k of ['main', 'extra'] as const) {
    const v = x[k];
    if (v === undefined) continue;
    const [lo, hi] = CRIT_RANGE_RANGE.top;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
      const f = fail(`เพดาน T1 ${k === 'main' ? 'ค่าหลัก' : 'ค่าเสริม'} ต้องอยู่ระหว่าง ${lo} ถึง ${hi}`);
      if (f) return f;
      continue;
    }
    const n = round2(v);
    if (n !== CODE[k]) out[k] = n;
  }
  const arr = (k: 'rarity' | 'lv' | 'pct', len: number, range: readonly [number, number], whole: boolean, name: string): { error: string } | null => {
    const v = x[k];
    if (v === undefined) return null;
    const ok = Array.isArray(v) && v.length === len && v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= range[0] && n <= range[1] && (!whole || Number.isInteger(n)));
    if (!ok) return fail(`${name} ต้องเป็นตัวเลข ${len} ช่อง ระหว่าง ${range[0]} ถึง ${range[1]}${whole ? ' (จำนวนเต็ม)' : ''}`);
    const nums = (v as number[]).map(round2);
    if (k === 'lv' && nums.some((n, i) => i > 0 && n <= nums[i - 1])) return fail('เลเวลขอบต้องเรียงจากน้อยไปมาก ไม่ซ้ำกัน');
    if (!sameArr(nums, CODE[k])) out[k] = nums;
    return null;
  };
  const e = arr('rarity', 5, CRIT_RANGE_RANGE.rarity, false, '% ต่อความหายาก')
    ?? arr('lv', 3, CRIT_RANGE_RANGE.lv, true, 'เลเวลขอบ')
    ?? arr('pct', 4, CRIT_RANGE_RANGE.pct, false, '% ต่อขั้นเลเวล');
  if (e) return e;
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** Audit lines of what differs between two configs. */
export function critRangeChanges(a: CritRangeConfig, b: CritRangeConfig): string[] {
  const out: string[] = [];
  const onOff = (v: boolean) => (v ? 'เปิด' : 'ปิด');
  if (a.on !== b.on) out.push(`ช่วงคริแบบเพดาน (ของใหม่) ${onOff(a.on)} → ${onOff(b.on)}`);
  if (a.main !== b.main) out.push(`เพดานคริ T1 ค่าหลัก ${a.main}% → ${b.main}%`);
  if (a.extra !== b.extra) out.push(`เพดานคริ T1 ค่าเสริม ${a.extra}% → ${b.extra}%`);
  if (!sameArr(a.rarity, b.rarity)) out.push(`เพดานคริ % ต่อความหายาก ${a.rarity.join('/')} → ${b.rarity.join('/')}`);
  if (!sameArr(a.lv, b.lv)) out.push(`เพดานคริ เลเวลขอบ ${a.lv.join('/')} → ${b.lv.join('/')}`);
  if (!sameArr(a.pct, b.pct)) out.push(`เพดานคริ % ต่อขั้นเลเวล ${a.pct.join('/')} → ${b.pct.join('/')}`);
  return out;
}
