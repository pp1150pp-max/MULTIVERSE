// The in-game camera zoom (owner 2026-12-10, docs/systems/world-and-ui.md): the standard zoom, and the ease back to
// it after the player zooms out further (mouse wheel / pinch). Zooming in closer than the standard stays. Tuned on
// /admin → ปรับสมดุล → "กล้องในเกม", saved inside the balance tuning (`BalanceTuning.camera`), only what differs from
// the code. Browser side only.

export interface CameraConfig {
  /** Zoomed out past the standard, the camera glides back after `delaySec`. Off = stays where the player put it (as before). */
  snapBack: boolean;
  /** The standard zoom: world units shown top to bottom (follows the window height, so the framing matches on any screen). Was 17. */
  view: number;
  /** Seconds after the last wheel tick / pinch lift before the glide back starts. */
  delaySec: number;
  /** How fast the glide is (per second; 4 ≈ 90% of the way back in 0.6 s). */
  returnRate: number;
  /** Clouds around the screen edge while zoomed out (cloudEdge.ts): none at the standard, thickest at the furthest zoom. */
  cloudOn: boolean;
  /** How thick the clouds get at the furthest zoom (% opacity). */
  cloudPct: number;
  /** How many clouds on the field (more = thicker sky; 4× the first try, owner 2026-12-10). */
  cloudCount: number;
  /** A faint white haze over the whole screen, thickest at the furthest zoom (% opacity). */
  hazePct: number;
}

/** What is saved: only what differs from the code. */
export type CameraTuning = Partial<CameraConfig>;

/** The closest and furthest zoom the wheel / pinch can reach (world units top to bottom). */
export const CAMERA_MIN_VIEW = 10;
export const CAMERA_MAX_VIEW = 28;
/** The most clouds /admin may ask for. */
export const CLOUD_MAX = 300;

export const CAMERA_RANGE = {
  view: [CAMERA_MIN_VIEW, CAMERA_MAX_VIEW],
  delaySec: [0, 10],
  returnRate: [1, 30],
  cloudPct: [0, 100],
  cloudCount: [0, CLOUD_MAX],
  hazePct: [0, 100],
} as const satisfies Record<string, readonly [number, number]>;
export const CAMERA_NUM_NAME: Record<keyof typeof CAMERA_RANGE, string> = {
  view: `ซูมมาตรฐาน (หน่วยโลกที่เห็นบนลงล่าง น้อย = ใกล้ ${CAMERA_MIN_VIEW}–${CAMERA_MAX_VIEW} เดิม 17)`,
  delaySec: 'รอก่อนเลื่อนกลับ (วิ หลังหมุนล้อ/ยกนิ้วครั้งสุดท้าย)',
  returnRate: 'ความเร็วเลื่อนกลับ (มาก = เร็ว 4 ≈ เกือบถึงใน 0.6 วิ)',
  cloudPct: 'เมฆขอบจอหนาสุดตอนซูมออกสุด (%)',
  cloudCount: `จำนวนก้อนเมฆ (0–${CLOUD_MAX})`,
  hazePct: 'ฟิลเตอร์ขาวจาง ๆ ทั้งจอ หนาสุดตอนซูมออกสุด (%)',
};
export const CAMERA_FLAG_NAME = {
  snapBack: 'ซูมออกไกลกว่ามาตรฐานแล้วกล้องเลื่อนกลับเอง (ปิด = ค้างที่ผู้เล่นซูมไว้แบบเดิม)',
  cloudOn: 'ซูมออกแล้วมีเมฆลอยรอบขอบจอ เหมือนมองจากที่สูง (ซูมเข้าค่อย ๆ จางจนหายที่ซูมมาตรฐาน)',
} as const;
type Flag = keyof typeof CAMERA_FLAG_NAME;
const FLAGS = Object.keys(CAMERA_FLAG_NAME) as Flag[];
const NUMS = Object.keys(CAMERA_RANGE) as (keyof typeof CAMERA_RANGE)[];

/** The code's own numbers (a fresh copy): the Nexus City shot (character ~140 px on a 913 px high window), back after 1 s. */
export function codeCamera(): CameraConfig {
  return { snapBack: true, view: 12.2, delaySec: 1, returnRate: 4, cloudOn: true, cloudPct: 80, cloudCount: 120, hazePct: 18 };
}
const CODE = codeCamera();

export function mergeCamera(t: CameraTuning | undefined): CameraConfig {
  const c = codeCamera();
  if (!t) return c;
  for (const k of FLAGS) if (t[k] !== undefined) c[k] = t[k]!;
  for (const k of NUMS) if (t[k] !== undefined) c[k] = t[k]!;
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** Checks the `camera` part of a balance tuning (see checkBalance); values equal to the code are left out. */
export function checkCameraTuning(x: unknown, strict: boolean): { tuning: CameraTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: 'ค่ากล้องในเกมไม่ถูกต้อง' } : { tuning: undefined };
  const TOP: string[] = [...FLAGS, ...NUMS];
  if (strict) {
    const extra = Object.keys(x).find((k) => !TOP.includes(k));
    if (extra) return { error: `กล้องในเกม: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const out: CameraTuning = {};
  for (const k of FLAGS) {
    const v = x[k];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      if (strict) return { error: `${CAMERA_FLAG_NAME[k]} ต้องเป็นเปิด/ปิด` };
      continue;
    }
    if (v !== CODE[k]) out[k] = v;
  }
  for (const k of NUMS) {
    const v = x[k];
    if (v === undefined) continue;
    const [lo, hi] = CAMERA_RANGE[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
      if (strict) return { error: `${CAMERA_NUM_NAME[k]} ต้องอยู่ระหว่าง ${lo} ถึง ${hi}` };
      continue;
    }
    const n = Math.round(v * 10) / 10;
    if (n !== CODE[k]) out[k] = n;
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** Audit lines of what differs between two configs. */
export function cameraChanges(a: CameraConfig, b: CameraConfig): string[] {
  const onOff = (v: boolean) => (v ? 'เปิด' : 'ปิด');
  const out: string[] = [];
  for (const k of FLAGS) if (a[k] !== b[k]) out.push(`${CAMERA_FLAG_NAME[k]} ${onOff(a[k])} → ${onOff(b[k])}`);
  for (const k of NUMS) if (a[k] !== b[k]) out.push(`${CAMERA_NUM_NAME[k]} ${a[k]} → ${b[k]}`);
  return out;
}
