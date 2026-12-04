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
  checkHoshiTuning, HOSHI_SLOT_FIG, HOSHI_ANNOUNCE, HOSHI_TRY_KEY, HOSHI_SAMPLE_VARS, HOSHI_SLOT_PART, HOSHI_TOPICS, HOSHI_TOUR, hoshiFigurePic, hoshiFill, hoshiFit,
  hoshiHome, hoshiPages, hoshiPeekPic, mergeHoshi, type HoshiConfig, type HoshiEmo, type HoshiFit, type HoshiPart, type HoshiSlot,
  type HoshiTourDef, type HoshiTry, HOSHI_TIPS, hoshiTipsFor, type HoshiTipFacts, HOSHI_LEAVE, HOSHI_LEAVE_BUTTONS,
} from '../shared/hoshi';
import { EQUIP_SLOTS } from '../shared/types';
import { pointsLeft } from '../shared/skillBook';
import type { HudLayoutConfig, HudPos } from '../shared/hudLayout';
import { hudLayoutInUse, hudPreviewParam } from './hudLayout';

const SPR = (name: string): string => imgUrl(`/assets/sprites/paper/mascot/${name}.png`);
const SEEN_KEY = 'mv_hoshi_v1';
/** The player's own switch (เมนู → ตั้งค่า → ทั่วไป, owner 2026-12-01): off = no Hoshi at all in this browser. */
const OFF_KEY = 'mv_hoshi_off';
export function hoshiUserOff(): boolean {
  try { return localStorage.getItem(OFF_KEY) === '1'; } catch { return false; }
}
export function setHoshiUserOff(off: boolean): void {
  try { if (off) localStorage.setItem(OFF_KEY, '1'); else localStorage.removeItem(OFF_KEY); } catch { /* private mode */ }
}

function readTry(): HoshiTry | null {
  try {
    if (new URLSearchParams(location.search).get('hoshiTry') !== '1') return null;
    const t = JSON.parse(localStorage.getItem(HOSHI_TRY_KEY) ?? 'null') as HoshiTry | null;
    if (!t || typeof t.row !== 'string') return null;
    // Through the server's own check, so a stale or edited copy can't break her.
    const c = checkHoshiTuning(t.cfg, false);
    return { cfg: mergeHoshi('tuning' in c ? c.tuning : undefined), row: t.row };
  } catch {
    return null;
  }
}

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

/** Whether the admin moved Hoshi off her spot on the frame (then she is drawn whole). */
export const hoshiFigFree = (fig: HudPos | undefined): boolean => !!(fig && (fig.x || fig.y));

