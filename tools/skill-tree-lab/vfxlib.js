// ---- "คลัง VFX" tab: projectile pieces after the clip "Anatomy Of A Projectile" (onetupthree), kept as
// building blocks for new skills or new skill lines. Each card loops small demo shots drawn with the
// Godot sheets (tools/godot-vfx, loaded by arena.js: GD, gdHas, gdFrameDraw). Nothing here is a real skill. ----
const VL = { raf: 0, col: '#8fd0ff', speed: 1, cards: [], built: false };

// ease curves: q 0..1 -> 0..1
const VL_EASE = { lin: q => q, in: q => q * q * q, out: q => 1 - (1 - q) ** 3, soft: q => q ** 1.6 };
// paths: from a to b, q 0..1 -> point (card pixels)
const VL_PATH = {
  line: (a, b, q) => ({ x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q }),
  curve: (a, b, q) => ({ x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q - Math.sin(q * Math.PI) * 38 }),
  lob: (a, b, q) => ({ x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q - (4 * q * (1 - q)) * 46 }),
  spiral: (a, b, q) => { const r = 13 * Math.sin(q * Math.PI); return { x: a.x + (b.x - a.x) * q + Math.cos(q * 26) * r * .5, y: a.y + (b.y - a.y) * q + Math.sin(q * 26) * r }; },
  zigzag: (a, b, q) => { const k = (q * 5) % 1, s = Math.floor(q * 5) % 2 ? 1 : -1, z = (k < .5 ? k : 1 - k) * 2; return { x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q + s * (z - .5) * 26 * Math.min(1, (1 - q) * 4) }; },
};

