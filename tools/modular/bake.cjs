// Stage 2 of the modular character art (docs/systems/modular-char.md): copies and shrinks what the game needs from the
// art folders (not in git) into public/assets/sprites/paper/modular/. Run again whenever the art changes:
//   node tools/modular/bake.cjs
// Needs: raw/final_swordsman/select_mock/{anim,layers,tiles}/ (the creation page's art) and raw/ingame_bake/ (stage 1,
// idle-render.cjs). A class whose sheets are missing is left out (the game then draws it with its old sprite).
// Reads only; writes only under public/assets/sprites/paper/modular/.
const fs = require('fs'), path = require('path');
const sharp = require('D:/Claude/Game/MV-rig-editor/node_modules/sharp');
const RAW = 'D:/Claude/Game/MULTIVERSE/art_templates/papercraft_chars/raw/';
const SM = RAW + 'final_swordsman/select_mock/', AN = SM + 'anim/', LY = SM + 'layers/', TL = SM + 'tiles/', IB = RAW + 'ingame_bake/';
const OUT = path.resolve(__dirname, '../../public/assets/sprites/paper/modular') + '/';
/** Size of the baked cells against the creation page's 480 px cells. */
const S = 0.6;
const COLS = 4;
/** Which of the 48 source frames each animation keeps: walk = one stride (24 frames), attack = all, idle = one breath. */
const PICK = { walk: range(0, 24, 3), attack: range(0, 48, 3), idle: range(0, 48, 4) };
/** Source cells: the attack/idle figure is cut at x 600 (sword) or 690 (mage, gunslinger) of the render, walk at 50. */
const CROP = { full: { walk: [50, 20, 390], attack: [600, 20, 495] }, mage: { walk: [50, 20, 390], attack: [690, 20, 495] }, gunslinger: { walk: [50, 20, 390], attack: [690, 20, 495] } };
/** Head layer space (the creation page's 420 x 480 head pictures): the head pin and its size in a render. */
const PIN = [(853.07 - 600) * 0.75, (330 - 20) * 0.75], HEAD_PX = 111;
const TONES = ['t2', 't3', 't4', 't5'];
const GAME = { sword: 'full', mage: 'mage', gunslinger: 'gunslinger' };
function range(a, b, s) { const r = []; for (let i = a; i < b; i += s) r.push(i); return r; }
const exists = (f) => fs.existsSync(f);
const ensure = (d) => fs.mkdirSync(d, { recursive: true });

/** The sheet of `act` (walk / attack / idle) for class `cls`, a or b, as the creation page has it (8 x 6 cells of W x 480). */
/** The attack is rendered again with room around it (attack-render.cjs); with those files the cells are wider. */
const ATK_CROP = exists(IB + 'attack_crop.json') ? JSON.parse(fs.readFileSync(IB + 'attack_crop.json', 'utf8')) : {};
const ATK_HEADS = exists(IB + 'heads_attack.json') ? JSON.parse(fs.readFileSync(IB + 'heads_attack.json', 'utf8')) : {};
/** Where the standing figure's origin sits in each class's old render, and in the new attack render. */
const OLD_OX = { full: 640, mage: 860, gunslinger: 860 }, NEW_OX = 900;
const wideAttack = (cls) => !!ATK_CROP[cls] && !!ATK_HEADS[cls] && exists(IB + `${cls}_attack_a.webp`) && exists(IB + `${cls}_attack_b.webp`);
const cropOf = (cls, act) => (act === 'walk' ? CROP[cls].walk : act === 'attack' && wideAttack(cls) ? ATK_CROP[cls] : CROP[cls].attack);
function srcSheet(cls, act, ab) {
  if (act === 'idle' || (act === 'attack' && wideAttack(cls))) return IB + `${cls}_${act}_${ab}.webp`;
  return AN + `m_${cls}_${act}_${ab}.webp`;
}
function srcTone(cls, tone, act, ab) {
  if (act === 'idle' || (act === 'attack' && wideAttack(cls))) return IB + `tone_${cls}_${tone}_${act}_${ab}.webp`;
  return AN + `tone_${cls}_${tone}_${act}_${ab}.webp`;
}

