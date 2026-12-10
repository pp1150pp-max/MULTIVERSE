// Cuts the Codex sheets of the all-in-one backpack menu (CODEX_UI_ALLINONE_PIECES.md) into the game's files:
//   node tools/cut_allinone.cjs [folderOfSheets] [outFolder]
// Sheets sit on one flat magenta (#FF00FF); this keys it out (soft edge, colour spill removed), splits each sheet
// into its pieces (by blobs, in reading order) and writes public/assets/sprites/paper/ui/allinone/<name>.png.
// To change a piece later: make a new sheet with the same layout, run this again, the file name stays.
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const SRC = process.argv[2] || 'D:/Claude/Game/MULTIVERSE/art_templates/ui_allinone/raw/pieces';
const OUT = process.argv[3] || path.join(__dirname, '..', 'public', 'assets', 'sprites', 'paper', 'ui', 'allinone');

/** sheet file -> its pieces in reading order ('rows' = bands top to bottom then left to right) with the longest side to save at. */
const SHEETS = {
  'shell.png': { names: [['shell', 1500]] },
  'decor_sheet.png': { rows: 2, names: [['decor_roll', 620], ['decor_rope', 460], ['decor_compass', 260], ['decor_buckle', 260]] },
  'tags_sheet.png': { rows: 5, names: [['tag_1', 560], ['tag_2', 560], ['tag_3', 560], ['tag_4', 560], ['tag_5', 560]] },
  'tab_icons_sheet.png': { rows: 1, names: [['tabico_profile', 256], ['tabico_status', 256], ['tabico_outfit', 256], ['tabico_skills', 256], ['tabico_settings', 256]] },
  'cat_icons_sheet.png': { rows: 1, names: [['cat_bag', 256], ['cat_potion', 256], ['cat_hanger', 256]] },
  'slots_stage_sheet.png': { rows: 2, hard: true, names: [['slot', 256], ['slot_sel', 300], ['podium', 560], ['idcard', 560]] },
  'podium_clean.png': { names: [['podium', 560]] },
  'washi_sheet.png': { rows: 3, names: [['washi_1', 560], ['washi_2', 560], ['washi_3', 560]] },
  'stamps_sheet.png': { rows: 1, grow: 1, names: [['stamp_empty', 256], ['stamp_floor1', 256], ['stamp_floor2', 256]] },
};

/** Pieces cut from the sheets but not used (the shell has the frame, the pages, the blanket roll and the buckles painted in). */
const SKIP = new Set(['decor_roll', 'decor_rope', 'decor_buckle', 'tag_1', 'tag_2', 'tag_3', 'tag_4', 'tag_5', 'tabico_profile', 'tabico_status', 'tabico_outfit', 'tabico_skills', 'tabico_settings']);

/** Magenta -> transparent. m = how magenta a pixel is (min(r,b) - g); the blend with magenta is taken back out of the colour. */
function key(buf, hard) {
  for (let i = 0; i < buf.length; i += 4) {
    const r = buf[i], g = buf[i + 1], b = buf[i + 2];
    const m = Math.min(r, b) - g;
    let a = hard ? (m >= 14 ? 0 : 1) : m >= 150 ? 0 : m <= 40 ? 1 : (150 - m) / 110;
    if (a <= 0) { buf[i + 3] = 0; continue; }
    if (a < 1) {
      buf[i] = Math.max(0, Math.min(255, (r - (1 - a) * 255) / a));
      buf[i + 1] = Math.max(0, Math.min(255, g / a));
      buf[i + 2] = Math.max(0, Math.min(255, (b - (1 - a) * 255) / a));
    }
    buf[i + 3] = Math.round(a * 255);
  }
}

/** Blobs of the picture (4x smaller, grown by `grow` cells so the parts of one piece join): [{x0,y0,x1,y1,n}] in full-size pixels. */
function blobs(buf, w, h, grow = 3) {
  const S = 4, gw = Math.ceil(w / S), gh = Math.ceil(h / S);
  const g = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (buf[(y * w + x) * 4 + 3] > 40) g[((y / S) | 0) * gw + ((x / S) | 0)] = 1;
  const d = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (g[y * gw + x]) {
    for (let dy = -grow; dy <= grow; dy++) for (let dx = -grow; dx <= grow; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < gh && xx >= 0 && xx < gw) d[yy * gw + xx] = 1;
    }
  }
  const seen = new Uint8Array(gw * gh), out = [];
  for (let s = 0; s < gw * gh; s++) {
    if (!d[s] || seen[s]) continue;
    const stack = [s]; seen[s] = 1;
    let x0 = gw, y0 = gh, x1 = 0, y1 = 0, n = 0;
    while (stack.length) {
      const c = stack.pop(), cx = c % gw, cy = (c / gw) | 0;
      n++; x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const k = ny * gw + nx;
        if (d[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    if (n > 40) out.push({ x0: x0 * S, y0: y0 * S, x1: Math.min(w, (x1 + 1) * S), y1: Math.min(h, (y1 + 1) * S), n });
  }
  return out;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [file, spec] of Object.entries(SHEETS)) {
    const p = path.join(SRC, file);
    if (!fs.existsSync(p)) { console.log('skip (missing)', file); continue; }
    const { data, info } = await sharp(p).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    key(data, spec.hard);
    let parts = blobs(data, info.width, info.height, spec.grow ?? 3);
    if (parts.length !== spec.names.length) {
      // Keep the biggest ones when stray specks were found.
      parts = parts.sort((a, b) => b.n - a.n).slice(0, spec.names.length);
    }
    if (parts.length !== spec.names.length) { console.log('!! ', file, 'found', parts.length, 'pieces, expected', spec.names.length); continue; }
    // Reading order: bands by row, then left to right (rows = number of bands; one band when the sheet is a single row).
    const rows = spec.rows || 1;
    const bandH = info.height / rows;
    parts.sort((a, b) => {
      const ra = rows === 1 ? 0 : Math.min(rows - 1, Math.floor(((a.y0 + a.y1) / 2) / bandH));
      const rb = rows === 1 ? 0 : Math.min(rows - 1, Math.floor(((b.y0 + b.y1) / 2) / bandH));
      return ra - rb || a.x0 - b.x0;
    });
    for (let i = 0; i < parts.length; i++) {
      const [name, side] = spec.names[i];
      if (SKIP.has(name)) continue;
      const q = parts[i];
      const pad = 6;
      const x0 = Math.max(0, q.x0 - pad), y0 = Math.max(0, q.y0 - pad);
      const x1 = Math.min(info.width, q.x1 + pad), y1 = Math.min(info.height, q.y1 + pad);
      let img = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 });
      img = sharp(await img.png().toBuffer()).trim({ threshold: 8 });
      const buf = await img.resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
      fs.writeFileSync(path.join(OUT, name + '.png'), buf);
      console.log('ok', name, (buf.length / 1024).toFixed(0) + ' KB');
    }
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
