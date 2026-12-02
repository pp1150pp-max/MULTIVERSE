// Cuts a gender-swap SKIN's raw sheets (one picture per pose and facing, 8 frames in a row, on a flat colour or already
// transparent) into the game's animation sheets: public/assets/sprites/paper/player/<class>_skin_<key>/<anim>.png (a row
// per direction, a column per frame) and a sprite.json in the same format as tools/cut_paper_char.cjs.
// Unlike cut_paper_char.cjs it does NOT take the 8 biggest pieces or equal columns: weapons and lying poses cross the
// neighbouring cell, so every connected piece (8-neighbours) of 200+ px goes to the frame holding most of its pixels.
// Usage: node tools/cut_paper_skin.cjs <pirate|flame|cyber> [--measure] [--src <skins folder>]
//   (needs sharp: run with NODE_PATH=<MULTIVERSE>/node_modules in a worktree without node_modules)
// The raw art is not in the repo: default src is D:\Claude\Game\codex_art_refs\skins\<class>\out\anim (owner's art folder).
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

const ROOT = path.join(__dirname, '..');
const DIRS = ['down', 'down_side', 'side', 'up_side', 'up'];
const FRAMES = 8;
/** The standing body is this tall and its feet this far above the cell's bottom: same as the normal characters. */
const BODY_PX = 200;
const FEET_PX = 16;
const MIN_CELL_W = 384;
const MIN_CELL_H = 320;
/** Pieces smaller than this are specks and dropped. Pixels further than this from the background colour are the figure. */
const MIN_PIECE = 200;
const KEY_DIST = 90;

const BASE = {
  idle: { fps: 10, loop: true },
  run: { fps: 20, loop: true },
  death: { fps: 14, dirs: ['side'], file: 'death_side' },
  ride: { fps: 8, loop: true },
};
const SKINS = {
  pirate: { cls: 'sword', anims: { ...BASE, attack: { fps: 24 }, attack_2: { fps: 24 }, attack_3: { fps: 24 } } },
  flame: { cls: 'mage', idleDir: 'cut', anims: { ...BASE, attack: { fps: 24 }, run_attack: { fps: 20, loop: true } } },
  cyber: { cls: 'gunslinger', idleDir: 'cut', anims: { ...BASE, attack: { fps: 24 }, run_attack: { fps: 20, loop: true } } },
};
const STANDING = new Set(['run', 'attack', 'attack_2', 'attack_3', 'run_attack']);

/** Reads a sheet: pixels, a 0-255 alpha with the background keyed out (colour pulled off the edge), and the figure mask. */
async function readSheet(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const n = w * h;
  let seeThrough = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) seeThrough++;
  const mask = new Uint8Array(n);
  const alpha = new Uint8Array(n);
  if (seeThrough > n * 0.05) {
    // Already cut out (the "cut" idles).
    for (let k = 0; k < n; k++) {
      alpha[k] = data[k * 4 + 3];
      mask[k] = alpha[k] > 128 ? 1 : 0;
    }
    return { w, h, d: data, mask, alpha };
  }
  // The background colour: the median of the four corners' squares.
  const samples = [];
  for (const [cx, cy] of [[0, 0], [w - 12, 0], [0, h - 12], [w - 12, h - 12]]) {
    for (let y = cy; y < cy + 12; y++) for (let x = cx; x < cx + 12; x++) samples.push(data.subarray((y * w + x) * 4, (y * w + x) * 4 + 3));
  }
  const med = (c) => samples.map((s) => s[c]).sort((a, b) => a - b)[samples.length >> 1];
  const bg = [med(0), med(1), med(2)];
  // Soft key (same as the art session's keyer): alpha ramps with the colour distance from the background, edge pixels
  // are un-mixed from it; the figure's pieces (mask) still come from a hard distance so the cut by pieces is unchanged.
  const T0 = 45, T1 = 150;
  for (let k = 0; k < n; k++) {
    const i = k * 4;
    const dr = data[i] - bg[0];
    const dg = data[i + 1] - bg[1];
    const db = data[i + 2] - bg[2];
    mask[k] = Math.sqrt(dr * dr + dg * dg + db * db) > KEY_DIST ? 1 : 0;
    const d = Math.abs(dr) + Math.abs(dg) + Math.abs(db);
    let a = (d - T0) / (T1 - T0);
    a = a <= 0 ? 0 : a >= 1 ? 1 : a;
    a = a * a * (3 - 2 * a);
    alpha[k] = Math.round(a * 255);
    if (a > 0 && a < 1) {
      for (let c = 0; c < 3; c++) data[i + c] = Math.max(0, Math.min(255, Math.round((data[i + c] - (1 - a) * bg[c]) / a)));
    }
  }
  // Despill: the background colour left in the opaque pixels within 2 px of a see-through one (green: cap G at the
  // larger of R and B; magenta: pull R and B down toward G).
  const green = bg[1] > bg[0] && bg[1] > bg[2];
  const near = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    if (alpha[k] < 128) continue;
    let e = false;
    for (let dy = -2; dy <= 2 && !e; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && alpha[ny * w + nx] < 128) { e = true; break; }
    }
    near[k] = e ? 1 : 0;
  }
  for (let k = 0; k < n; k++) {
    if (!alpha[k] || (!near[k] && alpha[k] === 255)) continue;
    const i = k * 4;
    let r = data[i], g = data[i + 1], bl = data[i + 2];
    if (green) {
      const m = Math.max(r, bl);
      if (g > m) g = m + (g - m) * 0.1;
    } else {
      const m = Math.min(r, bl);
      if (m > g) { const ex = (m - g) * 0.9; r -= ex; bl -= ex; }
    }
    data[i] = Math.max(0, r); data[i + 1] = Math.max(0, g); data[i + 2] = Math.max(0, bl);
  }
  return { w, h, d: data, mask, alpha };
}

