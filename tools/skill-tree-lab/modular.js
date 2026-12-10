// The modular (paper-doll) hero of the arena (docs/systems/modular-char.md), so skills can be tuned against the new figure.
// A plain-JS port of src/client/modular/compose.ts (the game's code is TypeScript + three and cannot be loaded here):
//   - the body comes as baked sheets per class, `a` behind the head and `b` in front (public/assets/sprites/paper/modular/body);
//   - the head is put together once per look in head-layer space (420 x 480 + hat room): skin, eyes (+ iris colour), mouth,
//     the hair dyed from grey, the class's headwear;
//   - each frame places the head with that frame's matrix (modular.json `T`).
// Unlike the game, every frame of a look is baked once into sheet canvases (the arena then draws one picture per tick),
// so the hair does not sway and the eyes do not blink here.
// The manifest comes from modular-manifest.js (window.MOD_MANIFEST, rerun make-modular-manifest.cjs after the art is re-baked).

const MOD_DIR = '../../public/assets/sprites/paper/modular/';
const MOD_ACTS = ['idle', 'walk', 'attack'];
const MOD_TOP = 40;                       // headroom above each cell for hats (cell px)
const MOD_LW = 420, MOD_LH = 480, MOD_PAD = 220, MOD_ROOT = 228, MOD_NECK = 240, MOD_COLS = 4;

// ---- the look lists: copied from src/shared/data/charLook.ts, keep in sync ----
const MOD_TONES = [['t1', 'ผิวเดิม', '#fed18d'], ['t2', 'ขาว', '#ffe2c4'], ['t3', 'แทน', '#e8b076'], ['t4', 'น้ำตาล', '#be8054'], ['t5', 'เข้ม', '#84563a']];
const MOD_HAIRS = [
  ['m0', 'ผมชี้'], ['s1', 'ชี้ยุ่ง'], ['s2', 'แสกข้าง'], ['s3', 'อันเดอร์คัต'], ['s4', 'หยิก'], ['s5', 'มัดจุก'], ['s6', 'สั้นเกรียน'],
  ['s7', 'ปอมปาดัวร์'], ['s8', 'วูล์ฟคัต'], ['s9', 'ทรงกะลา'],
  ['w0', 'หางม้า'], ['l1', 'ยาวตรง'], ['l2', 'บ็อบ'], ['l3', 'ทวินเทล'], ['l4', 'เปียข้าง'], ['l5', 'มวยสูง'], ['l6', 'ยาวลอน'],
  ['l7', 'พิกซี่'], ['l8', 'มวยสองข้าง'], ['l9', 'ครึ่งรวบ'],
];
const modIsMaleHair = id => id === 'm0' || id.startsWith('s');
const MOD_HAIR_COLORS = [['#f6c87a', 'บลอนด์'], ['#8a5a36', 'น้ำตาล'], ['#3a3030', 'ดำ'], ['#c0503a', 'แดง'], ['#eef0f6', 'เงิน'], ['#f2a8c8', 'ชมพู'], ['#6f95e0', 'ฟ้า'], ['#7ab87a', 'เขียว']];
const MOD_EYE_COLORS = [['#e8a040', 'อำพัน'], ['#8a5a36', 'น้ำตาล'], ['#3a3030', 'ดำ'], ['#4f86e0', 'ฟ้า'], ['#4fa860', 'เขียว'], ['#9a6ad8', 'ม่วง'], ['#d8504a', 'แดง'], ['#a8b0bc', 'เทา'], ['#ee8ab8', 'ชมพู']];
const MOD_EYES = [['open', 'เริ่มต้น'], ['e1', 'กลมโต'], ['e2', 'คม'], ['e3', 'ง่วง'], ['e4', 'ตาแมว'], ['e5', 'อ่อนโยน'], ['e6', 'ขนตายาว'], ['e7', 'เรียบง่าย'], ['e8', 'ประกาย']];
const MOD_MOUTHS = [['shut', 'เริ่มต้น'], ['m1', 'เส้นเฉย'], ['m2', 'ยิ้ม'], ['m3', 'ยิ้มกว้าง'], ['m4', 'ปากแมว'], ['m5', 'เขี้ยว'], ['m6', 'ปากจู๋'], ['m7', 'แลบลิ้น'], ['m8', 'อ้าปาก o']];

