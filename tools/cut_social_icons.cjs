// The Facebook / Discord top-row buttons (art_templates/papercraft_ui/CONTACT_ICONS.md). Each raw picture is one paper
// disc on magenta; it fills the whole opening of the empty brass frame (paper/ui/ico_blank.png), whose ring and studs
// stay on top (owner 2026-11-29: the disc fits the frame, no dark gap).
// Usage: node tools/cut_social_icons.cjs [art_templates folder]   (default: this checkout's art_templates)
const path = require('path');
const sharp = require('sharp');
const { keyBg } = require('./paper_key.cjs');

const ROOT = path.join(__dirname, '..');
const ART = path.resolve(process.argv[2] ?? path.join(ROOT, 'art_templates'));
const UI = path.join(ROOT, 'public/assets/sprites/paper/ui');
const BLANK = path.join(UI, 'ico_blank.png');
/** Icon size, the upscale the opening is traced at, its centre, the disc's size and how far the opening may reach. */
const S = 96, K = 4, B = S * K;
const CX = 48, CY = 47, DISC = 76, REACH = 39;
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

/** Brass of the ring and studs (the frame's inner paper is dark brown). */
const gold = (r, g, b) => r > 125 && g > 75 && r - b > 55;

const raw = (s) => s.ensureAlpha().raw().toBuffer({ resolveWithObject: true });

/** 0..255 per pixel: how much of it is inside the frame's opening (flood fill from the centre up to the brass). */
async function opening() {
  const { data } = await raw(sharp(BLANK).resize(B, B, { kernel: 'cubic' }));
  const m = Buffer.alloc(B * B);
  const stack = [CY * K * B + CX * K];
  m[stack[0]] = 255;
  while (stack.length) {
    const k = stack.pop(), x = k % B, y = (k / B) | 0;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      const t = ny * B + nx;
      if (nx < 0 || ny < 0 || nx >= B || ny >= B || m[t] || Math.hypot(nx / K - CX, ny / K - CY) > REACH) continue;
      if (gold(data[t * 4], data[t * 4 + 1], data[t * 4 + 2])) continue;
      m[t] = 255;
      stack.push(t);
    }
  }
  return sharp(m, { raw: { width: B, height: B, channels: 1 } }).resize(S, S, { kernel: 'lanczos3' }).extractChannel(0).raw().toBuffer();
}

/** The raw picture's disc, keyed out, trimmed and centred on an icon-sized see-through canvas. */
async function disc(file) {
  const { data, info } = await raw(sharp(file));
  const img = { w: info.width, h: info.height, d: data };
  keyBg(img, { soft: true, minSpeck: 200 });
  const keyed = await sharp(img.d, { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer();
  const fit = await sharp(await sharp(keyed).trim({ threshold: 1 }).png().toBuffer())
    .resize(DISC, DISC, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
  return (await raw(sharp({ create: { width: S, height: S, channels: 4, background: CLEAR } })
    .composite([{ input: fit, left: CX - DISC / 2, top: CY - DISC / 2 }]).png())).data;
}

async function main() {
  const mask = await opening();
  // A blurred copy of the opening, lower next to the brass: the shadow the ring casts on the disc.
  const soft = await sharp(mask, { raw: { width: S, height: S, channels: 1 } }).blur(1.4).extractChannel(0).raw().toBuffer();
  const blank = (await raw(sharp(BLANK))).data;
  for (const name of ['facebook', 'discord']) {
    const layer = await disc(path.join(ART, `papercraft_ui/raw/social_${name}.png`));
    const out = Buffer.from(blank);
    for (let k = 0; k < S * S; k++) {
      const i = k * 4;
      // ico_blank has a faint magenta rim left from its own cut: taken out of the frame here.
      const lean = Math.min(out[i], out[i + 2]) - out[i + 1];
      if (mask[k] < 128 && lean > 20) { out[i] -= lean - 20; out[i + 2] -= lean - 20; }
      const a = (mask[k] / 255) * (layer[i + 3] / 255);
      const shade = 0.65 + 0.35 * (soft[k] / 255);
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(out[i + c] * (1 - a) + layer[i + c] * shade * a);
    }
    await sharp(out, { raw: { width: S, height: S, channels: 4 } }).png({ compressionLevel: 9 }).toFile(path.join(UI, `ico_${name}.png`));
    console.log(`ico_${name}.png`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