/** The 8 frames of a row: pieces of 200+ px each to the frame holding most of their pixels. Returns [{ px[], x0, y0, x1, y1, cx }]. */
function frames(img, label) {
  const { w, h, mask, alpha } = img;
  const lab = new Int32Array(w * h).fill(-1);
  const comps = [];
  const cellOf = (x) => Math.min(FRAMES - 1, Math.floor((x * FRAMES) / w));
  for (let s = 0; s < w * h; s++) {
    if (lab[s] >= 0 || !mask[s]) continue;
    const id = comps.length;
    const counts = new Array(FRAMES).fill(0);
    let size = 0;
    const stack = [s];
    lab[s] = id;
    while (stack.length) {
      const k = stack.pop();
      size++;
      const x = k % w;
      const y = (k - x) / w;
      counts[cellOf(x)]++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const t = ny * w + nx;
        if (lab[t] < 0 && mask[t]) {
          lab[t] = id;
          stack.push(t);
        }
      }
    }
    const frame = size >= MIN_PIECE ? counts.indexOf(Math.max(...counts)) : -1;
    comps.push({ size, frame });
  }
  // Partly see-through edge pixels join the piece beside them (three rounds out).
  for (let round = 0; round < 3; round++) {
    const next = lab.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (lab[k] >= 0 || !alpha[k]) continue;
      let found = -1;
      for (let dy = -1; dy <= 1 && found < 0; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        if (lab[ny * w + nx] >= 0) { found = lab[ny * w + nx]; break; }
      }
      if (found >= 0) next[k] = found;
    }
    lab.set(next);
  }
  const out = Array.from({ length: FRAMES }, () => ({ px: [], x0: w, y0: h, x1: 0, y1: 0, sx: 0 }));
  for (let k = 0; k < w * h; k++) {
    if (lab[k] < 0 || !alpha[k]) continue;
    const f = comps[lab[k]].frame;
    if (f < 0) continue;
    const o = out[f];
    const x = k % w;
    const y = (k - x) / w;
    o.px.push(k);
    if (x < o.x0) o.x0 = x;
    if (x > o.x1) o.x1 = x;
    if (y < o.y0) o.y0 = y;
    if (y > o.y1) o.y1 = y;
    if (mask[k]) o.sx += x;
  }
  const empty = out.map((o, i) => (o.px.length ? -1 : i)).filter((i) => i >= 0);
  if (empty.length) throw new Error(`${label}: frame(s) ${empty.map((i) => i + 1).join(',')} have no figure`);
  return out.map((o) => ({ px: o.px, x0: o.x0, y0: o.y0, x1: o.x1 + 1, y1: o.y1 + 1, cx: o.sx / o.px.length }));
}

