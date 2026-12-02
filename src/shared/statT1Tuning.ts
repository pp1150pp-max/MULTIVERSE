// Stat lines on items: a T1 top table the owner sets in /admin (owner 2026-11-30, docs/systems/items-and-forge.md
// "ตาราง T1 สูงสุด"). Per stat × item-level band (Lv1–10 … 71–80, one number for the whole band): the legendary T1 top.
// One table for extra lines (every slot) and one per slot for its own (main) lines; the off-hand has one per class
// (scabbard / orb / ammo pouch). A line's whole range = T1 top × the rarity's % × the item stat multiplier, its lowest
// roll the tier table's floor of that, split by the tier widths as before. Saved only where it differs from the code
// (BalanceTuning.statT1). Off = the old formula (base × level growth × rarity, data/items.ts).
// No imports from data/items (it imports this).
import { STAT_LABEL, type StatKey } from './types';

export const T1_GROUPS = ['extra', 'weapon', 'helmet', 'armor', 'gloves', 'belt', 'boots', 'necklace', 'ring', 'scabbard', 'orb', 'pouch'] as const;
export type T1Group = (typeof T1_GROUPS)[number];
export const T1_GROUP_NAME: Record<T1Group, string> = {
  extra: 'ค่าเสริม (ทุกช่อง)', weapon: 'อาวุธ', helmet: 'หมวก', armor: 'เกราะ', gloves: 'ถุงมือ', belt: 'เข็มขัด', boots: 'รองเท้า',
  necklace: 'สร้อย', ring: 'แหวน', scabbard: 'มือรอง: ฝักดาบ', orb: 'มือรอง: ลูกแก้ว', pouch: 'มือรอง: ซองกระสุน',
};

/** A row of a table: a stat, or the weapon's locked crit line (`lockedCrit`, data/items.ts LOCKED_LINE). */
export type T1Row = StatKey | 'lockedCrit';
export const t1RowStat = (row: T1Row): StatKey => (row === 'lockedCrit' ? 'crit' : row);
export const T1_ROW_NAME = (row: T1Row): string => (row === 'lockedCrit' ? 'โอกาสคริ % (ประจำช่อง)' : STAT_LABEL[row]);

/** Number of level bands (data/items.ts TIER_BANDS: 1–10 … 71–80). */
export const T1_BANDS = 8;

/**
 * The code's numbers (owner 2026-11-30, the /admin mockup): the old formula's legendary T1 top at the end of each band,
 * with the slot's newest kind there (crit with the #611 T1 top). Order of rows = the order shown in /admin.
 */
export const CODE_T1: Readonly<Record<T1Group, Readonly<Partial<Record<T1Row, readonly number[]>>>>> = {
  extra: {
    atk: [11, 19, 28, 36, 45, 53, 62, 70],
    def: [19, 32, 46, 59, 73, 86, 100, 113],
    maxHp: [125, 226, 327, 428, 530, 631, 732, 833],
    maxMp: [84, 152, 219, 287, 354, 422, 489, 557],
    crit: [1.2, 1.8, 2.4, 3, 3, 3, 3, 3],
    critDmg: [24.5, 32.9, 41.3, 49.8, 58.2, 66.6, 75.1, 83.5],
    atkSpeed: [12.3, 15.7, 19.1, 22.4, 25.8, 29.2, 32.6, 35.9],
    moveSpeed: [16.5, 19.9, 23.3, 26.7, 30, 33.4, 36.8, 40.1],
    hpRegen: [6.4, 9.8, 13.2, 16.5, 19.9, 23.3, 26.7, 30],
    mpRegen: [6.4, 9.8, 13.2, 16.5, 19.9, 23.3, 26.7, 30],
    cdr: [1.9, 2.2, 2.6, 3, 3.4, 3.7, 4.1, 4.5],
    buffDur: [1.9, 2.2, 2.6, 3, 3.4, 3.7, 4.1, 4.5],
    armorPen: [1.9, 2.2, 2.6, 3, 3.4, 3.7, 4.1, 4.5],
    // Owner 2026-12-02: twice the other mods.
    dotRate: [3.8, 4.4, 5.2, 6, 6.8, 7.4, 8.2, 9],
  },
  weapon: {
    atk: [70, 199, 393, 652, 882, 1254, 1691, 2192],
    lockedCrit: [2, 3, 4, 5, 5, 5, 5, 5],
  },
  helmet: {
    def: [28, 66, 121, 192, 279, 382, 501, 636],
    maxHp: [56, 155, 302, 498, 743, 1036, 1378, 1768],
  },
  armor: {
    def: [42, 111, 212, 345, 511, 709, 939, 1202],
    maxHp: [126, 332, 665, 1112, 1671, 2344, 3131, 4031],
  },
  gloves: {
    atk: [7, 28, 60, 105, 162, 232, 313, 407],
    atkSpeed: [3.5, 11.1, 22.7, 38.3, 58, 81.8, 109.6, 141.4],
  },
  belt: {
    maxHp: [42, 122, 242, 402, 604, 845, 1127, 1450],
    def: [7, 22, 45, 77, 116, 164, 219, 283],
  },
  boots: {
    def: [21, 55, 106, 172, 255, 354, 470, 601],
    moveSpeed: [17.3, 21.4, 25.7, 30.1, 34.8, 39.7, 44.8, 50.1],
  },
  necklace: {
    maxMp: [42, 100, 181, 287, 418, 572, 751, 955],
    crit: [2, 3, 4, 5, 5, 5, 5, 5],
  },
  ring: {
    maxHp: [70, 199, 393, 652, 975, 1363, 1816, 2334],
  },
  scabbard: {
    def: [14, 39, 76, 125, 186, 259, 344, 442],
    hpRegen: [2.1, 5.5, 10.6, 17.2, 25.5, 35.4, 47, 60.1],
  },
  orb: {
    atk: [7, 22, 45, 77, 116, 164, 219, 283],
    mpRegen: [2.1, 5.5, 10.6, 17.2, 25.5, 35.4, 47, 60.1],
  },
  pouch: {
    atk: [6, 11, 30, 57, 93, 136, 188, 248],
    critDmg: [14, 33.2, 60.5, 95.8, 139.3, 190.8, 250.5, 318.2],
  },
};

