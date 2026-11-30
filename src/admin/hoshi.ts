// The "โฮชิ" tab (owner 2026-11-30: "ให้สร้างโฮชิไว้หน้า admin ด้วยเผื่อปรับเอง"): Hoshi the mascot's switches, numbers and every
// line she says (src/shared/hoshi.ts). Every line is listed (tour, window topics, reactions, announcements) and can be edited
// where it is: on/off, picture, cooldown, text pages. ▶ draws it on the player's real screen, small (src/admin/hoshiScreen.ts),
// where and how the player gets it (the frame where "จัดหน้าจอเกม" put it); 🎮 opens the game and she says it there
// (?hoshiTry=1, unsaved settings, this browser only). Saved with the balance settings (BalanceTuning.hoshi, only what differs
// from the code), so it uses the balance permission and its audit.
import { mergeBalance, type BalanceTuning } from '../shared/balance';
import {
  checkHoshiTuning, codeHoshi, HOSHI_ANNOUNCE, HOSHI_EVENTS, HOSHI_NUMS, HOSHI_PAGE_LEN, HOSHI_PAGES, HOSHI_PARTS, HOSHI_SAMPLE_VARS,
  HOSHI_LEAVE, HOSHI_LEAVE_BUTTONS, HOSHI_TIPS, HOSHI_SLOT_FIG, HOSHI_SLOT_PART, HOSHI_TOPICS, HOSHI_TRY_KEY, HOSHI_TOUR, hoshiFigurePic, hoshiFill, hoshiPages, hoshiPeekPic, hoshiPicsFor, isTourRow,
  type HoshiConfig, type HoshiNum, type HoshiRowDef, type HoshiTry,
} from '../shared/hoshi';
import { imgUrl } from '../client/img';
import { me } from './core';
import { HOSHI_FRAME_PARTS, HUD_DEVICES, hudPart, type HudLayoutConfig, type HudPos } from '../shared/hudLayout';
import { hoshiScreen, type HoshiDrag, type HoshiScreenLine } from './hoshiScreen';

type Kids = (Node | string | null | undefined | false)[];
type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...kids: Kids) => HTMLElementTagNameMap[K];
type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

const SPR = (name: string): string => imgUrl(`/assets/sprites/paper/mascot/${name}.png`);
const TOPIC_WINS = new Set(['inventory', 'shop', 'stash', 'forge', 'help']);

