// Hoshi the mascot (owner 2026-11-30, docs/systems/hoshi.md, settings src/shared/hoshi.ts):
// - a speech frame she peeks out of (from its top edge; from its side when the frame is tall enough): events, window topics,
//   the owner's announcements;
// - the first-time tour: the whole Hoshi floats by a HUD part and points at it, with a glowing ring round it;
// - a small Hoshi button on each window's head that explains that window again.
// What has been shown is remembered in this browser only (localStorage), as the owner chose.
import '../styles/hoshi.css';
import type { Game } from './Game';
import { imgUrl } from './img';
import { currentBalance } from '../shared/balance';
import {
  HOSHI_SLOT_PART, HOSHI_TOPICS, HOSHI_TOUR, hoshiFill, hoshiFit, hoshiHome, hoshiPages,
  type HoshiConfig, type HoshiEmo, type HoshiFit, type HoshiPart, type HoshiSlot,
} from '../shared/hoshi';
import type { HudLayoutConfig, HudPos } from '../shared/hudLayout';
import { hudLayoutInUse, hudPreviewParam } from './hudLayout';

const SPR = (name: string): string => imgUrl(`/assets/sprites/paper/mascot/${name}.png`);
const SEEN_KEY = 'mv_hoshi_v1';

interface Seen { tour?: boolean; topics?: string[]; maps?: string[] }
function readSeen(): Seen {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Seen; } catch { return {}; }
}
function writeSeen(s: Seen): void {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch { /* private mode: shown again next time */ }
}

type Kind = 'event' | 'topic' | 'announce' | 'preview';
const SLOT: Record<Kind, HoshiSlot> = { event: 'event', announce: 'announce', topic: 'topic', preview: 'topic' };

/** How far her peeking figure and the name plate stick out above / left of the frame (for keeping it on screen). */
export function hoshiRoom(talk: HTMLElement): { top: number; left: number } {
  const top = talk.querySelector<HTMLElement>('.hs-clip-top');
  const side = talk.querySelector<HTMLElement>('.hs-clip-side');
  const up = top && top.style.display !== 'none' ? top.offsetHeight - 16 : 0;
  const left = side && side.style.display !== 'none' ? side.offsetWidth - 20 : 0;
  return { top: Math.max(50, up), left: Math.max(0, left) };
}

/** Puts a frame where hoshiFit says. */
export function hoshiApply(talk: HTMLElement, f: HoshiFit): void {
  talk.style.left = `${f.x}px`;
  talk.style.top = `${f.y}px`;
  talk.style.setProperty('scale', f.s === 1 ? '' : String(f.s));
  talk.style.transformOrigin = f.origin;
}

/** The layout part of a slot on this screen (touch screens have their own layout). */
export function hoshiPos(cfg: HudLayoutConfig, slot: HoshiSlot, touch = document.body.classList.contains('touch-ui')): HudPos | undefined {
  return cfg[touch ? 'touch' : 'desktop']?.[HOSHI_SLOT_PART[slot]];
}

/**
 * A still frame with Hoshi peeking out, for the /admin "จัดหน้าจอเกม" example (src/client/hudMock.ts): the same markup and
 * pictures as the real one. The caller places it (hoshiFit / hoshiApply).
 */
export function hoshiSampleFrame(id: string, text: string, emo: 'happy' | 'think', width: number, fontPx: number, size: number): HTMLElement {
  const talk = el('div', 'hs-talk show');
  talk.id = id;
  talk.style.width = `${width}px`;
  const clip = el('div', 'hs-clip-top');
  const img = el('img', 'out');
  img.alt = '';
  img.src = SPR(`peek_${emo}`);
  img.style.width = `${130 * size}px`;
  clip.append(img);
  const card = el('div', 'hs-card');
  card.style.borderImageSource = `url(${SPR('frame')})`;
  const plate = el('div', 'hs-plate');
  plate.textContent = 'โฮชิ';
  plate.style.backgroundImage = `url(${SPR('plate')})`;
  const txt = el('div', 'hs-txt');
  txt.style.fontSize = `${fontPx}px`;
  txt.textContent = text;
  const btns = el('div', 'hs-btns');
  const b = el('button');
  b.textContent = 'ปิด';
  b.style.backgroundImage = `url(${SPR('btn')})`;
  btns.append(b);
  card.append(plate, txt, btns);
  talk.append(clip, card);
  return talk;
}
interface Say { pages: string[]; emo: HoshiEmo; kind: Kind; near?: HTMLElement; head?: string }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

