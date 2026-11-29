// Cuts the leaderboard pictures (art_templates/leaderboard/PROMPTS.md): the menu button and the rank 1-3 medals, the
// side categories' icons and the eight boss portraits. Pictures are told apart by the empty space between them, so a
// sheet drawn a little off its grid still cuts right; a sheet with the wrong number of pictures throws.
// Usage: node tools/cut_leaderboard.cjs
const path = require('path');
const sharp = require('sharp');
const { keyBg } = require('./paper_key.cjs');

const ROOT = path.join(__dirname, '..');
const RAW = path.join(ROOT, 'art_templates/leaderboard/raw');
const UI = path.join(ROOT, 'public/assets/sprites/ui');
const PAPER_UI = path.join(ROOT, 'public/assets/sprites/paper/ui');
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

async function readKeyed(file, key = (img) => keyBg(img, { soft: true, minSpeck: 200 })) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const img = { w: info.width, h: info.height, d: data };
  key(img);
  return img;
}

/** How near (RGB distance) a pixel is to the background to be it: reached from the outside / shut in between pieces. */
const BG_REACHED = 100;
const BG_HOLE = 60;
/** Edge pixels this far from the background are all art; nearer ones are part see-through. */
const EDGE_SOLID = 170;

/**
 * Keys a sheet whose art is close to the background's hue (the purple kraken), which paper_key's hue test would eat:
 * only background-coloured pixels reached from the border (or nearly exactly the background, for holes) go, and
 * only the 2 px around them are made part see-through with the background's share taken out.
 */
function keyOutside(img) {
  const { w, h, d } = img;
  const bg = [0, 1, 2].map((c) => d[(2 * w + 2) * 4 + c]);
  const dist = (k) => Math.hypot(d[k * 4] - bg[0], d[k * 4 + 1] - bg[1], d[k * 4 + 2] - bg[2]);
  const out = new Uint8Array(w * h);
  const todo = [];
  const take = (k) => {
    if (!out[k] && dist(k) < BG_REACHED) {
      out[k] = 1;
      todo.push(k);
    }
  };
  for (let x = 0; x < w; x++) { take(x); take((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { take(y * w); take(y * w + w - 1); }
  while (todo.length) {
    const k = todo.pop();
    const x = k % w;
    if (x > 0) take(k - 1);
    if (x < w - 1) take(k + 1);
    if (k >= w) take(k - w);
    if (k < w * (h - 1)) take(k + w);
  }
  for (let k = 0; k < w * h; k++) if (!out[k] && dist(k) < BG_HOLE) out[k] = 1;
  const edge = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) {
    if (!out[k]) continue;
    const x = k % w, y = (k / w) | 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && !out[ny * w + nx]) edge[ny * w + nx] = 1;
    }
  }
  for (let k = 0; k < w * h; k++) {
    const i = k * 4;
    if (out[k]) d[i + 3] = 0;
    else if (edge[k]) {
      const a = Math.max(0, Math.min(1, (dist(k) - BG_HOLE) / (EDGE_SOLID - BG_HOLE)));
      if (a < 1 && a > 0) for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, Math.round((d[i + c] - (1 - a) * bg[c]) / a)));
      d[i + 3] = Math.round(a * 255);
    }
  }
}

/** The [from, to) runs along an axis that hold art inside the box; gaps narrower than `gap` pixels don't split a run. */
function runs(img, box, axis, gap = 6) {
  const across = axis === 'x';
  const [a0, a1] = across ? [box.left, box.left + box.width] : [box.top, box.top + box.height];
  const [b0, b1] = across ? [box.top, box.top + box.height] : [box.left, box.left + box.width];
  const out = [];
  for (let a = a0; a < a1; a++) {
    let ink = false;
    for (let b = b0; b < b1 && !ink; b++) ink = img.d[((across ? b : a) * img.w + (across ? a : b)) * 4 + 3] > 40;
    if (!ink) continue;
    const last = out[out.length - 1];
    if (last && a - last[1] <= gap) last[1] = a + 1;
    else out.push([a, a + 1]);
  }
  // Specks left by the keying are not pictures.
  return out.filter(([from, to]) => to - from > 20);
}

/** Cuts a sheet of `names.length / rows` pictures a row into one size x size picture each. */
async function cut(file, rows, names, size, outFile, key) {
  const img = await readKeyed(path.join(RAW, file), key);
  const all = { left: 0, top: 0, width: img.w, height: img.h };
  const bands = runs(img, all, 'y');
  if (bands.length !== rows) throw new Error(`${file}: ${bands.length} rows of pictures, expected ${rows}`);
  const perRow = names.length / rows;
  let n = 0;
  for (const [top, bottom] of bands) {
    const cells = runs(img, { left: 0, top, width: img.w, height: bottom - top }, 'x');
    if (cells.length !== perRow) throw new Error(`${file}: ${cells.length} pictures in a row, expected ${perRow}`);
    for (const [left, right] of cells) {
      const part = await sharp(img.d, { raw: { width: img.w, height: img.h, channels: 4 } })
        .extract({ left, top, width: right - left, height: bottom - top }).png().toBuffer();
      const art = await sharp(part).trim({ threshold: 1 }).png().toBuffer();
      await sharp(art).resize(size, size, { fit: 'contain', background: CLEAR, kernel: 'lanczos3' })
        .png({ compressionLevel: 9 }).toFile(outFile(names[n++]));
    }
  }
  console.log(file, names.join(' '));
}

async function main() {
  await cut('rank_icons.png', 1, ['ico_rank', 'lb_rank_1', 'lb_rank_2', 'lb_rank_3'], 96,
    (n) => path.join(n === 'ico_rank' ? PAPER_UI : UI, `${n}.png`));
  await cut('category_icons.png', 1, ['level', 'boss1', 'boss2', 'cards', 'gold'], 96, (n) => path.join(UI, `lb_cat_${n}.png`));
  await cut('boss_portraits.png', 2,
    ['forest_bear', 'bog_witch', 'yeti', 'volcano_heart', 'cannon_crab', 'pegleg_captain', 'ghost_captain', 'kraken'], 144,
    (n) => path.join(UI, `lb_boss_${n}.png`), keyOutside);
}
main().catch((e) => { console.error(e); process.exit(1); });