export async function renderHoshi(view: HTMLElement, h: H, api: Api, onSaved: (tuning: BalanceTuning) => void): Promise<void> {
  view.replaceChildren(h('div', { class: 'muted' }, 'กำลังโหลด…'));
  let saved: BalanceTuning;
  try {
    saved = (await api<{ tuning: BalanceTuning }>('GET', '/admin/balance')).tuning;
  } catch (e) {
    view.replaceChildren(h('div', { class: 'msg bad' }, e instanceof Error ? e.message : String(e)));
    return;
  }
  const code = codeHoshi();
  const published = mergeBalance(saved);
  // Her frames' places ("จัดหน้าจอเกม"): dragged on the example screen here, saved with บันทึก (her frames only, live at once).
  const layout: HudLayoutConfig = structuredClone(published.hudLayout);
  const frames = (c: HudLayoutConfig): string => JSON.stringify(HUD_DEVICES.map((d) => HOSHI_FRAME_PARTS.map((id) => c[d]?.[id] ?? null)));
  const framesBase = frames(published.hudLayout);
  const canLayout = !!me?.features.includes('hudLayoutEdit');
  const slotOf = (id: string): 'event' | 'announce' | 'topic' => (id === HOSHI_ANNOUNCE.id ? 'announce' : isTourRow(id) || id.startsWith('topic.') ? 'topic' : 'event');
  const tidyPos = (q: HudPos): HudPos | undefined => {
    const o: HudPos = {};
    if (q.x) o.x = Math.round(q.x * 10) / 10;
    if (q.y) o.y = Math.round(q.y * 10) / 10;
    if (q.s && Math.abs(q.s - 1) > 0.001) o.s = Math.round(q.s * 100) / 100;
    if (q.hide) o.hide = true;
    if (q.cut?.some((n) => n > 0)) o.cut = q.cut.map((n) => Math.round(n)) as HudPos['cut'];
    if (q.lay) o.lay = q.lay;
    return Object.keys(o).length ? o : undefined;
  };
  const draft: HoshiConfig = structuredClone(published.hoshi);
  const msg = h('div', { class: 'msg' });
  const from = me ? `${me.roleName} ${me.username}` : 'แอดมิน';

  // ---------------------------------------------------------------- the player's screen with the line on it
  const screen = hoshiScreen();
  let cur = 'tour.hello';
  let page = 0;
  const lineName = h('b', {});
  const lineNote = h('div', { class: 'muted' });
  const placeLbl = h('span', { class: 'muted' });
  // Hoshi's picture on the frame: crop (top, right, bottom, left %) and in front of / behind the frame.
  const cutIn = ['บน', 'ขวา', 'ล่าง', 'ซ้าย'].map((n) => {
    const i = h('input', { type: 'range', min: '0', max: '90', step: '1', value: '0', style: 'width:6em', title: `ครอป${n} (%)` });
    return { i, lbl: h('label', { style: 'white-space:nowrap' }, `ครอป${n} `, i) };
  });
  const laySel = h('select', { title: 'ตัวโฮชิอยู่หน้าหรือหลังกรอบคำพูด' },
    h('option', { value: '' }, 'อัตโนมัติ (ย้ายแล้ว = หน้ากรอบ)'), h('option', { value: 'front' }, 'หน้ากรอบ'), h('option', { value: 'back' }, 'หลังกรอบ'));
  const figRow = h('div', { class: 'row', style: 'align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px' }, h('span', { class: 'muted' }, 'ตัวโฮชิ:'), ...cutIn.map((c) => c.lbl), laySel);
  const setFig = (f: (q: HudPos) => HudPos): void => {
    const dev = layout[screen.device()];
    const id = HOSHI_SLOT_FIG[slotOf(cur)];
    const t = tidyPos(f({ ...(dev[id] ?? {}) }));
    if (t) dev[id] = t;
    else delete dev[id];
    refresh();
  };
  for (const [k, c] of cutIn.entries()) c.i.oninput = () => setFig((q) => {
    const cut = [...(q.cut ?? [0, 0, 0, 0])] as [number, number, number, number];
    cut[k] = Number(c.i.value);
    // Top + bottom and left + right leave at least a tenth of her.
    const o = (k + 2) % 4;
    if (cut[k] + cut[o] > 90) cut[k] = 90 - cut[o];
    return { ...q, cut };
  });
  laySel.onchange = () => setFig((q) => ({ ...q, lay: (laySel.value || undefined) as HudPos['lay'] }));
  const figHide = h('input', { type: 'checkbox' });
  const figHideLbl = h('label', { title: 'กรอบนี้บนจอนี้ไม่มีโฮชิโผล่' }, figHide, ' ไม่มีโฮชิบนกรอบนี้');
  const placeReset = h('button', { title: 'ตำแหน่ง/ขนาดของกรอบนี้บนจอนี้ กลับเป็นค่าในโค้ด' }, '↺ ตำแหน่งกรอบนี้');
  const pageLbl = h('span', { class: 'muted' });
  const prevBtn = h('button', { title: 'หน้าก่อน' }, '‹');
  const nextBtn = h('button', { title: 'หน้าถัดไป' }, '›');
  const tryBtn = h('button', { title: 'เปิดเกมในแท็บใหม่ แล้วโฮชิพูดบรรทัดนี้ (ใช้ค่าที่ยังไม่บันทึก เห็นเฉพาะคุณ)' }, '🎮 ลองในเกม');
  const defOf = (id: string): HoshiRowDef | undefined => [...HOSHI_EVENTS, ...HOSHI_TIPS, ...HOSHI_TOUR, ...HOSHI_TOPICS, HOSHI_ANNOUNCE, HOSHI_LEAVE].find((d) => d.id === id);
  const lineOf = (id: string): HoshiScreenLine | null => {
    const r = draft.rows[id];
    const d = defOf(id);
    if (!r || !d) return null;
    const tour = HOSHI_TOUR.find((t) => t.id === id);
    const topic = HOSHI_TOPICS.find((t) => t.id === id);
    const ann = id === HOSHI_ANNOUNCE.id;
    const kind = tour ? 'tour' : topic ? 'topic' : ann ? 'announce' : 'event';
    // A tip comes as the death line's last page (with its icon); the death line shows one too.
    const tip = HOSHI_TIPS.find((t) => t.id === id) ?? (id === 'ev.die' ? HOSHI_TIPS[0] : undefined);
    const die = draft.rows['ev.die'];
    const own = hoshiPages(hoshiFill((tip && id !== 'ev.die' ? die : r).text, HOSHI_SAMPLE_VARS));
    const pages = tip ? [...own, hoshiPages(hoshiFill(draft.rows[tip.id].text, HOSHI_SAMPLE_VARS)).join(' ')] : own;
    const tips = tip ? [...own.map(() => null), tip.id] : undefined;
    return {
      kind, pages, page: Math.min(page, Math.max(0, pages.length - 1)), head: ann ? `ประกาศจาก ${from}` : undefined, tips,
      buttons: id === HOSHI_LEAVE.id ? HOSHI_LEAVE_BUTTONS : undefined,
      tipRow: HOSHI_TIPS.filter((t) => draft.rows[t.id]?.on).map((t) => t.id),
      pic: tour ? hoshiFigurePic(r, tour.pose) : hoshiPeekPic(tip && id !== 'ev.die' ? die : r),
      nums: { width: draft.nums.width, annWidth: draft.nums.annWidth, fontPx: draft.nums.fontPx, size: draft.nums.size / 100 },
      win: topic?.win, target: tour?.target, pose: tour?.pose, layout,
    };
  };
  /** Draws the chosen line again (after any change). */
  const refresh = (): void => {
    const l = lineOf(cur);
    const d = defOf(cur);
    const r = draft.rows[cur];
    screen.show(l);
    const partId = HOSHI_SLOT_PART[slotOf(cur)];
    const figId = HOSHI_SLOT_FIG[slotOf(cur)];
    const drag = (id: string, rectId: string, label: string): HoshiDrag => ({
      rectId, label,
      pos: () => layout[screen.device()]?.[id] ?? {},
      origin: hudPart(id)?.origin ?? 'top left',
      set: (q) => {
        const dev = layout[screen.device()];
        const t = tidyPos({ ...q, hide: dev[id]?.hide, cut: dev[id]?.cut, lay: dev[id]?.lay });
        if (t) dev[id] = t;
        else delete dev[id];
        refresh();
      },
    });
    figHide.checked = !!layout[screen.device()]?.[figId]?.hide;
    const fq = layout[screen.device()]?.[figId];
    cutIn.forEach((c, k) => { c.i.value = String(fq?.cut?.[k] ?? 0); });
    laySel.value = fq?.lay ?? '';
    figRow.style.display = canLayout && !isTourRow(cur) ? '' : 'none';
    figHideLbl.style.display = isTourRow(cur) ? 'none' : '';
    // The tour's frame has no Hoshi peeking (she floats beside it).
    screen.editable(canLayout ? [drag(partId, 'hoshi-line', 'กรอบ'), ...(isTourRow(cur) ? [] : [drag(figId, 'hoshi-line-fig', 'โฮชิ')])] : []);
    const show = (id: string): string => { const q = layout[screen.device()]?.[id]; return q ? `${q.hide ? 'ซ่อน ' : ''}เลื่อน ${q.x ?? 0}%,${q.y ?? 0}% ขนาด ${Math.round((q.s ?? 1) * 100)}%${q.cut ? ` ครอป ${q.cut.join('/')}%` : ''}${q.lay ? (q.lay === 'front' ? ' หน้ากรอบ' : ' หลังกรอบ') : ''}` : 'ค่าในโค้ด'; };
    placeLbl.textContent = `บน${screen.device() === 'touch' ? 'จอสัมผัส' : 'จอคอม'} · ${hudPart(partId)?.label ?? ''}: ${show(partId)}${isTourRow(cur) ? '' : ` · ตัวโฮชิ: ${show(figId)}`}${frames(layout) !== framesBase ? ' · ยังไม่บันทึก' : ''}`;
    const n = l?.pages.length ?? 0;
    page = l?.page ?? 0;
    lineName.textContent = d ? `${isTourRow(cur) ? 'สอนตอนเริ่ม' : cur.startsWith('topic.') ? 'อธิบาย' : cur === HOSHI_ANNOUNCE.id || cur === HOSHI_LEAVE.id ? '' : cur.startsWith('tip.') ? 'คำแนะนำตอนตาย' : 'เหตุการณ์'} ${d.label}`.trim() : '';
    pageLbl.textContent = n > 1 ? `หน้า ${page + 1}/${n}` : '';
    prevBtn.disabled = page <= 0;
    nextBtn.disabled = page >= n - 1;
    // Why the player might not see it right now.
    const why: string[] = [];
    if (!draft.on) why.push('โฮชิปิดอยู่ทั้งหมด');
    if (r && !r.on) why.push('บรรทัดนี้ปิดอยู่');
    const part = isTourRow(cur) ? 'tour' : cur.startsWith('topic.') ? 'topics' : cur === HOSHI_ANNOUNCE.id ? 'announce' : 'events';
    if (cur !== HOSHI_LEAVE.id && !draft.parts[part]) why.push(`ส่วน "${HOSHI_PARTS.find((p) => p.id === part)?.label}" ปิดอยู่`);
    const slot = cur.startsWith('ev.') ? 'event' : cur === HOSHI_ANNOUNCE.id ? 'announce' : null;
    if (slot && layout[screen.device()]?.[HOSHI_SLOT_PART[slot]]?.hide) why.push('กรอบนี้ถูกซ่อนบนจอนี้ใน "จัดหน้าจอเกม"');
    const topic = HOSHI_TOPICS.find((t) => t.id === cur);
    if (topic && !TOPIC_WINS.has(topic.win)) why.push('หน้าต่างนี้ต้องมีเกมรันจึงไม่แสดงในตัวอย่าง (ในเกมกรอบอยู่ข้างหน้าต่าง)');
    lineNote.textContent = [
      canLayout ? 'ลากกรอบบนจอเพื่อย้าย · ลากจุดทองที่มุมเพื่อย่อ/ขยาย (จอคอมกับจอสัมผัสแยกกัน) · กดบันทึกแล้วผู้เล่นเห็นทันที · {ตัวแปร} แสดงค่าตัวอย่าง'
        : 'ตำแหน่งและขนาดกรอบตามที่เผยแพร่ใน "จัดหน้าจอเกม" (บัญชีนี้ไม่มีสิทธิ์ "แก้จัดหน้าจอเกม" จึงลากไม่ได้) · {ตัวแปร} แสดงค่าตัวอย่าง',
      why.length ? `⚠ ผู้เล่นยังไม่เห็น: ${why.join(' · ')}` : '',
    ].filter(Boolean).join('\n');
  };
  const pick = (id: string): void => {
    // A tip opens on its own page (after the death line).
    page = id !== cur && HOSHI_TIPS.some((t) => t.id === id) ? 99 : id === cur ? page : 0;
    cur = id;
    refresh();
  };
  screen.onDevice = refresh;
  figHide.onchange = () => {
    const dev = layout[screen.device()];
    const id = HOSHI_SLOT_FIG[slotOf(cur)];
    const t = tidyPos({ ...(dev[id] ?? {}), hide: figHide.checked ? true : undefined });
    if (t) dev[id] = t;
    else delete dev[id];
    refresh();
  };
  placeReset.onclick = () => { delete layout[screen.device()][HOSHI_SLOT_PART[slotOf(cur)]]; delete layout[screen.device()][HOSHI_SLOT_FIG[slotOf(cur)]]; refresh(); };
  prevBtn.onclick = () => { page = Math.max(0, page - 1); refresh(); };
  nextBtn.onclick = () => { page++; refresh(); };
  const tryLine = (id: string): void => {
    const t: HoshiTry = { cfg: draft, row: id };
    localStorage.setItem(HOSHI_TRY_KEY, JSON.stringify(t));
    window.open(`${location.origin}/?hoshiTry=1`, '_blank');
  };
  tryBtn.onclick = () => tryLine(cur);
  const pvCardBox = h('div', { class: 'card', style: 'position:sticky;top:0;z-index:5;max-width:820px' },
    h('div', { class: 'row', style: 'align-items:center;gap:6px;margin-bottom:4px' }, h('span', {}, 'ตัวอย่างจอผู้เล่น: '), lineName, h('span', { style: 'flex:1' }), prevBtn, pageLbl, nextBtn, tryBtn),
    screen.el, h('div', { class: 'row', style: 'align-items:center;gap:6px;margin-top:4px' }, placeLbl, canLayout ? figHideLbl : null, canLayout ? placeReset : null),
    figRow,
    h('div', { style: 'white-space:pre-line;margin-top:4px' }, lineNote),
    h('div', { class: 'muted' }, '🎮 ลองในเกม: เปิดเกมแท็บใหม่ เลือกตัวละครเข้าเกม แล้วโฮชิพูดบรรทัดนั้นทันที (ใช้ค่าที่ยังไม่บันทึก เห็นเฉพาะคุณ)'));

  // ---------------------------------------------------------------- switches and numbers
  const onBox = h('input', { type: 'checkbox', checked: draft.on });
  onBox.onchange = () => { draft.on = onBox.checked; refresh(); };
  const parts = HOSHI_PARTS.map((p) => {
    const c = h('input', { type: 'checkbox', checked: draft.parts[p.id] });
    c.onchange = () => { draft.parts[p.id] = c.checked; refresh(); };
    return h('label', { style: 'display:block' }, c, ` ${p.label}`);
  });
  const nums = (Object.keys(HOSHI_NUMS) as HoshiNum[]).map((k) => {
    const [cv, lo, hi, label] = HOSHI_NUMS[k];
    const i = h('input', { type: 'number', min: String(lo), max: String(hi), step: '1', value: String(draft.nums[k]), style: 'width:6em' });
    i.oninput = () => {
      const v = Number(i.value);
      if (Number.isInteger(v) && v >= lo && v <= hi) { draft.nums[k] = v; refresh(); }
    };
    return h('label', { style: 'display:block;margin:3px 0' }, i, ` ${label} `, h('span', { class: 'muted' }, `(โค้ด ${cv}, ${lo}–${hi})`));
  });
  const setCard = h('div', { class: 'card' },
    h('h3', {}, 'สวิตช์และตัวเลข'),
    h('label', { style: 'display:block;font-weight:700' }, onBox, ' เปิดโฮชิทั้งหมด'),
    h('div', { style: 'margin:6px 0 10px 18px' }, ...parts),
    ...nums,
    h('div', { class: 'muted' }, 'ย้าย/ย่อขยาย/ซ่อนกรอบแยกจอคอม-จอสัมผัส ทำที่ "จัดหน้าจอเกม" · จำว่าผู้เล่นดูคำอธิบายไหนแล้ว เก็บในเครื่องของผู้เล่น (localStorage) · บอสตะโกนยังเป็นบอสพูด · โทรโข่งและประกาศของคนอื่นทั้งเซิร์ฟแสดงแบบเดิม'));

  // ---------------------------------------------------------------- the lines
  const thumb = (pic: string, size = 40): HTMLElement => h('img', { src: SPR(pic), alt: '', style: `width:${size}px;height:${size}px;object-fit:contain;object-position:top;display:block` });
  const rowEl = (d: HoshiRowDef, withCd: boolean, textTitle?: string, noPic = false): HTMLElement => {
    const r = draft.rows[d.id];
    const tour = HOSHI_TOUR.find((t) => t.id === d.id);
    const picNow = (): string => (tour ? hoshiFigurePic(r, tour.pose) : hoshiPeekPic(r));
    const on = h('input', { type: 'checkbox', checked: r.on, title: 'เปิด/ปิดบรรทัดนี้' });
    on.onchange = () => { r.on = on.checked; pick(d.id); };
    // The picture: a button with the one in use, opening every picture this line can use.
    const picBtn = h('button', { title: 'เลือกรูป', style: 'padding:2px' });
    const grid = h('div', { style: 'display:none;grid-column:1/-1;flex-wrap:wrap;gap:4px;padding:4px;background:#0003;border-radius:6px' });
    const drawPic = (): void => {
      picBtn.replaceChildren(thumb(picNow()));
      grid.replaceChildren(...hoshiPicsFor(d.id).map((p) => {
        const b = h('button', { title: p.label, style: `padding:2px;display:flex;flex-direction:column;align-items:center;font-size:11px;${p.id === picNow() ? 'outline:2px solid #f2c230' : ''}` }, thumb(p.id, 56), p.label);
        b.onclick = () => {
          // The code's look for this expression = no picture of its own.
          r.pic = p.id === (tour ? hoshiFigurePic({ pic: '' }, tour.pose) : hoshiPeekPic({ emo: r.emo, pic: '' })) ? '' : p.id;
          grid.style.display = 'none';
          drawPic();
          pick(d.id);
        };
        return b;
      }));
    };
    picBtn.onclick = () => { grid.style.display = grid.style.display === 'none' ? 'flex' : 'none'; pick(d.id); };
    drawPic();
    const text = h('textarea', { rows: String(Math.max(1, r.text.split('\n').length)), style: 'width:100%;font:inherit', title: textTitle ?? `บรรทัดละ 1 หน้า (สูงสุด ${HOSHI_PAGES} หน้า หน้าละ ${HOSHI_PAGE_LEN} ตัวอักษร)` });
    text.value = r.text;
    text.oninput = () => { r.text = text.value; if (cur !== d.id) pick(d.id); else refresh(); };
    text.onfocus = () => { if (cur !== d.id) pick(d.id); };
    const cd = h('input', { type: 'number', min: '0', max: '3600', step: '1', value: String(r.cd), style: 'width:5em', title: 'คูลดาวน์ (วินาที) ก่อนพูดเรื่องเดิมอีก' });
    cd.oninput = () => { const v = Number(cd.value); if (Number.isInteger(v) && v >= 0 && v <= 3600) r.cd = v; };
    const play = h('button', { title: 'ดูบนจอผู้เล่น (ด้านบน)' }, '▶');
    play.onclick = () => pick(d.id);
    const tryIt = h('button', { title: 'ลองในเกม (แท็บใหม่ เห็นเฉพาะคุณ)' }, '🎮');
    tryIt.onclick = () => tryLine(d.id);
    const undo = h('button', { title: 'คืนค่าในโค้ดของบรรทัดนี้' }, '↺');
    undo.onclick = () => {
      const c = code.rows[d.id];
      Object.assign(r, c);
      on.checked = c.on; text.value = c.text; cd.value = String(c.cd);
      drawPic();
      pick(d.id);
    };
    return h('div', { style: 'display:grid;grid-template-columns:auto 11em auto auto 1fr auto auto auto;gap:6px;align-items:start;margin:6px 0;padding-bottom:6px;border-bottom:1px solid #8884' },
      on, h('b', {}, d.label), noPic ? h('span', { class: 'muted', title: 'ใช้รูปของบรรทัด "ตาย"' }, '—') : picBtn, withCd ? h('span', {}, cd, ' วิ') : h('span', {}), text, play, tryIt, undo, grid);
  };
  const rowsCard = (title: string, note: string, defs: HoshiRowDef[], withCd: boolean, textTitle?: string, noPic = false): HTMLElement =>
    h('div', { class: 'card' }, h('h3', {}, title), h('div', { class: 'muted' }, note), ...defs.map((d) => rowEl(d, withCd, textTitle, noPic)));

  const tourCard = rowsCard(`สอนตอนเริ่ม (${HOSHI_TOUR.length} ขั้น)`, 'ตัวละครเลเวลไม่เกิน 3 เข้าเกมครั้งแรกในเครื่องนั้น โฮชิทั้งตัวลอยไปชี้ทีละขั้นตามลำดับนี้ (ปิดบรรทัด = ข้ามขั้นนั้น) · รูป = ตัวโฮชิที่ลอย', HOSHI_TOUR, false);
  const topicCard = rowsCard(`อธิบายระบบ (${HOSHI_TOPICS.length} หน้าต่าง)`, 'ขึ้นข้างหน้าต่างนั้นตอนเปิดครั้งแรก และทุกครั้งที่กดรูปโฮชิที่หัวหน้าต่าง · บรรทัดละ 1 หน้า · รูป = ที่โผล่จากกรอบ', HOSHI_TOPICS, false);
  const evCard = rowsCard(`ตอบสนองเหตุการณ์ (${HOSHI_EVENTS.length} แบบ)`, 'กรอบขึ้นเหนือแถบสกิลแล้วหายเองตามเวลาที่ตั้ง · {lv} เลเวล · {n} ระดับตีบวก · {item} ชื่อของ · {boss} ชื่อบอส · {map} ชื่อแมพ · {why} เหตุผลที่ Auto หยุด', HOSHI_EVENTS, true);
  const tipCard = rowsCard(`คำแนะนำตอนตาย (${HOSHI_TIPS.length} ข้อ)`, 'ตายแล้วโฮชิพูดบรรทัด "ตาย" แล้วต่อด้วยคำแนะนำ 1 ข้อพร้อมไอคอน: สุ่มจากข้อที่ตรงกับตัวละคร (แต้มสกิลเหลือ อุปกรณ์เก่า/ช่องว่าง อาวุธตีบวกน้อย ไม่มีปาร์ตี้ ยาเลือดหมด Lv41+ เซ็ตไอเทม) ไม่ตรงข้อไหน สุ่มจากข้อทั่วไป (แดช การ์ด เควสรายวัน Auto) · ตัวเลขเงื่อนไขอยู่ใน "สวิตช์และตัวเลข" · {pts} แต้มสกิลที่เหลือ · ไอคอนจริงรอภาพจาก Codex (ตอนนี้ใช้ไอคอนในเกมหรืออีโมจิ)', HOSHI_TIPS, false, undefined, true);
  const leaveCard = rowsCard('ตอนกดออกจากระบบ', 'กด "ออกจากระบบ" ในตั้งค่า แล้วโฮชิขึ้นมาถามก่อน ปุ่ม อยู่ต่อ / ไปจริง ๆ · ปิดบรรทัดนี้ = ออกทันทีแบบเดิม · กดปิดแท็บหรือปิดบราวเซอร์โฮชิขึ้นไม่ได้', [HOSHI_LEAVE], false);
  const annCard = rowsCard('ประกาศจากแอดมิน', 'ประกาศจากแท็บ "ประกาศ" โฮชิอ่านในกรอบแทนแบนเนอร์ ค้างจนกดปิด · ปิดบรรทัดนี้ = ใช้แบนเนอร์เดิม · ข้อความในช่องเป็นตัวอย่างสำหรับดูเท่านั้น (ในเกมคือข้อความที่ประกาศจริง)', [HOSHI_ANNOUNCE], false, 'ข้อความตัวอย่าง (ในเกมใช้ข้อความที่ประกาศจริง)');

  // ---------------------------------------------------------------- save
  const send = async (reset: boolean): Promise<void> => {
    let tuning: BalanceTuning = { ...saved };
    if (reset) delete tuning.hoshi;
    else {
      const c = checkHoshiTuning(draft, true);
      if ('error' in c) { msg.className = 'msg bad'; msg.textContent = c.error; return; }
      tuning = { ...tuning, ...(c.tuning ? { hoshi: c.tuning } : {}) };
      if (!c.tuning) delete tuning.hoshi;
    }
    const moved = !reset && canLayout && frames(layout) !== framesBase;
    if (!confirm(reset ? 'คืนค่าโฮชิทั้งหมดเป็นค่าในโค้ด (ทั้งเซิร์ฟ)? (ตำแหน่งกรอบไม่เปลี่ยน ใช้ ↺ ตำแหน่งกรอบนี้)' : `บันทึกการตั้งค่าโฮชิทั้งเซิร์ฟ${moved ? ' และตำแหน่ง/ขนาดกรอบ' : ''}? มีผลกับผู้เล่นทันที`)) return;
    msg.className = 'msg';
    msg.textContent = 'กำลังบันทึก…';
    try {
      if (moved) {
        const hoshi = Object.fromEntries(HUD_DEVICES.map((d) => [d, Object.fromEntries(HOSHI_FRAME_PARTS.filter((id) => layout[d]?.[id]).map((id) => [id, layout[d][id]]))]));
        await api('POST', '/admin/hud-layout', { hoshi });
      }
      saved = (await api<{ tuning: BalanceTuning }>('POST', '/admin/balance', { tuning, part: 'rest' })).tuning;
      onSaved(saved);
      await renderHoshi(view, h, api, onSaved);
    } catch (e) {
      msg.className = 'msg bad';
      msg.textContent = e instanceof Error ? e.message : String(e);
    }
  };
  const saveBtn = h('button', { class: 'primary' }, 'บันทึก');
  saveBtn.onclick = () => void send(false);
  const resetBtn = h('button', {}, 'คืนค่าในโค้ดทั้งหมด');
  resetBtn.onclick = () => void send(true);

  refresh();
  view.replaceChildren(
    h('div', { class: 'card' }, h('h2', {}, 'โฮชิ (มาสคอต)'),
      h('div', { class: 'muted' }, 'ภูติจิ๋วสอนเล่น อธิบายระบบ ตอบสนองเหตุการณ์ และอ่านประกาศจากแอดมิน · ทุกบรรทัดที่โฮชิพูดอยู่ด้านล่าง กด ▶ ดูบนจอผู้เล่น · บันทึกทั้งเซิร์ฟ เก็บเฉพาะค่าที่ต่างจากโค้ด'),
      h('div', { style: 'display:flex;gap:8px;margin-top:8px' }, saveBtn, resetBtn), msg),
    pvCardBox, setCard, tourCard, topicCard, evCard, tipCard, annCard, leaveCard,
  );
}
