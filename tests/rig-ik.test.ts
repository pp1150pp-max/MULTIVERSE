// Two-bone IK of the rig editor (src/shared/rig/rigIk.ts): the end reaches the target, the joint keeps its bend.
import { ok, finish } from './check';
import { solveTwoBone, turnAround } from '../src/shared/rig/rigIk';
import type { Vec } from '../src/shared/rig/rigMath';

const near = (a: Vec, b: Vec, eps = 1e-6) => Math.hypot(a[0] - b[0], a[1] - b[1]) < eps;

/** Applies a solve the way the editor does: the first bone turns around A, then the second around the new joint. */
function apply(pA: Vec, pB: Vec, pE: Vec, a: number, b: number): { B: Vec; E: Vec } {
  const B = turnAround(pB, pA, a);
  const E1 = turnAround(pE, pA, a);
  return { B, E: turnAround(E1, B, b) };
}
const side = (A: Vec, B: Vec, E: Vec) => Math.sign((B[0] - A[0]) * (E[1] - B[1]) - (B[1] - A[1]) * (E[0] - B[0]));

// An arm hanging down from the shoulder with the elbow bent forward (to the left, like the paper knight).
const A: Vec = [0, 100];
const B: Vec = [-5, 60];
const E: Vec = [5, 22];

{
  const T: Vec = [-30, 50];
  const r = solveTwoBone(A, B, E, T)!;
  const got = apply(A, B, E, r.a, r.b);
  ok(near(got.E, T, 1e-6), 'the end reaches a target in reach');
  ok(Math.abs(Math.hypot(got.B[0] - A[0], got.B[1] - A[1]) - Math.hypot(B[0] - A[0], B[1] - A[1])) < 1e-9, 'the first bone keeps its length');
  ok(side(A, got.B, got.E) === side(A, B, E), 'the joint keeps bending the same way');
}
{
  const T: Vec = [200, 100];
  const r = solveTwoBone(A, B, E, T)!;
  const got = apply(A, B, E, r.a, r.b);
  const dir = Math.atan2(got.E[1] - A[1], got.E[0] - A[0]);
  ok(Math.abs(dir - 0) < 1e-3, 'out of reach: the chain points straight at the target');
}
{
  const r = solveTwoBone(A, B, E, E)!;
  ok(Math.abs(r.a) < 1e-6 && Math.abs(r.b) < 1e-6, 'the end already at the target: nothing turns');
}
ok(solveTwoBone(A, A, E, [0, 0]) === undefined, 'a bone with no length: no solve');
// The other bend direction is kept too.
{
  const E2: Vec = [-15, 22];
  const T: Vec = [10, 40];
  const r = solveTwoBone(A, B, E2, T)!;
  const got = apply(A, B, E2, r.a, r.b);
  ok(near(got.E, T, 1e-6) && side(A, got.B, got.E) === side(A, B, E2), 'bend the other way: reaches and keeps the side');
}

finish('rig-ik');
