// The "อันดับ" tab (docs/systems/leaderboard.md): the settings (switches, how many places, refresh time, the weekly
// reward tables: places, gold, items; solo and party apart) and, from leaderboardClean.ts, the boss records and test
// accounts. Each part shows to whoever has its tool. The server checks every value again (server/admin-leaderboard.ts).
import {
  LB_BOARDS, LB_BOARD_NAME, LB_MINUTES_MAX, LB_MINUTES_MIN, LB_MODES, LB_MODE_NAME, LB_RANK_MAX,
  LB_TIERS_MAX, LB_TOP_MAX, LB_TOP_MIN, type LbConfig, type LbMode, type LbTier,
} from '../shared/leaderboard';
import { describeAttach, type MailAttachItem } from '../shared/mail';
import { ADMIN_GOLD_MAX, ADMIN_ITEMS_MAX } from '../shared/admin';
import { ItemPicker } from './itemPicker';
import { renderLeaderboardClean } from './leaderboardClean';

type Kids = (Node | string | null | undefined | false)[];
type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...kids: Kids) => HTMLElementTagNameMap[K];
type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** The tab: the settings for whoever has `leaderboard`, the cleaning cards for `leaderboardClean`. */
export async function renderLeaderboard(view: HTMLElement, h: H, api: Api, can: { settings: boolean; clean: boolean }): Promise<void> {
  const top = h('div');
  const rest = h('div');
  view.append(top, rest);
  if (can.clean) renderLeaderboardClean(rest, h, api);
  if (can.settings) await renderSettings(top, h, api);
}

