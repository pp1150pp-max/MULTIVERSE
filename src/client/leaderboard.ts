// The "อันดับ" window (docs/systems/leaderboard.md): categories down the left (level, each floor's bosses, cards,
// gold), the picked board on the right with the viewer's own rank pinned at the bottom. Opened from the system menu,
// or from the boss altar's window, which shows only that boss. The server computes everything (server/leaderboard.ts);
// this only asks and draws.
import { noTranslate } from './i18n';
import type { Game } from './Game';
import { sheets } from './assets';
import { COIN_ICON } from './icons';
import { imgUrl } from './img';
import { CLASSES } from '../shared/data/classes';
import { CARD_DEFAULTS } from '../shared/data/cards';
import { MONSTERS } from '../shared/data/monsters';
import { floorOf, ZONES } from '../shared/data/zones';
import { isStoneKind, type BagEntry } from '../shared/types';
import { bossShortName } from '../shared/bossRoom';
import {
  lbBosses, lbTime, LB_BOARDS, LB_BOSS_KEYS, LB_MODES, LB_MODE_NAME, LB_PERIODS, LB_PERIOD_NAME,
  type LbBoard, type LbMode, type LbPeriod, type LbPublic, type LbQuery, type LbRow, type LbTier, type LbView,
} from '../shared/leaderboard';
import { describeAttach, hasAttach, type MailAttachItem } from '../shared/mail';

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

const bossName = (id: string): string => bossShortName(MONSTERS[id].nameTh);
/** The floor a boss is summoned on. */
const bossFloor = (id: string): number => {
  const z = Object.values(ZONES).find((x) => x.lair?.boss === id);
  return z ? floorOf(z) : 1;
};
const floors = (): number[] => [...new Set(lbBosses().map(bossFloor))].sort();
const floorBosses = (floor: number): string[] => lbBosses().filter((id) => bossFloor(id) === floor);

/** Category pictures: the game's own for now (art_templates/leaderboard/PROMPTS.md has the prompts for new ones). */
const CATEGORY_ART = {
  level: 'assets/sprites/ui/ico_skills.png',
  boss: 'assets/sprites/icons/map_boss.png',
  cards: 'assets/sprites/ui/ico_album.png',
  gold: 'assets/sprites/paper/icons/coin.png',
} as const;

function picture(src: string): HTMLImageElement {
  const img = new Image();
  img.src = imgUrl(src);
  img.alt = '';
  img.draggable = false;
  return img;
}

/** A boss's picture: the first frame (front view) of its sheet, fitted into a square canvas. */
function bossPicture(id: string, size: number): HTMLCanvasElement {
  const c = el('canvas', 'lb-boss-art');
  c.width = c.height = size;
  const sheet = sheets[id];
  const image = sheet?.texture.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  const ctx = c.getContext('2d');
  if (!sheet || !image || !ctx) return c;
  const w = image.width / sheet.cols;
  const h = image.height / sheet.rows;
  const k = size / Math.max(w, h);
  ctx.drawImage(image, 0, 0, w, h, (size - w * k) / 2, size - h * k, w * k, h * k);
  return c;
}

/** Gold on a slot: 5000 → "5k". */
const shortGold = (n: number): string => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(n));

