// The stat lock stone (หินกันเปลี่ยนสเตตัส, owner 2026-12-02, docs/systems/items-and-forge.md): at the blacksmith's two
// rerolls the player ticks the lines to keep; each reroll then costs extra lock stones and more gold, both by how many lines
// are locked (owner: stones 1/2/4/8, gold ×2/×3/×4/×5). Tuned on /admin → ปรับสมดุล → card "หินกันเปลี่ยนสเตตัส", saved
// inside the balance tuning (`BalanceTuning.lock`), only what differs from the code. No imports: balance.ts depends on this.

/** Longest lock table: the most lines one item can have locked (a legendary in "สุ่มค่าตัวเลข" has about 6 lines). */
export const LOCK_ROWS = 6;

export interface LockConfig {
  /** The whole system. Off = no tick boxes, the server refuses locks (plain rerolls still work). */
  on: boolean;
  /** Allowed in "สุ่มสเตตัส" (stat) and "สุ่มค่าตัวเลข" (values). */
  stat: boolean;
  values: boolean;
  /** Allowed in "สุ่มค่าหลัก" (owner 2026-12-05). */
  main: boolean;
  /** Most lines locked in one reroll (1..LOCK_ROWS). */
  maxLock: number;
  /** Lock stones per reroll by lines locked (index 0 = 1 line). */
  stones: number[];
  /** Gold multiplier on the reroll's price by lines locked (index 0 = 1 line). */
  gold: number[];
  /** Chance in % that a boss drops one, per key (drop scrolls count). */
  bossPct: number;
}

export interface LockTuning {
  on?: boolean;
  stat?: boolean;
  values?: boolean;
  main?: boolean;
  maxLock?: number;
  stones?: number[];
  gold?: number[];
  bossPct?: number;
}

export const LOCK_RANGE = {
  maxLock: [1, LOCK_ROWS],
  stones: [1, 999],
  gold: [1, 1000],
  bossPct: [0, 100],
} as const satisfies Record<string, readonly [number, number]>;

/** The code's numbers (owner 2026-12-02). */
export function codeLock(): LockConfig {
  return {
    on: true,
    stat: true,
    values: true,
    main: true,
    maxLock: 4,
    stones: [1, 2, 4, 8, 16, 32],
    gold: [2, 3, 4, 5, 6, 7],
    bossPct: 5,
  };
}
const CODE = codeLock();

