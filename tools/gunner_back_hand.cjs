// Owner 2026-11-29: in the gunslinger's run, three-quarter back view, the empty hand swinging behind showed a gold loop
// round the fingers, as if holding a pistol grip (Codex kept it when asked to remove it). This puts frame 5's clean
// fist, aligned at the wrist, on frames 2, 3, 4, 6, 7 and 8. Positions fit the sheet cut from the raws of PR #603:
// run it again after any re-cut of run.png. Usage: node tools/gunner_back_hand.cjs
//
// Owner 2026-12-01: two flaws in the back view redrawn with alternating legs (Codex): the empty hand is spread open in
// frames 5 and 6 (a fist everywhere else), and the gun hand is much paler in frames 2, 3 and 6. Frame 1's fist goes on
// 5 and 6, and the pale wrists take the colour of frame 5's dark glove. The back view's positions fit only the raws in
// raw/gunslinger/legs/ (run_down.png, run_up.png): cut run.png with those, not run_down.png / run_up_fix2.png.
const sharp = require('sharp');
const SRC = [229, 218];
const WRIST = { 2: [233, 216], 3: [229, 213], 4: [237, 199], 6: [238, 216], 7: [231, 215], 8: [234, 200] };
// the looped hand to erase reaches further than the clean fist
const isOld = (dx, dy) => dx + dy >= 0 && Math.abs(dx - dy) <= 15 && dx <= 28 && dy <= 26 && dx >= -9 && dy >= -9;
const W = 384, TOP = 3 * 320;
// the hand: past the wrist line along the arm (down-right), and close to the arm so the coat stays untouched
const isHand = (dx, dy) => dx + dy >= 0 && Math.abs(dx - dy) <= 13 && dx <= 20 && dy <= 18 && dx >= -9 && dy >= -9;
(async () => {
  const file = require('path').join(__dirname, '..', 'public/assets/sprites/paper/player/gunslinger/run.png');
  const { data: d, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const orig = Buffer.from(d);
  const at = (frame, x, y) => ((TOP + y) * info.width + (frame - 1) * W + x) * 4;
  for (const [frame, [ax, ay]] of Object.entries(WRIST)) {
    for (let dy = -9; dy <= 26; dy++) for (let dx = -9; dx <= 28; dx++) {
      if (isOld(dx, dy)) d.fill(0, at(+frame, ax + dx, ay + dy), at(+frame, ax + dx, ay + dy) + 4);
    }
    for (let dy = -9; dy <= 18; dy++) for (let dx = -9; dx <= 20; dx++) {
      const s = at(5, SRC[0] + dx, SRC[1] + dy);
      if (isHand(dx, dy) && orig[s + 3]) orig.copy(d, at(+frame, ax + dx, ay + dy), s, s + 4);
    }
  }
  // leftovers of the old loop: dark red pixels beside the wrist (frames 2, 6) and loose specks near the hand
  for (const [frame, x0, y0, x1, y1] of [[2, 226, 217, 231, 223], [6, 231, 217, 236, 223]]) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const k = at(frame, x, y);
      if (d[k] > 95 && d[k + 1] < 45) d.fill(0, k, k + 4);
    }
  }
  for (const [frame, [ax, ay]] of Object.entries(WRIST)) {
    const seen = new Set();
    for (let y = ay - 14; y <= ay + 28; y++) for (let x = ax - 12; x <= ax + 30; x++) {
      if (seen.has(y * W + x) || !d[at(+frame, x, y) + 3]) continue;
      const part = [[x, y]];
      seen.add(y * W + x);
      for (let i = 0; i < part.length; i++) {
        const [px, py] = part[i];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx, ny = py + dy;
          if (nx >= 0 && ny >= 0 && nx < W && ny < 320 && !seen.has(ny * W + nx) && d[at(+frame, nx, ny) + 3]) { seen.add(ny * W + nx); part.push([nx, ny]); }
        }
      }
      if (part.length < 20) for (const [px, py] of part) d.fill(0, at(+frame, px, py), at(+frame, px, py) + 4);
    }
  }
  for (const [frame, x, y] of [[2, 229, 219], [6, 234, 219]]) d.fill(0, at(frame, x, y), at(frame, x, y) + 4); // two bright edge pixels
  backView(d, info.width);
  await sharp(d, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 9 }).toFile(file);
  console.log('ok');
})();

