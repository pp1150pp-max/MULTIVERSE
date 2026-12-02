// Cosmetics: looks only, no stats (the mount's walking speed is the one exception, see MOUNT_SPEED).
// Owned per account (server table account_cosmetics), worn per character (CharacterData.cosmetics).
// Never items: they don't go in the bag, stash, market, trade or mail. Sold in the cash shop (src/shared/cashShop.ts);
// an admin also gives them out from /admin.

/**
 * Where a cosmetic is worn. A `title` is a set: a name frame and a chat bubble style (the title text is not shown for now).
 * An `orb` is a look for the enhancement orbs (src/shared/orbItems.ts), made in /admin while the server runs.
 * A `levelup` is the level-up effect's look (owner 2026-11-25, src/client/levelUpFx.ts): six styles drawn in code.
 * A `dash` is the dash button's look (owner 2026-11-26, src/client/dashFx.ts): six styles drawn in code.
 * A `skin` is a whole-body look for one class (gender-swap skins, docs/systems/cosmetics.md "สกิน"): `cls` says which
 * class may wear it (the server checks), `skinKey` names the art folder paper/player/<cls>_skin_<key>.
 * Only add slots at the end: the order of the others is part of their snapshot codes.
 */
export type CosSlot = 'wings' | 'mount' | 'pet' | 'aura' | 'title' | 'orb' | 'levelup' | 'dash' | 'skin';
export const COS_SLOTS: readonly CosSlot[] = ['wings', 'mount', 'pet', 'aura', 'title', 'orb', 'levelup', 'dash', 'skin'];

export const COS_SLOT_NAME: Record<CosSlot, string> = {
  wings: 'ปีก',
  mount: 'สัตว์ขี่',
  pet: 'สัตว์เลี้ยง',
  aura: 'ออร่า / รอยเท้า',
  // Owner 2026-11-10: no titles for now; the set is a name frame and a chat bubble.
  title: 'กรอบชื่อ / ฟองแชท',
  orb: 'ลูกแก้วตีบวก',
  levelup: 'เอฟเฟกต์เลเวลอัป',
  dash: 'เอฟเฟกต์แดช',
  skin: 'สกิน',
};

export interface CosmeticDef {
  id: string;
  /** Sent in snapshots instead of the id: COS_SLOTS index * 16 + n (1–15); orb looks ORB_ITEM_CODE_BASE + n. Never change a used one. */
  code: number;
  slot: CosSlot;
  name: string;
  desc: string;
  /** Main and second colour of the placeholder look (and the theme of a title set). */
  color: string;
  color2: string;
  /** Title sets only: a title for over the name, kept for later (owner 2026-11-10: not shown for now). */
  title?: string;
  /** Skins only: the one class that may wear it. */
  cls?: SkinClass;
  /** Skins only: the art folder's key, paper/player/<cls>_skin_<skinKey>. */
  skinKey?: string;
}

export type SkinClass = 'sword' | 'mage' | 'gunslinger';

const def = (slot: CosSlot, n: number, id: string, name: string, desc: string, color: string, color2: string, title?: string): CosmeticDef => ({
  id, code: COS_SLOTS.indexOf(slot) * 16 + n, slot, name, desc, color, color2, ...(title ? { title } : {}),
});

const skin = (cls: SkinClass, skinKey: string, n: number, id: string, name: string, desc: string, color: string, color2: string): CosmeticDef => ({
  ...def('skin', n, id, name, desc, color, color2), cls, skinKey,
});

/**
 * The first set: 5 of each kind. The order here is the shop's order. Orb looks are added at the end while
 * the server runs (setSlotCosmetics), so this array changes in place: never keep a copy of it.
 */
