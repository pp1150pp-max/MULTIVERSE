// How each cosmetic sits and moves on a character (wings' height on the back, a mount's seat, a pet's
// follow distance, an aura's size...). Pure data and checks, no rendering: the code defaults are here,
// the owner can save server-wide changes from the /admin "ของแต่งตัว" tab (settings table), and the
// server sends them to every browser, which draws the cosmetics with them (src/client/cosmeticViews.ts).
//
// Saved as overrides only (cosmetic id → the fields that differ from the code default), so a cosmetic
// added later just uses its code defaults, and an old database with nothing saved uses the code as is.
import { COSMETICS, cosById, type CosSlot } from './data/cosmetics';

/** Slots with a tuning (title sets are name frames and chat bubbles, no 3D placement). */
export type TunedSlot = Exclude<CosSlot, 'title' | 'orb' | 'skin'>;
export const TUNED_SLOTS: readonly TunedSlot[] = ['wings', 'mount', 'pet', 'aura', 'levelup', 'dash'];

/**
 * One field: a number with its range and slider step, an on/off switch, or a colour (stored as a whole number
 * 0–0xFFFFFF so the values stay numbers; colorHex / colorNum convert). `label` is the admin's Thai name.
 */
export type TuneField =
  | { kind: 'num'; min: number; max: number; step: number; label: string }
  | { kind: 'bool'; label: string }
  | { kind: 'color'; label: string };

const num = (min: number, max: number, step: number, label: string): TuneField => ({ kind: 'num', min, max, step, label });
const bool = (label: string): TuneField => ({ kind: 'bool', label });
const color = (label: string): TuneField => ({ kind: 'color', label });

/** A colour field's value as '#rrggbb'. */
export const colorHex = (v: unknown): string => '#' + ((typeof v === 'number' ? v : 0) & 0xffffff).toString(16).padStart(6, '0');
/** '#rrggbb' as a colour field's value (anything else: undefined). */
export const colorNum = (hex: unknown): number | undefined =>
  typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : undefined;

