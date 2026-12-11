// Camera C (owner 2026-12-11): the code that worked in screen directions follows the camera's turn (isoProjection.ts).
// At B (45°, the default) every helper must give what the old 45° formulas gave, down to exact zeros on diagonals.
import { ok, finish } from './check';
import {
  CAM_DEFAULT, CAM_PRESETS, CAM_YAW, SCREEN_RIGHT, SUM_NEAR, SUM_RIGHT, TO_CAMERA, fromScreen, groundToMap, mapSpan, nearShore, toScreen, yawBasis,
} from '../src/shared/isoProjection';

const S = Math.SQRT1_2;
ok(CAM_DEFAULT === 'B', 'the default angle is still B');
ok(CAM_YAW === Math.PI / 4 && SCREEN_RIGHT[0] === S && SCREEN_RIGHT[1] === -S && TO_CAMERA[0] === S && TO_CAMERA[1] === S, 'B: the turn is exactly π/4, right (√½, −√½), toward the camera (√½, √½)');
ok(mapSpan() === Math.SQRT2 && nearShore().join() === '0,4', 'B: the map is a diamond (√2 wide), the near shores are sides 0 and 1 (s 0..4)');
ok(SUM_RIGHT.join() === '1,-1' && SUM_NEAR.join() === '1,1', 'B: the 45° sums are exactly x − z and x + z');
const legacy = yawBasis('legacy');
ok(legacy.c === S && legacy.s === S && legacy.yaw === Math.PI / 4, 'the old view turns exactly 45° too');

// ---- B against the old formulas, over every whole and half degree plus the 8 keys and exact diagonals of many sizes.
const dirs: [number, number][] = [];
for (let a = 0; a < 720; a++) dirs.push([Math.cos((a * Math.PI) / 360), Math.sin((a * Math.PI) / 360)]);
for (const k of [1e-6, 0.3, 1, 7.25, 1e4]) for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [0, 1], [-1, 0], [0, -1]]) dirs.push([x * k, z * k]);
const oldScreen = (dx: number, dz: number) => [(dx - dz) * S, (-dx - dz) * S];
/** SpriteActor's row and flip from (sx, sy) (a sheet with diagonals, side art facing right). */
const spriteRow = (sx: number, sy: number) => {
  const row = Math.round(Math.atan2(Math.abs(sx), -sy) / (Math.PI / 4));
  return `${row}${row !== 0 && row !== 4 && false !== sx > 0}`;
};
/** AnimatedActor's pick: which side may be used, and the nearest drawn angle. */
const animPick = (sx: number, sy: number) => {
  const ang = (Math.atan2(Math.abs(sx), -sy) * 180) / Math.PI;
  const near = [0, 45, 90, 135, 180].reduce((b, d) => (Math.abs(d - ang) < Math.abs(b - ang) ? d : b), 999);
  return `${sx > 0}${sx <= 0}${near}${Math.abs(sx) > 0.05}`;
};
let screenOk = true, rowsOk = true, signsOk = true, keysOk = true, mapOk = true;
for (const [dx, dz] of dirs) {
  const [ox, oy] = oldScreen(dx, dz);
  const [nx, ny] = toScreen(dx, dz);
  if (ox !== nx || oy !== ny) screenOk = false;
  if (Math.sign(ox) !== Math.sign(nx) || Math.sign(oy) !== Math.sign(ny) || (ox === 0) !== (nx === 0) || (oy === 0) !== (ny === 0)) signsOk = false;
  if (spriteRow(ox, oy) !== spriteRow(nx, ny) || animPick(ox, oy) !== animPick(nx, ny)) rowsOk = false;
  const [mx, my] = groundToMap(dx, dz);
  if (mx !== (dx - dz) * S || my !== (dx + dz) * S) mapOk = false;
}
for (const sx of [-1, 0, 1]) for (const sy of [-1, 0, 1]) {
  // Game.ts before: RIGHT = (√½, −√½), UP = (−√½, −√½); x = RIGHT.x·sx + UP.x·sy.
  const [x, z] = fromScreen(sx, sy);
  if (x !== S * sx + -S * sy || z !== -S * sx + -S * sy) keysOk = false;
}
ok(screenOk, 'B: toScreen = the old (dx − dz)·√½, (−dx − dz)·√½, bit for bit');
ok(signsOk, 'B: the same signs and the same exact zeros (W+D walks straight up the screen, as before)');
ok(rowsOk, 'B: the same sprite rows, flips and animation picks for every direction');
ok(keysOk, 'B: walking keys give bit for bit the old directions');
ok(mapOk, 'B: map points = the old (x − z)·√½, (x + z)·√½ bit for bit');

// ---- C: no turn. Up the screen is −z, the screen's right is +x.
const C = yawBasis(CAM_PRESETS.C!);
ok(C.yaw === 0 && C.c === 1 && C.s === 0, 'C: no turn, exact cos 1 and sin 0');
const eq = (a: [number, number], b: [number, number]) => a[0] === b[0] && a[1] === b[1] || (Math.abs(a[0] - b[0]) < 1e-12 && Math.abs(a[1] - b[1]) < 1e-12);
ok(eq(fromScreen(0, 1, C), [0, -1]) && eq(fromScreen(1, 0, C), [1, 0]) && eq(fromScreen(0, -1, C), [0, 1]) && eq(fromScreen(-1, 0, C), [-1, 0]), 'C: W walks −z, D +x, S +z, A −x');
const [fx, fy] = toScreen(0, 1, C);
const [rx, ry] = toScreen(1, 0, C);
ok(spriteRow(fx, fy) === '0false' && spriteRow(rx, ry) === '2true', 'C: facing +z shows the front row, facing +x the side row (to the right)');
ok(eq(groundToMap(1, 0, C), [1, 0]) && eq(groundToMap(0, 1, C), [0, 1]) && mapSpan(C) === 1, 'C: the map is not turned: a square, x right, z down');
ok(nearShore(C).join() === '0,2', 'C: only side 0 (along z = 1) faces the camera');
ok(nearShore(yawBasis({ pitch: 60, yaw: 90 })).join() === '2,4' && nearShore(yawBasis({ pitch: 60, yaw: -45 })).join() === '6,10', 'other turns: 90° → side 1, −45° → sides 3 and 0');

finish('camera-yaw');