function modDefaultLook(g = 'm') { return { g, hair: g === 'm' ? 'm0' : 'w0', hc: 0, tone: 't1', eyes: 'open', ec: 0, mouth: 'shut' }; }
// a clean copy (like cleanLook), or the default look when anything is off (an imported JSON may carry junk)
function modCleanLook(v) {
  const has = (l, id) => typeof id === 'string' && l.some(x => x[0] === id), idx = (n, len) => Number.isInteger(n) && n >= 0 && n < len;
  if (!v || typeof v !== 'object' || (v.g !== 'm' && v.g !== 'w') || !has(MOD_HAIRS, v.hair) || !has(MOD_TONES, v.tone) || !has(MOD_EYES, v.eyes)
    || !has(MOD_MOUTHS, v.mouth) || !idx(v.hc, MOD_HAIR_COLORS.length) || !idx(v.ec, MOD_EYE_COLORS.length)) return modDefaultLook();
  return { g: v.g, hair: v.hair, hc: v.hc, tone: v.tone, eyes: v.eyes, ec: v.ec, mouth: v.mouth };
}
function modRandomLook() {
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const g = Math.random() < .5 ? 'm' : 'w';
  const hairs = MOD_HAIRS.filter(([id]) => (Math.random() < .85 ? modIsMaleHair(id) === (g === 'm') : true));
  return { g, hair: pick(hairs)[0], hc: Math.floor(Math.random() * MOD_HAIR_COLORS.length), tone: pick(MOD_TONES)[0],
    eyes: pick(MOD_EYES)[0], ec: Math.floor(Math.random() * MOD_EYE_COLORS.length), mouth: pick(MOD_MOUTHS)[0] };
}

// ---- loading ----
const modMan = () => window.MOD_MANIFEST || null;
const modImgs = new Map();
function modImage(path) {
  let p = modImgs.get(path);
  if (!p) {
    p = new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = MOD_DIR + path; });
    modImgs.set(path, p);
  }
  return p;
}
// pictures that only some looks have (asking for a missing file logs an error): separate front hair
const MOD_HAS_FRONT = id => /^[sl][1-9]$/.test(id);
const modArtOf = cls => (cls === 'sword' ? 'full' : cls);

const modCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
function modLayer(draw) { const c = modCanvas(MOD_LW, MOD_LH + MOD_PAD), x = c.getContext('2d'); x.translate(0, MOD_PAD); draw(x); return c; }
function modDyed(img, color) {
  const w = MOD_LW, h = MOD_LH + MOD_PAD, c = modCanvas(w, h), x = c.getContext('2d');
  x.drawImage(img, 0, MOD_PAD);
  x.globalCompositeOperation = 'multiply'; x.fillStyle = color; x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = 'destination-in'; x.drawImage(img, 0, MOD_PAD);
  return c;
}

async function modHead(l, cls) {
  const H = 'head/';
  const [skinI, eyesI, mouthI, maskI, hairI, irisI, frontI] = await Promise.all([
    modImage(`${H}skin_${l.hair}_${l.tone}.png`), modImage(`${H}feat_${l.g}_${l.eyes}_${l.tone}.png`), modImage(`${H}feat_${l.g}_${l.mouth}_${l.tone}.png`),
    modImage(`${H}mask_${l.hair}.png`), modImage(`${H}hair_${l.hair}.png`), modImage(`${H}iris_${l.g}_${l.eyes}.png`),
    MOD_HAS_FRONT(l.hair) ? modImage(`${H}hairf_${l.hair}.png`) : null,
  ]);
  if (!skinI || !eyesI || !mouthI || !maskI || !hairI) return null;
  const hc = MOD_HAIR_COLORS[l.hc][0], ec = MOD_EYE_COLORS[l.ec][0];
  const back = modDyed(hairI, hc), hasFront = !!frontI, front = frontI ? modDyed(frontI, hc) : back;
  const face = modLayer(x => {
    x.drawImage(skinI, 0, 0);
    const feat = modCanvas(MOD_LW, MOD_LH), f = feat.getContext('2d');
    f.drawImage(eyesI, 0, 0);
    if (irisI) {
      const iris = modCanvas(MOD_LW, MOD_LH), k = iris.getContext('2d');
      k.drawImage(eyesI, 0, 0);
      k.globalCompositeOperation = 'multiply'; k.fillStyle = ec; k.fillRect(0, 0, MOD_LW, MOD_LH);
      k.globalCompositeOperation = 'destination-in'; k.drawImage(irisI, 0, 0);
      f.drawImage(iris, 0, 0);
    }
    f.drawImage(mouthI, 0, 0);
    f.globalCompositeOperation = 'destination-in'; f.drawImage(maskI, 0, 0);
    x.drawImage(feat, 0, 0);
  });
  const parts = { back, face, front, hasFront, wearBack: null, wearFront: null };
  const w = modMan()?.wear?.[cls];
  if (w) await modWear(parts, w, l.hair);
  return parts;
}

