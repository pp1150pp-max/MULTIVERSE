// The all-in-one backpack menu (owner 2026-12-10, docs/systems/world-and-ui.md "เมนูรวมแบบกระเป๋าเป้"): the bag window
// (#inventory) drawn as an adventurer's travel backpack. This file only adds the
// extra pieces (decorations, the character stage, the numbers, the stamp spots) INSIDE the bag window's own DOM, and
// switches the look on (html.aio-ui, src/styles/all-in-one.css). The bag, the equipment slots, the tabs and every
// click stay the classic ones in hud.ts / fashionBag.ts, so nothing about the bag itself changes.
//
// Easy to change later:
// - the five page tags on the right edge (profile / status / outfit / skills / settings) were taken out on the owner's word
//   (2026-12-11); the pieces tag_1..5.png and tabico_*.png are in the Codex sheets (CODEX_UI_ALLINONE_PIECES.md) if they come back;
// - every piece has its own class (aio-frame, aio-roll, aio-rope, aio-compass, aio-tag, aio-stamp ...) and the whole look
//   lives in all-in-one.css, which points each class at its picture in public/assets/sprites/paper/ui/allinone/<name>.png:
//   to change a picture, replace that file (tools/cut_allinone.cjs cuts the Codex sheets into them), nothing here changes;
// - switch: BalanceTuning.allInOneMenu (/admin ปรับสมดุล, off in code = the classic bag window).
import type { Game } from './Game';
import { currentBalance } from '../shared/balance';
import { imgUrl } from './img';
import { floorUnlock } from '../shared/floors';
import { STAT_LABEL, type StatKey } from '../shared/types';

/** The six numbers on the strip under the character (what a player looks at most), in order. */
const CHIPS: readonly [StatKey, string][] = [['atk', 'ATK'], ['def', 'DEF'], ['maxHp', 'HP'], ['maxMp', 'MP'], ['crit', 'CRIT'], ['atkSpeed', 'ASPD']];

/** The player's own size for the window (a multiplier of the default), kept in this browser only. */
const SCALE_KEY = 'mv.aioScale';
const SCALE_MIN = 0.6;
const SCALE_MAX = 1.5;
const SCALE_STEP = 0.1;

/** How many round stamp spots run along the bottom (one per floor / warp gate to come, none filled yet). */
export const AIO_STAMPS = 6;

const el = (tag: string, cls: string, html = ''): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

export class AllInOneMenu {
  private readonly box: HTMLElement;
  private readonly hero: HTMLElement;
  private readonly photo: HTMLImageElement;
  private readonly chips: HTMLElement[] = [];
  private readonly capFill: HTMLElement;
  private readonly stampEls: HTMLElement[] = [];
  private heroFor = '';
  private scale = 1;

  constructor(private readonly g: Game) {
    this.box = document.getElementById('inventory')!;
    const win = this.box.querySelector<HTMLElement>('.inv-window')!;

    // The painted shell (frame, straps, pages, blanket roll, bottom band: one picture the size of the window), then a compass
    // hung on it (an empty element, the picture comes from the CSS).
    const deco = el('div', 'aio-deco');
    for (const c of ['aio-frame', 'aio-compass']) deco.append(el('i', c));
    // The two pages, and the character stage in the middle of the left one.
    const pages = el('div', 'aio-pages');
    pages.append(el('i', 'aio-page l'), el('i', 'aio-page r'));
    const stage = el('div', 'aio-stage');
    // The character: the first (facing front) frame of the class's idle sheet, cut by the CSS.
    this.hero = el('i', 'aio-hero');
    stage.append(el('i', 'aio-glow'), el('i', 'aio-podium'), this.hero);
    // The six numbers strip under the stage.
    const stats = el('div', 'aio-stats');
    for (const [k, name] of CHIPS) {
      const c = el('span', 'aio-chip', `<b>${name}</b><i></i>`);
      c.title = STAT_LABEL[k];
      this.chips.push(c.querySelector('i')!);
      stats.append(c);
    }
    const idCard = el('i', 'aio-idcard');
    this.photo = document.createElement('img');
    this.photo.className = 'aio-photo';
    this.photo.alt = '';
    this.photo.draggable = false;
    idCard.append(this.photo);
    // Stamp spots along the bottom (empty: the floor stamps are a later step, they need a saved field).
    const stamps = el('div', 'aio-stamps');
    for (let i = 0; i < AIO_STAMPS; i++) {
      const st = el('i', 'aio-stamp');
      this.stampEls.push(st);
      stamps.append(st);
    }
    // A thin bar under the bag page: how full the bag is.
    const cap = el('div', 'aio-cap', '<i></i>');
    this.capFill = cap.firstElementChild as HTMLElement;
    // Two small buttons by the close button: smaller / bigger window (remembered in this browser).
    const zoom = el('div', 'aio-zoom');
    for (const [cls, label, tip, dir] of [['out', '−', 'ย่อหน้าต่าง', -1], ['in', '+', 'ขยายหน้าต่าง', 1]] as const) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = label;
      b.title = tip;
      b.onclick = () => this.setScale(this.scale + dir * SCALE_STEP);
      zoom.append(b);
    }
    try {
      const v = Number(localStorage.getItem(SCALE_KEY));
      if (Number.isFinite(v) && v >= SCALE_MIN && v <= SCALE_MAX) this.scale = v;
    } catch {
      /* no storage: the default size */
    }
    this.applyScale();
    win.prepend(deco, pages, stage, stats, idCard);
    win.append(stamps, cap, zoom);
  }

  private applyScale(): void {
    this.box.style.setProperty('--aio-scale', String(this.scale));
  }

  private setScale(v: number): void {
    this.scale = Math.round(Math.min(SCALE_MAX, Math.max(SCALE_MIN, v)) * 10) / 10;
    this.applyScale();
    try {
      localStorage.setItem(SCALE_KEY, String(this.scale));
    } catch {
      /* no storage: the size is forgotten on reload */
    }
  }

  /** Switches the look on or off from the /admin switch; called each time the bag window opens. */
  sync(): void {
    const on = currentBalance().allInOneMenu;
    document.documentElement.classList.toggle('aio-ui', on);
    if (!on) return;
    const cls = this.g.player.cls.id;
    if (cls !== this.heroFor) {
      this.heroFor = cls;
      this.hero.style.backgroundImage = `url(${imgUrl(`assets/sprites/paper/player/${cls}/idle.png`)})`;
      this.photo.src = imgUrl(`assets/sprites/ui/portrait_${cls}.png`);
    }
    this.refresh();
  }

  /** The numbers, the bag bar and the stamps (called when the bag window opens and each time it is drawn again). */
  refresh(): void {
    if (!currentBalance().allInOneMenu) return;
    const p = this.g.player;
    CHIPS.forEach(([k], i) => { this.chips[i].textContent = String(Math.round(p.stats[k])); });
    const used = p.bag.filter(Boolean).length;
    this.capFill.style.width = `${Math.min(100, (used / Math.max(1, p.bag.length)) * 100)}%`;
    this.capFill.parentElement!.title = `ใช้ไป ${used} / ${p.bag.length} ช่อง`;
    // Stamps: the first floor is always stamped; the second once The Seeker has opened the way (a real unlock, not a guess).
    const got = [true, p.unlocks.includes(floorUnlock(2))];
    this.stampEls.forEach((e, i) => e.classList.toggle('f' + (i + 1), !!got[i]));
  }
}