export class Hoshi {
  private readonly root = el('div');
  private readonly talk = el('div', 'hs-talk');
  private readonly clipTop = el('div', 'hs-clip-top');
  private readonly topImg = el('img');
  private readonly clipSide = el('div', 'hs-clip-side');
  private readonly sideImg = el('img');
  private readonly card = el('div', 'hs-card');
  private readonly plate = el('div', 'hs-plate');
  private readonly txt = el('div', 'hs-txt');
  private readonly btns = el('div', 'hs-btns');
  private readonly full = el('img', 'hs-full');
  private readonly ring = el('div', 'hs-ring');
  private queue: Say[] = [];
  private cur: Say | null = null;
  private page = 0;
  private hideTimer = 0;
  private readonly lastAt = new Map<string, number>();
  private seen = readSeen();
  private tourStep = -1;
  private lastZone = '';
  private hpWasLow = false;
  private readonly winShown = new Set<string>();
  /** The layout her frames were last placed with (a newly published one moves an open frame). */
  private placedWith: HudLayoutConfig | null = null;
  private sampled = false;

  constructor(private readonly g: Game) {
    this.root.id = 'hoshi';
    this.topImg.alt = '';
    this.sideImg.alt = '';
    this.full.alt = '';
    this.sideImg.src = SPR('peek_side');
    this.clipTop.append(this.topImg);
    this.clipSide.append(this.sideImg);
    this.plate.textContent = 'โฮชิ';
    this.plate.translate = false;
    this.plate.style.backgroundImage = `url(${SPR('plate')})`;
    this.card.style.borderImageSource = `url(${SPR('frame')})`;
    this.card.append(this.plate, this.txt, this.btns);
    this.talk.append(this.clipTop, this.clipSide, this.card);
    this.root.append(this.ring, this.full, this.talk);
    document.body.append(this.root);
    // Windows: the first time one opens, its topic; every time, the Hoshi button on its head.
    new MutationObserver(() => this.watchWindows()).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
    window.addEventListener('resize', () => this.place());
  }

  /** Whether the admin hid this frame on this screen ("จัดหน้าจอเกม"). */
  private hidden(slot: HoshiSlot): boolean {
    return !!hoshiPos(hudLayoutInUse(), slot)?.hide;
  }

  private get cfg(): HoshiConfig { return currentBalance().hoshi; }
  private part(p: HoshiPart): boolean { return this.cfg.on && this.cfg.parts[p]; }

  // ------------------------------------------------------------------ what the game tells her

  /** A reaction (src/shared/hoshi.ts HOSHI_EVENTS), with its {placeholders}. Skipped while on cooldown. */
  event(id: string, vars: Record<string, string | number> = {}): void {
    const r = this.cfg.rows[`ev.${id}`];
    if (!this.part('events') || !r?.on || this.tourStep >= 0 || this.hidden('event')) return;
    const now = performance.now();
    const last = this.lastAt.get(id);
    if (last !== undefined && now - last < r.cd * 1000) return;
    this.lastAt.set(id, now);
    // A newer reaction replaces one still waiting (no pile of old news).
    this.queue = this.queue.filter((q) => q.kind !== 'event');
    this.push({ pages: hoshiPages(hoshiFill(r.text, vars)), emo: r.emo, kind: 'event' });
  }

  /** The owner's announcement read by Hoshi. False = she is off for announcements (show the old banner). */
  announce(text: string, from: string, direct: boolean): boolean {
    if (!this.part('announce') || this.hidden('announce')) return false;
    const head = direct ? `ข้อความจาก ${from} ถึงนักเดินทาง` : `ประกาศจาก ${from}`;
    this.push({ pages: [text], emo: 'happy', kind: 'announce', head });
    return true;
  }

  /** Each frame: low HP, a new map, the tour's start. */
  tick(): void {
    if (!this.cfg.on) {
      if (this.cur || this.tourStep >= 0) this.stopAll();
      return;
    }
    const p = this.g.player;
    if (!p) return;
    const lay = hudLayoutInUse();
    if (lay !== this.placedWith) {
      this.placedWith = lay;
      this.place();
    }
    // "ดูในเกม" from /admin "จัดหน้าจอเกม": a sample announcement, then a sample reaction, once.
    if (!this.sampled && hudPreviewParam()) {
      this.sampled = true;
      if (!this.hidden('announce')) this.push({ pages: ['ตัวอย่างกรอบประกาศของโฮชิ (เห็นเฉพาะคุณ ตอนดูร่างจัดหน้าจอเกม) กดปิดแล้วจะเห็นกรอบเหตุการณ์'], emo: 'happy', kind: 'announce', head: 'ประกาศจาก แอดมิน' });
      if (!this.hidden('event')) this.push({ pages: ['ตัวอย่างกรอบเหตุการณ์ของโฮชิ หายเองในไม่กี่วินาที'], emo: 'cheer', kind: 'event' });
    }
    const low = p.hp > 0 && p.hp / p.maxHp * 100 < this.cfg.nums.hpLowPct;
    if (low && !this.hpWasLow) this.event('hpLow');
    this.hpWasLow = low;
    const z = this.g.backend.zone;
    if (z.id !== this.lastZone) {
      const first = this.lastZone === '';
      this.lastZone = z.id;
      const maps = new Set(this.seen.maps ?? []);
      if (!maps.has(z.id)) {
        maps.add(z.id);
        this.seen.maps = [...maps];
        writeSeen(this.seen);
        // The map you log in on is no news.
        if (!first) this.event(z.id === 'harbor_town' ? 'floor2' : 'newMap', { map: z.nameTh });
      }
    }
    if (!this.seen.tour && this.tourStep < 0 && this.part('tour') && p.level <= 3) this.startTour();
  }

