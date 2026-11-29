// Cuts the Codex art of the three class passive icons (D:\Claude\Game\CODEX_CLASS_PASSIVES.md): one round paper
// medallion on flat green each, trimmed to its disc and sized 128x128 with transparent corners, because the skill
// map's centre star is round and draws its own gold ring.
// Writes sprites/icons/skill_cp_<name>.png and the papercraft copy sprites/paper/icons/skill_cp_<name>.png.
// Usage: node tools/cut_class_passive_icons.cjs [art_templates folder]   (default: this checkout's art_templates)
const path = require('path');
const sharp = require('sharp');
const { keyBg } = require('./paper_key.cjs');

const ROOT = path.join(__dirname, '..');
const ART = path.resolve(process.argv[2] ?? path.join(ROOT, 'art_templates'));
const SPRITES = path.join(ROOT, 'public/assets/sprites');
const SIZE = 128;
const NAMES = ['skill_cp_hitrun', 'skill_cp_warp', 'skill_cp_slash'];

async function main() {
  for (const name of NAMES) {
    const { data, info } = await sharp(path.join(ART, 'skills/raw', `${name}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const img = { w: info.width, h: info.height, d: data };
    keyBg(img, { soft: true, minSpeck: 200 });
    const raw = await sharp(img.d, { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer();
    const art = await sharp(raw).trim({ threshold: 1 }).png().toBuffer();
    const out = await sharp(art)
      .resize(SIZE, SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' }).png().toBuffer();
    for (const dir of ['icons', 'paper/icons']) await sharp(out).toFile(path.join(SPRITES, dir, `${name}.png`));
    console.log(name);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
