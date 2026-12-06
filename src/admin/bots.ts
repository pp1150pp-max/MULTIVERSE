// The "บอทผู้เล่น" tab (docs/systems/bots.md, plan docs/plans/BOT_PLAYERS_PLAN.md §7): the main switch and the market switch
// (both off in the code), the emergency stop buttons, targets per CH / map / server, the hour graph, the other numbers,
// the roster of names (look, add, delete, roll new ones), and "ตอนนี้": real players and bots apart per map / CH, and every
// bot online (plan §7, §7.1). Only the `bots` tool opens it; the server checks every value again (server/admin-bots.ts).
import {
  BOT_CH_MAX, BOT_HABIT_NAME, BOT_HABITS, BOT_RANGES, BOT_STATE_NAME, type AdminBots, type BotConfig, type BotHabit, type BotRow,
} from '../shared/bots';
import { CLASS_IDS } from '../shared/data/classes';
import { MAX_LEVEL } from '../shared/formulas';
import type { ClassId } from '../shared/types';
import { api, fmt, h, time, view } from './core';
import { botMarketCard } from './botMarket';

const CLASS_NAME: Record<ClassId, string> = { sword: 'นักดาบ', mage: 'นักเวท', gunslinger: 'มือปืน' };

export async function renderBots(): Promise<void> {
  const box = h('div', {}, h('div', { class: 'muted' }, 'กำลังโหลด…'));
  view.append(box);
  let st: AdminBots;
  try {
    st = await api<AdminBots>('GET', '/admin/bots');
  } catch (e) {
    box.replaceChildren(h('div', { class: 'msg bad' }, `โหลดไม่สำเร็จ: ${(e as Error).message}`));
    return;
  }
  const msg = h('div', { class: 'msg' });
  const say = (text: string, ok: boolean): void => {
    msg.className = ok ? 'msg ok' : 'msg bad';
    msg.textContent = text;
  };
  const run = async (f: () => Promise<AdminBots>, done: string): Promise<void> => {
    try {
      st = await f();
      draw();
      say(done, true);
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
  const dflt = (v: unknown): string => ` (ค่าในโค้ด ${typeof v === 'boolean' ? (v ? 'เปิด' : 'ปิด') : String(v)})`;

  /** The settings card: everything in one save, the server checks it all again. */
  const settingsCard = (): HTMLElement => {
    const c = st.config;
    const d = st.defaults;
    const on = check(c.on);
    const market = check(c.market);
    const chTown = num(c.perChTown, BOT_RANGES.perChTown);
    const chFarm = num(c.perChFarm, BOT_RANGES.perChFarm);
    const total = num(c.total, BOT_RANGES.total);
    const mapIn = new Map<string, HTMLInputElement>();
    const mapRows = st.maps.map((m) => {
      const inp = num(c.maps[m.id] ?? m.def, BOT_RANGES.map);
      mapIn.set(m.id, inp);
      return h('tr', {}, h('td', {}, m.name), h('td', {}, m.town ? 'เมือง' : 'แมพฟาร์ม'), h('td', {}, `ชั้น ${m.floor}`), h('td', {}, inp), h('td', { class: 'muted' }, String(m.def)));
    });
    const hourIn = c.hours.map((v) => num(v, BOT_RANGES.hour, 1, '4em'));
    const reduceAt = num(c.reduceAt, BOT_RANGES.reduceAt);
    const sMin = num(c.sessionMin[0], BOT_RANGES.sessionMin);
    const sMax = num(c.sessionMin[1], BOT_RANGES.sessionMin);
    const releaseR = num(c.releaseR, BOT_RANGES.releaseR);
    const respawn = num(c.respawnMult, BOT_RANGES.respawnMult, 0.05);
    const cash = num(c.cashPct, BOT_RANGES.cashPct);
    const skin = num(c.skinPct, BOT_RANGES.skinPct);
    const perfMs = num(c.perfMs, BOT_RANGES.perfMs, 0.5);
    const partyPct = num(c.partyPct, BOT_RANGES.partyPct);
    const blockKeep = num(c.blockKeep, BOT_RANGES.blockKeep);
    const fMin = num(c.farmMin[0], BOT_RANGES.farmMin);
    const fMax = num(c.farmMin[1], BOT_RANGES.farmMin);
    const rMin = num(c.restSec[0], BOT_RANGES.restSec);
    const rMax = num(c.restSec[1], BOT_RANGES.restSec);
    const eMin = num(c.restEvery[0], BOT_RANGES.restEvery);
    const eMax = num(c.restEvery[1], BOT_RANGES.restEvery);
    const drainMin = num(c.drainMin, BOT_RANGES.drainMin);
    const lvMin = num(c.levelDay[0], BOT_RANGES.levelDay);
    const lvMax = num(c.levelDay[1], BOT_RANGES.levelDay);
    const lvSlow = num(c.levelSlow, BOT_RANGES.levelSlow);
    const skMin = num(c.skillSec[0], BOT_RANGES.skillSec);
    const skMax = num(c.skillSec[1], BOT_RANGES.skillSec);
    const fightBack = check(c.fightBack);
    const fightMoves = check(c.fightMoves);

    const read = (): BotConfig => ({
      on: on.checked, market: market.checked,
      perChTown: Number(chTown.value), perChFarm: Number(chFarm.value), total: Number(total.value),
      maps: Object.fromEntries(st.maps.map((m) => [m.id, Number(mapIn.get(m.id)!.value)])),
      hours: hourIn.map((x) => Number(x.value)), reduceAt: Number(reduceAt.value),
      sessionMin: [Number(sMin.value), Number(sMax.value)], releaseR: Number(releaseR.value), respawnMult: Number(respawn.value),
      cashPct: Number(cash.value), skinPct: Number(skin.value), perfMs: Number(perfMs.value),
      partyPct: Number(partyPct.value), blockKeep: Number(blockKeep.value),
      farmMin: [Number(fMin.value), Number(fMax.value)], restSec: [Number(rMin.value), Number(rMax.value)], restEvery: [Number(eMin.value), Number(eMax.value)],
      drainMin: Number(drainMin.value), levelDay: [Number(lvMin.value), Number(lvMax.value)], levelSlow: Number(lvSlow.value),
      skillSec: [Number(skMin.value), Number(skMax.value)],
      fightBack: fightBack.checked, fightMoves: fightMoves.checked,
    });
    const save = h('button', { class: 'primary', onclick: () => void run(() => api<AdminBots>('POST', '/admin/bots/config', { config: read() }), 'บันทึกแล้ว') }, 'บันทึกค่าบอท');
    const reset = h('button', { onclick: () => confirm('คืนค่าบอททั้งหมดเป็นค่าในโค้ด? (สวิตช์ทุกตัวกลับเป็นปิด · รายชื่อบอทไม่หาย)') && void run(() => api<AdminBots>('POST', '/admin/bots/reset', {}), 'คืนค่าในโค้ดแล้ว') }, 'คืนค่าในโค้ด');

    const hours = h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(5.5em,1fr));gap:4px' },
      ...hourIn.map((inp, i) => h('label', { style: 'display:flex;flex-direction:column;font-size:12px' }, `${String(i).padStart(2, '0')}:00`, inp)));

    return h('div', { class: 'card' },
      h('h2', {}, 'บอทผู้เล่น: ตั้งค่า'),
      h('div', { class: 'muted' }, `บอทอยู่ในเมืองและแมพฟาร์ม (ไม่เข้าห้องบอส) · ค่าที่บันทึกมีผลภายในไม่กี่วินาที · ผู้เล่นชวนตี้ ขอเทรด กระซิบ ขอเป็นเพื่อน และบล็อกบอทได้เหมือนคนจริง (บอทไม่ตอบ)`),
      h('h3', {}, 'สวิตช์'),
      row(on, ` สวิตช์หลัก: เปิดบอท${dflt(d.on)}`),
      row(market, ` บอทลงขายในตลาดฝากขาย${dflt(d.market)}`),
      h('h3', {}, 'จำนวน'),
      row('บอทต่อ CH ในเมือง ', chTown, dflt(d.perChTown)),
      row('บอทต่อ CH ในแมพฟาร์ม ', chFarm, dflt(d.perChFarm)),
      h('div', { class: 'muted' }, `คนจริงบวกบอทใน CH เดียวกันไม่เกิน ${BOT_CH_MAX} เสมอ การจัดห้องของคนจริงนับแค่คนจริงเหมือนเดิม`),
      row('บอทรวมทั้งเซิร์ฟ ', total, dflt(d.total)),
      h('div', { class: 'muted' }, 'ถ้าค่าไหนเกินเพดานอื่น server ใช้ค่าที่น้อยที่สุด'),
      h('h3', {}, 'บอทต่อแมพ (รวมทุก CH ของแมพ · 0 = ไม่มีบอทในแมพนั้น)'),
      h('div', { style: 'overflow-x:auto' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'แมพ'), h('th', {}, 'ชนิด'), h('th', {}, 'ชั้น'), h('th', {}, 'บอท'), h('th', {}, 'ค่าในโค้ด'))),
        h('tbody', {}, ...mapRows))),
      h('h3', {}, 'กราฟเวลาของวัน (% ของเป้า ตามเวลาไทย)'),
      hours,
      h('h3', {}, 'อื่น ๆ'),
      row('ลดบอทเมื่อคนจริงออนไลน์ถึง ', reduceAt, ' คน (0 = ไม่ใช้)', dflt(d.reduceAt)),
      h('div', { class: 'muted' }, 'คนจริงถึง N = เริ่มลด ยิ่งคนจริงเยอะบอทยิ่งน้อย ถึง 2 เท่าของ N บอทเหลือ 0 · บอทออกทีละตัว ไม่หายพร้อมกัน'),
      row('ปิดสวิตช์แล้วบอททยอยออกภายใน ', drainMin, ' นาที (0 = ออกพร้อมกันทันที)', dflt(d.drainMin)),
      row('บอทที่เล่นในวันนั้นเลเวลขึ้น ', lvMin, ' ถึง ', lvMax, ' เลเวลตอนเที่ยงคืน', dflt(`${d.levelDay[0]}–${d.levelDay[1]}`)),
      row('ตั้งแต่เลเวล ', lvSlow, ' ขึ้นไป แต่ละเลเวลขึ้นแค่ครึ่งหนึ่งของครั้ง (ช้าลง)', dflt(d.levelSlow)),
      h('div', { class: 'muted' }, 'เวลาไทย · ไม่เกินเลเวลสูงสุดของคนจริงที่เล่นใน 7 วัน (ยังไม่มีคนจริง = ไม่ขึ้น) · server รีสตาร์ทไม่ขึ้นซ้ำ'),
      row('ระหว่างฟาร์ม บอทใช้สกิล Q/E/R ทุก ', skMin, ' ถึง ', skMax, ' วินาที (0–0 = ไม่ใช้)', dflt(`${d.skillSec[0]}–${d.skillSec[1]}`)),
      h('div', { class: 'muted' }, 'เฉพาะสกิลโจมตีที่เลเวลถึง ภาพเหมือนคนจริง ดาเมจเข้าเฉพาะมอนที่บอทตีได้ (ไม่ดรอป ไม่มี EXP)'),
      row('เวลาเล่นต่อรอบ ', sMin, ' ถึง ', sMax, ' นาที', dflt(`${d.sessionMin[0]}–${d.sessionMin[1]}`)),
      row('ระยะ R ที่บอทปล่อยมอนเมื่อคนจริงเข้าใกล้ ', releaseR, ' หน่วย', dflt(d.releaseR)),
      row('เวลาเกิดของมอนที่บอทฆ่า × ', respawn, dflt(d.respawnMult)),
      h('div', { class: 'muted' }, 'บอทตีเฉพาะมอนธรรมดาที่ไม่มีคนจริงในระยะ R ไม่ได้ไล่คนจริง และไม่โดนคนจริงตีใน 10 วิ · มอนที่บอทฆ่าไม่ดรอปของ ไม่ให้ EXP ไม่นับเควส'),
      row(fightBack, ` มอนสู้กลับบอท: มอนที่บอทตี (รวมที่โดนสกิล) เดินไล่และตีบอท${dflt(d.fightBack)}`),
      row(fightMoves, ` มอนใช้ท่าพิเศษกับบอทด้วย (พุ่งชน กระโดด ขว้าง ไฟฟ้าโซ่ ล่องหน เพลงไซเรน ดำดิน คลื่นดาบ วงคำสาป หดกระดอง หลุดโซ่)${dflt(d.fightMoves)}`),
      h('div', { class: 'muted' }, 'เป็นแค่ภาพ: ท่ามอนที่เล็งบอทไม่มีผลกับคนจริงที่ยืนในวง (ไม่มีดาเมจ สถานะ ผลัก ดึง) · เลือดบอทลดตามที่โดนจริงแต่ไม่ต่ำกว่าพื้นของรอบฟาร์ม (60–95%) ไม่ตาย · คนจริงเข้าระยะ R / ตีมอน / มอนเห็นคนจริง = มอนเลิกสนบอททันที · ปิด "สู้กลับ" = มอนยืนนิ่งแล้วเดินกลับบ้านแบบเดิม ปิด "ท่าพิเศษ" = ตีธรรมดาอย่างเดียว (ฟัน ยิง ลูกซอง คอมโบ)'),
      row('อยู่แมพฟาร์มแมพหนึ่ง ', fMin, ' ถึง ', fMax, ' นาที แล้วย้ายแมพหรือกลับเมือง', dflt(`${d.farmMin[0]}–${d.farmMin[1]}`)),
      row('พักในแมพฟาร์มครั้งละ ', rMin, ' ถึง ', rMax, ' วินาที', dflt(`${d.restSec[0]}–${d.restSec[1]}`)),
      row('ฟาร์ม ', eMin, ' ถึง ', eMax, ' นาที แล้วพัก 1 ครั้ง', dflt(`${d.restEvery[0]}–${d.restEvery[1]}`)),
      row('% บอทที่ใส่ของจากร้านเงินจริงได้ 1 ชิ้น ', cash, dflt(d.cashPct)),
      h('div', { class: 'muted' }, 'ใส่ได้เฉพาะของที่มีคนจริงซื้อแล้ว ตอนนี้แคชช็อปยังปิดขาย จึงยังไม่มีบอทใส่ (0%) ไม่ว่าตั้งเท่าไร'),
      row('% บอทที่ใส่สกินเปลี่ยนเพศ/สกินพิเศษ ', skin, dflt(d.skinPct)),
      row('ลดบอทที่มีตัวในจอลงครึ่งหนึ่งเมื่อบอทใช้เวลาเฉลี่ยเกิน ', perfMs, ' ms ต่อ tick (0 = ไม่ลดเอง)', dflt(d.perfMs)),
      h('div', { class: 'muted' }, '1 tick มีเวลา 33 ms · เช็กทุก 1 นาที ลดได้ถึง 1/8 แล้วเขียน log · ต่ำกว่า 1/3 ของเกณฑ์นาน 10 นาที = คืนทีละขั้น'),
      h('h3', {}, 'เมื่อผู้เล่นชวน/ขอเป็นเพื่อน/บล็อกบอท'),
      row('% บอทที่ "อยู่ในปาร์ตี้" ในรอบเล่นนั้น ', partyPct, dflt(d.partyPct)),
      h('div', { class: 'muted' }, 'สุ่มตอนบอทเข้าเกมแต่ละรอบ · ค้นหาปาร์ตี้เห็นว่าอยู่ในปาร์ตี้ และชวนแล้วขึ้นข้อความเดียวกับคนที่อยู่ปาร์ตี้อื่น · ที่เหลือ ชวนได้แต่ไม่ตอบ (หมดเวลาเอง)'),
      row('บอทเว้นระยะจากคนที่บล็อกมัน ', blockKeep, ' หน่วย (0 = ไม่หลบ)', dflt(d.blockKeep)),
      h('div', { style: 'margin-top:8px' }, save, ' ', reset));
  };

  const stopCard = (): HTMLElement => h('div', { class: 'card' },
    h('h2', {}, 'บอทผู้เล่น: ปิดฉุกเฉิน'),
    h('div', { class: 'muted' }, `ตอนนี้บอทอยู่ในเกม ${fmt(st.live.online)} ตัว · ทั้งสองปุ่มปิดสวิตช์หลักให้ด้วย`),
    h('button', { onclick: () => confirm('ปิดบอททั้งหมดทันที? บอทจะหายพร้อมกันทุกตัว และถอดของที่บอทลงขาย') && void run(() => api<AdminBots>('POST', '/admin/bots/stop', { mode: 'now' }), 'ปิดบอททั้งหมดแล้ว') }, '⛔ ปิดบอททั้งหมดทันที'),
    ' ',
    h('button', { onclick: () => void run(() => api<AdminBots>('POST', '/admin/bots/stop', { mode: 'drain' }), 'สั่งทยอยปิดแล้ว (สวิตช์หลักปิด)') }, `🌙 ทยอยปิดใน ${st.config.drainMin} นาที`),
    st.live.drainEnd ? h('div', { class: 'muted' }, `กำลังทยอยปิด: บอทตัวสุดท้ายออกราว ${time(st.live.drainEnd)}`) : '');

  /** "ตอนนี้" (plan §7, §7.1): real players and bots apart, per map / CH, and every bot online. */
  const liveCard = (): HTMLElement => {
    const L = st.live;
    const chRows = L.maps.map((m) => h('tr', {}, h('td', {}, m.name), h('td', {}, `CH ${m.ch}`), h('td', {}, fmt(m.real)), h('td', {}, fmt(m.bots)),
      h('td', { class: 'muted' }, m.real ? `${fmt(m.shown)} มีตัวในจอ` : 'นอกจอ (ไม่มีคนจริง)')));
    const botRows = L.bots.map((b) => h('tr', {}, h('td', {}, b.name), h('td', {}, CLASS_NAME[b.classId] ?? b.classId), h('td', {}, String(b.level)),
      h('td', {}, `${L.maps.find((m) => m.id === b.zone)?.name ?? b.zone} · CH ${b.ch}`), h('td', {}, BOT_STATE_NAME[b.state] ?? b.state),
      h('td', {}, b.shown ? 'ในจอ' : 'นอกจอ'), h('td', { class: 'muted' }, time(b.since))));
    const refresh = h('button', { onclick: () => void run(() => api<AdminBots>('GET', '/admin/bots'), 'อัปเดตแล้ว') }, '↻ อัปเดต');
    return h('div', { class: 'card' },
      h('h2', {}, 'บอทผู้เล่น: ตอนนี้'),
      h('div', {}, `คนจริงออนไลน์ ${fmt(L.real)} คน · บอท ${fmt(L.online)} ตัว (เป้าตอนนี้ ${fmt(L.target)}) `, refresh),
      h('div', { class: 'muted' }, `บอทใช้เวลาเฉลี่ย ${L.ms} ms ต่อ tick (นาทีล่าสุด)${L.scale < 1 ? ` · ⚠ ภาระสูง: ลดบอทที่มีตัวในจอเหลือ ×${L.scale}` : ''}${L.busy < 1 ? ` · คนจริงเยอะ: เป้าบอทเหลือ ${Math.round(L.busy * 100)}%` : ''} · จำนวนคนจริงที่ใช้โฆษณา/โพสต์ได้คือ "คนจริง" เท่านั้น`),
      h('h3', {}, 'ต่อแมพและ CH'),
      chRows.length ? h('div', { style: 'overflow-x:auto' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'แมพ'), h('th', {}, 'CH'), h('th', {}, 'คนจริง'), h('th', {}, 'บอท'), h('th', {}, ''))),
        h('tbody', {}, ...chRows))) : h('div', { class: 'muted' }, 'ยังไม่มีใครในเมือง'),
      h('h3', {}, 'บอทที่ออนไลน์'),
      botRows.length ? h('div', { style: 'overflow-x:auto' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'ชื่อ'), h('th', {}, 'อาชีพ'), h('th', {}, 'Lv'), h('th', {}, 'อยู่ที่'), h('th', {}, 'สถานะ'), h('th', {}, ''), h('th', {}, 'เข้าเกมเมื่อ'))),
        h('tbody', {}, ...botRows))) : h('div', { class: 'muted' }, 'ไม่มีบอทออนไลน์'));
  };

  const rosterCard = (): HTMLElement => {
    const active = st.roster.filter((b) => b.status === 'active');
    const retired = st.roster.filter((b) => b.status === 'retired');
    const name = h('input', { type: 'text', maxlength: '16', placeholder: 'ชื่อบอท', style: 'width:10em' }) as HTMLInputElement;
    const cls = h('select', {}, h('option', { value: '' }, 'สุ่มอาชีพ'), ...CLASS_IDS.map((c) => h('option', { value: c }, CLASS_NAME[c]))) as HTMLSelectElement;
    const lv = h('input', { type: 'number', min: '1', max: String(MAX_LEVEL), placeholder: 'สุ่มเลเวล', style: 'width:7em' }) as HTMLInputElement;
    const habit = h('select', {}, h('option', { value: '' }, 'สุ่มนิสัย'), ...BOT_HABITS.map((x) => h('option', { value: x }, BOT_HABIT_NAME[x]))) as HTMLSelectElement;
    const add = h('button', { class: 'primary', onclick: () => void run(() => api<AdminBots>('POST', '/admin/bots/roster/add', {
      name: name.value, classId: cls.value || null, level: lv.value ? Number(lv.value) : null, habit: (habit.value as BotHabit) || null,
    }), `เพิ่ม "${name.value.trim()}" แล้ว`) }, 'เพิ่ม');
    const n = h('input', { type: 'number', min: '1', max: String(st.limits.generateMax), value: '20', style: 'width:5em' }) as HTMLInputElement;
    const gen = (replace: boolean) => async (): Promise<void> => {
      if (replace && !confirm(`ลบรายชื่อบอทที่ใช้อยู่ทั้งหมด (${active.length} ชื่อ) แล้วสุ่มใหม่ ${n.value} ชื่อ?`)) return;
      try {
        const r = await api<AdminBots & { added: number }>('POST', '/admin/bots/roster/generate', { n: Number(n.value), replace });
        st = r;
        draw();
        say(`สุ่มเพิ่ม ${r.added} ชื่อแล้ว`, true);
      } catch (e) {
        say((e as Error).message, false);
      }
    };
    const line = (b: BotRow): HTMLElement => h('tr', {},
      h('td', {}, b.name), h('td', {}, CLASS_NAME[b.classId] ?? b.classId), h('td', {}, String(b.level)), h('td', {}, BOT_HABIT_NAME[b.habit] ?? b.habit),
      h('td', { class: 'muted' }, b.lastPlayed ? time(b.lastPlayed) : 'ยังไม่เคยเล่น'),
      h('td', {}, b.status === 'active'
        ? h('button', { onclick: () => confirm(`ลบบอท "${b.name}"?${b.lastPlayed ? ` (เคยเล่นแล้ว: จองชื่อไว้ต่อ ${st.limits.retireDays} วัน)` : ' (ชื่อนี้คนจริงตั้งได้อีกครั้ง)'}`) && void run(() => api<AdminBots>('POST', `/admin/bots/roster/${b.id}/delete`, {}), `ลบ "${b.name}" แล้ว`) }, 'ลบ')
        : h('span', { class: 'muted' }, `เลิกใช้ ${b.retiredAt ? time(b.retiredAt) : ''}`)));
    const table = (rows: BotRow[]): HTMLElement => h('div', { style: 'overflow-x:auto' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'ชื่อ'), h('th', {}, 'อาชีพ'), h('th', {}, 'Lv'), h('th', {}, 'นิสัย'), h('th', {}, 'เล่นล่าสุด'), h('th', {}, ''))),
      h('tbody', {}, ...rows.map(line))));
    return h('div', { class: 'card' },
      h('h2', {}, `บอทผู้เล่น: รายชื่อ (${active.length}/${st.limits.rosterMax})`),
      h('div', { class: 'muted' }, 'ชื่อบอทใช้ซ้ำทุกวันเหมือนขาประจำ · ทุกชื่อถูกจองไว้ คนจริงสร้างตัวละครชื่อเดียวกันไม่ได้ (ขึ้นข้อความเดียวกับชื่อที่มีคนใช้แล้ว) · ระบบเช็กชื่อซ้ำกับตัวละครจริงให้ · ห้ามตั้งชื่อเหมือนผู้เล่นจริงหรือคนดัง · เลเวลสุ่มรอบเลเวลคนจริงที่เล่นใน 7 วันล่าสุด ไม่เกินคนที่สูงสุด'),
      h('h3', {}, 'เพิ่มทีละชื่อ'),
      h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;align-items:center' }, name, cls, lv, habit, add),
      h('h3', {}, 'สุ่มชื่อ'),
      h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;align-items:center' }, 'จำนวน ', n,
        h('button', { onclick: () => void gen(false)() }, '🎲 สุ่มเพิ่ม'),
        h('button', { onclick: () => void gen(true)() }, '🎲 สุ่มชื่อชุดใหม่ (ลบชุดเดิม)')),
      active.length ? table(active) : h('div', { class: 'muted', style: 'margin-top:8px' }, 'ยังไม่มีรายชื่อบอท'),
      retired.length ? h('div', {}, h('h3', {}, `ชื่อที่เลิกใช้แล้ว (ยังจองไว้ ${st.limits.retireDays} วัน)`), table(retired)) : '');
  };

  const marketCard = botMarketCard();
  function draw(): void {
    box.replaceChildren(
      h('div', { class: 'card' },
        h('h2', {}, 'บอทผู้เล่น'),
        h('div', { class: 'muted' }, 'บอทเป็นแค่ภาพให้เมืองและแมพดูมีคน ไม่มีบัญชี ไม่มีของ ไม่ขึ้นอันดับ ไม่แชท และไม่ถูกนับในสถิติคนจริง · ผู้เล่นทั่วไปต้องไม่รู้ว่าเป็นบอท: ห้ามพูดถึงในประกาศ "มีอะไรใหม่" แชท หรือโพสต์ใดๆ'),
        msg),
      stopCard(), liveCard(), settingsCard(), marketCard, rosterCard());
  }
  draw();
}
