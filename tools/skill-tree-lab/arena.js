'use strict';
// ---------- ลานจำลอง (arena) ----------
// Try the tree's skills on wooden dummies, a boss dummy and monsters that hit back.
// Loaded before the main script: only declarations here; the main script calls arenaInit/arenaShow/
// arenaHide once D, T(), byId() and friends exist.
// A small core (moving, basic attack, damage, monsters, drawing, panel) plus one module per class
// (AR_DEFS.sword / mage / gun) with its resources, skill effects and hooks. Skills are matched by the
// node id of the sample tree (R, CAP, L1–8, M1–6, X1–8). Every number goes through P() and can be
// changed per skill in the panel (saved in D.arena.p, included in the JSON export).
// Numbers are examples, not game balance. MP is not simulated.

const AW = 26, AH = 15;                         // arena size in world units (1 unit ≈ one character)
const AR_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'Q', 'E', 'R', 'F'];

const AR_PL = {
  name: 'ตัวละคร + ลาน', p: {
    atk: [100, 'ATK'], hp: [1000, 'HP สูงสุด'], speed: [5, 'ความเร็ววิ่ง (หน่วย/วิ)'],
    dashCd: [3, 'คูลดาวน์แดช (วิ)'], dashDist: [4, 'ระยะแดช'],
    dummyHp: [20000, 'HP หุ่นไม้'], bossHp: [200000, 'HP หุ่นบอส'],
    mobN: [4, 'จำนวนมอน'], mobHp: [3000, 'HP มอน'], mobDmg: [60, 'ดาเมจมอนต่อครั้ง'],
    mobWind: [0.6, 'มอนง้างก่อนตี (วิ)'], mobCd: [1.6, 'มอนตีทุก (วิ)'], mobSpd: [2.6, 'มอนเดินเร็ว (หน่วย/วิ)'], aura: [1.8, 'ขนาดวงเวทพาสซีฟ (รัศมี, 0 = ซ่อน)'],
    fStop: [70, 'แรงกระแทก: ภาพหยุด (มิลลิวิ)'], fZoom: [5, 'แรงกระแทก: ซูมกระตุก %'], fFlash: [28, 'แรงกระแทก: จอวาบ %'],
    tilt: [0.73, 'มุมกล้อง: พื้นบีบแนวตั้ง (0.73 = เท่าเกม, 1 = มองจากบน)'],
    fDark: [62, 'อัลติ: จอมืด %'], fKnock: [0.18, 'มอนสะดุ้งถอยตอนโดน (หน่วย, 0 = ปิด)'],
    g2: [40, 'ขั้นสกิล 2: แต้มในสายถึง %'], g3: [75, 'ขั้นสกิล 3: แต้มในสายถึง %'],
    gEcho: [30, 'ขั้น 3 ระเบิดรอง: % ของดาเมจครั้งแรก'], gEchoR: [2, 'ขั้น 3 ระเบิดรอง: รัศมี'],
  },
};

// ======================================================================================
// core helpers
// ======================================================================================
let arBloom = null;
let arBoltCv = null;   // scratch canvas for the mage bolt's soft tail
let S = null, arRaf = 0, arLast = 0, arPanelT = 0, arSelP = '_pl', arCv = null, arCx = null, arView = null, arDrawView = null;
const C = () => AR_DEFS[D.cls];
const defOf = id => id === '_pl' ? AR_PL : id === '_res' ? C()?._res : C()?.sk[id];
function P(id, key) {
  const o = D.arena.p[D.cls]?.[id]?.[key];
  if (o !== undefined) return o;
  return defOf(id)?.p[key]?.[0] ?? 0;
}
// rank in the arena: from the "ลองอัป" points, or every node at full rank when the owner ticks it
function rk(id) { const n = byId(id); if (!n) return 0; return D.arena.all ? n.max : Math.min(rank(id), n.max); }
const SPECIAL_NAMES = { echo: 'ระเบิดรอง (สกิลขั้น 3)', basic: 'ตีธรรมดา', thorns: 'หนามเหล็ก (สะท้อน)', burn: 'ติดไฟ (ต่อเนื่อง)', steam: 'ไอน้ำ', shock: 'ช็อตแข็ง' };
function nm(id) {
  if (id.startsWith('dot:')) return (resOf(id.slice(4))?.name || id.slice(4)) + ' (ต่อเนื่อง)';
  return byId(id)?.name || SPECIAL_NAMES[id] || id;
}
const rcol = k => resOf(k)?.color || '#d9a441';
const ricon = (k, fb) => resOf(k)?.icon || fb;
const fmt = v => Math.round(v).toLocaleString('en-US');
const fmt1 = v => (Math.round(v * 10) / 10).toString();
const atk = () => P('_pl', 'atk');
const maxHp = () => P('_pl', 'hp') * (C()?.hpMult?.() ?? 1);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clampX = x => Math.max(.5, Math.min(AW - .5, x)), clampY = y => Math.max(.5, Math.min(AH - .5, y));
const alive = () => S.en.filter(e => !e.dead);
const around = (R, at = S.pl) => alive().filter(e => dist(e, at) - e.r <= R);
const nearest = (es, at = S.pl) => es.sort((a, b) => dist(a, at) - dist(b, at))[0];
function inCone(e, range, halfDeg) {
  const d = dist(e, S.pl); if (d - e.r > range) return false;
  if (d < e.r + S.pl.r) return true;
  let da = Math.atan2(e.y - S.pl.y, e.x - S.pl.x) - S.pl.face;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  return Math.abs(da) <= halfDeg * Math.PI / 180 + Math.asin(Math.min(1, e.r / d));
}
const cone = (range, half) => alive().filter(e => inCone(e, range, half));
function segDist(p, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy || 1;
  const s = Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / L));
  return Math.hypot(x1 + s * dx - p.x, y1 + s * dy - p.y);
}
// enemies along a ray from the player, nearest first
function ray(angle, range, width, from = S.pl) {
  const x2 = from.x + Math.cos(angle) * range, y2 = from.y + Math.sin(angle) * range;
  return alive().filter(e => segDist(e, from.x, from.y, x2, y2) <= width / 2 + e.r && dist(e, from) - e.r <= range)
    .sort((a, b) => dist(a, from) - dist(b, from));
}
// the cursor, pulled in to at most `range` from the player
function aim(range) {
  const p = S.pl, dx = S.mouse.x - p.x, dy = S.mouse.y - p.y, L = Math.hypot(dx, dy) || 1, k = Math.min(1, range / L);
  return { x: clampX(p.x + dx * k), y: clampY(p.y + dy * k) };
}
const nearCursor = (R, f = () => true) => nearest(alive().filter(e => f(e) && dist(e, S.mouse) - e.r <= R), S.mouse);
const later = (sec, fn) => S.q.push({ at: S.t + sec, fn, sk: S.curSkill });
// which skill is acting right now, so each effect is drawn in that skill's look (same families as the
// tooltip preview, pvKind in index.html). Delayed steps (later), placed things and bullets carry it along.
function withSkill(id, fn) { const b = S.curSkill; S.curSkill = id; try { return fn(); } finally { S.curSkill = b; } }
const skKind = id => { const n = id && byId(id); return n && typeof pvKind === 'function' ? pvKind(n) : ''; };
// status stacks on an enemy: e.st[k] = { n, t }
const st = (e, k) => e.st[k] ||= { n: 0, t: 0, freeze: 0 };
const stN = (e, k) => e.st[k]?.n || 0;
function addSt(e, k, n, max, t) { if (!n || e.dead) return 0; const s = st(e, k), b = s.n; s.n = Math.min(max, s.n + n); s.t = Math.max(s.t, t); return s.n - b; }
function clearSt(e, k) { const n = stN(e, k); delete e.st[k]; return n; }

// ======================================================================================
// class modules
// ======================================================================================
// sk: node id -> { act: 1 for pressed skills, p: { key: [default, label] }, use(id) } ; use returns a
// string to refuse (shown above the player) or nothing on success.
// hooks (all optional): init(p) · third(targets) on the 3rd basic hit · tick(dt, half) · onHit(e, amt, o, crit)
// · mod(e, amt, o) -> amt · onKill(e, o) · hurt(a, src) -> { a, note } · atkSpd() · hpMult() · cdMult(id)
// · dashCdMult() · perfectDodge() · blocked(id) -> reason · afterCast(id) · tags(e) -> [{ txt, col, frac }]
// · hud() -> [[text, color]] · drawBelow(g) / drawPlayer(g) · basic: { ranged, half }
const AR_DEFS = {};

// ---------------------------------- sword ----------------------------------
{
  const W = e => stN(e, 'wound');
  const woundMax = () => P('_res', 'woundMax') + P('L2', 'per') * rk('L2');
  const momMax = () => P('_res', 'momMax') + P('M3', 'perMax') * rk('M3');
  const armorMax = () => maxHp() * (P('_res', 'armorMax') + P('X2', 'perMax') * rk('X2')) / 100;
  const armorStack = () => maxHp() * P('_res', 'armorStack') / 100;
  const addWound = (e, n) => addSt(e, 'wound', n, woundMax(), P('_res', 'woundT'));
  const woundPct = () => P('_res', 'woundPct') * (1 + P('L6', 'per') * rk('L6') / 100);
  const woundLeft = e => { const s = e.st.wound; return s ? s.n * woundPct() * (s.t + s.freeze) : 0; };
  const addMom = n => { S.pl.mom = Math.min(momMax(), S.pl.mom + n); };
  const addArmor = v => { const p = S.pl; p.armor = Math.min(armorMax(), p.armor + v); p.lastArmorGain = S.t; };
  function execWound(e, src, quiet) {
    const left = woundLeft(e), low = e.hp / e.max * 100 < P('L7', 'low'), mult = low ? P('L7', 'lowMult') : P('L7', 'mult'), n = clearSt(e, 'wound');
    const d = hit(e, left * mult, src, { big: 1 });
    if (!quiet) logC(`${nm(src)}: ลบบาดแผล ${n} ชั้น (เหลือ ${fmt(left * atk() / 100)}) × ${mult}${low ? ' (HP ต่ำ)' : ''} → ${fmt(d)}`, 'wound');
    return d;
  }
  // a skill used a resource up: the capstone gives the other two lines' resources
  function consumed(k) {
    if (!rk('CAP')) return;
    const n = P('CAP', 'n'), got = [];
    if (k !== 'wound') { const e = nearest(around(6)); if (e) { addWound(e, n); got.push(`บาดแผล ${n}`); } }
    if (k !== 'mom') { addMom(n); got.push(`โมเมนตัม ${n}`); }
    if (k !== 'armor') { addArmor(armorStack() * n); got.push(`เกราะ ${n} ชั้น`); }
    if (got.length) { logC(`${nm('CAP')}: ใช้${resOf(k)?.name || k}หมด → ได้ ${got.join(', ')}`, k); say('จิตดาบ!', '#f3cf7a'); }
  }
  AR_DEFS.sword = {
    order: ['L1', 'L3', 'L5', 'L7', 'M1', 'M2', 'M4', 'X1', 'X3', 'X5', 'X7', 'L8', 'M6', 'X8'],
    _res: {
      name: 'ของสะสม', p: {
        woundPct: [3, 'บาดแผล: % ATK ต่อวิ ต่อชั้น'], woundT: [6, 'บาดแผล: อยู่ได้ (วิ)'], woundMax: [5, 'บาดแผล: ชั้นสูงสุด'],
        momMax: [10, 'โมเมนตัม: ชั้นสูงสุด'], momSpd: [2, 'โมเมนตัม: ความเร็วตี +% ต่อชั้น'],
        momIdle: [3, 'โมเมนตัม: ไม่ตีกี่วิเริ่มลด'], momDecay: [0.5, 'โมเมนตัม: ลด 1 ชั้นทุก (วิ)'],
        armorMax: [30, 'เกราะ: สูงสุด % HP'], armorStack: [3, 'เกราะ: 1 ชั้น = % HP'],
        armorIdle: [4, 'เกราะ: ไม่ได้เพิ่มกี่วิเริ่มลด'], armorDecay: [5, 'เกราะ: ลด % HP ต่อวิ'],
      },
    },
    basic: { ranged: false, half: 55 },
    sk: {
      R: { p: { dmg: [100, 'ตีธรรมดา % ATK'], per: [4, 'ตีธรรมดา +% ต่อแรงก์'], spd: [0.6, 'ตีทุก (วิ)'], range: [1.8, 'ระยะตี'] } },
      CAP: { p: { n: [2, 'ได้ของอีก 2 สายคนละ (ชั้น)'] } },
      L1: { act: 1, p: { cd: [4, 'คูลดาวน์ (วิ)'], dmg: [70, 'ดาเมจต่อครั้ง (% ATK)'], hits: [2, 'จำนวนครั้ง'], range: [2.4, 'ระยะ'], wound: [1, 'บาดแผลต่อครั้ง'] },
        use(id) {
          for (let i = 0; i < P(id, 'hits'); i++) later(i * .16, () => {
            fxArc(P(id, 'range'), 60, rcol('wound'));
            for (const e of cone(P(id, 'range'), 60)) { hit(e, P(id, 'dmg'), id); addWound(e, P(id, 'wound')); }
          });
        } },
      L2: { p: { per: [1, 'บาดแผลสูงสุด + ต่อแรงก์'] } },
      L3: { act: 1, p: { cd: [6, 'คูลดาวน์ (วิ)'], dmg: [150, 'ดาเมจ (% ATK)'], per: [10, '+% ต่อชั้นบาดแผล'], perL2: [2, '+% ต่อแรงก์คมเลือด'], range: [2.6, 'ระยะ'] },
        use(id) {
          fxArc(P(id, 'range'), 50, rcol('wound'));
          const per = P(id, 'per') + P(id, 'perL2') * rk('L2');
          let best = 0;
          for (const e of cone(P(id, 'range'), 50)) { hit(e, P(id, 'dmg') * (1 + per * W(e) / 100), id); best = Math.max(best, W(e)); }
          if (best) logC(`${nm(id)}: บาดแผล ${best} ชั้น → ดาเมจ +${fmt(per * best)}%`, 'wound');
        } },
      L4: { p: { leech: [1, 'ดูดเลือด % ต่อแรงก์'], mom: [1, 'โมเมนตัมต่อครั้ง'], icd: [0.5, 'ได้โมเมนตัมได้ทุก (วิ)'] } },
      L5: { act: 1, p: { cd: [8, 'คูลดาวน์ (วิ)'], dmg: [120, 'ดาเมจ (% ATK)'], wound: [3, 'บาดแผล (ชั้น)'], freeze: [4, 'บาดแผลไม่หมดเวลา (วิ)'], range: [2.8, 'ระยะ'], half: [70, 'กว้าง (องศาครึ่งหนึ่ง)'] },
        use(id) {   // farming: one wide rake, every enemy in front gets the wounds
          const es = cone(P(id, 'range'), P(id, 'half')); if (!es.length) return 'ไม่มีเป้าข้างหน้า';
          fxArc(P(id, 'range'), P(id, 'half'), rcol('wound'));
          for (const e of es) { hit(e, P(id, 'dmg'), id); addWound(e, P(id, 'wound')); st(e, 'wound').freeze = P(id, 'freeze'); }
          logC(`${nm(id)}: โดน ${es.length} ตัว บาดแผล +${P(id, 'wound')} ไม่หมดเวลา ${P(id, 'freeze')} วิ`, 'wound');
        } },
      L6: { p: { per: [20, 'ดาเมจบาดแผล +% ต่อแรงก์'] } },
      L7: { act: 1, p: { cd: [10, 'คูลดาวน์ (วิ)'], mult: [2, 'คูณดาเมจบาดแผลที่เหลือ'], low: [30, 'เป้า HP ต่ำกว่า (%)'], lowMult: [3, 'คูณเมื่อ HP ต่ำ'], range: [3, 'ระยะ'], splash: [2.5, 'ประหารตัวรอบเป้าที่มีบาดแผลด้วย (รัศมี)'] },
        use(id) {
          const w = around(P(id, 'range')).filter(e => W(e) > 0);
          const e = nearest(w.filter(e => inCone(e, P(id, 'range'), 70))) || nearest(w);
          if (!e) return 'ไม่มีเป้าที่มีบาดแผล';
          fxLine(S.pl, e, '#ff3b3b', 7); fxRing(P(id, 'splash'), '#ff3b3b', e);
          // farming: the cut runs on to every wounded enemy near the target
          const more = around(P(id, 'splash'), e).filter(o => o !== e && W(o) > 0);
          execWound(e, id);
          let tot = 0; for (const o of more) { fxLine(e, o, '#ff3b3b', 3); tot += execWound(o, id, true); }
          if (more.length) logC(`${nm(id)}: ประหารต่ออีก ${more.length} ตัวรอบเป้า → ${fmt(tot)}`, 'wound');
          consumed('wound');
        } },
      L8: { act: 1, p: { cd: [40, 'คูลดาวน์ (วิ)'], hits: [10, 'จำนวนครั้ง'], dmg: [40, 'ดาเมจต่อครั้ง (% ATK)'], radius: [3.5, 'รัศมี'] },
        use(id) {
          const R = P(id, 'radius'), n = P(id, 'hits');
          for (let i = 0; i < n; i++) later(i * .1, () => { fxRing(R, rcol('wound')); for (const e of around(R)) hit(e, P(id, 'dmg'), id); });
          later(n * .1 + .15, () => {
            const es = around(R); let tot = 0;
            for (const e of es) { const s = st(e, 'wound'); s.n = woundMax(); s.t = P('_res', 'woundT'); tot += execWound(e, id, true); fxRing(1.4, '#ff3b3b', e); }
            if (es.length) { logC(`${nm(id)}: บาดแผลเต็มแล้วประหาร ${es.length} ตัวพร้อมกัน → ${fmt(tot)}`, 'wound'); consumed('wound'); }
          });
        } },
      M1: { act: 1, p: { cd: [5, 'คูลดาวน์ (วิ)'], dmg: [90, 'ดาเมจ (% ATK)'], dist: [5, 'ระยะพุ่ง'], width: [1.2, 'ความกว้าง'], mom: [1, 'โมเมนตัมต่อศัตรู'] },
        use(id) {
          const pl = S.pl, a = pl.face, L = P(id, 'dist');
          const tx = clampX(pl.x + Math.cos(a) * L), ty = clampY(pl.y + Math.sin(a) * L);
          const es = alive().filter(e => segDist(e, pl.x, pl.y, tx, ty) <= P(id, 'width') / 2 + e.r);
          fxLine(pl, { x: tx, y: ty }, rcol('mom'), 10);
          startDash(tx, ty, .16, .25);
          for (const e of es) hit(e, P(id, 'dmg'), id);
          if (es.length) { addMom(P(id, 'mom') * es.length); logC(`${nm(id)}: โดน ${es.length} ตัว → โมเมนตัม +${P(id, 'mom') * es.length}`, 'mom'); }
        } },
      M2: { act: 1, p: { cd: [8, 'คูลดาวน์ (วิ)'], base: [1, 'หมุนพื้นฐาน (วิ)'], per: [0.3, 'หมุนนานขึ้นต่อชั้นโมเมนตัม (วิ)'], dmg: [35, 'ดาเมจทุก 0.25 วิ (% ATK)'], radius: [2.5, 'รัศมี'], armor: [1, 'เกราะ % HP ต่อศัตรูที่โดน'] },
        use(id) {
          const m = S.pl.mom; S.pl.mom = 0;
          S.pl.spin = { t: P(id, 'base') + P(id, 'per') * m, acc: 0, hitSet: new Set() };
          logC(`${nm(id)}: ใช้โมเมนตัม ${m} ชั้น → หมุน ${fmt1(S.pl.spin.t)} วิ`, 'mom');
          if (m) consumed('mom');
        } },
      M3: { p: { perMax: [2, 'โมเมนตัมสูงสุด + ต่อแรงก์'], slow: [0.25, 'ลดช้าลง วิ ต่อแรงก์'] } },
      M4: { act: 1, p: { cd: [12, 'คูลดาวน์ (วิ)'], need: [5, 'ต้องมีโมเมนตัมอย่างน้อย'], dur: [6, 'อยู่ได้ (วิ)'], dmg: [30, 'ดาเมจทุก 0.5 วิ (% ATK)'], per: [8, '+% ต่อชั้นโมเมนตัม'], radius: [2.2, 'รัศมี'] },
        use(id) {
          if (S.pl.mom < P(id, 'need')) return `ต้องมีโมเมนตัม ${P(id, 'need')} ขึ้นไป`;
          S.pl.ring = { t: P(id, 'dur'), acc: 0 };
          logC(`${nm(id)}: วงดาบหมุนตามตัว (+${P(id, 'per')}% ต่อชั้นโมเมนตัม ไม่ลบชั้น)`, 'mom');
        } },
      M5: { p: { dashCd: [5, 'คูลดาวน์แดช −% ต่อแรงก์'] } },
      M6: { act: 1, p: { cd: [35, 'คูลดาวน์ (วิ)'], dmg: [60, 'ดาเมจต่อครั้ง (% ATK)'], last: [3, 'ครั้งสุดท้ายคูณ'], radius: [8, 'หาเป้าในรัศมี'], gap: [0.12, 'เว้นระหว่างครั้ง (วิ)'],
        splashR: [1.6, 'ทุกครั้งฟันโดนตัวรอบเป้า (รัศมี)'], splash: [60, 'ตัวรอบเป้าโดน % ของดาเมจ'] },
        use(id) {
          const m = S.pl.mom; if (!m) return 'ไม่มีโมเมนตัม';
          const es = around(P(id, 'radius')).sort((a, b) => dist(a, S.pl) - dist(b, S.pl)); if (!es.length) return 'ไม่มีเป้าใกล้ ๆ';
          S.pl.mom = 0; S.pl.inv = Math.max(S.pl.inv, m * P(id, 'gap') + .2);
          logC(`${nm(id)}: ใช้โมเมนตัม ${m} ชั้น → วาร์ปฟัน ${m} ครั้ง`, 'mom');
          for (let i = 0; i < m; i++) later(i * P(id, 'gap'), () => {
            const e = es[i % es.length]; if (e.dead) return;
            const a = Math.random() * Math.PI * 2; S.pl.x = clampX(e.x + Math.cos(a) * (e.r + .6)); S.pl.y = clampY(e.y + Math.sin(a) * (e.r + .6));
            S.pl.dash = null; fxLine(S.pl, e, rcol('mom'), 6);
            const lastHit = i === m - 1;
            const pct = P(id, 'dmg') * (lastHit ? P(id, 'last') : 1);
            hit(e, pct, id);
            for (const o of around(lastHit ? 1.8 : P(id, 'splashR'), e)) if (o !== e) hit(o, pct * P(id, 'splash') / 100, id);
            if (lastHit) { fxRing(1.8, rcol('mom'), e); consumed('mom'); }
          });
        } },
      X1: { act: 1, p: { cd: [10, 'คูลดาวน์ (วิ)'], armor: [10, 'เกราะ % HP'], dr: [30, 'กันดาเมจ %'], drT: [2, 'กันดาเมจนาน (วิ)'] },
        use(id) { addArmor(maxHp() * P(id, 'armor') / 100); S.pl.dr = P(id, 'drT'); fxRing(1.2, rcol('armor'), S.pl); } },
      X2: { p: { perMax: [5, 'เกราะสูงสุด +% HP ต่อแรงก์'], slow: [0.8, 'เกราะลดช้าลง % HP/วิ ต่อแรงก์'] } },
      X3: { act: 1, p: { cd: [6, 'คูลดาวน์ (วิ)'], base: [100, 'ดาเมจพื้นฐาน (% ATK)'], per: [50, 'เกราะที่มี × %'], perX2: [10, '+% ต่อแรงก์กายเหล็ก'], stun: [1, 'มึน (วิ)'], wound: [1, 'บาดแผล (ชั้น)'], range: [2.4, 'ระยะ'], half: [60, 'กว้าง (องศาครึ่งหนึ่ง)'] },
        use(id) {   // farming: the shield sweeps everything in front
          const es = cone(P(id, 'range'), P(id, 'half')); if (!es.length) return 'ไม่มีเป้าข้างหน้า';
          const pct = P(id, 'per') + P(id, 'perX2') * rk('X2'), arm = S.pl.armor;
          fxArc(P(id, 'range'), P(id, 'half'), rcol('armor'));
          let tot = 0;
          for (const e of es) { tot += hit(e, 0, id, { flat: atk() * P(id, 'base') / 100 + arm * pct / 100 }); e.stun = Math.max(e.stun, P(id, 'stun')); addWound(e, P(id, 'wound')); }
          logC(`${nm(id)}: เกราะ ${fmt(arm)} × ${fmt(pct)}% โดน ${es.length} ตัว → ${fmt(tot)} (ไม่ลบเกราะ)`, 'armor');
        } },
      X4: { p: { mom: [3, 'เกราะแตก → โมเมนตัม'], hp: [4, 'HP สูงสุด +% ต่อแรงก์'] } },
      X5: { act: 1, p: { cd: [12, 'คูลดาวน์ (วิ)'], radius: [5, 'รัศมี'], armor: [2, 'เกราะ % HP ต่อศัตรู'] },
        use(id) {
          const es = around(P(id, 'radius')); fxRing(P(id, 'radius'), rcol('armor'));
          pullIn(es);
          if (es.length) { addArmor(maxHp() * P(id, 'armor') / 100 * es.length); logC(`${nm(id)}: ดึง ${es.length} ตัว → เกราะ +${fmt(maxHp() * P(id, 'armor') / 100 * es.length)}`, 'armor'); }
        } },
      X6: { p: { per: [5, 'สะท้อนดาเมจ % ต่อแรงก์ (ขณะมีเกราะ)'] } },
      X7: { act: 1, p: { cd: [10, 'คูลดาวน์ (วิ)'], mult: [3, 'ดาเมจ = เกราะ ×'], radius: [3, 'รัศมี'] },
        use(id) {
          const v = S.pl.armor; if (v < 1) return 'ไม่มีเกราะ';
          S.pl.armor = 0; fxRing(P(id, 'radius'), rcol('armor'));
          let tot = 0; for (const e of around(P(id, 'radius'))) tot += hit(e, 0, id, { flat: v * P(id, 'mult') });
          logC(`${nm(id)}: ใช้เกราะ ${fmt(v)} × ${P(id, 'mult')} → ${fmt(tot)}`, 'armor'); consumed('armor');
        } },
      X8: { act: 1, p: { cd: [45, 'คูลดาวน์ (วิ)'], dur: [6, 'นาน (วิ)'], conv: [50, 'ดาเมจที่โดน % → เกราะ'], mult: [4, 'จบแล้วระเบิด เกราะ ×'], radius: [3.5, 'รัศมีระเบิด'] },
        use(id) { S.pl.fort = P(id, 'dur'); logC(`${nm(id)}: ${P(id, 'dur')} วิ เกราะไม่ลด โดนตี ${P(id, 'conv')}% เป็นเกราะ`, 'armor'); } },
    },
    init(p) { Object.assign(p, { mom: 0, armor: 0, momT: 0, leechCd: 0, lastArmorGain: -9, dr: 0, spin: null, ring: null, fort: 0 }); },
    hpMult: () => 1 + P('X4', 'hp') * rk('X4') / 100,
    atkSpd: () => 1 + S.pl.mom * P('_res', 'momSpd') / 100,
    dashCdMult: () => Math.max(0, 1 - P('M5', 'dashCd') * rk('M5') / 100),
    perfectDodge() { if (rk('M5')) { S.pl.mom = momMax(); logC(`${nm('M5')}: Perfect Dodge → โมเมนตัมเต็ม ${S.pl.mom}`, 'mom'); } },
    third(es) {
      const got = [];
      if (rk('L1')) { for (const e of es) addWound(e, 1); got.push('บาดแผล'); }
      if (rk('M1')) { addMom(1); got.push('โมเมนตัม'); }
      if (rk('X1')) { addArmor(armorStack()); got.push('เกราะ'); }
      if (got.length) pop(`+${got.join(' +')}`);
    },
    onHit(e, amt, o) {
      if (o.dot || o.reflect || !W(e) || !rk('L4')) return;
      const p = S.pl; p.hp = Math.min(maxHp(), p.hp + amt * P('L4', 'leech') * rk('L4') / 100);
      if (p.leechCd <= 0) { addMom(P('L4', 'mom')); p.leechCd = P('L4', 'icd'); }
    },
    hurt(a, src) {
      const p = S.pl;
      if (p.dr > 0) a *= 1 - P('X1', 'dr') / 100;
      if (p.armor > 0 && rk('X6') && src) hit(src, 0, 'thorns', { flat: a * P('X6', 'per') * rk('X6') / 100, reflect: 1 });
      // fortress: part of the hit turns into armor instead of landing (added after the soak, so it piles up)
      const conv = p.fort > 0 ? a * P('X8', 'conv') / 100 : 0; a -= conv;
      const had = p.armor > 0, soak = Math.min(p.armor, a);
      p.armor -= soak; a -= soak;
      if (had && p.armor <= 0 && rk('X4')) { addMom(P('X4', 'mom')); logC(`${nm('X4')}: เกราะแตก → โมเมนตัม +${P('X4', 'mom')}`, 'mom'); }
      if (conv) addArmor(conv);
      return { a, note: soak ? `เกราะ ${fmt(soak)}` : '' };
    },
    tick(dt, half) {
      const p = S.pl, t = S.t;
      p.dr = Math.max(0, p.dr - dt); p.leechCd -= dt;
      for (const e of alive()) {
        const s = e.st.wound; if (!s) continue;
        if (half) hit(e, s.n * woundPct() * .5, 'dot:wound', { dot: 1 });
        if (s.freeze > 0) s.freeze = Math.max(0, s.freeze - dt); else if ((s.t -= dt) <= 0) delete e.st.wound;
      }
      if (p.dead) return;
      if (p.spin) {
        p.spin.t -= dt; p.spin.acc += dt;
        while (p.spin.acc >= .25) {
          p.spin.acc -= .25;
          for (const e of around(P('M2', 'radius'))) {
            hit(e, P('M2', 'dmg'), 'M2');
            if (!p.spin.hitSet.has(e)) { p.spin.hitSet.add(e); addArmor(maxHp() * P('M2', 'armor') / 100); }
          }
        }
        if (p.spin.t <= 0) p.spin = null;
      }
      if (p.ring) {
        p.ring.t -= dt; p.ring.acc += dt;
        while (p.ring.acc >= .5) { p.ring.acc -= .5; for (const e of around(P('M4', 'radius'))) hit(e, P('M4', 'dmg') * (1 + P('M4', 'per') * p.mom / 100), 'M4'); }
        if (p.ring.t <= 0) p.ring = null;
      }
      if (p.fort > 0 && (p.fort -= dt) <= 0) {
        const v = p.armor; p.armor = 0; fxRing(P('X8', 'radius'), rcol('armor'));
        let tot = 0; for (const e of around(P('X8', 'radius'))) tot += hit(e, 0, 'X8', { flat: v * P('X8', 'mult'), big: 1 });
        logC(`${nm('X8')}: ระเบิดเกราะ ${fmt(v)} × ${P('X8', 'mult')} → ${fmt(tot)}`, 'armor');
        if (v > 0) consumed('armor');
      }
      if (t - p.lastAttack > P('_res', 'momIdle') && p.mom > 0) {
        p.momT += dt; const every = P('_res', 'momDecay') + P('M3', 'slow') * rk('M3');
        while (p.momT >= every && p.mom > 0) { p.momT -= every; p.mom--; }
      } else p.momT = 0;
      p.mom = Math.min(p.mom, momMax());
      if (p.fort <= 0 && t - p.lastArmorGain > P('_res', 'armorIdle') && p.armor > 0)
        p.armor = Math.max(0, p.armor - maxHp() * Math.max(.5, P('_res', 'armorDecay') - P('X2', 'slow') * rk('X2')) / 100 * dt);
      p.armor = Math.min(p.armor, armorMax());
    },
    onDeath(p) { Object.assign(p, { armor: 0, mom: 0, spin: null, ring: null, fort: 0 }); },
    blocked(id) {
      const p = S.pl;
      if (id === 'M4' && p.mom < P('M4', 'need')) return 1;
      if (id === 'M6' && !p.mom) return 1;
      if (id === 'X7' && p.armor < 1) return 1;
    },
    tags(e) {
      const s = e.st.wound; if (!s) return [];
      return [{ txt: `${ricon('wound', '🩸')}${s.n}${s.freeze > 0 ? ' 🔒' : ''}`, col: rcol('wound'), frac: (s.t + s.freeze) / P('_res', 'woundT') }];
    },
    hud() {
      const p = S.pl;
      return [[`${ricon('armor', '🛡️')} เกราะ ${fmt(p.armor)} / ${fmt(armorMax())}`, rcol('armor')],
        [`${ricon('mom', '💨')} โมเมนตัม ${p.mom} / ${momMax()}  (ตีเร็ว +${p.mom * P('_res', 'momSpd')}%)`, rcol('mom')],
        ...(p.fort > 0 ? [[`ป้อมอมตะ ${fmt1(p.fort)} วิ`, rcol('armor')]] : [])];
    },
    drawBelow(g) {
      const p = S.pl;
      // spinning blades like the preview: crescents orbiting the player (spin = 2 big, storm ring = 4 swords)
      const cx = arCx, { sc, ox, oy } = arDrawView, X = x => ox + x * sc, Y = y => oy + y * sc;
      const blades = (R, n, spd, col) => {
        g.glow(p.x, p.y, R, col, .12);
        cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round';
        for (let i = 0; i < n; i++) {
          const a0 = S.t * spd + i * Math.PI * 2 / n;
          for (let j = 0; j < 10; j++) {
            const s0 = j / 10; cx.strokeStyle = j > 7 ? 'rgba(255,255,255,.95)' : hexA(col, (s0 * .85).toFixed(3));
            cx.lineWidth = 3 + s0 * 7; cx.beginPath(); cx.arc(X(p.x), Y(p.y), R * sc * .85, a0 + s0 * 1.1, a0 + (s0 + .1) * 1.1); cx.stroke();
          }
        }
        cx.globalCompositeOperation = 'source-over';
        g.circle(p.x, p.y, R, null, hexA(col, .3), 1);
      };
      if (p.ring && !g.loop('spin', p.x, p.y, P('M4', 'radius'), rcol('mom'))) blades(P('M4', 'radius'), 4, 7, rcol('mom'));
      if (p.ring) g.loop('spin', p.x, p.y, P('M4', 'radius') * .7, rcol('mom'), .8);   // storm: a second, inner pair
      if (p.spin && !g.loop('spin', p.x, p.y, P('M2', 'radius'), rcol('mom'))) blades(P('M2', 'radius'), 2, 14, rcol('mom'));
    },
    drawPlayer(g) {
      const p = S.pl;
      if (p.fort > 0 && !g.loop('shield', p.x, p.y, p.r + .75, rcol('armor'), .9, [5, 11])) g.circle(p.x, p.y, p.r + .55, hexA(rcol('armor'), .18), rcol('armor'), 3);
      if (p.dr > 0) g.circle(p.x, p.y, p.r + .3, null, '#9fe3ff', 2);
      if (p.armor > 0) g.circle(p.x, p.y, p.r + .14, null, rcol('armor'), 2 + 5 * p.armor / Math.max(1, armorMax()));
      g.pips(p.mom, momMax(), rcol('mom'));
    },
  };
}

