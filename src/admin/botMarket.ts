// The market card of the "บอทผู้เล่น" tab (plan docs/plans/BOT_PLAYERS_PLAN.md §12.4, docs/systems/bots.md): how many
// listings, caps per seller / kind / grade, start price per grade, which slots and kinds, listing life, check round,
// the "take every bot listing down" button, and what sold per day (gold that left the game). The on/off switch is
// "บอทลงขายในตลาดฝากขาย" on the settings card. The server checks every value again (server/admin-bot-market.ts).
import { BOT_MARKET_RANGES, BOT_PLUS_WEIGHT, type AdminBotMarket, type BotMarketConfig } from '../shared/botMarket';
import { RARITIES, SLOT_LABEL, SLOTS, type Rarity, type SlotId } from '../shared/types';
import { api, fmt, h } from './core';

const GRADE: Record<Rarity, string> = { common: 'ขาว', uncommon: 'เขียว', rare: 'ฟ้า', epic: 'ม่วง', legendary: 'ส้ม' };

/** A card that loads itself; the tab keeps the same node when it redraws. */
export function botMarketCard(): HTMLElement {
  const box = h('div', { class: 'card' }, h('h2', {}, 'บอทลงขายในตลาด'), h('div', { class: 'muted' }, 'กำลังโหลด…'));
  let st: AdminBotMarket;
  const msg = h('div', { class: 'msg' });
  const say = (text: string, ok: boolean): void => {
    msg.className = ok ? 'msg ok' : 'msg bad';
    msg.textContent = text;
  };
  const run = async (f: () => Promise<AdminBotMarket>, done: string | ((s: AdminBotMarket) => string)): Promise<void> => {
    try {
      st = await f();
      draw();
      say(typeof done === 'string' ? done : done(st), true);
    } catch (e) {
      say((e as Error).message, false);
    }
  };
  const num = (v: number, [lo, hi]: readonly [number, number], step = 1, width = '5em'): HTMLInputElement =>
    h('input', { type: 'number', min: String(lo), max: String(hi), step: String(step), value: String(v), style: `width:${width}` }) as HTMLInputElement;
  const check = (v: boolean): HTMLInputElement => {
    const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
    c.checked = v;
    return c;
  };
  const row = (...kids: (Node | string)[]): HTMLElement => h('label', { style: 'display:block;margin:6px 0' }, ...kids);
  const dflt = (v: unknown): string => ` (ค่าในโค้ด ${String(v)})`;

  function draw(): void {
    const c = st.config;
    const d = st.defaults;
    const R = BOT_MARKET_RANGES;
    const max = num(c.max, R.max);
    const perSeller = num(c.perSeller, R.perSeller);
    const perItem = num(c.perItem, R.perItem);
    const cap = Object.fromEntries(RARITIES.map((r) => [r, num(c.rarityCap[r], R.rarityCap)])) as Record<Rarity, HTMLInputElement>;
    const mult = Object.fromEntries(RARITIES.map((r) => [r, num(c.mult[r], R.mult, 0.5)])) as Record<Rarity, HTMLInputElement>;
    const over0 = num(c.overReal[0], R.overReal, 0.1);
    const over1 = num(c.overReal[1], R.overReal, 0.1);
    const slots = Object.fromEntries(SLOTS.map((s) => [s, check(c.slots[s])])) as Record<SlotId, HTMLInputElement>;
    const banned = new Set(c.banned);
    const kindSel = h('select', {}, h('option', { value: '' }, '— เลือกของที่จะห้ามลง —'),
      ...st.kinds.filter((k) => !banned.has(k.id)).map((k) => h('option', { value: k.id }, `${SLOT_LABEL[k.slot]} · ${k.name} (Lv${k.minLevel}+, ${k.id})`))) as HTMLSelectElement;
    const kindName = (id: string): string => st.kinds.find((k) => k.id === id)?.name ?? id;
    const bannedList = h('div', {}, ...[...banned].map((id) => h('span', { style: 'display:inline-block;margin:2px 6px 2px 0' },
      `${kindName(id)} (${id}) `, h('button', { onclick: () => { banned.delete(id); void save(); } }, '✕'))));
    const h0 = num(c.hours[0], R.hours);
    const h1 = num(c.hours[1], R.hours);
    const checkMin = num(c.checkMin, R.checkMin);

    const read = (): BotMarketConfig => ({
      max: Number(max.value), perSeller: Number(perSeller.value), perItem: Number(perItem.value),
      rarityCap: Object.fromEntries(RARITIES.map((r) => [r, Number(cap[r].value)])) as Record<Rarity, number>,
      mult: Object.fromEntries(RARITIES.map((r) => [r, Number(mult[r].value)])) as Record<Rarity, number>,
      overReal: [Number(over0.value), Number(over1.value)],
      slots: Object.fromEntries(SLOTS.map((s) => [s, slots[s].checked])) as Record<SlotId, boolean>,
      banned: [...banned], hours: [Number(h0.value), Number(h1.value)], checkMin: Number(checkMin.value),
    });
    const save = (): Promise<void> => run(() => api<AdminBotMarket>('POST', '/admin/bots/market/config', { config: read() }), 'บันทึกแล้ว');
    const addBan = h('button', { onclick: () => { if (kindSel.value) { banned.add(kindSel.value); void save(); } } }, 'ห้ามลง');

    const gradeTable = h('div', { style: 'overflow-x:auto' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'เกรด'), h('th', {}, 'ในตลาดตอนนี้'), h('th', {}, 'เพดาน (0 = ไม่ลง)'), h('th', {}, 'ราคาร้าน NPC ×'), h('th', {}, 'ค่าในโค้ด'))),
      h('tbody', {}, ...RARITIES.map((r) => h('tr', {},
        h('td', {}, GRADE[r]), h('td', {}, fmt(st.activeBy[r] ?? 0)), h('td', {}, cap[r]), h('td', {}, mult[r]),
        h('td', { class: 'muted' }, `เพดาน ${d.rarityCap[r]} · ×${d.mult[r]}`))))));
    const daysTable = st.days.length
      ? h('div', { style: 'overflow-x:auto' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'วัน (เวลาไทย)'), h('th', {}, 'ขายได้ (ชิ้น)'), h('th', {}, 'ทองที่หายไปจากเกม'))),
        h('tbody', {}, ...st.days.map((x) => h('tr', {}, h('td', {}, x.day), h('td', {}, fmt(x.sold)), h('td', {}, `${fmt(x.gold)} G`))))))
      : h('div', { class: 'muted' }, 'ยังไม่มีของบอทที่ขายได้ใน 14 วันล่าสุด');

    box.replaceChildren(
      h('h2', {}, 'บอทลงขายในตลาด'),
      h('div', { class: 'muted' }, `สวิตช์ ${st.on ? 'เปิด' : 'ปิด'} (ติ๊ก "บอทลงขายในตลาดฝากขาย" ในการ์ดตั้งค่า) · ปิดสวิตช์ = หยุดลงของใหม่ ของที่ลงแล้วค้างจนหมดเวลา · ` +
        'บอทลงอุปกรณ์อย่างเดียว ตีบวกสุ่ม +0 ถึง +5 ' + `(+0–+5 = ${BOT_PLUS_WEIGHT.join('/')}%) ` +
        'ผู้ขายใช้ชื่อจากรายชื่อบอท · ถ้ามีคนจริงลงของชนิดและเกรดเดียวกัน (บวกต่างไม่เกิน 1) บอทตั้งราคาแพงกว่าของคนจริง และถ้าคนจริงลงแพงกว่าบอทภายหลัง บอทถอนรายการนั้นในรอบเช็กถัดไป · ' +
        'ทองที่ผู้เล่นจ่ายซื้อของบอทหายไปจากเกม ไม่เข้ากล่องรับของของใคร · ราคาอ้างอิงในหน้าลงขายของผู้เล่นไม่นับของบอท'),
      h('h3', {}, `ในตลาดตอนนี้ ${fmt(st.active)} รายการ`),
      st.sellers ? '' : h('div', { class: 'msg bad' }, 'ยังไม่มีรายชื่อบอท = บอทไม่ลงของ (เพิ่ม/สุ่มชื่อในการ์ดรายชื่อด้านล่าง)'),
      h('button', { onclick: () => confirm('ถอดประกาศของบอททั้งหมดออกจากตลาดตอนนี้? (สวิตช์ไม่เปลี่ยน ถ้ายังเปิดอยู่บอทจะทยอยลงใหม่)') &&
        void run(() => api<AdminBotMarket & { pulled: number }>('POST', '/admin/bots/market/pull', {}), (s) => `ถอดแล้ว ${(s as AdminBotMarket & { pulled: number }).pulled} รายการ`) }, '🧺 ถอดประกาศของบอททั้งหมด'),
      h('h3', {}, 'จำนวน'),
      row('ประกาศของบอทพร้อมกันสูงสุด ', max, dflt(d.max)),
      h('div', { class: 'muted' }, 'ตัวเลขนี้คือช่วงคนเยอะ ช่วงอื่นลดตามกราฟเวลาของวันในการ์ดตั้งค่า และลงทีละรายการ (ไม่เกิน 1 รายการต่อนาที)'),
      row('ต่อชื่อผู้ขาย 1 ชื่อ ', perSeller, dflt(d.perSeller)),
      row('ต่อของชนิดเดียวกัน ', perItem, dflt(d.perItem)),
      h('h3', {}, 'เกรดและราคาตั้งต้น'),
      h('div', { class: 'muted' }, 'ราคาตั้งต้น = ราคาที่พ่อค้า NPC รับซื้อ (รวมบวก) × ตัวคูณ แล้วสุ่ม ±15% ใช้เมื่อไม่มีของคนจริงในตลาดและไม่มีประวัติขายได้ · มีประวัติขายได้ของคนจริง = ค่ากลางของราคานั้น ±15%'),
      gradeTable,
      row('มีของคนจริงชนิดเดียวกันในตลาด: ราคา = ของคนจริงที่แพงสุด × ', over0, ' ถึง ', over1, dflt(`${d.overReal[0]}–${d.overReal[1]}`)),
      h('h3', {}, 'ช่องอุปกรณ์ที่ลงได้'),
      h('div', { style: 'display:flex;flex-wrap:wrap;gap:4px 14px' }, ...SLOTS.map((s) => h('label', {}, slots[s], ` ${SLOT_LABEL[s]}`))),
      h('h3', {}, 'ของที่ห้ามลง'),
      bannedList.childElementCount ? bannedList : h('div', { class: 'muted' }, 'ไม่มี'),
      h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:4px' }, kindSel, addBan),
      h('h3', {}, 'เวลา'),
      row('ถอนประกาศเองหลัง ', h0, ' ถึง ', h1, ' ชม. (ผู้เล่นเห็นเวลาเหลือ 48 ชม. เหมือนของคนจริง)', dflt(`${d.hours[0]}–${d.hours[1]}`)),
      row('รอบเช็กการตัดราคาคนจริง ทุก ', checkMin, ' นาที', dflt(d.checkMin)),
      h('div', { style: 'margin-top:8px' },
        h('button', { class: 'primary', onclick: () => void save() }, 'บันทึกค่าตลาดบอท'), ' ',
        h('button', { onclick: () => confirm('คืนค่าตลาดบอทเป็นค่าในโค้ด?') && void run(() => api<AdminBotMarket>('POST', '/admin/bots/market/reset', {}), 'คืนค่าในโค้ดแล้ว') }, 'คืนค่าในโค้ด')),
      msg,
      h('h3', {}, 'ยอดของบอทต่อวัน (14 วันล่าสุด)'),
      daysTable);
  }

  void (async () => {
    try {
      st = await api<AdminBotMarket>('GET', '/admin/bots/market');
      draw();
    } catch (e) {
      box.replaceChildren(h('h2', {}, 'บอทลงขายในตลาด'), h('div', { class: 'msg bad' }, `โหลดไม่สำเร็จ: ${(e as Error).message}`));
    }
  })();
  return box;
}
