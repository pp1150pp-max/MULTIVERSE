// Cuts the Codex art of the extra large (2000) and divine (20%) potions (D:\Claude\Game\CODEX_POTION_TIERS.md) into
// 64x64 icons, the same way tools/cut_potions.cjs sized the old bottles: the longest side 60 px, centred across and
// standing 2 px above the bottom, so they line up with the large bottle in the bag and hotbar.
// Writes sprites/icons/potion_<kind>_<size>.png and the papercraft copy sprites/paper/icons/potion_<kind>_<size>.png.
// Usage: node tools/cut_potion_tiers.cjs [art_templates folder]   (default: this checkout's art_templates)
const path = require('path');
const sharp = require('sharp');
const { keyBg } = require('./paper_key.cjs');

const ROOT = path.join(__dirname, '..');
const ART = path.resolve(process.argv[2] ?? path.join(ROOT, 'art_templates'));
const SPRITES = path.join(ROOT, 'public/assets/sprites');
const SIZE = 64;
const FIT = 60;
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const NAMES = ['potion_hp_xl', 'potion_mp_xl', 'potion_hp_pct', 'potion_mp_pct'];

async function main() {
  for (const name of NAMES) {
    const { data, info } = await sharp(path.join(ART, 'papercraft_icons/raw', `${name}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const img = { w: info.width, h: info.height, d: data };
    keyBg(img, { soft: true, minSpeck: 200 });
    const raw = await sharp(img.d, { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer();
    const art = await sharp(raw).trim({ threshold: 1 }).png().toBuffer();
    const fit = await sharp(art).resize(FIT, FIT, { fit: 'inside', kernel: 'lanczos3' }).png().toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = fit.info;
    const left = Math.floor((SIZE - w) / 2), top = SIZE - 2 - h;
    const out = await sharp(fit.data).extend({ top, left, bottom: SIZE - h - top, right: SIZE - w - left, background: CLEAR }).png().toBuffer();
    for (const dir of ['icons', 'paper/icons']) await sharp(out).toFile(path.join(SPRITES, dir, `${name}.png`));
    console.log(name, `${w}x${h}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