/** Cuts the picked cells out of a 8x6 sheet, shrinks them and lays them out COLS wide. */
async function bakeSheet(src, act, W, out) {
  const cw = Math.round(W * S), ch = Math.round(480 * S), pick = PICK[act], rows = Math.ceil(pick.length / COLS);
  const cells = [];
  for (let k = 0; k < pick.length; k++) {
    const i = pick[k];
    const buf = await sharp(src).extract({ left: (i % 8) * W, top: Math.floor(i / 8) * 480, width: W, height: 480 }).resize(cw, ch).png().toBuffer();
    cells.push({ input: buf, left: (k % COLS) * cw, top: Math.floor(k / COLS) * ch });
  }
  await sharp({ create: { width: COLS * cw, height: rows * ch, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(cells).png({ compressionLevel: 9 }).toFile(out);
  return [cw, ch];
}

/** Lowest opaque row and the middle of the opaque pixels near it, in a cell of the source sheet (cell 0). */
async function feetOf(src, W) {
  const { data, info } = await sharp(src).extract({ left: 0, top: 0, width: W, height: 480 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let bottom = 0;
  for (let y = 479; y >= 0 && !bottom; y--) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] > 128) { bottom = y; break; }
  let sx = 0, n = 0;
  for (let y = bottom - 14; y <= bottom; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] > 128) { sx += x; n++; }
  void info;
  return [n ? sx / n : W / 2, bottom];
}

/** The head layer -> cell matrix [a, b, c, d, e, f] (canvas setTransform order), in source cell px. */
function affine(pts, crop) {
  const [a, b, c] = pts, [cx, cy] = crop;
  const ux = [(b[0] - a[0]) / HEAD_PX, (b[1] - a[1]) / HEAD_PX], uy = [(c[0] - a[0]) / HEAD_PX, (c[1] - a[1]) / HEAD_PX];
  // F = 0.75 (a - crop) + ux (L.x - PIN.x) + uy (L.y - PIN.y)
  const e = 0.75 * (a[0] - cx) - ux[0] * PIN[0] - uy[0] * PIN[1];
  const f = 0.75 * (a[1] - cy) - ux[1] * PIN[0] - uy[1] * PIN[1];
  return [ux[0], ux[1], uy[0], uy[1], e, f].map((v) => +v.toFixed(4));
}

(async () => {
  ensure(OUT + 'body'); ensure(OUT + 'tone'); ensure(OUT + 'head'); ensure(OUT + 'wear'); ensure(OUT + 'ui');
  const heads = (() => { const w = {}; new Function('window', fs.readFileSync(AN + 'heads.js', 'utf8'))(w); return w.HEADS; })();
  const idleHeads = exists(IB + 'heads_idle.json') ? JSON.parse(fs.readFileSync(IB + 'heads_idle.json', 'utf8')) : {};
  const man = { s: S, cols: COLS, pin: PIN, layer: [420, 480], classes: {}, wear: {} };
  for (const [game, cls] of Object.entries(GAME)) {
    const acts = ['walk', 'attack', 'idle'];
    const missing = acts.flatMap((act) => ['a', 'b'].map((ab) => srcSheet(cls, act, ab))).filter((f) => !exists(f));
    if (missing.length || !heads['m_' + cls] || !idleHeads[cls]) { console.log(game, 'left out, missing', missing.map((f) => path.basename(f)).join(' ') || 'head points'); continue; }
    const c = { cell: {}, feet: {}, frames: {}, T: {}, tones: [] };
    // feet: from the standing pose, the same ground line and body spot for every animation
    const [fx, fy] = await feetOf(srcSheet(cls, 'idle', 'a'), CROP[cls].attack[2]);
    for (const act of acts) {
      const crop = cropOf(cls, act), W = crop[2];
      for (const ab of ['a', 'b']) c.cell[act] = await bakeSheet(srcSheet(cls, act, ab), act, W, OUT + `body/${cls}_${act}_${ab}.png`);
      const wide = act === 'attack' && wideAttack(cls);
      const pts = act === 'idle' ? idleHeads[cls] : wide ? ATK_HEADS[cls] : heads['m_' + cls].map((h) => h[act === 'walk' ? 'walk' : 'hit']);
      // the walking figure is drawn elsewhere in the render: shift the standing feet by how far its head is (on average)
      const meanX = (list) => list.reduce((s, p) => s + p[0][0], 0) / list.length;
      const shift = act === 'walk' ? meanX(pts) - meanX(idleHeads[cls]) : 0;
      const moved = wide ? NEW_OX - OLD_OX[cls] : 0; // the new attack render has the figure further right
      c.feet[act] = [+(((fx / 0.75 + CROP[cls].attack[0] + shift + moved - crop[0]) * 0.75) * S).toFixed(2), +(fy * S).toFixed(2)];
      c.frames[act] = PICK[act].length;
      c.T[act] = PICK[act].map((i) => affine(pts[i], crop).map((v) => +(v * S).toFixed(4))); // head layer px -> baked cell px
    }
    for (const tone of TONES) {
      const files = acts.flatMap((act) => ['a', 'b'].map((ab) => [act, ab, srcTone(cls, tone, act, ab)]));
      if (files.some(([, , f]) => !exists(f))) continue;
      for (const [act, ab, f] of files) { try { await bakeSheet(f, act, cropOf(cls, act)[2], OUT + `tone/${cls}_${tone}_${act}_${ab}.png`); } catch (e) { throw new Error(`${f} (${act}): ${e.message}`); } }
      c.tones.push(tone);
    }
    man.classes[game] = c;
    console.log(game, 'baked', c.cell, 'tones', c.tones.join(','));
  }
  // head pictures: kept at full size (the creation page shows them big; the game shrinks them once per look)
  let n = 0;
  for (const f of fs.readdirSync(LY)) if (/^(body|skin|feat|mask|hair|hairf|iris)_.*\.png$/.test(f)) { fs.copyFileSync(LY + f, OUT + 'head/' + f); n++; }
  console.log('head layers', n);
  // headwear: same placement numbers as the fitting page (copied by the art sessions into anim/)
  const readWin = (file, key) => { if (!exists(AN + file)) return null; const w = {}; new Function('window', fs.readFileSync(AN + file, 'utf8'))(w); return w[key]; };
  const hat = readWin('mage_hat.js', 'MAGE_HAT');
  if (hat) { fs.copyFileSync(AN + 'mage_hat.png', OUT + 'wear/mage_hat.png'); fs.copyFileSync(AN + 'mage_hat_back.png', OUT + 'wear/mage_hat_back.png'); man.wear.mage = { ...hat, front: 'mage_hat.png', back: 'mage_hat_back.png' }; }
  const gg = readWin('gs_goggles.js', 'GS_GOGGLES');
  if (gg && exists(AN + 'gs_goggles.png')) { fs.copyFileSync(AN + 'gs_goggles.png', OUT + 'wear/gs_goggles.png'); man.wear.gunslinger = { ...gg, front: 'gs_goggles.png', back: exists(AN + 'gs_goggles_back.png') ? 'gs_goggles_back.png' : null }; if (man.wear.gunslinger.back) fs.copyFileSync(AN + 'gs_goggles_back.png', OUT + 'wear/gs_goggles_back.png'); }
  // creation page tiles (small) and backgrounds
  for (const f of fs.readdirSync(TL)) if (/\.png$/.test(f)) await sharp(TL + f).resize(128, 128, { fit: 'inside' }).png().toFile(OUT + 'ui/' + f);
  for (const bg of ['bg_dressing', 'bg_journey2']) if (exists(SM + bg + '.png')) await sharp(SM + bg + '.png').resize(1280, null, { withoutEnlargement: true }).webp({ quality: 82 }).toFile(OUT + 'ui/' + bg + '.webp');
  fs.writeFileSync(OUT + 'modular.json', JSON.stringify(man));
  console.log('done ->', OUT);
})().catch((e) => { console.error(e); process.exit(1); });
