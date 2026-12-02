// Cuts the Codex art of the two warp gates (D:\Claude\Game\CODEX_WARP_GATE.md) onto the fixed canvases the game draws:
// the art is keyed off its flat background, trimmed, scaled so its widest part (the round dais) is DAIS px wide, then
// placed so the dais's middle lands on FOOT. Every gate is 57 px per world unit, like the town fountain it replaced.
// Writes public/assets/sprites/paper/props/warp_gate_<town|harbor>.png.
// The two town pictures (floor_town_<n>_tight.png, else _small, else _nogate; 16:9) become the window's cards: sprites/paper/ui/warp/floor_<n>.webp, 640x360.
// Usage: node tools/cut_warp_gate.cjs [art_templates folder]   (default: this checkout's art_templates)
const path = require('path');
const sharp = require('sharp');
const { keyBg } = require('./paper_key.cjs');

const ROOT = path.join(__dirname, '..');
const ART = path.resolve(process.argv[2] ?? path.join(ROOT, 'art_templates'));
const OUT = path.join(ROOT, 'public/assets/sprites/paper/props');
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
/** A circle on the ground seen by the game camera: height / width of its ellipse (sin of the camera's elevation). */
const SQUASH = 0.716;
const GATES = [
  { name: 'warp_gate_town', w: 640, h: 768, dais: 410, foot: [320, 600] },
  { name: 'warp_gate_harbor', w: 512, h: 640, dais: 308, foot: [256, 490] },
];

async function main() {
  for (const n of [1, 2]) {
    // Owner 2026-12-02: the gate stays in the town picture, 40% smaller (CODEX_WARP_TOWN_EDIT.md); _tight wins over _small, then _nogate.
    const src = ['tight', 'small', 'nogate'].map((v) => path.join(ART, 'warp_gate/raw', `floor_town_${n}_${v}.png`)).find((f) => require('fs').existsSync(f));
    if (!src) continue;
    await sharp(src).resize(640, 360, { fit: 'cover' }).webp({ quality: 85 }).toFile(path.join(ROOT, `public/assets/sprites/paper/ui/warp/floor_${n}.webp`));
    console.log(`floor_${n}.webp 640x360`);
  }
  for (const g of GATES) {
    if (!require('fs').existsSync(path.join(ART, 'warp_gate/raw', `${g.name}.png`))) continue;
    const { data, info } = await sharp(path.join(ART, 'warp_gate/raw', `${g.name}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const img = { w: info.width, h: info.height, d: data };
    keyBg(img, { soft: true, minSpeck: 400 });
    const raw = await sharp(img.d, { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer();
    const art = await sharp(raw).trim({ threshold: 1 }).png().toBuffer({ resolveWithObject: true });
    // The dais is the widest part: its width sets the scale. Its front edge is the art's bottom.
    let k = g.dais / art.info.width;
    const bottom = g.foot[1] + (g.dais * SQUASH) / 2;
    if (art.info.height * k > bottom - 4) {
      const was = k;
      k = (bottom - 4) / art.info.height;
      console.warn(`${g.name}: too tall for the canvas, scaled ${(k / was * 100).toFixed(0)}% (dais now ${Math.round(art.info.width * k)} px)`);
    }
    const w = Math.round(art.info.width * k), h = Math.round(art.info.height * k);
    const fit = await sharp(art.data).resize(w, h, { kernel: 'lanczos3' }).png().toBuffer();
    const left = Math.round(g.foot[0] - w / 2), top = Math.round(bottom - h);
    const out = await sharp(fit).extend({ top, left, bottom: g.h - h - top, right: g.w - w - left, background: CLEAR }).png().toBuffer();
    await sharp(out).toFile(path.join(OUT, `${g.name}.png`));
    console.log(g.name, `${g.w}x${g.h}`, `art ${w}x${h} at ${left},${top}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
