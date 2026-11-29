// "ช่องทางติดต่อ" card on the Server tab (feature `contact`, server/contact.ts): the links players see under the Login box
// and on the in-game menu's "ติดต่อเรา" page. Rows: on/off, emoji, name, link, move, delete; add a row; save; back to the code's list.
import { CONTACT_ICON_MAX, CONTACT_LABEL_MAX, CONTACT_MAX, CONTACT_URL_MAX, type AdminContact, type ContactLink } from '../../shared/contact';
import { h, api } from '../core';

export function contactCard(): HTMLElement {
  const msg = h('div', { class: 'msg' });
  const list = h('div');
  const add = h('button', {}, '＋ เพิ่มช่องทาง');
  const save = h('button', { class: 'primary' }, 'บันทึก');
  const reset = h('button', {}, 'คืนค่าในโค้ด (Facebook + Discord)');
  let rows: ContactLink[] = [];
  const say = (text: string, good: boolean) => {
    msg.className = good ? 'msg ok' : 'msg bad';
    msg.textContent = text;
  };

  const draw = () => {
    list.replaceChildren(...rows.map((r, i) => {
      const on = h('input', { type: 'checkbox', checked: r.on, title: 'แสดงให้ผู้เล่นเห็น', onchange: () => (r.on = on.checked) });
      const icon = h('input', { value: r.icon, maxLength: CONTACT_ICON_MAX * 2, placeholder: '💬', style: 'width:52px;text-align:center', oninput: () => (r.icon = icon.value) });
      const label = h('input', { value: r.label, maxLength: CONTACT_LABEL_MAX, placeholder: 'ชื่อ เช่น Discord', style: 'width:140px', oninput: () => (r.label = label.value) });
      const url = h('input', { value: r.url, maxLength: CONTACT_URL_MAX, placeholder: 'https://…', style: 'flex:1;min-width:220px', oninput: () => (r.url = url.value) });
      const move = (d: number) => () => {
        const j = i + d;
        if (j < 0 || j >= rows.length) return;
        [rows[i], rows[j]] = [rows[j]!, rows[i]!];
        draw();
      };
      return h('div', { class: 'row', style: 'gap:6px;margin:4px 0;align-items:center;flex-wrap:wrap' },
        h('label', { style: 'display:flex;gap:4px;align-items:center' }, on, 'เปิด'), icon, label, url,
        h('button', { class: 'small', title: 'ขึ้น', disabled: i === 0, onclick: move(-1) }, '▲'),
        h('button', { class: 'small', title: 'ลง', disabled: i === rows.length - 1, onclick: move(1) }, '▼'),
        h('button', { class: 'small danger', onclick: () => { rows.splice(i, 1); draw(); } }, 'ลบ'));
    }));
    if (!rows.length) list.append(h('div', { class: 'muted' }, 'ไม่มีช่องทาง — หน้า Login และปุ่ม "ติดต่อเรา" ในเมนูจะซ่อน'));
    add.disabled = rows.length >= CONTACT_MAX;
  };
  const load = (st: AdminContact) => {
    rows = st.links.map((l) => ({ ...l }));
    reset.disabled = st.isDefault;
    draw();
  };
  const send = async (body: unknown, done: string) => {
    save.disabled = reset.disabled = true;
    try {
      load(await api<AdminContact>('POST', '/admin/contact', body));
      say(done, true);
    } catch (e) {
      say((e as Error).message, false);
      reset.disabled = false;
    } finally {
      save.disabled = false;
    }
  };
  add.onclick = () => {
    rows.push({ label: '', icon: '', url: 'https://', on: true });
    draw();
  };
  save.onclick = () => void send({ links: rows }, 'บันทึกแล้ว — ผู้เล่นเห็นเมื่อเปิดหน้า Login หรือเมนูครั้งถัดไป');
  reset.onclick = () => {
    if (confirm('คืนค่าในโค้ด? รายการที่แก้ไว้จะหาย เหลือ Facebook + Discord')) void send({ reset: true }, 'คืนค่าในโค้ดแล้ว');
  };
  void api<AdminContact>('GET', '/admin/contact').then(load, (e: Error) => say(e.message, false));
  return h('div', { class: 'card' }, h('h2', {}, 'ช่องทางติดต่อ'),
    h('div', { class: 'muted', style: 'margin:-6px 0 10px' },
      `ลิงก์ใต้กล่อง Login และในเมนูเกม → "ติดต่อเรา" (เปิดแท็บใหม่) · ใส่อีโมจิหน้าชื่อได้ ไม่ใส่ก็ได้ · ลิงก์ Facebook ที่ใช้ 📘 / Discord ที่ใช้ 💬 แสดงเป็นไอคอนกระดาษ (เปลี่ยนหรือลบอีโมจิ = แสดงตามที่ใส่) · ลิงก์ต้องขึ้นต้น https:// · สูงสุด ${CONTACT_MAX} ช่องทาง · ปิด = เก็บไว้แต่ไม่แสดง`),
    list, h('div', { class: 'row', style: 'margin:8px 0;gap:6px' }, add, save, reset), msg);
}