/** The rows of a table, in the order shown. */
export const t1Rows = (g: T1Group): T1Row[] => Object.keys(CODE_T1[g]) as T1Row[];

/** % of the top per rarity in code: common, uncommon, rare, epic, legendary (shared by every stat). */
export const CODE_T1_RARITY: readonly number[] = [60, 70, 80, 90, 100];
export const T1_RARITY_NAME = ['ธรรมดา', 'ไม่ธรรมดา', 'หายาก', 'มหากาพย์', 'ตำนาน'] as const;

export const T1_RANGE = { cell: [0.1, 1_000_000], rarity: [1, 100] } as const;

/** Stats kept with one decimal (as items store them, data/items.ts DECIMAL); the rest whole numbers. */
const DECIMAL_STATS: ReadonlySet<StatKey> = new Set<StatKey>(['hpRegen', 'mpRegen', 'crit', 'critDmg', 'atkSpeed', 'moveSpeed', 'cdr', 'buffDur', 'armorPen', 'dotRate']);
export const t1Decimal = (row: T1Row): boolean => DECIMAL_STATS.has(t1RowStat(row));
/** A cell value rounded like its stat (0.1 or whole). */
export const roundT1 = (row: T1Row, v: number): number => (t1Decimal(row) ? Math.round(v * 10) / 10 : Math.round(v));

/** The table in use: the switch, rarity %, and every cell (code numbers with the owner's changes on top). */
export interface StatT1Config {
  on: boolean;
  rarity: number[];
  table: Record<T1Group, Partial<Record<T1Row, number[]>>>;
}

/**
 * Saved changes: the switch, rarity % (all 5) and single cells `group.row.band` (band 0 = Lv1–10) → value. Only what
 * differs from the code.
 */
export interface StatT1Tuning {
  on?: boolean;
  rarity?: number[];
  cells?: Record<string, number>;
}

/** Whether the code's switch is on (owner 2026-11-30: on right after the merge; old items follow on the next load / start). */
export const CODE_T1_ON = true;

export const cellKey = (g: T1Group, row: T1Row, band: number): string => `${g}.${row}.${band}`;

export function codeStatT1(): StatT1Config {
  const table = {} as StatT1Config['table'];
  for (const g of T1_GROUPS) {
    table[g] = {};
    for (const row of t1Rows(g)) table[g][row] = [...CODE_T1[g][row]!];
  }
  return { on: CODE_T1_ON, rarity: [...CODE_T1_RARITY], table };
}

export function mergeStatT1(t: StatT1Tuning | undefined): StatT1Config {
  const c = codeStatT1();
  if (!t) return c;
  if (t.on !== undefined) c.on = t.on;
  if (t.rarity) c.rarity = [...t.rarity];
  for (const [k, v] of Object.entries(t.cells ?? {})) {
    const p = parseCell(k);
    if (p) c.table[p.g][p.row]![p.band] = v;
  }
  return c;
}

/** The parts of a cell key, or null when it names no cell. */
function parseCell(k: string): { g: T1Group; row: T1Row; band: number } | null {
  const [g, row, b] = k.split('.');
  const band = Number(b);
  if (!(T1_GROUPS as readonly string[]).includes(g)) return null;
  if (!(row in CODE_T1[g as T1Group])) return null;
  if (!Number.isInteger(band) || band < 0 || band >= T1_BANDS || String(band) !== b) return null;
  return { g: g as T1Group, row: row as T1Row, band };
}

