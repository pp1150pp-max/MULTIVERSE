// Stage 1 of the modular character art (docs/systems/modular-char.md): the standing / breathing pose.
// The creation page's sheets (raw/final_swordsman/select_mock/anim/) have only walk and attack, so this renders the
// idle the same way those were made (the art sessions' page_assets*.cjs): each class's renderer with IDLE=1 SPLIT=1
// NOHEAD=1, once on black and once on white for the transparency, cut to the attack crop.
// Reads the art scripts only; writes to raw/ingame_bake/ (a folder of its own):
//   <cls>_idle_{a,b}.webp          8x6 frames of W x 480 (like anim/*_attack_*.webp), a = behind the head, b = in front
//   tone_<cls>_<t2..t5>_idle_{a,b}.webp  only the skin pixels, drawn over the t1 sheets
//   heads_idle.json                 { <cls>: [48 x [[x,y] x3]] } head points per frame (like heads.js "hit")
// Slow (each render is 48 big frames in plain JS): run it in the background. Usage:
//   node tools/modular/idle-render.cjs [full|mage|gunslinger ...] [--no-tones]
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const RAW = 'D:/Claude/Game/MULTIVERSE/art_templates/papercraft_chars/raw/';
const sharp = require('D:/Claude/Game/MV-rig-editor/node_modules/sharp');
const OUT = RAW + 'ingame_bake/', TMP = 'C:/temp/mv_idle/';
const FW = 1400;
// class -> renderer, env, attack crop (render x, y, cell width), tone env (null = no tone overlays)
const V = {
  full: [RAW + 'final_mage/preview_tone.cjs', {}, [600, 20, 495], { NECKONLY: '1' }],
  mage: [RAW + 'final_mage/preview_mage.cjs', { PAGE: '1' }, [690, 20, 495], {}],
  gunslinger: [RAW + 'final_gunslinger/preview_gs.cjs', { PAGE: '1' }, [690, 20, 495], {}],
};
const args = process.argv.slice(2), noTones = args.includes('--no-tones'), only = args.filter((a) => !a.startsWith('--'));
const render = (script, dir, env) => {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  execFileSync('node', [script, dir], { env: { ...process.env, FW: String(FW), SPLIT: '1', NOHEAD: '1', IDLE: '1', ...env }, stdio: 'ignore' });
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
  const hf = OUT + 'heads_idle.json', heads = fs.existsSync(hf) ? JSON.parse(fs.readFileSync(hf, 'utf8')) : {};
  for (const [cls, [script, env, crop, toneEnv]] of Object.entries(V)) {
    if (only.length && !only.includes(cls)) continue;
    if (!fs.existsSync(script)) { console.log(cls, 'no renderer, skipped'); continue; }
    const d0 = TMP + cls + '_0', d1 = TMP + cls + '_1';
    render(script, d0, { ...env, BG: '0' }); render(script, d1, { ...env, BG: '255' });
    heads[cls] = JSON.parse(fs.readFileSync(d0 + '/head.json', 'utf8')).map((h) => h.hit);
    fs.writeFileSync(hf, JSON.stringify(heads));
    await sheet(d0, d1, null, crop, `${cls}_idle_#.webp`);
    console.log(cls, 'idle done');
    if (noTones || !toneEnv) continue;
    for (const tone of ['t2', 't3', 't4', 't5']) {
      const dt = TMP + cls + '_t';
      render(script, dt, { ...env, ...toneEnv, BG: '0', TONE: tone });
      // toneEnv (NECKONLY) only picks which pixels a tone tints, so the plain black/white renders still match
      await sheet(d0, d1, dt, crop, `tone_${cls}_${tone}_idle_#.webp`);
      console.log(cls, tone, 'done');
    }
  }
  console.log('all done ->', path.resolve(OUT));
})().catch((e) => { console.error(e); process.exit(1); });