// one shot: { head, size, trail, tlen, path, ease, T, build, muzzle, impact, miss, after, rings, dust, col }
function vlShot(o) {
  return Object.assign({ head: 'hpoint', size: 56, trail: 'ribbon', tlen: .22, path: 'line', ease: 'soft', T: .55,
    build: 0, buildSheet: 'mcast', muzzle: '', impact: 'mpop', impactR: 70, miss: false, after: '', rings: false, dust: false }, o);
}
const VFX_LIB = [
  { name: 'Three-Hit Tom — คอมโบ 3 จังหวะ', h: 190, draw: vlTom,
    what: 'คอมโบตีธรรมดาของเมจช่วงท้ายคลิป: ลูกหัวใจ 2 ลูก แล้วลูกที่ 3 มีดอกไม้บานข้างตัวละครแล้วยิงหนามโค้งหลายเส้นเข้าเป้า เป้าเรืองแสงมากขึ้นทุกครั้งที่โดน บอกผู้เล่นว่าใกล้ถึงลูกที่ 3 (สีชุดนี้ตายตัว ไม่ตามตัวเลือกสีด้านบน)',
    uses: 'theart · tpop · tbloom · tspike (ภาพหนาม 1 ภาพ ดัดตามเส้นโค้งแบบ trail) · hit', ideas: ['ตีธรรมดาเมจ: ลูกที่ 3 เป็นดอกไม้ยิงหนามแทนลูกพลังใหญ่', 'สายใหม่ธีมดอกไม้/หัวใจ', 'เป้าเรืองแสงตามจำนวนครั้งที่โดน ใช้กับสกิลที่เก็บสแตค'] },
  { name: 'Three-Hit Tom แบบกะโหลก', h: 190, draw: (cx, t, h) => vlTom(cx, t, h, 'skull'),
    what: 'ธีมผี/ความตาย: ลูกกะโหลกมีไฟผีลุกด้านหลัง หางเป็นควันผีพลิ้วกว้าง โดนแล้วกะโหลกเล็กลอยขึ้น ลูกที่ 3 กะโหลกยักษ์ในไฟผี อ้าปากแล้วพ่นหนามโค้งกว้างเข้าเป้า',
    uses: 'skhead · skpop · skbig · tspike · hit', ideas: ['สายเนโครแมนเซอร์ / สาปแช่ง', 'สกิลดูดเลือด: กะโหลกเล็กลอยกลับมาหาผู้ใช้', 'บอสธีมผี (เรือผี ชั้น 2)'] },
  { name: 'Three-Hit Tom แบบดาว', h: 190, draw: (cx, t, h) => vlTom(cx, t, h, 'star'),
    what: 'ธีมดวงดาว: ลูกดาวหมุน หางมีประกายดาวโปรย โดนแล้วมีแสงไขว้และดาวเล็กกระจาย ลูกที่ 3 ดาวยักษ์หมุนเข้ามา มีรัศมีหมุนอยู่ด้านหลังและดาวเล็กโคจรรอบ แล้วยิงหนามโค้งเข้าเป้า',
    uses: 'sthead · stpop · stbig · tspike · hit', ideas: ['สายจักรวาล / ดวงดาว (นักเวทแสง)', 'สกิลคริ: ดาวแตกเมื่อติดคริ', 'อัลติ: ดาวยักษ์ค้างกลางสนามยิงหลายรอบ'] },
  { name: 'Three-Hit Tom แบบคริสตัล', h: 190, draw: (cx, t, h) => vlTom(cx, t, h, 'crystal'),
    what: 'ธีมผลึก/น้ำแข็ง: ลูกคริสตัลแหลมมีวงแหวน หางตรงคมไม่พลิ้ว โดนแล้วเศษผลึกพุ่งออกรอบตัว ลูกที่ 3 กอคริสตัลงอกจากพื้นข้างตัวละคร แสงวิ่งขึ้นตามผลึก ยิงหนามเกือบตรงจากปลายผลึก แล้วผลึกแตกกระจาย',
    uses: 'crhead · crpop · crbig · tspike · hit', ideas: ['สายน้ำแข็งของเมจ (มีระบบธาตุน้ำอยู่แล้ว)', 'กับดัก: กอคริสตัลค้างบนพื้นยิงใส่มอนที่เข้าใกล้', 'สกิลป้องกัน: ผลึกงอกเป็นกำแพง'] },
  { name: 'หัวลูกตามพลัง', what: 'ส่วนหัวคือสิ่งแรกที่ผู้เล่นเห็นว่า "นี่คือลูกยิง" ลูกที่อ่อนใช้ทรงกลมเรียบ ๆ ยิ่งแรงยิ่งแหลมและยืดยาว',
    uses: 'hround · hpoint · hcomet', ideas: ['ใช้เป็นขั้นภาพสกิล 1 → 2 → 3 (ลานจำลองมีระบบขั้นภาพอยู่แล้ว)', 'ตีธรรมดา = กลม, สกิล = แหลม, อัลติ = ดาวหาง'],
    lanes: [['อ่อน', vlShot({ head: 'hround', size: 42, tlen: .12, T: .7 })], ['กลาง', vlShot({ head: 'hpoint', size: 56 })], ['แรง', vlShot({ head: 'hcomet', size: 84, tlen: .3, T: .42, rings: true })]] },
  { name: 'หางบอกความเร็ว', what: 'หางบอกว่าลูกมาจากไหนและกำลังไปทางไหน ลูกช้าหางสั้น ลูกเร็วหางยาวเพราะวิ่งได้ไกลก่อนหางจะจาง',
    uses: 'hpoint + หางวาดด้วยโค้ด', ideas: ['ลูกพลังช้าแต่แรง (หางสั้น หัวใหญ่)', 'ยิงเร็วต่อเนื่อง (หางยาว เรียว)'],
    lanes: [['ช้า', vlShot({ T: 1.3, tlen: .08, ease: 'lin' })], ['เร็ว', vlShot({ T: .32, tlen: .5, ease: 'lin' })]] },
  { name: 'หางบอกธาตุ', what: 'หางเล่าเรื่องของลูกยิงได้ เช่น ลูกสายฟ้ามีหางหยัก ลูกควันทิ้งควันเป็นก้อน ๆ ไว้ตามทาง',
    uses: 'hpoint · dust + หางวาดด้วยโค้ด', ideas: ['แยกหางตามธาตุของเกม (ไฟ น้ำ พิษ สายฟ้า ลม)', 'สายใหม่ที่ธีมเป็นควัน/เงา'],
    lanes: [['สายฟ้า', vlShot({ trail: 'bolt', tlen: .35, col: '#ffe27a' })], ['ควัน', vlShot({ trail: 'smoke', tlen: .5, T: .8, col: '#c8c8c8' })], ['ประกาย', vlShot({ trail: 'specks', tlen: .4 })]] },
  { name: 'ส่วนเสริมความเร็ว', what: 'รายละเอียดเล็ก ๆ ที่ช่วยหัวกับหาง: หัวสั่น หนามรอบหัว กรวยลม วงแหวนทิ้งตามทาง และฝุ่นพื้นตอนบินเตี้ย',
    uses: 'hpoint · hcomet · mring · dust', ideas: ['สายลม / นักธนู: ลูกพุ่งเร็วติดพื้น', 'สกิลพุ่งตัว (แดชโจมตี) ใช้ฝุ่นพื้นกับวงแหวน'],
    lanes: [['ไม่มี', vlShot({ T: .42, tlen: .35 })], ['+หนาม+กรวยลม', vlShot({ head: 'hcomet', size: 84, T: .42, tlen: .35 })], ['+วงแหวน+ฝุ่น', vlShot({ head: 'hcomet', size: 84, T: .42, tlen: .35, rings: true, dust: true })]] },
  { name: 'รวมพลังก่อนยิง', what: 'บอกผู้เล่นว่ากำลังจะมีลูกยิงออกมา ยาวและอลังการตามความแรง ถ้าลูกอ่อนมากไม่ต้องมีก็ได้',
    uses: 'mcast · hround (โตขึ้นตอนชาร์จ)', ideas: ['สกิลกดค้างชาร์จ ยิ่งค้างลูกยิ่งใหญ่', 'อัลติที่ศัตรูเห็นล่วงหน้าแล้วหลบได้'],
    lanes: [['ไม่มี', vlShot({ head: 'hround', size: 40, T: .6 })], ['สั้น', vlShot({ build: .1 })], ['ยาว (ชาร์จ)', vlShot({ build: .9, charge: true, head: 'hcomet', size: 84, T: .4, tlen: .35, rings: true })]] },
  { name: 'แสงตอนยิง', what: 'แสงวาบตอนลูกเกิด พุ่งไปทางที่ยิงเพื่อบอกทิศ ถ้ามีแสงพุ่งย้อนหลังด้วยจะดูแรงขึ้น แต่ต้องสั้นไม่แย่งความสนใจจากลูก',
    uses: 'mcast · mburst', ideas: ['ปืนใหญ่ / สไนเปอร์ (มีแสงย้อนหลังเหมือนแรงถีบ)', 'มือปืน: ตีธรรมดาใช้แสงหน้าอย่างเดียว สกิลแรงใช้หน้า+หลัง'],
    lanes: [['ไปข้างหน้า', vlShot({ build: .1 })], ['หน้า + หลัง', vlShot({ muzzle: 'mburst' })]] },
  { name: 'เส้นทาง', what: 'ลูกไปตรงจุด A ถึง B หรือเลี้ยวโค้งก็ได้ ของที่โยนขึ้นต้องตกลงมา ส่วนทางแปลก ๆ ให้ความรู้สึกเวทมนตร์',
    uses: 'hpoint + หางตามทางจริง', ideas: ['ลูกไฟโค้งอ้อมสิ่งกีดขวาง', 'ระเบิดมือ / ขวดยา (โยนตก)', 'เวทวิญญาณวนเกลียวหรือซิกแซก'],
    lanes: [['ตรง', vlShot({})], ['โค้ง', vlShot({ path: 'curve' })], ['โยนตก', vlShot({ path: 'lob', head: 'hround', size: 44, T: .8, ease: 'lin' })], ['วนเกลียว', vlShot({ path: 'spiral', T: .8, tlen: .35 })], ['ซิกแซก', vlShot({ path: 'zigzag', trail: 'bolt', T: .6, tlen: .35, col: '#ffe27a' })]] },
  { name: 'การเร่ง (easing)', what: 'ความเร็วเปลี่ยนความรู้สึกได้มาก: คงที่ = ธรรมดา, ช้าแล้วเร่ง = ลุ้น, เร็วแล้วชะลอ = ระเบิดออกตัว',
    uses: 'hpoint', ideas: ['ตีธรรมดาเมจตอนนี้ใช้ช้าแล้วเร่ง', 'สกิลระเบิดตัว: เร็วแล้วชะลอแล้วระเบิด'],
    lanes: [['คงที่', vlShot({ ease: 'lin', T: .7 })], ['ช้าแล้วเร่ง', vlShot({ ease: 'in', T: .7 })], ['เร็วแล้วชะลอ', vlShot({ ease: 'out', T: .7 })]] },
  { name: 'ตอนโดน', what: 'แสงตอนลูกตาย เน้นพุ่งไปทางที่ลูกวิ่งมา บวกเศษที่กระเด็นออกรอบ ๆ แรงแค่ไหนตามพลังของลูก',
    uses: 'mpop · hstar + omni', ideas: ['ลูกที่แตกกระจายทุกทิศ (หัวดาว) → ดาเมจวงรอบเป้า', 'ลูกแรงตอนโดนใหญ่ขึ้นตามแรงก์'],
    lanes: [['ไปข้างหน้า', vlShot({})], ['ทุกทิศ', vlShot({ head: 'hstar', size: 50, impact: 'omni', impactR: 90 })]] },
  { name: 'ผลหลังโดน', what: 'ตอนโดนทิ้งอะไรไว้ต่อได้ เช่น วงบนพื้นรอบเป้าที่ค้างอยู่ หรือสถานะที่ทำให้ศัตรูช้าลง',
    uses: 'mpop · zone', ideas: ['วงพิษค้าง / วงช้า หลังลูกโดน', 'สายพิษ: ทุกลูกทิ้งแอ่งพิษ'],
    lanes: [['ทิ้งวงบนพื้น', vlShot({ after: 'zone', col: '#9be36b' })]] },
  { name: 'ไม่โดนอะไร (หมดระยะ)', what: 'ลูกที่บินจนสุดระยะโดยไม่โดนใคร ยังควรมีภาพเล็ก ๆ บอกว่าลูกหมดแล้ว ไม่ใช่หายไปเฉย ๆ',
    uses: 'fizz', ideas: ['ตีธรรมดาเมจตอนยิงไม่โดน (ตอนนี้เล่นระเบิดเต็ม)', 'ใช้กับทุกลูกยิงที่มีระยะจำกัด'],
    lanes: [['หมดระยะ', vlShot({ miss: true })]] },
];

