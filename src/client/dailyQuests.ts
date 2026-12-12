// The quest window (owner 2026-12-11: every quest in groups, a tick each for the quest tracker; daily and weekly rules:
// src/shared/dailyQuests.ts) and the day's and week's rows for the quest tracker. Nothing to press for a reward: the server counts everything and mails it the moment a task is done,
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
import { GROUP_NAME, questEntries, questTicked, setQuestTick, type QRow } from './questRows';

/** The notice board's plaques, left to right (owner 2026-12-11: daily, weekly, main, side) and their words. */
const BOARD_ORDER = [2, 3, 0, 1];
const BOARD_LABEL = ['เควสหลัก', 'เควสรอง', 'รายวัน', 'รายสัปดาห์'];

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
  private readonly body: HTMLElement;
  private view: QuestView | null = null;
  /** performance.now() when the view came, to count its time left down. */
  private at = 0;
  /** What the body was last drawn from, so a second with nothing new redraws nothing. */
  private drawn = '';
  /** The papercraft UI (uiRestyle): which group the notice board shows (its four plaques: daily, weekly, main, side). */
  private board = 2;

  constructor(private readonly g: Game) {
    this.win = el('div', 'panel hidden');
    this.win.id = 'dquest-win';
    const head = el('div', 'panel-head');
    const close = el('button', '', '✕');
    close.onclick = () => this.toggle(false);
    head.append(el('span', '', 'เควส'), close);
    this.body = el('div', 'dq-body');
    this.win.append(head, this.body);
    document.getElementById('hud')!.append(this.win);
    // Progress and the time left move on their own while the window is open.
    setInterval(() => this.open && this.render(), 1000);
  }

  get open(): boolean {
    return !this.win.classList.contains('hidden');
  }

  /** The quest window (it began as the daily/weekly one, owner 2026-12-11: all quests, grouped, a tick each for the tracker). */
  toggle(force?: boolean): void {
    const show = force ?? !this.open;
    if (!show) return void this.win.classList.add('hidden');
    this.drawn = '';
    this.render();
    this.win.classList.remove('hidden');
  }

  /** The server's latest (null = the system is off). */
  show(v: QuestView | null): void {
    const before = this.view;
    this.view = v;
    this.at = performance.now();
    // A task or a chest that just got paid (not what was done already when the game loaded).
    if (before && v && newlyDone(before, v)) playSound('quest_done');
    if (this.open) this.render();
  }

  /** The day's and the week's quests still to do, as quest tracker rows (ids `dq:` / `wq:`). */
  trackerRows(): { id: string; name: string; goal: string; state: string; kills: number; max: number; giver: string; pic: string }[] {
    const v = this.view;
    if (!v) return [];
    return QUEST_PERIODS.flatMap((p) => v[p].rows.filter((r) => !r.done).map((r) => ({
      id: `${p === 'daily' ? 'dq' : 'wq'}:${r.kind}`, name: `${PERIOD_NAME[p]} · ${questName(r.kind, r.target)}`, goal: `ทำแล้ว ${r.n}/${r.target}`, state: 'going', kills: r.n, max: r.target, giver: '', pic: r.kind,
    })));
  }

  /** The tick in front of a quest: ticked = shown in the quest tracker. */
  private tick(id: string): HTMLElement {
    const label = el('label', 'dq-tick');
    label.title = 'ติ๊ก = แสดงในกรอบติดตามเควส (มุมซ้ายบน)';
    const box = el('input');
    box.type = 'checkbox';
    box.checked = questTicked(id);
    box.onchange = () => setQuestTick(id, box.checked);
    label.append(box);
    return label;
  }

  /** A group's heading and its note (`reset` = the note says when the day's / week's quests reset: the quest board pins it on a tag at its bottom edge). */
  private heading(group: number, note = '', reset = false): HTMLElement[] {
    const h = el('div', 'dq-group', GROUP_NAME[group]);
    return note ? [h, el('div', reset ? 'dq-note dq-reset' : 'dq-note', note)] : [h];
  }

  private render(): void {
    const v = this.view;
    const entries = questEntries(this.g);
    const bal = currentBalance().dailyQuests;
    const left = (p: QuestPeriod): number => (v ? Math.ceil((v[p].left - (performance.now() - this.at)) / 60_000) : 0);
    const board = currentBalance().uiRestyle;
    const sig = JSON.stringify([board, this.board, entries.map((r) => [r.id, r.state, r.kills, r.goal]), v, left('daily'), left('weekly'), QUEST_PERIODS.flatMap((p) => (v?.[p].rows ?? []).map((r) => questTicked(`${p === 'daily' ? 'dq' : 'wq'}:${r.kind}`))), entries.map((r) => questTicked(r.id)), this.g.backend.guest, bal.on]);
    if (sig === this.drawn) return;
    this.drawn = sig;
    // Each group's elements (0 main, 1 side, 2 daily, 3 weekly): one list in the classic window, one plaque each on the board.
    const parts: HTMLElement[][] = [[], [], [], []];
    for (const group of [0, 1]) {
      parts[group].push(...this.heading(group));
      const rows = entries.filter((r) => r.group === group);
      if (!rows.length) parts[group].push(el('div', 'dq-note', 'ตอนนี้ไม่มีเควส'));
      for (const r of rows) parts[group].push(this.entryRow(r));
    }
    for (const p of QUEST_PERIODS) {
      const when = p === 'daily' ? `ทุกวัน ${bal.resetHour}:00 น.` : `ทุกสัปดาห์ วัน${WEEKDAY_NAME[bal.weekStart]} ${bal.resetHour}:00 น.`;
      const group = p === 'daily' ? 2 : 3;
      if (!v) {
        parts[group].push(...this.heading(group, this.g.backend.guest ? GUEST_MSG : 'ระบบเควสรายวันปิดอยู่'));
        continue;
      }
      parts[group].push(...this.heading(group, `รีเซ็ตใน ${fmtLeft(v[p].left - (performance.now() - this.at))} (${when} เวลาไทย) · ครบแล้วรางวัลส่งเข้ากล่องจดหมายเอง`, true));
      parts[group].push(...this.rows(v[p], p === 'daily' ? 'dq' : 'wq'));
      if (p === 'weekly') parts[group].push(...this.chests(v));
    }
    this.win.classList.toggle('dq-board', board);
    if (!board) return void this.body.replaceChildren(...parts.flat());
    // The notice board (owner 2026-12-11: as close to the sample obj_questboard_v2 as can be): four plaques hanging in a
    // row, then the chosen group's quests as paper notes in two columns; the plaque already names the group, the reset
    // time goes on a small tag at the board's bottom edge (restyle.css), a note like "nothing to do" lies among the quests.
    const plaques = el('div', 'dq-plaques');
    for (const g of BOARD_ORDER) {
      const b = el('button', g === this.board ? 'dq-plaque on' : 'dq-plaque');
      if (g === 0) b.classList.add('iron');
      b.append(el('span', `dq-plaque-ico i${g}`), el('span', 'dq-plaque-txt', BOARD_LABEL[g]));
      b.onclick = () => { this.board = g; this.render(); };
      plaques.append(b);
    }
    const items = parts[this.board].filter((e) => !e.classList.contains('dq-group'));
    const reset = items.find((e) => e.classList.contains('dq-reset'));
    const notes = el('div', 'dq-notes');
    let n = 0;
    for (const e of items) {
      if (e === reset) continue;
      if (e.classList.contains('dq-row')) pinNote(e, n++);
      notes.append(e);
    }
    this.body.replaceChildren(plaques, notes, ...(reset ? [reset] : []));
  }

  /** A main or side quest: tick, name, how far along (or ready to hand in / waiting to be taken). */
  private entryRow(r: QRow): HTMLElement {
    const row = el('div', r.state === 'ready' ? 'dq-row done' : 'dq-row');
    row.dataset.pic = r.pic;
    const line = el('div', 'dq-line');
    const name = el('span', 'dq-name');
    name.append(this.tick(r.id), el('span', '', r.name));
    line.append(name, el('span', 'dq-count', r.state === 'ready' ? '? รอส่ง' : r.state === 'offer' ? '! รอรับ' : r.max ? `${r.kills}/${r.max}` : ''));
    row.append(line, el('div', 'dq-reward', r.state === 'ready' && r.giver ? `ล่าครบแล้ว — กลับไปหา ${r.giver}` : r.goal));
    if (r.max > 0) row.append(bar(r.kills / r.max));
    return row;
  }

  private rows(p: QuestPeriodView, pre: 'dq' | 'wq'): HTMLElement[] {
    if (!p.rows.length) return [el('div', 'dq-note', 'ช่วงนี้ไม่มีเควส')];
    return p.rows.map((r) => {
      const row = el('div', r.done ? 'dq-row done' : 'dq-row');
      row.dataset.pic = r.kind;
      const line = el('div', 'dq-line');
      const name = el('span', 'dq-name');
      name.append(this.tick(`${pre}:${r.kind}`), el('span', '', questName(r.kind, r.target)));
      line.append(name, el('span', 'dq-count', r.done ? '✓ ส่งรางวัลแล้ว' : `${r.n}/${r.target}`));
      const reward = el('div', 'dq-reward');
      reward.append(...rewardParts(p.reward), ...(p.points ? [el('span', 'dq-part', `${p.points} คะแนนสัปดาห์`)] : []));
      row.append(line, bar(r.n / r.target), reward);
      return row;
    });
  }

  private chests(v: QuestView): HTMLElement[] {
    const top = Math.max(...v.chests.map((c) => c.points));
    const head = el('div', 'dq-row');
    head.dataset.pic = 'points';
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

/**
 * A quest row as a paper note on the quest board (papercraft UI): the torn paper (tinted by its place, `dq-c0`..`dq-c5`:
 * cream, butter, mint, sky, cream, butter like the sample), a brass pin or two strips of washi tape, the quest's picture
 * (`p-<kind>` from data-pic) and the round brass button of the sample (decoration only, owner 2026-12-11: the tick in front
 * of the name still chooses the quest tracker). The look is all in restyle.css.
 */
function pinNote(row: HTMLElement, i: number): void {
  const k = i % 6;
  row.classList.add(`dq-c${k}`);
  row.prepend(el('i', 'dq-paper'), el('i', `dq-pic p-${row.dataset.pic ?? 'other'}`), el('i', k === 0 || k === 3 || k === 4 ? 'dq-fix tape' : 'dq-fix pin'));
  row.append(el('i', 'dq-knob'));
}

/** Something of `now` is paid that was not in `was` (the same day or week). */
function newlyDone(was: QuestView, now: QuestView): boolean {
  const rows = QUEST_PERIODS.some((p) => was[p].key === now[p].key
    && now[p].rows.some((r) => r.done && was[p].rows.some((o) => o.kind === r.kind && !o.done)));
  return rows || (was.weekly.key === now.weekly.key && now.chests.some((c, i) => c.got && was.chests[i] && !was.chests[i].got));
}