/** Every field of each slot (the admin sliders use the same ranges; the server checks against them). */
export const COS_TUNE_FIELDS: Record<TunedSlot, Record<string, TuneField>> = {
  wings: {
    h: num(0.3, 3, 0.025, 'ขนาด (ความสูงภาพ)'),
    root: num(0, 1, 0.01, 'โคนปีกอยู่ที่กี่ส่วนของความสูงภาพ (จากล่าง)'),
    backStand: num(0, 2.5, 0.02, 'ความสูงกลางหลัง ตอนยืน'),
    backSeat: num(0, 2.5, 0.02, 'ความสูงกลางหลัง ตอนนั่งขี่ (จากอาน)'),
    back: num(-0.6, 0.8, 0.02, 'ถอยไปข้างหลัง (มองด้านข้าง)'),
    shift: num(-1, 1, 0.01, 'ขยับซ้าย/ขวาบนจอ (บวก = ขวา, หันซ้ายกลับด้านให้เอง)'),
    depth: num(0, 0.5, 0.01, 'ระยะวาดหลังตัว (หรือทับหลัง) ห่างเท่าไร'),
    overBack: bool('หันหลังให้กล้อง: ปีกวาดทับหลัง (ปิด = หลังตัวเสมอ)'),
    // The near wing drawn over the body (a copy of the wings cut at the body's middle, #211).
    // Wings from a single-wing picture, mirrored into the pair (owner 2026-11-12, wingPair.ts). Used when
    // public/assets/sprites/paper/cosmetics/<id>_one.png exists; the fields above are for the old pair picture.
    oneSize: num(0.3, 2.5, 0.01, 'ปีกข้างเดียว: ขนาด (คูณ)'),
    oneBack: num(0, 2.5, 0.01, 'ปีกข้างเดียว: ความสูงโคนปีก ตอนยืน'),
    oneBackSeat: num(0, 2.5, 0.01, 'ปีกข้างเดียว: ความสูงโคนปีก ตอนนั่งขี่ (จากอาน)'),
    oneTilt: num(0, 0.8, 0.01, 'ปีกข้างเดียว: มุมเอียงตอนหันเฉียง'),
    oneSqueeze: num(0.3, 1, 0.01, 'ปีกข้างเดียว: ปีกข้างไกลแคบลงตอนหันเฉียง (คูณ)'),
    oneDepth: num(0, 0.5, 0.01, 'ปีกข้างเดียว: ระยะวาดหลังตัว / ทับหลัง'),
    nearSide: bool('หันข้าง: ปีกข้างใกล้วาดทับหน้าตัว'),
    nearFrontDiag: bool('หันเฉียงเข้ากล้อง: ปีกข้างใกล้วาดทับหน้าตัว'),
    nearBackDiag: bool('หันเฉียงหลัง: ปีกข้างใกล้วาดทับหน้าตัว'),
    nearCut: num(-0.8, 0.8, 0.01, 'ปีกข้างใกล้: เส้นตัด เลื่อนจากกลางตัว (บวก = ไปทางหลัง)'),
    nearDepth: num(0, 0.5, 0.01, 'ปีกข้างใกล้: วาดหน้าตัว ห่างเท่าไร'),
    flap: num(0, 20, 0.5, 'ความเร็วกระพือ ตอนยืน'),
    flapWalk: num(0, 25, 0.5, 'ความเร็วกระพือ ตอนเดิน'),
  },
  mount: {
    h: num(0.3, 3.5, 0.05, 'ขนาด (ความสูงภาพ)'),
    seat: num(0, 1.5, 0.02, 'ความสูงที่นั่ง'),
    shift: num(-1, 1, 0.01, 'ขยับซ้าย/ขวาบนจอ (บวก = ขวา, หันซ้ายกลับด้านให้เอง)'),
    headOnLift: num(0, 0.8, 0.02, 'ที่นั่งยกเพิ่ม ตอนหันหน้าเข้ากล้องตรง ๆ'),
    front: num(-0.5, 0.5, 0.01, 'หัวสัตว์ขี่วาดหน้าผู้ขี่ ห่างเท่าไร (ตอนหันเข้ากล้อง)'),
    cutFrontDiag: bool('ตัด 2 ส่วน ตอนหันเฉียงเข้ากล้อง (ส่วนหัวหน้าผู้ขี่)'),
    cutSide: bool('ตัด 2 ส่วน ตอนหันข้าง (ส่วนหัวหน้าผู้ขี่)'),
    cutBackDiag: bool('ตัด 2 ส่วน ตอนหันเฉียงหลัง (ส่วนหางหน้าผู้ขี่)'),
    splitFront: num(-0.5, 0.5, 0.01, 'ส่วนที่ตัดวาดหน้าผู้ขี่ ห่างเท่าไร'),
    frontDiag: bool('ไม่ตัดตอนเฉียงเข้ากล้อง: หัวทั้งตัวอยู่หน้าผู้ขี่'),
    behind: num(-0.5, 0.5, 0.01, 'สัตว์ขี่วาดหลังผู้ขี่ ห่างเท่าไร (ตอนหันข้าง/หลัง)'),
    under: bool('อยู่ใต้เท้าเสมอ (แบบบอร์ด ไม่สลับหน้า/หลัง)'),
    underBehind: num(0, 0.5, 0.01, 'ระยะวาดหลังผู้ขี่ ตอนอยู่ใต้เท้า'),
    board: bool('ท่ายืนบนบอร์ด (ปิด = นั่งคร่อม)'),
    anim: num(0, 25, 0.5, 'ความเร็วขยับขา'),
    riderSword: num(0.8, 1.8, 0.01, 'ขยายตอนขี่ (คน + สัตว์ขี่ + ปีก): นักดาบ (คูณ)'),
    riderMage: num(0.8, 1.8, 0.01, 'ขยายตอนขี่ (คน + สัตว์ขี่ + ปีก): เมจ (คูณ)'),
    riderGunslinger: num(0.8, 1.8, 0.01, 'ขยายตอนขี่ (คน + สัตว์ขี่ + ปีก): Gunslinger (คูณ)'),
  },
  pet: {
    h: num(0.3, 2.5, 0.05, 'ขนาด (ความสูงภาพ)'),
    back: num(0, 3, 0.05, 'ระยะตามหลัง'),
    side: num(-2, 2, 0.05, 'ระยะด้านข้าง'),
    fly: bool('บิน (ปิด = เดินบนพื้น)'),
    float: num(0, 2.5, 0.05, 'ความสูงลอย (ตอนบิน)'),
    bob: num(0, 0.5, 0.01, 'ระยะลอยขึ้นลง (ตอนบิน)'),
    anim: num(0, 25, 0.5, 'ความเร็วขยับ'),
    standFront: bool('ตอนเจ้าของยืนนิ่ง: มายืนเฉียงด้านหน้า (ฝั่งกล้อง) ไม่ให้ตัวละครบัง'),
    frontDist: num(0, 2, 0.05, 'ยืนด้านหน้า: ระยะมาทางกล้อง'),
    frontSide: num(0, 2, 0.05, 'ยืนด้านหน้า: ระยะด้านข้างบนจอ'),
  },
  aura: {
    size: num(0.5, 5, 0.05, 'ขนาดวงบนพื้น'),
    shift: num(-1, 1, 0.01, 'ขยับซ้าย/ขวาบนจอ (บวก = ขวา, หันซ้ายกลับด้านให้เอง)'),
    alpha: num(0, 1, 0.05, 'ความสว่างวง'),
    pulse: num(0, 0.3, 0.01, 'ระยะเต้นของวง'),
    sparks: num(0, 20, 0.5, 'ประกายต่อวินาที'),
    sparkSize: num(0, 1.5, 0.02, 'ขนาดประกาย'),
    stepEvery: num(0.1, 1, 0.02, 'รอยเท้าทุก ๆ (วินาที)'),
    stepSize: num(0, 1.5, 0.02, 'ขนาดรอยเท้า'),
  },
  // Owner 2026-11-25: each level-up style has its own look (moved off the balance tab's card). `main` is the
  // style's own centrepiece: chevrons, the fire spiral, the bolts, the leaf whirl, the shooting stars, the smoke vortex.
  levelup: {
    color1: color('สีหลัก'),
    color2: color('สีรอง'),
    size: num(0.3, 3, 0.05, 'ขนาดทั้งหมด (คูณ)'),
    sec: num(0.5, 6, 0.1, 'เวลา (วินาที)'),
    ground: bool('วงบนพื้น'),
    sparks: bool('ประกาย / อนุภาค'),
    main: bool('ส่วนเด่นของแบบ (ลูกศร เปลวไฟ สายฟ้า ลมใบไม้ ดาวตก ควันวน)'),
    text: bool('ตัวหนังสือ LEVEL UP !'),
  },
  // Owner 2026-11-26: each dash style has its own look (src/client/dashFx.ts). Players dash all the time, so
  // the time stays short. `trail` is the style's own path: speed lines, flames, the bolt, leaves, stars, smoke.
  dash: {
    color1: color('สีหลัก'),
    color2: color('สีรอง'),
    size: num(0.3, 3, 0.05, 'ขนาดทั้งหมด (คูณ)'),
    sec: num(0.2, 1.5, 0.05, 'เวลา (วินาที)'),
    ends: bool('วงที่จุดเริ่มและจุดปลาย'),
    trail: bool('ทางที่พุ่ง (เส้นความเร็ว เปลวไฟ สายฟ้า ใบไม้ ดาว ควัน)'),
    ghosts: bool('เงาตัวละครตามหลัง'),
    sparks: bool('ประกาย / อนุภาค'),
  },
};

