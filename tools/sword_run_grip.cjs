// The paper sword knight's run, re-done by Codex so the right hand grips the sword in every frame
// (brief: art_templates/papercraft_chars/SWORD_RUN_GRIP_CODEX.md). The raw run rows were never kept, so the edit
// starts from the game's own run.png:
//   node tools/sword_run_grip.cjs inputs   -> D:\Claude\Game\codex_art_refs\knight_run_<dir>.png (what Codex edits)
//   node tools/sword_run_grip.cjs splice [--preview]
//     reads art_templates/papercraft_chars/raw/sword/run_grip_<dir>.png (Codex's edits) and writes them back into
//     public/assets/sprites/paper/player/sword/run.png. --preview writes a before/after picture to the raw folder instead.
// Each input is 1536x1024 (a size the image generator makes as is): flat magenta, the 8 frames in a 4x2 grid of
// 384x512 cells, frame 1-4 on top, 5-8 below, each 384x320 game cell centred in its grid cell.
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(ROOT, 'public/assets/sprites/paper/player/sword/run.png');
const REFS = process.env.CODEX_REFS || path.join(ROOT, '..', 'codex_art_refs');
const RAW = process.env.SWORD_RAW || path.join(ROOT, 'art_templates/papercraft_chars/raw/sword');
const DIRS = ['down', 'down_side', 'side', 'up_side', 'up'];
const FRAMES = 8;
const CW = 384; // game cell
const CH = 320;
const GW = 384; // grid cell in the Codex picture
const GH = 512;
const PAD_Y = (GH - CH) / 2;
const W = GW * 4;
const H = GH * 2;
const MAGENTA = { r: 255, g: 0, b: 255, alpha: 1 };

const gridPos = (f) => ({ x: (f % 4) * GW, y: Math.floor(f / 4) * GH });

async function rawRGBA(input) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, d: data };
}

async function makeInputs() {
  fs.mkdirSync(REFS, { recursive: true });
  for (const [row, dir] of DIRS.entries()) {
    const parts = [];
    for (let f = 0; f < FRAMES; f++) {
      const cell = await sharp(RUN).extract({ left: f * CW, top: row * CH, width: CW, height: CH }).png().toBuffer();
      const p = gridPos(f);
      parts.push({ input: cell, left: p.x, top: p.y + PAD_Y });
    }
    const out = path.join(REFS, `knight_run_${dir}.png`);
    await sharp({ create: { width: W, height: H, channels: 4, background: MAGENTA } }).composite(parts).flatten({ background: MAGENTA }).png().toFile(out);
    console.log(out);
  }
}

/** Magenta out, a purple fringe pulled back (as in tools/cut_paper_char.cjs), then specks dropped. */
function key(img) {
  const { w, h, d } = img;
  for (let i = 0; i < w * h * 4; i += 4) {
    const low = Math.min(d[i], d[i + 2]) - d[i + 1];
    if (low > 70 && Math.abs(d[i] - d[i + 2]) < 90) d[i + 3] = 0;
    else {
      d[i + 3] = 255;
      if (low > 25) {
        const g = d[i + 1];
        d[i] = Math.min(d[i], g + 22);
        d[i + 2] = Math.min(d[i + 2], g + 22);
      }
    }
  }
  return img;
}

/** Crop of an RGBA image; pieces smaller than `minPiece` pixels are cleared. */
function crop(img, x0, y0, w, h, minPiece = 0) {
  const d = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) img.d.copy(d, y * w * 4, ((y0 + y) * img.w + x0) * 4, ((y0 + y) * img.w + x0 + w) * 4);
  const out = { w, h, d };
  if (minPiece) {
    const seen = new Uint8Array(w * h);
    for (let s = 0; s < w * h; s++) {
      if (seen[s] || !d[s * 4 + 3]) continue;
      const px = [];
      const stack = [s];
      seen[s] = 1;
      while (stack.length) {
        const k = stack.pop();
        px.push(k);
        const x = k % w;
        const y = (k - x) / w;
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const t = ny * w + nx;
          if (!seen[t] && d[t * 4 + 3]) { seen[t] = 1; stack.push(t); }
        }
      }
      if (px.length < minPiece) for (const k of px) d[k * 4 + 3] = 0;
    }
  }
  return out;
}

