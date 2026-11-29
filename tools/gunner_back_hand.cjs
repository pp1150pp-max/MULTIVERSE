// Owner 2026-11-29: in the gunslinger's run, three-quarter back view, the empty hand swinging behind showed a gold loop
// round the fingers, as if holding a pistol grip (Codex kept it when asked to remove it). This puts frame 5's clean
// fist, aligned at the wrist, on frames 2, 3, 4, 6, 7 and 8. Positions fit the sheet cut from the raws of PR #603:
// run it again after any re-cut of run.png. Usage: node tools/gunner_back_hand.cjs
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
  await sharp(d, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 9 }).toFile(file);
  console.log('ok');
})();