export type TuneValues = Record<string, number | boolean>;

// ---- X / Y / Z axes (owner 2026-11-11) ----
// X = the character's right (+) / left, Y = up / down, Z = forward (+) / back, turning with the way the
// character faces. The base value of each axis is one of the fields above (kept under its old key so old
// saves read as they are, nothing jumps); on top of it each of the 8 facings has its own offset
// `d<axis>_at_<dir>`, added in that facing only. Left / right are the side of the SCREEN the character faces.
export type Axis = 'x' | 'y' | 'z';
export const AXES: readonly Axis[] = ['x', 'y', 'z'];
export type ViewDir = 'front' | 'frontRight' | 'right' | 'backRight' | 'back' | 'backLeft' | 'left' | 'frontLeft';
export const VIEW_DIRS: readonly ViewDir[] = ['front', 'frontRight', 'right', 'backRight', 'back', 'backLeft', 'left', 'frontLeft'];
export const VIEW_DIR_NAME: Record<ViewDir, string> = {
  front: 'หน้า', frontRight: 'เฉียงหน้าขวา', right: 'ขวา', backRight: 'เฉียงหลังขวา', back: 'หลัง', backLeft: 'เฉียงหลังซ้าย', left: 'ซ้าย', frontLeft: 'เฉียงหน้าซ้าย',
};