async function renderSettings(view: HTMLElement, h: H, api: Api): Promise<void> {
  const box = h('div', {}, h('div', { class: 'muted' }, 'กำลังโหลด…'));
  view.append(box);
  let config: LbConfig;
  try {
    config = (await api<{ config: LbConfig }>('GET', '/admin/leaderboard')).config;
  } catch (e) {
    box.replaceChildren(h('div', { class: 'msg bad' }, `โหลดไม่สำเร็จ: ${(e as Error).message}`));
    return;
  }

  const msg = h('div', { class: 'msg' });
  const say = (text: string, ok: boolean) => {
    msg.className = ok ? 'msg ok' : 'msg bad';
    msg.textContent = text;
  };
  const settings = h('div');
  const draw = (): void => {
    const check = (label: string, on: boolean): [HTMLInputElement, HTMLElement] => {
      const input = h('input', { type: 'checkbox' });
      input.checked = on;
      return [input, h('label', { style: 'display:flex;gap:6px;align-items:center' }, input, label)];
    };
    const number = (value: number, min: number, max: number, width = 90): HTMLInputElement =>
      h('input', { type: 'number', min: String(min), max: String(max), value: String(value), style: `width:${width}px` });
    const [on, onRow] = check('เปิดระบบอันดับ (ปุ่มในเมนู หน้าต่าง ปุ่มที่แท่นบอส และรางวัลรายสัปดาห์)', config.on);
    const boards = LB_BOARDS.map((id) => [id, ...check(`กระดาน${LB_BOARD_NAME[id]}`, config.boards[id])] as const);
    const top = number(config.top, LB_TOP_MIN, LB_TOP_MAX);
    const minutes = number(config.minutes, LB_MINUTES_MIN, LB_MINUTES_MAX);
    const [hide, hideRow] = check('ซ่อนบัญชีแอดมินทุกตำแหน่ง (ไม่ขึ้นอันดับและไม่ได้รางวัล)', config.hideAdmins);
    const [skip, skipRow] = check('ไม่บันทึกสถิติบอสของแอดมินและบัญชีทดสอบ (ปาร์ตี้ที่มีคนกลุ่มนี้อยู่ จะไม่บันทึกทั้งรอบ)', config.skipStaffRuns);
    const [weekly, weeklyRow] = check('แจกรางวัลบอสรายสัปดาห์ทางจดหมาย', config.weekly);
    // The tables being edited; nothing is sent until "บันทึก".
    const rewards = structuredClone(config.rewards);
    const save = async (overrides: unknown): Promise<void> => {
      try {
        config = (await api<{ config: LbConfig }>('POST', '/admin/leaderboard', { overrides })).config;
        draw();
        say('บันทึกแล้ว — มีผลทันที', true);
      } catch (e) {
        say((e as Error).message, false);
      }
    };
    const saveAll = (): void => void save({
      on: on.checked, boards: Object.fromEntries(boards.map(([id, input]) => [id, input.checked])),
      top: Number(top.value), minutes: Number(minutes.value), hideAdmins: hide.checked, skipStaffRuns: skip.checked, weekly: weekly.checked,
      rewards,
    });

    /** One mode's table, drawn again after a row or an item is added or taken out (typed numbers are kept). */
    const rewardTable = (mode: LbMode): HTMLElement => {
      const box = h('div', { style: 'margin-top:10px' });
      const list: LbTier[] = rewards[mode];
      const fill = (): void => {
        let from = 1;
        const froms: HTMLElement[] = [];
        /** "อันดับ N ถึง" of every row, after a row's end place was typed. */
        const renumber = (): void => list.forEach((t, i) => (froms[i].textContent = `อันดับ ${i ? list[i - 1].to + 1 : 1} ถึง`));
        const rows = list.map((t, i) => {
          const label = h('span', {}, `อันดับ ${from} ถึง`);
          froms.push(label);
          from = t.to + 1;
          const to = number(t.to, 1, LB_RANK_MAX, 64);
          to.oninput = () => {
            t.to = Number(to.value);
            renumber();
          };
          const gold = number(t.gold, 0, ADMIN_GOLD_MAX, 100);
          gold.oninput = () => (t.gold = Number(gold.value));
          const chips = t.items.map((item, n) => h('span', { style: 'display:inline-flex;gap:4px;align-items:center;margin-right:8px' },
            describeAttach({ gold: 0, items: [item] })[0],
            h('button', { type: 'button', class: 'small', title: 'เอาออก', onclick: () => {
              t.items.splice(n, 1);
              fill();
            } }, '✕')));
          const picker = new ItemPicker({ bases: [], noGear: true });
          picker.value = 'stone:enhance';
          const count = number(1, 1, ADMIN_ITEMS_MAX, 56);
          const add = h('button', { type: 'button', class: 'small', onclick: () => {
            const [kind, a, b] = picker.value.split(':');
            const n = Number(count.value);
            const pieces = t.items.reduce((s, x) => s + x.count, 0);
            if (!Number.isInteger(n) || n < 1 || pieces + n > ADMIN_ITEMS_MAX) return say(`อันดับละไม่เกิน ${ADMIN_ITEMS_MAX} ชิ้นรวมกัน (ข้อจำกัดของจดหมาย)`, false);
            t.items.push((kind === 'potion' ? { kind, potion: a, size: b, count: n } : { kind: 'stone', stone: a, count: n }) as MailAttachItem);
            fill();
          } }, '＋ แนบ');
          return h('tr', {},
            h('td', { style: 'white-space:nowrap' }, label, ' ', to),
            h('td', {}, gold),
            h('td', {}, h('div', {}, ...chips), h('div', { class: 'row' }, picker.el, count, add)),
            h('td', {}, h('button', { type: 'button', class: 'small danger', onclick: () => {
              list.splice(i, 1);
              fill();
            } }, 'ลบช่วง')));
        });
        const more = h('button', { type: 'button', onclick: () => {
          const last = list.at(-1)?.to ?? 0;
          if (list.length >= LB_TIERS_MAX || last >= LB_RANK_MAX) return say(`เพิ่มได้ไม่เกิน ${LB_TIERS_MAX} ช่วง และไม่เกินอันดับ ${LB_RANK_MAX}`, false);
          list.push({ to: last + 1, gold: 0, items: [] });
          fill();
        } }, '+ เพิ่มช่วงอันดับ');
        box.replaceChildren(
          h('h3', {}, `กระดาน${LB_MODE_NAME[mode]}`),
          list.length
            ? h('table', {}, h('tr', {}, h('th', {}, 'อันดับ'), h('th', {}, 'ทอง'), h('th', {}, 'ไอเทม'), h('th', {}, '')), ...rows)
            : h('div', { class: 'muted' }, 'ไม่แจกรางวัลกระดานนี้'),
          more);
      };
      fill();
      return box;
    };
    settings.replaceChildren(
      h('div', { class: 'card' },
        h('h2', {}, 'อันดับ: ตั้งค่า'),
        h('div', { style: 'display:flex;flex-direction:column;gap:6px' },
          onRow, ...boards.map(([, , row]) => row),
          h('label', {}, `จำนวนอันดับที่แสดง (${LB_TOP_MIN}–${LB_TOP_MAX}) `, top),
          h('label', {}, 'คำนวณอันดับใหม่ทุกกี่นาที (เฉพาะเมื่อมีคนเปิดดู สถิติบอสใหม่ขึ้นทันที) ', minutes),
          hideRow,
          skipRow,
          h('div', { class: 'muted' }, 'Guest บัญชีที่ถูกแบน และบัญชีทดสอบไม่ขึ้นอันดับเสมอ'))),
      h('div', { class: 'card' },
        h('h2', {}, 'รางวัลบอสรายสัปดาห์'),
        h('div', { class: 'muted' }, `ตัดรอบจันทร์ 00:00 เวลาไทย · ตารางเดี่ยวใช้กับกระดานเดี่ยวของบอสทุกตัว ตารางปาร์ตี้ใช้กับกระดานปาร์ตี้ (สมาชิกได้ครบทุกคน) · แต่ละช่วงใส่ทองและไอเทมได้ (รวมไม่เกิน ${ADMIN_ITEMS_MAX} ชิ้น) แจกได้ถึงอันดับ ${LB_RANK_MAX} · ค่าในโค้ด: 50,000 / 30,000 / 15,000 และอันดับ 4–10 ได้ 5,000 · สัปดาห์ที่จบตอนปิดสวิตช์ไม่แจกย้อนหลัง`),
        weeklyRow,
        ...LB_MODES.map(rewardTable),
        h('div', { style: 'display:flex;gap:8px;margin-top:8px' },
          h('button', { class: 'primary', onclick: saveAll }, 'บันทึก'),
          h('button', { onclick: () => confirm('คืนค่าอันดับทั้งหมดเป็นค่าในโค้ด?') && void save({}) }, 'คืนค่าในโค้ดทั้งหมด')),
        msg));
  };
  draw();
  box.replaceChildren(settings);
}
