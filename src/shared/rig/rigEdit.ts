// The /admin bone editor's rules (docs/systems/rig-editor.md), shared by the editor page and the server that checks what
// it sends. The editor changes where the bones sit (`views`: pivot, at, rest angle, picture, draw order, root) and the
// keys of the animations rig.json already has (`anims`, timeline). It never adds, removes or re-parents a bone, never
// adds or removes an animation and never changes whether one loops (the game decides that by the animation's kind).
// Only the animations that differ from rig.json are stored (overrides); the others, and pxPerUnit, always come from the
// rig.json in the repo.
import { parseRig, RIG_VIEWS, partOf, type MoveKey, type RigAnim, type RigBoneDef, type RigDef, type RigViewDef, type RigViewName, type RotKey } from './rigMath';

/** Rigs the editor knows (folder under public/assets/sprites/player/<id>_rig/). */
export const RIG_IDS = ['sword'] as const;
export type RigId = (typeof RIG_IDS)[number];
export const isRigId = (v: unknown): v is RigId => typeof v === 'string' && (RIG_IDS as readonly string[]).includes(v);

export type RigViews = Record<RigViewName, RigViewDef>;

/** Biggest body the page may send (the two views are ~6 KB, the five animations ~8 KB). */
export const RIG_BODY_MAX = 256 * 1024;
/** Keys in one track (a bone's angles, or the body's move) of one animation. */
export const RIG_KEYS_MAX = 64;
/** An animation's length, seconds. */
export const RIG_DUR_MIN = 0.05;
export const RIG_DUR_MAX = 10;
/** A key's angle on top of the rest angle, degrees. */
export const RIG_KEY_ROT_MAX = 720;
/** The body's move in an animation, rig pixels. */
export const RIG_MOVE_MAX = 400;
/** pivot / at: fractions of a picture; a little outside the picture is allowed (a joint just past an edge). */
export const RIG_FRAC_MIN = -1;
export const RIG_FRAC_MAX = 2;
/** Rest angle, degrees. */
export const RIG_ROT_MAX = 360;
/** The root above the ground line, rig pixels. */
export const RIG_ROOT_MAX = 1000;

/** The pictures a bone may show: those the shipped rig uses (in either view). */
export function rigParts(base: RigDef): Set<string> {
  const out = new Set<string>();
  for (const v of RIG_VIEWS) for (const b of base.views[v].bones) {
    const p = partOf(b);
    if (p) out.add(p);
  }
  return out;
}

/** The rig the game uses: the shipped one with these views (and these animations in place of the file's). */
export const withViews = (base: RigDef, views: RigViews, anims: Record<string, RigAnim> = {}): RigDef => ({ ...base, views, anims: { ...base.anims, ...anims } });

const inFrac = (v: [number, number]) => v.every((n) => n >= RIG_FRAC_MIN && n <= RIG_FRAC_MAX);

/**
 * Checks views sent by the editor against the shipped rig. Returns the cleaned views (only the known fields) or a Thai
 * error saying what is wrong. Never trusts the page: every bone, field and number is checked.
 */
export function checkRigViews(x: unknown, base: RigDef): { views: RigViews } | { error: string } {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return { error: 'ไม่มีข้อมูลกระดูก' };
  let rig: RigDef;
  try {
    rig = parseRig({ version: 1, pxPerUnit: base.pxPerUnit, views: x, anims: base.anims });
  } catch (e) {
    return { error: `ข้อมูลกระดูกไม่ถูกต้อง: ${(e as Error).message}` };
  }
  const parts = rigParts(base);
  for (const name of RIG_VIEWS) {
    const v = rig.views[name];
    const b0 = base.views[name];
    const label = name === 'front' ? 'มุมหน้า' : 'มุมหลัง';
    if (v.bones.length !== b0.bones.length) return { error: `${label}: จำนวนกระดูกต้องเท่าเดิม (${b0.bones.length})` };
    for (const ob of b0.bones) {
      const b = v.bones.find((y) => y.id === ob.id);
      if (!b) return { error: `${label}: ไม่มีกระดูก "${ob.id}"` };
      if (b.parent !== ob.parent) return { error: `${label}: กระดูก "${b.id}" ต้องต่อกับ "${ob.parent ?? '(ราก)'}" เหมือนเดิม` };
      if (!inFrac(b.pivot) || (b.at && !inFrac(b.at))) return { error: `${label}: จุดหมุน/จุดต่อของ "${b.id}" ต้องอยู่ระหว่าง ${RIG_FRAC_MIN} ถึง ${RIG_FRAC_MAX}` };
      if (b.rot !== undefined && Math.abs(b.rot) > RIG_ROT_MAX) return { error: `${label}: มุมพักของ "${b.id}" ต้องไม่เกิน ±${RIG_ROT_MAX}°` };
      const p = partOf(b);
      if (p && !parts.has(p)) return { error: `${label}: ไม่มีภาพชิ้น "${p}"` };
    }
    const want = new Set(b0.order);
    if (v.order.length !== want.size || !v.order.every((id) => want.has(id))) return { error: `${label}: ลำดับวาดต้องมีชิ้นครบเท่าเดิม` };
    if (v.root.some((n) => Math.abs(n) > RIG_ROOT_MAX)) return { error: `${label}: ตำแหน่งรากต้องไม่เกิน ±${RIG_ROOT_MAX}` };
  }
  return { views: rig.views };
}

