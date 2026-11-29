// The daily and weekly quests window (rules: src/shared/dailyQuests.ts) and the day's rows for the quest
// tracker. Nothing to press for a reward: the server counts everything and mails it the moment a task is done,
// this only draws what it sends.
import type { Game } from './Game';
import { playSound } from './audio/sfx';
import {
  PERIOD_NAME, QUEST_PERIODS, questName, WEEKDAY_NAME, type QuestPeriod, type QuestPeriodView, type QuestView,
} from '../shared/dailyQuests';
import type { MailAttach } from '../shared/mail';
import { potionName } from '../shared/data/potions';
import { STONE_NAME } from '../shared/data/stones';
import type { StoneKind } from '../shared/types';
import { currentBalance } from '../shared/balance';

const GUEST_MSG = 'Guest ไม่มีเควสรายวัน — สมัครสมาชิกเพื่อรับรางวัลทุกวัน';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** A reward's lines, each name and number in its own element so the English page translates the names. */
function rewardParts(a: MailAttach): HTMLElement[] {
  const part = (name: string, amount: string): HTMLElement => {
    const s = el('span', 'dq-part');
    s.append(el('span', '', name), el('span', '', amount));
    return s;
  };
  return [
    ...(a.gold ? [part('ทอง', ` ${a.gold.toLocaleString()} G`)] : []),
    ...a.items.flatMap((x) => (x.kind === 'equip' ? []
      : [part(x.kind === 'potion' ? potionName(x.potion, x.size) : STONE_NAME[x.stone as StoneKind], ` ×${x.count}`)])),
  ];
}

function bar(share: number): HTMLElement {
  const b = el('div', 'dq-bar');
  const fill = el('div');
  fill.style.width = `${Math.max(0, Math.min(100, share * 100))}%`;
  b.append(fill);
  return b;
}

/** "5 ชม. 3 นาที", "2 วัน 4 ชม.", "12 นาที". */
function fmtLeft(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  const days = Math.floor(min / 1440);
  const hours = Math.floor((min % 1440) / 60);
  if (days) return `${days} วัน ${hours} ชม.`;
  return hours ? `${hours} ชม. ${min % 60} นาที` : `${min % 60} นาที`;
}

export class DailyQuestsUI {
  private readonly win: HTMLElement;
  private readonly tabs: Record<QuestPeriod, HTMLButtonElement>;
  private readonly note: HTMLElement;
  private readonly body: HTMLElement;
  private view: QuestView | null = null;
  /** performance.now() when the view came, to count its time left down. */
  private at = 0;
  private tab: QuestPeriod = 'daily';

  constructor(private readonly g: Game) {
    this.win = el('div', 'panel hidden');
    this.win.id = 'dquest-win';
    const head = el('div', 'panel-head');
    const close = el('button', '', '✕');
    close.onclick = () => this.toggle(false);
    head.append(el('span', '', 'เควสรายวัน / รายสัปดาห์'), close);
    const tabRow = el('div', 'dq-tabs');
    const tab = (p: QuestPeriod): HTMLButtonElement => {
      const b = el('button', '', PERIOD_NAME[p]);
      b.onclick = () => {
        this.tab = p;
        this.render();
      };
      tabRow.append(b);
      return b;
    };
    this.tabs = { daily: tab('daily'), weekly: tab('weekly') };
    this.note = el('div', 'dq-note');
    this.body = el('div', 'dq-body');
    this.win.append(head, tabRow, this.note, this.body);
    document.getElementById('hud')!.append(this.win);
    // The time left moves on its own while the window is open.
    setInterval(() => this.open && this.renderNote(), 15_000);
  }

  get open(): boolean {
    return !this.win.classList.contains('hidden');
  }

  toggle(force?: boolean): void {
    const show = force ?? !this.open;
    if (!show) return void this.win.classList.add('hidden');
    if (this.g.backend.guest) return this.g.hud.log(GUEST_MSG, '#ff8a6a');
    if (!currentBalance().dailyQuests.on) return this.g.hud.log('ระบบเควสรายวันปิดอยู่', '#ff8a6a');
    if (!this.view) return this.g.hud.log('กำลังโหลดเควส ลองใหม่อีกครั้ง', '#ffcf6a');
    this.render();
    this.win.classList.remove('hidden');
  }