const VL_W = 460, VL_LANE = 62;
function vlBuild() {
  const box = $('#vfxlib');
  box.innerHTML = `<div class="vlHead"><b>🎬 คลัง VFX — ชิ้นส่วนลูกยิง</b>
      <span>แนวคิดจากคลิป <a href="https://www.youtube.com/watch?v=SkZOXnp0A60" target="_blank" rel="noopener">Anatomy Of A Projectile</a> (onetupthree) · ภาพทำใหม่ด้วย Godot · ไอเดียสกิลเป็นข้อเสนอ ยังไม่ได้ใส่ในสกิลจริง</span>
      <label>สี <input type="color" id="vlCol" value="${VL.col}"></label>
      <label>ความเร็ว <select id="vlSpd"><option value="1">×1</option><option value="0.5">×0.5</option><option value="0.25">×0.25</option></select></label>
      <span id="vlWarn"></span></div><div class="vlGrid"></div>`;
  const grid = box.querySelector('.vlGrid');
  VL.cards = VFX_LIB.map((e, i) => {
    const c = document.createElement('div'); c.className = 'vlCard';
    c.innerHTML = `<h3>${i + 1}. ${e.name}</h3><canvas></canvas><p>${e.what}</p>
      <div class="vlUse">ภาพที่ใช้: ${e.uses}</div><div class="vlIdea">💡 ไอเดียต่อยอด (ข้อเสนอ):<ul>${e.ideas.map(t => `<li>${t}</li>`).join('')}</ul></div>`;
    grid.appendChild(c);
    const cv = c.querySelector('canvas'), dpr = window.devicePixelRatio || 1, h = e.h || 16 + e.lanes.length * VL_LANE;
    cv.width = VL_W * dpr; cv.height = h * dpr; cv.style.width = VL_W + 'px'; cv.style.height = h + 'px';
    return { e, cv, cx: cv.getContext('2d'), dpr, h };
  });
  $('#vlCol').oninput = ev => { VL.col = ev.target.value; };
  $('#vlSpd').onchange = ev => { VL.speed = +ev.target.value; };
  VL.built = true;
}
function vfxShow() {
  if (!VL.built) vlBuild();
  VL.t0 ||= performance.now();
  if (!VL.raf) VL.raf = requestAnimationFrame(vlLoop);
}
function vfxHide() { if (VL.raf) cancelAnimationFrame(VL.raf); VL.raf = 0; }
function vlLoop(now) {
  VL.raf = requestAnimationFrame(vlLoop);
  // game time, so the speed menu slows everything (not a jump when changed)
  const dt = Math.min(.05, (now - (VL.last || now)) / 1000); VL.last = now; VL.t = (VL.t || 0) + dt * VL.speed;
  const ok = typeof gdHas === 'function' && gdHas('hpoint');
  $('#vlWarn').textContent = ok ? '' : 'ยังโหลดภาพ Godot ไม่ได้ (หรือปิด "ใช้ภาพ Godot" ในลานจำลองอยู่)';
  for (const c of VL.cards) vlDrawCard(c, ok);
}
function vlDrawCard(c, ok) {
  const { cx, dpr, h, e } = c;
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.fillStyle = '#0d1512'; cx.fillRect(0, 0, VL_W, h);
  cx.strokeStyle = 'rgba(255,255,255,.04)'; cx.lineWidth = 1;
  for (let x = 0; x < VL_W; x += 20) { cx.beginPath(); cx.moveTo(x, 0); cx.lineTo(x, h); cx.stroke(); }
  if (!ok) return;
  if (e.draw) return e.draw(cx, VL.t, h);
  e.lanes.forEach(([label, s], i) => {
    const y = 16 + i * VL_LANE + VL_LANE / 2 + 6;
    cx.fillStyle = '#9fb3a8'; cx.font = '12px sans-serif'; cx.fillText(label, 8, y - VL_LANE / 2 + 8);
    vlDrawShot(cx, s, { x: 70, y }, { x: VL_W - 60, y }, VL.t + i * .17);
  });
}
// frame i of a one-shot sheet `el` seconds after it started (-1 = finished)
function vlFrame(name, el) { const m = GD.meta[name]; const i = Math.floor(el * m.fps); return el < 0 || i >= m.frames ? -1 : i; }
function vlBook(cx, name, el, col, x, y, d, ang = 0, sq = 1) {
  const i = vlFrame(name, el); if (i < 0) return;
  gdFrameDraw(cx, name, i, col, x, y, d, ang, false, sq);
}
function vlLoopFrame(name, t) { const m = GD.meta[name]; return Math.floor(t * m.fps) % m.frames; }
function vlDrawShot(cx, s, a, b, time) {
  const col = s.col || VL.col, ease = VL_EASE[s.ease], path = VL_PATH[s.path];
  const end = s.miss ? { x: b.x - 40, y: b.y } : b;
  const tail = (s.impact === 'omni' ? 1 : .8) + (s.after ? 1.6 : 0) + .5;
  const cyc = s.build + s.T + tail, tc = time % cyc, fl = tc - s.build;
  const at = q => path(a, end, ease(Math.max(0, Math.min(1, q))));
  // caster and target
  cx.fillStyle = '#3c4a44'; cx.beginPath(); cx.arc(a.x - 26, a.y, 9, 0, 7); cx.fill();
  if (!s.miss) { cx.fillStyle = '#5a4630'; cx.fillRect(b.x - 4, b.y - 18, 8, 26); cx.beginPath(); cx.arc(b.x, b.y - 22, 8, 0, 7); cx.fillStyle = '#c9a55a'; cx.fill(); }
  cx.save(); cx.globalCompositeOperation = 'lighter';
  // build-up
  if (s.build && tc < s.build + .3) {
    if (s.charge && tc < s.build) {
      const k = tc / s.build;
      gdFrameDraw(cx, 'mcast', vlLoopFrame('mcast', tc * 2) % 4, col, a.x, a.y, 50 + 30 * k);
      gdFrameDraw(cx, 'hround', vlLoopFrame('hround', tc), col, a.x, a.y, 14 + 40 * k);
    } else vlBook(cx, 'mcast', s.charge ? fl + .1 : tc, col, a.x, a.y, 70);
  }
  if (s.muzzle && fl >= 0) vlBook(cx, s.muzzle, fl, col, a.x, a.y, 90, Math.atan2(end.y - a.y, end.x - a.x));
  // flight
  const q = fl / s.T;
  if (q >= 0 && q < 1) {
    const H = at(q), P = at(q - .02), ang = Math.atan2(H.y - P.y, H.x - P.x);
    vlTrail(cx, s, at, q, col, time);
    if (s.rings) for (let k = 0; k * .06 < fl; k++) { const el = fl - k * .06, P2 = at(k * .06 / s.T), P3 = at(k * .06 / s.T - .02); vlBook(cx, 'mring', el, col, P2.x, P2.y, 34, Math.atan2(P2.y - P3.y, P2.x - P3.x), .35); }
    if (s.dust) { cx.globalCompositeOperation = 'source-over'; for (let k = 0; k * .08 < fl; k++) { const el = fl - k * .08, P2 = at(k * .08 / s.T); vlBook(cx, 'dust', el, '#ffffff', P2.x - 6, P2.y + 10 + (k % 2 ? 4 : -2), 34); } cx.globalCompositeOperation = 'lighter'; }
    gdFrameDraw(cx, s.head, vlLoopFrame(s.head, time), col, H.x, H.y, s.size, s.head === 'hround' || s.head === 'hstar' ? 0 : ang);
  }
  // end: impact, leftover zone, or fizzle
  const el = fl - s.T;
  if (el >= 0) {
    const P = at(.98), ang = Math.atan2(end.y - P.y, end.x - P.x);
    if (s.after && el < 2.2) { cx.save(); cx.globalAlpha = Math.min(1, el * 4, (2.2 - el) * 2); cx.translate(end.x, end.y + 6); cx.scale(1, .45); gdFrameDraw(cx, 'zone', vlLoopFrame('zone', el), col, 0, 0, 120); cx.restore(); }
    if (s.miss) vlBook(cx, 'fizz', el, col, end.x, end.y, 46);
    else vlBook(cx, s.impact, el, col, end.x, end.y - 8, s.impactR, ang);
  }
  cx.restore();
}
// trail behind the head, along the real path: ribbon / lightning / smoke puffs / specks
function vlTrail(cx, s, at, q, col, time) {
  const n = 16, pts = [];
  for (let i = 0; i <= n; i++) pts.push(at(q - s.tlen * i / n));
  if (s.trail === 'ribbon' || s.trail === 'specks') {
    for (let i = 0; i < n; i++) {
      const w = (1 - i / n), A = pts[i], B = pts[i + 1];
      cx.strokeStyle = hexA(col, (.5 * w).toFixed(3)); cx.lineWidth = 2 + 9 * w; cx.lineCap = 'round';
      cx.beginPath(); cx.moveTo(A.x, A.y); cx.lineTo(B.x, B.y); cx.stroke();
      cx.strokeStyle = `rgba(255,255,255,${(.8 * w * w).toFixed(3)})`; cx.lineWidth = 1 + 2.5 * w;
      cx.beginPath(); cx.moveTo(A.x, A.y); cx.lineTo(B.x, B.y); cx.stroke();
    }
    if (s.trail === 'specks') for (let i = 0; i < 14; i++) {
      const r = (Math.sin(i * 91.3) + 1) / 2, P = at(q - s.tlen * ((r + time * 2) % 1)), off = (Math.sin(i * 47.1) * 10) * ((r + time * 2) % 1);
      cx.fillStyle = `rgba(255,255,255,${(.9 * (1 - (r + time * 2) % 1)).toFixed(3)})`; cx.fillRect(P.x - 3, P.y + off, 6, 1.6);
    }
  } else if (s.trail === 'bolt') {
    const seed = Math.floor(time * 24);
    for (const [w, c] of [[6, hexA(col, .45)], [2, '#ffffff']]) {
      cx.strokeStyle = c; cx.lineWidth = w; cx.lineJoin = 'round'; cx.beginPath();
      pts.forEach((P, i) => { const j = i && i < n ? (Math.sin(seed * 13.7 + i * 7.3) * 7) * (1 - i / n) : 0; i ? cx.lineTo(P.x, P.y + j) : cx.moveTo(P.x, P.y); });
      cx.stroke();
    }
  } else if (s.trail === 'smoke') {
    cx.save(); cx.globalCompositeOperation = 'source-over';
    for (let i = n; i >= 1; i -= 2) { const P = pts[i], k = i / n; cx.globalAlpha = .7 * (1 - k); gdFrameDraw(cx, 'dust', Math.min(13, Math.floor(k * 10)), '#ffffff', P.x, P.y, 22 + 26 * k); }
    cx.restore();
  }
}

