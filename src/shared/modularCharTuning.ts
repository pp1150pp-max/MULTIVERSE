// The modular (paper-doll) character (owner 2026-12-10, docs/systems/modular-char.md): the 3-page creation page and
// drawing each player from its look (hair, face, skin, outfit and weapon of its class). Tuned on /admin → ปรับสมดุล →
// "ตัวละครแยกชิ้น", saved inside the balance tuning (`BalanceTuning.modularChar`), only what differs from the code.
// Off = the old creation page and the old pictures for everyone (looks already chosen stay saved).

export interface ModularCharConfig {
  /** The whole system: the new creation / dressing page and the in-game drawing. Off in the code (owner 2026-12-10). */
  on: boolean;
  /** Long hair sways on your own character (owner 2026-12-10: only yours, others' hair is still). */
  sway: boolean;
  /** Blinking on your own character. */
  blink: boolean;
  /** Size against the old pictures, %. */
  sizePct: number;
  /** Moves the picture up (+) or down (−) against the feet, in hundredths of a world unit. */
  feetY: number;
  /** Plays the run cycle this much faster (%) than its frames say (the art's walk is slow next to the old run). */
  runPct: number;
}

export type ModularCharTuning = Partial<ModularCharConfig>;

export const MODULAR_RANGE = {
  sizePct: [50, 200],
  feetY: [-100, 100],
  runPct: [25, 400],
} as const satisfies Record<string, readonly [number, number]>;
export const MODULAR_NUM_NAME: Record<keyof typeof MODULAR_RANGE, string> = {
  sizePct: 'ขนาดตัวเทียบภาพเดิม (%)',
  feetY: 'เลื่อนภาพขึ้น(+)/ลง(−) เทียบเท้า (1/100 หน่วย)',
  runPct: 'ความเร็วท่าวิ่ง (%)',
};
export const MODULAR_FLAG_NAME = {
  on: 'เปิดตัวละครแยกชิ้น (หน้าสร้าง/แต่งตัวแบบใหม่ + วาดในเกมจากชิ้นส่วน) ปิด = หน้าสร้างเดิม ภาพเดิมทุกคน',
  sway: 'ผมพลิ้ว (เฉพาะตัวละครของตัวเอง)',
  blink: 'กะพริบตา (เฉพาะตัวละครของตัวเอง)',
} as const;
type Flag = keyof typeof MODULAR_FLAG_NAME;
const FLAGS = Object.keys(MODULAR_FLAG_NAME) as Flag[];
const NUMS = Object.keys(MODULAR_RANGE) as (keyof typeof MODULAR_RANGE)[];

/** The code's own numbers (a fresh copy): off, sway and blink on, size 100%, no shift, run 100%. */
export function codeModularChar(): ModularCharConfig {
  return { on: false, sway: true, blink: true, sizePct: 100, feetY: 0, runPct: 100 };
}
const CODE = codeModularChar();

export function mergeModularChar(t: ModularCharTuning | undefined): ModularCharConfig {
  const c = codeModularChar();
  if (!t) return c;
  for (const k of FLAGS) if (t[k] !== undefined) c[k] = t[k]!;
  for (const k of NUMS) if (t[k] !== undefined) c[k] = t[k]!;
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** Checks the `modularChar` part of a balance tuning (see checkBalance); values equal to the code are left out. */
export function checkModularCharTuning(x: unknown, strict: boolean): { tuning: ModularCharTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: 'ค่าตัวละครแยกชิ้นไม่ถูกต้อง' } : { tuning: undefined };
  if (strict) {
    const all: string[] = [...FLAGS, ...NUMS];
    const extra = Object.keys(x).find((k) => !all.includes(k));
    if (extra) return { error: `ตัวละครแยกชิ้น: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const out: ModularCharTuning = {};
  for (const k of FLAGS) {
    const v = x[k];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      if (strict) return { error: `${MODULAR_FLAG_NAME[k]} ต้องเป็นเปิด/ปิด` };
      continue;
    }
    if (v !== CODE[k]) out[k] = v;
  }
  for (const k of NUMS) {
    const v = x[k];
    if (v === undefined) continue;
    const [lo, hi] = MODULAR_RANGE[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
      if (strict) return { error: `${MODULAR_NUM_NAME[k]} ต้องอยู่ระหว่าง ${lo} ถึง ${hi}` };
      continue;
    }
    const n = Math.round(v);
    if (n !== CODE[k]) out[k] = n;
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** Audit lines of what differs between two configs. */
export function modularCharChanges(a: ModularCharConfig, b: ModularCharConfig): string[] {
  const onOff = (v: boolean) => (v ? 'เปิด' : 'ปิด');
  const out: string[] = [];
  for (const k of FLAGS) if (a[k] !== b[k]) out.push(`${MODULAR_FLAG_NAME[k]} ${onOff(a[k])} → ${onOff(b[k])}`);
  for (const k of NUMS) if (a[k] !== b[k]) out.push(`${MODULAR_NUM_NAME[k]} ${a[k]} → ${b[k]}`);
  return out;
}
