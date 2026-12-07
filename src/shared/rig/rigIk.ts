// Two-bone IK for the rig editor (docs/plans/RIG_EDITOR_PLAN.md §4). Editor-only: the result is written as ordinary
// angle keys, so the game keeps playing plain FK animations. No three.js and no DOM.
//
// Positions are rig pixels (y up), angles degrees counter-clockwise, as in rigMath.ts.
import type { Vec } from './rigMath';

const DEG = 180 / Math.PI;

/** The turns that bring the chain's end to `target`: `a` for the first bone, `b` for the second (on top of `a`). */
export interface TwoBoneTurn {
  a: number;
  b: number;
}

/**
 * Turns a chain of two bones so the end point reaches `target` (or gets as close as it can).
 * - `pA`: first bone's pivot (it stays put), `pB`: second bone's pivot (the joint, e.g. the elbow), `pE`: the end
 *   (e.g. the wrist), all as they are now.
 * - The joint keeps bending the way it bends now (elbow / knee never flips).
 * Returns the extra degrees for the first bone (`a`) and the second bone (`b`, measured like a pose key: on top of
 * what it inherits from the first). Undefined when a bone has no length.
 */
export function solveTwoBone(pA: Vec, pB: Vec, pE: Vec, target: Vec): TwoBoneTurn | undefined {
  const l1 = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]);
  const l2 = Math.hypot(pE[0] - pB[0], pE[1] - pB[1]);
  if (l1 < 1e-6 || l2 < 1e-6) return undefined;
  const dirAB = Math.atan2(pB[1] - pA[1], pB[0] - pA[0]);
  const dirBE = Math.atan2(pE[1] - pB[1], pE[0] - pB[0]);
  // Which way the joint bends now: the side the end is on, seen along the first bone (+1 = left / counter-clockwise).
  const cross = (pB[0] - pA[0]) * (pE[1] - pB[1]) - (pB[1] - pA[1]) * (pE[0] - pB[0]);
  const bend = cross < 0 ? -1 : 1;

  const tx = target[0] - pA[0];
  const ty = target[1] - pA[1];
  const span = Math.hypot(tx, ty);
  // Out of reach: straight toward it (or folded as far as it goes); a hair short of straight keeps the bend side.
  const lo = Math.abs(l1 - l2) + 1e-4;
  const hi = l1 + l2 - 1e-4;
  const d = Math.min(hi, Math.max(lo, span));
  const base = span > 1e-9 ? Math.atan2(ty, tx) : dirAB;
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const angA = Math.acos(Math.min(1, Math.max(-1, cosA)));
  // The end sits on the `bend` side of the first bone, so the first bone leans the other way from the target line.
  const newAB = base - bend * angA;
  const jx = pA[0] + Math.cos(newAB) * l1;
  const jy = pA[1] + Math.sin(newAB) * l1;
  const ex = pA[0] + Math.cos(base) * d;
  const ey = pA[1] + Math.sin(base) * d;
  const newBE = Math.atan2(ey - jy, ex - jx);
  const a = wrap((newAB - dirAB) * DEG);
  const b = wrap((newBE - dirBE) * DEG - a);
  return { a, b };
}

/** Degrees in (-180, 180]. */
function wrap(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** Turns a point around `c` by `deg` degrees (counter-clockwise). */
export function turnAround(p: Vec, c: Vec, deg: number): Vec {
  const r = deg / DEG;
  const cs = Math.cos(r);
  const sn = Math.sin(r);
  const dx = p[0] - c[0];
  const dy = p[1] - c[1];
  return [c[0] + dx * cs - dy * sn, c[1] + dx * sn + dy * cs];
}
