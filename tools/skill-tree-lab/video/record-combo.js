// Records 10 s per class of the combo bot (combo.js) clearing a pack with default lab numbers. Call recordCombo(url).
window.recordCombo = async function (uploadUrl, PACK = 8) {
  const FPS = 30, W = 1280, H = 720, SCALE = 1.4, DUR = 10;
  arenaHide();
  Object.defineProperty(window, 'devicePixelRatio', { value: SCALE, configurable: true });
  const cv = document.createElement('canvas');
  cv.style.cssText = `position:fixed;left:0;top:0;width:${W / SCALE}px;height:${H / SCALE}px;z-index:99999;background:#000`;
  document.body.appendChild(cv); cv.width = W; cv.height = H;
  const full = cv.cloneNode(); full.style.zIndex = 99998; document.body.appendChild(full);
  const view = cv.getContext('2d'); arCv = full; arCx = full.getContext('2d');
  const cx = arCx, fill = cx.fillText.bind(cx), stroke = cx.strokeText.bind(cx);   // hide the lab's own left-hand HUD
  cx.fillText = (...a) => { if (cx.textAlign !== 'left') fill(...a); };
  cx.strokeText = (...a) => { if (cx.textAlign !== 'left') stroke(...a); };
  const SCENES = [['sword', 'นักดาบ', '#ff8a7a'], ['mage', 'เมจ', '#8fd0ff'], ['gun', 'มือปืน', '#ffd75a']];
  const type = ['video/mp4;codecs=avc1.4d002a', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(cv.captureStream(FPS), { mimeType: type, videoBitsPerSecond: 4e6 }), chunks = [];
  rec.ondataavailable = e => chunks.push(e.data);
  const results = [];
  const text = (s, x, y, size, col, align = 'center') => { view.font = `700 ${size}px "Segoe UI", Tahoma, sans-serif`; view.textAlign = align; view.lineWidth = 6; view.strokeStyle = '#000c'; view.strokeText(s, x, y); view.fillStyle = col; view.fillText(s, x, y); };
  const frame = (name, col, t) => {
    ComboBot.step(); arFeel(1 / FPS);
    if (S.stop > 0) S.stop -= 1 / FPS; else { arTick(1 / 60); arTick(1 / 60); }
    arDraw();
    const Z = 1.12; view.drawImage(full, (W - W / Z) / 2, (H - H / Z) * .5, W / Z, H / Z, 0, 0, W, H);
    view.save();
    text(`${name} · มอน ${S.total} ตัว (HP ${Math.round(P('_pl', 'mobHp'))}/ตัว) · ตีกลับจริง`, W / 2, 44, t < 1.5 ? 36 : 26, col);
    text(`ล้างแล้ว ${S.kills}/${S.total}`, W - 30, 90, 40, S.kills >= S.total ? '#7dff9a' : '#ffffff', 'right');
    text(`HP ${Math.max(0, Math.round(S.pl.hp))}/${Math.round(maxHp())}`, W - 30, 132, 30, S.pl.hp < maxHp() * .4 ? '#ff7a6a' : '#9be39a', 'right');
    text(`${(S.t - S.t0).toFixed(1)} วิ`, W - 30, 170, 26, '#cfd8d0', 'right');
    if (S.clearAt !== null) text(`✔ เคลียร์หมดใน ${S.clearAt.toFixed(1)} วิ`, W / 2, H - 40, 46, '#7dff9a');
    else if (t > DUR - 1.2) text(`หมดเวลา ล้างได้ ${S.kills}/${S.total}`, W / 2, H - 40, 40, '#ffb36a');
    if (t > DUR - .25) { view.fillStyle = `rgba(0,0,0,${((t - (DUR - .25)) / .25).toFixed(3)})`; view.fillRect(0, 0, W, H); }
    view.restore();
  };
  ComboBot.setup('sword', PACK); frame('', '#fff', 1); ComboBot.setup('sword', PACK);   // warm up the recoloured sheets
  rec.start(500); const t0 = performance.now(); let n = 0;
  for (const [cls, name, col] of SCENES) {
    ComboBot.setup(cls, PACK);
    for (let f = 0; f < DUR * FPS; f++, n++) {
      frame(name, col, f / FPS);
      const wait = t0 + (n + 1) * 1000 / FPS - performance.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    }
    results.push({ cls, kills: S.kills, total: S.total, clearAt: S.clearAt && +S.clearAt.toFixed(1), hp: Math.round(S.pl.hp), casts: S.casts.length });
  }
  await new Promise(r => { rec.onstop = r; rec.stop(); });
  const blob = new Blob(chunks, { type });
  const res = await fetch(uploadUrl, { method: 'POST', body: blob });
  return { type, bytes: blob.size, saved: await res.text(), results, took: +((performance.now() - t0) / 1000).toFixed(1) };
};
