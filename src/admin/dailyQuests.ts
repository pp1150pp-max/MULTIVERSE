// The "เควสรายวัน / รายสัปดาห์" card of the /admin balance tab (src/shared/dailyQuests.ts): the switch, when the
// day and week turn, each task's switch and target, the rewards, the points and the three point chests. Edits
// the balance draft; saving and the server's checks are the tab's own.
import { h } from './core';
import {
  CHEST_POINTS_MAX, PERIOD_NAME, QUEST_KIND_NAME, QUEST_KINDS, QUEST_PERIODS, QUEST_POINTS_MAX, QUEST_TARGET_MAX,
  QUEST_UNIT, WEEKDAY_NAME, type DailyQuestConfig,
} from '../shared/dailyQuests';
import { potionName, POTION_SIZES } from '../shared/data/potions';
import { STONE_NAME } from '../shared/data/stones';
import type { MailAttach, MailAttachItem } from '../shared/mail';
import { TUT_COUNT_MAX, TUT_GOLD_MAX, TUT_LINES_MAX, TUT_STONES, tutRewardText } from '../shared/tutorial';

type NumBox = (get: () => number, set: (n: number) => void, codeVal: number, lo: number, hi: number, step: number, refresh: () => void) => HTMLInputElement;

/** Every potion and stone a reward may give (the same list as the tutorial rewards). */
const KINDS: { label: string; line: MailAttachItem }[] = [
  ...(['hp', 'mp'] as const).flatMap((potion) => POTION_SIZES.map((size) => ({ label: potionName(potion, size), line: { kind: 'potion' as const, potion, size, count: 1 } }))),
  ...TUT_STONES.map((stone) => ({ label: STONE_NAME[stone], line: { kind: 'stone' as const, stone, count: 1 } })),
];
const lineKey = (x: MailAttachItem): string => (x.kind === 'potion' ? `p:${x.potion}:${x.size}` : x.kind === 'stone' ? `s:${x.stone}` : 'e');

