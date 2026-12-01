// Mascot Hoshi (art_templates/mascot/PROMPTS.md): cuts every raw sheet in art_templates/mascot/raw/hoshi_*.png
// (flat magenta background) into its separate poses, keyed to transparent PNGs.
//   node tools/cut_mascot.cjs        → art_templates/mascot/cut/ (every pose, full size)
//   node tools/cut_mascot.cjs game   → public/assets/sprites/paper/mascot/ (the sizes and names the game uses)
// Poses are found as connected blobs (small bits like stars and "?" marks merge into the nearest pose),
// numbered left to right, top to bottom: hoshi_sheet_1.png, hoshi_sheet_2.png, …
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

const ROOT = path.join(__dirname, '..');
const RAW = path.join(ROOT, 'art_templates/mascot/raw');
const OUT = path.join(ROOT, 'art_templates/mascot/cut');

/** Alpha from the distance to pure magenta, with a soft edge, and magenta spill pulled out of the edge pixels. */
function key(data) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const d = Math.max(255 - r, g, 255 - b);
    const a = d < 60 ? 0 : d > 140 ? 255 : Math.round(((d - 60) / 80) * 255);
    data[i + 3] = a;
    const m = Math.min(r, b);
    if (a > 0 && m > g) {
      data[i] = r - (m - g);
      data[i + 2] = b - (m - g);
    }
  }
}

/** Connected blobs on a coarse grid (cell px), then blobs whose boxes nearly touch are merged. */
function blobs(data, w, h, cell = 8, gap = 24) {
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const on = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 128) on[((y / cell) | 0) * gw + ((x / cell) | 0)] = 1;
  const seen = new Uint8Array(gw * gh);
  let boxes = [];
  for (let s = 0; s < on.length; s++) {
    if (!on[s] || seen[s]) continue;
    const st = [s]; seen[s] = 1;
    const box = { x0: 1e9, y0: 1e9, x1: -1, y1: -1, n: 0 };
    while (st.length) {
      const c = st.pop(), cx = c % gw, cy = (c / gw) | 0;
      box.x0 = Math.min(box.x0, cx); box.y0 = Math.min(box.y0, cy); box.x1 = Math.max(box.x1, cx); box.y1 = Math.max(box.y1, cy); box.n++;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const k = ny * gw + nx;
        if (on[k] && !seen[k]) { seen[k] = 1; st.push(k); }
      }
    }
    boxes.push(box);
  }
  const g = Math.ceil(gap / cell);
  const near = (a, b) => a.x0 - g <= b.x1 && b.x0 - g <= a.x1 && a.y0 - g <= b.y1 && b.y0 - g <= a.y1;
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < boxes.length && !merged; i++) for (let j = i + 1; j < boxes.length && !merged; j++) {
      if (!near(boxes[i], boxes[j])) continue;
      const a = boxes[i], b = boxes[j];
      boxes[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), n: a.n + b.n };
      boxes.splice(j, 1);
      merged = true;
    }
  }
  // Specks: drop; the rest sorted into rows, then left to right.
  const big = Math.max(...boxes.map((b) => b.n));
  boxes = boxes.filter((b) => b.n > big * 0.008);
  boxes.sort((a, b) => (Math.abs(a.y0 - b.y0) * cell > h / 4 ? a.y0 - b.y0 : a.x0 - b.x0));
  return boxes.map((b) => ({
    left: Math.max(0, b.x0 * cell - 4), top: Math.max(0, b.y0 * cell - 4),
    width: Math.min(w, (b.x1 + 1) * cell + 4) - Math.max(0, b.x0 * cell - 4),
    height: Math.min(h, (b.y1 + 1) * cell + 4) - Math.max(0, b.y0 * cell - 4),
  }));
}

/** One-row sheets whose poses sit close: cut at the widest empty column gaps instead, into this many poses. */
const ROW = { hoshi_sheet: 3, hoshi_expressions: 5, hoshi_expressions2: 5, hoshi_point: 4 };

function columns(data, w, h, n) {
  // Opaque pixels per column; cut near each even split (±15% of a pose width) at the emptiest column.
  const cnt = new Uint32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 128) cnt[x]++;
  let x0 = 0; while (x0 < w && !cnt[x0]) x0++;
  let x1 = w - 1; while (x1 > 0 && !cnt[x1]) x1--;
  const step = (x1 - x0) / n, cuts = [x0];
  for (let k = 1; k < n; k++) {
    const mid = Math.round(x0 + step * k), r = Math.round(step * 0.15);
    let best = mid;
    for (let x = mid - r; x <= mid + r; x++) if (cnt[x] < cnt[best]) best = x;
    cuts.push(best);
  }
  cuts.push(x1 + 1);
  return cuts.slice(0, -1).map((c, i) => ({ left: c, top: 0, width: cuts[i + 1] - c, height: h }));
}