// ---------------------------------- mage ----------------------------------
{
  // fire skills = สายเพลิง (L), ice skills = สายน้ำแข็ง (X); bolt = สายสายฟ้า (M)
  const elemOf = id => id[0] === 'L' ? 'fire' : id[0] === 'X' ? 'ice' : id[0] === 'M' ? 'bolt' : '';
  const heatMax = () => P('_res', 'heatMax') + P('L2', 'per') * rk('L2');
  const heatPct = () => P('_res', 'heatPct') * (1 + P('L2', 'burn') * rk('L2') / 100);
  const chargeMax = () => P('_res', 'chargeMax');
  const H = e => stN(e, 'heat'), CH = e => stN(e, 'chill');
  const capMult = () => rk('CAP') ? 1 + P('CAP', 'boost') / 100 : 1;
  function addHeat(e, n) { return addSt(e, 'heat', n, heatMax(), P('_res', 'heatT')); }
  function addCharge(n, why) {
    const p = S.pl, b = p.charge; p.charge = Math.min(chargeMax(), p.charge + n);
    if (why && p.charge > b) logC(`${why} → ประจุ +${p.charge - b} (${p.charge}/${chargeMax()})`, 'charge');
  }
  // spend all charges (เทพอัสนี keeps them full)
  function takeCharges() { const p = S.pl, n = p.charge; if (p.zeus <= 0) p.charge = 0; return n; }
  function addChill(e, n) {
    if (e.dead || e.frozen > 0 || !n) return;
    const s = st(e, 'chill'); s.n += n; s.t = P('_res', 'chillT') + P('X2', 'chillT') * rk('X2');
    if (s.n >= P('_res', 'chillMax')) {
      delete e.st.chill; e.frozen = P('_res', 'freezeT') + P('X2', 'freeze') * rk('X2'); e.wind = 0;
      if (rk('X4')) addCharge(1, `${nm('X4')}: ศัตรูแข็ง`);
    }
  }
  // fire/bolt on a frozen enemy = shatter (fire: ไอน้ำ steam, bolt: ช็อตแข็ง shock)
  function reaction(e, kind, mult) {
    const m = mult * capMult();
    S.fx.push({ k: 'num', x: e.x, y: e.y - e.r - .9, txt: kind === 'steam' ? 'ไอน้ำ!' : 'ช็อตแข็ง!', col: kind === 'steam' ? '#ffffff' : '#f3d34a', size: 14, ttl: 1, life: 1 });
    if (kind === 'steam' && rk('CAP')) addCharge(1);
    return m;
  }
  // blow up all heat on one enemy (ระเบิดเพลิง); spreads half to neighbours with ไฟลาม
  function explodeHeat(e, src, pctPer, keep) {
    const n = H(e); if (!n) return 0;
    if (!keep) clearSt(e, 'heat');
    let m = 1;
    if (CH(e) > 0 && !keep) { m = reaction(e, 'steam', P('L5', 'steam')); delete e.st.chill; }
    fxRing(1.2, rcol('heat'), e);
    const d = hit(e, pctPer * n * m, src, { elem: 'fire', noShatter: 1 });
    if (!keep && rk('L6')) {
      const R = P('L6', 'range') * (1 + P('L6', 'per') * rk('L6') / 100), give = Math.ceil(n / 2);
      for (const o of around(R, e)) if (o !== e) { addHeat(o, give); arWisp(e, o, rcol('heat'), 'L6', 'ember'); }
    }
    return d;
  }
  const fireCast = id => elemOf(id) === 'fire' || elemOf(id) === 'ice';
  function freeBolt() { // สายฟ้าฟาด without cooldown, from เทพอัสนี
    const def = AR_DEFS.mage.sk.M1; if (rk('M1')) def.use('M1', true);
  }
  AR_DEFS.mage = {
    order: ['L1', 'L3', 'L5', 'L7', 'M1', 'M2', 'M4', 'X1', 'X3', 'X5', 'X7', 'L8', 'M6', 'X8'],
    _res: {
      name: 'ของสะสม', p: {
        heatPct: [1, 'ความร้อน: เผา % ATK ต่อวิ ต่อชั้น'], heatMax: [10, 'ความร้อน: ชั้นสูงสุด'], heatT: [6, 'ความร้อน: อยู่ได้ (วิ)'],
        chargeMax: [5, 'ประจุ: สูงสุด'],
        chillSlow: [6, 'หนาว: ช้า % ต่อชั้น'], chillMax: [5, 'หนาว: ครบกี่ชั้นแข็ง'], chillT: [5, 'หนาว: อยู่ได้ (วิ)'],
        freezeT: [2, 'แข็ง: นาน (วิ)'], shatter: [2, 'ศัตรูแข็งโดนไฟ/สายฟ้า: คูณ'],
      },
    },
    basic: { ranged: true, half: 25 },
    sk: {
      R: { p: { dmg: [100, 'ตีธรรมดา % ATK'], per: [4, 'ตีธรรมดา +% ต่อแรงก์'], spd: [0.7, 'ตีทุก (วิ)'], range: [7, 'ระยะยิง'] } },
      CAP: { p: { boost: [50, 'ปฏิกิริยาแรงขึ้น %'] } },
      L1: { act: 1, p: { cd: [3, 'คูลดาวน์ (วิ)'], dmg: [120, 'ดาเมจ (% ATK)'], radius: [1.5, 'รัศมีระเบิด'], heat: [2, 'ความร้อน'], range: [8, 'ระยะ'] },
        use(id) {
          const e = ray(S.pl.face, P(id, 'range'), .8)[0];
          const at = e ? { x: e.x, y: e.y } : aim(P(id, 'range'));
          fxLine(S.pl, at, rcol('heat'), 6); fxRing(P(id, 'radius'), rcol('heat'), at);
          for (const o of around(P(id, 'radius'), at)) { hit(o, P(id, 'dmg'), id, { elem: 'fire' }); addHeat(o, P(id, 'heat')); }
        } },
      L2: { p: { per: [2, 'ความร้อนสูงสุด + ต่อแรงก์'], burn: [10, 'เผาแรงขึ้น % ต่อแรงก์'] } },
      L3: { act: 1, p: { cd: [10, 'คูลดาวน์ (วิ)'], len: [5, 'ยาวกำแพง'], dur: [5, 'อยู่ได้ (วิ)'], dmg: [20, 'ดาเมจต่อวิ (% ATK)'], heat: [1, 'ความร้อนต่อวิ'], range: [7, 'ระยะวาง'] },
        use(id) {
          const at = aim(P(id, 'range')), a = S.pl.face + Math.PI / 2, h = P(id, 'len') / 2;
          addObj({ shape: 'line', x: at.x - Math.cos(a) * h, y: at.y - Math.sin(a) * h, x2: at.x + Math.cos(a) * h, y2: at.y + Math.sin(a) * h,
            w: .9, col: rcol('heat'), t: P(id, 'dur'), every: 1, icon: '🔥',
            pulse(o) { for (const e of alive()) if (segDist(e, o.x, o.y, o.x2, o.y2) <= o.w / 2 + e.r) { hit(e, P(id, 'dmg'), id, { elem: 'fire' }); addHeat(e, P(id, 'heat')); } } });
        } },
      L4: { p: { need: [5, 'ความร้อนอย่างน้อยตอนตาย'], charge: [1, 'ได้ประจุ'] } },
      L5: { act: 1, p: { cd: [8, 'คูลดาวน์ (วิ)'], per: [30, '% ATK ต่อชั้นความร้อน'], perL2: [10, '+% ต่อแรงก์เชื้อเพลิง'], steam: [1.5, 'ศัตรูหนาว (ไอน้ำ) คูณ'], radius: [2.5, 'รัศมี'], range: [8, 'ระยะ'] },
        use(id) {
          const at = aim(P(id, 'range')), es = around(P(id, 'radius'), at).filter(e => H(e) > 0);
          fxRing(P(id, 'radius'), rcol('heat'), at);
          if (!es.length) return 'ไม่มีศัตรูที่มีความร้อนในวง';
          const per = P(id, 'per') + P(id, 'perL2') * rk('L2'); let tot = 0, n = 0;
          for (const e of es) { n += H(e); tot += explodeHeat(e, id, per); }
          logC(`${nm(id)}: ใช้ความร้อน ${n} ชั้น (${es.length} ตัว) × ${per}% → ${fmt(tot)}${rk('L6') ? ' · ไฟลามไปตัวข้าง ๆ' : ''}`, 'heat');
        } },
      L6: { p: { range: [2.5, 'ระยะไฟลาม'], per: [15, 'ระยะ +% ต่อแรงก์'] } },
      L7: { act: 1, p: { cd: [14, 'คูลดาวน์ (วิ)'], n: [5, 'จำนวนลูก'], dmg: [80, 'ดาเมจต่อลูก (% ATK)'], heat: [2, 'ความร้อนต่อลูก'], area: [2.5, 'รัศมีที่ตก'], radius: [1.2, 'รัศมีต่อลูก'], range: [8, 'ระยะ'] },
        use(id) {
          const c = aim(P(id, 'range'));
          for (let i = 0; i < P(id, 'n'); i++) later(.15 + i * .18, () => {
            const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * P(id, 'area'), at = { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
            fxRing(P(id, 'radius'), rcol('heat'), at);
            for (const e of around(P(id, 'radius'), at)) {
              hit(e, P(id, 'dmg'), id, { elem: 'fire' }); addHeat(e, P(id, 'heat'));
              if (H(e) >= heatMax()) { const d = explodeHeat(e, id, P('L5', 'per') + P('L5', 'perL2') * rk('L2')); logC(`${nm(id)}: ร้อนเต็ม → ระเบิดทันที ${fmt(d)}`, 'heat'); }
            }
          });
        } },
      L8: { act: 1, p: { cd: [40, 'คูลดาวน์ (วิ)'], dur: [8, 'นาน (วิ)'], pct: [50, 'ระเบิดเองทุกวิ (% ของระเบิดเพลิง)'] },
        use(id) { S.pl.eclipse = P(id, 'dur'); S.pl.eclAcc = 0; logC(`${nm(id)}: ${P(id, 'dur')} วิ ความร้อนไม่หาย ระเบิดเองทุกวิ ${P(id, 'pct')}%`, 'heat'); } },
      M1: { act: 1, p: { cd: [4, 'คูลดาวน์ (วิ)'], dmg: [110, 'ดาเมจต่อครั้ง (% ATK)'], bounce: [3, 'เด้ง (ตัว)'], range: [8, 'ระยะ'], jump: [4, 'ระยะเด้ง'] },
        use(id, free) {
          const first = ray(S.pl.face, P(id, 'range'), 1.2)[0] || nearest(cone(P(id, 'range'), 35)); if (!first) return 'ไม่มีเป้าข้างหน้า';
          const used = free ? 0 : takeCharges(), n = 1 + P(id, 'bounce') + used;
          const m = 1 + P('M5', 'per') * rk('M5') * used / 100;
          let cur = first, prev = S.pl; const done = new Set();
          for (let i = 0; i < n && cur; i++) {
            const a = prev, b = cur; later(i * .06, () => { fxLine(a, b, rcol('charge'), 3); hit(b, P(id, 'dmg') * m, id, { elem: 'bolt' }); });
            done.add(cur); prev = cur;
            cur = nearest(around(P(id, 'jump'), cur).filter(e => !done.has(e)), cur) || nearest(around(P(id, 'jump'), cur).filter(e => e !== prev), cur);
          }
          if (used) logC(`${nm(id)}: ใช้ประจุ ${used} → เด้งเพิ่ม ${used}${rk('M5') ? ` ดาเมจ +${fmt(P('M5', 'per') * rk('M5') * used)}%` : ''}`, 'charge');
        } },
      M2: { act: 1, p: { cd: [8, 'คูลดาวน์ (วิ)'], spd: [3, 'ความเร็วลูก'], dur: [3, 'นาน (วิ)'], dmg: [40, 'ดาเมจทุก 0.3 วิ (% ATK)'], radius: [1.5, 'รัศมีช็อต'], per: [3, 'โดนกี่ตัวได้ประจุ 1'] },
        use(id) {
          const a = S.pl.face, o = addObj({ shape: 'circle', x: S.pl.x, y: S.pl.y, r: P(id, 'radius'), col: rcol('charge'), t: P(id, 'dur'), every: .3, icon: '🌩️', hits: 0,
            move(o, dt) { o.x = clampX(o.x + Math.cos(a) * P(id, 'spd') * dt); o.y = clampY(o.y + Math.sin(a) * P(id, 'spd') * dt); },
            pulse(o) {
              for (const e of around(o.r, o)) { hit(e, P(id, 'dmg'), id, { elem: 'bolt' }); fxLine(o, e, rcol('charge'), 2); o.hits++; }
              while (o.hits >= P(id, 'per')) { o.hits -= P(id, 'per'); addCharge(1, nm(id)); }
            } });
          return o ? undefined : '';
        } },
      M3: { p: { chance: [20, 'โอกาสได้ประจุ % ต่อแรงก์'] } },
      M4: { act: 1, p: { cd: [12, 'คูลดาวน์ (วิ)'], base: [3, 'ฟาดพื้นฐาน (ครั้ง)'], per: [2, 'ฟาดเพิ่มต่อประจุ'], dmg: [70, 'ดาเมจต่อครั้ง (% ATK)'], radius: [3, 'รัศมีเมฆ'], range: [8, 'ระยะ'] },
        use(id) {
          const at = aim(P(id, 'range')), used = takeCharges(), n = P(id, 'base') + P(id, 'per') * used;
          const m = 1 + P('M5', 'per') * rk('M5') * used / 100;
          addObj({ shape: 'circle', x: at.x, y: at.y, r: P(id, 'radius'), col: rcol('charge'), t: 2.2, icon: '⛈️' });
          for (let i = 0; i < n; i++) later(.2 + i * (2 / n), () => {
            const es = around(P(id, 'radius'), at), e = es.find(x => x.frozen > 0) || es[Math.floor(Math.random() * es.length)];
            if (!e) return; fxLine({ x: e.x, y: e.y - 3 }, e, rcol('charge'), 4); hit(e, P(id, 'dmg') * m, id, { elem: 'bolt' });
          });
          logC(`${nm(id)}: ใช้ประจุ ${used} → ฟาด ${n} ครั้ง${rk('M5') && used ? ` ดาเมจ +${fmt(P('M5', 'per') * rk('M5') * used)}%` : ''} (ฟาดตัวแข็งก่อน = ช็อตแข็ง)`, 'charge');
        } },
      M5: { p: { per: [4, 'ดาเมจสายฟ้า +% ต่อประจุที่ใช้ ต่อแรงก์'] } },
      M6: { act: 1, p: { cd: [40, 'คูลดาวน์ (วิ)'], dur: [8, 'นาน (วิ)'] },
        use(id) { S.pl.zeus = P(id, 'dur'); S.pl.charge = chargeMax(); logC(`${nm(id)}: ${P(id, 'dur')} วิ ประจุเต็มไม่ลด สกิลไฟ/น้ำแข็งแถมสายฟ้าฟาด`, 'charge'); } },
      X1: { act: 1, p: { cd: [3, 'คูลดาวน์ (วิ)'], n: [3, 'จำนวนเข็ม'], spread: [15, 'กางเข็ม (องศา)'], dmg: [50, 'ดาเมจต่อเข็ม (% ATK)'], chill: [1, 'หนาวต่อเข็ม'], range: [8, 'ระยะ'], pierce: [2, 'พุ่งต่ออีก (ตัว)'], jump: [4, 'ระยะหาตัวถัดไป'] },
        use(id) {   // homing: each needle picks its own target, then curves on to the next ones
          const p = S.pl, n = P(id, 'n'), sp = P(id, 'spread') * Math.PI / 180, range = P(id, 'range'), col = rcol('chill');
          let pool = cone(range, 60); if (!pool.length) pool = around(range);
          pool.sort((a, b) => dist(a, p) - dist(b, p));
          for (let i = 0; i < n; i++) {
            const a = p.face + (i - (n - 1) / 2) * sp * 3.5, straight = p.face + (i - (n - 1) / 2) * sp;
            const done = new Set(); let left = 1 + P(id, 'pierce');
            const next = o => nearest(around(P(id, 'jump'), o).filter(e => !done.has(e)), o);
            arHoming({ x: p.x, y: p.y, a, col, look: 'needle', t: (1 + P(id, 'pierce')) * 1.3 + .5,
              // target died on the way: its neighbour first, else anything still within the skill's range
              hunt: o => next(o.tgt) || nearest(around(range).filter(e => !done.has(e)), o),
              tgt: pool[i % pool.length] || { x: p.x + Math.cos(straight) * range, y: p.y + Math.sin(straight) * range, ghost: 1 },
              arrive(o) {
                const e = o.tgt; if (e.ghost || e.dead) return false;
                done.add(e); hit(e, P(id, 'dmg'), id, { elem: 'ice' }); addChill(e, P(id, 'chill'));
                if (gdHas('icehit')) arBook('icehit', e.x, e.y, .65, col); else { arSparks(e.x, e.y, col, 7, 1); arVfx('needles', e.x, e.y, .35, col); }
                const more = --left > 0 && next(o); if (more) o.tgt = more; return !!more;
              } });
          }
        } },
      X2: { p: { freeze: [0.2, 'แข็งนานขึ้น วิ ต่อแรงก์'], chillT: [1, 'หนาวอยู่นานขึ้น วิ ต่อแรงก์'] } },
      X3: { act: 1, p: { cd: [10, 'คูลดาวน์ (วิ)'], chill: [3, 'หนาว (ชั้น)'], dmg: [60, 'ดาเมจ (% ATK)'], radius: [2.5, 'รัศมี'], range: [8, 'ระยะ'] },
        use(id) {
          const at = aim(P(id, 'range')); fxRing(P(id, 'radius'), rcol('chill'), at);
          for (const e of around(P(id, 'radius'), at)) { hit(e, P(id, 'dmg'), id, { elem: 'ice' }); addChill(e, P(id, 'chill')); }
        } },
      X4: { p: { cdr: [2, 'คูลดาวน์ −% ต่อแรงก์'] } },
      X5: { act: 1, p: { cd: [6, 'คูลดาวน์ (วิ)'], dmg: [300, 'ดาเมจ (% ATK)'], perX2: [10, '+% ต่อแรงก์ความหนาวลึก'], chill: [2, 'สะเก็ดหนาว'], radius: [2.5, 'รัศมีสะเก็ด'], range: [8, 'ระยะ'],
        shard: [80, 'สะเก็ดโดนตัวรอบข้าง (% ATK)'], chainPct: [60, 'ตัวแข็งรอบข้างแตกตาม (% ของดาเมจหลัก)'] },
        use(id) {
          const e = nearCursor(2.5, x => x.frozen > 0) || nearest(around(P(id, 'range')).filter(x => x.frozen > 0));
          if (!e) return 'ไม่มีศัตรูที่แข็ง';
          e.frozen = 0; fxLine(S.pl, e, rcol('chill'), 6); fxRing(P(id, 'radius'), rcol('chill'), e);
          const d = hit(e, P(id, 'dmg') + P(id, 'perX2') * rk('X2'), id, { elem: 'ice', big: 1 });
          const others = around(P(id, 'radius'), e).filter(o => o !== e);
          let chain = 0;
          for (const o of others) {
            if (o.frozen > 0) { o.frozen = 0; chain++; fxRing(1.1, rcol('chill'), o); hit(o, (P(id, 'dmg') + P(id, 'perX2') * rk('X2')) * P(id, 'chainPct') / 100, id, { elem: 'ice', big: 1 }); }
            else { hit(o, P(id, 'shard'), id, { elem: 'ice' }); addChill(o, P(id, 'chill')); }
          }
          logC(`${nm(id)}: ทุบตัวแข็ง → ${fmt(d)} · สะเก็ดโดน ${others.length} ตัว${chain ? ` (ตัวแข็งแตกตาม ${chain})` : ''}`, 'chill');
        } },
      X6: { p: { per: [4, 'ศัตรูหนาวตีเรา ลดดาเมจ % ต่อแรงก์'] } },
      X7: { act: 1, p: { cd: [15, 'คูลดาวน์ (วิ)'], dur: [5, 'นาน (วิ)'], chill: [1, 'หนาวต่อวิ'], dmg: [30, 'ดาเมจต่อวิ (% ATK)'], shatter: [200, 'ตัวแข็งแตกเอง (% ATK)'], radius: [3, 'รัศมี'] },
        use(id) {
          addObj({ shape: 'circle', follow: 1, x: S.pl.x, y: S.pl.y, r: P(id, 'radius'), col: rcol('chill'), t: P(id, 'dur'), every: 1, icon: '🌨️',
            pulse(o) {
              for (const e of around(o.r)) {
                if (e.frozen > 0) { e.frozen = 0; const d = hit(e, P(id, 'shatter'), id, { elem: 'ice', big: 1 }); logC(`${nm(id)}: ตัวแข็งในพายุแตกเอง → ${fmt(d)}`, 'chill'); }
                else { hit(e, P(id, 'dmg'), id, { elem: 'ice' }); addChill(e, P(id, 'chill')); }
              }
            } });
        } },
      X8: { act: 1, p: { cd: [45, 'คูลดาวน์ (วิ)'], dur: [3, 'แช่แข็ง (วิ)'], dmg: [250, 'แตกพร้อมกัน (% ATK)'], steam: [2, 'มีความร้อนด้วย (ไอน้ำ) คูณ'] },
        use(id) {
          const es = alive(); if (!es.length) return 'ไม่มีศัตรู';
          for (const e of es) { delete e.st.chill; e.frozen = P(id, 'dur') + .05; e.wind = 0; }
          logC(`${nm(id)}: แช่แข็งทั้งจอ ${es.length} ตัว ${P(id, 'dur')} วิ`, 'chill');
          later(P(id, 'dur'), () => {
            let tot = 0, steam = 0;
            for (const e of alive()) {
              let m = 1; if (H(e) > 0) { m = reaction(e, 'steam', P(id, 'steam')); clearSt(e, 'heat'); steam++; }
              e.frozen = 0; fxRing(1.3, rcol('chill'), e); tot += hit(e, P(id, 'dmg') * m, id, { elem: 'ice', big: 1, noShatter: 1 });
            }
            logC(`${nm(id)}: แตกพร้อมกัน → ${fmt(tot)}${steam ? ` (ไอน้ำ ${steam} ตัว ×${fmt1(P(id, 'steam') * capMult())})` : ''}`, 'chill');
          });
        } },
    },
    init(p) { Object.assign(p, { charge: 0, lastElem: '', eclipse: 0, eclAcc: 0, zeus: 0 }); },
    cdMult: () => Math.max(0, 1 - P('X4', 'cdr') * rk('X4') / 100),
    third(es) {
      const k = S.pl.lastElem;
      if (k === 'fire') for (const e of es) addHeat(e, 1);
      else if (k === 'ice') for (const e of es) addChill(e, 1);
      else if (k === 'bolt') addCharge(1);
      if (k) pop(({ fire: '+ความร้อน 1', ice: '+หนาว 1', bolt: '+ประจุ 1' })[k]);
    },
    afterCast(id) {
      const el = elemOf(id); if (el) S.pl.lastElem = el;
      if (!fireCast(id)) return;
      if (rk('M3') && Math.random() * 100 < P('M3', 'chance') * rk('M3')) addCharge(1, nm('M3'));
      if (S.pl.zeus > 0) later(.15, freeBolt);
    },
    mod(e, amt, o) {
      if (e.frozen > 0 && !o.noShatter && (o.elem === 'fire' || o.elem === 'bolt')) {
        e.frozen = 0;
        const m = reaction(e, o.elem === 'fire' ? 'steam' : 'shock', P('_res', 'shatter'));
        logC(`${o.elem === 'fire' ? 'ไอน้ำ' : 'ช็อตแข็ง'}: ${nm(o.src)} โดนตัวแข็ง → ×${fmt1(m)}`, o.elem === 'fire' ? 'heat' : 'charge');
        return amt * m;
      }
      return amt;
    },
    onKill(e) {
      if (rk('L4') && H(e) >= P('L4', 'need')) {
        addCharge(P('L4', 'charge'), `${nm('L4')}: ศัตรูร้อน ${H(e)} ชั้นล้ม`);
        for (let i = 0; i < 3; i++) arWisp(e, S.pl, rcol('charge'), 'L4', 'mote');
      }
    },
    hurt(a, src) {
      if (src && CH(src) > 0 && rk('X6')) { const r = P('X6', 'per') * rk('X6'); return { a: a * (1 - r / 100), note: `ลด ${r}%` }; }
      return { a, note: '' };
    },
    slow: e => Math.max(.1, 1 - CH(e) * P('_res', 'chillSlow') / 100),
    tick(dt, half) {
      const p = S.pl;
      if (p.zeus > 0) { p.zeus -= dt; p.charge = chargeMax(); }
      for (const e of alive()) {
        const h = e.st.heat;
        if (h) {
          if (half) hit(e, h.n * heatPct() * .5, 'dot:heat', { dot: 1, elem: 'fire', noShatter: 1 });
          if (p.eclipse <= 0 && (h.t -= dt) <= 0) delete e.st.heat;
        }
        const c = e.st.chill; if (c && (c.t -= dt) <= 0) delete e.st.chill;
      }
      if (p.eclipse > 0) {
        p.eclipse -= dt; p.eclAcc += dt;
        if (p.eclAcc >= 1) {
          p.eclAcc -= 1; const per = (P('L5', 'per') + P('L5', 'perL2') * rk('L2')) * P('L8', 'pct') / 100;
          for (const e of alive()) if (H(e)) explodeHeat(e, 'L8', per, true);
        }
      }
    },
    onDeath(p) { Object.assign(p, { charge: 0, eclipse: 0, zeus: 0 }); },
    blocked(id) { if (id === 'X5' && !alive().some(e => e.frozen > 0)) return 1; },
    tags(e) {
      const out = [];
      if (H(e)) out.push({ txt: `${ricon('heat', '🔥')}${H(e)}`, col: rcol('heat'), frac: S.pl.eclipse > 0 ? 1 : e.st.heat.t / P('_res', 'heatT') });
      if (CH(e)) out.push({ txt: `${ricon('chill', '❄️')}${CH(e)}/${P('_res', 'chillMax')}`, col: rcol('chill'), frac: CH(e) / P('_res', 'chillMax') });
      if (e.frozen > 0) out.push({ txt: `🧊 แข็ง ${fmt1(e.frozen)}`, col: '#bfe4ff' });
      return out;
    },
    hud() {
      const p = S.pl, L = [[`${ricon('charge', '⚡')} ประจุ ${p.charge} / ${chargeMax()}${p.zeus > 0 ? `  (เทพอัสนี ${fmt1(p.zeus)} วิ)` : ''}`, rcol('charge')]];
      if (p.lastElem) L.push([`ธาตุล่าสุด: ${({ fire: 'ไฟ', ice: 'น้ำแข็ง', bolt: 'สายฟ้า' })[p.lastElem]} (ตีครั้งที่ 3 ติดธาตุนี้)`, '#cfd8d0']);
      if (p.eclipse > 0) L.push([`สุริยะคราส ${fmt1(p.eclipse)} วิ`, rcol('heat')]);
      return L;
    },
    drawPlayer(g) {
      const p = S.pl;
      if (p.zeus > 0) g.loop('orb', p.x, p.y, 1.3, rcol('charge'), .5);
      if (p.eclipse > 0 && !g.loop('sun', p.x, p.y, p.r + .45)) g.circle(p.x, p.y, p.r + .5, null, rcol('heat'), 3);
      g.pips(p.charge, chargeMax(), rcol('charge'));
    },
  };
}

// ---------------------------------- gunslinger ----------------------------------
{
  const M = e => stN(e, 'mark');
  const markMax = () => P('_res', 'markMax');
  const addMark = (e, n) => addSt(e, 'mark', n, markMax(), P('_res', 'markT'));
  const devs = () => S.obj.filter(o => o.dev && !o.gone);
  const lifeMult = () => 1 + P('X4', 'life') * rk('X4') / 100;
  const devMult = () => 1 + P('X2', 'per') * rk('X2') / 100;
  function addBarrel(v) {
    const p = S.pl; if (p.storm > 0) return;
    p.barrel = Math.max(0, p.barrel + v); if (v > 0) p.lastHeat = S.t;
    if (p.barrel >= 100) {
      if (rk('M5')) { // ระบายร้อน: no lock, a heat wave instead
        p.barrel = 0; const pct = P('M5', 'dmg') + P('M5', 'per') * rk('M5');
        fxRing(P('M5', 'radius'), rcol('barrel')); let tot = 0;
        for (const e of around(P('M5', 'radius'))) tot += hit(e, pct, 'M5');
        logC(`${nm('M5')}: ร้อนเกิน → คลื่นร้อน ${pct}% → ${fmt(tot)} ลำกล้องเหลือ 0`, 'barrel');
      } else { p.barrel = 100; p.over = P('_res', 'overT'); say('ร้อนเกิน!', '#ff8a4a'); logC(`ลำกล้องร้อนเกิน → ใช้สกิลยิงรัวไม่ได้ ${P('_res', 'overT')} วิ`, 'barrel'); }
    }
  }
  // ตำนานมือปืน: three skills in a row that use different lines' resources → next skill has no cooldown
  function capTrack(id) {
    if (!rk('CAP')) return;
    const k = byId(id)?.uses[0]; if (!k) return;
    const s = S.pl.capSeq; s.push(k); if (s.length > 3) s.shift();
    if (s.length === 3 && new Set(s).size === 3) {
      S.pl.free = true; s.length = 0; say('ตำนานมือปืน!', '#f3cf7a');
      logC(`${nm('CAP')}: ใช้ของสะสม 3 สายติดกัน → สกิลถัดไปไม่มีคูลดาวน์`, null);
    }
  }
  function placeMine(x, y, src, mini) {
    if (devs().length >= P('_res', 'devMax')) { const old = devs()[0]; old.gone = true; }
    return addObj({ dev: 1, shape: 'circle', x: clampX(x), y: clampY(y), r: mini ? .3 : .4, col: rcol('device'), icon: mini ? '·' : '⚠️',
      t: (mini ? 8 : P('X1', 'life')) * lifeMult(), mini, src, arm: .4,
      move(o, dt) { o.arm -= dt; if (o.arm <= 0 && alive().some(e => dist(e, o) - e.r <= .7)) boom(o); } });
  }
  // a placed device explodes: damage, shards (สะเก็ด), barrel heat (ช่างกล), fire (ดินปืนเข้ม), chain to other devices
  function boom(o, extraMult = 1, why) {
    if (o.gone) return 0; o.gone = true;
    const R = o.turret ? P('X5', 'boomR') : o.mini ? P('X6', 'radius') : P('X1', 'radius');
    const pct = (o.turret ? P('X5', 'boom') : o.mini ? P('X6', 'dmg') : P('X1', 'dmg')) * devMult() * extraMult;
    withSkill(o.sk || o.src, () => fxRing(R, rcol('device'), o)); let tot = 0;
    const fire = rk('X2') && S.pl.barrel >= P('X2', 'heat');
    for (const e of around(R, o)) { tot += hit(e, pct, why || o.src, {}); if (fire) addSt(e, 'burn', 1, 1, 3); }
    if (rk('X4')) addBarrel(P('X4', 'barrel'));
    if (!o.mini && rk('X6')) for (let i = 0; i < rk('X6'); i++) { const a = Math.random() * Math.PI * 2; placeMine(o.x + Math.cos(a) * 1.2, o.y + Math.sin(a) * 1.2, 'X6', true); }
    return tot;
  }
  function shoot(e, pct, src, o = {}) { // one bullet from the player
    if (!e) return 0; withSkill(src, () => fxLine(S.pl, e, o.col || '#ffe9a0', 2));
    const d = hit(e, pct, src, o);
    if (S.pl.barrel >= P('M4', 'fire') && S.pl.stormT > 0) addSt(e, 'burn', 1, 1, 3);
    return d;
  }
  AR_DEFS.gun = {
    order: ['L1', 'L3', 'L5', 'L7', 'M1', 'M2', 'M4', 'X1', 'X3', 'X5', 'X7', 'L8', 'M6', 'X8'],
    _res: {
      name: 'ของสะสม', p: {
        markMax: [5, 'เป้าล็อก: ชั้นสูงสุด'], markT: [8, 'เป้าล็อก: อยู่ได้ (วิ)'],
        barrelSpd: [1, 'ลำกล้อง: ความเร็วตี +% ทุก 5'], overT: [2, 'ลำกล้อง: ร้อนเกินล็อก (วิ)'],
        cool: [15, 'ลำกล้อง: เย็นลงต่อวิ'], coolIdle: [1.5, 'ลำกล้อง: ไม่ร้อนเพิ่มกี่วิเริ่มเย็น'],
        crit: [10, 'คริพื้นฐาน %'], critDmg: [150, 'ดาเมจคริ %'], burn: [10, 'ติดไฟ: % ATK ต่อวิ'],
        devMax: [12, 'ของที่วาง: สูงสุด (ชิ้น)'],
      },
    },
    basic: { ranged: true, half: 22 },
    sk: {
      R: { p: { dmg: [100, 'ยิงธรรมดา % ATK'], per: [4, 'ยิงธรรมดา +% ต่อแรงก์'], spd: [0.55, 'ยิงทุก (วิ)'], range: [8, 'ระยะยิง'], barrel: [10, 'นัดที่ 3: ลำกล้อง +'] } },
      CAP: { p: {} },
      L1: { act: 1, p: { cd: [3, 'คูลดาวน์ (วิ)'], dmg: [110, 'ดาเมจ (% ATK)'], pierce: [2, 'ทะลุ (ตัว)'], mark: [1, 'เป้าล็อก'], range: [9, 'ระยะ'] },
        use(id) {
          const es = ray(S.pl.face, P(id, 'range'), .7).slice(0, 1 + P(id, 'pierce'));
          fxLine(S.pl, { x: S.pl.x + Math.cos(S.pl.face) * P(id, 'range'), y: S.pl.y + Math.sin(S.pl.face) * P(id, 'range') }, rcol('mark'), 3);
          for (const e of es) { hit(e, P(id, 'dmg'), id); addMark(e, P(id, 'mark')); }
        } },
      L2: { p: { per: [1, 'คริใส่เป้าล็อก +% ต่อชั้น ต่อแรงก์'] } },
      L3: { act: 1, p: { cd: [6, 'คูลดาวน์ (วิ)'], range: [10, 'ระยะ'] },
        use(id) {
          const e = nearCursor(2) || nearest(cone(P(id, 'range'), 30)); if (!e) return 'ไม่มีเป้า (ชี้เมาส์ใกล้ศัตรู)';
          addMark(e, markMax()); fxLine(S.pl, e, rcol('mark'), 2); fxRing(1, rcol('mark'), e);
          logC(`${nm(id)}: เป้าล็อกเต็ม ${markMax()} ชั้น`, 'mark');
        } },
      L4: { p: { barrel: [5, 'คริใส่เป้าล็อก → ลำกล้อง +'], critDmg: [4, 'ดาเมจคริ +% ต่อแรงก์'] } },
      L5: { act: 1, p: { cd: [6, 'คูลดาวน์ (วิ)'], dmg: [250, 'ดาเมจ (% ATK)'], per: [50, '+% ต่อชั้นเป้าล็อก'], perL2: [5, '+% ต่อแรงก์สายตาเหยี่ยว'], sure: [3, 'ชั้นขึ้นไปคริแน่นอน'], range: [10, 'ระยะ'] },
        use(id) {
          const e = nearCursor(2, x => M(x) > 0) || nearest(around(P(id, 'range')).filter(x => M(x) > 0 && inCone(x, P(id, 'range'), 40))) || ray(S.pl.face, P(id, 'range'), 1)[0];
          if (!e) return 'ไม่มีเป้า';
          const n = clearSt(e, 'mark'), per = P(id, 'per') + P(id, 'perL2') * rk('L2');
          const d = shoot(e, P(id, 'dmg') * (1 + per * n / 100), id, { crit: n >= P(id, 'sure') ? 1 : 0, big: 1, col: rcol('mark'), marks: n });
          if (n) logC(`${nm(id)}: ใช้เป้าล็อก ${n} ชั้น × ${per}%${n >= P(id, 'sure') ? ' คริแน่นอน' : ''} → ${fmt(d)}`, 'mark');
        } },
      L6: { p: { pct: [50, 'ย้ายเป้าล็อก %'], per: [15, '+% ต่อแรงก์'] } },
      L7: { act: 1, p: { cd: [12, 'คูลดาวน์ (วิ)'], time: [1.5, 'เล็งได้ถึง (วิ)'], every: [0.3, 'ติดเป้าล็อกทุก (วิ)'], dmg: [400, 'ดาเมจ (% ATK)'], per: [60, '+% ต่อชั้นเป้าล็อก'], range: [12, 'ระยะ'] },
        use(id) {
          const e = nearCursor(2) || ray(S.pl.face, P(id, 'range'), 1)[0]; if (!e) return 'ไม่มีเป้า (ชี้เมาส์ใกล้ศัตรู)';
          const steps = Math.floor(P(id, 'time') / P(id, 'every'));
          S.pl.aimT = P(id, 'time'); S.pl.aimAt = e;
          for (let i = 1; i <= steps; i++) later(i * P(id, 'every'), () => { if (!e.dead) { addMark(e, 1); fxRing(.6, rcol('mark'), e); } });
          later(P(id, 'time') + .02, () => {
            if (e.dead) return; const n = clearSt(e, 'mark');
            const d = shoot(e, P(id, 'dmg') * (1 + P(id, 'per') * n / 100), id, { big: 1, col: rcol('mark'), marks: n });
            logC(`${nm(id)}: เล็ง ${P(id, 'time')} วิ ใช้เป้าล็อก ${n} ชั้น → ${fmt(d)}`, 'mark');
          });
        } },
      L8: { act: 1, p: { cd: [40, 'คูลดาวน์ (วิ)'], dmg: [450, 'ดาเมจ (% ATK)'], per: [25, '+% ต่อชั้นเป้าล็อกรวม'], width: [1.4, 'ความกว้าง'] },
        use(id) {
          const es = ray(S.pl.face, 40, P(id, 'width')), N = es.reduce((s, e) => s + M(e), 0);
          fxLine(S.pl, { x: S.pl.x + Math.cos(S.pl.face) * 40, y: S.pl.y + Math.sin(S.pl.face) * 40 }, rcol('mark'), 12);
          let tot = 0; for (const e of es) { clearSt(e, 'mark'); tot += hit(e, P(id, 'dmg') * (1 + P(id, 'per') * N / 100), id, { big: 1 }); }
          logC(`${nm(id)}: โดน ${es.length} ตัว เป้าล็อกรวม ${N} ชั้น × ${P(id, 'per')}% → ${fmt(tot)}`, 'mark');
        } },
      M1: { act: 1, p: { cd: [5, 'คูลดาวน์ (วิ)'], n: [6, 'จำนวนนัด'], dmg: [40, 'ดาเมจต่อนัด (% ATK)'], barrel: [15, 'ลำกล้อง + (รวม)'], range: [8, 'ระยะ'], pierce: [2, 'กระสุนทะลุ (ตัว)'] },
        use(id) {   // farming: every bullet runs through the line of enemies
          const n = P(id, 'n');
          for (let i = 0; i < n; i++) later(i * .1, () => {
            const a = S.pl.face + (Math.random() - .5) * .12;
            let es = ray(a, P(id, 'range'), 1).slice(0, 1 + P(id, 'pierce'));
            if (!es.length) { const e = nearest(cone(P(id, 'range'), 25)); es = e ? [e] : []; }
            if (es.length) { fxLine(S.pl, es[es.length - 1], '#ffe9a0', 2); for (const e of es) { hit(e, P(id, 'dmg'), id); if (S.pl.barrel >= P('M4', 'fire') && S.pl.stormT > 0) addSt(e, 'burn', 1, 1, 3); } }
            addBarrel(P(id, 'barrel') / n);
          });
        } },
      M2: { act: 1, p: { cd: [6, 'คูลดาวน์ (วิ)'], base: [5, 'กระสุนพื้นฐาน'], per: [20, 'กระสุน +1 ทุกลำกล้อง'], spread: [50, 'กว้าง (องศา)'], dmg: [50, 'ดาเมจต่อนัด (% ATK)'], range: [6, 'ระยะ'] },
        use(id) {
          const n = P(id, 'base') + Math.floor(S.pl.barrel / P(id, 'per')), sp = P(id, 'spread') * Math.PI / 180;
          for (let i = 0; i < n; i++) {
            const a = S.pl.face - sp / 2 + sp * (n > 1 ? i / (n - 1) : .5), e = ray(a, P(id, 'range'), .4)[0];
            if (e) shoot(e, P(id, 'dmg'), id); else fxLine(S.pl, { x: S.pl.x + Math.cos(a) * P(id, 'range'), y: S.pl.y + Math.sin(a) * P(id, 'range') }, '#ffe9a0', 1.5);
          }
          if (n > P(id, 'base')) logC(`${nm(id)}: ลำกล้อง ${fmt(S.pl.barrel)} → กระสุน ${n} นัด`, 'barrel');
        } },
      M3: { p: { per: [20, 'ความเร็วจากลำกล้อง +% ต่อแรงก์'] } },
      M4: { act: 1, p: { cd: [14, 'คูลดาวน์ (วิ)'], dur: [3, 'นาน (วิ)'], every: [0.15, 'ยิงทุก (วิ)'], dmg: [30, 'ดาเมจต่อนัด (% ATK)'], barrel: [10, 'ลำกล้อง + ต่อวิ'], fire: [60, 'ลำกล้องเท่านี้ขึ้นไป กระสุนติดไฟ'], radius: [5, 'รัศมี'] },
        use(id) { S.pl.stormT = P(id, 'dur'); S.pl.stormAcc = 0; } },
      M5: { p: { dmg: [50, 'คลื่นร้อน (% ATK)'], per: [25, '+% ต่อแรงก์'], radius: [3, 'รัศมี'] } },
      M6: { act: 1, p: { cd: [40, 'คูลดาวน์ (วิ)'], dur: [6, 'นาน (วิ)'], every: [0.1, 'ยิงทุก (วิ)'], dmg: [45, 'ดาเมจต่อนัด (% ATK)'], end: [250, 'ระเบิดตอนจบ (% ATK)'], radius: [3, 'รัศมีระเบิด'],
        targets: [3, 'ยิงพร้อมกันกี่ตัวต่อรอบ'], range: [9, 'ระยะยิง'] },
        use(id) { S.pl.barrel = 100; S.pl.over = 0; S.pl.storm = P(id, 'dur'); S.pl.storm2 = 0; logC(`${nm(id)}: ${P(id, 'dur')} วิ ลำกล้องค้าง 100 ยิงไม่หยุด`, 'barrel'); } },
      X1: { act: 1, p: { cd: [8, 'คูลดาวน์ (วิ)'], n: [3, 'จำนวน'], dmg: [120, 'ระเบิด (% ATK)'], radius: [1.8, 'รัศมีระเบิด'], life: [20, 'อยู่ได้ (วิ)'] },
        use(id) {
          const n = P(id, 'n'), f = S.pl.face;
          for (let i = 0; i < n; i++) { const a = f + (i - (n - 1) / 2) * .7; placeMine(S.pl.x + Math.cos(a) * 1.6, S.pl.y + Math.sin(a) * 1.6, id); }
        } },
      X2: { p: { per: [6, 'ระเบิดแรง +% ต่อแรงก์'], heat: [50, 'ลำกล้องเท่านี้ขึ้นไป ระเบิดติดไฟ'] } },
      X3: { act: 1, p: { cd: [5, 'คูลดาวน์ (วิ)'], dmg: [100, 'ดาเมจ (% ATK)'], radius: [2, 'รัศมี'], range: [8, 'ระยะขว้าง'] },
        use(id) {
          const at = aim(P(id, 'range')); fxLine(S.pl, at, rcol('device'), 2); fxRing(P(id, 'radius'), rcol('device'), at);
          for (const e of around(P(id, 'radius'), at)) hit(e, P(id, 'dmg'), id);
          const chain = devs().filter(o => dist(o, at) <= P(id, 'radius') + .3);
          let k = 0; const go = list => { for (const o of list) { if (o.gone) continue; k++; later(.08 * k, () => { const near = devs().filter(x => x !== o && dist(x, o) <= 2.2); boom(o); go(near); }); } };
          go(chain);
          if (chain.length) logC(`${nm(id)}: โดนของที่วาง → จุดระเบิดต่อเป็นลูกโซ่`, 'device');
        } },
      X4: { p: { barrel: [5, 'ของระเบิด → ลำกล้อง +'], life: [10, 'อยู่นานขึ้น % ต่อแรงก์'] } },
      X5: { act: 1, p: { cd: [15, 'คูลดาวน์ (วิ)'], dur: [8, 'อยู่ได้ (วิ)'], every: [0.4, 'ยิงทุก (วิ)'], dmg: [35, 'ดาเมจต่อนัด (% ATK)'], range: [7, 'ระยะ'], boom: [150, 'ถ้าถูกจุดระเบิด (% ATK)'], boomR: [2.2, 'รัศมีระเบิด'],
        splashR: [1.3, 'กระสุนแตกโดนตัวรอบเป้า (รัศมี)'] },
        use(id) {
          addObj({ dev: 1, turret: 1, shape: 'circle', x: S.pl.x, y: S.pl.y, r: .45, col: rcol('device'), icon: '🗼', t: P(id, 'dur') * lifeMult(), every: P(id, 'every'), src: id,
            pulse(o) {
              const es = around(P(id, 'range'), o), e = nearest(es.filter(x => M(x) > 0), o) || nearest(es, o);
              if (e) { fxLine(o, e, rcol('device'), 2); for (const x of around(P(id, 'splashR'), e)) hit(x, P(id, 'dmg'), id); }
            } });
        } },
      X6: { p: { dmg: [60, 'กับระเบิดเล็ก (% ATK)'], radius: [1.2, 'รัศมีกับระเบิดเล็ก'] } },
      X7: { act: 1, p: { cd: [10, 'คูลดาวน์ (วิ)'], per: [20, '+% ต่อชิ้น'], perX2: [5, '+% ต่อแรงก์ดินปืนเข้ม'] },
        use(id) {
          const list = devs(); if (!list.length) return 'ไม่มีของที่วาง';
          const pct = P(id, 'per') + P(id, 'perX2') * rk('X2'), m = 1 + pct * list.length / 100;
          let tot = 0; for (const o of list) tot += boom(o, m, id);
          logC(`${nm(id)}: จุด ${list.length} ชิ้นพร้อมกัน × ${fmt1(m)} → ${fmt(tot)}`, 'device');
        } },
      X8: { act: 1, p: { cd: [40, 'คูลดาวน์ (วิ)'], dmg: [250, 'จรวด (% ATK)'], radius: [2.5, 'รัศมี'] },
        use(id) {
          const list = devs(); if (!list.length) return 'ไม่มีของที่วาง';
          logC(`${nm(id)}: จรวดตกใส่ของที่วาง ${list.length} ชิ้น แล้ววางกับระเบิดใหม่`, 'device');
          list.forEach((o, i) => later(.1 + i * .08, () => {
            fxLine({ x: o.x + 2, y: o.y - 6 }, o, '#ff9a5a', 5); fxRing(P(id, 'radius'), '#ff9a5a', o);
            for (const e of around(P(id, 'radius'), o)) hit(e, P(id, 'dmg') * devMult(), id, { big: 1 });
            boom(o); placeMine(o.x, o.y, 'X1');
          }));
        } },
    },
    init(p) { Object.assign(p, { barrel: 0, over: 0, lastHeat: -9, capSeq: [], free: false, storm: 0, storm2: 0, stormT: 0, stormAcc: 0, aimT: 0, aimAt: null }); },
    atkSpd: () => 1 + Math.floor(S.pl.barrel / 5) * P('_res', 'barrelSpd') / 100 * (1 + P('M3', 'per') * rk('M3') / 100),
    critChance: e => P('_res', 'crit') + (M(e) ? P('L2', 'per') * rk('L2') * M(e) : 0),
    critDmg: () => P('_res', 'critDmg') + P('L4', 'critDmg') * rk('L4'),
    third(es) {
      const got = [];
      if (rk('L1')) { for (const e of es) addMark(e, 1); got.push('เป้าล็อก +1'); }
      if (rk('M1')) { addBarrel(P('R', 'barrel')); got.push(`ลำกล้อง +${P('R', 'barrel')}`); }
      if (rk('X1')) { placeMine(S.pl.x, S.pl.y, 'X1'); got.push('กับระเบิด 1'); }
      if (got.length) pop(got.join(' · '));
    },
    onHit(e, amt, o, crit) {
      if (crit && !o.dot && M(e) && rk('L4')) addBarrel(P('L4', 'barrel'));
    },
    onKill(e, o) {
      if (o.src === 'L5' && rk('L6') && o.marks) {
        const n = Math.round(o.marks * (P('L6', 'pct') + P('L6', 'per') * rk('L6')) / 100), t = nearest(alive().filter(x => x !== e), e);
        if (t && n) { addMark(t, n); fxLine(e, t, rcol('mark'), 3); logC(`${nm('L6')}: ยิงหัวฆ่าได้ → เป้าล็อก ${n} ชั้นย้ายไปตัวถัดไป`, 'mark'); }
      }
    },
    beforeCast(id) {
      const p = S.pl;
      if (p.free) { p.free = false; return 'free'; }
    },
    afterCast(id) { capTrack(id); },
    blocked(id) {
      const p = S.pl;
      if (p.over > 0 && ['M1', 'M2', 'M4'].includes(id)) return 'ลำกล้องร้อนเกิน';
      if ((id === 'X7' || id === 'X8') && !devs().length) return 1;
    },
    tick(dt, half) {
      const p = S.pl;
      if (p.over > 0 && (p.over -= dt) <= 0) { p.over = 0; p.barrel = 0; }
      if (p.storm <= 0 && p.over <= 0 && S.t - p.lastHeat > P('_res', 'coolIdle')) p.barrel = Math.max(0, p.barrel - P('_res', 'cool') * dt);
      p.aimT = Math.max(0, p.aimT - dt);
      for (const e of alive()) {
        const m = e.st.mark; if (m && (m.t -= dt) <= 0) delete e.st.mark;
        const b = e.st.burn; if (b) { if (half) hit(e, P('_res', 'burn') * .5, 'burn', { dot: 1 }); if ((b.t -= dt) <= 0) delete e.st.burn; }
      }
      if (p.dead) return;
      if (p.stormT > 0) { // พายุกระสุน
        p.stormT -= dt; p.stormAcc += dt; addBarrel(P('M4', 'barrel') * dt);
        while (p.stormAcc >= P('M4', 'every')) { p.stormAcc -= P('M4', 'every'); const es = around(P('M4', 'radius')); if (es.length) shoot(es[Math.floor(Math.random() * es.length)], P('M4', 'dmg'), 'M4'); }
      }
      if (p.storm > 0) { // ห่ากระสุน
        p.barrel = 100; p.storm -= dt; p.storm2 += dt;
        while (p.storm2 >= P('M6', 'every')) {
          p.storm2 -= P('M6', 'every');
          const es = around(P('M6', 'range')).sort(() => Math.random() - .5).slice(0, P('M6', 'targets'));
          for (const e of es) shoot(e, P('M6', 'dmg'), 'M6');
        }
        if (p.storm <= 0) {
          p.storm = 0; p.barrel = 50; fxRing(P('M6', 'radius'), rcol('barrel'));
          let tot = 0; for (const e of around(P('M6', 'radius'))) tot += hit(e, P('M6', 'end'), 'M6', { big: 1 });
          logC(`${nm('M6')}: จบแล้วระเบิดรอบตัว → ${fmt(tot)}`, 'barrel');
        }
      }
    },
    onDeath(p) { Object.assign(p, { barrel: 0, over: 0, storm: 0, stormT: 0 }); },
    tags(e) {
      const out = [];
      if (M(e)) out.push({ txt: `${ricon('mark', '🎯')}${M(e)}`, col: rcol('mark'), frac: e.st.mark.t / P('_res', 'markT') });
      if (e.st.burn) out.push({ txt: '🔥', col: '#ff9a4a' });
      return out;
    },
    hud() {
      const p = S.pl, L = [[`${ricon('barrel', '🌡️')} ลำกล้อง ${fmt(p.barrel)} / 100  (ยิงเร็ว +${fmt1((this.atkSpd() - 1) * 100)}%)${p.over > 0 ? `  ร้อนเกิน ${fmt1(p.over)} วิ` : ''}`, rcol('barrel')],
        [`${ricon('device', '🔧')} ของที่วาง ${devs().length} ชิ้น`, rcol('device')],
        [`คริ ${P('_res', 'crit')}% · ดาเมจคริ ${this.critDmg()}%`, '#cfd8d0']];
      if (rk('CAP')) L.push([`${nm('CAP')}: ${p.free ? 'สกิลถัดไปไม่มีคูลดาวน์!' : p.capSeq.map(k => ricon(k, k)).join(' → ') || '—'}`, '#f3cf7a']);
      return L;
    },
    drawPlayer(g) {
      const p = S.pl;
      g.bar(p.x, p.y + p.r + .25 + 12 / g.sc, 1.3, p.barrel / 100, p.over > 0 ? '#ff5a3a' : rcol('barrel'));
      if (p.aimT > 0 && p.aimAt && !p.aimAt.dead) g.line(p, p.aimAt, hexA(rcol('mark'), .6), 1.5);
      if ((p.stormT > 0 || p.storm > 0) && !g.loop('spin', p.x, p.y, p.r + .9, rcol('barrel'), .8)) g.circle(p.x, p.y, p.r + .5, null, rcol('barrel'), 2);
    },
  };
}

// ======================================================================================
// core: setup, damage, actions
// ======================================================================================
function arenaInit() {
  D.arena ||= {};
  D.arena.p ||= {};
  for (const [k, v] of Object.entries({ all: false, dummies: true, boss: true, mobs: false })) if (D.arena[k] === undefined) D.arena[k] = v;
}
function newPlayer() {
  const p = { x: AW / 2, y: AH - 3, r: .45, face: -Math.PI / 2, hp: 0, inv: 0, basicCd: 0, combo: 0, lastBasic: -9, lastAttack: -9, lastHurt: -9,
    dash: null, dashCd: 0, dead: 0, say: null };
  C()?.init?.(p); p.hp = maxHp();
  return p;
}
function arenaReset() {
  S = { cls: D.cls, t: 0, pl: null, en: [], fx: [], obj: [], cd: {}, gcd: 0, q: [], log: [], keys: {}, mouse: { x: AW / 2, y: 2, down: false },
    moveTo: null, meter: { rows: {}, first: 0, last: -99, total: 0 }, halfAcc: 0 };
  S.pl = newPlayer();
  arenaSpawn();
}
function arenaSpawn() {
  S.en = []; S.obj = [];
  const dummy = (x, y) => ({ kind: 'dummy', name: 'หุ่นไม้', x, y, hx: x, hy: y, r: .55, max: P('_pl', 'dummyHp') });
  if (D.arena.dummies) [[8, 6.4], [10.5, 5.2], [13, 4.8], [15.5, 5.2], [18, 6.4]].forEach(([x, y]) => S.en.push(dummy(x, y)));
  if (D.arena.boss) S.en.push({ kind: 'boss', name: 'หุ่นบอส', x: 13, y: 2, hx: 13, hy: 2, r: 1.15, max: P('_pl', 'bossHp') });
  if (D.arena.mobs) for (let i = 0; i < P('_pl', 'mobN'); i++) S.en.push(newMob(i));
  for (const e of S.en) freshEnemy(e);
}
function freshEnemy(e) { return Object.assign(e, { hp: e.max, st: {}, stun: 0, frozen: 0, lastHit: -99, homeT: 0, dead: 0, wind: 0, atkCd: 1 + Math.random(), aggro: 0, wasIced: false, iceT: -9, kb: null }); }
function newMob(i) {
  const side = i % 4, x = [1.2, AW - 1.2, 4 + Math.random() * (AW - 8), 4 + Math.random() * (AW - 8)][side];
  const y = [3 + Math.random() * 9, 3 + Math.random() * 9, 1.2, AH - 1.2][side];
  return { kind: 'mob', name: 'มอน', x, y, hx: x, hy: y, r: .5, max: P('_pl', 'mobHp') };
}
// placed things (walls, storms, orbs, mines, turrets): { shape: 'circle'|'line', t, every?, pulse?(o), move?(o, dt), follow?, dev? }
function addObj(o) { o.acc = 0; o.sk ||= S.curSkill; o.tier = skTier(o.sk); S.obj.push(o); return o; }
function pullIn(es) {
  for (const e of es) {
    const a = Math.atan2(e.y - S.pl.y, e.x - S.pl.x), d = S.pl.r + e.r + .3;
    e.x = S.pl.x + Math.cos(a) * d; e.y = S.pl.y + Math.sin(a) * d; e.homeT = 3; e.aggro = 4;
  }
}

function hit(e, pct, src, o = {}) {
  if (!e || e.dead) return 0;
  o.src = src;
  let amt = o.flat ?? atk() * pct / 100, crit = false;
  if (!o.dot && !o.reflect) {
    const ch = o.crit ? 100 : (C().critChance?.(e) ?? 0);
    if (ch > 0 && Math.random() * 100 < ch) { crit = true; amt *= (C().critDmg?.(e) ?? 150) / 100; }
  }
  amt = Math.max(0, Math.round(C().mod && !o.echo ? C().mod(e, amt, o) : amt));
  e.hp -= amt; e.lastHit = S.t; e.aggro = 4;
  if (!o.dot) { e.flash = S.t; arSparks(e.x, e.y, srcCol(src), crit || o.big ? 14 : 7, crit || o.big ? 1.4 : 1); if (crit) { arShake(.06); arVfx('crit', e.x, e.y, .5, '#ff7ad9'); } }
  if (!o.dot && !o.reflect) { arKnock(e, crit || o.big); if (o.big || (crit && e.hp <= 0)) arPunch(e, o.big ? 1.2 : .8, srcCol(src)); }
  const m = S.meter;
  if (S.t - m.last > 5) { m.rows = {}; m.total = 0; m.first = S.t; }
  m.last = S.t; m.total += amt;
  const row = m.rows[src] ||= { dmg: 0, n: 0, crit: 0 }; row.dmg += amt; row.n++; if (crit) row.crit++;
  S.fx.push({ k: 'num', pop: !o.dot, x: e.x + (Math.random() - .5) * .6, y: e.y - e.r - .2, txt: fmt(amt) + (crit ? '!' : ''), ttl: o.dot ? .7 : 1, life: o.dot ? .7 : 1,
    col: o.dot ? '#ff9a7a' : crit ? '#ff7ad9' : o.big ? '#ffd75a' : '#fff', size: o.dot ? 12 : crit || o.big ? 20 : 15 });
  if (!o.dot && !o.reflect) S.pl.lastAttack = S.t;
  if (amt > 0 && !o.dot && !o.reflect && skTier(src) === 3) arEcho(e, amt, src);
  C().onHit?.(e, amt, o, crit);
  if (e.hp <= 0 && !e.dead) {
    C().onKill?.(e, o);
    if (e.kind === 'mob') { arGibs(e); e.dead = 3; e.st = {}; e.frozen = 0; fxRing(1, '#888', e); arSparks(e.x, e.y, '#e05a4a', 18, 1.3); }
    else { e.hp = e.max; e.st = {}; e.frozen = 0; S.fx.push({ k: 'num', x: e.x, y: e.y - e.r - .9, txt: 'ล้ม! (เลือดเต็มใหม่)', col: '#ff8a7a', size: 14, ttl: 1.4, life: 1.4 }); }
  }
  return amt;
}
function hurt(amount, src) {
  const p = S.pl; if (p.dead) return;
  if (p.inv > 0) { say('หลบ', '#9fe3ff'); return; }
  const r = C().hurt ? C().hurt(amount, src) : { a: amount, note: '' };
  p.hp -= r.a; p.lastHurt = S.t;
  S.fx.push({ k: 'num', x: p.x, y: p.y - .9, txt: `-${fmt(r.a)}${r.note ? ` (${r.note})` : ''}`, col: '#ff6a5a', size: 13, ttl: .9, life: .9 });
  if (p.hp <= 0) { p.hp = 0; p.dead = 2; logC('ตัวละครล้ม — ฟื้นใน 2 วิ', null); }
}
function startDash(tx, ty, dur, inv) {
  const p = S.pl; p.dash = { fx: p.x, fy: p.y, tx, ty, t: 0, dur }; p.inv = Math.max(p.inv, inv);
}
function doDash() {
  const p = S.pl; if (p.dead || p.dashCd > 0 || p.dash) return;
  // perfect dodge: a monster about to land its hit on us
  const pd = S.en.some(e => !e.dead && e.wind > 0 && e.wind <= .3 && dist(e, p) < 2.2);
  let dx = (S.keys.d ? 1 : 0) - (S.keys.a ? 1 : 0), dy = (S.keys.s ? 1 : 0) - (S.keys.w ? 1 : 0);
  if (!dx && !dy) { dx = Math.cos(p.face); dy = Math.sin(p.face); }
  const L = Math.hypot(dx, dy), D2 = P('_pl', 'dashDist');
  startDash(clampX(p.x + dx / L * D2), clampY(p.y + dy / L * D2), .18, .3);
  p.dashCd = P('_pl', 'dashCd') * (C().dashCdMult?.() ?? 1);
  if (pd) { say('Perfect Dodge!', '#9fe3ff'); C().perfectDodge?.(); }
}
function doBasic() {
  const r = arModRel(), p = S.pl;
  if (!r) return withSkill('R', doBasic0);
  // modular hero: the swing starts now, the hit and its effect come on the frame the weapon lets go (owner 2026-12-10)
  p.lastSwing = S.t; p.basicCd = r.delay + 1e-3;
  later(r.delay, () => {
    if (p.dead) return;
    withSkill('R', doBasic0);
    p.lastBasic = p.lastSwing = S.t - r.delay; p.basicCd = Math.max(0, p.basicCd - r.delay);
  });
}
function doBasic0() {
  const p = S.pl, b = C().basic;
  if (S.t - p.lastBasic > 1.5) p.combo = 0;
  p.combo++; p.lastBasic = S.t;
  p.basicCd = P('R', 'spd') / (C().atkSpd?.() ?? 1);
  const third = p.combo % 3 === 0, pct = P('R', 'dmg') * (1 + P('R', 'per') * rk('R') / 100);
  let es;
  if (D.cls === 'mage' && gdHas('mbolt')) return mageBolt(third, pct);   // Godot: cast circle -> bolt -> burst
  if (b.ranged) {
    const e = ray(p.face, P('R', 'range'), .9)[0] || nearest(cone(P('R', 'range'), b.half));
    es = e ? [e] : [];
    const end = e || { x: p.x + Math.cos(p.face) * P('R', 'range'), y: p.y + Math.sin(p.face) * P('R', 'range') };
    fxLine(p, end, third ? '#f3cf7a' : '#cfd8d0', third ? 3 : 1.5);
  } else {
    fxArc(P('R', 'range'), b.half, third ? '#f3cf7a' : '#cfd8d0');
    es = cone(P('R', 'range'), b.half);
  }
  for (const e of es) hit(e, pct, 'basic');
  if (third && rk('R') && es.length) C().third?.(es);
}
// mage basic attack drawn with the Godot sheets: the bolt flies (damage lands with it)
function mageBolt(third, pct) {
  const p = S.pl, R = P('R', 'range');
  const e = ray(p.face, R, .9)[0] || nearest(cone(R, C().basic.half));
  const c = Math.cos(p.face), s = Math.sin(p.face), hand = arHandPt(), ly = hand ? arLiftY(hand.lift) : 0;
  const from = hand ? { x: hand.x, y: p.y - ly } : { x: p.x + c * .55, y: p.y + s * .55 };
  const end = e ? { x: e.x, y: e.y - ly } : { x: p.x + c * R, y: p.y + s * R - ly };
  // build-up 0.1 s at the hand, then the bolt eases in (slow start, then fast), leaving rings on the way
  const L = Math.hypot(end.x - from.x, end.y - from.y), T = Math.max(.12, Math.min(.45, L / 16)), BU = .1;
  const col = third ? '#f3cf7a' : '#a98bff', ang = Math.atan2(end.y - from.y, end.x - from.x);
  arBook('mcast', from.x, from.y, third ? 1 : .8, col, { ang });
  later(BU, () => S.fx.push({ k: 'mbolt', x1: from.x, y1: from.y, x2: end.x, y2: end.y, col, ang, big: third ? 1.25 : 1, born: S.t, ring: S.t, ttl: T, life: T }));
  later(BU + T, () => {
    arBook('mpop', end.x, end.y, third ? 1.3 : 1, col, { ang });
    if (!e || e.dead) return;
    hit(e, pct, 'basic');
    if (third && rk('R')) C().third?.([e]);
  });
}
function skillReady(id) { return !S.pl.dead && rk(id) > 0 && !(S.cd[id] > 0); }
function useSkill(id, opts = {}) {
  const p = S.pl, def = C()?.sk[id];
  if (!def?.act || p.dead || !rk(id)) return;
  if (S.cd[id] > 0) return say('ยังไม่พร้อม', '#aaa');
  if (S.gcd > 0) return;
  const bl = C().blocked?.(id); if (typeof bl === 'string') return say(bl, '#ffb36a');
  const r = arModRel();
  if (r) {   // modular hero: swing now, cast on the release frame
    p.lastSwing = S.t; S.gcd = r.delay + .05;
    later(r.delay, () => { if (!p.dead && !(S.cd[id] > 0)) castSkill(id, r.delay); });
    return;
  }
  castSkill(id, 0);
}
function castSkill(id, late) {
  const p = S.pl, def = C().sk[id];
  (S.echoed ||= {})[id] = false;   // one tier-3 blast per cast
  p.lastSwing = S.t - late;
  const before = (S.castAt ||= {})[id]; S.castAt[id] = S.t;
  const why = withSkill(id, () => def.use(id));
  if (why !== undefined && why !== '') { S.castAt[id] = before; return say(why, '#ffb36a'); }
  const free = C().beforeCast?.(id) === 'free';
  S.cd[id] = free ? 0 : P(id, 'cd') * (C().cdMult?.(id) ?? 1); S.gcd = Math.max(0, .2 - late);
  if (/^(L8|M6|X8)$/.test(id)) arUlt(id);
  withSkill(id, () => arGrow(p.x, p.y, 1.4, true));
  S.fx.push({ k: 'num', x: p.x, y: p.y - 1.3, txt: nm(id) + (skTier(id) > 1 ? ' ' + '★'.repeat(skTier(id)) : '') + (free ? ' (ไม่มีคูลดาวน์)' : ''), col: '#f3cf7a', size: 13, ttl: .8, life: .8 });
  C().afterCast?.(id);
}
// small text over the player for routine gains (3rd basic hit) that would flood the combo log
function pop(txt) { S.fx.push({ k: 'num', x: S.pl.x, y: S.pl.y - 1.1, txt, col: '#d8f0c8', size: 12, ttl: .8, life: .8 }); }
function say(txt, col) { S.pl.say = { txt, col, t: 1 }; }
function logC(txt, k) {
  S.log.unshift({ txt, col: k ? rcol(k) : '#cfd8d0', t: S.t });
  if (S.log.length > 12) S.log.pop();
  arPanelT = 0;
}
// effects are looks only (nothing reads S.fx / S.parts for the fight), so their timings are free to tune
function fxArc(range, half, col) {
  const kind = skKind(S.curSkill), dir = Math.random() < .5 ? 1 : -1, p = S.pl, name = kind === 'claw' ? 'claw' : 'slash';
  const book = gdHas(name) && gdHas('smash');
  arGrow(p.x, p.y, range);
  const hand = arHandPt(), py = p.y - (hand ? arLiftY(hand.lift) : 0);   // modular hero: the slash at the blade's height
  S.fx.push({ k: 'arc', kind, x: p.x, y: py, a: p.face, r: range, half, col, dir, book, ttl: .3, life: .3 });
  if (book) {
    arBook(name, p.x, py, range, col, { arc: 1, ang: p.face, flip: dir < 0 });
    if (kind === 'cross' || kind === 'execute') arBook(name, p.x, py, range * .92, col, { arc: 1, ang: p.face, flip: dir > 0, delay: .07 });
    if (kind === 'smash') { arBook('smash', p.x + Math.cos(p.face) * range * .7, p.y + Math.sin(p.face) * range * .7, range * .65, col); arShake(.12); }
    return;
  }
  if (vfxOn()) for (let i = 0; i < 6; i++) {   // glints flung off the blade's edge
    const a = S.pl.face + (Math.random() * 2 - 1) * half * Math.PI / 180, d = range * rnd(.6, .95);
    arPart({ k: i % 2 ? 'star' : 'spark', x: S.pl.x + Math.cos(a) * d, y: S.pl.y + Math.sin(a) * d, vx: Math.cos(a) * 4, vy: Math.sin(a) * 4, drag: 4, life: rnd(.2, .4), w: i % 2 ? .2 : 2, col });
  }
}
const AR_PROJ = { shot: 1, rapid: 1, needles: 1, spread: 1, turret: 1, bulletstorm: 1, fireball: 1, orb: 1, bomb: 1, mines: 1 };
const AR_ICE = { freeze: 1, cage: 1, shatter: 1, needles: 1, blizzard: 1 };
function fxRing(r, col, at = S.pl) {
  const kind = skKind(S.curSkill);
  // a ring that a flying shot/fireball/grenade brings shows up when it lands
  const pr = S.fx.findLast?.(f => f.k === 'line' && f.T && f.born === S.t && Math.hypot(f.x2 - at.x, f.y2 - at.y) < .6);
  const delay = (pr ? pr.T : 0) + (kind === 'rain' && !pr ? .22 : 0), life = .5 + delay;
  const sheet = gdRingName(kind, col), book = gdHas(sheet);
  if (col !== '#888') arGrow(at.x, at.y, r);
  S.fx.push({ k: 'ring', kind, x: at.x, y: at.y, r, col, delay, book, fall: kind === 'rain' && !pr, ttl: life, life });
  const burst = () => { for (let i = 0; i < Math.min(26, 6 + r * 5); i++) {
    const a = Math.random() * Math.PI * 2, d = r * (.2 + Math.random() * .3), s = r * (2 + Math.random() * 2.5);
    arPart({ x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d, vx: Math.cos(a) * s, vy: Math.sin(a) * s, col: AR_ICE[kind] ? '#dff3ff' : col, life: .35 + Math.random() * .3, w: 2 });
  } };
  const boom = () => {
    if (!book) { burst(); arVfx(kind, at.x, at.y, r, col); return; }
    arBook(sheet, at.x, at.y, r, col, { rev: kind === 'taunt' });   // taunt pulls: the wave runs backwards
    if (['fireball', 'smash', 'execute'].includes(sheet)) arShake(.1 + r * .05);
  };
  delay ? later(delay, boom) : boom();
}
function fxLine(a, b, col, w) {
  const hand = a === S.pl || (a.x === S.pl.x && a.y === S.pl.y) ? arHandPt() : null;
  if (hand) a = hand;
  const kind = skKind(S.curSkill), L = Math.hypot(b.x - a.x, b.y - a.y);
  // the mage's charge colour (and anything striking down from the sky in the storm) is lightning
  const bolt = D.cls === 'mage' && col === rcol('charge');
  const sky = a.y < b.y - 2 && Math.abs(a.x - b.x) < 3;          // dropped from above (rockets, strikes)
  const proj = !bolt && (AR_PROJ[kind] || (sky && !bolt)) && w < 9;
  const spd = kind === 'fireball' || sky ? 22 : kind === 'orb' ? 14 : kind === 'bomb' ? 16 : 45;
  const T = proj ? Math.max(.05, Math.min(kind === 'bomb' ? .4 : .3, L / spd)) : 0, life = proj ? T + .32 : bolt ? .3 : .32;
  S.fx.push({ k: 'line', kind: sky && !AR_PROJ[kind] ? 'fireball' : kind, x1: a.x, y1: a.y, x2: b.x, y2: b.y, col, w, bolt, T, born: S.t, ttl: life, life, lift: hand ? hand.lift : 0 });
  const hot = kind === 'fireball' || sky, sheet = bolt || kind === 'orb' ? 'zap' : hot ? 'fireball' : kind === 'needles' ? 'icehit' : 'hit';
  const to = { x: b.x, y: b.y }, book = gdHas(sheet);
  arGrow(to.x, to.y, .8);
  const sp = () => {
    if (book) return arBook(sheet, to.x, to.y, hot && !bolt ? .9 : Math.min(1.2, .45 + w * .06), col);
    arSparks(to.x, to.y, col, Math.min(12, 3 + w * 1.2), 1); if (proj || bolt) arVfx(bolt ? 'bolt' : hot ? 'fireball' : kind, to.x, to.y, hot ? .9 : .35, col);
  };
  T ? later(T, sp) : sp();
}
// ---- homing projectiles: curve toward a live target (an enemy or the player) ----
// o.arrive(o) runs on contact; returning true keeps the projectile flying (it picked a new o.tgt).
// o.hunt(o) is asked for another target when the current enemy dies on the way.
function arHoming(o) {
  return addObj(Object.assign({ shape: 'homing', t: 3, age: 0, spd: 7, trail: [], move: arSteer }, o));
}
function arSteer(o, dt) {
  if (o.tgt !== S.pl && o.tgt.dead) o.tgt = o.hunt?.(o) || { x: o.tgt.x, y: o.tgt.y, ghost: 1 };
  const T = o.tgt; o.age += dt;
  let da = Math.atan2(T.y - o.y, T.x - o.x) - o.a; da = Math.atan2(Math.sin(da), Math.cos(da));
  const turn = (4 + o.age * 28) * dt; o.a += Math.max(-turn, Math.min(turn, da));
  o.spd = Math.min(17, o.spd + 28 * dt);
  const step = o.spd * dt, near = Math.hypot(T.x - o.x, T.y - o.y) <= (T.r || .2) + Math.max(.25, step);
  o.trail.push({ x: o.x, y: o.y }); if (o.trail.length > 14) o.trail.shift();
  if (near || o.age > 1.2) { o.x = T.x; o.y = T.y; o.age = 0; if (!o.arrive?.(o)) o.gone = true; return; }
  o.x += Math.cos(o.a) * step; o.y += Math.sin(o.a) * step;
  if (o.look === 'ember' && vfxOn() && Math.random() < .5) arPart({ k: 'ember', x: o.x, y: o.y, vx: 0, vy: -.8, drag: 1, life: .35, w: .07, col: '#ffb060' });
}
// looks only: a little soul of fire / mana that curves from one spot to a target
function arWisp(from, tgt, col, sk, look) {
  if (S.obj.filter(q => q.shape === 'homing').length >= 60) return;   // looks only, so safe to drop
  const a = Math.atan2(tgt.y - from.y, tgt.x - from.x) + (Math.random() < .5 ? 1 : -1) * rnd(1.1, 2.2);
  arHoming({ x: from.x, y: from.y, a, tgt, col, sk, look, spd: rnd(5, 8), arrive: o => arSparks(o.x, o.y, o.col, 6, .7) });
}
// ---- impact feel + enemy reactions (looks only: nothing here moves a real enemy or changes damage) ----
const feelOn = () => D.arena?.feel !== false;
// one heavy moment: freeze-frame, flash, camera punch toward `at`. Not added up, and spaced out so a
// big farming pull does not stutter (ultimates pass force).
function arPunch(at, power, col = '#ffffff', force) {
  if (!feelOn() || (!force && S.t - (S.punchT ?? -9) < .45)) return;
  S.punchT = S.t;
  S.stop = Math.max(S.stop || 0, P('_pl', 'fStop') / 1000 * power);
  S.flash = { col, a: P('_pl', 'fFlash') / 100 * Math.min(1, power) };
  S.zoom = { v: P('_pl', 'fZoom') / 100 * power, x: at.x, y: at.y };
  arShake(.1 * power);
}
function arUlt(id) {
  if (!feelOn()) return;
  const n = byId(id), col = (n && laneRes(n)?.color) || '#f3cf7a';
  S.ult = { t: 0, dur: 1.4, col, name: nm(id) };
  arPunch(S.pl, 2, col, true);
}
function arFeel(dt) {   // real time, so it keeps fading while the freeze-frame holds the fight
  if (S.flash && (S.flash.a -= dt * 1.8) <= 0) S.flash = null;
  if (S.zoom && (S.zoom.v *= Math.exp(-dt * 11)) < .002) S.zoom = null;
  if (S.ult && (S.ult.t += dt) >= S.ult.dur) S.ult = null;
}
function arKnock(e, heavy) {
  if (!vfxOn() || e.kind !== 'mob') return;   // dummies and the boss stand firm
  const dx = e.x - S.pl.x, dy = e.y - S.pl.y, L = Math.hypot(dx, dy) || 1;
  const k = P('_pl', 'fKnock') * (heavy ? 1.5 : 1);
  if (e.kb && S.t - e.kb.at < .12 && e.kb.k > k) return;   // rapid hits do not pile up
  e.kb = { dx: dx / L, dy: dy / L, k, at: S.t, dur: .18 };
}
// a monster breaks apart: its body in wedges, plus ice / embers if it died frozen / burning
function arGibs(e) {
  if (!vfxOn()) return;
  const iced = S.t - (e.iceT ?? -9) < .15, hot = e.st.heat || e.st.burn;
  const body = iced ? '#bfe6ff' : hot ? '#5a2418' : '#7a2d2a';
  const bits = (S.gibs ||= []);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + rnd(-.3, .3), v = rnd(2.5, 6);
    bits.push({ x: e.x, y: e.y, z: .2, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .6, vz: rnd(3, 7), a, spin: rnd(-14, 14), r: e.r * rnd(.5, .8), col: body, t: 0 });
  }
  if (bits.length > 160) bits.splice(0, bits.length - 160);
  if (iced) arVfx('needles', e.x, e.y, 1, '#bfe6ff'); else if (hot) arVfx('fireball', e.x, e.y, .8, '#ff8a3a');
}
function arReactTick(dt) {
  for (const e of S.en) {
    if (e.dead) continue;
    const iced = e.frozen > 0;
    if (iced) e.iceT = S.t;
    else if (e.wasIced && vfxOn()) arVfx('needles', e.x, e.y, .7, '#bfe6ff');   // the block breaks
    e.wasIced = iced;
    if ((e.st.heat || e.st.burn) && vfxOn() && Math.random() < dt * 7)
      arPart({ k: 'ember', x: e.x + rnd(-e.r, e.r) * .7, y: e.y, vx: rnd(-.4, .4), vy: -rnd(1, 2.5), drag: .6, life: rnd(.4, .8), w: rnd(.05, .09), col: Math.random() < .5 ? '#ffd27a' : '#ff6a2a' });
  }
  for (const b of S.gibs || []) {
    b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.spin * dt; b.vz -= 20 * dt; b.z += b.vz * dt;
    if (b.z < 0) { b.z = 0; b.vz = -b.vz * .35; b.vx *= .6; b.vy *= .6; b.spin *= .5; }
  }
  if (S.gibs) S.gibs = S.gibs.filter(b => b.t < 1.1);
}
// ---- skill tiers: a skill grows with the points spent in its line (L / M / X) ----
// Tier 1-3 changes the look; tier 3 also adds one real blast per cast. Rings keep their true hit size.
const AR_AWAKE = { sword: { L: '#ff2d7a', M: '#6dffc0', X: '#ffd75a' }, mage: { L: '#ff3d8f', M: '#c77dff', X: '#3dffe6' }, gun: { L: '#ff4df0', M: '#5ad8ff', X: '#b6ff4a' } };
const arInLine = id => /^[LMX]\d/.test(id || '');
function lineTier(line) {
  if (D.arena.tier) return D.arena.tier;           // forced from the panel
  let got = 0, max = 0;
  for (const n of T().nodes) if (arInLine(n.id) && n.id[0] === line) { got += rk(n.id); max += n.max; }
  const pct = max ? got / max * 100 : 0;
  return pct >= P('_pl', 'g3') ? 3 : pct >= P('_pl', 'g2') ? 2 : 1;
}
const skTier = id => arInLine(id) ? lineTier(id[0]) : 0;
const awake = id => AR_AWAKE[D.cls]?.[id?.[0]] || '#ffffff';
// extra layer on top of an effect: a rune ring at tier 2, plus pillar and outer waves at tier 3
function arGrow(x, y, r, force) {
  const id = S.curSkill, tier = skTier(id);
  if (tier < 2 || (!force && S.t - ((S.grown ||= {})[id] ?? -9) < .35)) return;
  if (!force) S.grown[id] = S.t;   // the cast burst and the tier-3 blast always show
  const n = byId(id);
  S.fx.push({ k: 'grow', x, y, r, tier, col: tier === 3 ? awake(id) : (n && laneRes(n)?.color) || '#f3cf7a', born: S.t, ttl: .6, life: .6 });
  if (S.fx.filter(f => f.k === 'grow').length > 24) S.fx.splice(S.fx.findIndex(f => f.k === 'grow'), 1);
  if (vfxOn()) for (let i = 0; i < (tier === 3 ? 12 : 5); i++) {
    const a = rnd(0, 6.283);
    arPart({ k: 'star', x: x + Math.cos(a) * r * rnd(.4, 1), y: y + Math.sin(a) * r * rnd(.4, 1), vx: 0, vy: -rnd(1, 3), drag: .6, life: rnd(.4, .9), w: rnd(.12, .26), col: tier === 3 ? awake(id) : '#ffe9b0' });
  }
}
function arEcho(e, amt, id) {
  if ((S.echoed ||= {})[id] || !C().sk[id]?.act) return;
  S.echoed[id] = true;
  const at = { x: e.x, y: e.y }, R = P('_pl', 'gEchoR');
  later(.22, () => {
    const col = awake(id);
    arGrow(at.x, at.y, R, true);
    if (gdHas('shockwave')) arBook('shockwave', at.x, at.y, R, col); else { arSparks(at.x, at.y, col, 18, 1.4); }
    arShake(.14);
    for (const o of around(R, at)) hit(o, 0, 'echo', { flat: amt * P('_pl', 'gEcho') / 100, echo: 1, reflect: 1, noShatter: 1 });
  });
}
// ---- tilted camera + paper sprites ----
// The whole scene is drawn with the ground squashed like the game's camera (~47 deg). Things that stand
// up (bodies, flames, pillars, text) are drawn through arUpr, which undoes the squash around their feet.
let arUp = false;
function arUpr(px, py, fn) {
  if (arUp) return fn();
  const k = arDrawView?.k || 1;
  arCx.save(); arCx.translate(px, py); arCx.scale(1, 1 / k); arCx.translate(-px, -py);
  arUp = true; try { return fn(); } finally { arUp = false; arCx.restore(); }
}
const AR_STANDING = { fireball: 1, flame: 1, hit: 1, icehit: 1, zap: 1, execute: 1, icecage: 1, orb: 1, shield: 1, storm: 1 };
const AR_ART = '../../public/assets/sprites/paper/', arImgs = {};
function arImg(path) {
  const i = arImgs[path] ||= Object.assign(new Image(), { src: AR_ART + path + '.png' });
  return i.complete && i.naturalWidth ? i : null;
}
// sheets are 8 frames across, 5 facings down (down, down-side, side, up-side, up); the side art faces left
function arFacing(dx, dy) {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  const row = ax < ay * .41 ? (dy > 0 ? 0 : 4) : ay < ax * .41 ? 2 : dy > 0 ? 1 : 3;
  return { row, flip: dx > 0 && row > 0 && row < 4 };
}
function arSprite(cx, img, col, f, px, feetY, hPx, feet) {
  const fw = img.naturalWidth / 8, fh = img.naturalHeight / 5, wPx = hPx * fw / fh;
  cx.save(); cx.translate(px, feetY); if (f.flip) cx.scale(-1, 1);
  cx.drawImage(img, col * fw, f.row * fh, fw, fh, -wPx / 2, -hPx * (1 - feet), wPx, hPx);
  cx.restore();
}
const AR_MOBS = ['wild_boar', 'forest_wolf', 'green_slime', 'wild_rabbit'];
const AR_HERO = { sword: 'sword', mage: 'mage', gun: 'gunslinger' };
// ---- modular (paper-doll) hero (modular.js), switch + look + size in D.arena ----
// Game scale: a 256-px old frame = 2.4 units and the modular figure is 0.0073 units per baked px (ModularActor.ts UNIT,
// mage x0.88 for its hat). Here the old frame is 4.2 units, so the same ratio would keep both figures equally tall,
// but measured in the arena (side idle, feet to top, alpha > 60) the old figures stand 262–263 px and the modular ones
// 336–337 px at 100 px/unit for every class, so AR_MOD_FIT brings 100% to the old figure's height here.
const AR_MOD_FIT = .78, AR_MOD_UNIT = .0073 * 4.2 / 2.4 * AR_MOD_FIT, AR_MOD_CLASS_K = { sword: 1, mage: .88, gunslinger: 1 };
const arModOn = () => D.arena.modular !== false && typeof modHero === 'function';
function arModLook() { const l = modCleanLook(D.arena.look); if (JSON.stringify(l) !== JSON.stringify(D.arena.look)) D.arena.look = l; return D.arena.look; }
const arModPct = () => { const v = +D.arena.modPct; return v >= 30 && v <= 200 ? v : 100; };
const arModK = dir => AR_MOD_UNIT * (AR_MOD_CLASS_K[dir] ?? 1) * arModPct() / 100;
// the attack animation plays over the arena's swing time
const AR_SWING = .35;
// Where and when the weapon lets go, per class: the attack frame (of 16) and that point in its cell (baked px, headroom
// included), read off the attack sheets (gun: muzzle flash, mage: bolt leaving the staff, sword: the slash). Changeable in the panel.
const AR_MOD_REL = { sword: { f: 8, x: 115, y: 220 }, mage: { f: 9, x: 135, y: 196 }, gunslinger: { f: 7, x: 127, y: 183 } };
function arModRelOf(dir) {
  const d = AR_MOD_REL[dir], o = D.arena.modRel?.[dir], ok = v => Number.isFinite(v);
  return o && ok(o.f) && ok(o.x) && ok(o.y) ? { f: Math.max(0, Math.min(15, Math.round(o.f))), x: o.x, y: o.y } : { ...d };
}
// null with the old sprite (or while the modular one loads), else { delay s, fwd units along screen x, lift units up, side ±1 }
function arModRel() {
  if (!S?.pl || !arModOn()) return null;
  const dir = AR_HERO[D.cls], h = modHero(dir, arModLook()); if (!h) return null;
  const r = arModRelOf(dir), [fx, fy] = h.cls.feet.attack, u = arModK(dir), c = Math.cos(S.pl.face);
  return { delay: r.f / h.cls.frames.attack * AR_SWING, fwd: (fx - r.x) * u, lift: (fy + MOD_TOP - r.y) * u,
    side: Math.abs(c) > .05 ? (c > 0 ? 1 : -1) : S.pl.modFlip ? 1 : -1 };
}
// ground point under the weapon + how high it is (units), or null
function arHandPt() { const r = arModRel(); return r ? { x: S.pl.x + r.side * r.fwd, y: S.pl.y, lift: r.lift } : null; }
// an upright height as a ground-y offset (the floor is squashed by the camera)
const arLiftY = lift => lift / (arDrawView?.k || 1);
// how far above its ground spot a body reaches, in units
const arHead = e => e.r * (e.kind === 'dummy' ? 2.3 : 2.5);
// ---- particles (looks only) ----
function arPart(q) { (S.parts ||= []).push(Object.assign({ t: 0, drag: 3, grav: 0, k: 'spark' }, q)); if (S.parts.length > 900) S.parts.splice(0, S.parts.length - 900); }
function arSparks(x, y, col, n, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = (3 + Math.random() * 6) * power;
    arPart({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, col: Math.random() < .35 ? '#ffffff' : col, life: .2 + Math.random() * .3, w: 1.5 + Math.random() * 1.5 });
  }
}
// ---- full VFX: kind-specific particles, bloom, screen shake (toggle D.arena.vfx, on unless false) ----
const vfxOn = () => D.arena?.vfx !== false;
const AR_HOT = { fireball: 1, mines: 1, bomb: 1, turret: 1, sun: 1, rain: 1 }, AR_ZAP = { bolt: 1, orb: 1 }, AR_DARK = { execute: 1, flurry: 1 };
function arShake(v) { if (vfxOn()) S.shake = Math.min(.45, Math.max(S.shake || 0, v)); }
// ---- Godot sprite sheets (tools/godot-vfx). Each replaces a code effect; the code one stays as the fallback
// when the checkbox is off or a sheet has not loaded. Beams, bullets in flight and devices are always code. ----
const GD = { dir: '../godot-vfx/out/', meta: {}, img: {}, tinted: {} };
function gdLoad(m) {
  GD.meta = m;
  for (const k in m) { GD.img[k] = new Image(); GD.img[k].src = GD.dir + k + '.png'; }
}
// a page opened from the file (file://) cannot fetch: use the same list from sheets.js (loaded by index.html)
fetch(GD.dir + 'sheets.json').then(r => r.json()).then(gdLoad).catch(() => { if (window.GD_SHEETS) gdLoad(window.GD_SHEETS); });
const godotOn = () => D.arena?.godot !== false;
const gdHas = name => godotOn() && GD.img[name]?.naturalWidth > 0;
// grey sheets are recoloured once per colour: mid grey = the skill colour, white stays white
function gdImage(name, col) {
  const m = GD.meta[name], img = GD.img[name];
  if (!m.tint) return img;
  const key = name + col;
  if (GD.tinted[key]) return GD.tinted[key];
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  let data;
  try { data = x.getImageData(0, 0, c.width, c.height); }
  catch { // file:// page: the browser will not let us read the pixels. "overlay" gives the same grey → colour
    x.globalCompositeOperation = 'overlay'; x.fillStyle = col; x.fillRect(0, 0, c.width, c.height);   // mapping
    x.globalCompositeOperation = 'destination-in'; x.drawImage(img, 0, 0);                              // keep the sheet's alpha
    return GD.tinted[key] = c;
  }
  const d = data.data, rgb = hexRgb(col).split(',').map(Number);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const v = d[i] / 255, w = Math.max(0, v * 2 - 1), k = Math.min(1, v * 2);
    for (let j = 0; j < 3; j++) d[i + j] = rgb[j] * k * (1 - w) + 255 * w;
  }
  x.putImageData(data, 0, 0);
  return GD.tinted[key] = c;
}
// one frame, centred on a point in screen pixels: size d, optional rotation / mirror
function gdFrame(cx, name, i, col, x, y, ...rest) {
  if (cx === arCx && AR_STANDING[name]) return arUpr(x, y, () => gdFrameDraw(cx, name, i, col, x, y, ...rest));
  return gdFrameDraw(cx, name, i, col, x, y, ...rest);
}
function gdFrameDraw(cx, name, i, col, px, py, d, ang = 0, flip = false, sq = 1) {
  const m = GD.meta[name], img = gdImage(name, col);
  cx.save(); cx.translate(px, py); cx.rotate(ang); if (flip) cx.scale(1, -1); if (sq !== 1) cx.scale(sq, 1);   // sq: squash along the angle
  cx.drawImage(img, (i % m.cols) * m.frame, Math.floor(i / m.cols) * m.frame, m.frame, m.frame, -d / 2, -d * m.ay, d, d);
  cx.restore();
}
// passive aura: magic circle on the floor + curtain of energy. rx = circle radius in px, centred on the feet.
// part 'under' goes before the caster, 'over' after. Floor squashed to half height (isometric look).
function gdAura(cx, x, y, rx, col, time, part) {
  if (!gdHas('aura_floor') || !gdHas('aura_wall')) return false;
  const F = GD.meta.aura_floor, W = GD.meta.aura_wall, i = Math.floor(time * W.fps) % W.frames, d = rx * 2 / W.rad;
  const sx = (i % W.cols) * W.frame, sy = Math.floor(i / W.cols) * W.frame, cut = W.ay;
  cx.save(); cx.globalCompositeOperation = 'lighter';
  if (part === 'under') {
    cx.save(); cx.translate(x, y); cx.scale(1, .5); cx.rotate(time * .3);
    const R = rx / F.rad; cx.drawImage(gdImage('aura_floor', col), -R, -R, R * 2, R * 2); cx.restore();
    cx.drawImage(gdImage('aura_wall', col), sx, sy, W.frame, W.frame * cut, x - d / 2, y - d * cut, d, d * cut);
  } else cx.drawImage(gdImage('aura_wall', col), sx, sy + W.frame * cut, W.frame, W.frame * (1 - cut), x - d / 2, y, d, d * (1 - cut));
  cx.restore(); return true;
}
// one aura under the player (checkbox D.arena.aura): colour of the lane with the most passive ranks,
// or of the first passive when none is learned yet, so it can be looked at without spending points
// skills that act around the caster get a magic circle as wide as their real hit radius, for as long as
// they run: [skill id, radius, seconds left]
function arSelfCircles() {
  const p = S.pl, out = [], age = id => S.t - (S.castAt?.[id] ?? -99);
  const add = (id, R, left) => { if (left > 0) out.push({ id, R, left, age: age(id) }); };
  const burst = (id, sec) => add(id, P(id, 'radius'), sec - age(id));
  if (D.cls === 'sword') {
    burst('L8', P('L8', 'hits') * .1 + .5); burst('X5', 1); burst('X7', 1);
    add('M2', P('M2', 'radius'), p.spin?.t || 0); add('M4', P('M4', 'radius'), p.ring?.t || 0); add('X8', P('X8', 'radius'), p.fort || 0);
  } else if (D.cls === 'mage') {
    for (const o of S.obj) if (o.follow && o.sk === 'X7' && !o.gone) add('X7', o.r, o.t);
  } else if (D.cls === 'gun') {
    add('M4', P('M4', 'radius'), p.stormT || 0); add('M6', P('M6', 'radius'), p.storm || 0);   // M6: its closing blast
  }
  return out;
}
function arDrawCircle(cx, g, X, Y, sc, c) {
  const p = S.pl, n = byId(c.id), col = skTier(c.id) === 3 ? awake(c.id) : (n && laneRes(n)?.color) || '#9a6cff';
  const open = Math.min(1, c.age / .28), R = c.R * (1 - (1 - open) ** 3), a = Math.min(1, c.left / .35);
  cx.save(); cx.globalCompositeOperation = 'lighter';
  if (gdHas('aura_floor')) {   // round, not squashed: the arena is seen from above and so is the hit area
    const half = R * sc / GD.meta.aura_floor.rad;
    cx.globalAlpha = .6 * a; cx.translate(X(p.x), Y(p.y)); cx.rotate(S.t * .6); cx.drawImage(gdImage('aura_floor', col), -half, -half, half * 2, half * 2);
  }
  cx.restore();
  cx.save(); cx.globalCompositeOperation = 'lighter';
  g.glow(p.x, p.y, R * 1.05, col, .12 * a);
  g.circle(p.x, p.y, R, null, hexA(col, (.8 * a).toFixed(3)), 3);
  for (let i = 0, m = Math.round(R * 9); i < m; i++) {   // light rising off the rim
    const ang = i / m * Math.PI * 2 + S.t * .6, h = .25 + .45 * Math.abs(Math.sin(S.t * 5 + i * 1.7));
    g.line({ x: p.x + Math.cos(ang) * R, y: p.y + Math.sin(ang) * R }, { x: p.x + Math.cos(ang) * R, y: p.y + Math.sin(ang) * R - h }, hexA(col, (.45 * a).toFixed(3)), 3);
  }
  cx.restore();
}
function arAuraCol() {
  const by = {};
  for (const n of T().nodes) if (n.shape === 'circle' && rk(n.id) > 0) { const c = laneRes(n)?.color || '#f3cf7a'; by[c] = (by[c] || 0) + rk(n.id); }
  const first = T().nodes.find(n => n.shape === 'circle');
  return Object.keys(by).sort((a, b) => by[b] - by[a])[0] || (first && laneRes(first)?.color) || '#9a6cff';
}
// one-shot at a world point; r = the skill's radius / range
function arBook(name, x, y, r, col = '#ffffff', o = {}) {
  // a shot's landing and its ring both ask: keep one, at the bigger size
  const old = S.fx.find(f => f.k === 'book' && f.name === name && !o.arc && S.t - f.born < .05 && Math.hypot(f.x - x, f.y - y) < .6);
  if (old) { old.r = Math.max(old.r, r); return; }
  const m = GD.meta[name], delay = o.delay || 0, life = m.frames / m.fps + delay;
  const tier = skTier(S.curSkill);
  if (tier === 3 && col !== '#888') col = awake(S.curSkill);
  S.fx.push(Object.assign({ k: 'book', name, x, y, r, col, born: S.t, delay, ttl: life, life }, o));
  if (S.fx.filter(f => f.k === 'book').length > 40) S.fx.splice(S.fx.findIndex(f => f.k === 'book'), 1);
}
// which sheet an explosion / ring uses
function gdRingName(kind, col) {
  if (col === '#888') return 'shockwave';   // a monster dying
  if (['fireball', 'bomb', 'mines', 'turret', 'rain', 'sun'].includes(kind) || (kind === 'slam' && D.cls === 'mage')) return 'fireball';
  return { slam: 'smash', buff: 'shield', taunt: 'shockwave', flurry: 'flurry', execute: 'execute', cage: 'icecage', freeze: 'iceburst', shatter: 'iceburst', lockon: 'lockon', snipe: 'lockon' }[kind] || 'shockwave';
}
function arVfx(kind, x, y, r, col) {
  if (!vfxOn()) return;
  const ring = (n, f) => { for (let i = 0; i < n; i++) { const a = rnd(0, 6.283); f(a, Math.cos(a), Math.sin(a)); } };
  if (AR_HOT[kind]) {                     // explosion: embers rising, smoke, flying debris, shake
    arShake(.1 + r * .05);
    ring(Math.min(40, 10 + r * 8), (a, c, s2) => { const v = rnd(1.5, 5) * Math.max(1, r * .7);
      arPart({ k: 'ember', x: x + c * r * .2, y: y + s2 * r * .2, vx: c * v, vy: s2 * v - 1, grav: -2.5, drag: 2.2, life: rnd(.5, 1.1), w: rnd(.05, .11), col: ['#fff2c0', '#ffd27a', '#ff8a3a', '#ff5a2a'][i4()] }); });
    ring(Math.min(10, 3 + r * 2), (a, c, s2) => arPart({ k: 'smoke', x: x + c * r * .3, y: y + s2 * r * .3, vx: c * .8, vy: s2 * .8 - .5, drag: 1.2, life: rnd(.9, 1.5), w: r * rnd(.35, .55), grow: r * .7, col: '#3b3530' }));
    ring(Math.min(12, 4 + r * 2), (a, c, s2) => { const v = rnd(3, 7); arPart({ k: 'chunk', x, y, vx: c * v, vy: s2 * v - 3, grav: 14, drag: .8, life: rnd(.45, .75), w: rnd(.06, .12), col: '#6a4e38' }); });
  } else if (AR_ICE[kind]) {              // ice: spinning shards falling, frost mist, glitter
    arShake(.05);
    ring(Math.min(28, 8 + r * 6), (a, c, s2) => { const v = rnd(2.5, 6.5); arPart({ k: 'shard', x: x + c * r * .5, y: y + s2 * r * .5, vx: c * v, vy: s2 * v - 2, grav: 9, drag: 1.5, life: rnd(.5, .9), w: rnd(.1, .22), spin: rnd(-12, 12), col: '#dff3ff' }); });
    ring(Math.min(8, 2 + r * 2), (a, c, s2) => arPart({ k: 'smoke', x: x + c * r * .5, y: y + s2 * r * .5, vx: c * .5, vy: s2 * .5, drag: 1, life: rnd(.8, 1.3), w: r * .4, grow: r * .5, col: '#a9d8f5', alpha: .35 }));
    ring(10, (a, c, s2) => arPart({ k: 'star', x: x + c * r * rnd(.2, 1), y: y + s2 * r * rnd(.2, 1), vx: 0, vy: -.4, drag: 0, life: rnd(.4, .8), w: rnd(.12, .22), col: '#ffffff' }));
  } else if (AR_ZAP[kind]) {              // lightning: crackling zaps + white sparks
    arShake(.06);
    ring(Math.min(14, 5 + r * 3), (a, c, s2) => { const d = rnd(0, r * .9), L = rnd(.4, 1); arPart({ k: 'zap', x: x + c * d, y: y + s2 * d, vx: 0, vy: 0, drag: 0, life: rnd(.1, .25), w: L, ang: rnd(0, 6.283), col }); });
    arSparks(x, y, '#ffffff', 8, 1.2);
  } else if (AR_DARK[kind]) {             // execution: dark wisps curling upward
    arShake(.08);
    ring(16, (a, c, s2) => arPart({ k: 'wisp', x: x + c * r * .4, y: y + s2 * r * .4, vx: c * 1.2, vy: -rnd(1, 2.5), drag: 1.5, life: rnd(.7, 1.2), w: rnd(.12, .25), ph: rnd(0, 6), col: Math.random() < .5 ? '#9a4dff' : '#ff3a6a' }));
  } else if (kind === 'buff' || kind === 'aura') {   // blessing: stars drifting up
    ring(14, (a, c, s2) => arPart({ k: 'star', x: x + c * r * rnd(.3, 1), y: y + s2 * r * rnd(.3, 1), vx: 0, vy: -rnd(1, 2), drag: .5, life: rnd(.6, 1), w: rnd(.12, .25), col }));
  } else {                                // physical: dust kick + a few glints
    if (r >= 1.5) arShake(.04 + r * .02);
    ring(Math.min(8, 2 + r * 2), (a, c, s2) => arPart({ k: 'smoke', x: x + c * r * .6, y: y + s2 * r * .6, vx: c * 1.5, vy: s2 * 1.5, drag: 2, life: rnd(.5, .9), w: r * .2 + .2, grow: r * .3, col: '#6b5a44', alpha: .45 }));
    ring(5, (a, c, s2) => arPart({ k: 'star', x: x + c * r * .7, y: y + s2 * r * .7, vx: 0, vy: 0, drag: 0, life: rnd(.25, .45), w: rnd(.15, .3), col }));
  }
}
const i4 = () => (Math.random() * 4) | 0;
// colour of whatever dealt the hit: the skill's line colour, else white/gold
function srcCol(src) { const n = src && byId(src); return (n && laneRes(n)?.color) || (src === 'basic' ? '#f3e6c0' : '#ffffff'); }