/** Opaque box, and the head's centre x (mean x of the top quarter of the box: the sword stays low). */
function measure(img) {
  const { w, h, d } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 127) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const top = y0 + Math.round((y1 - y0) / 4);
  let sx = 0, n = 0;
  for (let y = y0; y <= top; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 127) { sx += x; n++; }
  return { x0, y0, x1: x1 + 1, y1: y1 + 1, headX: sx / n };
}

const median = (a) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)];

async function splice(preview) {
  const run = await rawRGBA(RUN);
  const out = Buffer.from(run.d);
  const shows = [];
  for (const [row, dir] of DIRS.entries()) {
    const file = path.join(RAW, `run_grip_${dir}.png`);
    if (!fs.existsSync(file)) { console.log(`skip ${dir}: no ${file}`); continue; }
    const meta = await sharp(file).metadata();
    const buf = meta.width === W && meta.height === H ? file : await sharp(file).resize(W, H, { fit: 'fill' }).png().toBuffer();
    if (buf !== file) console.warn(`  ! ${dir}: ${meta.width}x${meta.height}, resized to ${W}x${H}`);
    const pic = key(await rawRGBA(buf));
    const olds = [];
    const news = [];
    for (let f = 0; f < FRAMES; f++) {
      olds.push(crop(run, f * CW, row * CH, CW, CH));
      const p = gridPos(f);
      news.push(crop(pic, p.x, p.y, GW, GH, 30));
    }
    const mo = olds.map(measure);
    const mn = news.map(measure);
    // One scale per row (never per frame), from the body height: head top to the lowest pixel.
    const k = median(mo.map((o, f) => (o.y1 - o.y0) / (mn[f].y1 - mn[f].y0)));
    console.log(`${dir}: scale x${k.toFixed(3)}`);
    for (let f = 0; f < FRAMES; f++) {
      const sw = Math.round(GW * k);
      const sh = Math.round(GH * k);
      const scaled = await rawRGBA(await sharp(news[f].d, { raw: { width: GW, height: GH, channels: 4 } }).resize(sw, sh, { kernel: 'lanczos3' }).png().toBuffer());
      // Lowest pixel (the boots) and the head's centre land where the old frame had them.
      const dx = Math.round(mo[f].headX - mn[f].headX * k);
      const dy = Math.round(mo[f].y1 - mn[f].y1 * k);
      for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
        const sx = x - dx;
        const sy = y - dy;
        const o = ((row * CH + y) * run.w + f * CW + x) * 4;
        if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) { out.fill(0, o, o + 4); continue; }
        scaled.d.copy(out, o, (sy * sw + sx) * 4, (sy * sw + sx) * 4 + 4);
      }
    }
    shows.push(row);
  }
  if (!shows.length) return console.log('nothing to splice');
  if (!preview) {
    await sharp(out, { raw: { width: run.w, height: run.h, channels: 4 } }).png({ compressionLevel: 9 }).toFile(RUN);
    return console.log(`wrote ${RUN}`);
  }
  // Before (top) and after (bottom) of each changed row, on grass green.
  const parts = [];
  for (const [i, row] of shows.entries()) {
    for (const [j, src] of [run.d, out].entries()) {
      const strip = await sharp(src, { raw: { width: run.w, height: run.h, channels: 4 } }).extract({ left: 0, top: row * CH, width: run.w, height: CH }).png().toBuffer();
      parts.push({ input: strip, left: 0, top: (i * 2 + j) * CH });
    }
  }
  const file = path.join(RAW, 'run_grip_preview.png');
  await sharp({ create: { width: run.w, height: shows.length * 2 * CH, channels: 4, background: { r: 127, g: 176, b: 80, alpha: 1 } } }).composite(parts).png().toFile(file);
  console.log(file);
}