  /** A line from the game's log, for the reactions the log already tells (level up, forge). */
  onLog(msg: string): void {
    let m = /^✨ เลเวลอัพ! ตอนนี้ Lv\.(\d+)/.exec(msg);
    if (m) return this.event('lvl', { lv: m[1] });
    if (!msg.startsWith('🔨 ตีบวก')) return;
    const from = this.cfg.nums.forgeFrom;
    m = /ตีบวกสำเร็จ → \+(\d+)/.exec(msg);
    if (m) {
      if (+m[1] >= from) this.event('forgeOk', { n: m[1] });
      return;
    }
    if (!msg.includes('ล้มเหลว')) return;
    const down = /ระดับลดเหลือ \+(\d+)/.exec(msg);
    if (down) {
      if (+down[1] + 1 >= from) this.event('forgeDown', { n: down[1] });
      return;
    }
    const n = /ตีบวก \+(\d+)/.exec(msg);
    if (n && +n[1] + 1 >= from) this.event('forgeFail', { n: n[1] });
  }

  // ------------------------------------------------------------------ the speech frame

  private push(s: Say): void {
    if (this.cur?.kind === 'event' && s.kind !== 'event') {
      // Explanations and announcements wait for nothing: a passing reaction gives way.
      this.cur = null;
    }
    if (this.cur) { this.queue.push(s); return; }
    this.show(s);
  }

  private show(s: Say): void {
    window.clearTimeout(this.hideTimer);
    this.cur = s;
    this.page = 0;
    const c = this.cfg.nums;
    const scale = c.size / 100;
    this.txt.style.fontSize = `${c.fontPx}px`;
    this.talk.style.width = `${s.kind === 'announce' ? c.annWidth : c.width}px`;
    // Who peeks: her own peeking poses for happy / thinking, otherwise the top of that expression's figure.
    const peek = s.emo === 'happy' || s.emo === 'think';
    this.topImg.src = SPR(peek ? `peek_${s.emo}` : `exp_${s.emo}`);
    this.topImg.style.width = peek ? `${130 * scale}px` : `${120 * scale}px`;
    this.clipTop.style.height = peek ? '' : `${96 * scale}px`;
    this.topImg.classList.remove('out');
    this.sideImg.classList.remove('out');
    this.talk.classList.add('show');
    this.draw();
    // From the side when the frame's straight side (between the star corners) can hide her cut edge; else from the top.
    const straight = this.card.offsetHeight - 2 * 40;
    const side = s.kind === 'topic' && s.emo === 'happy' && straight >= 80;
    if (side) {
      const h = Math.min(140 * scale, straight);
      this.clipSide.style.height = `${h}px`;
      this.clipSide.style.marginTop = `${-h / 2}px`;
      this.sideImg.style.height = `${h}px`;
    }
    this.clipSide.style.display = side ? '' : 'none';
    this.clipTop.style.display = side ? 'none' : '';
    // Again now that it is known which way she peeks (how far she sticks out).
    this.place();
    void this.talk.offsetWidth;
    window.setTimeout(() => (side ? this.sideImg : this.topImg).classList.add('out'), 30);
  }

