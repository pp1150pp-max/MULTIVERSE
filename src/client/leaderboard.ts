// The "อันดับ" window (docs/systems/leaderboard.md): one tab per board, the viewer's own rank pinned at the bottom.
// Opened from the system menu, or from the boss altar's window, which shows only that boss. The server computes
// everything (server/leaderboard.ts); this only asks and draws.
import { noTranslate } from './i18n';
import type { Game } from './Game';
import { CLASSES } from '../shared/data/classes';
import { CARD_DEFAULTS } from '../shared/data/cards';
import { MONSTERS } from '../shared/data/monsters';
import { bossShortName } from '../shared/bossRoom';
import {
  lbBosses, lbTime, LB_BOARDS, LB_BOARD_NAME, LB_BOSS_KEYS, LB_MODES, LB_MODE_NAME, LB_PERIODS, LB_PERIOD_NAME,
  type LbBoard, type LbMode, type LbPeriod, type LbPublic, type LbQuery, type LbRow, type LbTier, type LbView,
} from '../shared/leaderboard';
import { describeAttach, hasAttach } from '../shared/mail';

/** Placeholder medals until the painted ones are in (art_templates/leaderboard/PROMPTS.md). */
const MEDALS = ['🥇', '🥈', '🥉'];
/** Quick tab clicks send only the last pick (the server answers a player only so often). */
const ASK_GAP_MS = 300;

/** What the server says is open (null until it has said). */
let conf: LbPublic | null = null;
/** The menu button exists only while the system is on and at least one board is. */
export const leaderboardOn = (): boolean => !!conf?.on && LB_BOARDS.some((b) => conf!.boards[b]);
const boardOn = (b: LbBoard): boolean => !!conf?.on && conf.boards[b];
/** The boss altar's button. */
export const bossBoardOn = (): boolean => boardOn('boss');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

const queryKey = (q: LbQuery): string => (q.board === 'boss' ? `boss|${q.boss}|${q.mode}|${q.period}` : q.board);
const num = (n: number): string => n.toLocaleString('en-US');

function left(ms: number): string {
  const h = Math.max(0, Math.floor(ms / 3_600_000));
  return h >= 24 ? `${Math.floor(h / 24)} วัน ${h % 24} ชม.` : h >= 1 ? `${h} ชม.` : `${Math.max(1, Math.ceil(ms / 60_000))} นาที`;
}

export class LeaderboardUI {
  private readonly win: HTMLElement;
  private readonly title: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly filters: HTMLElement;
  private readonly info: HTMLElement;
  private readonly list: HTMLElement;
  private readonly mine: HTMLElement;
  private board: LbBoard = 'level';
  private boss = lbBosses()[0];
  private mode: LbMode = 'solo';
  private period: LbPeriod = 'week';
  /** Opened from a boss altar: only that boss's board. */
  private atAltar = false;
  private view: LbView | null = null;
  private lastAsk = -Infinity;
  private askTimer = 0;

  constructor(private readonly g: Game) {
    this.win = el('div', 'panel hidden');
    this.win.id = 'lb-win';
    const head = el('div', 'panel-head');
    const close = el('button', '', '✕');
    close.onclick = () => this.toggle(false);
    this.title = el('span');
    head.append(this.title, close);
    this.tabs = el('div', 'lb-tabs');
    this.filters = el('div', 'lb-filters');
    this.info = el('div', 'lb-info');
    this.list = el('div', 'lb-list');
    this.mine = el('div', 'lb-mine');
    this.win.append(head, this.tabs, this.filters, this.info, this.list, this.mine);
    document.getElementById('hud')!.append(this.win);
  }

  get open(): boolean {
    return !this.win.classList.contains('hidden');
  }

  toggle(force?: boolean): void {
    const show = force ?? !this.open;
    if (!show) {
      this.win.classList.add('hidden');
      clearTimeout(this.askTimer);
      return;
    }
    if (!leaderboardOn()) return;
    this.g.hud.closePanels();
    this.atAltar = false;
    this.show();
  }

  /** The boss altar's button: that boss's board only. */
  openBoss(boss: string): void {
    if (!bossBoardOn()) return;
    this.atAltar = true;
    this.board = 'boss';
    this.boss = boss;
    this.show();
  }

  /** From the server: what is open (on join, and whenever the owner changes it). */
  config(v: LbPublic): void {
    const had = leaderboardOn();
    conf = v;
    if (had !== leaderboardOn()) this.g.sysMenu.rebuild();
    if (!this.open) return;
    if (!leaderboardOn() || (this.atAltar && !bossBoardOn())) this.toggle(false);
    else this.show();
  }

  /** From the server: a board that was asked for. */
  receive(q: LbQuery, v: LbView | null): void {
    if (!this.open || queryKey(q) !== queryKey(this.query())) return;
    this.view = v;
    this.render();
  }

  private query(): LbQuery {
    return this.board === 'boss' ? { board: 'boss', boss: this.boss, mode: this.mode, period: this.period } : { board: this.board };
  }