/** An animation with its fields in the file's order (duration, loop, tracks, root; keys t, r|x, y, e). */
export function tidyAnim(a: RigAnim): RigAnim {
  const rk = (k: RotKey): RotKey => (k.e ? { t: k.t, r: k.r, e: k.e } : { t: k.t, r: k.r });
  const mk = (k: MoveKey): MoveKey => (k.e ? { t: k.t, x: k.x, y: k.y, e: k.e } : { t: k.t, x: k.x, y: k.y });
  const tracks: Record<string, RotKey[]> = {};
  for (const [id, keys] of Object.entries(a.tracks)) tracks[id] = keys.map(rk);
  return { duration: a.duration, loop: a.loop, tracks, ...(a.root ? { root: a.root.map(mk) } : {}) };
}

/** True when an animation is the same as the file's (then it is not stored: it keeps following the repo). */
export const sameAnim = (a: RigAnim, b: RigAnim): boolean => JSON.stringify(tidyAnim(a)) === JSON.stringify(tidyAnim(b));

/**
 * Checks animations sent by the editor (only those that differ from the file) against the shipped rig. Returns them
 * tidied, without any that equal the file's, or a Thai error. Never trusts the page.
 */
export function checkRigAnims(x: unknown, base: RigDef): { anims: Record<string, RigAnim> } | { error: string } {
  if (x === undefined || x === null) return { anims: {} };
  if (typeof x !== 'object' || Array.isArray(x)) return { error: 'ข้อมูลท่าทางไม่ถูกต้อง' };
  const out: Record<string, RigAnim> = {};
  for (const [name, a] of Object.entries(x as Record<string, unknown>)) {
    const b0 = base.anims[name];
    if (!b0 || !Object.prototype.hasOwnProperty.call(base.anims, name)) return { error: `ไม่มีท่า "${name.slice(0, 40)}" ในไฟล์ (แก้ได้เฉพาะท่าที่มีอยู่)` };
    let anim: RigAnim;
    try {
      anim = parseRig({ version: 1, pxPerUnit: base.pxPerUnit, views: base.views, anims: { [name]: a } }).anims[name];
    } catch (e) {
      return { error: `ท่า ${name}: ข้อมูลไม่ถูกต้อง: ${(e as Error).message}` };
    }
    if (anim.loop !== b0.loop) return { error: `ท่า ${name}: เปลี่ยนวน/ไม่วนไม่ได้ (เกมกำหนดตามชนิดท่า)` };
    if (anim.duration < RIG_DUR_MIN || anim.duration > RIG_DUR_MAX) return { error: `ท่า ${name}: ความยาวต้องอยู่ระหว่าง ${RIG_DUR_MIN} ถึง ${RIG_DUR_MAX} วินาที` };
    for (const [bone, keys] of Object.entries(anim.tracks)) {
      if (keys.length > RIG_KEYS_MAX) return { error: `ท่า ${name}: กระดูก "${bone}" มีคีย์เกิน ${RIG_KEYS_MAX}` };
      if (keys.some((k) => Math.abs(k.r) > RIG_KEY_ROT_MAX)) return { error: `ท่า ${name}: มุมของ "${bone}" ต้องไม่เกิน ±${RIG_KEY_ROT_MAX}°` };
    }
    if (anim.root) {
      if (anim.root.length > RIG_KEYS_MAX) return { error: `ท่า ${name}: การเลื่อนตัวมีคีย์เกิน ${RIG_KEYS_MAX}` };
      if (anim.root.some((k) => Math.abs(k.x) > RIG_MOVE_MAX || Math.abs(k.y) > RIG_MOVE_MAX)) return { error: `ท่า ${name}: การเลื่อนตัวต้องไม่เกิน ±${RIG_MOVE_MAX} px` };
    }
    if (!sameAnim(anim, b0)) out[name] = tidyAnim(anim);
  }
  return { anims: out };
}

/** A rig written the way rig.json is (keys in the file's order, one-space indent), for the repo. */
export function rigFileText(rig: RigDef): string {
  const bone = (b: RigBoneDef) => ({
    id: b.id,
    ...(b.part !== undefined ? { part: b.part } : {}),
    ...(b.parent !== undefined ? { parent: b.parent, at: b.at } : {}),
    pivot: b.pivot,
    ...(b.rot !== undefined ? { rot: b.rot } : {}),
  });
  const v = (x: RigViewDef) => ({ root: x.root, bones: x.bones.map(bone), order: x.order });
  return `${JSON.stringify({ version: 1, pxPerUnit: rig.pxPerUnit, views: { front: v(rig.views.front), back: v(rig.views.back) }, anims: Object.fromEntries(Object.entries(rig.anims).map(([n, a]) => [n, tidyAnim(a)])) }, null, 1)}\n`;
}