// the class's headwear placed with the fitting page's numbers; hair and head above a hat's brim are hidden
async function modWear(parts, w, hair) {
  const [front, back] = await Promise.all([modImage('wear/' + w.front), w.back ? modImage('wear/' + w.back) : null]);
  if (!front) return;
  const v = w.values?.hair?.[hair] ?? w.values?.all ?? { dx: 0, dy: 0, s: 100, r: 0 };
  const m = new DOMMatrix();
  m.translateSelf(w.at[0] + (w.pivot[0] - w.origin[0]) * w.s0 + (v.dx / 100) * w.headW, w.at[1] + (w.pivot[1] - w.origin[1]) * w.s0 + (v.dy / 100) * w.headW);
  m.rotateSelf(v.r);
  m.scaleSelf((w.s0 * v.s) / 100, (w.s0 * v.s) / 100);
  m.translateSelf(-w.pivot[0], -w.pivot[1]);
  const place = img => modLayer(x => { x.transform(m.a, m.b, m.c, m.d, m.e, m.f); x.drawImage(img, 0, 0); });
  parts.wearFront = place(front);
  parts.wearBack = back ? place(back) : null;
  if (!w.brim?.length) return;
  const p = w.brim.map(([x, y]) => m.transformPoint(new DOMPoint(x, y)));
  const clip = img => modLayer(x => {
    x.beginPath(); x.moveTo(-50, p[0].y);
    for (const q of p) x.lineTo(q.x, q.y);
    x.lineTo(MOD_LW + 50, p[p.length - 1].y); x.lineTo(MOD_LW + 50, MOD_LH + 40); x.lineTo(-50, MOD_LH + 40);
    x.closePath(); x.clip(); x.drawImage(img, 0, -MOD_PAD);
  });
  const same = parts.front === parts.back;
  parts.back = clip(parts.back);
  parts.front = same ? parts.back : clip(parts.front);
  parts.face = clip(parts.face);
}

async function modBody(cls, tone) {
  const c = modMan()?.classes?.[cls];
  if (!c) return null;
  const art = modArtOf(cls), hasTone = tone !== 't1' && (c.tones || []).includes(tone);
  const load = async (dir, name) => {
    const imgs = await Promise.all(MOD_ACTS.map(act => modImage(`${dir}/${name(act)}`)));
    return imgs.every(Boolean) ? Object.fromEntries(MOD_ACTS.map((act, i) => [act, imgs[i]])) : null;
  };
  const [a, b, ta, tb] = await Promise.all([
    load('body', act => `${art}_${act}_a.png`), load('body', act => `${art}_${act}_b.png`),
    hasTone ? load('tone', act => `${art}_${tone}_${act}_a.png`) : null, hasTone ? load('tone', act => `${art}_${tone}_${act}_b.png`) : null,
  ]);
  if (!a || !b) return null;
  return { cls: c, a, b, ta: ta || {}, tb: tb || {} };
}

// ---- one frame (as compose.ts drawFrame at k = 1, into a fresh sheet canvas: it sets absolute transforms) ----
let modOver = null;
function modDrawFrame(x, body, head, act, i, ox, oy) {
  const c = body.cls, [cw, ch] = c.cell[act], n = c.frames[act], f = ((i % n) + n) % n, T = c.T[act][f];
  const sw = MOD_COLS * cw, sh = Math.ceil(n / MOD_COLS) * ch;
  const at = img => {
    const sx = img.naturalWidth / sw, sy = img.naturalHeight / sh;
    x.drawImage(img, (f % MOD_COLS) * cw * sx, Math.floor(f / MOD_COLS) * ch * sy, cw * sx, ch * sy, ox, oy + MOD_TOP, cw, ch);
  };
  const toCell = () => x.setTransform(T[0], T[1], T[2], T[3], ox + T[4], oy + T[5] + MOD_TOP);
  const base = x.getTransform();
  toCell();
  if (head.wearBack) x.drawImage(head.wearBack, 0, -MOD_PAD);
  x.drawImage(head.back, 0, -MOD_PAD);
  x.setTransform(base);
  at(body.a[act]);
  if (body.ta[act]) at(body.ta[act]);
  toCell();
  x.drawImage(head.face, 0, -MOD_PAD);
  x.setTransform(base);
  // hair in front, except over the clothes below the chin
  const W = Math.ceil(cw), Hh = Math.ceil(ch + MOD_TOP);
  modOver ||= modCanvas(W, Hh);
  if (modOver.width < W || modOver.height < Hh) { modOver.width = Math.max(modOver.width, W); modOver.height = Math.max(modOver.height, Hh); }
  const o = modOver.getContext('2d');
  o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, modOver.width, modOver.height);
  o.setTransform(T[0], T[1], T[2], T[3], T[4], T[5] + MOD_TOP);
  o.drawImage(head.hasFront ? head.front : head.back, 0, -MOD_PAD);
  o.setTransform(1, 0, 0, 1, 0, 0);
  if (!head.hasFront) {
    const chinY = T[1] * 189 + T[3] * MOD_NECK + T[5] + MOD_TOP;
    o.save(); o.globalCompositeOperation = 'destination-out';
    o.beginPath(); o.rect(0, chinY, modOver.width, modOver.height); o.clip();
    const img = body.a[act], sx = img.naturalWidth / sw, sy = img.naturalHeight / sh;
    o.drawImage(img, (f % MOD_COLS) * cw * sx, Math.floor(f / MOD_COLS) * ch * sy, cw * sx, ch * sy, 0, MOD_TOP, cw, ch);
    o.restore();
  }
  x.drawImage(modOver, 0, 0, W, Hh, ox, oy, W, Hh);
  if (head.wearFront) { toCell(); x.drawImage(head.wearFront, 0, -MOD_PAD); x.setTransform(base); }
  at(body.b[act]);
  if (body.tb[act]) at(body.tb[act]);
}

