import { BROADCAST_EVERY_MS, BROADCAST_MAX } from '../../shared/admin';
import { mergeBalance, type BalanceTuning } from '../../shared/balance';
import { HOSHI_ANNOUNCE, HOSHI_SLOT_PART, hoshiPeekPic } from '../../shared/hoshi';
import { h, api, me } from '../core';
import { hoshiScreen } from '../hoshiScreen';

export function broadcastCard(): HTMLElement {
  const text = h('textarea', { rows: 3, maxLength: BROADCAST_MAX, placeholder: 'เช่น อีก 30 นาทีจะปิดปรับปรุง' }) as HTMLTextAreaElement;
  const count = h('span', { class: 'muted' }, `0/${BROADCAST_MAX}`);
  const msg = h('div', { class: 'msg' });
  const btn = h('button', { class: 'primary' }, 'ส่ง');

  // What players will see (owner 2026-12-01: "แสดงตัวอย่างก่อนประกาศ เป็นหน้าจอที่จะขึ้นจริง"): Hoshi reading it in her frame
  // where "จัดหน้าจอเกม" put it, or the old banner when she doesn't read announcements (on that screen).
  // The live settings come with the balance settings; without the balance tool the code's settings are shown.
  let bal = mergeBalance({});
  const from = me ? `${me.roleName} ${me.username}` : 'แอดมิน';
  const screen = hoshiScreen();
  const how = h('div', { class: 'muted', style: 'margin-top:4px' });
  const draw = (): void => {
    const t = text.value.trim() || 'พิมพ์ข้อความด้านบนเพื่อดูตัวอย่าง';
    const c = bal.hoshi;
    const r = c.rows[HOSHI_ANNOUNCE.id];
    const hidden = !!bal.hudLayout[screen.device()]?.[HOSHI_SLOT_PART.announce]?.hide;
    const byHoshi = c.on && c.parts.announce && r.on && !hidden;
    screen.banner(byHoshi ? null : { text: t, from });
    screen.show(byHoshi ? {
      kind: 'announce', pages: [t], page: 0, head: `ประกาศจาก ${from}`, pic: hoshiPeekPic(r),
      nums: { width: c.nums.width, annWidth: c.nums.annWidth, fontPx: c.nums.fontPx, size: c.nums.size / 100 }, layout: bal.hudLayout,
    } : null);
    how.textContent = byHoshi
      ? 'บนจอนี้: โฮชิอ่านประกาศในกรอบ ค้างจนผู้เล่นกดปิด + บรรทัดในแชท (ตั้งรูป/เปิดปิดที่แท็บ "โฮชิ" · ตำแหน่ง/ขนาดที่ "จัดหน้าจอเกม")'
      : 'บนจอนี้: ป้ายกลางจอ 10 วินาที + บรรทัดในแชท (โฮชิไม่ได้อ่านประกาศ: ปิดที่แท็บ "โฮชิ" หรือซ่อนกรอบใน "จัดหน้าจอเกม")';
  };
  screen.onDevice = draw;
  void api<{ tuning: BalanceTuning }>('GET', '/admin/balance').then((r) => { bal = mergeBalance(r.tuning); draw(); }).catch(() => draw());

  text.oninput = () => {
    count.textContent = `${text.value.length}/${BROADCAST_MAX}`;
    draw();
  };
  btn.onclick = async () => {
    if (!text.value.trim()) return;
    if (!confirm(`ส่งถึงผู้เล่นทุกคนที่ออนไลน์?\n\n${text.value.trim()}`)) return;
    btn.disabled = true;
    try {
      const r = await api<{ msg: string }>('POST', '/admin/broadcast', { text: text.value });
      msg.className = 'msg ok';
      msg.textContent = r.msg;
      text.value = '';
      count.textContent = `0/${BROADCAST_MAX}`;
      draw();
    } catch (e) {
      msg.className = 'msg bad';
      msg.textContent = (e as Error).message;
    }
    btn.disabled = false;
  };
  draw();
  return h('div', { class: 'card' }, h('h2', {}, 'ประกาศถึงผู้เล่นทุกคน'),
    h('div', { class: 'muted', style: 'margin:-6px 0 8px' },
      `ผู้เล่นเห็นโฮชิอ่านประกาศ (หรือป้ายกลางจอ 10 วินาทีถ้าโฮชิไม่อ่าน) และข้อความในแชท พร้อมชื่อผู้ส่ง · ส่งได้ทุก ${BROADCAST_EVERY_MS / 1000} วินาที · ส่งถึงคนเดียวได้จากปุ่ม 📢 ในตารางออนไลน์`),
    text, h('div', { class: 'row', style: 'margin-top:8px;align-items:center' }, count, h('span', { style: 'flex:1' }), btn), msg,
    h('h3', { style: 'margin-top:12px' }, 'ตัวอย่างหน้าจอผู้เล่น'), h('div', { style: 'max-width:820px' }, screen.el, how));
}
