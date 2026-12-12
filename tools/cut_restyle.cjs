// Cuts the Codex sheets of the papercraft-object UI (CODEX_UI_RESTYLE_ALL.md rounds F + H) into the game's files:
//   node tools/cut_restyle.cjs [folderOfSheets] [outFolder] [--only=rs_a.png,rs_b.png]
// (--only cuts just those sheets; the quest board's two parts below are made again from questboard.webp on every run).
// Same method as tools/cut_allinone.cjs: key out the flat magenta (holes the code fills, like the potion glass, go clear too),
// split each sheet into its pieces by blobs in reading order, write public/assets/sprites/paper/ui/restyle/<name>.webp (saved as WebP here: the big shells would be ~3 MB each as PNG; the build leaves .webp alone).
// To change a piece later: make a new sheet with the same layout, run this again, the file names stay.
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const ARGS = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const SRC = ARGS[0] || 'D:/Claude/Game/MULTIVERSE/art_templates/ui_restyle/raw/pieces';
const OUT = ARGS[1] || path.join(__dirname, '..', 'public', 'assets', 'sprites', 'paper', 'ui', 'restyle');

/** sheet file -> its pieces in reading order ('rows' = bands top to bottom then left to right) with the longest side to save at. */
const SHEETS = {
  // the shells (one object each): content is laid on top by the code
  'rs_frame_wood.png': { names: [['frame_wood', 1200]] },
  'rs_map_board.png': { names: [['map_board', 1400]] },
  'rs_questboard.png': { names: [['questboard', 1200]] },
  'rs_calendar.png': { names: [['calendar', 1100]] },
  'rs_binder.png': { names: [['binder', 1400]] },
  'rs_stash.png': { names: [['stash', 1400]] },
  'rs_shop.png': { names: [['shop', 1400]] },
  'rs_market.png': { names: [['market', 1400]] },
  'rs_forge.png': { names: [['forge', 1400]] },
  'rs_leaderboard.png': { names: [['leaderboard', 1400]] },
  'rs_news.png': { names: [['news', 1400]] },
  // small reusable pieces
  'rs_common_sheet.png': { rows: 2, names: [['seal_close', 200], ['plaque_on', 320], ['plaque', 320], ['btn_brass', 160], ['btn_pill', 420], ['slot', 200]] },
  'rs_paper_sheet.png': { rows: 2, names: [['note', 520], ['card', 520], ['washi', 300], ['pin', 120], ['stamp_tick', 200], ['plaque_iron', 320]] },
  'rs_chests_sheet.png': { rows: 1, names: [['chest_1', 260], ['chest_2', 260], ['chest_3', 260], ['scroll', 360]] },
  'rs_binder_sheet.png': { rows: 2, names: [['sleeve', 300], ['tab_top_on', 420], ['tab_top', 420], ['tab_side_on', 200], ['tab_side', 200], ['page_turn', 200]] },
  'rs_mapicons_sheet.png': { rows: 2, names: [['map_f1_1', 160], ['map_f1_2', 160], ['map_f1_3', 160], ['map_f1_4', 160], ['map_f2_1', 160], ['map_f2_2', 160], ['map_f2_3', 160], ['map_f2_4', 160]] },
  'rs_mail_sheet.png': { rows: 1, names: [['mailbox', 520], ['envelope', 260], ['envelope_open', 260]] },
  'rs_store_sheet.png': { rows: 2, names: [['shelf', 600], ['price_tag', 220], ['basket', 300], ['scale', 300], ['velvet_slot', 200], ['lock_plate', 200]] },
  'rs_misc_sheet.png': { rows: 2, names: [['name_plaque', 640], ['name_plaque_me', 640], ['badge_new', 160], ['bookmark_1', 260], ['bookmark_2', 260], ['bookmark_3', 260]] },
  // the quest board (round G): the four category plaques' icons, then the pictures on the quest notes by kind
  'rs_quest_icons_sheet.png': { rows: 1, names: [['qicon_daily', 160], ['qicon_weekly', 160], ['qicon_main', 160], ['qicon_side', 160]] },
  'rs_quest_pics_1.png': { rows: 2, names: [['qpic_kill', 200], ['qpic_auto', 200], ['qpic_chest', 200], ['qpic_forge', 200], ['qpic_boss', 200], ['qpic_shrine', 200]] },
  'rs_quest_pics_2.png': { rows: 2, names: [['qpic_key', 200], ['qpic_gear', 200], ['qpic_tut', 200], ['qpic_offer', 200], ['qpic_points', 200], ['qpic_other', 200]] },
  // HUD (same canvases and slot places as the old paintings, re-measured in restyle.css)
  'rs_hud_skillbar.png': { names: [['hud_skillbar', 1400]] },
  'rs_hud_orb.png': { names: [['hud_orb', 420]] },
  'rs_hud_sheet.png': { rows: 2, names: [['hud_card', 700], ['hud_compass', 420], ['hud_badge', 160], ['hud_btn', 96]] },
  'rs_hud_bars_sheet.png': { rows: 3, names: [['hud_bar', 900], ['hud_expbar', 1200], ['hud_bossbar', 900]] },
  'rs_touch_sheet.png': { rows: 1, grow: 1, names: [['touch_stick', 300], ['touch_knob', 160], ['touch_attack', 300], ['touch_skill', 200]] },
};