// ---- Three-Hit Tom: heart, heart, then a flower that fires bent spikes. The target glows a step per hit. ----
const TOM = { cyc: 4.6, hits: [0, 1], bloom: 2, spikes: 5 };
// per theme: colour, sheets, finisher size/place, how wide the spikes fan, how the hearts' trails wave
const TOM_THEMES = {
  heart: { col: '#e8235a', head: 'theart', pop: 'tpop', big: 'tbloom', bigD: 120, mark: ['tbloom', 12], fan: 130, wave: 9, ribbons: 2, tw: 6 },
  skull: { col: '#7dff9a', head: 'skhead', pop: 'skpop', big: 'skbig', bigD: 130, mark: ['skhead', 0], fan: 170, wave: 15, ribbons: 3, tw: 9, ta: .3 },
  star: { col: '#ffc94a', head: 'sthead', pop: 'stpop', big: 'stbig', bigD: 130, mark: ['sthead', 0], fan: 80, wave: 0, ribbons: 1, tw: 4, sparkle: true },
  crystal: { col: '#58d6ff', head: 'crhead', pop: 'crpop', big: 'crbig', bigD: 120, mark: ['crhead', 0], fan: 36, wave: 0, ribbons: 1, tw: 3, ground: true },
};
function vlBez(a, c, b, q) { const u = 1 - q; return { x: u * u * a.x + 2 * u * q * c.x + q * q * b.x, y: u * u * a.y + 2 * u * q * c.y + q * q * b.y }; }
// draw one frame of a sheet bent along a curve, like a trail renderer: the picture is cut into strips
// and each strip follows the path. at(s) = point at curve param s, from s0 (tail) to s1 (head).
// Strips overlap a little, so they are laid on a scratch canvas first (normal blend: no bright seams)
// and that canvas is then added onto the card.
function vlBent(cx, name, i, col, at, s0, s1, len) {
  const m = GD.meta[name], img = gdImage(name, col), F = m.frame, N = 20, out = cx;
  const W = cx.canvas.width, H = cx.canvas.height;
  if (!VL.bent || VL.bent.width !== W || VL.bent.height !== H) { VL.bent = document.createElement('canvas'); VL.bent.width = W; VL.bent.height = H; }
  cx = VL.bent.getContext('2d'); cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, W, H); cx.setTransform(out.getTransform());
  const fx = (i % m.cols) * F, fy = Math.floor(i / m.cols) * F, sc = len / (.95 * F), band = .5 * F;
  for (let k = 0; k < N; k++) {
    const sa = s0 + (s1 - s0) * k / N, sb = s0 + (s1 - s0) * (k + 1) / N; if (sa < 0) continue;
    const P = at(sa), Q = at(sb), d = Math.hypot(Q.x - P.x, Q.y - P.y);   // strip stretches to the real path length
    cx.save(); cx.translate(P.x, P.y); cx.rotate(Math.atan2(Q.y - P.y, Q.x - P.x));
    cx.drawImage(img, fx + (.025 + .95 * k / N) * F, fy + (F - band) / 2, .95 * F / N, band, -.6, -band * sc / 2, d + 1.2, band * sc);
    cx.restore();
  }
  out.save(); out.setTransform(1, 0, 0, 1, 0, 0); out.drawImage(VL.bent, 0, 0); out.restore();
}
function vlTom(cx, time, h, theme = 'heart') {
  const th = TOM_THEMES[theme];
  if (!gdHas(th.head) || !gdHas('tspike')) return;
  const col = th.col, a = { x: 70, y: h - 62 }, b = { x: 392, y: h - 62 }, t = time % TOM.cyc;
  // how lit the target is: a step per hit, then fades before the loop starts again
  let glow = 0;
  for (const h0 of TOM.hits) if (t > h0 + .32) glow += 1 / 3;
  if (t > TOM.bloom + .3 + .42) glow = 1;
  glow *= Math.max(0, Math.min(1, (4.3 - t) / .6));
  // caster + target dummy
  cx.fillStyle = '#3c4a44'; cx.beginPath(); cx.arc(a.x - 22, a.y, 10, 0, 7); cx.fill();
  cx.strokeStyle = '#8a7a66'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(a.x - 12, a.y + 8); cx.lineTo(a.x - 4, a.y - 14); cx.stroke();
  cx.fillStyle = '#5b5a78'; cx.fillRect(b.x - 7, b.y - 16, 14, 30); cx.beginPath(); cx.arc(b.x, b.y - 20, 8, 0, 7); cx.fill();
  cx.save(); cx.globalCompositeOperation = 'lighter';
  if (glow > 0) {
    const g = cx.createRadialGradient(b.x, b.y - 6, 2, b.x, b.y - 6, 34 + 10 * glow);
    g.addColorStop(0, `rgba(255,220,235,${(.75 * glow).toFixed(3)})`); g.addColorStop(.35, hexA(col, (.55 * glow).toFixed(3))); g.addColorStop(1, hexA(col, 0));
    cx.fillStyle = g; cx.fillRect(b.x - 50, b.y - 60, 100, 110);
    // the mark over the target grows with each hit
    gdFrameDraw(cx, th.mark[0], th.mark[1], col, b.x, b.y - 46, (18 + 16 * glow) * (th.mark[0] === th.head ? 1.4 : 1));
  }
  // hits 1-2: heart bolt with two wavy ribbons behind it
  TOM.hits.forEach((h0, n) => {
    const fl = t - h0, T = .32, c = { x: (a.x + b.x) / 2, y: a.y + (n ? 26 : -26) };
    if (fl >= 0 && fl < .2) vlBook(cx, 'mcast', fl, col, a.x, a.y, 54);
    const q = fl / T;
    if (q >= 0 && q < 1) {
      const at = s => vlBez(a, c, b, Math.max(0, Math.min(1, VL_EASE.soft(s))));
      for (let r = 0; r < th.ribbons; r++) {
        cx.strokeStyle = hexA(col, th.ta || .55); cx.lineCap = 'round';
        let prev = null;
        for (let i = 0; i <= 14; i++) {
          const s = q - .3 * i / 14; if (s < 0) break;
          const P = at(s), Q = at(s + .01), ang = Math.atan2(Q.y - P.y, Q.x - P.x), w = 1 - i / 14;
          const off = Math.sin(i * .9 + time * 22 + r * 3) * th.wave * (i / 14) * (r % 2 ? -1 : 1);
          const R = { x: P.x - Math.sin(ang) * off, y: P.y + Math.cos(ang) * off };
          if (prev) { cx.lineWidth = 1 + th.tw * w; cx.beginPath(); cx.moveTo(prev.x, prev.y); cx.lineTo(R.x, R.y); cx.stroke(); }
          prev = R;
        }
      }
      if (th.sparkle) for (let i = 0; i < 9; i++) {   // star: sparkles left along the path, twinkling out
        const k = (i / 9 + time * 3) % 1, P = at(q - .35 * k), z = 4 * (1 - k) * (.6 + .4 * Math.sin(time * 40 + i));
        cx.fillStyle = `rgba(255,245,210,${(1 - k).toFixed(3)})`; cx.fillRect(P.x - z, P.y + Math.sin(i * 7) * 6 - .7, 2 * z, 1.4); cx.fillRect(P.x - .7 + 0, P.y + Math.sin(i * 7) * 6 - z, 1.4, 2 * z);
      }
      const H = at(q); gdFrameDraw(cx, th.head, vlLoopFrame(th.head, time), col, H.x, H.y, 40);
    }
    if (fl >= T) vlBook(cx, th.pop, fl - T, col, b.x, b.y - 6, 84);
  });
  // hit 3: the flower opens beside the caster, then fires spikes that curve into the target
  // crystal grows out of the ground, so its picture sits lower and the spikes leave from the tips
  const fb = t - TOM.bloom, F = th.ground ? { x: a.x + 14, y: a.y - th.bigD * .55 / 2 + 6 } : { x: a.x + 6, y: a.y - 46 };
  if (fb >= 0) vlBook(cx, th.big, fb, col, F.x, F.y, th.bigD);
  const S = th.ground ? { x: F.x, y: F.y - th.bigD * .3 } : F;
  for (let k = 0; k < TOM.spikes; k++) {
    const st = fb - .3 - k * .07, T = .42; if (st < 0) continue;
    const side = (k - (TOM.spikes - 1) / 2) / ((TOM.spikes - 1) / 2);   // -1..1, fans the curves out
    const c = { x: (S.x + b.x) / 2 - 20, y: (S.y + b.y) / 2 + side * th.fan - 30 };
    const at = s => vlBez(S, c, { x: b.x, y: b.y - 8 }, Math.max(0, Math.min(1, s)));
    const q = VL_EASE.out(Math.min(1, st / T));
    if (st < T + .08) vlBent(cx, 'tspike', vlLoopFrame('tspike', time), col, at, q - .38 * Math.min(1, st / T + .3), q, 92);
    if (st >= T) vlBook(cx, 'hit', st - T, col, b.x + side * 6, b.y - 8 + side * 8, 62, Math.atan2(b.y - c.y, b.x - c.x));
  }
  cx.restore();
}