/** A reward item as the bag shows it (null: a kind that no longer exists). */
function bagEntry(x: MailAttachItem): BagEntry | null {
  if (x.kind === 'potion') return { potion: x.potion, size: x.size, count: x.count };
  return x.kind === 'stone' && isStoneKind(x.stone) ? { stone: x.stone, count: x.count } : null;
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
  private readonly side: HTMLElement;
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
  /** The reward box, open or folded (folded to begin with on a short screen). */
  private rewardOpen = window.innerHeight >= 700;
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
    this.side = el('div', 'lb-side');
    this.filters = el('div', 'lb-filters');
    this.info = el('div', 'lb-info');
    this.list = el('div', 'lb-list');
    this.mine = el('div', 'lb-mine');
    const main = el('div', 'lb-main');
    main.append(this.filters, this.info, this.list, this.mine);
    const body = el('div', 'lb-body');
    body.append(this.side, main);
    this.win.append(head, body);
    document.getElementById('hud')!.append(this.win);
  }

  get open(): boolean {
    return !this.win.classList.contains('hidden');
  }

  toggle(force?: boolean): void {
    const show = force ?? !this.open;
    if (!show) {
      this.g.hud.hideTip();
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

  /** The categories down the left: level, one per floor of bosses, cards, gold. */
  private renderSide(): void {
    this.side.replaceChildren();
    this.side.classList.toggle('hidden', this.atAltar);
    const add = (label: string, art: string, on: boolean, pick: () => void): void => {
      const b = el('button', `lb-cat${on ? ' on' : ''}`);
      b.append(picture(art), el('span', '', label));
      b.onclick = () => {
        pick();
        this.show();
      };
      this.side.append(b);
    };
    if (boardOn('level')) add('เลเวล', CATEGORY_ART.level, this.board === 'level', () => (this.board = 'level'));
    if (boardOn('boss')) {
      for (const floor of floors()) {
        add(`บอส ชั้น ${floor}`, CATEGORY_ART.boss, this.board === 'boss' && bossFloor(this.boss) === floor, () => {
          this.board = 'boss';
          if (bossFloor(this.boss) !== floor) this.boss = floorBosses(floor)[0];
        });
      }
    }
    if (boardOn('cards')) add('สะสมการ์ด', CATEGORY_ART.cards, this.board === 'cards', () => (this.board = 'cards'));
    if (boardOn('gold')) add('ทอง', CATEGORY_ART.gold, this.board === 'gold', () => (this.board = 'gold'));
  }

  private render(): void {
    this.title.textContent = this.atAltar ? `อันดับ — ${bossName(this.boss)}` : 'อันดับ';
    this.renderSide();
    this.filters.replaceChildren();
    this.filters.classList.toggle('hidden', this.board !== 'boss');
    if (this.board === 'boss') {
      if (this.atAltar) {
        const one = el('div', 'lb-altar-boss');
        one.append(bossPicture(this.boss, 96));
        this.filters.append(one);
      } else {
        const cards = el('div', 'lb-bosses');
        for (const id of floorBosses(bossFloor(this.boss))) {
          const b = el('button', `lb-boss${id === this.boss ? ' on' : ''}`);
          b.append(bossPicture(id, 96), el('span', '', bossName(id)));
          b.onclick = () => {
            this.boss = id;
            this.show();
          };
          cards.append(b);
        }
        this.filters.append(cards);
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

  /** The weekly reward box (folds away): each run of places that gets something, as picture slots. Null: none. */
  private rewards(tiers: LbTier[]): HTMLElement | null {
    const grid = el('div', 'lb-tiers');
    let from = 1;
    for (const t of tiers) {
      if (hasAttach(t)) grid.append(this.tier(from === t.to ? String(from) : `${from}–${t.to}`, t));
      from = t.to + 1;
    }
    if (!grid.childElementCount) return null;
    const box = el('div', 'lb-reward');
    const head = el('button', 'lb-reward-head');
    const arrow = el('span', 'lb-arrow', this.rewardOpen ? '▾' : '▸');
    head.append(el('span', '', 'รางวัลทางจดหมาย'), arrow);
    head.onclick = () => {
      this.rewardOpen = !this.rewardOpen;
      arrow.textContent = this.rewardOpen ? '▾' : '▸';
      grid.classList.toggle('hidden', !this.rewardOpen);
    };
    grid.classList.toggle('hidden', !this.rewardOpen);
    box.append(head, grid);
    return box;
  }

  /** One run of places and its slots: gold, then the items as the bag draws them. */
  private tier(places: string, t: LbTier): HTMLElement {
    const box = el('div', 'lb-tier');
    const slots = el('div', 'lb-slots');
    const names = describeAttach(t);
    if (t.gold) {
      const cell = el('div', 'cell');
      cell.style.setProperty('--rc', '#d8b45a');
      cell.innerHTML = `${COIN_ICON}<span class="ilv">${shortGold(t.gold)}</span>`; // our own icon markup and a number
      cell.title = names[0];
      slots.append(cell);
    }
    t.items.forEach((x, i) => {
      const entry = bagEntry(x);
      if (!entry) return;
      const holder = el('div');
      holder.innerHTML = this.g.hud.itemCell(entry, ''); // the bag's own cell
      const cell = holder.firstElementChild as HTMLElement;
      cell.onmousemove = (e) => this.g.hud.showEntryTip(entry, e, '');
      cell.onmouseleave = () => this.g.hud.hideTip();
      cell.setAttribute('aria-label', names[i + (t.gold ? 1 : 0)]);
      slots.append(cell);
    });
    box.append(el('b', '', `อันดับ ${places}`), slots);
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