  private draw(): void {
    const s = this.cur;
    if (!s) return;
    const last = this.page >= s.pages.length - 1;
    this.txt.textContent = (this.page === 0 && s.head ? `${s.head}\n` : '') + (s.pages[this.page] ?? '');
    this.txt.translate = s.kind !== 'announce'; // the owner's own words stay as typed (src/client/i18n.ts)
    const btn = (label: string, fn: () => void, hi = false): HTMLButtonElement => {
      const b = el('button');
      b.textContent = label;
      b.style.backgroundImage = `url(${SPR(hi ? 'btn_hi' : 'btn')})`;
      b.onmouseenter = () => (b.style.backgroundImage = `url(${SPR('btn_hi')})`);
      b.onmouseleave = () => (b.style.backgroundImage = `url(${SPR(hi ? 'btn_hi' : 'btn')})`);
      b.onclick = fn;
      return b;
    };
    const row: HTMLElement[] = [];
    if (!last) {
      const a = el('span', 'hs-arrow');
      a.style.backgroundImage = `url(${SPR('arrow')})`;
      row.push(a, btn('ข้าม', () => this.next(true)), btn('ต่อไป', () => { this.page++; this.draw(); }, true));
    } else row.push(btn('ปิด', () => this.next(true)));
    this.btns.replaceChildren(...row);
    this.place();
    window.clearTimeout(this.hideTimer);
    // Reactions go by themselves; explanations and announcements stay until closed.
    if (s.kind === 'event' && last) this.hideTimer = window.setTimeout(() => this.next(false), this.cfg.nums.showSec * 1000);
  }

  /** Where the frame sits: reactions above the skill bar, topics beside their window, announcements at the top. */
  // The admin's layout ("จัดหน้าจอเกม") moves the reaction / announcement frames and sizes all three; the frame stays on screen.
  private place(): void {
    if (this.tourStep >= 0) return this.placeTour();
    const s = this.cur;
    if (!s) return;
    const slot = SLOT[s.kind];
    const pos = hoshiPos(hudLayoutInUse(), slot);
    const sc = pos?.s ?? 1;
    const w = this.talk.offsetWidth, h = this.card.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let spot = hoshiHome(slot === 'topic' ? 'event' : slot, w, h, vw, vh);
    if (s.kind === 'topic' && s.near?.isConnected && s.near.offsetParent) {
      // Beside the window (left of it when it fits, else right), at the frame's drawn size.
      const r = s.near.getBoundingClientRect();
      const sw = w * sc;
      spot = { x: r.left - sw - 24 >= 8 ? r.left - sw - 24 : Math.min(r.right + 24, vw - sw - 8), y: r.top + 70 };
    }
    // The code's 100 px top margin stays until the admin moves the frame.
    const moved = !!(pos?.x || pos?.y);
    hoshiApply(this.talk, hoshiFit(slot, spot, w, h, vw, vh, pos, hoshiRoom(this.talk), moved ? 0 : 100));
  }

  /** The current speech is done: the next one in the queue, or hide. */
  private next(byHand: boolean): void {
    window.clearTimeout(this.hideTimer);
    if (byHand && this.tourStep >= 0) return this.tourNext(true);
    this.cur = null;
    const n = this.queue.shift();
    if (n) this.show(n);
    else this.talk.classList.remove('show');
  }

  private stopAll(): void {
    this.queue = [];
    this.cur = null;
    this.tourStep = -1;
    this.talk.classList.remove('show');
    this.full.classList.remove('show');
    this.ring.classList.remove('show');
  }

  // ------------------------------------------------------------------ the first-time tour

  private startTour(): void {
    this.queue = [];
    this.tourStep = -1;
    this.tourNext(false);
  }