// ONE-TIME step, already used to build the Codex input of the 2026-12-01 redraw: do not run it on the new run.png.
// Codex's edit still left two frames with an empty fist (owner 2026-12-01): down_side frames 4 and 8 swing the sword
// hand up in front, but the sword stayed low. `regrip` lifts only the sword (blade, guard, the bit of grip over the
// background; inside `poly`, below the fist) by `move` and draws it BEHIND the body, so the hilt disappears into the fist.
const REGRIP = [
  { dir: 'down_side', frame: 3, move: [-10, -29], poly: [[84, 282], [88, 262], [134, 227], [140, 220], [150, 216], [163, 214], [164, 228], [158, 236], [159, 252], [150, 258], [112, 284]] },
  { dir: 'down_side', frame: 7, move: [-10, -27], poly: [[88, 280], [92, 262], [136, 225], [142, 219], [152, 215], [164, 214], [165, 228], [160, 234], [161, 250], [152, 256], [114, 282]] },
];

function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

async function regrip(preview) {
  const run = await rawRGBA(RUN);
  const out = Buffer.from(run.d);
  for (const { dir, frame, move, poly } of REGRIP) {
    const row = DIRS.indexOf(dir);
    const at = (x, y) => ((row * CH + y) * run.w + frame * CW + x) * 4;
    const sword = [];
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const o = at(x, y);
      if (!out[o + 3] || !inPoly(x + 0.5, y + 0.5, poly)) continue;
      sword.push([x, y, Buffer.from(out.subarray(o, o + 4))]);
      out.fill(0, o, o + 4);
    }
    // Behind the body: only show through where the frame is (partly) clear.
    for (const [x, y, c] of sword) {
      const nx = x + move[0];
      const ny = y + move[1];
      if (nx < 0 || ny < 0 || nx >= CW || ny >= CH) continue;
      const o = at(nx, ny);
      const da = out[o + 3] / 255;
      const sa = (c[3] / 255) * (1 - da);
      const a = da + sa;
      if (!a) continue;
      for (let k = 0; k < 3; k++) out[o + k] = Math.round((out[o + k] * da + c[k] * sa) / a);
      out[o + 3] = Math.round(a * 255);
    }
    console.log(`${dir} frame ${frame + 1}: moved ${sword.length} sword pixels by ${move}`);
  }
  if (!preview) {
    await sharp(out, { raw: { width: run.w, height: run.h, channels: 4 } }).png({ compressionLevel: 9 }).toFile(RUN);
    return console.log(`wrote ${RUN}`);
  }
  // Before (top) and after (bottom) of the changed frames, 2x on grass green.
  const file = process.env.PREVIEW || path.join(RAW, 'run_regrip_preview.png');
  const parts = [];
  for (const [i, { dir, frame }] of REGRIP.entries()) {
    for (const [j, src] of [run.d, out].entries()) {
      const cell = await sharp(src, { raw: { width: run.w, height: run.h, channels: 4 } })
        .extract({ left: frame * CW, top: DIRS.indexOf(dir) * CH, width: CW, height: CH }).resize(CW * 2, CH * 2).png().toBuffer();
      parts.push({ input: cell, left: i * CW * 2, top: j * CH * 2 });
    }
  }
  await sharp({ create: { width: REGRIP.length * CW * 2, height: CH * 4, channels: 4, background: { r: 127, g: 176, b: 80, alpha: 1 } } }).composite(parts).png().toFile(file);
  console.log(file);
}

const mode = process.argv[2];
if (mode === 'inputs') makeInputs();
else if (mode === 'splice') splice(process.argv.includes('--preview'));
else if (mode === 'regrip') regrip(process.argv.includes('--preview'));
else console.log('usage: node tools/sword_run_grip.cjs inputs | splice [--preview] | regrip [--preview]');