/** The facing from a sheet row (0 front, 1 front diagonal, 2 side, 3 back diagonal, 4 back) and the screen side it faces. */
export function viewDirOf(row: number, faceRight: boolean): ViewDir {
  if (row <= 0) return 'front';
  if (row >= 4) return 'back';
  const side = faceRight ? 'Right' : 'Left';
  return (row === 1 ? `front${side}` : row === 2 ? side.toLowerCase() : `back${side}`) as ViewDir;
}
/** The sheet row of a facing (the sprite sheets are drawn for 5 rows, the rest mirrored). */
export const rowOfViewDir = (d: ViewDir): number => (d === 'front' ? 0 : d === 'back' ? 4 : d === 'left' || d === 'right' ? 2 : d.startsWith('front') ? 1 : 3);
/** Z points into / out of the camera from straight front and back, X from the side: no visible effect there. */
export const axisHiddenInDir = (axis: Axis, d: ViewDir): boolean => (axis === 'z' && (d === 'front' || d === 'back')) || (axis === 'x' && (d === 'left' || d === 'right'));
/** Field key of an axis's offset in a facing. */
export const viewOffKey = (axis: Axis, d: ViewDir): string => `d${axis}_at_${d}`;

// Before 2026-11-11 (late) the offsets were per group: front (front + both front diagonals), side (left + right),
// back (back + both back diagonals). Saved ones are copied to every facing the group covered. The offsets are
// relative to the character, so the same number gives the same place on the screen as before.
const LEGACY_GROUP: Record<string, ViewDir[]> = {
  front: ['front', 'frontLeft', 'frontRight'],
  side: ['left', 'right'],
  back: ['back', 'backLeft', 'backRight'],
};
const LEGACY_KEY = /^d([xyz])_(front|side|back)$/;
/** A saved entry with any old per-group offsets spread to the facings (a facing's own saved value wins). */
function expandLegacy(g: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(g)) {
    const m = LEGACY_KEY.exec(k);
    if (m) for (const d of LEGACY_GROUP[m[2]]) out[`d${m[1]}_at_${d}`] = v;
    else out[k] = v;
  }
  for (const [k, v] of Object.entries(g)) if (!LEGACY_KEY.test(k)) out[k] = v;
  return out;
}

export interface AxisSpec {
  axis: Axis;
  /** The base field this axis reads (value shown = sign × field). */
  key: string;
  sign: 1 | -1;
  label: string;
  /** Hidden for a piece whose switch `key` is off (a pet that walks has no height). */
  onlyIf?: string;
  /** Wings only: the height while riding (the other Y is standing). */
  ride?: boolean;
}

/** The axes each kind of piece has (a field of COS_TUNE_FIELDS each). The aura is flat on the ground: X only. */
export const COS_AXES: Record<TunedSlot, AxisSpec[]> = {
  wings: [
    { axis: 'x', key: 'shift', sign: 1, label: 'X ซ้าย/ขวา' },
    { axis: 'y', key: 'backStand', sign: 1, label: 'Y ขึ้น/ลง (ตอนยืน)' },
    { axis: 'y', key: 'backSeat', sign: 1, label: 'Y ขึ้น/ลง (ตอนขี่ จากอาน)', ride: true },
    { axis: 'z', key: 'back', sign: -1, label: 'Z หน้า/หลัง' },
  ],
  mount: [
    { axis: 'x', key: 'shift', sign: 1, label: 'X ซ้าย/ขวา' },
    { axis: 'y', key: 'seat', sign: 1, label: 'Y ความสูงที่นั่ง' },
    { axis: 'z', key: 'z', sign: 1, label: 'Z หน้า/หลัง' },
  ],
  pet: [
    { axis: 'x', key: 'side', sign: -1, label: 'X ซ้าย/ขวา' },
    { axis: 'y', key: 'float', sign: 1, label: 'Y ความสูงลอย', onlyIf: 'fly' },
    { axis: 'z', key: 'back', sign: -1, label: 'Z หน้า/หลัง' },
  ],
  aura: [{ axis: 'x', key: 'shift', sign: 1, label: 'X ซ้าย/ขวา' }],
  // Played where the character stands: no placement.
  levelup: [],
  // Drawn along the dash: no placement.
  dash: [],
};

