// The "โฮชิ" tab (owner 2026-11-30: "ให้สร้างโฮชิไว้หน้า admin ด้วยเผื่อปรับเอง"): Hoshi the mascot's switches, numbers and every
// line she says (src/shared/hoshi.ts), with a preview of her frame. Saved with the balance settings (BalanceTuning.hoshi,
// only what differs from the code), so it uses the balance permission and its audit.
import { mergeBalance, type BalanceTuning } from '../shared/balance';
import {
  checkHoshiTuning, codeHoshi, HOSHI_EMOS, HOSHI_EVENTS, HOSHI_NUMS, HOSHI_PAGE_LEN, HOSHI_PAGES, HOSHI_PARTS, HOSHI_TOPICS, HOSHI_TOUR,
  hoshiPages, type HoshiConfig, type HoshiEmo, type HoshiNum, type HoshiRowDef,
} from '../shared/hoshi';
import { imgUrl } from '../client/img';

type Kids = (Node | string | null | undefined | false)[];
type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...kids: Kids) => HTMLElementTagNameMap[K];
type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

const SPR = (name: string): string => imgUrl(`/assets/sprites/paper/mascot/${name}.png`);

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
  const draft: HoshiConfig = structuredClone(mergeBalance(saved).hoshi);
  const msg = h('div', { class: 'msg' });

  // ---------------------------------------------------------------- preview: her frame with a line, as in the game
  const pvImg = h('img', { alt: '', style: 'display:block;width:120px' });
  const pvClip = h('div', { style: 'position:absolute;left:56px;bottom:calc(100% - 16px);overflow:hidden;z-index:1' }, pvImg);
  const pvTxt = h('div', { style: 'color:#3a2a12;line-height:1.55;margin-top:-12px;white-space:pre-wrap' });
  const pvPlate = h('div', { style: `position:absolute;top:-50px;right:-8px;width:112px;height:32px;background:url(${SPR('plate')}) center/100% 100% no-repeat;color:#3a2508;font-weight:800;font-size:14px;display:grid;place-items:center;z-index:3` }, 'โฮชิ');
  const pvCard = h('div', { style: `position:relative;z-index:2;border:34px solid transparent;border-image:url(${SPR('frame')}) 62 fill / 34px stretch;padding:0 2px;min-height:40px` }, pvPlate, pvTxt);
  const pvPage = h('div', { class: 'muted', style: 'margin-top:6px' });
  const pvBox = h('div', { style: 'position:relative;margin:120px 0 4px' }, pvClip, pvCard);
  const preview = (text: string, emo: HoshiEmo, kind: 'event' | 'announce' = 'event'): void => {
    const peek = emo === 'happy' || emo === 'think';
    const scale = draft.nums.size / 100;
    pvImg.src = SPR(peek ? `peek_${emo}` : `exp_${emo}`);
    pvImg.style.width = `${(peek ? 130 : 120) * scale}px`;
    pvClip.style.height = peek ? '' : `${96 * scale}px`;
    pvBox.style.width = `${kind === 'announce' ? draft.nums.annWidth : draft.nums.width}px`;
    const pages = hoshiPages(text);
    pvTxt.style.fontSize = `${draft.nums.fontPx}px`;
    pvTxt.textContent = pages[0] ?? '';
    pvPage.textContent = pages.length > 1 ? `หน้า 1/${pages.length} (หน้าถัดไป: ${pages.slice(1).join(' / ')})` : '';
  };
  const pvCardBox = h('div', { class: 'card', style: 'position:sticky;top:0;z-index:5;overflow:auto' },
    h('h3', {}, 'ตัวอย่าง'), h('div', { class: 'muted' }, 'กด ▶ ที่แถวไหนก็ได้ เพื่อดูว่าโฮชิพูดแถวนั้นยังไง (ในเกมกรอบยืดตามข้อความ)'), pvBox, pvPage);
  preview(draft.rows['tour.hello'].text, draft.rows['tour.hello'].emo);

  // ---------------------------------------------------------------- switches and numbers
  const onBox = h('input', { type: 'checkbox', checked: draft.on });
  onBox.onchange = () => (draft.on = onBox.checked);
  const parts = HOSHI_PARTS.map((p) => {
    const c = h('input', { type: 'checkbox', checked: draft.parts[p.id] });
    c.onchange = () => (draft.parts[p.id] = c.checked);
    return h('label', { style: 'display:block' }, c, ` ${p.label}`);
  });
  const nums = (Object.keys(HOSHI_NUMS) as HoshiNum[]).map((k) => {
    const [cv, lo, hi, label] = HOSHI_NUMS[k];
    const i = h('input', { type: 'number', min: String(lo), max: String(hi), step: '1', value: String(draft.nums[k]), style: 'width:6em' });
    i.oninput = () => {
      const v = Number(i.value);
      if (Number.isInteger(v) && v >= lo && v <= hi) draft.nums[k] = v;
    };
    return h('label', { style: 'display:block;margin:3px 0' }, i, ` ${label} `, h('span', { class: 'muted' }, `(โค้ด ${cv}, ${lo}–${hi})`));
  });
  const setCard = h('div', { class: 'card' },
    h('h3', {}, 'สวิตช์และตัวเลข'),
    h('label', { style: 'display:block;font-weight:700' }, onBox, ' เปิดโฮชิทั้งหมด'),
    h('div', { style: 'margin:6px 0 10px 18px' }, ...parts),
    ...nums,
    h('div', { class: 'muted' }, 'จำว่าผู้เล่นดูคำอธิบายไหนแล้ว เก็บในเครื่องของผู้เล่น (localStorage) · บอสตะโกนยังเป็นบอสพูด · โทรโข่งและประกาศของคนอื่นทั้งเซิร์ฟแสดงแบบเดิม'));

  // ---------------------------------------------------------------- the lines
  const rowEl = (d: HoshiRowDef, withCd: boolean, kind: 'event' | 'announce' = 'event'): HTMLElement => {
    const r = draft.rows[d.id];
    const on = h('input', { type: 'checkbox', checked: r.on, title: 'เปิด/ปิดแถวนี้' });
    on.onchange = () => (r.on = on.checked);
    const emo = h('select', {}, ...HOSHI_EMOS.map((e) => h('option', { value: e.id, selected: e.id === r.emo }, e.label)));
    emo.onchange = () => { r.emo = emo.value as HoshiEmo; preview(r.text, r.emo, kind); };
    const text = h('textarea', { rows: String(Math.max(1, r.text.split('\n').length)), style: 'width:100%;font:inherit', title: `บรรทัดละ 1 หน้า (สูงสุด ${HOSHI_PAGES} หน้า หน้าละ ${HOSHI_PAGE_LEN} ตัวอักษร)` });
    text.value = r.text;
    text.oninput = () => { r.text = text.value; };
    const cd = h('input', { type: 'number', min: '0', max: '3600', step: '1', value: String(r.cd), style: 'width:5em', title: 'คูลดาวน์ (วินาที) ก่อนพูดเรื่องเดิมอีก' });
    cd.oninput = () => { const v = Number(cd.value); if (Number.isInteger(v) && v >= 0 && v <= 3600) r.cd = v; };
    const play = h('button', { title: 'ดูตัวอย่าง' }, '▶');
    play.onclick = () => preview(r.text, r.emo, kind);
    const undo = h('button', { title: 'คืนค่าในโค้ดของแถวนี้' }, '↺');
    undo.onclick = () => {
      const c = code.rows[d.id];
      Object.assign(r, c);
      on.checked = c.on; emo.value = c.emo; text.value = c.text; cd.value = String(c.cd);
      preview(r.text, r.emo, kind);
    };
    return h('div', { style: 'display:grid;grid-template-columns:auto 11em 8em auto 1fr auto auto;gap:6px;align-items:start;margin:6px 0;padding-bottom:6px;border-bottom:1px solid #8884' },
      on, h('b', {}, d.label), emo, withCd ? h('span', {}, cd, ' วิ') : h('span', {}), text, play, undo);
  };
  const rowsCard = (title: string, note: string, defs: HoshiRowDef[], withCd: boolean): HTMLElement =>
    h('div', { class: 'card' }, h('h3', {}, title), h('div', { class: 'muted' }, note), ...defs.map((d) => rowEl(d, withCd)));

  const evCard = rowsCard('ตอบสนองเหตุการณ์', 'กรอบขึ้นเหนือแถบสกิลแล้วหายเองตามเวลาที่ตั้ง · {lv} เลเวล · {n} ระดับตีบวก · {item} ชื่อของ · {boss} ชื่อบอส · {map} ชื่อแมพ · {why} เหตุผลที่ Auto หยุด', HOSHI_EVENTS, true);
  const tourCard = rowsCard('สอนตอนเริ่ม', 'ตัวละครเลเวลไม่เกิน 3 เข้าเกมครั้งแรกในเครื่องนั้น โฮชิลอยไปชี้ทีละขั้นตามลำดับนี้ (ปิดแถว = ข้ามขั้นนั้น)', HOSHI_TOUR, false);
  const topicCard = rowsCard('อธิบายระบบ (ต่อหน้าต่าง)', 'ขึ้นตอนเปิดหน้าต่างนั้นครั้งแรก และทุกครั้งที่กดรูปโฮชิที่หัวหน้าต่าง · บรรทัดละ 1 หน้า', HOSHI_TOPICS, false);
  const annBtn = h('button', {}, '▶ ดูตัวอย่างประกาศ');
  annBtn.onclick = () => preview('ประกาศจาก GM\nเซิร์ฟเวอร์จะปิดปรับปรุงคืนนี้ 23:00–01:00 น. ระหว่างนั้นเข้าเกมไม่ได้นะ', 'happy', 'announce');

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
    if (!confirm(reset ? 'คืนค่าโฮชิทั้งหมดเป็นค่าในโค้ด (ทั้งเซิร์ฟ)?' : 'บันทึกการตั้งค่าโฮชิทั้งเซิร์ฟ? มีผลกับผู้เล่นทันที')) return;
    msg.className = 'msg';
    msg.textContent = 'กำลังบันทึก…';
    try {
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

  view.replaceChildren(
    h('div', { class: 'card' }, h('h2', {}, 'โฮชิ (มาสคอต)'),
      h('div', { class: 'muted' }, 'ภูติจิ๋วสอนเล่น อธิบายระบบ ตอบสนองเหตุการณ์ และอ่านประกาศจากแอดมิน · บันทึกทั้งเซิร์ฟ เก็บเฉพาะค่าที่ต่างจากโค้ด'),
      h('div', { style: 'display:flex;gap:8px;margin-top:8px' }, saveBtn, resetBtn, annBtn), msg),
    pvCardBox, setCard, evCard, tourCard, topicCard,
  );
}