  /** The server's latest (null = the system is off). */
  show(v: QuestView | null): void {
    const before = this.view;
    this.view = v;
    this.at = performance.now();
    if (!v) return void this.win.classList.add('hidden');
    // A task or a chest that just got paid (not what was done already when the game loaded).
    if (before && newlyDone(before, v)) playSound('quest_done');
    if (this.open) this.render();
  }

  /** The day's quests still to do, as quest tracker rows. */
  trackerRows(): { id: string; name: string; goal: string; state: string; kills: number; max: number; giver: string }[] {
    if (!this.view) return [];
    return this.view.daily.rows.filter((r) => !r.done).map((r) => ({
      id: `dq:${r.kind}`, name: `รายวัน · ${questName(r.kind, r.target)}`, goal: `ทำแล้ว ${r.n}/${r.target}`, state: 'going', kills: r.n, max: r.target, giver: '',
    }));
  }

  private renderNote(): void {
    if (!this.view) return;
    const p = this.view[this.tab];
    const bal = currentBalance().dailyQuests;
    const when = this.tab === 'daily' ? `ทุกวัน ${bal.resetHour}:00 น.` : `ทุกสัปดาห์ วัน${WEEKDAY_NAME[bal.weekStart]} ${bal.resetHour}:00 น.`;
    this.note.textContent = `รีเซ็ตใน ${fmtLeft(p.left - (performance.now() - this.at))} (${when} เวลาไทย) · ครบแล้วรางวัลส่งเข้ากล่องจดหมายเอง`;
  }

  private render(): void {
    const v = this.view;
    if (!v) return;
    for (const p of QUEST_PERIODS) this.tabs[p].classList.toggle('active', p === this.tab);
    this.renderNote();
    this.body.replaceChildren(...this.rows(v[this.tab]), ...(this.tab === 'weekly' ? this.chests(v) : []));
  }

  private rows(p: QuestPeriodView): HTMLElement[] {
    if (!p.rows.length) return [el('div', 'dq-note', 'ช่วงนี้ไม่มีเควส')];
    return p.rows.map((r) => {
      const row = el('div', r.done ? 'dq-row done' : 'dq-row');
      const line = el('div', 'dq-line');
      line.append(el('span', '', questName(r.kind, r.target)), el('span', 'dq-count', r.done ? '✓ ส่งรางวัลแล้ว' : `${r.n}/${r.target}`));
      const reward = el('div', 'dq-reward');
      reward.append(...rewardParts(p.reward), ...(p.points ? [el('span', 'dq-part', `${p.points} คะแนนสัปดาห์`)] : []));
      row.append(line, bar(r.n / r.target), reward);
      return row;
    });
  }

  private chests(v: QuestView): HTMLElement[] {
    const top = Math.max(...v.chests.map((c) => c.points));
    const head = el('div', 'dq-row');
    const line = el('div', 'dq-line');
    line.append(el('span', '', 'หีบคะแนนสัปดาห์'), el('span', 'dq-count', `${v.points} คะแนน`));
    head.append(line, bar(v.points / top));
    const grid = el('div', 'dq-chests');
    for (const c of v.chests) {
      const box = el('div', c.got ? 'dq-row done dq-chest' : 'dq-row dq-chest');
      box.append(
        el('div', 'dq-chest-icon', c.got ? '🎁' : '📦'),
        el('div', 'dq-count', c.got ? '✓ ส่งรางวัลแล้ว' : `${c.points} คะแนน`),
        ...rewardParts(c.reward).map((part) => {
          const line = el('div', 'dq-reward');
          line.append(part);
          return line;
        }),
      );
      grid.append(box);
    }
    return [head, grid];
  }
}

/** Something of `now` is paid that was not in `was` (the same day or week). */
function newlyDone(was: QuestView, now: QuestView): boolean {
  const rows = QUEST_PERIODS.some((p) => was[p].key === now[p].key
    && now[p].rows.some((r) => r.done && was[p].rows.some((o) => o.kind === r.kind && !o.done)));
  return rows || (was.weekly.key === now.weekly.key && now.chests.some((c, i) => c.got && was.chests[i] && !was.chests[i].got));
}