  private show(): void {
    if (!boardOn(this.board)) this.board = LB_BOARDS.find(boardOn)!;
    this.win.classList.remove('hidden');
    this.view = null;
    this.render();
    clearTimeout(this.askTimer);
    this.askTimer = window.setTimeout(() => {
      this.lastAsk = performance.now();
      this.g.backend.leaderboard(this.query());
    }, Math.max(0, this.lastAsk + ASK_GAP_MS - performance.now()));
  }

  private buttons<T extends string>(row: HTMLElement, ids: readonly T[], now: T, name: (id: T) => string, pick: (id: T) => void): void {
    for (const id of ids) {
      const b = el('button', id === now ? 'on' : '', name(id));
      b.onclick = () => {
        pick(id);
        this.show();
      };
      row.append(b);
    }
  }

  private render(): void {
    const bossName = (id: string): string => bossShortName(MONSTERS[id].nameTh);
    this.title.textContent = this.atAltar ? `อันดับ — ${bossName(this.boss)}` : 'อันดับ';
    this.tabs.replaceChildren();
    this.tabs.classList.toggle('hidden', this.atAltar);
    this.buttons(this.tabs, LB_BOARDS.filter(boardOn), this.board, (b) => LB_BOARD_NAME[b], (b) => (this.board = b));
    this.filters.replaceChildren();
    this.filters.classList.toggle('hidden', this.board !== 'boss');
    if (this.board === 'boss') {
      if (!this.atAltar) {
        const row = el('div', 'lb-row-btns');
        this.buttons(row, lbBosses(), this.boss, bossName, (id) => (this.boss = id));
        this.filters.append(row);
      }
      const row = el('div', 'lb-row-btns');
      this.buttons(row, LB_PERIODS, this.period, (p) => LB_PERIOD_NAME[p], (p) => (this.period = p));
      row.append(el('span', 'lb-gap'));
      this.buttons(row, LB_MODES, this.mode, (m) => LB_MODE_NAME[m], (m) => (this.mode = m));
      this.filters.append(row);
    }
    this.list.replaceChildren();
    this.info.replaceChildren();
    this.mine.replaceChildren();
    const v = this.view;
    if (!v) {
      this.list.append(el('div', 'lb-empty', 'กำลังโหลด…'));
      return;
    }
    const d = new Date(v.at);
    const lines = [`อัปเดตล่าสุด ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} น.`];
    if (this.board === 'boss') lines.push(`นับเฉพาะห้องที่ใส่กุญแจ ×${LB_BOSS_KEYS} · จับเวลาตั้งแต่บอสโผล่จนตาย`);
    if (v.weekEnds !== undefined) lines.push(`จบสัปดาห์ในอีก ${left(v.weekEnds - Date.now())}`);
    for (const line of lines) this.info.append(el('div', '', line));
    const reward = this.rewards(v.rewards ?? []);
    if (reward) this.info.append(reward);
    if (!v.rows.length) this.list.append(el('div', 'lb-empty', 'ยังไม่มีใครติดอันดับ'));
    for (const r of v.rows) this.list.append(this.row(r));
    if (this.g.backend.guest) this.mine.append(el('div', 'lb-empty', 'Guest ไม่ติดอันดับ — สมัครสมาชิกก่อน'));
    else if (v.mine) this.mine.append(el('div', 'lb-mine-head', 'อันดับของคุณ'), this.row(v.mine));
    else this.mine.append(el('div', 'lb-empty', 'คุณยังไม่ติดอันดับในกระดานนี้'));
  }

  /** The weekly reward table: a line per run of places that gets something (null: none). */
  private rewards(tiers: LbTier[]): HTMLElement | null {
    const box = el('div', 'lb-reward');
    let from = 1;
    for (const t of tiers) {
      if (hasAttach(t)) {
        const line = el('div');
        line.append(el('b', '', `อันดับ ${from === t.to ? from : `${from}–${t.to}`}`));
        for (const item of describeAttach(t)) line.append(el('span', '', item));
        box.append(line);
      }
      from = t.to + 1;
    }
    if (!box.childElementCount) return null;
    box.prepend(el('div', '', 'รางวัลทางจดหมาย'));
    return box;
  }

  private row(r: LbRow): HTMLElement {
    const row = el('div', `lb-entry${r.mine ? ' mine' : ''}${r.rank <= 3 ? ` top${r.rank}` : ''}`);
    row.append(el('span', 'lb-rank', MEDALS[r.rank - 1] ?? String(r.rank)));
    const who = el('div', 'lb-who');
    const names = el('span', 'lb-names', r.names.join(', '));
    noTranslate(names);
    who.append(names);
    if (r.cls) who.append(el('small', 'lb-cls', CLASSES[r.cls].name));
    const value = this.board === 'level' ? `Lv.${r.value}${r.exp !== undefined && r.exp < 100 ? ` (${r.exp}%)` : ''}`
      : this.board === 'cards' ? `${r.value} / ${CARD_DEFAULTS.length} ใบ`
      : this.board === 'gold' ? `${num(r.value)} G`
      : lbTime(r.value);
    row.append(who, el('b', 'lb-value', value));
    return row;
  }
}
