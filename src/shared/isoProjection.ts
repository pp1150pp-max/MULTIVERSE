// The game camera's projection, shared by the game (src/client/world.ts) and the /admin map editor so both draw the same view.
// Plain numbers only: this folder may not import `three`. The game builds its THREE vectors from these tuples.
// The camera sits along ISO_RAW from its target and looks at it (orthographic). Default: 60° pitch, 45° yaw (owner 2026-12-11).

export type Vec3 = readonly [number, number, number];

/** A camera angle: pitch = degrees above the ground (90 = straight down), yaw = degrees around the up axis
 * (45 = the map reads as a diamond, 0 = map edges line up with the screen). 'legacy' = the old [1, 1.45, 1] view. */
export type CamAngle = { pitch: number; yaw: number } | 'legacy';

/**
 * Camera angle presets (owner compared them 2026-12-11 and picked B). Try another with `?cam=A` … `?cam=E` in the URL,
 * or `?campitch=60&camyaw=45`; the choice stays in this browser (localStorage `mv.cam`) until `?cam=B` / `?cam=default`.
 * Read once at page load, so a change needs a reload. The old art (buildings, props) is drawn for a 45° yaw; the owner chose C
 * (2026-12-11) as the angle the new art is drawn for. The code follows any yaw (the helpers below); the default stays B.
 */
export const CAM_PRESETS: Record<string, CamAngle> = {
  A: 'legacy', // the view before 2026-12: [1, 1.45, 1] ≈ 45.7° pitch, 45° yaw
  B: { pitch: 60, yaw: 45 },
  C: { pitch: 60, yaw: 0 },
  D: { pitch: 75, yaw: 45 },
  E: { pitch: 89.5, yaw: 45 }, // "straight down"; a hair under 90 keeps the depth sort working
};
export const CAM_DEFAULT = 'B';

function camAngle(): CamAngle {
  const def = CAM_PRESETS[CAM_DEFAULT]!;
  try {
    const g = globalThis as { location?: { search: string }; localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } };
    if (!g.location || !g.localStorage) return def;
    const ls = g.localStorage;
    const q = new URLSearchParams(g.location.search);
    const preset = q.get('cam')?.toUpperCase();
    const pitch = Number(q.get('campitch'));
    const yaw = Number(q.get('camyaw') ?? 45);
    if (preset === 'DEFAULT' || preset === CAM_DEFAULT) ls.removeItem('mv.cam');
    else if (preset && preset in CAM_PRESETS) ls.setItem('mv.cam', preset);
    else if (pitch > 0 && pitch <= 90 && Number.isFinite(yaw)) ls.setItem('mv.cam', JSON.stringify({ pitch: Math.min(pitch, 89.5), yaw }));
    const saved = ls.getItem('mv.cam');
    if (!saved) return def;
    if (saved in CAM_PRESETS) return CAM_PRESETS[saved]!;
    const v = JSON.parse(saved) as { pitch?: unknown; yaw?: unknown } | null;
    return v && typeof v.pitch === 'number' && typeof v.yaw === 'number' ? { pitch: v.pitch, yaw: v.yaw } : def;
  } catch {
    return def;
  }
}
/** The camera angle in use. */
export const CAM_ANGLE: CamAngle = camAngle();
const rad = (d: number) => (d * Math.PI) / 180;
const A = CAM_ANGLE === 'legacy' ? null : CAM_ANGLE;

/** The direction from the target to the camera, NOT normalised (the game normalises it itself). */
export const ISO_RAW: Vec3 = A
  ? [Math.cos(rad(A.pitch)) * Math.sin(rad(A.yaw)), Math.sin(rad(A.pitch)), Math.cos(rad(A.pitch)) * Math.cos(rad(A.yaw))]
  : [1, 1.45, 1];
const len = Math.hypot(ISO_RAW[0], ISO_RAW[1], ISO_RAW[2]);
/** ISO_RAW normalised. */
export const ISO: Vec3 = [ISO_RAW[0] / len, ISO_RAW[1] / len, ISO_RAW[2] / len];
/** The camera's right on the ground (to the right of the screen). */
export const CAM_RIGHT_RAW: Vec3 = A ? [Math.cos(rad(A.yaw)), 0, -Math.sin(rad(A.yaw))] : [Math.SQRT1_2, 0, -Math.SQRT1_2];
/** The camera's up: cross(right, -ISO), normalised. */
export const CAM_UP_RAW: Vec3 = (() => {
  const r = CAM_RIGHT_RAW, d = [-ISO[0], -ISO[1], -ISO[2]];
  const c = [r[1] * d[2] - r[2] * d[1], r[2] * d[0] - r[0] * d[2], r[0] * d[1] - r[1] * d[0]];
  const l = Math.hypot(c[0], c[1], c[2]);
  return [c[0] / l, c[1] / l, c[2] / l] as unknown as Vec3;
})();

// ---- The camera's turn on the ground (yaw), for code that thinks in screen directions: facing rows, walking keys, the maps,
// sound pan, shadows. Until camera C all of it was written for 45° (Math.SQRT1_2, Math.PI / 4). cos and sin are snapped to
// exact 0, ±1, ±√½, so at 45° (B and the old view) these give exactly those numbers: an exact diagonal (W+D) still comes out
// exactly 0 across the screen, as it did.