  /** The next step; `skip` = the player pressed ข้าม on a step (the whole tour ends). */
  private tourNext(skip: boolean): void {
    const steps = HOSHI_TOUR.filter((t) => this.cfg.rows[t.id]?.on);
    this.tourStep = skip ? steps.length : this.tourStep + 1;
    const step = steps[this.tourStep];
    if (!step) {
      this.seen.tour = true;
      writeSeen(this.seen);
      this.tourStep = -1;
      this.full.classList.remove('show');
      this.ring.classList.remove('show');
      this.cur = null;
      this.talk.classList.remove('show');
      const n = this.queue.shift();
      if (n) this.show(n);
      return;
    }
    const r = this.cfg.rows[step.id];
    const target = step.target.map((sel) => document.querySelector<HTMLElement>(sel)).find((e) => e?.offsetParent);
    const scale = this.cfg.nums.size / 100;
    const fw = 110 * scale;
    this.full.src = SPR(`point_${step.pose}`);
    this.full.style.width = `${fw}px`;
    this.full.classList.add('show');
    const vw = window.innerWidth, vh = window.innerHeight;
    let fx = vw / 2 - fw - 160, fy = vh / 2 - 60;
    if (target) {
      const t = target.getBoundingClientRect();
      this.ring.style.left = `${t.left - 8}px`;
      this.ring.style.top = `${t.top - 8}px`;
      this.ring.style.width = `${t.width + 16}px`;
      this.ring.style.height = `${t.height + 16}px`;
      this.ring.classList.add('show');
      if (step.pose === 'right') { fx = t.left - fw - 10; fy = t.top; }
      else if (step.pose === 'down') { fx = t.left + t.width / 2 - fw / 2; fy = t.top - fw * 1.45 - 10; }
      else { fx = t.left + t.width / 2 - fw / 2; fy = t.bottom + 10; }
    } else this.ring.classList.remove('show');
    fx = Math.max(8, Math.min(fx, vw - fw - 8));
    fy = Math.max(90, Math.min(fy, vh - fw * 1.5));
    this.full.style.left = `${fx}px`;
    this.full.style.top = `${fy}px`;
    // The frame beside her, without a peeking Hoshi (she is right there).
    this.cur = { pages: hoshiPages(r.text), emo: r.emo, kind: 'preview' };
    this.page = 0;
    this.clipTop.style.display = 'none';
    this.clipSide.style.display = 'none';
    this.talk.style.width = `${this.cfg.nums.width}px`;
    this.txt.style.fontSize = `${this.cfg.nums.fontPx}px`;
    this.talk.classList.add('show');
    const last = this.tourStep === steps.length - 1;
    this.txt.textContent = this.cur.pages.join('\n');
    const b = (label: string, fn: () => void, hi = false): HTMLButtonElement => {
      const x = el('button');
      x.textContent = label;
      x.style.backgroundImage = `url(${SPR(hi ? 'btn_hi' : 'btn')})`;
      x.onclick = fn;
      return x;
    };
    this.btns.replaceChildren(...(last ? [b('เริ่มเลย!', () => this.tourNext(false), true)] : [b('ข้าม', () => this.tourNext(true)), b('ต่อไป', () => this.tourNext(false), true)]));
    this.placeTour();
  }

  /** The tour's frame beside the floating Hoshi, at the layout's size for topics (moved targets are found where they are). */
  private placeTour(): void {
    // Her own spot (style, not offsetTop: her bobbing moves the margin).
    const fx = parseFloat(this.full.style.left) || 0, fy = parseFloat(this.full.style.top) || 0, fw = this.full.offsetWidth;
    const pos = hoshiPos(hudLayoutInUse(), 'topic');
    const sc = pos?.s ?? 1;
    const w = this.talk.offsetWidth, h = this.card.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let tx = fx + fw + 12;
    if (tx + w * sc > vw - 8) tx = fx - w * sc - 12;
    hoshiApply(this.talk, hoshiFit('topic', { x: tx, y: fy }, w, h, vw, vh, pos, hoshiRoom(this.talk), 90));
  }

  // ------------------------------------------------------------------ windows

  private watchWindows(): void {
    for (const t of HOSHI_TOPICS) {
      const win = document.getElementById(t.win);
      const open = !!win && !win.classList.contains('hidden') && !!win.offsetParent;
      if (!open) { this.winShown.delete(t.win); continue; }
      if (this.winShown.has(t.win)) continue;
      this.winShown.add(t.win);
      this.addHelp(win, t.id);
      const seen = new Set(this.seen.topics ?? []);
      if (!seen.has(t.id) && this.part('topics') && this.tourStep < 0) {
        seen.add(t.id);
        this.seen.topics = [...seen];
        writeSeen(this.seen);
        this.topic(t.id, win);
      }
    }
  }

  /** Explains a window's topic now (first time open, or its Hoshi button). */
  topic(id: string, win?: HTMLElement): void {
    const r = this.cfg.rows[id];
    if (!this.cfg.on || !r?.on) return;
    this.queue = this.queue.filter((q) => q.kind !== 'topic');
    if (this.cur?.kind === 'topic') this.cur = null;
    this.push({ pages: hoshiPages(r.text), emo: r.emo, kind: 'topic', near: win });
  }

  /** The small Hoshi button on a window's head (before its close button). */
  private addHelp(win: HTMLElement, id: string): void {
    const old = win.querySelector<HTMLElement>('.hs-help');
    if (!this.part('help') || !this.cfg.rows[id]?.on) { old?.remove(); return; }
    if (old) return;
    const b = el('button', 'hs-help');
    b.title = 'ถามโฮชิ';
    b.style.backgroundImage = `url(${SPR('help')})`;
    b.onclick = (e) => { e.stopPropagation(); this.topic(id, win); };
    const head = win.querySelector<HTMLElement>(':scope > .panel-head');
    const invClose = win.querySelector<HTMLElement>('#inv-close');
    if (head) head.insertBefore(b, head.querySelector('button'));
    else if (invClose) invClose.before(b);
    else win.prepend(b);
  }
}