// ---- simulation step ----
function arTick(dt) {
  S.t += dt; const t = S.t, p = S.pl, cls = C();
  const due = S.q.filter(q => q.at <= t); S.q = S.q.filter(q => q.at > t);
  due.sort((a, b) => a.at - b.at).forEach(q => withSkill(q.sk, q.fn));

  for (const k in S.cd) S.cd[k] = Math.max(0, S.cd[k] - dt);
  S.gcd = Math.max(0, S.gcd - dt);
  p.basicCd -= dt; p.dashCd = Math.max(0, p.dashCd - dt); p.inv = Math.max(0, p.inv - dt);
  if (p.say && (p.say.t -= dt) <= 0) p.say = null;
  S.halfAcc += dt; const half = S.halfAcc >= .5; if (half) S.halfAcc -= .5;

  if (p.dead) {
    if ((p.dead -= dt) <= 0) { p.dead = 0; p.hp = maxHp(); cls.onDeath?.(p); }
  } else {
    if (p.dash) {
      const d = p.dash; d.t += dt; const k = Math.min(1, d.t / d.dur);
      p.x = d.fx + (d.tx - d.fx) * k; p.y = d.fy + (d.ty - d.fy) * k;
      if (k >= 1) p.dash = null;
    } else {
      let dx = (S.keys.d ? 1 : 0) - (S.keys.a ? 1 : 0), dy = (S.keys.s ? 1 : 0) - (S.keys.w ? 1 : 0);
      if (dx || dy) S.moveTo = null;
      else if (S.moveTo) { dx = S.moveTo.x - p.x; dy = S.moveTo.y - p.y; if (Math.hypot(dx, dy) < .1) { S.moveTo = null; dx = dy = 0; } }
      const L = Math.hypot(dx, dy);
      if (L) { const v = P('_pl', 'speed') * dt, s = S.moveTo ? Math.min(v, L) : v; p.x = clampX(p.x + dx / L * s); p.y = clampY(p.y + dy / L * s); }
    }
    p.face = Math.atan2(S.mouse.y - p.y, S.mouse.x - p.x);
    if (S.mouse.down && p.basicCd <= 0 && !p.dash) doBasic();
    if (t - p.lastHurt > 4) p.hp = Math.min(maxHp(), p.hp + maxHp() * .03 * dt);
  }
  cls.tick?.(dt, half);

  // placed things
  for (const o of S.obj) {
    if (o.gone) continue;
    if (o.follow) { o.x = p.x; o.y = p.y; }
    if (o.move) withSkill(o.sk || o.src, () => o.move(o, dt));
    if (o.every && o.pulse) { o.acc += dt; while (o.acc >= o.every) { o.acc -= o.every; withSkill(o.sk || o.src, () => o.pulse(o)); } }
    if ((o.t -= dt) <= 0) o.gone = true;
  }
  S.obj = S.obj.filter(o => !o.gone);

  for (const e of S.en) {
    if (e.dead) { if ((e.dead -= dt) <= 0) freshEnemy(Object.assign(e, newMob(Math.floor(Math.random() * 4)))); continue; }
    e.stun = Math.max(0, e.stun - dt); e.frozen = Math.max(0, e.frozen - dt); e.aggro = Math.max(0, e.aggro - dt);
    if (e.kind !== 'mob') {
      if (t - e.lastHit > (e.kind === 'boss' ? 8 : 5)) e.hp = e.max;
      if ((e.homeT -= dt) <= 0) { const d = Math.hypot(e.hx - e.x, e.hy - e.y); if (d > .02) { const s = Math.min(d, 2 * dt); e.x += (e.hx - e.x) / d * s; e.y += (e.hy - e.y) / d * s; } }
      continue;
    }
    // monster: walk in, wind up, hit
    e.atkCd -= dt;
    if (e.stun > 0 || e.frozen > 0) { e.wind = 0; continue; }
    const d = dist(e, p);
    if (e.wind > 0) {
      if ((e.wind -= dt) <= 0) { e.wind = 0; e.atkCd = P('_pl', 'mobCd'); if (!p.dead && d < e.r + p.r + 1) hurt(P('_pl', 'mobDmg'), e); }
    } else if (!p.dead && d > e.r + p.r + .5) {
      const s = P('_pl', 'mobSpd') * (cls.slow?.(e) ?? 1) * dt; e.x += (p.x - e.x) / d * s; e.y += (p.y - e.y) / d * s;
    } else if (!p.dead && e.atkCd <= 0) e.wind = P('_pl', 'mobWind');
  }
  const mobs = S.en.filter(e => e.kind === 'mob' && !e.dead);
  for (let i = 0; i < mobs.length; i++) for (let j = i + 1; j < mobs.length; j++) {
    const a = mobs[i], b = mobs[j], d = dist(a, b) || .01, m = a.r + b.r;
    if (d < m) { const push = (m - d) / 2; a.x -= (b.x - a.x) / d * push; a.y -= (b.y - a.y) / d * push; b.x += (b.x - a.x) / d * push; b.y += (b.y - a.y) / d * push; }
  }
  for (const f of S.fx) { f.ttl -= dt; if (f.k === 'num') f.y -= dt * .9; }
  S.fx = S.fx.filter(f => f.ttl > 0);
  for (const q of S.parts ||= []) { q.t += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 1 - q.drag * dt; q.vy = q.vy * (1 - q.drag * dt) + q.grav * dt; }
  S.parts = S.parts.filter(q => q.t < q.life);
  if (S.shake) S.shake = Math.max(0, S.shake - dt * 1.1);
  arReactTick(dt);
  // dash afterimages
  S.trail ||= [];
  if (p.dash) S.trail.push({ x: p.x, y: p.y, t: 0 });
  for (const q of S.trail) q.t += dt;
  S.trail = S.trail.filter(q => q.t < .28);
}

