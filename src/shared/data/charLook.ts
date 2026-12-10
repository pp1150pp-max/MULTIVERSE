// The modular (paper-doll) character's look (docs/systems/modular-char.md): gender, hair and its colour, skin tone,
// eyes (with brows) and their colour, mouth. Chosen on the creation page, saved in CharacterData.look, checked by the
// server against these lists. The class is the outfit and weapon, so it is not part of the look.

export type CharGender = 'm' | 'w';

export interface CharLook {
  g: CharGender;
  /** Hair style id (HAIRS); every style fits both genders (owner 2026-12-07). */
  hair: string;
  /** Hair colour, an index into HAIR_COLORS (the grey hair picture is dyed with it). */
  hc: number;
  /** Skin tone id (TONES). */
  tone: string;
  /** Eyes-with-brows id (EYES). */
  eyes: string;
  /** Eye colour, an index into EYE_COLORS. */
  ec: number;
  /** Mouth id (MOUTHS). */
  mouth: string;
}

/** [id, Thai name, swatch colour]. t1 = the art as drawn. */
export const TONES: readonly (readonly [string, string, string])[] = [
  ['t1', 'ผิวเดิม', '#fed18d'], ['t2', 'ขาว', '#ffe2c4'], ['t3', 'แทน', '#e8b076'], ['t4', 'น้ำตาล', '#be8054'], ['t5', 'เข้ม', '#84563a'],
];
/** [id, Thai name]: the first ten are listed under "male" hair, the rest under "female", but either gender may wear any. */
export const HAIRS: readonly (readonly [string, string])[] = [
  ['m0', 'ผมชี้'], ['s1', 'ชี้ยุ่ง'], ['s2', 'แสกข้าง'], ['s3', 'อันเดอร์คัต'], ['s4', 'หยิก'], ['s5', 'มัดจุก'], ['s6', 'สั้นเกรียน'],
  ['s7', 'ปอมปาดัวร์'], ['s8', 'วูล์ฟคัต'], ['s9', 'ทรงกะลา'],
  ['w0', 'หางม้า'], ['l1', 'ยาวตรง'], ['l2', 'บ็อบ'], ['l3', 'ทวินเทล'], ['l4', 'เปียข้าง'], ['l5', 'มวยสูง'], ['l6', 'ยาวลอน'],
  ['l7', 'พิกซี่'], ['l8', 'มวยสองข้าง'], ['l9', 'ครึ่งรวบ'],
];
export const isMaleHair = (id: string): boolean => id === 'm0' || id.startsWith('s');
/** [colour, Thai name]. */
export const HAIR_COLORS: readonly (readonly [string, string])[] = [
  ['#f6c87a', 'บลอนด์'], ['#8a5a36', 'น้ำตาล'], ['#3a3030', 'ดำ'], ['#c0503a', 'แดง'], ['#eef0f6', 'เงิน'], ['#f2a8c8', 'ชมพู'], ['#6f95e0', 'ฟ้า'], ['#7ab87a', 'เขียว'],
];
export const EYE_COLORS: readonly (readonly [string, string])[] = [
  ['#e8a040', 'อำพัน'], ['#8a5a36', 'น้ำตาล'], ['#3a3030', 'ดำ'], ['#4f86e0', 'ฟ้า'], ['#4fa860', 'เขียว'], ['#9a6ad8', 'ม่วง'], ['#d8504a', 'แดง'], ['#a8b0bc', 'เทา'], ['#ee8ab8', 'ชมพู'],
];
/** Styles, not expressions (owner 2026-12-08); blinking is automatic. */
export const EYES: readonly (readonly [string, string])[] = [
  ['open', 'เริ่มต้น'], ['e1', 'กลมโต'], ['e2', 'คม'], ['e3', 'ง่วง'], ['e4', 'ตาแมว'], ['e5', 'อ่อนโยน'], ['e6', 'ขนตายาว'], ['e7', 'เรียบง่าย'], ['e8', 'ประกาย'],
];
export const MOUTHS: readonly (readonly [string, string])[] = [
  ['shut', 'เริ่มต้น'], ['m1', 'เส้นเฉย'], ['m2', 'ยิ้ม'], ['m3', 'ยิ้มกว้าง'], ['m4', 'ปากแมว'], ['m5', 'เขี้ยว'], ['m6', 'ปากจู๋'], ['m7', 'แลบลิ้น'], ['m8', 'อ้าปาก o'],
];

/** The starting look of a gender: its first hair, blond, amber eyes, the starting eyes and mouth, the drawn skin. */
export function defaultLook(g: CharGender = 'm'): CharLook {
  return { g, hair: g === 'm' ? 'm0' : 'w0', hc: 0, tone: 't1', eyes: 'open', ec: 0, mouth: 'shut' };
}

const has = (list: readonly (readonly [string, ...string[]])[], id: unknown): boolean => typeof id === 'string' && list.some((x) => x[0] === id);
const idx = (n: unknown, len: number): boolean => Number.isInteger(n) && (n as number) >= 0 && (n as number) < len;

/** A clean copy of a look sent by a browser or read from a save; null when anything is missing or not on the lists. */
export function cleanLook(v: unknown): CharLook | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (o.g !== 'm' && o.g !== 'w') return null;
  if (!has(HAIRS, o.hair) || !has(TONES, o.tone) || !has(EYES, o.eyes) || !has(MOUTHS, o.mouth)) return null;
  if (!idx(o.hc, HAIR_COLORS.length) || !idx(o.ec, EYE_COLORS.length)) return null;
  return { g: o.g, hair: o.hair as string, hc: o.hc as number, tone: o.tone as string, eyes: o.eyes as string, ec: o.ec as number, mouth: o.mouth as string };
}

/** A random look (characters made by the server itself). */
export function randomLook(rand: () => number = Math.random): CharLook {
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rand() * a.length)];
  const g: CharGender = rand() < 0.5 ? 'm' : 'w';
  // mostly a hair of the gender's own list, like players pick
  const hairs = HAIRS.filter(([id]) => (rand() < 0.85 ? isMaleHair(id) === (g === 'm') : true));
  return {
    g, hair: pick(hairs)[0], hc: Math.floor(rand() * HAIR_COLORS.length), tone: pick(TONES)[0],
    eyes: pick(EYES)[0], ec: Math.floor(rand() * EYE_COLORS.length), mouth: pick(MOUTHS)[0],
  };
}

export const sameLook = (a: CharLook | undefined, b: CharLook | undefined): boolean =>
  !!a && !!b && a.g === b.g && a.hair === b.hair && a.hc === b.hc && a.tone === b.tone && a.eyes === b.eyes && a.ec === b.ec && a.mouth === b.mouth;
