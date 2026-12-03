// The /admin bone editor's rules (docs/systems/rig-editor.md), shared by the editor page and the server that checks what
// it sends. The editor changes only where the bones sit (`views`): pivot, at, rest angle, picture, draw order, root.
// It never adds, removes or re-parents a bone, so the animations in rig.json (which name the bones) stay valid; the
// animations and pxPerUnit always come from the rig.json in the repo, never from the page.
import { parseRig, RIG_VIEWS, partOf, type RigBoneDef, type RigDef, type RigViewDef, type RigViewName } from './rigMath';

/** Rigs the editor knows (folder under public/assets/sprites/player/<id>_rig/). */
export const RIG_IDS = ['sword'] as const;
export type RigId = (typeof RIG_IDS)[number];
export const isRigId = (v: unknown): v is RigId => typeof v === 'string' && (RIG_IDS as readonly string[]).includes(v);

export type RigViews = Record<RigViewName, RigViewDef>;

/** Biggest body the page may send (the two views are ~6 KB). */
export const RIG_BODY_MAX = 64 * 1024;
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

/** The rig the game uses: the shipped one with these views. */
export const withViews = (base: RigDef, views: RigViews): RigDef => ({ ...base, views });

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
  return `${JSON.stringify({ version: 1, pxPerUnit: rig.pxPerUnit, views: { front: v(rig.views.front), back: v(rig.views.back) }, anims: rig.anims }, null, 1)}\n`;
}
