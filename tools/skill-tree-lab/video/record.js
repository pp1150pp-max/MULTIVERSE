// Records a 15 s skill montage from the arena (5 s per class). Load in the lab page, then call recordDemo().
// Uses its own canvas and settings; nothing is saved to the lab state. Reload the page afterwards.
window.recordDemo = async function (uploadUrl) {
  const FPS = 30, W = 1280, H = 720, SCALE = 1.4, DUR = 10;
  arenaHide();
  Object.defineProperty(window, 'devicePixelRatio', { value: SCALE, configurable: true });
  const cv = document.createElement('canvas');
  cv.style.cssText = `position:fixed;left:0;top:0;width:${W / SCALE}px;height:${H / SCALE}px;z-index:99999;background:#000`;
  document.body.appendChild(cv);
  cv.width = W; cv.height = H;
  const full = cv.cloneNode(); full.style.zIndex = 99998; document.body.appendChild(full);
  const view = cv.getContext('2d');
  arCv = full; arCx = full.getContext('2d');
  const cx = arCx, fill = cx.fillText.bind(cx), stroke = cx.strokeText.bind(cx);   // hide the left-aligned HUD
  cx.fillText = (...a) => { if (cx.textAlign !== 'left') fill(...a); };
  cx.strokeText = (...a) => { if (cx.textAlign !== 'left') stroke(...a); };
  hurt = () => {};                                                                 // nobody falls during a demo
  const say0 = [];

  const mob = (x, y, hp) => { const e = freshEnemy(Object.assign(newMob(0), { max: hp })); e.x = x; e.y = y; e.hp = hp; return e; };
  const pack = (cxw, cyw, n, spread, hp) => { for (let i = 0; i < n; i++) { const a = i * 2.4, r = spread * Math.sqrt((i + .5) / n); S.en.push(mob(cxw + Math.cos(a) * r * 1.6, cyw + Math.sin(a) * r, hp)); } };
  const mid = () => { const es = alive(); if (!es.length) return { x: S.pl.x, y: S.pl.y - 4 };
    const near = es.slice().sort((a, b) => dist(a, S.pl) - dist(b, S.pl)).slice(0, 5);
    return { x: near.reduce((s, e) => s + e.x, 0) / near.length, y: near.reduce((s, e) => s + e.y, 0) / near.length }; };

  // one scene per skill line (สาย): 3 classes x 3 lines, 10 s each
  const LINES = [
    ['sword', 'L', 'นักดาบ · สายคมดาบ', '#ff8a7a', [[.4, 'L1'], [1.9, 'L3'], [3.6, 'wave'], [3.7, 'L5'], [5.5, 'L7'], [7.1, 'wave'], [7.6, 'L8']]],
    ['sword', 'M', 'นักดาบ · สายวายุ', '#8fe0b0', [[.4, 'M1'], [1.4, 'M2'], [3.8, 'M4'], [5.2, 'wave'], [5.3, 'M1'], [6.2, 'M6']]],
    ['sword', 'X', 'นักดาบ · สายปราการ', '#ffd75a', [[.4, 'X1'], [1.4, 'X3'], [3.0, 'X5'], [4.6, 'X7'], [6.0, 'wave'], [6.1, 'X5'], [7.4, 'X8']]],
    ['mage', 'L', 'เมจ · สายเพลิง', '#ff9a5a', [[.4, 'L1'], [1.8, 'L3'], [3.4, 'L7'], [5.6, 'L5'], [7.4, 'L8']]],
    ['mage', 'M', 'เมจ · สายสายฟ้า', '#d6a0ff', [[.4, 'M1'], [1.6, 'M2'], [3.4, 'M6'], [4.6, 'M4'], [6.0, 'wave'], [6.2, 'M1'], [7.6, 'M4']]],
    ['mage', 'X', 'เมจ · สายน้ำแข็ง', '#8fe8ff', [[.4, 'X1'], [1.6, 'X3'], [3.2, 'X7'], [4.8, 'X5'], [6.4, 'wave'], [6.6, 'X1'], [7.6, 'X8']]],
    ['gun', 'L', 'มือปืน · สายเล็งแม่น', '#ff7a8a', [[.4, 'L1'], [1.6, 'L3'], [3.0, 'L5'], [4.4, 'wave'], [4.5, 'L7'], [7.2, 'L8']]],
    ['gun', 'M', 'มือปืน · สายยิงเร็ว', '#ffd27a', [[.4, 'M1'], [1.6, 'M2'], [2.8, 'wave'], [3.0, 'M4'], [6.6, 'wave'], [6.8, 'M6']]],
    ['gun', 'X', 'มือปืน · สายอาวุธพิเศษ', '#8affd0', [[.4, 'X1'], [1.8, 'X3'], [3.2, 'X5'], [4.8, 'X7'], [6.2, 'wave'], [6.4, 'X5'], [7.6, 'X8']]],
  ];
  const SCENES = LINES.map(([cls, line, title, col, beats]) => ({ cls, line, title, col, beats, start: () => pack(13, 4.6, 14, 3.8, cls === 'sword' ? 520 : 480) }));
  const type = ['video/mp4;codecs=avc1.4d002a', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  const stream = cv.captureStream(FPS), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 3.5e6 }), chunks = [];
  rec.ondataavailable = e => chunks.push(e.data);

  const setup = sc => {
    D.cls = sc.cls; arenaInit();
    D.arena = { ...D.arena, all: true, dummies: false, boss: false, mobs: false, tier: 2, vfx: true, feel: true, godot: true, aura: false, p: { [sc.cls]: { _pl: { mobSpd: .6, aura: 0, fFlash: 14, fZoom: 3 } } } };
    arenaReset(); S.pl.x = 13; S.pl.y = 9.5; S.pl.face = -Math.PI / 2; sc.start();
  };
  const frame = (sc, t) => {
    const at = mid(); S.mouse = { x: at.x, y: at.y, down: false };
    if (!S.pl.dash) S.pl.face = Math.atan2(at.y - S.pl.y, at.x - S.pl.x);
    arFeel(1 / FPS);
    if (S.stop > 0) S.stop -= 1 / FPS; else { arTick(1 / 60); arTick(1 / 60); }
    arDraw();
    const Z = 1.35;   // keep the middle of the arena, a bit below centre where the player stands
    view.drawImage(full, (W - W / Z) / 2, (H - H / Z) * .55, W / Z, H / Z, 0, 0, W, H);
    const k = Math.min(1, t / .25), out = Math.max(0, (t - (DUR - .2)) / .2), flash = Math.max(0, 1 - t / .18);
    view.save();
    view.font = `700 ${t < 1.4 ? 48 : 34}px "Segoe UI", Tahoma, sans-serif`; view.textAlign = 'center'; view.lineWidth = 7; view.strokeStyle = '#000c';
    const y = H - 30 + (1 - k) * 60; view.strokeText(sc.title, W / 2, y); view.fillStyle = sc.col; view.fillText(sc.title, W / 2, y);
    if (flash > 0) { view.fillStyle = `rgba(255,255,255,${(flash * .45).toFixed(3)})`; view.fillRect(0, 0, W, H); }
    if (out > 0) { view.fillStyle = `rgba(0,0,0,${out.toFixed(3)})`; view.fillRect(0, 0, W, H); }
    view.restore();
  };
  setup(SCENES[0]); for (let i = 0; i < 8; i++) frame(SCENES[0], 1);   // warm up the recoloured sheets
  setup(SCENES[0]); frame(SCENES[0], 0);
  rec.start(500);
  const t0 = performance.now(); let n = 0;
  for (const [si, sc] of SCENES.entries()) {
    if (si) setup(sc);
    const todo = sc.beats.slice();
    for (let f = 0; f < DUR * FPS; f++, n++) {
      const t = f / FPS;
      while (todo.length && todo[0][0] <= t) {
        const [, id] = todo.shift();
        if (id === 'wave') { pack(13, 4.8, 9, 3.8, 480); continue; }
        if (D.cls === 'sword') { S.pl.mom = 12; S.pl.armor = 400; }
        S.gcd = 0; S.cd[id] = 0; S.pl.dash = null; S.pl.say = null;
        useSkill(id); if (S.pl.say) say0.push(sc.cls + ' ' + id + ': ' + S.pl.say.txt);
        S.pl.say = null;
      }
      frame(sc, t);
      const wait = t0 + (n + 1) * 1000 / FPS - performance.now();
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
    }
  }
  const took = (performance.now() - t0) / 1000;
  await new Promise(r => { rec.onstop = r; rec.stop(); });
  const blob = new Blob(chunks, { type });
  const res = await fetch(uploadUrl, { method: 'POST', body: blob });
  return { type, took: +took.toFixed(2), bytes: blob.size, saved: await res.text(), refused: say0 };
};