export const COSMETICS: CosmeticDef[] = [
  def('wings', 1, 'wings_angel', 'ปีกเทวดา', 'ปีกขนนกสีขาวเรืองแสงอ่อน ๆ', '#ffffff', '#ffe9a8'),
  def('wings', 2, 'wings_bat', 'ปีกค้างคาวรัตติกาล', 'ปีกหนังสีม่วงเข้มแบบค้างคาว', '#5a2a6e', '#c04070'),
  def('wings', 3, 'wings_phoenix', 'ปีกเพลิงฟีนิกซ์', 'ปีกเปลวไฟสีส้มทอง', '#ff7a2a', '#ffd04a'),
  def('wings', 4, 'wings_butterfly', 'ปีกผีเสื้อมรกต', 'ปีกผีเสื้อสีเขียวมรกตโปร่งแสง', '#3fd08a', '#a8ffd8'),
  def('wings', 5, 'wings_mech', 'ปีกกลไกนีออน', 'ปีกโลหะมีเส้นแสงนีออนสีฟ้า', '#3ad6ff', '#2a3a5a'),

  def('mount', 1, 'mount_wolf', 'หมาป่าหิมะ', 'หมาป่าขนขาวจากดินแดนหิมะ', '#dfe9f5', '#7a9ac0'),
  def('mount', 2, 'mount_warhorse', 'ม้าศึกเพลิง', 'ม้าศึกแผงคอเป็นเปลวไฟ', '#e0552a', '#3a2020'),
  def('mount', 3, 'mount_raptor', 'ราปเตอร์ป่ามรกต', 'ไดโนเสาร์ราปเตอร์สีเขียวลายจุด', '#6aa84f', '#e8d080'),
  // Owner 2026-11-10: hoverboard (code 20) and tortoise (code 21) taken out for now. Their art, riding pose
  // and MOUNT_LOOK stay; put the lines back to return them. Never reuse those codes.
  // def('mount', 4, 'mount_hoverboard', 'ฮอเวอร์บอร์ดนีออน', 'บอร์ดลอยฟ้าแสงนีออนจากอีกมิติ', '#3ad6ff', '#ff4ad0'),
  // def('mount', 5, 'mount_tortoise', 'เต่ายักษ์ภูเขา', 'เต่ายักษ์มีหินและต้นไม้บนกระดอง', '#8b6f4e', '#5aa04a'),

  def('pet', 1, 'pet_slime', 'ลูกสไลม์', 'สไลม์ตัวจิ๋วกระโดดดึ๋ง ๆ', '#6fdc6f', '#c8ffc8'),
  def('pet', 2, 'pet_cat', 'แมวส้ม', 'แมวส้มขี้เซา เดินตามต้อย ๆ', '#f0a040', '#fff0d8'),
  def('pet', 3, 'pet_dragon', 'มังกรน้อย', 'ลูกมังกรแดงบินได้', '#d84040', '#ffd060'),
  def('pet', 4, 'pet_bot', 'บอทลอยฟ้า', 'หุ่นยนต์ทรงกลมลอยตามเจ้าของ', '#8fb8d8', '#3ad6ff'),
  def('pet', 5, 'pet_wisp', 'ภูติไฟ', 'ดวงไฟวิญญาณลอยวนรอบตัว', '#ffcc33', '#ff7a2a'),

  def('aura', 1, 'aura_star', 'ออร่าแสงดาว', 'ประกายดาวรอบตัว และรอยเท้าเป็นดาว', '#fff3a0', '#ffffff'),
  def('aura', 2, 'aura_frost', 'ออร่าน้ำแข็ง', 'ไอเย็นรอบตัว และรอยเท้าเป็นเกล็ดน้ำแข็ง', '#9fe6ff', '#e8faff'),
  def('aura', 3, 'aura_flame', 'ออร่าเปลวเพลิง', 'เปลวไฟรอบตัว และรอยเท้าเป็นถ่านแดง', '#ff6a2a', '#ffd04a'),
  def('aura', 4, 'aura_void', 'ออร่ามิติม่วง', 'วงแหวนมิติรอบตัว และรอยเท้าเป็นประกายม่วง', '#b07aff', '#4a2a8a'),
  def('aura', 5, 'aura_leaf', 'ออร่าใบไม้', 'ใบไม้ปลิวรอบตัว และรอยเท้าเป็นดอกไม้', '#7ddc6a', '#ffb0d0'),

  def('title', 1, 'title_traveler', 'ชุดผู้เดินทางข้ามมิติ', 'กรอบชื่อ และฟองแชทสีฟ้ามิติ', '#8fd0ff', '#2a4a7a', 'ผู้เดินทางข้ามมิติ'),
  def('title', 2, 'title_flame', 'ชุดราชันย์เพลิง', 'กรอบชื่อ และฟองแชทสีเพลิง', '#ff7a3a', '#5a1a0a', 'ราชันย์เพลิง'),
  def('title', 3, 'title_shadow', 'ชุดเงาแห่งรัตติกาล', 'กรอบชื่อ และฟองแชทสีม่วงรัตติกาล', '#b07aff', '#1a0a2a', 'เงาแห่งรัตติกาล'),
  def('title', 4, 'title_forest', 'ชุดผู้พิทักษ์ป่า', 'กรอบชื่อ และฟองแชทสีเขียวป่า', '#7ddc6a', '#1a3a1a', 'ผู้พิทักษ์ป่า'),
  def('title', 5, 'title_gold', 'ชุดตำนานทองคำ', 'กรอบชื่อ และฟองแชทสีทอง', '#ffd24a', '#5a3a0a', 'ตำนานทองคำ'),

  // Owner 2026-11-25: the level-up effect as a cosmetic. The cyan circle (#485) plus five new styles, each its
  // own drawing in src/client/levelUpFx.ts (LEVELUP_STYLE). Not worn = the old gold column.
  def('levelup', 1, 'levelup_cyan', 'เลเวลอัป: วงเวทมิติ', 'วงเวทสีฟ้าเรืองแสง ประกายพุ่งขึ้น ลูกศรลอยเหนือหัว', '#4dfff0', '#2a9fe0'),
  def('levelup', 2, 'levelup_fire', 'เลเวลอัป: พายุเพลิง', 'วงไฟลุกบนพื้น เปลวไฟหมุนเป็นเกลียวขึ้นรอบตัว ถ่านไฟปลิว', '#ffb03a', '#ff3a1a'),
  def('levelup', 3, 'levelup_thunder', 'เลเวลอัป: สายฟ้าฟาด', 'สายฟ้าสีม่วงขาวผ่าลงหลายครั้ง ไฟฟ้าแตกประกายบนพื้น', '#efe6ff', '#9a5cff'),
  def('levelup', 4, 'levelup_leaf', 'เลเวลอัป: พายุใบไม้', 'ลมหมุนสีเขียว ใบไม้ปลิวเป็นเกลียวขึ้นรอบตัว', '#a8ff6a', '#2fa84a'),
  def('levelup', 5, 'levelup_star', 'เลเวลอัป: ดาวตก', 'ดาวตกสีทองพุ่งลงหาตัว วงดาวบนพื้น ประกายรูปดาว', '#ffe27a', '#ff9f1a'),
  def('levelup', 6, 'levelup_shadow', 'เลเวลอัป: เงารัตติกาล', 'ควันม่วงดำหมุนเป็นวังวน เงาลอยขึ้นรอบตัว', '#c48aff', '#3a1060'),

  // Owner 2026-11-26: the dash button's look as a cosmetic (every class's dash, not the skills that dash). Six
  // styles, each its own drawing in src/client/dashFx.ts (DASH_STYLE). Not worn = the old dash.
  def('dash', 1, 'dash_wind', 'แดช: ลมฟ้า', 'วงแหวนลมสีฟ้าขาวที่จุดเริ่มและปลาย เส้นความเร็วเรืองแสง เงาตัวละครตามหลัง', '#c8f4ff', '#3aa8ff'),
  def('dash', 2, 'dash_fire', 'แดช: เพลิง', 'วงไฟที่จุดเริ่มและปลาย ทางเปลวไฟบนพื้น ถ่านไฟปลิว', '#ffb03a', '#ff3a1a'),
  def('dash', 3, 'dash_thunder', 'แดช: สายฟ้า', 'สายฟ้าแลบตามทางที่พุ่ง แสงวาบสองปลาย ประกายไฟฟ้ากระเด็น', '#efe6ff', '#9a5cff'),
  def('dash', 4, 'dash_leaf', 'แดช: ใบไม้', 'ลมหมุนสีเขียวสองปลาย ใบไม้ปลิวตามทาง', '#a8ff6a', '#2fa84a'),
  def('dash', 5, 'dash_star', 'แดช: ดาว', 'หางดาวหางสีทอง ดาวกะพริบตามทาง ดาวแตกที่จุดปลาย', '#ffe27a', '#ff9f1a'),
  def('dash', 6, 'dash_shadow', 'แดช: เงา', 'ควันม่วงดำตามทาง เงามืดของตัวละครหลายชั้น', '#c48aff', '#3a1060'),

  // Owner 2026-12-02: gender-swap skins, one per class. No price is set on purpose = not for sale; they stay that way
  // (and are not handed out) until every pose of the art is done. Codes 129–131 (slot index 8 * 16 + n).
  skin('sword', 'pirate', 1, 'skin_pirate_captain', 'สกิน: กัปตันโจรสลัด', 'นักดาบเวอร์ชันหญิง กัปตันโจรสลัดสาวสุดเท่ พร้อมออกทะเลมิติ', '#c0392b', '#f1c40f'),
  skin('mage', 'flame', 2, 'skin_flame_dragon', 'สกิน: จอมเวทมังกรเพลิง', 'นักเวทเวอร์ชันชาย จอมเวทผู้ควบคุมมังกรเพลิง', '#ff5a1f', '#ffd04a'),
  skin('gunslinger', 'cyber', 3, 'skin_neon_cyber', 'สกิน: สาวไซเบอร์นีออน', 'มือปืนเวอร์ชันหญิง สาวไซเบอร์แสงนีออนจากอนาคต', '#2ad8ff', '#ff3ad0'),
];