// ---- the arena's hero: baked sheets for (class, look), loaded in the background ----
// state: { key, status: 'loading' | 'ready' | 'none', sheets: { act: canvas }, cls: manifest class }
let modHeroNow = null;
const modKey = (cls, l) => `${cls}|${l.g}|${l.hair}|${l.hc}|${l.tone}|${l.eyes}|${l.ec}|${l.mouth}`;
// The hero for a class and look: ready sheets, or null while loading / when the class has no modular art (draw the old sprite).
function modHero(cls, look) {
  const key = modKey(cls, look);
  if (modHeroNow?.key === key) return modHeroNow.status === 'ready' ? modHeroNow : null;
  const h = modHeroNow = { key, status: modMan()?.classes?.[cls] ? 'loading' : 'none', sheets: null, cls: modMan()?.classes?.[cls] || null };
  if (h.status === 'loading') (async () => {
    const [body, head] = await Promise.all([modBody(cls, look.tone), modHead(look, cls)]);
    if (modHeroNow !== h) return;                // a newer look or class took over while this one loaded
    if (!body || !head) { h.status = 'none'; return; }
    const sheets = {};
    for (const act of MOD_ACTS) {
      const [cw, ch] = h.cls.cell[act], n = h.cls.frames[act], H = ch + MOD_TOP;
      const cv = modCanvas(cw * MOD_COLS, H * Math.ceil(n / MOD_COLS)), x = cv.getContext('2d');
      for (let i = 0; i < n; i++) modDrawFrame(x, body, head, act, i, (i % MOD_COLS) * cw, Math.floor(i / MOD_COLS) * H);
      sheets[act] = cv;
      await new Promise(r => setTimeout(r, 0));
      if (modHeroNow !== h) return;
    }
    h.sheets = sheets; h.status = 'ready';
  })();
  return null;
}
// Status text for the panel.
function modHeroStatus(cls, look) {
  if (!modMan()) return 'ไม่พบ modular-manifest.js ใช้ภาพเดิม';
  if (!modMan().classes?.[cls]) return 'อาชีพนี้ยังไม่มีภาพแยกชิ้น ใช้ภาพเดิม';
  const h = modHeroNow;
  if (!h || h.key !== modKey(cls, look) || h.status === 'loading') return 'กำลังประกอบภาพ… (ระหว่างนี้ใช้ภาพเดิม)';
  return h.status === 'ready' ? 'ใช้ตัวละครแยกชิ้นอยู่' : 'ภาพบางชิ้นหาย ใช้ภาพเดิม';
}
// Draws frame `i` of `act` with its feet at (px, feetY), `k` canvas px per baked px, mirrored when `flip` (the art faces left).
function modDrawHero(cx, h, act, i, px, feetY, k, flip) {
  const c = h.cls, [cw, ch] = c.cell[act], n = c.frames[act], f = ((i % n) + n) % n, H = ch + MOD_TOP, [fx, fy] = c.feet[act];
  cx.save(); cx.translate(px, feetY); if (flip) cx.scale(-1, 1);
  cx.drawImage(h.sheets[act], (f % MOD_COLS) * cw, Math.floor(f / MOD_COLS) * H, cw, H, -fx * k, -(fy + MOD_TOP) * k, cw * k, H * k);
  cx.restore();
}