/** A camera angle's turn: `yaw` in radians, and its cos `c` and sin `s` (snapped). */
export interface YawBasis { yaw: number; c: number; s: number }
const snap = (v: number): number => [0, 1, -1, Math.SQRT1_2, -Math.SQRT1_2].find((k) => Math.abs(v - k) < 1e-12) ?? v;
/** The turn of a camera angle (the old view turns 45°). */
export function yawBasis(angle: CamAngle): YawBasis {
  const yaw = angle === 'legacy' ? Math.PI / 4 : rad(angle.yaw);
  return { yaw, c: snap(Math.cos(yaw)), s: snap(Math.sin(yaw)) };
}
const Y = yawBasis(CAM_ANGLE);
/** The camera's turn round the up axis, radians (π/4 at 45°, 0 for C): `rotation.y = CAM_YAW` turns a thing's +x to the
 * screen's right and its +z toward the camera. */
export const CAM_YAW = Y.yaw;
/** The screen's right on the ground, (x, z), one unit. */
export const SCREEN_RIGHT: readonly [number, number] = [Y.c, -Y.s];
/** Toward the camera (down the screen) on the ground, (x, z), one unit. */
export const TO_CAMERA: readonly [number, number] = [Y.s, Y.c];
/**
 * SCREEN_RIGHT and TO_CAMERA × √2: exactly (1, −1) and (1, 1) at 45°. For values tuned on the 45° camera's sums:
 * x·SUM_RIGHT[0] + z·SUM_RIGHT[1] is exactly x − z there, x·SUM_NEAR[0] + z·SUM_NEAR[1] exactly x + z.
 */
export const SUM_RIGHT: readonly [number, number] = [SCREEN_RIGHT[0] / Math.SQRT1_2, SCREEN_RIGHT[1] / Math.SQRT1_2];
export const SUM_NEAR: readonly [number, number] = [TO_CAMERA[0] / Math.SQRT1_2, TO_CAMERA[1] / Math.SQRT1_2];

/**
 * A ground direction (dx, dz) as a screen direction: sx to the right, sy UP the screen (away from the camera). Only the turn,
 * no pitch squash, so the length stays the ground length. It undoes itself: fromScreen is the same turn.
 */
export function toScreen(dx: number, dz: number, b: YawBasis = Y): [number, number] {
  // At 45° in the old form, so B gives the old numbers bit for bit (even right on the edge between two facing rows).
  if (b.c === b.s) return [(dx - dz) * b.c, (-dx - dz) * b.c];
  return [dx * b.c - dz * b.s, -dx * b.s - dz * b.c];
}
/** A screen direction (sx right, sy up) as a ground direction (x, z). */
export const fromScreen: (sx: number, sy: number, b?: YawBasis) => [number, number] = toScreen;

/** The minimap and the big map show the zone from straight above, turned like the camera: a ground point → (mx right, my DOWN). */
export function groundToMap(x: number, z: number, b: YawBasis = Y): [number, number] {
  if (b.c === b.s) return [(x - z) * b.c, (x + z) * b.c]; // the old form at 45°, as toScreen
  return [x * b.c - z * b.s, x * b.s + z * b.c];
}
/** How wide a square zone is on the map, × its side: √2 at 45° (the map shows a diamond), 1 for C (a square). */
export const mapSpan = (b: YawBasis = Y): number => Math.abs(b.c) + Math.abs(b.s);

/**
 * The island's shores that face the camera, as positions along its edge (island.ts squarePoint: side 0 runs along z = 1,
 * side 1 along x = 1, side 2 along z = −1, side 3 along x = −1, each 2 long): [from, to]. 45°: [0, 4], C: [0, 2].
 */
export function nearShore(b: YawBasis = Y): [number, number] {
  const faces = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([x, z]) => x * b.s + z * b.c > 1e-9);
  const first = faces.findIndex((f, i) => f && !faces[(i + 3) % 4]);
  let n = 0;
  while (n < 4 && faces[(first + n) % 4]) n++;
  return [first * 2, (first + n) * 2];
}

/** Town pieces whose picture stands on its bottom edge (anchor y 0) instead of sunk 3% into the ground. */
export const TOWN2_PROP_RE = /^(bld_|town_fountain$|quest_board$|crystal_stall$|lamp_post$|bench_|planter$|banner_pole$|crates$|barrels$|flower_box$|potted_tree$|low_stall_|garden_bed$|hedge_|house_back_|woodpile$|town_statue$|row_|mk_|ml_|mr_|b3_)/;
/** Sprite anchor, from the bottom edge up, as a fraction of the picture's height. */
export const spriteAnchorY = (key: string): number => (TOWN2_PROP_RE.test(key) ? 0 : 0.03);

/** World point on the ground (x, 0, z) → camera plane: sx to the right, sy UP (both in world units). */
export function groundToCam(x: number, z: number, y = 0): [number, number] {
  return [x * CAM_RIGHT_RAW[0] + z * CAM_RIGHT_RAW[2], x * CAM_UP_RAW[0] + y * CAM_UP_RAW[1] + z * CAM_UP_RAW[2]];
}

/** Camera plane (sx right, sy up) → the ground point (y = 0) that lands there. */
export function camToGround(sx: number, sy: number): [number, number] {
  // sx = rx·x + rz·z ; sy = ux·x + uz·z  → solve the 2×2.
  const a = CAM_RIGHT_RAW[0], b = CAM_RIGHT_RAW[2], c = CAM_UP_RAW[0], d = CAM_UP_RAW[2];
  const det = a * d - b * c;
  return [(sx * d - b * sy) / det, (a * sy - c * sx) / det];
}

/** Larger = nearer the camera = drawn later. */
export const depthOf = (x: number, z: number): number => x * ISO[0] + z * ISO[2];