/** Sheets laid out as an even grid (columns × rows) whose pieces sit too close for blobs: the death tip icons (TIPS_ICONS.md). */
const GRID = { hoshi_tips: [5, 2] };
const grid = (w, h, [cols, rows]) => Array.from({ length: cols * rows }, (_, i) => {
  const c = i % cols, r = Math.floor(i / cols), x = Math.round((c * w) / cols), y = Math.round((r * h) / rows);
  return { left: x, top: y, width: Math.round(((c + 1) * w) / cols) - x, height: Math.round(((r + 1) * h) / rows) - y };
});

if (process.argv[2] !== 'game') (async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(RAW).filter((f) => /^hoshi_.*\.png$/.test(f))) {
    const { data, info } = await sharp(path.join(RAW, f)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    key(data);
    // hoshi_expressions_2.png (the second expression sheet) would clash with the first sheet's 2nd pose.
    const name = f.replace(/\.png$/, '').replace(/^hoshi_expressions_2$/, 'hoshi_expressions2');
    const parts = GRID[name] ? grid(info.width, info.height, GRID[name]) : ROW[name] ? columns(data, info.width, info.height, ROW[name]) : blobs(data, info.width, info.height);
    for (const [i, r] of parts.entries()) {
      const out = path.join(OUT, parts.length === 1 ? `${name}.png` : `${name}_${i + 1}.png`);
      const piece = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract(r).png().toBuffer();
      await sharp(piece).trim({ threshold: 1 }).png().toFile(out);
    }
    console.log(`${f}: ${parts.length} pose(s)`);
  }
})();

// ---------------------------------------------------------------- game sprites
// node tools/cut_mascot.cjs game → public/assets/sprites/paper/mascot/ (run after the cut above). Names the game uses.
const GAME = path.join(ROOT, 'public/assets/sprites/paper/mascot');
const EMO = ['happy', 'think', 'surprised', 'cheer', 'sad'];
const EMO2 = ['worried', 'starry', 'proud', 'cry', 'pout'];
/** The tip icons' keys in sheet order (src/shared/hoshi.ts HOSHI_TIPS `key`). */
const TIP_ORDER = ['skills', 'gear', 'forge', 'party', 'potion', 'sets', 'dodge', 'cards', 'daily', 'auto'];
const PICK = {
  ...Object.fromEntries(EMO.map((e, i) => [`exp_${e}`, [`hoshi_expressions_${i + 1}`, { height: 320 }]])),
  ...Object.fromEntries(EMO2.map((e, i) => [`exp_${e}`, [`hoshi_expressions2_${i + 1}`, { height: 320 }]])),
  peek_happy: ['hoshi_peek_1', { width: 300 }],
  peek_think: ['hoshi_peek_2', { width: 300 }],
  peek_side: ['hoshi_peek_3', { height: 300 }],
  point_right: ['hoshi_point_1', { height: 320 }],
  point_up: ['hoshi_point_2', { height: 320 }],
  point_down: ['hoshi_point_3', { height: 320 }],
  point_talk: ['hoshi_point_4', { height: 320 }],
  portrait: ['hoshi_portrait', { width: 256 }],
  help: ['hoshi_help_icon', { width: 96 }],
  frame: ['hoshi_speech_ui_1', { width: 730 }],
  plate: ['hoshi_speech_ui_2', { width: 260 }],
  btn: ['hoshi_speech_ui_3', { width: 160 }],
  btn_hi: ['hoshi_speech_ui_4', { width: 160 }],
  arrow: ['hoshi_speech_ui_5', { width: 48 }],
  // Death tip icons (art_templates/mascot/TIPS_ICONS.md): one sheet, 5 × 2, in this order.
  ...Object.fromEntries(TIP_ORDER.map((k, i) => [`tip_${k}`, [`hoshi_tips_${i + 1}`, { width: 128 }]])),
};
if (process.argv[2] === 'game') (async () => {
  fs.mkdirSync(GAME, { recursive: true });
  for (const [name, [src, size]] of Object.entries(PICK)) {
    const from = path.join(ROOT, 'art_templates/mascot/cut', `${src}.png`);
    if (!fs.existsSync(from)) { console.log(`missing ${src}.png (run without "game" first)`); continue; }
    await sharp(from).resize({ ...size, fit: 'inside' }).png({ compressionLevel: 9 }).toFile(path.join(GAME, `${name}.png`));
  }
  console.log(`game sprites → ${path.relative(ROOT, GAME)}`);
})();
