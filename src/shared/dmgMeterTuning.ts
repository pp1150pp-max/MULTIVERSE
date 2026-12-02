// The damage meter (owner 2026-12-02, docs/systems/dmg-meter.md): a small in-game window showing the real damage your
// own character dealt, skill by skill (basic attack, burn/poison ticks, element reactions, reflected damage). The Sim
// counts it (sim/dmgMeter.ts) and the server sends it only to its owner, only while the window is open.
// Who may open it: staff whose role has the `dmgMeter` tool (/admin → สิทธิ์), plus everybody when `all` is on.
// Tuned on /admin → ปรับสมดุล → "มิเตอร์ดาเมจ", saved inside the balance tuning (`BalanceTuning.dmgMeter`), only what differs from the code.

export interface DmgMeterConfig {
  /** Server-wide switch: off = nobody has the meter (the button hides, nothing is counted or sent). */
  on: boolean;
  /** Every player may open it (guests too); off = only staff with the `dmgMeter` tool. */
  all: boolean;
  /** Seconds without a hit that end a fight: the next hit starts "the last fight" afresh, and the gap is not fight time. */
  fightGap: number;
  /** Seconds between two meter updates sent to an open window. */
  sendSec: number;
}

/** What is saved: only what differs from the code. */
export type DmgMeterTuning = Partial<DmgMeterConfig>;

export const DMG_METER_RANGE = {
  fightGap: [1, 60],
  sendSec: [0.5, 5],
} as const satisfies Record<string, readonly [number, number]>;
export const DMG_METER_NUM_NAME: Record<keyof typeof DMG_METER_RANGE, string> = {
  fightGap: 'มิเตอร์ดาเมจ: ไม่ตีเกินกี่วิ = จบการต่อสู้ (วิ)',
  sendSec: 'มิเตอร์ดาเมจ: ส่งตัวเลขใหม่ทุก (วิ)',
};
export const DMG_METER_FLAG_NAME = {
  on: 'มิเตอร์ดาเมจ (ทั้งเซิร์ฟ)',
  all: 'ผู้เล่นทุกคนเปิดมิเตอร์ดาเมจได้ (ปิด = เฉพาะแอดมินที่มีสิทธิ์)',
} as const;
type Flag = keyof typeof DMG_METER_FLAG_NAME;
const FLAGS = Object.keys(DMG_METER_FLAG_NAME) as Flag[];
const NUMS = Object.keys(DMG_METER_RANGE) as (keyof typeof DMG_METER_RANGE)[];

/** The code's own numbers (a fresh copy): on, staff only (owner 2026-12-02), a fight ends after 5 s without a hit, sent every second. */
export function codeDmgMeter(): DmgMeterConfig {
  return { on: true, all: false, fightGap: 5, sendSec: 1 };
}
const CODE = codeDmgMeter();

export function mergeDmgMeter(t: DmgMeterTuning | undefined): DmgMeterConfig {
  const c = codeDmgMeter();
  if (!t) return c;
  for (const k of FLAGS) if (t[k] !== undefined) c[k] = t[k]!;
  for (const k of NUMS) if (t[k] !== undefined) c[k] = t[k]!;
  return c;
}

/** May this player open the meter: the switch is on and everybody may, or their staff role has the tool. */
export function meterAllowed(c: DmgMeterConfig, staffTool: boolean): boolean {
  return c.on && (c.all || staffTool);
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Checks the `dmgMeter` part of a balance tuning (see checkBalance); values equal to the code are left out. */
export function checkDmgMeterTuning(x: unknown, strict: boolean): { tuning: DmgMeterTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: 'ค่ามิเตอร์ดาเมจไม่ถูกต้อง' } : { tuning: undefined };
  const TOP: string[] = [...FLAGS, ...NUMS];
  if (strict) {
    const extra = Object.keys(x).find((k) => !TOP.includes(k));
    if (extra) return { error: `มิเตอร์ดาเมจ: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const out: DmgMeterTuning = {};
  for (const k of FLAGS) {
    const v = x[k];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      if (strict) return { error: `${DMG_METER_FLAG_NAME[k]} ต้องเป็นเปิด/ปิด` };
      continue;
    }
    if (v !== CODE[k]) out[k] = v;
  }
  for (const k of NUMS) {
    const v = x[k];
    if (v === undefined) continue;
    const [lo, hi] = DMG_METER_RANGE[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
      if (strict) return { error: `${DMG_METER_NUM_NAME[k]} ต้องอยู่ระหว่าง ${lo} ถึง ${hi}` };
      continue;
    }
    const n = round3(v);
    if (n !== CODE[k]) out[k] = n;
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** Audit lines of what differs between two configs. */
export function dmgMeterChanges(a: DmgMeterConfig, b: DmgMeterConfig): string[] {
  const onOff = (v: boolean) => (v ? 'เปิด' : 'ปิด');
  const out: string[] = [];
  for (const k of FLAGS) if (a[k] !== b[k]) out.push(`${DMG_METER_FLAG_NAME[k]} ${onOff(a[k])} → ${onOff(b[k])}`);
  for (const k of NUMS) if (a[k] !== b[k]) out.push(`${DMG_METER_NUM_NAME[k]} ${a[k]} → ${b[k]}`);
  return out;
}
