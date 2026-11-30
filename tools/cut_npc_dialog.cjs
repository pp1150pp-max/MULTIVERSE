// Cuts the raw ChatGPT pictures for the NPC talk window (art_templates/npc_dialog/raw, prompts in PROMPTS.md)
// into public/assets/sprites/paper/ui/npc_dialog/: the scene behind each NPC, its waist-up portrait and the answer icons.
// Usage: node tools/cut_npc_dialog.cjs [--art <art_templates folder>] [npc ...]
//   with names: only those NPCs (the answer icons are left alone); without: every NPC and the icons.
//   --icons2: only the later icon row (answer_icons_2.png: portal, back; PROMPTS.md section 4).
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const { keyBg } = require('./paper_key.cjs');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const artAt = args.indexOf('--art');
const ART = artAt < 0 ? path.join(ROOT, 'art_templates') : path.resolve(args.splice(artAt, 2)[1]);
const RAW = path.join(ART, 'npc_dialog/raw');
const OUT = path.join(ROOT, 'public/assets/sprites/paper/ui/npc_dialog');
/** Floor 1's six by NPC id, then the harbour's six by their look.portrait name (src/shared/data/npcs.ts). */
const NPCS = [
  'seeker', 'merchant', 'blacksmith', 'keeper', 'broker', 'crystal',
  'supply_merchant', 'dock_keeper', 'shipwright', 'harbor_broker', 'smuggler', 'navigator',
];
/** The icon sheet's 4 x 4 cells, row by row (see PROMPTS.md section 3). */
const ICONS = [
  'enhance', 'reroll', 'restat', 'card',
  'buy', 'sell', 'stash', 'market',
  'parcel', 'crystal', 'quest', 'turnin',
  'talk', 'key', 'story', 'leave',
];

async function readKeyed(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const img = { w: info.width, h: info.height, d: data };
  keyBg(img, { soft: true, minSpeck: 200 });
  return img;
}
const toSharp = (img) => sharp(img.d, { raw: { width: img.w, height: img.h, channels: 4 } });

/** Icons drawn later, one row of cells left to right (PROMPTS.md section 4): sheet → names. Cut with `--icons2`. */
const ICONS2 = { file: 'answer_icons_2.png', names: ['portal', 'back'] };

async function cutRow(file, names) {
  const sheet = await readKeyed(path.join(RAW, file));
  const cw = sheet.w / names.length;
  for (let i = 0; i < names.length; i++) {
    const cell = await toSharp(sheet).extract({ left: Math.round(i * cw), top: 0, width: Math.floor(cw), height: sheet.h }).png().toBuffer();
    const t = await sharp(cell).trim({ threshold: 1 }).png().toBuffer();
    await sharp(t).resize(96, 96, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' })
      .png().toFile(path.join(OUT, `icon_${names[i]}.png`));
  }
  console.log('icons', names.join(' '));
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (args[0] === '--icons2') return cutRow(ICONS2.file, ICONS2.names);
  const unknown = args.filter((a) => !NPCS.includes(a));
  if (unknown.length) throw new Error(`unknown NPC: ${unknown.join(' ')}`);
  for (const id of args.length ? args : NPCS) {
    await sharp(path.join(RAW, `bg_${id}.png`)).resize(1280, 720, { fit: 'cover', kernel: 'lanczos3' }).png().toFile(path.join(OUT, `bg_${id}.png`));
    const img = await readKeyed(path.join(RAW, `portrait_${id}.png`));
    const trimmed = await toSharp(img).png().toBuffer().then((b) => sharp(b).trim({ threshold: 1 }).png().toBuffer());
    await sharp(trimmed).resize({ height: 640, kernel: 'lanczos3' }).png().toFile(path.join(OUT, `portrait_${id}.png`));
    console.log(id);
  }
  if (args.length) return;
  const sheet = await readKeyed(path.join(RAW, 'answer_icons.png'));
  const cw = sheet.w / 4, ch = sheet.h / 4;
  for (let i = 0; i < ICONS.length; i++) {
    const left = Math.round((i % 4) * cw), top = Math.round(Math.floor(i / 4) * ch);
    const cell = await toSharp(sheet).extract({ left, top, width: Math.floor(cw), height: Math.floor(ch) }).png().toBuffer();
    const t = await sharp(cell).trim({ threshold: 1 }).png().toBuffer();
    await sharp(t).resize(96, 96, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' })
      .png().toFile(path.join(OUT, `icon_${ICONS[i]}.png`));
  }
  console.log('icons', ICONS.length);
}
main().catch((e) => { console.error(e); process.exit(1); });
