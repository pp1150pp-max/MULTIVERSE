// Owner 2026-12-02: the gunslinger's side run (left, and right which is the same row flipped) didn't bob: its raw row
// lifts only the legs in the airborne frames, the head stays on one line in all 8 frames (2 px apart, where the sword
// and mage side runs move 13-14 px and the gunslinger's other directions 14-27 px). tools/cut_paper_char.cjs keeps the
// raw's heights, so the cause is the drawing. Owner chose to move the 8 frames up and down by script instead of a new
// picture: whole pixels, so colours stay exactly as they are. Feet stay on the ground in the step frames (1-2, 5-6),
// the airborne ones (3-4, 7-8) rise with the legs. Skips the row if it already bobs, so running it twice does
// nothing. Run again after any re-cut of run.png (after tools/gunner_back_hand.cjs, which patches other rows).
// Usage: node tools/gunner_side_bob.cjs
const path = require('path');
const sharp = require('sharp');

/** Pixels each frame moves, + = down. */
const SHIFT = [0, 1, -7, -10, 0, 1, -7, -10];
const W = 384, H = 320, ROW = 2; // rows: down, down_side, side, up_side, up

(async () => {
  const file = path.join(__dirname, '..', 'public/assets/sprites/paper/player/gunslinger/run.png');
  const { data: d, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (f, x, y) => ((ROW * H + y) * info.width + f * W + x) * 4;
  const tops = [];
  for (let f = 0; f < 8; f++) {
    let t = H;
    for (let y = 0; y < H && t === H; y++) for (let x = 0; x < W; x++) if (d[at(f, x, y) + 3] > 128) { t = y; break; }
    tops.push(t);
  }
  if (Math.max(...tops) - Math.min(...tops) > 6) {
    console.log(`side row already bobs (head ${tops.join(',')}), left as is`);
    return;
  }
  const orig = Buffer.from(d);
  for (let f = 0; f < 8; f++) {
    const s = SHIFT[f];
    for (let y = 0; y < H; y++) {
      const from = y - s;
      if (from < 0 || from >= H) d.fill(0, at(f, 0, y), at(f, W, y));
      else orig.copy(d, at(f, 0, y), at(f, 0, from), at(f, W, from));
    }
  }
  await sharp(d, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 9 }).toFile(file + '.tmp');
  require('fs').renameSync(file + '.tmp', file);
  console.log('side row moved', SHIFT.join(','));
})();