/** The back view (row 4). */
function backView(d, width) {
  const orig = Buffer.from(d);
  const at = (frame, x, y) => ((4 * 320 + y) * width + (frame - 1) * W + x) * 4;

  // The hand past the cuff: everything joined to it on the far side of the cuff's lower edge (the coat is apart).
  const hand = (frame, [ax, ay], seed) => {
    const past = (x, y) => 0.66 * (x - ax) + 0.75 * (y - ay) >= -0.5 && Math.hypot(x - ax, y - ay) < 40;
    const start = [ax + seed[0], ay + seed[1]];
    const seen = new Set([start[1] * W + start[0]]);
    const part = [start];
    for (let i = 0; i < part.length; i++) {
      const [px, py] = part[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = px + dx, y = py + dy;
        if (!seen.has(y * W + x) && past(x, y) && orig[at(frame, x, y) + 3] > 12) { seen.add(y * W + x); part.push([x, y]); }
      }
    }
    return part;
  };
  const FIST = [232, 212];
  const fist = hand(1, FIST, [3, 7]);
  for (const [frame, [ax, ay]] of [[5, [232, 213]], [6, [227, 217]]]) {
    for (const [x, y] of hand(frame, [ax, ay], [7, 12])) d.fill(0, at(frame, x, y), at(frame, x, y) + 4);
    for (const [x, y] of fist) {
      const s = at(1, x, y);
      orig.copy(d, at(frame, x + ax - FIST[0], y + ay - FIST[1]), s, s + 4);
    }
  }

  // Pale wrist and glove of the gun hand (the gold cuff and the pistol keep their colours).
  const inside = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [a, b] = P[i], [e, f] = P[j]; if (b > y !== f > y && x < ((e - a) * (y - b)) / (f - b) + a) c = !c; } return c; };
  const gold = (k) => orig[k] > 150 && orig[k + 1] > 85 && orig[k + 2] < orig[k + 1] * 0.5;
  const pixels = (frame, P) => {
    const out = [];
    for (let y = Math.min(...P.map((p) => p[1])); y <= Math.max(...P.map((p) => p[1])); y++) {
      for (let x = Math.min(...P.map((p) => p[0])); x <= Math.max(...P.map((p) => p[0])); x++) {
        const k = at(frame, x, y);
        if (inside(P, x + 0.01, y + 0.01) && orig[k + 3] && !gold(k)) out.push(k);
      }
    }
    return out;
  };
  const stats = (ks) => [0, 1, 2].map((c) => {
    const mean = ks.reduce((a, k) => a + orig[k + c], 0) / ks.length;
    return [mean, Math.sqrt(ks.reduce((a, k) => a + (orig[k + c] - mean) ** 2, 0) / ks.length)];
  });
  const to = stats(pixels(5, [[143, 214], [150, 212], [156, 216], [154, 224], [148, 228], [145, 222]]));
  const PALE = {
    2: [[145, 222], [149, 217], [155, 215], [162, 219], [163, 226], [161, 233], [156, 238], [150, 236], [146, 229]],
    3: [[141, 218], [146, 212], [152, 210], [156, 204], [162, 202], [168, 207], [163, 214], [157, 219], [156, 226], [150, 230], [144, 227]],
    6: [[151, 211], [156, 207], [162, 210], [167, 214], [163, 220], [158, 224], [160, 230], [154, 235], [148, 233], [145, 227], [147, 219]],
  };
  for (const [frame, P] of Object.entries(PALE)) {
    const ks = pixels(+frame, P);
    const from = stats(ks);
    for (const k of ks) for (let c = 0; c < 3; c++) {
      const k2 = Math.min(1, to[c][1] / from[c][1]);
      d[k + c] = Math.max(0, Math.min(255, Math.round((orig[k + c] - from[c][0]) * k2 + to[c][0])));
    }
  }
}
