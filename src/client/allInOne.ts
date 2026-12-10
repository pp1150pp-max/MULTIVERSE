// The all-in-one backpack menu (owner 2026-12-10, docs/systems/world-and-ui.md "เมนูรวมแบบกระเป๋าเป้"): the bag window
// (#inventory) drawn as an adventurer's travel backpack, with the five page tags on its right edge. This file only adds the
// extra pieces (decorations, the character stage, the tags, the stamp spots) INSIDE the bag window's own DOM, and
// switches the look on (html.aio-ui, src/styles/all-in-one.css). The bag, the equipment slots, the tabs and every
// click stay the classic ones in hud.ts / fashionBag.ts, so nothing about the bag itself changes.
//
// Easy to change later:
// - the pages are the AIO_TABS list below (a new page = one more row, plus its tabico_<id>.png and a tag colour in the CSS);
// - every piece has its own class (aio-frame, aio-roll, aio-rope, aio-compass, aio-tag, aio-stamp ...) and the whole look
//   lives in all-in-one.css, which points each class at its picture in public/assets/sprites/paper/ui/allinone/<name>.png:
//   to change a picture, replace that file (tools/cut_allinone.cjs cuts the Codex sheets into them), nothing here changes;
// - switch: BalanceTuning.allInOneMenu (/admin ปรับสมดุล, off in code = the classic bag window).
import type { Game } from './Game';
import { currentBalance } from '../shared/balance';
import { imgUrl } from './img';
import { floorUnlock } from '../shared/floors';
import { STAT_LABEL, type StatKey } from '../shared/types';

export type AioPage = 'profile' | 'status' | 'outfit' | 'skills' | 'settings';

interface AioTab {
  /** Also the icon file: allinone/tabico_<id>.png and the tag picture in the CSS. */
  id: AioPage;
  name: string;
  /** Not built yet: the tag is shown but does nothing. */
  soon?: boolean;
  /** What the tag does besides being the page shown (the outfit page is this window itself). */
  go?: (g: Game) => void;
}

/** The pages, top to bottom. `outfit` is the bag window itself; skills and settings open their own windows for now. */
export const AIO_TABS: readonly AioTab[] = [
  { id: 'profile', name: 'โปรไฟล์', soon: true },
  { id: 'status', name: 'สเตตัส', soon: true },
  { id: 'outfit', name: 'ชุด + กระเป๋า' },
  { id: 'skills', name: 'สกิล', go: (g) => { g.hud.toggleBag(false); g.skillWin.toggle(true); } },
  { id: 'settings', name: 'ตั้งค่า', go: (g) => { g.hud.toggleBag(false); g.sysMenu.openSettings(); } },
];

/** The six numbers on the strip under the character (what a player looks at most), in order. */
const CHIPS: readonly [StatKey, string][] = [['atk', 'ATK'], ['def', 'DEF'], ['maxHp', 'HP'], ['maxMp', 'MP'], ['crit', 'CRIT'], ['atkSpeed', 'ASPD']];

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

  constructor(private readonly g: Game) {
    this.box = document.getElementById('inventory')!;
    const win = this.box.querySelector<HTMLElement>('.inv-window')!;

    // The painted shell (frame, straps, pages, blanket roll, bottom band: one picture the size of the window), then two things
    // hung on it: a rope bow and a compass (each an empty element, the picture comes from the CSS).
    const deco = el('div', 'aio-deco');
    for (const c of ['aio-frame', 'aio-rope', 'aio-compass']) deco.append(el('i', c));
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
    // The page tags (luggage tags) on the right edge.
    const tags = el('nav', 'aio-tags');
    for (const t of AIO_TABS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `aio-tag${t.id === 'outfit' ? ' on' : ''}${t.soon ? ' soon' : ''}`;
      b.dataset.page = t.id;
      b.title = t.soon ? `${t.name} (เร็ว ๆ นี้)` : t.name;
      b.setAttribute('aria-label', t.name);
      const ico = document.createElement('img');
      ico.className = 'aio-ico';
      ico.alt = '';
      ico.draggable = false;
      ico.src = imgUrl(`assets/sprites/paper/ui/allinone/tabico_${t.id}.png`);
      b.append(ico);
      if (t.soon) b.disabled = true;
      b.onclick = () => t.go?.(g);
      tags.append(b);
    }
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
    win.prepend(deco, pages, stage, stats, idCard);
    win.append(tags, stamps, cap);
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