const BY_ID = new Map(COSMETICS.map((c) => [c.id, c]));
const BY_CODE = new Map(COSMETICS.map((c) => [c.code, c]));

/** Replaces every cosmetic of one slot (the orb looks made in /admin, see src/shared/orbItems.ts). */
export function setSlotCosmetics(slot: CosSlot, defs: readonly CosmeticDef[]): void {
  for (let i = COSMETICS.length - 1; i >= 0; i--) if (COSMETICS[i].slot === slot) COSMETICS.splice(i, 1);
  for (const d of defs) if (d.slot === slot && !COSMETICS.some((c) => c.id === d.id || c.code === d.code)) COSMETICS.push(d);
  BY_ID.clear();
  BY_CODE.clear();
  for (const c of COSMETICS) {
    BY_ID.set(c.id, c);
    BY_CODE.set(c.code, c);
  }
}

export const cosById = (id: unknown): CosmeticDef | undefined => (typeof id === 'string' ? BY_ID.get(id) : undefined);
export const cosByCode = (code: unknown): CosmeticDef | undefined => (typeof code === 'number' ? BY_CODE.get(code) : undefined);

/** What one character wears: slot → cosmetic id. */
export type CosWorn = Partial<Record<CosSlot, string>>;

/** A saved or sent CosWorn with only known cosmetics, each in its own slot (anything else dropped). */
export function cleanCosWorn(v: unknown): CosWorn {
  const out: CosWorn = {};
  if (!v || typeof v !== 'object') return out;
  for (const slot of COS_SLOTS) {
    const c = cosById((v as Record<string, unknown>)[slot]);
    if (c && c.slot === slot) out[slot] = c.id;
  }
  return out;
}