// The new fields: the mount's own Z, and every view offset.
COS_TUNE_FIELDS.mount.z = num(-1.5, 1.5, 0.02, 'ขยับหน้า/หลังของตัวละคร');
for (const slot of TUNED_SLOTS) {
  for (const s of COS_AXES[slot]) {
    for (const g of VIEW_DIRS) {
      const key = viewOffKey(s.axis, g);
      if (!COS_TUNE_FIELDS[slot][key]) COS_TUNE_FIELDS[slot][key] = num(-1.5, 1.5, 0.005, `ส่วนปรับ ${s.axis.toUpperCase()} ทิศ${VIEW_DIR_NAME[g]}`);
    }
  }
}
// ---- Single-picture wings per facing (owner 2026-11-23) ----
// The bench saved one facing's X/Y/Z offsets only, while the single-picture wing values stayed one value for
// every facing. Now each facing has its own offset `<field>_at_<dir>` added to the base field (code default
// 0, so old saves read exactly as before); the sum is kept inside the base field's range. Tilt and squeeze
// show on the diagonals only (wingPair.ts viewParts). Height per facing is the existing Y offset.
const DIAGONALS: readonly ViewDir[] = ['frontRight', 'backRight', 'backLeft', 'frontLeft'];
export const WING_ONE_DIR_FIELDS: Readonly<Record<string, readonly ViewDir[]>> = {
  oneSize: VIEW_DIRS,
  oneDepth: VIEW_DIRS,
  oneTilt: DIAGONALS,
  oneSqueeze: DIAGONALS,
};
/** Field key of a base field's offset in a facing (the X/Y/Z ones are `viewOffKey`). */
export const dirFieldKey = (key: string, d: ViewDir): string => `${key}_at_${d}`;
/** A per-facing offset (X/Y/Z or a single-picture wing value), not a base value. */
export const isPerFacingKey = (key: string): boolean => key.includes('_at_');
for (const [key, dirs] of Object.entries(WING_ONE_DIR_FIELDS)) {
  const f = COS_TUNE_FIELDS.wings[key];
  if (f.kind !== 'num') continue;
  const span = Math.round((f.max - f.min) * 1000) / 1000;
  for (const d of dirs) COS_TUNE_FIELDS.wings[dirFieldKey(key, d)] = num(-span, span, f.step, `${f.label} · ส่วนปรับทิศ${VIEW_DIR_NAME[d]}`);
}
/** The fields the bench's view picker covers (and saves): the base values ('' = every facing) or one facing's offsets. */
export function partOfView(view: ViewDir | ''): (key: string) => boolean {
  return view ? (k) => k.endsWith(`_at_${view}`) : (k) => !isPerFacingKey(k);
}
/** A base number field with this facing's offset on top (no offset field = the base), kept in the base field's range. */
export function valueAtDir(slot: TunedSlot, v: TuneValues, key: string, d: ViewDir): number {
  const f = COS_TUNE_FIELDS[slot][key];
  const base = typeof v[key] === 'number' ? (v[key] as number) : 0;
  const off = v[dirFieldKey(key, d)];
  if (f?.kind !== 'num' || typeof off !== 'number' || !off) return base;
  return Math.min(f.max, Math.max(f.min, base + off));
}

const zeroViewOffsets = (slot: TunedSlot): TuneValues =>
  Object.fromEntries(Object.keys(COS_TUNE_FIELDS[slot]).filter(isPerFacingKey).map((k) => [k, 0]));

/**
 * Mounts: the values before the bench (owner-approved art fits, #192/#194/#198). The hoverboard and the
 * tortoise are out of the catalogue for now (owner 2026-11-10, #200), so these two rows are unused (no
 * sliders, saved values for them ignored); kept so they come back as they were if their lines return.
 */
const MOUNT_DEFAULTS: Record<string, { h: number; seat: number; board?: boolean; under?: boolean }> = {
  mount_wolf: { h: 1.5, seat: 0.5 },
  mount_warhorse: { h: 1.7, seat: 0.62 },
  mount_raptor: { h: 1.75, seat: 0.62 },
  mount_tortoise: { h: 1.8, seat: 0.7 },
  // Owner 2026-11-10 (#198): it was too small and off the feet. The rider stands on the deck and it
  // always stays right under the feet (`under`).
  mount_hoverboard: { h: 1.2, seat: 0.5, board: true, under: true },
};
const PET_FLYING = new Set(['pet_dragon', 'pet_bot', 'pet_wisp']);