/** A config back to the saved form: only what differs from the code. */
export function statT1Tuning(c: StatT1Config): StatT1Tuning | undefined {
  const out: StatT1Tuning = {};
  if (c.on !== CODE_T1_ON) out.on = c.on;
  if (c.rarity.some((v, i) => v !== CODE_T1_RARITY[i])) out.rarity = [...c.rarity];
  const cells: Record<string, number> = {};
  for (const g of T1_GROUPS) {
    for (const row of t1Rows(g)) {
      c.table[g][row]!.forEach((v, band) => { if (v !== CODE_T1[g][row]![band]) cells[cellKey(g, row, band)] = v; });
    }
  }
  if (Object.keys(cells).length) out.cells = cells;
  return Object.keys(out).length ? out : undefined;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const KEYS = ['on', 'rarity', 'table', 'cells'];

/** Checks `BalanceTuning.statT1`: strict = errors for anything wrong, else wrong entries are dropped. Code values are left out. */
export function checkStatT1Tuning(x: unknown, strict: boolean): { tuning: StatT1Tuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  const fail = (msg: string) => (strict ? { error: `ตาราง T1: ${msg}` } : null);
  if (!isObj(x)) return strict ? { error: 'ค่าตาราง T1 สเตตัสไอเทมไม่ถูกต้อง' } : { tuning: undefined };
  if (strict) {
    const extra = Object.keys(x).find((k) => !KEYS.includes(k));
    if (extra) return { error: `ตาราง T1: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const c = codeStatT1();
  if (x.on !== undefined) {
    if (typeof x.on === 'boolean') c.on = x.on;
    else { const f = fail('สวิตช์ต้องเป็นเปิด/ปิด'); if (f) return f; }
  }
  if (x.rarity !== undefined) {
    const [lo, hi] = T1_RANGE.rarity;
    const v = x.rarity;
    if (Array.isArray(v) && v.length === 5 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi)) {
      c.rarity = v.map((n: number) => Math.round(n * 10) / 10);
    } else { const f = fail(`% ความหายากต้องเป็นตัวเลข 5 ช่อง ระหว่าง ${lo} ถึง ${hi}`); if (f) return f; }
  }
  // The whole table (a merged StatT1Config, as the /admin page checks its whole draft): every row as 8 numbers.
  if (x.table !== undefined) {
    if (!isObj(x.table)) { const f = fail('ตารางไม่ถูกต้อง'); if (f) return f; }
    else {
      const [lo, hi] = T1_RANGE.cell;
      for (const g of T1_GROUPS) {
        const tg = x.table[g];
        if (tg === undefined) continue;
        if (!isObj(tg)) { const f = fail(`${T1_GROUP_NAME[g]} ไม่ถูกต้อง`); if (f) return f; continue; }
        for (const row of t1Rows(g)) {
          const v = tg[row];
          if (v === undefined) continue;
          if (!Array.isArray(v) || v.length !== T1_BANDS || !v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi)) {
            const f = fail(`${T1_GROUP_NAME[g]} ${T1_ROW_NAME(row)} ต้องเป็นตัวเลข ${T1_BANDS} ช่อง ระหว่าง ${lo} ถึง ${hi}`);
            if (f) return f;
            continue;
          }
          c.table[g][row] = v.map((n: number) => Math.max(lo, roundT1(row, n)));
        }
      }
    }
  }
  if (x.cells !== undefined) {
    if (!isObj(x.cells)) { const f = fail('ตารางไม่ถูกต้อง'); if (f) return f; }
    else {
      const [lo, hi] = T1_RANGE.cell;
      for (const [k, v] of Object.entries(x.cells)) {
        const p = parseCell(k);
        if (!p) { const f = fail(`ไม่รู้จักช่อง "${k.slice(0, 30)}"`); if (f) return f; continue; }
        if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
          const f = fail(`${T1_GROUP_NAME[p.g]} ${T1_ROW_NAME(p.row)} ต้องอยู่ระหว่าง ${lo} ถึง ${hi}`);
          if (f) return f;
          continue;
        }
        c.table[p.g][p.row]![p.band] = Math.max(lo, roundT1(p.row, v));
      }
    }
  }
  return { tuning: statT1Tuning(c) };
}

const BAND_NAME = (b: number) => `Lv${b * 10 + 1}–${b * 10 + 10}`;

/** Audit lines of what differs between two configs. */
export function statT1Changes(a: StatT1Config, b: StatT1Config): string[] {
  const out: string[] = [];
  const onOff = (v: boolean) => (v ? 'เปิด' : 'ปิด');
  if (a.on !== b.on) out.push(`ตาราง T1 สเตตัสไอเทม ${onOff(a.on)} → ${onOff(b.on)}`);
  if (a.rarity.some((v, i) => v !== b.rarity[i])) out.push(`ตาราง T1 % ความหายาก ${a.rarity.join('/')} → ${b.rarity.join('/')}`);
  for (const g of T1_GROUPS) {
    for (const row of t1Rows(g)) {
      const x = a.table[g][row]!;
      const y = b.table[g][row]!;
      const moved = x.map((v, i) => (v !== y[i] ? `${BAND_NAME(i)} ${v} → ${y[i]}` : '')).filter(Boolean);
      if (moved.length) out.push(`T1 ${T1_GROUP_NAME[g]} ${T1_ROW_NAME(row)}: ${moved.join(' ')}`);
    }
  }
  return out;
}
