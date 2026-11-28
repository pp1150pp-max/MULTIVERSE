// Cuts the login bonus chests (art_templates/daily_bonus/PROMPTS.md): green background out, 128×128 with a 2 px margin.
// Usage: node tools/cut_daily_chests.cjs [art_templates folder]   (default: this checkout's art_templates)
const path = require('path');
const sharp = require('sharp');
const { keyBg } = require('./paper_key.cjs');

const ROOT = path.join(__dirname, '..');
const ART = path.resolve(process.argv[2] ?? path.join(ROOT, 'art_templates'));
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

async function main() {
  for (const tier of [7, 15, 30]) {
    const { data, info } = await sharp(path.join(ART, `daily_bonus/raw/chest_${tier}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const img = { w: info.width, h: info.height, d: data };
    keyBg(img, { soft: true, minSpeck: 200 });
    const keyed = await sharp(img.d, { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer();
    const art = await sharp(keyed).trim({ threshold: 1 }).png().toBuffer();
    await sharp(art).resize(124, 124, { fit: 'contain', background: CLEAR, kernel: 'lanczos3' })
      .extend({ top: 2, bottom: 2, left: 2, right: 2, background: CLEAR })
      .png().toFile(path.join(ROOT, `public/assets/sprites/paper/ui/daily_chest_${tier}.png`));
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