// ---- drawing ----
function hexRgb(hex) { let h = String(hex || '#888888').slice(1); if (h.length === 3) h = h.replace(/./g, '$&$&'); const n = parseInt(h, 16) || 0; return `${n >> 16 & 255},${n >> 8 & 255},${n & 255}`; }
function hexA(hex, a) { return `rgba(${hexRgb(hex)},${a})`; }
function arDraw() {
  const cv = arCv, cx = arCx, dpr = window.devicePixelRatio || 1, cls = C();
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const k = Math.max(.4, Math.min(1, P('_pl', 'tilt') || 1)), HEAD = 2;   // HEAD: room above the back row
  const sc = Math.min(w / AW, h / (AH * k + HEAD)), ox0 = (w - AW * sc) / 2, oy0 = (h - AH * sc) / 2;
  const f0 = (h - (AH * k + HEAD) * sc) / 2 + HEAD * sc - k * oy0;       // screen y = f0 + k * inner y
  arView = { sc, ox: ox0, oy: oy0, k, f: f0 };
  const shk = vfxOn() && S.shake > 0 ? S.shake * sc : 0, ox = ox0 + rnd(-shk, shk), oy = oy0 + rnd(-shk, shk);
  const z = feelOn() && S.zoom ? S.zoom.v : 0, zsc = sc * (1 + z);
  const zx = ox - (S.zoom ? S.zoom.x : 0) * sc * z, zy = oy - (S.zoom ? S.zoom.y : 0) * sc * z;
  arDrawView = { sc: zsc, ox: zx, oy: zy, k, f: f0 };   // what is really on screen (arView stays steady for the mouse)
  return arDrawScene(cv, cx, dpr, cls, w, h, zsc, x => zx + x * zsc, y => zy + y * zsc);
}
function arDrawScene(cv, cx, dpr, cls, w, h, sc, X, Y) {
  const { k: tk, f: tf } = arDrawView;
  arUp = false;
  if (cx.reset) cx.reset(); else { cv.width = cv.width; }   // drops leftover state: alpha, blend mode, filter, saved layers
  cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.fillStyle = '#0b110e'; cx.fillRect(0, 0, w, h);
  cx.setTransform(dpr, 0, 0, dpr * tk, 0, dpr * tf);
  cx.fillStyle = '#0b110e'; cx.fillRect(0, 0, w, h);
  const fl = cx.createRadialGradient(X(AW / 2), Y(AH / 2), sc, X(AW / 2), Y(AH / 2), AW * sc * .65);
  fl.addColorStop(0, '#1f3a2c'); fl.addColorStop(1, '#0f1a14');
  cx.fillStyle = fl; cx.fillRect(X(0), Y(0), AW * sc, AH * sc);
  cx.strokeStyle = 'rgba(255,255,255,.05)'; cx.lineWidth = 1; cx.beginPath();
  for (let i = 0; i <= AW; i++) { cx.moveTo(X(i), Y(0)); cx.lineTo(X(i), Y(AH)); }
  for (let j = 0; j <= AH; j++) { cx.moveTo(X(0), Y(j)); cx.lineTo(X(AW), Y(j)); }
  cx.stroke();
  cx.strokeStyle = '#2f4a3b'; cx.lineWidth = 2; cx.strokeRect(X(0), Y(0), AW * sc, AH * sc);
  const p = S.pl;
  const g = {
    sc,
    circle(x, y, r, fill, stroke, lw = 2) { cx.beginPath(); cx.arc(X(x), Y(y), Math.max(0, r * sc), 0, Math.PI * 2); if (fill) { cx.fillStyle = fill; cx.fill(); } if (stroke) { cx.strokeStyle = stroke; cx.lineWidth = lw; cx.stroke(); } },
    bar(x, y, wU, frac, col, bg = '#0008') { const bw = wU * sc, bx = X(x) - bw / 2, by = Y(y); cx.fillStyle = bg; cx.fillRect(bx, by, bw, 5); cx.fillStyle = col; cx.fillRect(bx, by, bw * Math.max(0, Math.min(1, frac)), 5); },
    line(a, b, col, lw) { cx.strokeStyle = col; cx.lineWidth = lw; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(X(a.x), Y(a.y)); cx.lineTo(X(b.x), Y(b.y)); cx.stroke(); },
    text(s, x, y, col, size, align = 'center') { arUpr(x, y, () => { cx.font = `600 ${size}px "Segoe UI", Tahoma, sans-serif`; cx.textAlign = align; cx.lineWidth = 3; cx.strokeStyle = '#000a'; cx.strokeText(s, x, y); cx.fillStyle = col; cx.fillText(s, x, y); }); },
    glow(x, y, rU, col, a) {   // soft additive light, radius in world units
      if (a <= 0) return; const c = hexRgb(col);
      const gr = cx.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), Math.max(1, rU * sc));
      gr.addColorStop(0, `rgba(${c},${Math.min(1, a).toFixed(3)})`); gr.addColorStop(1, `rgba(${c},0)`);
      const op = cx.globalCompositeOperation; cx.globalCompositeOperation = 'lighter';
      cx.fillStyle = gr; cx.beginPath(); cx.arc(X(x), Y(y), Math.max(1, rU * sc), 0, Math.PI * 2); cx.fill(); cx.globalCompositeOperation = op;
    },
    loop(name, x, y, rU, col = '#ffffff', alpha = 1, hold) {   // looping Godot sheet; false = draw it in code
      if (!gdHas(name)) return false;
      const m = GD.meta[name], n = hold ? hold[1] - hold[0] : m.frames, i = (hold ? hold[0] : 0) + Math.floor(S.t * m.fps) % n;
      const a0 = cx.globalAlpha; cx.globalAlpha = a0 * alpha;
      gdFrame(cx, name, i, col, X(x), Y(y), rU * sc * 2 / m.rad); cx.globalAlpha = a0; return true;
    },
    shadow(x, y, r) { cx.fillStyle = 'rgba(0,0,0,.35)'; cx.beginPath(); cx.ellipse(X(x), Y(y + r * .85), r * sc, r * sc * .38, 0, 0, Math.PI * 2); cx.fill(); },
    pips(n, max, col) { for (let i = 0; i < max; i++) { const a = -Math.PI / 2 + (i / max) * Math.PI * 2; this.circle(p.x + Math.cos(a) * (p.r + .3), p.y + Math.sin(a) * (p.r + .3), .07, i < n ? col : '#0006'); } },
  };
  // placed things
  for (const o of S.obj) {
    if (o.shape === 'homing') continue;   // drawn with the effects, above the monsters
    const fade = Math.min(1, o.t / .4);
    cx.globalAlpha = fade;
    const zone = skKind(o.sk);
    let drawn = false;
    if (o.shape === 'line') {          // wall: one flame loop repeated along it, however long it is
      if (gdHas('flame')) {
        const n = Math.max(3, Math.round(Math.hypot(o.x2 - o.x, o.y2 - o.y) * 1.8)), m = GD.meta.flame;
        g.line(o, { x: o.x2, y: o.y2 }, hexA(o.col, .25), o.w * sc);
        const pts = Array.from({ length: n + 1 }, (_, i) => ({ i, x: o.x + (o.x2 - o.x) * i / n, y: o.y + (o.y2 - o.y) * i / n })).sort((a, b) => a.y - b.y);
        for (const q of pts) gdFrame(cx, 'flame', (Math.floor(S.t * m.fps) + q.i * 5) % m.frames, o.col, X(q.x), Y(q.y), Math.max(1, o.w) * 1.5 * sc);
        drawn = true;
      }
    } else if (!o.dev) {
      const name = { orb: 'orb', rain: 'storm', blizzard: 'blizzard' }[zone];
      if (name) drawn = g.loop(name, o.x, o.y, name === 'orb' ? Math.min(1.1, o.r * .7) : o.r, o.col);
    }
    if (drawn) { /* the sheet is the whole look */ }
    else if (o.shape === 'line') {   // wall: flickering flames along it
      g.line(o, { x: o.x2, y: o.y2 }, hexA(o.col, .35), o.w * sc);
      const L = Math.hypot(o.x2 - o.x, o.y2 - o.y), n = Math.max(3, Math.round(L * 2.2));
      for (let i = 0; i <= n; i++) { const k = i / n, fx = o.x + (o.x2 - o.x) * k, fy = o.y + (o.y2 - o.y) * k, fl2 = .5 + .5 * Math.sin(S.t * 13 + i * 2.1);
        g.glow(fx, fy, o.w * (.6 + .4 * fl2), o.col, .55 * fade); g.glow(fx, fy - .15 * fl2, o.w * .3, '#fff2c0', .5 * fade); }
      g.line(o, { x: o.x2, y: o.y2 }, o.col, 2);
    } else if (o.dev) {        // placed device: blinking light
      const bl = Math.sin(S.t * (o.turret ? 4 : 9)) > 0 ? 1 : .35;
      g.shadow(o.x, o.y, o.r); g.glow(o.x, o.y, o.r * 2.4, o.col, .45 * bl * fade); g.circle(o.x, o.y, o.r, hexA(o.col, .4), o.col, 2);
    } else if (skKind(o.sk) === 'orb') {   // floating lightning orb: glowing ball with crackles
      const R = Math.min(.55, o.r * .35);
      g.glow(o.x, o.y, o.r, o.col, .15 * fade); g.glow(o.x, o.y, R * 2.4, o.col, .8 * fade); g.circle(o.x, o.y, R * .6, '#f4f0ff');
      cx.globalCompositeOperation = 'lighter'; cx.strokeStyle = 'rgba(255,255,255,.9)'; cx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) { let x = o.x, y = o.y; const aa = Math.random() * 6.28; cx.beginPath(); cx.moveTo(X(x), Y(y));
        for (let j = 1; j <= 4; j++) { x = o.x + Math.cos(aa) * R * 1.6 * j / 2 + (Math.random() - .5) * .3; y = o.y + Math.sin(aa) * R * 1.6 * j / 2 + (Math.random() - .5) * .3; cx.lineTo(X(x), Y(y)); } cx.stroke(); }
      cx.globalCompositeOperation = 'source-over';
    } else if (skKind(o.sk) === 'rain') {  // storm cloud overhead, lightning flicker
      const fl = Math.random() < .08 ? 1 : 0;
      g.circle(o.x, o.y, o.r, hexA(o.col, .07 + .15 * fl), hexA(o.col, .5), 1.5);
      for (let i = 0; i < 5; i++) { const a = i * 1.26 + S.t * .3; g.circle(o.x + Math.cos(a) * o.r * .45, o.y - o.r * .25 + Math.sin(a) * o.r * .2, o.r * .38, `rgba(60,64,86,${(.55 * fade).toFixed(3)})`); }
      if (fl) g.glow(o.x, o.y - o.r * .2, o.r, '#cfe4ff', .7);
      for (let i = 0; i < 8; i++) { const ph = (S.t * 2.2 + i / 8) % 1, xx = o.x + Math.cos(i * 2.4) * o.r * .7; g.line({ x: xx, y: o.y - o.r * .2 + ph * o.r * .9 }, { x: xx - .08, y: o.y - o.r * .2 + ph * o.r * .9 + .3 }, hexA('#bcd8ff', (.7 * fade).toFixed(3)), 1.5); }
    } else if (skKind(o.sk) === 'blizzard') {   // swirling snow
      g.glow(o.x, o.y, o.r, '#bfe6ff', .25 * fade);
      g.circle(o.x, o.y, o.r, null, hexA('#dff3ff', .6), 2);
      for (let i = 0; i < 18; i++) { const rr = o.r * (.15 + .8 * ((i * .37) % 1)), a = S.t * (2.5 - rr / o.r) + i * 2.1; g.text('❄', X(o.x + Math.cos(a) * rr), Y(o.y + Math.sin(a) * rr), '#eaf7ff', 9 + (i % 3) * 2); }
    } else {                   // area: breathing fill + rotating dashed rim + motes rising inside
      const br = .5 + .5 * Math.sin(S.t * 4 + o.x);
      g.glow(o.x, o.y, o.r, o.col, (.12 + .1 * br) * fade);
      cx.save(); cx.translate(X(o.x), Y(o.y)); cx.rotate(S.t * .8); cx.setLineDash([10, 7]);
      cx.strokeStyle = hexA(o.col, .85); cx.lineWidth = 2.5; cx.beginPath(); cx.arc(0, 0, o.r * sc, 0, Math.PI * 2); cx.stroke(); cx.restore();
      g.circle(o.x, o.y, o.r * .92, null, hexA(o.col, .25), 1);
      for (let i = 0; i < 6; i++) { const ph = (S.t * .7 + i / 6) % 1, a = i * 1.7 + o.x; g.glow(o.x + Math.cos(a) * o.r * .6, o.y + Math.sin(a) * o.r * .6 - ph * o.r * .5, .22, o.col, (1 - ph) * .7 * fade); }
    }
    if (o.icon) g.text(o.icon, X(o.shape === 'line' ? (o.x + o.x2) / 2 : o.x), Y(o.shape === 'line' ? (o.y + o.y2) / 2 : o.y) + 5, '#fff', o.dev ? 13 : 16);
    cx.globalAlpha = 1;
  }
  const aura = !p.dead && D.arena.aura !== false && arAuraCol();
  const drawAura = part => { const R = aura ? P('_pl', 'aura') : 0; if (!(R > 0)) return; cx.globalAlpha = part === 'over' ? .3 : .55; arUpr(X(p.x), Y(p.y + p.r * .6), () => gdAura(cx, X(p.x), Y(p.y + p.r * .6), R * sc, aura, S.t, part)); cx.globalAlpha = 1; };
  drawAura('under');
  if (!p.dead) for (const c of arSelfCircles()) arDrawCircle(cx, g, X, Y, sc, c);
  cls.drawBelow?.(g);
  for (const e of S.en) {
    if (e.dead || !(e.wind > 0)) continue;
    const k = 1 - e.wind / P('_pl', 'mobWind'); g.circle(e.x, e.y, (e.r + p.r + 1) * k, 'rgba(255,60,40,.18)', 'rgba(255,80,60,.8)', 1.5);
  }
  let meDone = false;
  const drawMe = () => {
    meDone = true;
    if (p.dead && !(Math.floor(S.t * 6) % 2)) return;
    g.shadow(p.x, p.y, p.r);
    if (p.inv > 0) g.glow(p.x, p.y, p.r * 2.6, '#9fe3ff', .5);
    const moved = Math.hypot(p.x - (p.seenX ?? p.x), p.y - (p.seenY ?? p.y)) > .002; p.seenX = p.x; p.seenY = p.y;
    if (moved) p.movedT = S.t;
    const swing = S.t - Math.max(p.lastBasic, p.lastSwing ?? -9), anim = swing < AR_SWING ? 'attack' : S.t - (p.movedT ?? -9) < .12 ? 'run' : 'idle';
    const dir = AR_HERO[D.cls], img = arImg(`player/${dir}/${anim}`) || arImg(`player/${dir}/idle`);
    arImg(`player/${dir}/run`); arImg(`player/${dir}/attack`);
    const face = arFacing(Math.cos(p.face), Math.sin(p.face)), feetY = Y(p.y + p.r * .6);
    const mh = arModOn() ? modHero(dir, arModLook()) : null;
    if (Math.abs(Math.cos(p.face)) > .05) p.modFlip = Math.cos(p.face) > 0;   // the modular art faces left; straight up/down keeps the last side
    arUpr(X(p.x), feetY, () => {
      if (mh) {
        const act = anim === 'run' ? 'walk' : anim, n = mh.cls.frames[act];
        const i = act === 'attack' ? Math.min(n - 1, Math.floor(swing / AR_SWING * n)) : Math.floor(S.t * (act === 'walk' ? 16 : 5)) % n;
        modDrawHero(cx, mh, act, i, X(p.x), feetY, arModK(dir) * sc, !!p.modFlip);
      } else if (img) arSprite(cx, img, anim === 'attack' ? Math.min(7, Math.floor(swing / .35 * 8)) : Math.floor(S.t * (anim === 'run' ? 16 : 8)) % 8, face, X(p.x), feetY, 4.2 * sc, .05);
      else cx.beginPath(), cx.arc(X(p.x), feetY - p.r * sc, p.r * sc, 0, Math.PI * 2), cx.fillStyle = '#e9d8a6', cx.fill();
    });
    g.bar(p.x, p.y + p.r + .45, 1.3, p.hp / maxHp(), '#6cc46a');
    cls.drawPlayer?.(g);
  };
  for (const [ei, e] of S.en.map((e, i) => [i, e]).sort((a, b) => a[1].y - b[1].y)) {
    if (!meDone && p.y <= e.y) drawMe();
    if (e.dead) continue;
    const fill = e.kind === 'mob' ? '#7a2d2a' : e.kind === 'boss' ? '#5b4224' : '#6b5232';
    const fk = e.flash !== undefined ? Math.max(0, 1 - (S.t - e.flash) / .18) : 0, ex0 = e.x;
    const ey0 = e.y, kq = e.kb && vfxOn() ? (S.t - e.kb.at) / e.kb.dur : 1;
    if (kq < 1 && !(e.frozen > 0)) { const jolt = (1 - kq) ** 2; e.x += e.kb.dx * e.kb.k * jolt; e.y += e.kb.dy * e.kb.k * jolt; }   // flinch back, slide home
    g.shadow(e.x, e.y, e.r);
    if (fk) e.x += Math.sin(S.t * 90) * .07 * fk;   // shake only while drawing
    const feetY = Y(e.y + e.r * .6), art = e.kind === 'dummy' ? null : arImg(`monsters/${e.kind === 'boss' ? 'forest_bear' : AR_MOBS[ei % AR_MOBS.length]}`);
    const head = arHead(e), px = X(e.x);
    arUpr(px, feetY, () => {
      if (e.stun > 0) { cx.strokeStyle = '#9fe3ff'; cx.lineWidth = 2; cx.beginPath(); cx.ellipse(px, feetY, e.r * sc, e.r * sc * tk, 0, 0, Math.PI * 2); cx.stroke(); }
      const body = () => {
      if (art) {
        const f = arFacing(p.x - e.x, p.y - e.y), walking = e.kind === 'mob' && !(e.frozen > 0 || e.stun > 0);
        const col = e.wind > 0 ? 4 + Math.min(3, Math.floor((1 - e.wind / P('_pl', 'mobWind')) * 4)) : walking ? Math.floor(S.t * 8 + ei) % 4 : 0;
        arSprite(cx, art, col, f, px, feetY, e.r * 3.3 * sc, .02);
      } else if (e.kind === 'dummy') {              // training post with a straw head
        const u = e.r * sc;
        cx.fillStyle = '#6b4a2a'; cx.strokeStyle = '#2a1c0e'; cx.lineWidth = 2;
        for (const [x, y, w2, h2] of [[-.18, -1.9, .36, 1.9], [-.95, -1.55, 1.9, .28], [-.55, -.18, 1.1, .2]]) { cx.fillRect(px + x * u, feetY + y * u, w2 * u, h2 * u); cx.strokeRect(px + x * u, feetY + y * u, w2 * u, h2 * u); }
        cx.fillStyle = '#c9a55a'; cx.beginPath(); cx.arc(px, feetY - 2.25 * u, .55 * u, 0, Math.PI * 2); cx.fill(); cx.stroke();
      } else { cx.fillStyle = fill; cx.beginPath(); cx.arc(px, feetY - e.r * sc, e.r * sc, 0, Math.PI * 2); cx.fill(); }
      };
      cx.save(); body(); cx.restore();
      if (fk > .25) { cx.save(); cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = Math.min(.8, fk * .8); body(); cx.restore(); }   // hit flash (no canvas filter)
    });
    arUpr(px, feetY, () => {
    if (vfxOn() && (e.st.heat || e.st.burn)) {      // on fire, bigger with more heat
      const big = e.st.heat ? Math.min(1, e.st.heat.n / 10) : .5;
      g.glow(e.x, e.y, e.r * (1.4 + big * .8), '#ff7a2a', .18 + .17 * big);
      if (gdHas('flame')) {   // added together, so where the tongues overlap they merge into one fire (no edge between them)
        const m = GD.meta.flame; cx.save(); cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = .42;
        for (let i = -1; i <= 1; i++) gdFrame(cx, 'flame', (Math.floor(S.t * m.fps) + (i + 1) * 7) % m.frames, '#ff7a2a', X(e.x + i * e.r * .45), Y(e.y + e.r * (i ? .75 : .95)), e.r * (1 + big * .9) * (i ? .8 : 1) * sc);
        cx.restore();
      }
    }
    if (e.st.chill && vfxOn()) g.circle(e.x, e.y - e.r * .75, e.r, `rgba(150,205,255,${Math.min(.5, e.st.chill.n * .1).toFixed(2)})`);
    if (e.frozen > 0) {                             // encased in an ice block
      if (!vfxOn()) g.circle(e.x, e.y, e.r + .08, 'rgba(170,220,255,.45)', '#dff3ff', 2);
      else {
        const R = e.r * 1.35, pts = [[0, -1.35], [.85, -.8], [1.05, .35], [.55, 1], [-.6, 1.05], [-1.05, .3], [-.8, -.75]].map(([a, b]) => [X(e.x + a * R), Y(e.y - e.r * .75 + b * R)]);
        g.glow(e.x, e.y - e.r * .75, R * 1.7, '#9fd4ff', .35);
        cx.beginPath(); pts.forEach((q, i) => i ? cx.lineTo(...q) : cx.moveTo(...q)); cx.closePath();
        cx.fillStyle = 'rgba(170,222,255,.46)'; cx.fill(); cx.strokeStyle = '#e8f7ff'; cx.lineWidth = 2; cx.stroke();
        cx.strokeStyle = 'rgba(255,255,255,.55)'; cx.lineWidth = 1; cx.beginPath();
        for (const i of [0, 2, 5]) { cx.moveTo(...pts[i]); cx.lineTo(X(e.x - R * .15), Y(e.y - e.r * .75 - R * .1)); }
        cx.stroke();
      }
    }
    });
    arUpr(px, feetY, () => {
    g.bar(e.x, e.y - head - .3, Math.max(1.2, e.r * 2), e.hp / e.max, e.kind === 'mob' ? '#e05a4a' : '#d9a441');
    if (e.kind === 'boss') g.text(`${(e.hp / e.max * 100).toFixed(1)}%`, X(e.x), Y(e.y + .15), '#fff', 13);
    let ty = e.y + e.r + .55;
    for (const tg of cls.tags?.(e) || []) {
      g.text(tg.txt, X(e.x), Y(ty), tg.col, 13);
      if (tg.frac !== undefined) g.bar(e.x, ty + .07, .9, tg.frac, tg.col);
      ty += .62;
    }
    if (e.stun > 0) g.text('💫', X(e.x), Y(e.y - head - .45), '#fff', 14);
    });
    e.x = ex0; e.y = ey0;
  }
  if (!meDone) drawMe();
  for (const b of S.gibs || []) {
    cx.save(); cx.globalAlpha = Math.min(1, (1.1 - b.t) * 3); g.shadow(b.x, b.y, b.r * .6);
    cx.translate(X(b.x), Y(b.y - b.z)); cx.rotate(b.a); cx.fillStyle = b.col; cx.strokeStyle = '#1a0e0a'; cx.lineWidth = 1.5;
    cx.beginPath(); cx.moveTo(b.r * sc, 0); cx.lineTo(-b.r * sc * .6, b.r * sc * .7); cx.lineTo(-b.r * sc * .4, -b.r * sc * .6); cx.closePath(); cx.fill(); cx.stroke(); cx.restore();
  }
  for (const q of S.trail || []) g.circle(q.x, q.y, p.r * (1 - q.t * 1.2), `rgba(159,227,255,${(.45 * (1 - q.t / .28)).toFixed(3)})`);
  drawAura('over');
  if (p.say) g.text(p.say.txt, X(p.x), Y(p.y) - 2.5 * sc / tk, p.say.col, 15);
  const ease = x => 1 - (1 - Math.max(0, Math.min(1, x))) ** 3;
  if (S.ult) {                       // ultimate: the world dims, light bursts out of the caster
    const U = S.ult, q = U.t / U.dur, fade = Math.min(1, (1 - q) * 2.5);
    cx.fillStyle = `rgba(3,4,12,${(P('_pl', 'fDark') / 100 * fade).toFixed(3)})`; cx.fillRect(-w, -h, w * 3, h * 3);
    cx.globalCompositeOperation = 'lighter';
    g.glow(p.x, p.y, 4, U.col, .7 * fade);
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2 + U.t * .6, len = 3 + 9 * ease(q * 2.5) * (i % 2 ? 1 : .65);
      cx.fillStyle = hexA(U.col, (.16 * fade).toFixed(3)); cx.beginPath(); cx.moveTo(X(p.x), Y(p.y));
      cx.lineTo(X(p.x + Math.cos(a - .055) * len), Y(p.y + Math.sin(a - .055) * len));
      cx.lineTo(X(p.x + Math.cos(a + .055) * len), Y(p.y + Math.sin(a + .055) * len)); cx.closePath(); cx.fill();
    }
    for (const lag of [0, .12, .24]) { const k = (U.t - lag) / .7; if (k > 0 && k < 1) g.circle(p.x, p.y, 14 * ease(k), null, hexA(U.col, (1 - k).toFixed(3)), 10 * (1 - k) + 1); }
    cx.globalCompositeOperation = 'source-over';
  }
  // per-skill looks, matching the tooltip preview (kind = pvKind of the skill that made the effect)
  const crescent = (x, y, R, a0, a1, col, fade, wMul = 1) => {   // R in px; thick-to-thin arc, white leading edge
    const steps = 16; cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round';
    for (let i = 0; i < steps; i++) {
      const s0 = i / steps, b0 = a0 + (a1 - a0) * s0, b1 = a0 + (a1 - a0) * (s0 + 1 / steps);
      cx.strokeStyle = i > steps - 3 ? `rgba(255,255,255,${(.95 * fade).toFixed(3)})` : hexA(col, (s0 * .9 * fade).toFixed(3));
      cx.lineWidth = (3 + s0 * 9) * Math.min(1.4, sc / 40) * wMul;
      cx.beginPath(); cx.arc(x, y, R, Math.min(b0, b1), Math.max(b0, b1)); cx.stroke();
    }
    cx.globalCompositeOperation = 'source-over';
  };
  const diamond = (x, y, s, fill) => { cx.fillStyle = fill; cx.beginPath(); cx.moveTo(X(x), Y(y - s * 1.4)); cx.lineTo(X(x + s), Y(y)); cx.lineTo(X(x), Y(y + s)); cx.lineTo(X(x - s), Y(y)); cx.closePath(); cx.fill(); };
  const jag = (A2, B, col, w, a) => {   // lightning, re-rolled every frame
    const L = Math.hypot(B.x - A2.x, B.y - A2.y) || 1, nx = -(B.y - A2.y) / L, ny = (B.x - A2.x) / L, n = Math.max(4, Math.round(L * 2));
    const pts = [A2]; for (let i = 1; i < n; i++) { const o = (Math.random() - .5) * .55; pts.push({ x: A2.x + (B.x - A2.x) * i / n + nx * o, y: A2.y + (B.y - A2.y) * i / n + ny * o }); } pts.push(B);
    cx.globalCompositeOperation = 'lighter'; cx.lineJoin = 'round'; cx.lineCap = 'round';
    for (const [ww, c] of [[w * 3 + 4, hexA(col, (.3 * a).toFixed(3))], [Math.max(1.5, w * .6), `rgba(255,255,255,${a.toFixed(3)})`]]) {
      cx.strokeStyle = c; cx.lineWidth = ww; cx.beginPath(); pts.forEach((q, i) => i ? cx.lineTo(X(q.x), Y(q.y)) : cx.moveTo(X(q.x), Y(q.y))); cx.stroke();
    }
    cx.globalCompositeOperation = 'source-over';
  };
  for (const o of S.obj) {            // homing projectiles: tapering curved tail + head
    if (o.shape !== 'homing') continue;
    const pts = [...o.trail, o], fat = [0, .75, 1, 1.45][o.tier] || 1, oc = o.tier === 3 ? awake(o.sk) : o.col;
    cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      const q = i / (pts.length - 1);
      g.line(pts[i - 1], pts[i], hexA(oc, (.5 * q).toFixed(3)), (2 + q * 7) * fat);
      g.line(pts[i - 1], pts[i], `rgba(255,255,255,${(.6 * q * q).toFixed(3)})`, (.5 + q * 2) * fat);
    }
    cx.globalCompositeOperation = 'source-over';
    if (o.look === 'needle') {
      g.glow(o.x, o.y, .45 * fat, oc, .8);
      cx.save(); cx.translate(X(o.x), Y(o.y)); cx.rotate(o.a); cx.fillStyle = '#eaf7ff';
      cx.beginPath(); cx.moveTo(.45 * sc, 0); cx.lineTo(0, -.11 * sc); cx.lineTo(-.3 * sc, 0); cx.lineTo(0, .11 * sc); cx.closePath(); cx.fill(); cx.restore();
    } else { g.glow(o.x, o.y, .55 * fat, oc, .9); g.circle(o.x, o.y, .11, '#fff6dc'); }
  }
  // Godot flipbooks first, so damage numbers stay on top
  for (const f of S.fx) {
    if (f.k !== 'mbolt' || !gdHas('mbolt')) continue;   // mage bolt in flight; head at 0.31 of the frame ahead of its centre
    const m = GD.meta.mbolt, q = Math.min(1, (f.life - f.ttl) / f.life) ** 1.6, d = 3.6 * sc * f.big;   // eased in
    if (S.t - f.ring > .06 && q < .95) { f.ring = S.t; arBook('mring', f.x1 + (f.x2 - f.x1) * q, f.y1 + (f.y2 - f.y1) * q, .3 * f.big, f.col, { ang: f.ang, sq: .35, arc: 1 }); }
    const hx = X(f.x1 + (f.x2 - f.x1) * q), hy = Y(f.y1 + (f.y2 - f.y1) * q), ang = Math.atan2(Y(f.y2) - Y(f.y1), X(f.x2) - X(f.x1));
    // The tail never reaches back past the launch point (else it trails behind the caster). It fades out towards the
    // launch point instead of being cut straight there (a square end showed at the staff tip, owner 2026-12-11):
    // drawn into a scratch canvas with the same transform, masked by a gradient along the flight, then added on.
    const tc = arBoltCv ||= document.createElement('canvas');
    if (tc.width !== cv.width || tc.height !== cv.height) { tc.width = cv.width; tc.height = cv.height; }
    const t = tc.getContext('2d'), M = cx.getTransform();
    t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, tc.width, tc.height);
    t.setTransform(M);
    gdFrame(t, 'mbolt', Math.floor(S.t * m.fps) % m.frames, f.col, hx - Math.cos(ang) * d * .31, hy - Math.sin(ang) * d * .31, d, ang);
    const x0 = X(f.x1), y0 = Y(f.y1), fade = d * .45, gr = t.createLinearGradient(x0, y0, x0 + Math.cos(ang) * fade, y0 + Math.sin(ang) * fade);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)');
    t.globalCompositeOperation = 'destination-in'; t.fillStyle = gr;
    t.fillRect(-1e4, -1e4, 2e4, 2e4);
    cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.globalCompositeOperation = 'lighter';   // glows on the dark floor
    cx.drawImage(tc, 0, 0);
    cx.restore();
  }
  for (const f of S.fx) {
    const el = f.life - f.ttl;
    if (f.k !== 'book' || el < f.delay || !gdHas(f.name)) continue;
    const m = GD.meta[f.name], i = Math.min(m.frames - 1, Math.floor((el - f.delay) * m.fps));
    gdFrame(cx, f.name, f.rev ? m.frames - 1 - i : i, f.col, X(f.x), Y(f.y), f.r * sc * 2 / m.rad, f.ang || 0, f.flip, f.sq || 1);
  }
  for (const f of S.fx) {
    const a = Math.max(0, f.ttl / f.life), k = 1 - a, el = f.life - f.ttl;
    if (f.k === 'grow') {
      const R = f.r * (.55 + .55 * ease(k / .6));
      cx.globalCompositeOperation = 'lighter';
      cx.save(); cx.setLineDash([.22 * sc, .16 * sc]); cx.lineDashOffset = -S.t * 3 * sc;
      g.circle(f.x, f.y, R * 1.08, null, hexA(f.col, (.9 * a).toFixed(3)), 3); cx.restore();
      if (f.tier === 3) {
        g.circle(f.x, f.y, f.r * (1 + .45 * ease(k)), null, hexA(f.col, (.7 * a).toFixed(3)), 6 * a + 1);
        arUpr(X(f.x), Y(f.y), () => {
        const wd = Math.min(1.1, f.r * .5) * sc * a, top = Y(f.y - 4.5), gr = cx.createLinearGradient(0, Y(f.y), 0, top);
        gr.addColorStop(0, hexA(f.col, (.75 * a).toFixed(3))); gr.addColorStop(1, hexA(f.col, 0));
        cx.fillStyle = gr; cx.fillRect(X(f.x) - wd / 2, top, wd, Y(f.y) - top);
        cx.fillStyle = `rgba(255,255,255,${(.5 * a).toFixed(3)})`; cx.fillRect(X(f.x) - wd / 10, Y(f.y - 3), wd / 5, 3 * sc);
        });
        g.glow(f.x, f.y, f.r * .8, f.col, .45 * a);
      }
      cx.globalCompositeOperation = 'source-over';
      continue;
    }
    if (f.k === 'arc') {
      if (f.book) continue;
      const h = f.half * Math.PI / 180, sw = Math.min(1, k / .45), fade = k < .45 ? 1 : 1 - (k - .45) / .55;
      if (f.kind === 'claw') {          // three parallel claw marks across the front
        const R = f.r * .7, fx0 = f.x + Math.cos(f.a) * R, fy0 = f.y + Math.sin(f.a) * R, px = -Math.sin(f.a), py = Math.cos(f.a);
        cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round';
        for (let i = -1; i <= 1; i++) {
          const kk = Math.min(1, Math.max(0, (k - (i + 1) * .08) / .3)); if (kk <= 0) continue;
          const sx = fx0 + px * i * .45 - Math.cos(f.a + .5) * .9, sy = fy0 + py * i * .45 - Math.sin(f.a + .5) * .9;
          const ex = sx + Math.cos(f.a + .5) * 1.8 * kk, ey = sy + Math.sin(f.a + .5) * 1.8 * kk;
          g.line({ x: sx, y: sy }, { x: ex, y: ey }, hexA(f.col, (.5 * fade).toFixed(3)), 9); g.line({ x: sx, y: sy }, { x: ex, y: ey }, `rgba(255,255,255,${fade.toFixed(3)})`, 3);
        }
        cx.globalCompositeOperation = 'source-over';
        continue;
      }
      const a0 = f.a - h * f.dir, a1 = a0 + 2 * h * f.dir * ease(sw), R = f.r * sc * .82;
      cx.globalAlpha = .22 * fade; cx.fillStyle = hexA(f.col, .5); cx.beginPath(); cx.moveTo(X(f.x), Y(f.y));
      cx.arc(X(f.x), Y(f.y), f.r * sc, Math.min(a0, a1), Math.max(a0, a1)); cx.closePath(); cx.fill(); cx.globalAlpha = 1;
      crescent(X(f.x), Y(f.y), R, a0, a1, f.col, fade);
      if (f.kind === 'cross' || f.kind === 'execute') {   // second cut the other way: an X
        const k2 = Math.max(0, (k - .18) / .82), b0 = f.a + h * f.dir, b1 = b0 - 2 * h * f.dir * ease(Math.min(1, k2 / .45));
        if (k2 > 0) crescent(X(f.x), Y(f.y), R * .9, b0, b1, f.col, k2 < .45 ? 1 : 1 - (k2 - .45) / .55);
      }
      if (f.kind === 'smash') {          // the shield lands: ground crack + dust in front
        const fx0 = f.x + Math.cos(f.a) * f.r * .7, fy0 = f.y + Math.sin(f.a) * f.r * .7;
        g.glow(fx0, fy0, f.r * .8, '#fff0c0', .6 * fade);
        cx.strokeStyle = `rgba(40,30,20,${(.8 * fade).toFixed(3)})`; cx.lineWidth = 2;
        for (let i = 0; i < 5; i++) { const aa = f.a + (i - 2) * .5; cx.beginPath(); cx.moveTo(X(fx0), Y(fy0)); cx.lineTo(X(fx0 + Math.cos(aa) * .9), Y(fy0 + Math.sin(aa) * .9)); cx.stroke(); }
      }
    } else if (f.k === 'ring') {
      if (el < f.delay) {                // waiting for what brings it (meteor drop / flying shot)
        if (f.fall) {                    // meteor falling in from the top-right, flame trail
          const kk = el / f.delay, sx = f.x + 3, sy = f.y - 6;
          for (let i = 6; i >= 0; i--) { const q = Math.max(0, kk - i * .05); g.glow(sx + (f.x - sx) * q, sy + (f.y - sy) * q, .55 - i * .06, i ? '#ff7a2a' : '#fff2c0', .9 - i * .1); }
        }
        continue;
      }
      if (f.book) continue;          // the Godot sheet draws this explosion
      const kr = Math.min(1, (el - f.delay) / (f.life - f.delay)), ar = 1 - kr;
      if (f.kind === 'taunt') {          // pull: rings closing in, then a shout
        for (let i = 0; i < 3; i++) { const q = Math.min(1, Math.max(0, kr * 1.4 - i * .18)); if (q <= 0 || q >= 1) continue;
          cx.strokeStyle = hexA(f.col, ((1 - q) * .9).toFixed(3)); cx.lineWidth = 3; cx.beginPath(); cx.arc(X(f.x), Y(f.y), f.r * (1 - q * .8) * sc, 0, Math.PI * 2); cx.stroke(); }
        g.text('❗', X(f.x), Y(f.y - 1.2), '#fff', 18);
        continue;
      }
      if (f.kind === 'buff') {           // shield bubble with a sweeping shine
        const R = f.r * ease(kr / .4) * (1 + .05 * Math.sin(S.t * 10));
        g.glow(f.x, f.y, R * 1.2, f.col, .45 * ar);
        cx.save(); cx.beginPath(); cx.arc(X(f.x), Y(f.y), R * sc, 0, Math.PI * 2);
        cx.strokeStyle = hexA(f.col, ar.toFixed(3)); cx.lineWidth = 3; cx.stroke(); cx.clip();
        const sx = f.x - R + 2 * R * kr; cx.strokeStyle = `rgba(255,255,255,${(.5 * ar).toFixed(3)})`; cx.lineWidth = 6;
        cx.beginPath(); cx.moveTo(X(sx), Y(f.y - R)); cx.lineTo(X(sx - R * .6), Y(f.y + R)); cx.stroke(); cx.restore();
        continue;
      }
      if (f.kind === 'lockon' || f.kind === 'snipe') {   // crosshair snapping onto the target
        const R = f.r * (1.8 - .8 * ease(kr / .35)); cx.strokeStyle = `rgba(255,90,106,${ar.toFixed(3)})`; cx.lineWidth = 2;
        cx.beginPath(); cx.arc(X(f.x), Y(f.y), R * sc, 0, Math.PI * 2); cx.stroke();
        for (let i = 0; i < 4; i++) { const aa = i * Math.PI / 2; cx.beginPath(); cx.moveTo(X(f.x + Math.cos(aa) * (R - .25)), Y(f.y + Math.sin(aa) * (R - .25))); cx.lineTo(X(f.x + Math.cos(aa) * (R + .3)), Y(f.y + Math.sin(aa) * (R + .3))); cx.stroke(); }
        g.glow(f.x, f.y, .5, '#ff5a6a', .6 * ar);
        continue;
      }
      // shockwave (every other kind), dressed per kind
      const r = f.r * (.2 + .8 * ease(kr / .8));
      const hot = f.kind === 'fireball' || f.kind === 'mines' || f.kind === 'bomb' || f.kind === 'turret' || f.kind === 'rain' || f.kind === 'sun';
      g.glow(f.x, f.y, r, f.col, .3 * ar);
      if (hot) { g.glow(f.x, f.y, r * .8, '#ffb040', .8 * ar); g.glow(f.x, f.y, r * .35, '#fff2c0', .9 * ar); }
      if (f.kind === 'execute' || f.kind === 'flurry') { g.glow(f.x, f.y, r, '#9a4dff', .5 * ar); if (f.r < 2) g.text('💀', X(f.x), Y(f.y - .9 - kr * .6), '#fff', 15); }
      cx.globalCompositeOperation = 'lighter';
      cx.strokeStyle = hexA(f.col, (.35 * ar).toFixed(3)); cx.lineWidth = 12 * ar + 2; cx.beginPath(); cx.arc(X(f.x), Y(f.y), r * sc, 0, Math.PI * 2); cx.stroke();
      cx.strokeStyle = `rgba(255,255,255,${(.8 * ar).toFixed(3)})`; cx.lineWidth = 3 * ar + .5; cx.beginPath(); cx.arc(X(f.x), Y(f.y), r * sc, 0, Math.PI * 2); cx.stroke();
      cx.globalCompositeOperation = 'source-over';
      if (AR_ICE[f.kind]) {              // ice crystals push up around the ring
        const n = Math.max(6, Math.round(f.r * 4)), up = Math.sin(Math.min(1, kr * 1.3) * Math.PI);
        for (let i = 0; i < n; i++) { const aa = i / n * Math.PI * 2 + f.x; diamond(f.x + Math.cos(aa) * f.r * .75, f.y + Math.sin(aa) * f.r * .75, .22 * up + .02, `rgba(200,235,255,${(.8 * ar).toFixed(3)})`); }
      }
    } else if (f.k === 'line') {
      const ly = arLiftY(f.lift || 0), A2 = { x: f.x1, y: f.y1 - ly }, B = { x: f.x2, y: f.y2 - ly }, L = Math.hypot(B.x - A2.x, B.y - A2.y) || 1, dx = (B.x - A2.x) / L, dy = (B.y - A2.y) / L;
      if (f.T) {                          // flying: shot / fireball / needle / orb / grenade / falling rocket
        const kk = el / f.T, lob = f.kind === 'bomb' ? Math.min(2.5, L * .35) : 0;
        const at = q => ({ x: A2.x + (B.x - A2.x) * q, y: A2.y + (B.y - A2.y) * q - Math.sin(q * Math.PI) * lob });
        if (kk < 1) {
          const big = f.kind === 'fireball' ? .5 : f.kind === 'orb' ? .42 : f.kind === 'bomb' ? .22 : .16;
          const tc = f.kind === 'fireball' ? '#ff8a3a' : f.col;
          for (let i = 6; i >= 1; i--) { const q = Math.max(0, kk - i * .05), P2 = at(q); g.glow(P2.x, P2.y, big * (1.6 - i * .15), tc, (1 - i / 7) * .55); }
          const H = at(kk);
          if (f.kind === 'needles' || big < .2) {   // thin streak: needle / bullet
            const tl = f.kind === 'needles' ? .8 : .55;
            g.line({ x: H.x - dx * tl, y: H.y - dy * tl }, H, hexA(f.col, .6), 6); g.line({ x: H.x - dx * tl, y: H.y - dy * tl }, H, f.kind === 'needles' ? '#eaf7ff' : '#fff6d0', 2);
          } else if (f.kind === 'bomb') { g.circle(H.x, H.y, .2, '#333', '#111', 1); g.glow(H.x + .12, H.y - .2, .18, '#ffd060', Math.sin(S.t * 40) > 0 ? 1 : .3); }
          else {
            g.glow(H.x, H.y, big * 1.8, tc, .8); g.circle(H.x, H.y, big * .5, '#fff6dc');
            if (f.kind === 'fireball') arPart({ x: H.x, y: H.y, vx: (Math.random() - .5) * 2, vy: -1 - Math.random() * 2, col: '#ff9a3a', life: .3, w: 2, drag: 1 });
            if (f.kind === 'orb') for (let i = 0; i < 3; i++) { const aa = Math.random() * 6.28; jag(H, { x: H.x + Math.cos(aa) * .9, y: H.y + Math.sin(aa) * .9 }, f.col, 1, .8); }
          }
        } else if (!S.fx.some(o => o.k === 'book' && Math.hypot(o.x - B.x, o.y - B.y) < .8)) {   // landed
          const q = (el - f.T) / (f.life - f.T), R = f.kind === 'fireball' ? 1.3 : f.kind === 'orb' ? .9 : .55;
          g.glow(B.x, B.y, R * (.6 + q), f.kind === 'fireball' ? '#ff9a3a' : f.col, (1 - q) * .9); g.glow(B.x, B.y, R * .4, '#ffffff', (1 - q) * .8);
        }
        continue;
      }
      if (f.bolt) { jag(A2, B, f.col, f.w, a); g.glow(B.x, B.y, .9, f.col, .8 * a); continue; }   // bolts and beams stretch: code
      // beam: wide glow, white core, a bright head running to the target (dash: afterimage streak)
      cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round';
      g.line(A2, B, hexA(f.col, (.28 * a).toFixed(3)), f.w * 2.6 + 3);
      g.line(A2, B, hexA(f.col, (.9 * a).toFixed(3)), Math.max(1.2, f.w * .8));
      g.line(A2, B, `rgba(255,255,255,${(.7 * a).toFixed(3)})`, Math.max(.8, f.w * .3));
      const hk = ease(k / .35); if (hk < 1) g.glow(A2.x + (B.x - A2.x) * hk, A2.y + (B.y - A2.y) * hk, .5 + f.w * .06, '#ffffff', .9);
      g.glow(B.x, B.y, .5 + f.w * .08, f.col, .7 * a);
      if (f.kind === 'dash') for (let i = 1; i <= 4; i++) { const q = i / 5; g.circle(A2.x + (B.x - A2.x) * q, A2.y + (B.y - A2.y) * q, .38, hexA(f.col, (.25 * a * q).toFixed(3))); }
      cx.globalCompositeOperation = 'source-over';
    } else if (f.k === 'num') {        // pops in big, then settles while it rises
      const s2 = f.pop ? 1 + .45 * Math.max(0, 1 - k / .15) : 1;
      cx.globalAlpha = Math.min(1, a * 1.5); g.text(f.txt, X(f.x), Y(f.y) - 1.3 * sc / tk, f.col, f.size * s2); cx.globalAlpha = 1;   // lifted above the standing body
    }
  }
  // smoke and debris first (normal blend), then everything that shines (additive)
  for (const q of S.parts || []) {
    const a = 1 - q.t / q.life;
    if (q.k === 'smoke') {
      const R = (q.w + (q.grow || 0) * (q.t / q.life)) * sc, gr = cx.createRadialGradient(X(q.x), Y(q.y), 0, X(q.x), Y(q.y), Math.max(1, R));
      gr.addColorStop(0, hexA(q.col, (a * (q.alpha ?? .6)).toFixed(3))); gr.addColorStop(1, hexA(q.col, 0));
      cx.fillStyle = gr; cx.beginPath(); cx.arc(X(q.x), Y(q.y), R, 0, Math.PI * 2); cx.fill();
    } else if (q.k === 'chunk') { cx.fillStyle = hexA(q.col, Math.min(1, a * 2).toFixed(3)); const s2 = q.w * sc; cx.fillRect(X(q.x) - s2 / 2, Y(q.y) - s2 / 2, s2, s2); }
  }
  cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round';
  for (const q of S.parts || []) {
    const a = 1 - q.t / q.life, px = X(q.x), py = Y(q.y);
    if (q.k === 'smoke' || q.k === 'chunk') continue;
    if (q.k === 'ember') {
      // a spark, not a ball: a thin flickering streak along its flight that sways, shrinks and cools
      const fl = .55 + .45 * Math.sin(q.t * 37 + q.x * 9), R = q.w * sc * (.4 + .8 * a);
      const sw = Math.sin(q.t * 9 + q.y * 5) * .35, vx = (q.vx || 0) + sw, vy = q.vy || -1, v = Math.hypot(vx, vy) || 1;
      const len = R * (2.5 + Math.min(4, v)), tx = px - vx / v * len, ty = py - vy / v * len;
      const hot = a > .5 ? q.col : a > .25 ? '#ff7a2a' : '#d2401c';
      cx.strokeStyle = hexA(hot, (a * fl * .35).toFixed(3)); cx.lineWidth = R * 1.6;
      cx.beginPath(); cx.moveTo(tx, ty); cx.lineTo(px, py); cx.stroke();
      cx.strokeStyle = hexA(a > .4 ? '#fff0c0' : hot, (a * fl).toFixed(3)); cx.lineWidth = Math.max(.8, R * .6);
      cx.beginPath(); cx.moveTo((px + tx) / 2, (py + ty) / 2); cx.lineTo(px, py); cx.stroke();
    } else if (q.k === 'star') {         // four-point twinkle
      const R = q.w * sc * (.5 + .5 * Math.sin(Math.min(1, q.t / q.life) * Math.PI)) * 1.6;
      cx.strokeStyle = hexA(q.col, a.toFixed(3)); cx.lineWidth = 1.5;
      cx.beginPath(); cx.moveTo(px - R, py); cx.lineTo(px + R, py); cx.moveTo(px, py - R); cx.lineTo(px, py + R); cx.stroke();
      cx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`; cx.beginPath(); cx.arc(px, py, Math.max(1, R * .18), 0, Math.PI * 2); cx.fill();
    } else if (q.k === 'shard') {
      const R = q.w * sc, an = q.t * q.spin; cx.save(); cx.translate(px, py); cx.rotate(an);
      cx.fillStyle = hexA(q.col, a.toFixed(3)); cx.beginPath(); cx.moveTo(0, -R * 1.6); cx.lineTo(R * .5, 0); cx.lineTo(0, R * 1.6); cx.lineTo(-R * .5, 0); cx.closePath(); cx.fill(); cx.restore();
    } else if (q.k === 'zap') {          // short jagged crackle, re-rolled each frame
      let x = px, y = py; const st = q.w * sc / 4; cx.strokeStyle = hexA(q.col, a.toFixed(3)); cx.lineWidth = 2; cx.beginPath(); cx.moveTo(x, y);
      for (let i = 0; i < 4; i++) { x += Math.cos(q.ang) * st + rnd(-st, st) * .7; y += Math.sin(q.ang) * st + rnd(-st, st) * .7; cx.lineTo(x, y); } cx.stroke();
      cx.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`; cx.lineWidth = .8; cx.stroke();
    } else if (q.k === 'wisp') {
      const R = q.w * sc * (1.4 - a * .4), wx = px + Math.sin(q.t * 7 + q.ph) * sc * .15;
      cx.fillStyle = hexA(q.col, (a * .55).toFixed(3)); cx.beginPath(); cx.arc(wx, py, R, 0, Math.PI * 2); cx.fill();
    } else {                             // spark streak
      cx.strokeStyle = hexA(q.col, a.toFixed(3)); cx.lineWidth = q.w;
      cx.beginPath(); cx.moveTo(px, py); cx.lineTo(X(q.x - q.vx * .03), Y(q.y - q.vy * .03)); cx.stroke();
    }
  }
  cx.globalCompositeOperation = 'source-over';
  // bloom: a small, contrast-crushed copy of the frame (only bright things survive) blurred back on top
  if (vfxOn() && D.arena.bloom === true) {
    const bw = Math.max(1, cv.width >> 2), bh = Math.max(1, cv.height >> 2);
    arBloom ||= document.createElement('canvas');
    if (arBloom.width !== bw || arBloom.height !== bh) { arBloom.width = bw; arBloom.height = bh; }
    const bx = arBloom.getContext('2d'); bx.setTransform(1, 0, 0, 1, 0, 0); bx.globalAlpha = 1; bx.globalCompositeOperation = 'copy';
    bx.imageSmoothingEnabled = true; bx.drawImage(cv, 0, 0, bw, bh);
    bx.globalCompositeOperation = 'multiply'; bx.drawImage(arBloom, 0, 0); bx.drawImage(arBloom, 0, 0);   // squaring keeps only the bright parts
    cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = .7; cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
    cx.drawImage(arBloom, 0, 0, cv.width, cv.height); cx.restore();
  }
  // vignette over the arena
  const vg = cx.createRadialGradient(X(AW / 2), Y(AH / 2), AH * sc * .45, X(AW / 2), Y(AH / 2), AW * sc * .62);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.45)'); cx.fillStyle = vg; cx.fillRect(X(0), Y(0), AW * sc, AH * sc);
  // HUD top-left
  cx.setTransform(dpr, 0, 0, dpr, 0, 0); arUp = true;
  const hx = 10; let hy = 20;
  const lines = [[`HP ${fmt(p.hp)} / ${fmt(maxHp())}`, '#9be39a'], ...(cls.hud?.() || []),
    [`แดช (Space) ${p.dashCd > 0 ? fmt1(p.dashCd) + ' วิ' : 'พร้อม'} · คอมโบตี ${p.combo % 3 || (p.combo ? 3 : 0)}/3`, '#cfd8d0']];
  lines.push([`ขั้นสกิล: ${[['L', 'สายซ้าย'], ['M', 'กลาง'], ['X', 'ขวา']].map(([l, t]) => `${t} ${'★'.repeat(lineTier(l))}`).join(' · ')}`, '#f3cf7a']);
  for (const [s, col] of lines) { g.text(s, hx, hy, col, 13, 'left'); hy += 18; }
  if (S.ult) {
    const U = S.ult, q = U.t / U.dur;
    cx.globalAlpha = Math.min(1, (1 - q) * 3);
    g.text(U.name, w / 2, h * .28, U.col, Math.round(38 + 26 * Math.max(0, 1 - U.t / .15)));
    cx.globalAlpha = 1;
  }
  if (p.dead) g.text('ล้ม — ฟื้นใน 2 วิ', w / 2, h / 2, '#ff8a7a', 22);
  arUp = false;
}