/** Hoshi on a frame, moved / sized / hidden apart from it (HOSHI_SLOT_FIG). `frameScale` = the frame's own size. */
export function hoshiFigApply(talk: HTMLElement, fig: HudPos | undefined, frameScale: number): void {
  const clip = talk.querySelector<HTMLElement>('.hs-clip-top');
  if (!clip) return;
  const free = hoshiFigFree(fig);
  clip.classList.toggle('free', free);
  clip.classList.toggle('gone', !!fig?.hide);
  // The frame's scale applies to her too, so her move (in % of the screen) is divided by it.
  clip.style.translate = free ? `${((fig?.x ?? 0) * window.innerWidth) / 100 / frameScale}px ${((fig?.y ?? 0) * window.innerHeight) / 100 / frameScale}px` : '';
  clip.style.setProperty('scale', fig?.s && fig.s !== 1 ? String(fig.s) : '');
  // In front of the frame (over its paper) or behind it; unset = behind on her spot, in front once moved.
  clip.style.zIndex = fig?.lay === 'front' ? '3' : fig?.lay === 'back' ? '1' : '';
  const img = clip.querySelector<HTMLElement>('img');
  const c = fig?.cut;
  if (img) img.style.clipPath = c ? `inset(${c[0]}% ${c[1]}% ${c[2]}% ${c[3]}%)` : '';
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
/** Hoshi's own place on that frame on this screen. */
export function hoshiFigPos(cfg: HudLayoutConfig, slot: HoshiSlot, touch = document.body.classList.contains('touch-ui')): HudPos | undefined {
  return cfg[touch ? 'touch' : 'desktop']?.[HOSHI_SLOT_FIG[slot]];
}

/**
 * A still frame with Hoshi peeking out, for the /admin "จัดหน้าจอเกม" example (src/client/hudMock.ts): the same markup and
 * pictures as the real one. The caller places it (hoshiFit / hoshiApply).
 */
export function hoshiSampleFrame(id: string, text: string, pic: string, width: number, fontPx: number, size: number): HTMLElement {
  const talk = el('div', 'hs-talk show');
  talk.id = id;
  talk.style.width = `${width}px`;
  const clip = el('div', 'hs-clip-top');
  clip.id = `${id}-fig`;
  const img = el('img', 'out');
  img.alt = '';
  clip.append(img);
  hoshiPeek(clip, img, pic, size);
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
/** The picture peeking out of a frame: a peeking pose whole, any other picture's top (cut by the clip). */
export function hoshiPeek(clip: HTMLElement, img: HTMLImageElement, pic: string, size: number): void {
  const peek = pic.startsWith('peek_');
  img.src = SPR(pic);
  img.style.width = `${(peek ? 130 : 120) * size}px`;
  clip.style.height = peek ? '' : `${96 * size}px`;
}

/**
 * One tour step's look: the whole Hoshi (`full`, picture already set) floating by what she points at, the glowing ring round
 * it, and the frame (`talk`) beside her at the layout's size for the topic frame. Also used by the /admin example.
 */
export function hoshiTourPlace(full: HTMLElement, ring: HTMLElement, talk: HTMLElement, target: HTMLElement | null, pose: HoshiTourDef['pose'], fw: number, pos: HudPos | undefined): void {
  const vw = window.innerWidth, vh = window.innerHeight;
  full.style.width = `${fw}px`;
  let fx = vw / 2 - fw - 160, fy = vh / 2 - 60;
  if (target) {
    const t = target.getBoundingClientRect();
    ring.style.left = `${t.left - 8}px`;
    ring.style.top = `${t.top - 8}px`;
    ring.style.width = `${t.width + 16}px`;
    ring.style.height = `${t.height + 16}px`;
    ring.classList.add('show');
    if (pose === 'right') { fx = t.left - fw - 10; fy = t.top; }
    else if (pose === 'down') { fx = t.left + t.width / 2 - fw / 2; fy = t.top - fw * 1.45 - 10; }
    else { fx = t.left + t.width / 2 - fw / 2; fy = t.bottom + 10; }
  } else ring.classList.remove('show');
  fx = Math.max(8, Math.min(fx, vw - fw - 8));
  fy = Math.max(90, Math.min(fy, vh - fw * 1.5));
  full.style.left = `${fx}px`;
  full.style.top = `${fy}px`;
  const sc = pos?.s ?? 1;
  const card = talk.querySelector<HTMLElement>('.hs-card');
  const w = talk.offsetWidth, h = card?.offsetHeight ?? talk.offsetHeight;
  let tx = fx + fw + 12;
  if (tx + w * sc > vw - 8) tx = fx - w * sc - 12;
  hoshiApply(talk, hoshiFit('topic', { x: tx, y: fy }, w, h, vw, vh, pos, hoshiRoom(talk), 90));
}

/**
 * Where a speech frame goes: reactions above the skill bar, announcements at the top, topics beside their window (left of it
 * when it fits, else right), moved / sized by the layout ("จัดหน้าจอเกม") and kept on screen. Also used by the /admin example.
 */
export function hoshiFramePlace(talk: HTMLElement, slot: HoshiSlot, near: HTMLElement | null | undefined, pos: HudPos | undefined, fig?: HudPos): void {
  const sc = pos?.s ?? 1;
  hoshiFigApply(talk, fig, sc);
  const card = talk.querySelector<HTMLElement>('.hs-card');
  const w = talk.offsetWidth, h = card?.offsetHeight ?? talk.offsetHeight;
  const vw = window.innerWidth, vh = window.innerHeight;
  let spot = hoshiHome(slot === 'topic' ? 'event' : slot, w, h, vw, vh);
  if (slot === 'topic' && near) {
    const r = near.getBoundingClientRect();
    const sw = w * sc;
    spot = { x: r.left - sw - 24 >= 8 ? r.left - sw - 24 : Math.min(r.right + 24, vw - sw - 8), y: r.top + 70 };
  }
  // The code's 100 px top margin stays until the admin moves the frame.
  const moved = !!(pos?.x || pos?.y);
  hoshiApply(talk, hoshiFit(slot, spot, w, h, vw, vh, pos, hoshiRoom(talk), moved ? 0 : 100));
}

/**
 * A death tip's icon (src/shared/hoshi.ts HOSHI_TIPS): its own picture tip_<key>.png once it is made, until then a picture
 * already in the game or its emoji.
 */
export function hoshiTipIcon(tipId: string): HTMLElement | null {
  const t = HOSHI_TIPS.find((x) => x.id === tipId);
  if (!t) return null;
  const emoji = (): HTMLElement => { const e = el('span', 'hs-tipico hs-tipemoji'); e.textContent = t.emoji; return e; };
  const img = el('img', 'hs-tipico');
  img.alt = '';
  let step = 0;
  img.onerror = () => {
    step++;
    if (step === 1 && t.ico) img.src = imgUrl(`/assets/sprites/${t.ico}.png`);
    else img.replaceWith(emoji());
  };
  img.src = SPR(`tip_${t.key}`);
  return img;
}

/**
 * Under a death tip: every tip's icon (owner 2026-12-01: ให้ผู้เล่นกดดูเองได้ว่าทำอะไรได้บ้าง), the one shown marked; a click shows
 * that tip instead. Also drawn (not clickable) in the /admin example.
 */
export function hoshiTipRow(ids: readonly string[], cur: string, pick: (id: string) => void): HTMLElement {
  const row = el('div', 'hs-tiprow');
  for (const id of ids) {
    const b = el('button', id === cur ? 'hs-tipbtn on' : 'hs-tipbtn');
    b.title = HOSHI_TIPS.find((t) => t.id === id)?.label ?? '';
    const ico = hoshiTipIcon(id);
    if (ico) b.append(ico);
    b.onclick = (e) => { e.stopPropagation(); pick(id); };
    row.append(b);
  }
  return row;
}

/** Puts a page's text (and a tip's icon before it) in the frame's text box. */
export function hoshiText(box: HTMLElement, text: string, tipId: string | null | undefined): void {
  box.textContent = text;
  const ico = tipId ? hoshiTipIcon(tipId) : null;
  if (ico) box.prepend(ico);
}

interface Say { pages: string[]; emo: HoshiEmo; pic: string; kind: Kind; near?: HTMLElement; head?: string; tips?: (string | null)[]; leave?: () => void }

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
  /** ?hoshiTry=1: the admin's unsaved settings in this tab, and the line to say once the player is in. */
  private readonly tryIt = readTry();
  private tryRow: string | null = this.tryIt?.row ?? null;
  /** A tour of one step only ("ลองในเกม"): not remembered as seen. */
  private tourOnly: string | null = null;
  private tourTarget: HTMLElement | null = null;
  private tourPose: HoshiTourDef['pose'] = 'talk';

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

  private get cfg(): HoshiConfig { return this.tryIt?.cfg ?? currentBalance().hoshi; }
  /** On for this player: on in /admin and not switched off by the player (a "ลองในเกม" tab always shows her). */
  private get live(): boolean { return this.cfg.on && (!!this.tryIt || !hoshiUserOff()); }
  private part(p: HoshiPart): boolean { return this.live && this.cfg.parts[p]; }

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
    const pages = hoshiPages(hoshiFill(r.text, vars));
    this.push({ pages, emo: r.emo, pic: hoshiPeekPic(r), kind: 'event', ...(id === 'die' ? this.withTip(pages) : {}) });
  }

  /**
   * "ออกจากระบบ": she asks with a sad face whether the player really goes (อยู่ต่อ / ไปจริง ๆ). False = she is off for it,
   * go straight out. `go` runs on ไปจริง ๆ.
   */
  askLeave(go: () => void): boolean {
    const r = this.cfg.rows[HOSHI_LEAVE.id];
    if (!this.live || !r?.on || this.tourStep >= 0) return false;
    this.queue = [];
    this.cur = null;
    this.show({ pages: hoshiPages(r.text), emo: r.emo, pic: hoshiPeekPic(r), kind: 'event', leave: go });
    return true;
  }

  /** What she knows about the player for a death tip. */
  private facts(): HoshiTipFacts {
    const p = this.g.player;
    const gear = EQUIP_SLOTS.map((s) => p.equipment[s]).filter((x) => !!x);
    let hp = 0;
    for (const e of p.bag) if (e && 'potion' in e && e.potion === 'hp') hp += e.count;
    return {
      level: p.level, skillPoints: pointsLeft(p.level, p.skillBook), emptySlots: EQUIP_SLOTS.length - gear.length,
      oldestGear: gear.length ? Math.min(...gear.map((g) => g.level)) : Infinity, weaponPlus: p.equipment.weapon?.plus ?? 0,
      inParty: !!this.g.party.party, hpPotions: hp,
    };
  }

  /** A death line's last page: one tip that fits the player (or the given one). */
  private withTip(pages: string[], tipId?: string): { pages: string[]; tips: (string | null)[] } {
    const pool = tipId ? HOSHI_TIPS.filter((t) => t.id === tipId) : hoshiTipsFor(this.cfg, this.facts());
    const t = pool[Math.floor(Math.random() * pool.length)];
    if (!t) return { pages, tips: [] };
    return { pages: [...pages, this.tipText(t.id)], tips: [...pages.map(() => null), t.id] };
  }

  /** A tip's words ({pts} = the player's skill points left). */
  private tipText(id: string): string {
    return hoshiPages(hoshiFill(this.cfg.rows[id]?.text ?? '', { pts: this.facts().skillPoints })).join(' ');
  }

  /** The owner's announcement read by Hoshi. False = she is off for announcements (show the old banner). */
  announce(text: string, from: string, direct: boolean): boolean {
    const r = this.cfg.rows[HOSHI_ANNOUNCE.id];
    if (!this.part('announce') || !r?.on || this.hidden('announce')) return false;
    const head = direct ? `ข้อความจาก ${from} ถึงนักเดินทาง` : `ประกาศจาก ${from}`;
    this.push({ pages: [text], emo: r.emo, pic: hoshiPeekPic(r), kind: 'announce', head });
    return true;
  }

  /** Each frame: low HP, a new map, the tour's start. */
  tick(): void {
    if (!this.live && !this.tryIt) {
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
      if (!this.hidden('announce')) this.push({ pages: ['ตัวอย่างกรอบประกาศของโฮชิ (เห็นเฉพาะคุณ ตอนดูร่างจัดหน้าจอเกม) กดปิดแล้วจะเห็นกรอบเหตุการณ์'], emo: 'happy', pic: 'peek_happy', kind: 'announce', head: 'ประกาศจาก แอดมิน' });
      if (!this.hidden('event')) this.push({ pages: ['ตัวอย่างกรอบเหตุการณ์ของโฮชิ หายเองในไม่กี่วินาที'], emo: 'cheer', pic: 'exp_cheer', kind: 'event' });
    }
    if (this.tryRow) {
      const id = this.tryRow;
      this.tryRow = null;
      this.play(id);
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
    if (!this.seen.tour && !this.tryIt && this.tourStep < 0 && this.part('tour') && p.level <= 3) this.startTour();
  }

  /**
   * "🎮 ลองในเกม": says one line now, whatever the switches, cooldowns and layout's hiding say ({placeholders} get sample
   * values). A tour step floats and points for real, one step only.
   */
  play(id: string): void {
    const r = this.cfg.rows[id];
    if (!r) return;
    const tour = HOSHI_TOUR.find((t) => t.id === id);
    if (tour) {
      this.queue = [];
      this.cur = null;
      this.tourOnly = id;
      this.tourStep = -1;
      this.tourNext(false);
      return;
    }
    const pages = hoshiPages(hoshiFill(r.text, HOSHI_SAMPLE_VARS));
    const pic = hoshiPeekPic(r);
    this.cur = null;
    if (id === HOSHI_LEAVE.id) return this.show({ pages, emo: r.emo, pic, kind: 'event', leave: () => undefined });
    if (id === HOSHI_ANNOUNCE.id) return this.show({ pages, emo: r.emo, pic, kind: 'announce', head: 'ประกาศจาก แอดมิน' });
    const topic = HOSHI_TOPICS.find((t) => t.id === id);
    if (topic) {
      const win = document.getElementById(topic.win);
      const open = win && !win.classList.contains('hidden') && win.offsetParent ? win : undefined;
      return this.show({ pages, emo: r.emo, pic, kind: 'topic', near: open });
    }
    // A tip: after the death line, as in the game.
    if (HOSHI_TIPS.some((t) => t.id === id)) {
      const die = this.cfg.rows['ev.die'];
      const base = hoshiPages(hoshiFill(die.text, HOSHI_SAMPLE_VARS));
      return this.show({ ...this.withTip(base, id), emo: die.emo, pic: hoshiPeekPic(die), kind: 'event' });
    }
    if (id === 'ev.die') return this.show({ emo: r.emo, pic, kind: 'event', ...this.withTip(pages) });
    this.show({ pages, emo: r.emo, pic, kind: 'event' });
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
    // Who peeks: the line's picture (src/shared/hoshi.ts hoshiPeekPic).
    hoshiPeek(this.clipTop, this.topImg, s.pic, scale);
    this.topImg.classList.remove('out');
    this.sideImg.classList.remove('out');
    this.talk.classList.add('show');
    this.draw();
    // From the side when the frame's straight side (between the star corners) can hide her cut edge; else from the top.
    const straight = this.card.offsetHeight - 2 * 40;
    const fig = hoshiFigPos(hudLayoutInUse(), SLOT[s.kind]);
    const side = s.kind === 'topic' && s.pic === 'peek_happy' && straight >= 80 && !hoshiFigFree(fig) && !fig?.hide;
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
    hoshiText(this.txt, (this.page === 0 && s.head ? `${s.head}\n` : '') + (s.pages[this.page] ?? ''), s.tips?.[this.page]);
    const tip = s.tips?.[this.page];
    if (tip && s.tips) {
      const tips = s.tips;
      const ids = HOSHI_TIPS.filter((t) => this.cfg.rows[t.id]?.on).map((t) => t.id);
      this.txt.append(hoshiTipRow(ids, tip, (id) => {
        s.pages[this.page] = this.tipText(id);
        tips[this.page] = id;
        this.draw();
      }));
    }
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
    const go = s.leave;
    if (go && last) row.push(btn(HOSHI_LEAVE_BUTTONS[0], () => this.next(true), true), btn(HOSHI_LEAVE_BUTTONS[1], () => { this.next(true); go(); }));
    else if (!last) {
      const a = el('span', 'hs-arrow');
      a.style.backgroundImage = `url(${SPR('arrow')})`;
      row.push(a, btn('ข้าม', () => this.next(true)), btn('ต่อไป', () => { this.page++; this.draw(); }, true));
    } else row.push(btn('ปิด', () => this.next(true)));
    this.btns.replaceChildren(...row);
    this.place();
    window.clearTimeout(this.hideTimer);
    // Reactions go by themselves; explanations and announcements stay until closed.
    if (s.kind === 'event' && last && !s.leave && !s.tips?.some(Boolean)) this.hideTimer = window.setTimeout(() => this.next(false), this.cfg.nums.showSec * 1000);
  }

  /** Where the frame sits: reactions above the skill bar, topics beside their window, announcements at the top. */
  // The admin's layout ("จัดหน้าจอเกม") moves the reaction / announcement frames and sizes all three; the frame stays on screen.
  private place(): void {
    if (this.tourStep >= 0) return this.placeTour();
    const s = this.cur;
    if (!s) return;
    const near = s.kind === 'topic' && s.near?.isConnected && s.near.offsetParent ? s.near : null;
    const lay = hudLayoutInUse();
    hoshiFramePlace(this.talk, SLOT[s.kind], near, hoshiPos(lay, SLOT[s.kind]), s.kind === 'preview' ? undefined : hoshiFigPos(lay, SLOT[s.kind]));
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
    const steps = this.tourOnly ? HOSHI_TOUR.filter((t) => t.id === this.tourOnly) : HOSHI_TOUR.filter((t) => this.cfg.rows[t.id]?.on);
    this.tourStep = skip ? steps.length : this.tourStep + 1;
    const step = steps[this.tourStep];
    if (!step) {
      if (this.tourOnly) this.tourOnly = null;
      else {
        this.seen.tour = true;
        writeSeen(this.seen);
      }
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
    this.full.src = SPR(hoshiFigurePic(r, step.pose));
    this.full.classList.add('show');
    this.tourTarget = target ?? null;
    this.tourPose = step.pose;
    // The frame beside her, without a peeking Hoshi (she is right there).
    this.cur = { pages: hoshiPages(r.text), emo: r.emo, pic: '', kind: 'preview' };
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
    const t = this.tourTarget?.isConnected && this.tourTarget.offsetParent ? this.tourTarget : null;
    hoshiTourPlace(this.full, this.ring, this.talk, t, this.tourPose, 110 * this.cfg.nums.size / 100, hoshiPos(hudLayoutInUse(), 'topic'));
  }

  // ------------------------------------------------------------------ windows

  private watchWindows(): void {
    for (const t of HOSHI_TOPICS) for (const wid of t.alt ? [t.win, t.alt] : [t.win]) {
      const win = document.getElementById(wid);
      // The shop inside the NPC talk window is always on the page, faded out unless the talk window is on its shop.
      const open = !!win && !win.classList.contains('hidden') && !!win.offsetParent && (wid !== 'npc-shop-pane' || !!win.closest('#npc-talk.shop'));
      if (!open) { this.winShown.delete(wid); continue; }
      if (this.winShown.has(wid)) continue;
      this.winShown.add(wid);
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
    this.push({ pages: hoshiPages(r.text), emo: r.emo, pic: hoshiPeekPic(r), kind: 'topic', near: win });
  }

  /** The small Hoshi button on a window's head (before its close button). */
  private addHelp(win: HTMLElement, id: string): void {
    // Placed again each time the window opens: the same window can be on its own or inside the NPC talk window.
    win.querySelector<HTMLElement>('.hs-help')?.remove();
    if (!this.part('help') || !this.cfg.rows[id]?.on) return;
    const b = el('button', 'hs-help');
    b.title = 'ถามโฮชิ';
    b.style.backgroundImage = `url(${SPR('help')})`;
    b.onclick = (e) => { e.stopPropagation(); this.topic(id, win); };
    const head = win.querySelector<HTMLElement>(':scope > .panel-head');
    const invClose = win.querySelector<HTMLElement>('#inv-close');
    // Inside the NPC talk window the window's head is hidden: the button goes in the window's top right corner instead.
    const headShown = !!head && getComputedStyle(head).display !== 'none';
    // The cash shop's "แบบ A" top row (tabs + crystals + "ใส่โค้ด"): the corner would sit on "ใส่โค้ด", so it goes at the row's end.
    const topRow = win.querySelector<HTMLElement>(':scope > .cash-top');
    if (head && headShown) head.insertBefore(b, head.querySelector('button'));
    else if (topRow) topRow.append(b);
    else if (invClose) invClose.before(b);
    else {
      b.classList.add('hs-corner');
      if (getComputedStyle(win).position === 'static') win.style.position = 'relative';
      win.prepend(b);
    }
    // Never on top of the window's close button (some windows place it over the head's corner).
    requestAnimationFrame(() => {
      const close = head?.querySelector<HTMLElement>(':scope > button:not(.hs-help)') ?? invClose;
      if (!close || !b.isConnected) return;
      const r = b.getBoundingClientRect(), c = close.getBoundingClientRect();
      if (r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < c.bottom) {
        if (b.classList.contains('hs-corner')) b.style.right = `${c.width + 14}px`;
        else b.style.marginRight = `${parseFloat(getComputedStyle(b).marginRight) + (r.right - c.left) + 6}px`;
      }
    });
  }
}
