// Draws the placeholder warp gates (a papercraft-ish arch on a round dais) until the Codex art (CODEX_WARP_GATE.md) is cut in
// with tools/cut_warp_gate.cjs. Same canvases and dais as the cut gives, so the real art drops in over it.
// Usage: node tools/make_warp_gate_placeholder.cjs
const path = require('path');
const sharp = require('sharp');

const OUT = path.join(__dirname, '../public/assets/sprites/paper/props');
const SQUASH = 0.716;

/** One gate as SVG: dais with steps, two pillars, an arch, a glowing oval portal, blank sockets and a medallion. */
function gateSvg({ w, h, dais, foot, stone, trim, cloth, glowA, glowB }) {
  const [cx, cy] = foot;
  const rx = dais / 2, ry = (dais * SQUASH) / 2;
  const step = (k, fill) => `<ellipse cx="${cx}" cy="${cy + 14 * (3 - k)}" rx="${rx - k * 22}" ry="${ry - k * 16}" fill="${fill}" stroke="#00000033" stroke-width="3"/>`;
  const pw = dais * 0.13, ph = dais * 0.92, gx = dais * 0.34;
  const top = cy - ph;
  const px = (x) => `<rect x="${x - pw / 2}" y="${top}" width="${pw}" height="${ph}" rx="8" fill="${stone}" stroke="#00000044" stroke-width="3"/>
    <rect x="${x - pw / 2 - 6}" y="${top - 12}" width="${pw + 12}" height="18" rx="5" fill="${trim}"/>
    <rect x="${x - pw / 2 - 6}" y="${cy - 14}" width="${pw + 12}" height="20" rx="5" fill="${trim}"/>`;
  const sockets = [0.25, 0.5, 0.75].map((f) => [-1, 1].map((s) => `<circle cx="${cx + s * gx}" cy="${top + ph * f}" r="${pw * 0.28}" fill="#2b2118" stroke="${trim}" stroke-width="5"/>`).join('')).join('');
  const pr = gx - pw / 2 - 8;
  const yBot = cy - 26, yTop = top - gx * 0.9;
  const pcy = (yBot + yTop) / 2, pry = (yBot - yTop) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <radialGradient id="g" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffffff"/><stop offset="0.45" stop-color="${glowA}"/><stop offset="1" stop-color="${glowB}"/></radialGradient>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="3" dy="5" stdDeviation="4" flood-opacity="0.35"/></filter>
  </defs>
  <g filter="url(#sh)">
    ${step(0, trim)}${step(1, stone)}${step(2, trim)}${step(3, stone)}
    <ellipse cx="${cx}" cy="${cy}" rx="${rx * 0.6}" ry="${ry * 0.6}" fill="${glowB}" opacity="0.4"/>
    ${px(cx - gx)}${px(cx + gx)}
    <path d="M ${cx - gx - pw / 2} ${top} A ${gx + pw / 2} ${gx * 1.05} 0 0 1 ${cx + gx + pw / 2} ${top} L ${cx + gx - pw / 2} ${top} A ${gx - pw / 2} ${gx * 0.95} 0 0 0 ${cx - gx + pw / 2} ${top} Z" fill="${stone}" stroke="#00000044" stroke-width="3"/>
    <ellipse cx="${cx}" cy="${pcy}" rx="${pr}" ry="${pry}" fill="url(#g)" stroke="${trim}" stroke-width="6"/>
    <ellipse cx="${cx}" cy="${pcy}" rx="${pr * 0.62}" ry="${pry * 0.62}" fill="none" stroke="#ffffffaa" stroke-width="5"/>
    <ellipse cx="${cx}" cy="${pcy}" rx="${pr * 0.3}" ry="${pry * 0.3}" fill="none" stroke="#ffffffcc" stroke-width="4"/>
    ${sockets}
    <circle cx="${cx}" cy="${top - gx * 1.0 - 4}" r="${pw * 0.4}" fill="#2b2118" stroke="${trim}" stroke-width="7"/>
    <path d="M ${cx - gx - pw / 2 - 26} ${top + 30} l 24 0 l 0 ${ph * 0.5} l -12 -14 l -12 14 z" fill="${cloth}"/>
    <path d="M ${cx + gx + pw / 2 + 2} ${top + 30} l 24 0 l 0 ${ph * 0.5} l -12 -14 l -12 14 z" fill="${cloth}"/>
  </g>
</svg>`;
}

const GATES = [
  { name: 'warp_gate_town', w: 640, h: 768, dais: 410, foot: [320, 600], stone: '#efe0b8', trim: '#e0b040', cloth: '#2f6fd0', glowA: '#6fe8ff', glowB: '#5a8cff' },
  { name: 'warp_gate_harbor', w: 512, h: 640, dais: 308, foot: [256, 490], stone: '#8a6a44', trim: '#c9a24a', cloth: '#f4ecd8', glowA: '#6ff5e0', glowB: '#2aa0c8' },
];

(async () => {
  for (const g of GATES) {
    await sharp(Buffer.from(gateSvg(g))).png().toFile(path.join(OUT, `${g.name}.png`));
    console.log(g.name, `${g.w}x${g.h}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