const SKIP = new Set();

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

/**
 * The notice board of the quest window (dailyQuests.ts) in two parts, so it can stretch into a landscape board while the
 * nail stays round: questboard_body = the board from its frame's top edge down (the 9-slice; the rope's rings, which bite
 * into the frame, painted over with the frame beside them) and questboard_rope = the rope and its nail above the frame,
 * drawn at its own shape over the board's top. Made from questboard.webp (which stays whole for the other windows); the
 * frame's top = the first row that is mostly opaque, the rings = the opaque runs just above it.
 */
async function splitQuestboard() {
  const src = path.join(OUT, 'questboard.webp');
  if (!fs.existsSync(src)) return;
  const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const opaque = (x, y) => data[(y * W + x) * 4 + 3] > 128;
  let top = -1;
  for (let y = 0; y < H && top < 0; y++) {
    let n = 0;
    for (let x = 0; x < W; x++) if (opaque(x, y)) n++;
    if (n > W * 0.8) top = y;
  }
  if (top < 8) { console.log('!! questboard: no rope above the frame found'); return; }
  const rings = [];
  let run = -1;
  for (let x = 0; x <= W; x++) {
    const o = x < W && opaque(x, top - 2);
    if (o && run < 0) run = x;
    if (!o && run >= 0) { rings.push([run, x]); run = -1; }
  }
  const body = Buffer.from(data);
  const deep = Math.round(H * 0.016);
  for (const [a, b] of rings) {
    const x0 = Math.max(0, a - 12), x1 = Math.min(W, b + 12);
    const shift = (x0 < W / 2 ? 1 : -1) * (x1 - x0 + 20);
    for (let y = top; y < Math.min(H, top + deep); y++) {
      for (let x = x0; x < x1; x++) {
        const s = (y * W + x + shift) * 4, d = (y * W + x) * 4;
        for (let c = 0; c < 4; c++) body[d + c] = data[s + c];
      }
    }
  }
  const raw = (buf) => sharp(buf, { raw: { width: W, height: H, channels: 4 } });
  const webp = { quality: 90, alphaQuality: 100, smartSubsample: true };
  const bodyBuf = await raw(body).extract({ left: 0, top, width: W, height: H - top }).webp(webp).toBuffer();
  fs.writeFileSync(path.join(OUT, 'questboard_body.webp'), bodyBuf);
  // the rope alone: the frame's soft top edge (the rows just above it) cleared outside the rings
  const ropeOnly = Buffer.from(data);
  const inRing = (x) => rings.some(([a, b]) => x >= a - 4 && x < b + 4);
  for (let y = Math.max(0, top - 10); y < top; y++) for (let x = 0; x < W; x++) if (!inRing(x)) ropeOnly[(y * W + x) * 4 + 3] = 0;
  const rope = sharp(await raw(ropeOnly).extract({ left: 0, top: 0, width: W, height: top }).png().toBuffer()).trim({ threshold: 8 });
  const ropeBuf = await rope.webp(webp).toBuffer();
  fs.writeFileSync(path.join(OUT, 'questboard_rope.webp'), ropeBuf);
  console.log('ok questboard_body + questboard_rope (frame top at', top, 'of', H, '; rings', rings.map((r) => r.join('-')).join(' '), ')');
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [file, spec] of Object.entries(SHEETS)) {
    if (ONLY && !ONLY.includes(file)) continue;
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
      const buf = await img.resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true }).webp({ quality: 90, alphaQuality: 100, smartSubsample: true }).toBuffer();
      fs.writeFileSync(path.join(OUT, name + '.webp'), buf);
      console.log('ok', name, (buf.length / 1024).toFixed(0) + ' KB');
    }
  }
  await splitQuestboard();
}
main().catch((e) => { console.error(e); process.exit(1); });