/** The code default of every field of one cosmetic (undefined for an unknown id or a title set). */
export function cosTuneDefaults(id: string): TuneValues | undefined {
  const c = cosById(id);
  if (!c || c.slot === 'title' || c.slot === 'orb' || c.slot === 'skin') return undefined;
  const d = baseDefaults(id, c.slot);
  // The zeros come first so a default that sets a facing's offset (e.g. the butterfly's height) wins.
  return d && { ...zeroViewOffsets(c.slot), ...d };
}

function baseDefaults(id: string, slot: TunedSlot): TuneValues | undefined {
  switch (slot) {
    case 'wings':
      // Owner 2026-11-10: 25% bigger than the first 1.3 (#197); roots (60% up the picture) on the middle of
      // the back, 1.35 up standing and 1.0 above the saddle riding; behind the body, over the back when it
      // is turned to the camera (#200).
      // Owner 2026-12-04: one-wing size 0.9 → 0.81 (-10%) so the low tips clear the ground more often; roots and positions unchanged.
      {
        const wings: TuneValues = { h: 1.625, root: 0.6, backStand: 1.35, backSeat: 1, back: 0.22, shift: 0, depth: 0.15, overBack: true,
          oneSize: 0.81, oneBack: 1.09, oneBackSeat: 0.81, oneTilt: 0.18, oneSqueeze: 0.8, oneDepth: 0.15,
          nearSide: true, nearFrontDiag: false, nearBackDiag: false, nearCut: 0, nearDepth: 0.15, flap: 5, flapWalk: 10 };
        // Owner 2026-12-04: the emerald butterfly sat too high seen from the side; lowered 0.165 facing left and right.
        if (id === 'wings_butterfly') { wings[viewOffKey('y', 'left')] = -0.165; wings[viewOffKey('y', 'right')] = -0.165; }
        // Owner 2026-12-04: the angel's top corner seen from the side to line 6.3 of the ruler sheet (was 7.1 at size 0.81):
        // 0.8 line = 0.2 screen units, and the offset reaches the screen as Y x 0.923 (PLAYER_SCALE) x 0.698 (camera tilt) = -0.31.
        if (id === 'wings_angel') { wings[viewOffKey('y', 'left')] = -0.31; wings[viewOffKey('y', 'right')] = -0.31; }
        return wings;
      }
    case 'mount': {
      const m = MOUNT_DEFAULTS[id];
      // Draw order by view (#198-#201): the head in front of the rider facing the camera; cut in two around
      // the rider on the front diagonal, the side and the back diagonal (the end nearer the camera in front,
      // the rest behind); the rider on top from straight behind; a board always just behind the feet.
      return {
        h: m?.h ?? 1.35, seat: m?.seat ?? 0.55, shift: 0, headOnLift: 0.18, front: 0.1, cutFrontDiag: true, cutSide: true, z: 0, cutBackDiag: true, splitFront: 0.1, frontDiag: true, behind: 0.1,
        under: m?.under ?? false, underBehind: 0.05, board: m?.board ?? false, anim: 11,
        // Owner 2026-11-14 set these to 1.05 / 1.25 / 1.2 for the old sitting pictures, drawn smaller than the
        // standing ones. The papercraft sitting pictures (#316) are drawn at the standing size, so riding made the
        // character bigger than on foot (owner 2026-11-29): 1 for every class, the mount and the wings too.
        riderSword: 1, riderMage: 1, riderGunslinger: 1,
      };
    }
    case 'pet': {
      const fly = PET_FLYING.has(id);
      // Owner 2026-11-14: standing still it comes round to the camera side, so the owner doesn't hide it.
      return { h: 0.8, back: 1.1, side: 0.6, fly, float: 0.8, bob: 0.1, anim: fly ? 7 : 10, standFront: true, frontDist: 0.8, frontSide: 0.8 };
    }
    case 'aura':
      return { size: 2.1, shift: 0, alpha: 0.55, pulse: 0.06, sparks: 4, sparkSize: 0.3, stepEvery: 0.28, stepSize: 0.32 };
    case 'levelup': {
      // The two colours are the catalogue's (the cyan's are #485's code colours); 2.2 s like #485.
      const c = cosById(id)!;
      return { color1: colorNum(c.color) ?? 0xffffff, color2: colorNum(c.color2) ?? 0xffffff, size: 1, sec: 2.2, ground: true, sparks: true, main: true, text: true };
    }
    case 'dash': {
      // The catalogue's colours; 0.55 s (a dash takes 0.18 s, the rest is the fade).
      const c = cosById(id)!;
      return { color1: colorNum(c.color) ?? 0xffffff, color2: colorNum(c.color2) ?? 0xffffff, size: 1, sec: 0.55, ends: true, trail: true, ghosts: true, sparks: true };
    }
  }
}