/**
 * A figure's body core, without the thin parts (a weapon, a trailing cape end): its height from the foot to the core's top
 * and the core's centre x in the sheet. The centre is the frame's anchor (the mass centre of the whole figure drifts with a
 * swung sword and made the loop jump from frame 8 back to frame 1).
 */
function coreInfo(img, f) {
  const w = f.x1 - f.x0;
  const h = f.y1 - f.y0;
  const R = Math.max(3, Math.round(img.w / 180));
  const S = new Int32Array((w + 1) * (h + 1));
  const mine = new Uint8Array(w * h);
  for (const k of f.px) if (img.mask[k]) mine[(Math.floor(k / img.w) - f.y0) * w + (k % img.w) - f.x0] = 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    S[(y + 1) * (w + 1) + x + 1] = mine[y * w + x] + S[y * (w + 1) + x + 1] + S[(y + 1) * (w + 1) + x] - S[y * (w + 1) + x];
  }
  const full = (2 * R + 1) ** 2;
  let top = -1, sx = 0, n = 0;
  for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) {
    const a = S[(y - R) * (w + 1) + x - R], b = S[(y - R) * (w + 1) + x + R + 1];
    const c = S[(y + R + 1) * (w + 1) + x - R], d = S[(y + R + 1) * (w + 1) + x + R + 1];
    if (d - b - c + a === full) {
      if (top < 0) top = Math.max(0, y - R);
      sx += x;
      n++;
    }
  }
  return { height: top < 0 ? h : h - top, cx: n ? f.x0 + sx / n : (f.x0 + f.x1) / 2 };
}
const coreHeight = (img, f) => coreInfo(img, f).height;

function alone(img, f) {
  const w = f.x1 - f.x0;
  const h = f.y1 - f.y0;
  const buf = Buffer.alloc(w * h * 4);
  for (const k of f.px) {
    const x = (k % img.w) - f.x0;
    const y = Math.floor(k / img.w) - f.y0;
    const o = (y * w + x) * 4;
    buf[o] = img.d[k * 4];
    buf[o + 1] = img.d[k * 4 + 1];
    buf[o + 2] = img.d[k * 4 + 2];
    buf[o + 3] = img.alpha[k];
  }
  return { buf, w, h };
}

