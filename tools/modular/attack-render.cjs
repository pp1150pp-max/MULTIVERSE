// Stage 1b of the modular character art (docs/systems/modular-char.md): the attack pose with room around it.
// The creation page's attack sheets are cut tight (495 px cells), so the sword's swing, the mage's hat brim and spell flash
// touch the cell edge and were clipped in the game (owner 2026-12-10). This renders the attack again the same way (the art
// sessions' renderers, SPLIT=1 NOHEAD=1, black + white for the transparency), but with the figure moved to x 900 of a wider
// render so the cell can have 100 render px of room on each side. Reads the art scripts only (patched copies run from C:/temp);
// writes to raw/ingame_bake/: <cls>_attack_{a,b}.webp, tone_<cls>_<t2..t5>_attack_{a,b}.webp, heads_attack.json, attack_crop.json
//   node tools/modular/attack-render.cjs [full|mage|gunslinger ...] [--no-tones]
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const RAW = 'D:/Claude/Game/MULTIVERSE/art_templates/papercraft_chars/raw/';
const sharp = require('D:/Claude/Game/MV-rig-editor/node_modules/sharp');
const OUT = RAW + 'ingame_bake/', TMP = 'C:/temp/mv_attack/';
const FW = 1750, OXA = 900, PAD = 100; // the figure's origin in the new render; room on the right (and left, unless the class needs more)
const PAD_L = { mage: 240 }; // the mage's spell flare flies further left than the others'
// class -> renderer, env, attack crop (render x, y, cell width), tone env (null = no tone overlays)
// class -> renderer, env, crop x relative to the figure's origin in the old render, old origin, tone env
const V = {
  full: [RAW + 'final_mage/preview_tone.cjs', {}, -40, 640, { NECKONLY: '1' }],
  mage: [RAW + 'final_mage/preview_mage.cjs', { PAGE: '1' }, -170, 860, {}],
  gunslinger: [RAW + 'final_gunslinger/preview_gs.cjs', { PAGE: '1' }, -170, 860, {}],
};
const args = process.argv.slice(2), noTones = args.includes('--no-tones'), only = args.filter((a) => !a.startsWith('--'));
// a copy of the renderer with the figure drawn alone at x OXA (the walking figure is not needed here)
function patched(cls, script, oldOx) {
  let src = fs.readFileSync(script, 'utf8');
  const a = `[[60, walk], [${oldOx}, hit]]`;
  if (!src.includes(a)) throw new Error('renderer changed: ' + script);
  src = src.split(a).join(`[[${OXA}, hit]]`);
  if (cls === 'full') src = src.split('* K + 640,').join(`* K + ${OXA},`); // the slash arc follows the figure
  const out = TMP + `patched_${cls}.cjs`; fs.mkdirSync(TMP, { recursive: true }); fs.writeFileSync(out, src);
  return out;
}
const render = (script, dir, env) => {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  execFileSync('node', [script, dir], { env: { ...process.env, FW: String(FW), SPLIT: '1', NOHEAD: '1', ...env }, stdio: 'ignore' });
};
const rgb = async (f) => (await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true }));
// one cell: transparency from the frame on black (a) and on white (b); with t (the frame in another skin tone) only the
// pixels that changed are kept
async function cell(a, b, t, [x, y, w]) {
  const rw = Math.round(w / 0.75), out = Buffer.alloc(rw * 640 * 4), H = a.info.height;
  for (let j = 0; j < 640; j++) for (let i = 0; i < rw; i++) {
    const sx = x + i, sy = y + j; if (sx >= FW || sy >= H) continue; const p = (sy * FW + sx) * 3, o = (j * rw + i) * 4;
    if (t && Math.abs(t[p] - a.data[p]) + Math.abs(t[p + 1] - a.data[p + 1]) + Math.abs(t[p + 2] - a.data[p + 2]) < 6) continue;
    const al = Math.max(0, Math.min(1, 1 - (b[p] - a.data[p]) / 255)); if (al < 0.01) continue;
    const src = t || a.data; for (let k = 0; k < 3; k++) out[o + k] = Math.min(255, src[p + k] / al); out[o + 3] = Math.round(al * 255);
  }
  return sharp(out, { raw: { width: rw, height: 640, channels: 4 } }).resize(w, 480).png().toBuffer();
}
async function sheet(d0, d1, dt, crop, file) {
  const W = crop[2];
  for (const [ab, prefix] of [['a', 'f'], ['b', 'b']]) {
    const cells = [];
    for (let i = 0; i < 48; i++) {
      const n = '/' + prefix + String(i).padStart(2, '0') + '.png';
      cells.push({ input: await cell(await rgb(d0 + n), (await rgb(d1 + n)).data, dt ? (await rgb(dt + n)).data : null, crop), left: (i % 8) * W, top: Math.floor(i / 8) * 480 });
    }
    await sharp({ create: { width: 8 * W, height: 2880, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite(cells).webp({ quality: 90, alphaQuality: 100 }).toFile(OUT + file.replace('#', ab));
  }
}
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const hf = OUT + 'heads_attack.json', cf = OUT + 'attack_crop.json', heads = fs.existsSync(hf) ? JSON.parse(fs.readFileSync(hf, 'utf8')) : {}, crops = fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, 'utf8')) : {};
  for (const [cls, [script0, env, rel, oldOx, toneEnv]] of Object.entries(V)) {
    if (only.length && !only.includes(cls)) continue;
    if (!fs.existsSync(script0)) { console.log(cls, 'no renderer, skipped'); continue; }
    const script = patched(cls, script0, oldOx), padL = PAD_L[cls] ?? PAD, crop = [OXA + rel - padL, 20, Math.round((660 + padL + PAD) * 0.75)];
    const d0 = TMP + cls + '_0', d1 = TMP + cls + '_1';
    render(script, d0, { ...env, BG: '0' }); render(script, d1, { ...env, BG: '255' });
    heads[cls] = JSON.parse(fs.readFileSync(d0 + '/head.json', 'utf8')).map((h) => h.hit);
    crops[cls] = crop;
    fs.writeFileSync(hf, JSON.stringify(heads)); fs.writeFileSync(cf, JSON.stringify(crops));
    await sheet(d0, d1, null, crop, `${cls}_attack_#.webp`);
    console.log(cls, 'attack done');
    if (noTones || !toneEnv) continue;
    for (const tone of ['t2', 't3', 't4', 't5']) {
      const dt = TMP + cls + '_t';
      render(script, dt, { ...env, ...toneEnv, BG: '0', TONE: tone });
      // toneEnv (NECKONLY) only picks which pixels a tone tints, so the plain black/white renders still match
      await sheet(d0, d1, dt, crop, `tone_${cls}_${tone}_attack_#.webp`);
      console.log(cls, tone, 'done');
    }
  }
  console.log('all done ->', path.resolve(OUT));
})().catch((e) => { console.error(e); process.exit(1); });