/** Snapshot form of what a character wears (empty = wears nothing). */
export function cosCodes(worn: CosWorn): number[] {
  const out: number[] = [];
  for (const slot of COS_SLOTS) {
    const c = cosById(worn[slot]);
    if (c) out.push(c.code);
  }
  return out;
}

/** Back from snapshot codes (unknown codes and doubled slots dropped). */
export function cosFromCodes(codes: unknown): CosWorn {
  const out: CosWorn = {};
  if (!Array.isArray(codes)) return out;
  for (const code of codes) {
    const c = cosByCode(code);
    if (c && !out[c.slot]) out[c.slot] = c.id;
  }
  return out;
}

/** The ids of an owned list, known cosmetics only, no doubles, catalogue order. */
export function cleanCosOwned(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const set = new Set(v.filter((x) => typeof x === 'string'));
  return COSMETICS.filter((c) => set.has(c.id)).map((c) => c.id);
}

// ------------------------------------------------------------ mount

/** Walking speed while riding (owner: +30%). */
export const MOUNT_SPEED = 1.3;
/** Seconds after the last hit dealt or taken before you can get back on (owner: 3 s). */
export const MOUNT_CALM = 3;

/** What a cosmetic does besides its looks, shown under its description (owner 2026-11-22: the mount's speed). */
export function cosPerk(c: CosmeticDef): string | null {
  return c.slot === 'mount' ? `ความเร็วเคลื่อนที่ +${Math.round((MOUNT_SPEED - 1) * 100)}% (ตอนขี่)` : null;
}