async function main() {
  const key = process.argv[2];
  const measure = process.argv.includes('--measure');
  const si = process.argv.indexOf('--src');
  const skin = SKINS[key];
  if (!skin) throw new Error(`usage: node tools/cut_paper_skin.cjs <${Object.keys(SKINS).join('|')}> [--measure] [--src <skins folder>]`);
  const SRC = path.join(si > 0 ? process.argv[si + 1] : 'D:/Claude/Game/codex_art_refs/skins', skin.cls, 'out/anim');
  const OUT = path.join(ROOT, 'public/assets/sprites/paper/player', `${skin.cls}_skin_${key}`);
  const fileOf = (anim, def, dir) => {
    const name = `${def.file ?? anim}${def.file ? '' : `_${dir}`}.png`;
    const cut = anim === 'idle' && skin.idleDir ? path.join(SRC, skin.idleDir, name) : null;
    return cut && fs.existsSync(cut) ? cut : path.join(SRC, name);
  };
  const load = async (anim, def, dir) => {
    const file = fileOf(anim, def, dir);
    if (!fs.existsSync(file)) return null;
    const img = await readSheet(file);
    const figs = frames(img, path.basename(file));
    return { img, figs };
  };
  const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

  const idleK = {};
  const idleCore = {};
  for (const dir of DIRS) {
    const r = await load('idle', BASE.idle, dir);
    if (!r) throw new Error(`missing idle_${dir}.png`);
    idleK[dir] = BODY_PX / median(r.figs.map((f) => f.y1 - f.y0));
    idleCore[dir] = median(r.figs.map((f) => coreHeight(r.img, f)));
  }
  const manifest = { frameWidth: 256, frameHeight: 256, height: 2.4, feet: 0.0625, sideFaces: 'left', directions: DIRS, animations: {} };
  if (!measure) fs.mkdirSync(OUT, { recursive: true });
  for (const [anim, def] of Object.entries(skin.anims)) {
    const dirs = def.dirs ?? DIRS;
    const rows = [];
    let missing = false;
    for (const dir of dirs) {
      const r = await load(anim, def, dir);
      if (!r) { missing = true; break; }
      const own = STANDING.has(anim) ? median(r.figs.map((f) => coreHeight(r.img, f))) : idleCore[dir];
      const k = idleK[dir] * (idleCore[dir] / own);
      // The row's ground: the lowest foot of its frames, so hops and falls keep their height above it.
      const ground = Math.max(...r.figs.map((f) => f.y1));
      rows.push({ dir, r, k, ground });
      if (measure) console.log(`${anim}_${dir}: x${(k / idleK[dir]).toFixed(3)} of idle, body ${own}px, figure ${Math.round(median(r.figs.map((f) => f.y1 - f.y0)) * k)}px`);
    }
    if (missing) { console.warn(`- ${anim}: not all directions there, skipped`); continue; }
    // The cell fits the widest / tallest frame of the whole animation.
    let half = 0, up = 0, down = 0;
    for (const { r, k, ground } of rows) for (const f of r.figs) {
      const ax = coreInfo(r.img, f).cx;
      half = Math.max(half, (ax - f.x0) * k, (f.x1 - ax) * k);
      up = Math.max(up, (ground - f.y0) * k);
      down = Math.max(down, (f.y1 - ground) * k);
    }
    const cellW = Math.max(MIN_CELL_W, 2 * Math.ceil(half + 8));
    const cellH = Math.max(MIN_CELL_H, Math.ceil(up + FEET_PX + 8));
    console.log(`  ${anim}: cell ${cellW}x${cellH}${cellW > 512 ? '  (!) wider than 512: sheet over 4096 px' : ''}`);
    if (measure) continue;
    const layers = [];
    for (let row = 0; row < rows.length; row++) {
      const { r, k, ground } = rows[row];
      for (let i = 0; i < FRAMES; i++) {
        const f = r.figs[i];
        const a = alone(r.img, f);
        const w = Math.max(1, Math.round(a.w * k));
        const h = Math.max(1, Math.round(a.h * k));
        const png = await sharp(a.buf, { raw: { width: a.w, height: a.h, channels: 4 } }).resize(w, h, { kernel: 'lanczos3' }).png().toBuffer();
        let left = Math.round(i * cellW + cellW / 2 - (coreInfo(r.img, f).cx - f.x0) * k);
        let top = Math.round(row * cellH + cellH - FEET_PX - (ground - f.y0) * k);
        const cx0 = Math.max(left, i * cellW);
        const cy0 = Math.max(top, row * cellH);
        const cx1 = Math.min(left + w, (i + 1) * cellW);
        const cy1 = Math.min(top + h, (row + 1) * cellH);
        if (cx0 !== left || cy0 !== top || cx1 !== left + w || cy1 !== top + h) console.warn(`  ! ${anim}_${rows[row].dir} frame ${i + 1} is cut off at its cell's edge`);
        const piece = await sharp(png).extract({ left: cx0 - left, top: cy0 - top, width: cx1 - cx0, height: cy1 - cy0 }).png().toBuffer();
        layers.push({ input: piece, left: cx0, top: cy0 });
      }
    }
    await sharp({ create: { width: cellW * FRAMES, height: cellH * rows.length, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite(layers).png({ compressionLevel: 9 }).toFile(path.join(OUT, `${anim}.png`));
    manifest.animations[anim] = {
      file: `${anim}.png`, frames: FRAMES, fps: def.fps, ...(def.loop ? { loop: true } : {}), ...(def.dirs ? { directions: def.dirs } : {}),
      frameWidth: cellW, frameHeight: cellH, feet: FEET_PX / cellH,
    };
  }
  if (!measure) {
    fs.writeFileSync(path.join(OUT, 'sprite.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`  sprite.json -> ${path.relative(ROOT, OUT)}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