/** `draft` is asked for every time: the tab replaces it on save and undo. */
export function dailyQuestCard(draft: () => DailyQuestConfig, code: DailyQuestConfig, numBox: NumBox, changed: () => void): { card: HTMLElement; draw: () => void } {
  const card = h('div', { class: 'card' });
  const draw = (): void => {
    const q = draft();
    const refresh = (): void => {
      changed();
      draw();
    };
    const num = (label: string, get: () => number, set: (n: number) => void, codeVal: number, lo: number, hi: number, after = ''): HTMLElement =>
      h('div', { class: 'row bal-line' }, h('label', {}, `${label} `, numBox(get, set, codeVal, lo, hi, 1, changed)),
        h('span', { class: 'muted' }, ` ${after ? `${after} · ` : ''}ค่าในโค้ด ${codeVal.toLocaleString()}`));
    const check = (label: string, on: boolean, codeOn: boolean, set: (v: boolean) => void): HTMLElement =>
      h('label', { title: `ค่าในโค้ด: ${codeOn ? 'เปิด' : 'ปิด'}`, class: on !== codeOn ? 'bal-changed' : '' },
        h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => { set((e.target as HTMLInputElement).checked); refresh(); } }), ` ${label}`);
    const reward = (title: string, r: MailAttach, cr: MailAttach): HTMLElement => {
      const lines = r.items.map((it, i) => {
        const sel = h('select', {
          onchange: (e: Event) => {
            r.items[i] = { ...KINDS[(e.target as HTMLSelectElement).selectedIndex].line, count: it.count };
            refresh();
          },
        }, ...KINDS.map((o) => h('option', { selected: lineKey(o.line) === lineKey(it) }, o.label)));
        const count = numBox(() => it.count, (n) => { it.count = n; }, it.count, 1, TUT_COUNT_MAX, 1, changed);
        return h('div', { class: 'row bal-line' }, sel, ' × ', count, h('button', { onclick: () => { r.items.splice(i, 1); refresh(); } }, '✕'));
      });
      return h('div', { class: JSON.stringify(r) !== JSON.stringify(cr) ? 'bal-changed' : '', style: 'margin:6px 0;padding:6px;border:1px solid #444;border-radius:4px' },
        h('b', {}, title),
        h('div', { class: 'muted' }, `ค่าในโค้ด: ${tutRewardText(cr)}`),
        num('ทอง (G)', () => r.gold, (n) => { r.gold = n; }, cr.gold, 0, TUT_GOLD_MAX),
        ...lines,
        h('button', { disabled: r.items.length >= TUT_LINES_MAX, onclick: () => { r.items.push({ ...KINDS[0].line }); refresh(); } }, '+ เพิ่มของ'));
    };
    const periods = QUEST_PERIODS.map((p) => {
      const pc = q[p];
      const cc = code[p];
      return h('div', { class: 'bal-line' },
        h('h3', {}, `เควส${PERIOD_NAME[p]}`),
        ...QUEST_KINDS.map((k) => h('div', { class: 'row bal-line' },
          check(QUEST_KIND_NAME[k], pc.tasks[k].on, cc.tasks[k].on, (v) => { pc.tasks[k].on = v; }),
          h('label', {}, ' เป้า ', numBox(() => pc.tasks[k].target, (n) => { pc.tasks[k].target = n; }, cc.tasks[k].target, 1, QUEST_TARGET_MAX, 1, changed)),
          h('span', { class: 'muted' }, ` ${QUEST_UNIT[k]} · ค่าในโค้ด ${cc.tasks[k].target}`))),
        num('คะแนนสัปดาห์ต่อข้อ', () => pc.points, (n) => { pc.points = n; }, cc.points, 0, QUEST_POINTS_MAX),
        reward(`รางวัลต่อข้อ (${PERIOD_NAME[p]})`, pc.reward, cc.reward));
    });
    const chests = q.chests.map((c, i) => h('div', { class: 'bal-line' },
      num(`หีบ ${i + 1} ต้องมี`, () => c.points, (n) => { c.points = n; }, code.chests[i].points, 1, CHEST_POINTS_MAX, 'คะแนน'),
      reward(`ของในหีบ ${i + 1}`, c.reward, code.chests[i].reward)));
    card.replaceChildren(
      h('h2', {}, 'เควสรายวัน / รายสัปดาห์'),
      h('div', { class: 'muted' },
        'ชุดเดียวกันทุกวัน/ทุกสัปดาห์ นับต่อบัญชี (Guest ไม่มี) ไม่ต้องกดรับ server นับจากการกระทำจริง ครบแล้วส่งรางวัลเข้ากล่องจดหมายของบัญชีทันที · ' +
        'ล่ามอนนับทุกตัวที่ตีโดน (ไม่นับตัวที่ถูกเรียกและมินิเกม) · Auto นับเฉพาะตอนออนไลน์ · ปิดข้อไหน = ไม่โชว์และไม่นับ ความคืบหน้าที่เก็บไว้ไม่หาย · ' +
        'ลดเป้าแล้วคนที่ทำเกินแล้วได้รางวัลทันที · ข้อหรือหีบที่จ่ายแล้วในรอบนั้นไม่จ่ายซ้ำ · เปลี่ยนชั่วโมงรีเซ็ตหรือวันเริ่มสัปดาห์กลางรอบ อาจเริ่มนับรอบใหม่'),
      h('div', { class: 'row bal-line' }, check('เปิดระบบเควสรายวัน/รายสัปดาห์', q.on, code.on, (v) => { q.on = v; })),
      num('รีเซ็ตตอน', () => q.resetHour, (n) => { q.resetHour = n; }, code.resetHour, 0, 23, 'นาฬิกา เวลาไทย'),
      h('div', { class: 'row bal-line' },
        h('label', {}, 'รายสัปดาห์เริ่มวัน ',
          h('select', { onchange: (e: Event) => { q.weekStart = (e.target as HTMLSelectElement).selectedIndex; refresh(); } },
            ...WEEKDAY_NAME.map((n, i) => h('option', { selected: i === q.weekStart }, n)))),
        h('span', { class: 'muted' }, ` ค่าในโค้ด ${WEEKDAY_NAME[code.weekStart]}`)),
      ...periods,
      h('h3', {}, 'หีบคะแนนรายสัปดาห์'),
      ...chests,
    );
  };
  return { card, draw };
}