/** Saved server-wide changes: cosmetic id → only the fields that differ from the code default. */
export type CosTuning = Record<string, TuneValues>;

/** Key in the server's settings table. */
export const COS_TUNING_SETTING = 'cos_tuning';

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Checks tuning sent by a browser (`strict`: anything unknown, mistyped or out of range is an error) or
 * read back from the database (not strict: such entries are dropped, the rest kept). Numbers are rounded
 * to 3 decimals, fields equal to the code default left out, and the result is in catalogue/field order
 * (so two equal tunings give the same JSON). Returns the clean tuning or a Thai error.
 */
export function checkCosTuning(v: unknown, strict: boolean): { tuning: CosTuning; error?: undefined } | { tuning?: undefined; error: string } {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return strict ? { error: 'ค่าของแต่งตัวไม่ถูกต้อง' } : { tuning: {} };
  const o = v as Record<string, unknown>;
  if (strict) {
    const bad = Object.keys(o).find((id) => !cosTuneDefaults(id));
    if (bad) return { error: `ไม่มีของแต่งตัว "${bad.slice(0, 30)}"` };
  }
  const out: CosTuning = {};
  for (const c of COSMETICS) {
    const defs = cosTuneDefaults(c.id);
    const given = o[c.id];
    if (!defs || given === undefined) continue;
    if (!given || typeof given !== 'object' || Array.isArray(given)) {
      if (strict) return { error: `ค่าของ ${c.id} ไม่ถูกต้อง` };
      continue;
    }
    const g = expandLegacy(given as Record<string, unknown>);
    const fields = COS_TUNE_FIELDS[c.slot as TunedSlot];
    if (strict) {
      const extra = Object.keys(g).find((k) => !(k in fields));
      if (extra) return { error: `${c.id}: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
    }
    const vals: TuneValues = {};
    for (const [k, f] of Object.entries(fields)) {
      const x = g[k];
      if (x === undefined) continue;
      let clean: number | boolean;
      if (f.kind === 'bool') {
        if (typeof x !== 'boolean') {
          if (strict) return { error: `${c.id}: ค่า ${k} ต้องเป็น true/false` };
          continue;
        }
        clean = x;
      } else if (f.kind === 'color') {
        if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 || x > 0xffffff) {
          if (strict) return { error: `${c.id}: ค่า ${k} ต้องเป็นสี` };
          continue;
        }
        clean = x;
      } else {
        if (typeof x !== 'number' || !Number.isFinite(x)) {
          if (strict) return { error: `${c.id}: ค่า ${k} ต้องเป็นตัวเลข` };
          continue;
        }
        if (x < f.min || x > f.max) {
          if (strict) return { error: `${c.id}: ค่า ${k} ต้องอยู่ระหว่าง ${f.min} ถึง ${f.max}` };
          continue;
        }
        // The default itself is kept exact (e.g. the wings' 1.625), so it is never stored as a change.
        clean = x === defs[k] ? x : round3(x);
      }
      if (clean !== defs[k]) vals[k] = clean;
    }
    if (Object.keys(vals).length) out[c.id] = vals;
  }
  return { tuning: out };
}

/** The values one cosmetic uses: its code defaults with the saved changes on top. */
export function cosTuneOf(tuning: CosTuning, id: string): TuneValues | undefined {
  const d = cosTuneDefaults(id);
  return d && { ...d, ...tuning[id] };
}

/**
 * The tuning after saving only the fields of ONE cosmetic that `part` picks (its base values, or one facing's
 * offsets) from what is tried out now (`cur`): everything else stays as `saved`. Returns the clean tuning.
 */
export function savePartOf(saved: CosTuning, id: string, cur: TuneValues, part: (key: string) => boolean): CosTuning {
  const base = cosTuneOf(saved, id);
  const c = cosById(id);
  if (!base || !c || c.slot === 'title' || c.slot === 'orb' || c.slot === 'skin') return saved;
  const vals: TuneValues = { ...base };
  for (const k of Object.keys(COS_TUNE_FIELDS[c.slot])) if (part(k)) vals[k] = cur[k];
  return checkCosTuning({ ...saved, [id]: vals }, false).tuning ?? saved;
}

/**
 * Puts the values of some pieces on top of the saved tuning (the /admin "จัดการของแต่งตัว" tab saves the
 * pieces it changed this way, merged on the server). `text` is cosmetic id → its values (only the changes
 * from the code default, or all of them), so every piece it names gets exactly those values (fields left out
 * = code default); pieces it doesn't name stay as saved. Checked strictly (an error on anything wrong); `only`
 * limits it to some of the named pieces. Returns the clean tuning and the ids it named.
 */
export function pasteCosTuning(saved: CosTuning, text: unknown, only?: readonly string[]): { tuning: CosTuning; ids: string[]; error?: undefined } | { tuning?: undefined; ids?: undefined; error: string } {
  const c = checkCosTuning(text, true);
  if (!c.tuning) return { error: c.error };
  const named = new Set(Object.keys(text as object));
  const ids = COSMETICS.filter((x) => named.has(x.id) && (!only || only.includes(x.id))).map((x) => x.id);
  const next: CosTuning = { ...saved };
  for (const id of ids) {
    if (c.tuning[id]) next[id] = c.tuning[id];
    else delete next[id];
  }
  return { tuning: checkCosTuning(next, false).tuning ?? {}, ids };
}

/** Same tuning? (both already clean, as checkCosTuning returns them) */
export function sameCosTuning(a: CosTuning, b: CosTuning): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Short text of what differs from `before`, for the audit log (e.g. "wings_angel.backStand 1.35 → 1.4"). */
export function cosTuningChanges(before: CosTuning, after: CosTuning): string {
  const out: string[] = [];
  for (const c of COSMETICS) {
    const a = cosTuneOf(before, c.id);
    const b = cosTuneOf(after, c.id);
    if (!a || !b) continue;
    const isColor = (k: string) => COS_TUNE_FIELDS[c.slot as TunedSlot]?.[k]?.kind === 'color';
    for (const k of Object.keys(a)) {
      if (a[k] === b[k]) continue;
      out.push(isColor(k) ? `${c.id}.${k} ${colorHex(a[k])} → ${colorHex(b[k])}` : `${c.id}.${k} ${a[k]} → ${b[k]}`);
    }
  }
  return out.join(', ');
}

// ---- the level-up look that used to be on the balance tab (owner 2026-11-25) ----
/** fxLayer keys the level-up look had on the balance tab, and the field of the cyan piece each one moved to. */
export const OLD_LEVELUP_KEYS: Readonly<Record<string, string>> = {
  luColor1: 'color1', luColor2: 'color2', luSize: 'size', luSec: 'sec', luGround: 'ground', luSparks: 'sparks', luArrows: 'main', luText: 'text',
};
/** The piece the old balance-tab look belongs to (the cyan circle of #485). */
export const OLD_LEVELUP_PIECE = 'levelup_cyan';

/**
 * The cyan piece's values from a saved balance's raw fxLayer (only what was saved there: the changes from the
 * old code defaults, which are the cyan piece's own defaults). Anything of the wrong type is left out.
 */
export function levelUpFromOldBalance(fx: Record<string, unknown>): TuneValues {
  const out: TuneValues = {};
  for (const [old, key] of Object.entries(OLD_LEVELUP_KEYS)) {
    const v = fx[old];
    const f = COS_TUNE_FIELDS.levelup[key];
    if (f.kind === 'color') {
      const n = colorNum(v);
      if (n !== undefined) out[key] = n;
    } else if (f.kind === 'bool') {
      if (typeof v === 'boolean') out[key] = v;
    } else if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.min(f.max, Math.max(f.min, v));
  }
  return out;
}