export function mergeLock(t: LockTuning | undefined): LockConfig {
  const c = codeLock();
  if (!t) return c;
  if (t.on !== undefined) c.on = t.on;
  if (t.stat !== undefined) c.stat = t.stat;
  if (t.values !== undefined) c.values = t.values;
  if (t.main !== undefined) c.main = t.main;
  if (t.maxLock !== undefined) c.maxLock = t.maxLock;
  if (t.stones) c.stones = [...t.stones];
  if (t.gold) c.gold = [...t.gold];
  if (t.bossPct !== undefined) c.bossPct = t.bossPct;
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const FLAGS = ['on', 'stat', 'values', 'main'] as const;
const FLAG_NAME: Record<(typeof FLAGS)[number], string> = { on: 'สวิตช์ทั้งระบบ', stat: 'ใช้กับสุ่มสเตตัส', values: 'ใช้กับสุ่มค่าตัวเลข', main: 'ใช้กับสุ่มค่าหลัก' };
const KEYS = [...FLAGS, 'maxLock', 'stones', 'gold', 'bossPct'] as const;

/**
 * Checks the `lock` part of a balance tuning (see checkBalance): strict = errors for anything wrong, else wrong entries
 * are dropped. Values equal to the code are left out. Returns the clean tuning (undefined = nothing differs).
 */
export function checkLockTuning(x: unknown, strict: boolean): { tuning: LockTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: 'ค่าหินกันเปลี่ยนสเตตัสไม่ถูกต้อง' } : { tuning: undefined };
  if (strict) {
    const extra = Object.keys(x).find((k) => !(KEYS as readonly string[]).includes(k));
    if (extra) return { error: `หินกันเปลี่ยนสเตตัส: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const out: LockTuning = {};
  for (const k of FLAGS) {
    const v = x[k];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      if (strict) return { error: `หินกันเปลี่ยนสเตตัส: ${FLAG_NAME[k]} ต้องเป็นเปิด/ปิด` };
      continue;
    }
    if (v !== CODE[k]) out[k] = v;
  }
  if (x.maxLock !== undefined) {
    const v = x.maxLock;
    const [lo, hi] = LOCK_RANGE.maxLock;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) {
      if (strict) return { error: `หินกันเปลี่ยนสเตตัส: ล็อกได้สูงสุดต้องเป็นจำนวนเต็ม ${lo}–${hi}` };
    } else if (v !== CODE.maxLock) out.maxLock = v;
  }
  for (const k of ['stones', 'gold'] as const) {
    const a = x[k];
    if (a === undefined) continue;
    const [lo, hi] = LOCK_RANGE[k];
    const dec = k === 'stones' ? 0 : 2;
    const good = Array.isArray(a) && a.length === LOCK_ROWS
      && a.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi && (dec > 0 || Number.isInteger(n)));
    if (!good) {
      const name = k === 'stones' ? 'หินต่อจำนวนแถวที่ล็อก' : 'ตัวคูณทองต่อจำนวนแถวที่ล็อก';
      if (strict) return { error: `หินกันเปลี่ยนสเตตัส: ${name} ต้องมี ${LOCK_ROWS} ช่อง เป็น${dec ? 'ตัวเลข' : 'จำนวนเต็ม'} ${lo}–${hi}` };
      continue;
    }
    const r = (a as number[]).map((n) => round(n, dec));
    if (r.some((n, i) => n !== CODE[k][i])) out[k] = r;
  }
  if (x.bossPct !== undefined) {
    const v = x.bossPct;
    const [lo, hi] = LOCK_RANGE.bossPct;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
      if (strict) return { error: `หินกันเปลี่ยนสเตตัส: โอกาสดรอปจากบอสต้องอยู่ระหว่าง ${lo}–${hi}%` };
    } else if (round(v, 3) !== CODE.bossPct) out.bossPct = round(v, 3);
  }
  const ordered: LockTuning = {};
  for (const k of KEYS) if (out[k] !== undefined) (ordered as Record<string, unknown>)[k] = out[k];
  return { tuning: Object.keys(ordered).length ? ordered : undefined };
}

const onOff = (b: boolean) => (b ? 'เปิด' : 'ปิด');

/** Audit lines of what differs between two configs. */
export function lockChanges(a: LockConfig, b: LockConfig): string[] {
  const out: string[] = [];
  for (const k of FLAGS) if (a[k] !== b[k]) out.push(`หินกันเปลี่ยนสเตตัส ${FLAG_NAME[k]} ${onOff(a[k])} → ${onOff(b[k])}`);
  if (a.maxLock !== b.maxLock) out.push(`หินกันเปลี่ยนสเตตัส ล็อกได้สูงสุด ${a.maxLock} → ${b.maxLock} แถว`);
  if (a.stones.join() !== b.stones.join()) out.push(`หินกันเปลี่ยนสเตตัส หินต่อแถวที่ล็อก ${a.stones.join('/')} → ${b.stones.join('/')}`);
  if (a.gold.join() !== b.gold.join()) out.push(`หินกันเปลี่ยนสเตตัส ตัวคูณทอง ${a.gold.map((n) => `×${n}`).join('/')} → ${b.gold.map((n) => `×${n}`).join('/')}`);
  if (a.bossPct !== b.bossPct) out.push(`หินกันเปลี่ยนสเตตัส โอกาสดรอปจากบอส ${a.bossPct}% → ${b.bossPct}%`);
  return out;
}