// ---- hotbar + panel ----
function arActives() {
  const d = C(); if (!d) return [];
  return d.order.filter(id => byId(id) && rk(id) > 0);
}
function arBuildBar() {
  const bar = document.getElementById('arBar');
  const ids = arActives();
  bar.innerHTML = ids.length ? ids.map((id, i) => {
    const n = byId(id), u = picUrl(n);
    return `<div class="arSlot" data-id="${id}" title="${esc(n.name)} — ${esc(n.desc)}">${u ? `<img src="${u}">` : esc(n.icon)}<span class="k">${AR_KEYS[i] || ''}</span><div class="cd"></div><span class="cdn"></span></div>`;
  }).join('') : '<span class="help">ยังไม่มีสกิลกดใช้ — อัปสกิลในโหมด "🎮 ลองอัป" หรือติ๊ก "เปิดทุกสกิลแรงก์เต็ม" ในแผงขวา</span>';
  bar.querySelectorAll('.arSlot').forEach(el => el.onmousedown = ev => { ev.preventDefault(); useSkill(el.dataset.id); });
}
function arUpdateBar() {
  document.querySelectorAll('#arBar .arSlot').forEach(el => {
    const id = el.dataset.id, c = S.cd[id] || 0, full = P(id, 'cd') * (C().cdMult?.(id) ?? 1) || 1;
    el.querySelector('.cd').style.setProperty('--p', c > 0 ? Math.min(100, c / full * 100).toFixed(1) + '%' : '0%');
    el.querySelector('.cdn').textContent = c > 0 ? (c >= 10 ? Math.ceil(c) : c.toFixed(1)) : '';
    el.classList.toggle('no', !!C().blocked?.(id));
    let st = el.querySelector('.tier');
    if (!st) { st = el.appendChild(document.createElement('span')); st.className = 'tier'; st.style.cssText = 'position:absolute;left:0;right:0;top:-1px;font-size:9px;line-height:1;text-align:center;color:#ffd75a;text-shadow:0 0 3px #000;pointer-events:none'; }
    st.textContent = '★'.repeat(skTier(id));
  });
}
function arPanel() {
  const d = C(), cls = CLASSES.find(c => c.id === D.cls).name;
  if (!d) { panel.innerHTML = `<h2>⚔️ ลานจำลอง — ${esc(cls)} <small style="opacity:.5;font-weight:400">รุ่น 14</small></h2><div class="help">ยังไม่มีผลสกิลของอาชีพนี้ในลาน</div>`; return; }
  const nodeIds = ['R', ...d.order, ...Object.keys(d.sk).filter(k => !d.sk[k].act && k !== 'R' && k !== 'CAP'), 'CAP']
    .filter((k, i, a) => a.indexOf(k) === i && byId(k) && Object.keys(d.sk[k]?.p || {}).length);
  const groups = [['_pl', AR_PL.name], ['_res', d._res.name], ...nodeIds.map(k => [k, (d.sk[k].act ? '' : '○ ') + byId(k).name])];
  if (!groups.some(g => g[0] === arSelP)) arSelP = '_pl';
  const noFx = T().nodes.filter(n => rk(n.id) > 0 && !d.sk[n.id]).map(n => esc(n.name));
  panel.innerHTML = `<h2>⚔️ ลานจำลอง — ${esc(cls)} <small style="opacity:.5;font-weight:400">รุ่น 14</small></h2>
    <label class="ck"><input type="checkbox" id="arAll" ${D.arena.all ? 'checked' : ''}> เปิดทุกสกิลแรงก์เต็ม (ไม่สนแต้ม)</label>
    <div class="help" style="margin:2px 0 6px">${D.arena.all ? 'ใช้ทุกสกิลที่แรงก์สูงสุด' : 'ใช้แรงก์จากโหมด 🎮 ลองอัป'}</div>
    <div class="tagrow">
      <label><input type="checkbox" id="arDum" ${D.arena.dummies ? 'checked' : ''}> หุ่นไม้ 5 ตัว</label>
      <label><input type="checkbox" id="arBoss" ${D.arena.boss ? 'checked' : ''}> หุ่นบอส</label>
      <label><input type="checkbox" id="arMobs" ${D.arena.mobs ? 'checked' : ''}> มอนตีกลับ</label>
      <label><input type="checkbox" id="arVfx" ${vfxOn() ? 'checked' : ''}> VFX จัดเต็ม (อนุภาค แสงเรือง จอสั่น)</label>
      <label><input type="checkbox" id="arFeel" ${feelOn() ? 'checked' : ''}> แรงกระแทก (หยุดภาพ จอวาบ ซูม จอมืดตอนอัลติ)</label>
      <label>ขั้นภาพสกิล <select id="arTier">${[[0, 'ตามแต้มในสาย'], [1, 'ดูขั้น 1'], [2, 'ดูขั้น 2'], [3, 'ดูขั้น 3']].map(([v, t]) => `<option value="${v}" ${(D.arena.tier || 0) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label><input type="checkbox" id="arBloom" ${D.arena.bloom === true ? 'checked' : ''}> แสงเรืองฟุ้ง (bloom, ปิดไว้ก่อน)</label>
      <label><input type="checkbox" id="arGodot" ${D.arena.godot !== false ? 'checked' : ''}> ใช้ภาพ Godot (ทุกสกิล)</label>
      <label><input type="checkbox" id="arAura" ${D.arena.aura !== false ? 'checked' : ''}> วงเวทใต้ตัว</label>
    </div>
    <h3>🧍 ตัวละคร</h3><div id="arMod"></div>
    <div class="row" style="margin-top:6px"><button class="btn" id="arReset">↺ เริ่มลานใหม่</button><button class="btn" id="arMReset">ล้างมิเตอร์</button></div>
    <h3>📊 มิเตอร์ดาเมจ</h3><div id="arMeter" class="arMeter"></div>
    <h3>🔗 คอมโบล่าสุด</h3><div id="arLog" class="arLog"></div>
    <h3>🔢 ตัวเลขสกิล (ตัวอย่าง ปรับได้)</h3>
    <select id="arPSel">${groups.map(([k, n]) => `<option value="${k}" ${k === arSelP ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
    <div id="arPF"></div>
    <h3>วิธีเล่น</h3>
    <div class="help"><b>WASD</b> หรือ <b>คลิกขวา</b> = เดิน · <b>คลิกซ้ายค้าง</b> = ตีธรรมดา (หันตามเมาส์)<br>
      <b>Space</b> = แดช (หลบตอนมอนง้างใกล้ตีโดน = Perfect Dodge)<br>
      <b>1–9 0 Q E R F</b> = สกิลตามช่องล่างจอ (คลิกช่องก็ได้) · สกิลที่วางพื้น/เล็งเป้า ใช้ตำแหน่งเมาส์<br>
      หุ่นไม้/หุ่นบอสไม่ตีกลับ เลือดเต็มเองเมื่อไม่โดนตี 5/8 วิ · เลือดหมด = เต็มใหม่ · ไม่มีระบบ MP<br>
      ${noFx.length ? `สกิลที่อัปแล้วแต่ยังไม่มีผลในลาน: ${noFx.join(', ')}` : ''}</div>`;
  $('#arAll').onchange = e => { D.arena.all = e.target.checked; save(); S.pl.hp = Math.min(S.pl.hp, maxHp()); arPanel(); arBuildBar(); arenaFoot(); };
  $('#arDum').onchange = e => { D.arena.dummies = e.target.checked; save(); arenaSpawn(); };
  $('#arBoss').onchange = e => { D.arena.boss = e.target.checked; save(); arenaSpawn(); };
  $('#arMobs').onchange = e => { D.arena.mobs = e.target.checked; save(); arenaSpawn(); };
  $('#arVfx').onchange = e => { D.arena.vfx = e.target.checked; save(); S.shake = 0; };
  $('#arFeel').onchange = e => { D.arena.feel = e.target.checked; save(); S.stop = 0; S.flash = S.zoom = S.ult = null; };
  $('#arTier').onchange = e => { D.arena.tier = +e.target.value; save(); };
  $('#arBloom').onchange = e => { D.arena.bloom = e.target.checked; save(); };
  $('#arGodot').onchange = e => { D.arena.godot = e.target.checked; save(); };
  $('#arAura').onchange = e => { D.arena.aura = e.target.checked; save(); };
  arModPanel();
  $('#arReset').onclick = () => { arenaReset(); arBuildBar(); };
  $('#arMReset').onclick = () => { S.meter = { rows: {}, first: S.t, last: -99, total: 0 }; arPanelT = 0; };
  $('#arPSel').onchange = e => { arSelP = e.target.value; arParamFields(); };
  arParamFields(); arPanelT = 0;
}
// the release-point picker: the chosen attack frame with a cross where the weapon lets go
function arRelDraw() {
  const cv = $('#arRelCv'); if (!cv) return;
  const dir = AR_HERO[D.cls], h = arModOn() ? modHero(dir, arModLook()) : null, r = arModRelOf(dir);
  $('#arRelF').textContent = `เฟรม ${r.f + 1} / 16`;
  if (!h) { cv.style.display = 'none'; $('#arRelTxt').textContent = 'รอภาพตัวละครแยกชิ้น'; return; }
  const [cw, ch] = h.cls.cell.attack, H = ch + MOD_TOP, k = Math.min(250 / cw, 1), x = cv.getContext('2d');
  cv.style.display = 'block'; cv.width = Math.round(cw * k); cv.height = Math.round(H * k); cv.dataset.k = k;
  x.drawImage(h.sheets.attack, (r.f % MOD_COLS) * cw, Math.floor(r.f / MOD_COLS) * H, cw, H, 0, 0, cv.width, cv.height);
  const [fx, fy] = h.cls.feet.attack;
  x.fillStyle = '#6cc46a'; x.beginPath(); x.arc(fx * k, (fy + MOD_TOP) * k, 3, 0, 7); x.fill();
  x.strokeStyle = '#ff4a4a'; x.lineWidth = 2; x.beginPath();
  x.moveTo(r.x * k - 8, r.y * k); x.lineTo(r.x * k + 8, r.y * k); x.moveTo(r.x * k, r.y * k - 8); x.lineTo(r.x * k, r.y * k + 8); x.stroke();
  const u = arModK(dir);
  $('#arRelTxt').innerHTML = `ออกหลังกด <b>${(r.f / h.cls.frames.attack * AR_SWING).toFixed(2)}</b> วิ · ยื่นหน้า <b>${((fx - r.x) * u).toFixed(2)}</b> หน่วย · สูง <b>${((fy + MOD_TOP - r.y) * u).toFixed(2)}</b> หน่วย (จุดเขียว = เท้า)`;
}
// the look panel of the modular hero (lists from modular.js = charLook.ts)
let arModPoll = 0;
function arModPanel() {
  const el = $('#arMod'); if (!el) return;
  const on = arModOn(), l = arModLook(), dir = AR_HERO[D.cls];
  const sel = (id, list, v) => `<select id="${id}">${list.map(([k, n]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  const sw = (key, list, v) => `<div class="modSw" data-k="${key}">${list.map(([c, n], i) => `<button type="button" data-i="${i}" title="${esc(n)}" class="${i === v ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div>`;
  const hairOpts = [['ผมชาย', MOD_HAIRS.filter(h => modIsMaleHair(h[0]))], ['ผมหญิง', MOD_HAIRS.filter(h => !modIsMaleHair(h[0]))]]
    .map(([g, hs]) => `<optgroup label="${g}">${hs.map(([k, n]) => `<option value="${k}" ${k === l.hair ? 'selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
  el.innerHTML = `<label class="ck"><input type="checkbox" id="arModOn" ${on ? 'checked' : ''}> ตัวละครแยกชิ้น (แบบใหม่) · ปิด = ภาพอาชีพเดิม</label>
    <div class="help" id="arModSt" style="margin:2px 0 6px">${on ? esc(modHeroStatus(dir, l)) : 'ใช้ภาพอาชีพเดิม'}</div>
    <div class="modGrid" style="${on ? '' : 'opacity:.45;pointer-events:none'}">
      <span>เพศ</span>${sel('arModG', [['m', 'ชาย'], ['w', 'หญิง']], l.g)}
      <span>ทรงผม</span><select id="arModHair">${hairOpts}</select>
      <span>สีผม</span>${sw('hc', MOD_HAIR_COLORS, l.hc)}
      <span>สีผิว</span>${sw('tone', MOD_TONES.map(t => [t[2], t[1]]), MOD_TONES.findIndex(t => t[0] === l.tone))}
      <span>ตา/คิ้ว</span>${sel('arModEyes', MOD_EYES, l.eyes)}
      <span>สีตา</span>${sw('ec', MOD_EYE_COLORS, l.ec)}
      <span>ปาก</span>${sel('arModMouth', MOD_MOUTHS, l.mouth)}
      <span>ขนาด</span><span class="modSize"><input type="range" id="arModPct" min="30" max="200" step="1" value="${arModPct()}"><b id="arModPctV">${arModPct()}%</b></span>
    </div>
    <div class="row" style="margin-top:6px;${on ? '' : 'opacity:.45;pointer-events:none'}"><button class="btn" id="arModRnd">🎲 สุ่มหน้าตา</button><button class="btn" id="arModDef">↺ ค่าเริ่มต้น</button></div>
    <div class="modRel" style="${on ? '' : 'opacity:.45;pointer-events:none'}">
      <div style="font-size:12px;margin:8px 0 4px">🎯 จุดปล่อยท่า (${esc(CLASSES.find(c => c.id === D.cls).name)}) — คลิกบนภาพเพื่อย้ายจุด</div>
      <div class="row" style="align-items:center;font-size:12px"><button class="btn" id="arRelPrev">◀</button><span id="arRelF" style="text-align:center"></span><button class="btn" id="arRelNext">▶</button><button class="btn" id="arRelDef">↺ ค่าที่วัดไว้</button></div>
      <canvas id="arRelCv" width="10" height="10" style="display:block;margin:6px auto 0;background:#1a231e;border:1px solid #3a4f44;border-radius:4px;cursor:crosshair"></canvas>
      <div class="help" id="arRelTxt"></div>
    </div>
    <div class="help" style="margin-top:4px">ขนาด 100% = สูงเท่าภาพอาชีพเดิมในลาน (วัดจากเท้าถึงยอดหัว) · ในลานผมไม่พลิ้ว ไม่กะพริบตา (ในเกมมีเฉพาะตัวเอง)</div>`;
  const set = patch => { D.arena.look = Object.assign({}, l, patch); save(); arModPanel(); };
  $('#arModOn').onchange = e => { D.arena.modular = e.target.checked; save(); arModPanel(); };
  $('#arModG').onchange = e => set({ g: e.target.value });
  $('#arModHair').onchange = e => set({ hair: e.target.value });
  $('#arModEyes').onchange = e => set({ eyes: e.target.value });
  $('#arModMouth').onchange = e => set({ mouth: e.target.value });
  el.querySelectorAll('.modSw button').forEach(b => b.onclick = () => {
    const k = b.parentElement.dataset.k, i = +b.dataset.i;
    set(k === 'tone' ? { tone: MOD_TONES[i][0] } : { [k]: i });
  });
  $('#arModPct').oninput = e => { D.arena.modPct = +e.target.value; $('#arModPctV').textContent = arModPct() + '%'; };
  $('#arModPct').onchange = () => save();
  const relSet = patch => { const all = D.arena.modRel ||= {}; all[dir] = Object.assign(arModRelOf(dir), patch); save(); arRelDraw(); };
  $('#arRelPrev').onclick = () => relSet({ f: Math.max(0, arModRelOf(dir).f - 1) });
  $('#arRelNext').onclick = () => relSet({ f: Math.min(15, arModRelOf(dir).f + 1) });
  $('#arRelDef').onclick = () => { if (D.arena.modRel) delete D.arena.modRel[dir]; save(); arRelDraw(); };
  $('#arRelCv').onclick = e => {
    const cv = e.currentTarget, b = cv.getBoundingClientRect(), k = +cv.dataset.k; if (!k) return;
    relSet({ x: Math.round((e.clientX - b.left) / k), y: Math.round((e.clientY - b.top) / k) });
  };
  $('#arModRnd').onclick = () => { D.arena.look = modRandomLook(); save(); arModPanel(); };
  $('#arModDef').onclick = () => { D.arena.look = modDefaultLook(l.g); delete D.arena.modPct; save(); arModPanel(); };
  arRelDraw();
  // keep the status line current while the pictures load
  clearTimeout(arModPoll);
  const tick = () => {
    const st = $('#arModSt'); if (!st || !arModOn()) return;
    modHero(AR_HERO[D.cls], arModLook());
    const t = modHeroStatus(AR_HERO[D.cls], arModLook()); st.textContent = t; arRelDraw();
    if (t.startsWith('กำลัง')) arModPoll = setTimeout(tick, 250);
  };
  if (on) tick();
}
function arParamFields() {
  const id = arSelP, def = defOf(id), box = $('#arPF'); if (!def) { box.innerHTML = ''; return; }
  const n = byId(id);
  const own = D.arena.p[D.cls]?.[id] || {};
  box.innerHTML = (n ? `<div class="help" style="margin-top:6px">${icoHtml(n, 'mini')} ${esc(n.desc)}</div>` : '')
    + Object.entries(def.p).map(([k, [v, label]]) => `<label>${esc(label)}${own[k] !== undefined ? ` <span style="color:var(--gold2)">(ค่าเดิม ${v})</span>` : ''}</label>
      <input type="number" step="any" data-k="${k}" value="${own[k] ?? v}">`).join('')
    + `<div style="margin-top:8px"><button class="btn" id="arPDef">คืนค่าเดิมของรายการนี้</button></div>`;
  box.querySelectorAll('input').forEach(inp => inp.onchange = () => {
    const k = inp.dataset.k, v = parseFloat(inp.value), base = def.p[k][0];
    const cls = D.arena.p[D.cls] ||= {}, o = cls[id] ||= {};
    if (!Number.isFinite(v) || v === base) delete o[k]; else o[k] = v;
    if (!Object.keys(o).length) delete cls[id];
    save(); arParamFields();
    if (id === '_pl' && /Hp|mobN/.test(k)) arenaSpawn();
  });
  $('#arPDef').onclick = () => { if (D.arena.p[D.cls]) delete D.arena.p[D.cls][id]; save(); arParamFields(); if (id === '_pl') arenaSpawn(); };
}
function arUpdatePanel() {
  const m = S.meter, mEl = $('#arMeter'), lEl = $('#arLog'); if (!mEl) return;
  const dur = Math.max(1, (S.t - m.last > 5 ? m.last : S.t) - m.first);
  const rows = Object.entries(m.rows).sort((a, b) => b[1].dmg - a[1].dmg), top = rows[0]?.[1].dmg || 1;
  mEl.innerHTML = m.total ? `<div class="help">รวม <b>${fmt(m.total)}</b> · ดาเมจ/วิ <b>${fmt(m.total / dur)}</b> · ${fmt1(dur)} วิ${S.t - m.last > 5 ? ' (จบการต่อสู้)' : ''}</div>`
    + rows.map(([k, r]) => `<div class="mrow"><i style="width:${(r.dmg / top * 100).toFixed(1)}%"></i><span>${esc(nm(k))} — <b>${fmt(r.dmg)}</b> (${(r.dmg / m.total * 100).toFixed(1)}%) · ${r.n} ครั้ง${r.crit ? ` · คริ ${Math.round(r.crit / r.n * 100)}%` : ''}</span></div>`).join('')
    : '<div class="help">ตีหุ่นเพื่อเริ่มนับ (ไม่ตี 5 วิ = จบการต่อสู้ ตีใหม่เริ่มนับใหม่)</div>';
  lEl.innerHTML = S.log.length ? S.log.map(l => `<div style="--c:${l.col}">${esc(l.txt)}</div>`).join('') : '<div class="help">ใช้สกิลที่สร้าง/ใช้ของสะสม แล้วจะขึ้นที่นี่</div>';
}
function arenaFoot() {
  const ids = arActives();
  $('#foot').innerHTML = `<span>⚔️ ลานจำลอง — ${esc(CLASSES.find(c => c.id === D.cls).name)}</span><span>สกิลกดใช้ <b>${ids.length}</b></span><span>${D.arena.all ? 'ทุกสกิลแรงก์เต็ม' : `แรงก์จากโหมดลองอัป (ใช้ ${spent()} แต้ม)`}</span>`;
}

// ---- show / hide (called from render) ----
function arenaShow() {
  if (!arCv) arenaBind();
  if (!S || S.cls !== D.cls) arenaReset();
  arPanel(); arBuildBar(); arenaFoot();
  if (!arRaf) { arLast = performance.now(); arRaf = requestAnimationFrame(arLoop); }
}
function arenaHide() { if (arRaf) cancelAnimationFrame(arRaf); arRaf = 0; if (S) { S.keys = {}; S.mouse.down = false; } }
function arLoop(now) {
  arRaf = requestAnimationFrame(arLoop);
  const dt = Math.min(.05, (now - arLast) / 1000); arLast = now;
  if (!C()) return;
  try {
    arFeel(dt);
    if (S.stop > 0) S.stop -= dt; else arTick(dt);   // freeze-frame: the fight waits, the screen still draws
    arDraw(); arUpdateBar();
  } catch (e) {
    console.error('arena frame failed', e);
    S.stop = 0; S.flash = S.zoom = S.ult = null; arUp = false;   // clear the screen effects that may be stuck
    try { arCx.setTransform(1, 0, 0, 1, 0, 0); arCx.globalAlpha = 1; arCx.fillStyle = '#ff6a5a'; arCx.font = '13px sans-serif'; arCx.fillText('ลานจำลองมี error: ' + (e && e.message), 10, 16); } catch {}
  }
  if ((arPanelT -= dt) <= 0) { arPanelT = .25; arUpdatePanel(); }
}
function arenaBind() {
  arCv = document.getElementById('arCv'); arCx = arCv.getContext('2d');
  const world = ev => { const r = arCv.getBoundingClientRect(), v = arView || { sc: 1, ox: 0, oy: 0, k: 1, f: 0 }; return { x: (ev.clientX - r.left - v.ox) / v.sc, y: ((ev.clientY - r.top - v.f) / v.k - v.oy) / v.sc }; };
  arCv.addEventListener('mousemove', ev => { if (S) Object.assign(S.mouse, world(ev)); });
  arCv.addEventListener('mousedown', ev => {
    if (!S) return; ev.preventDefault(); arCv.focus();
    Object.assign(S.mouse, world(ev));
    if (ev.button === 0) S.mouse.down = true;
    else if (ev.button === 2) { const w = world(ev); S.moveTo = { x: clampX(w.x), y: clampY(w.y) }; }
  });
  window.addEventListener('mouseup', ev => { if (S && ev.button === 0) S.mouse.down = false; });
  arCv.addEventListener('contextmenu', ev => ev.preventDefault());
  window.addEventListener('keydown', ev => {
    if (D.mode !== 'arena' || !S || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || ev.ctrlKey || ev.metaKey) return;
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    if ('wasd'.includes(k) && k.length === 1) { S.keys[k] = true; ev.preventDefault(); return; }
    if (k === ' ') { ev.preventDefault(); if (!ev.repeat) doDash(); return; }
    const i = AR_KEYS.indexOf(k.toUpperCase());
    if (i >= 0 && !ev.repeat) { const id = arActives()[i]; if (id) { ev.preventDefault(); useSkill(id); } }
  });
  window.addEventListener('keyup', ev => { if (S) S.keys[(ev.key || '').toLowerCase()] = false; });
  window.addEventListener('blur', () => { if (S) { S.keys = {}; S.mouse.down = false; } });
}
