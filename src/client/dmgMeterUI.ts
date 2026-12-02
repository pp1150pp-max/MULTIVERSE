// The damage meter window (owner 2026-12-02, docs/systems/dmg-meter.md, look "A": a bar per row as long as its share).
// Numbers come from the server (PrivateSnap.dm) only while this window is open; it stays open through fights
// (Esc / other windows don't close it) and can be dragged by its title bar like the others.
import type { Game } from './Game';
import { meterOk, meterSnap, onMeterSnap, setMeterWanted } from './dmgMeterState';
import { CLASSES } from '../shared/data/classes';
import { CLASS_PASSIVES } from '../shared/classPassives';
import { REACTION_NAME, type ReactionId } from '../shared/elementTuning';
import type { MeterView } from '../shared/sim/dmgMeter';

type Range = 'a' | 'f';
const RANGE_KEY = 'multiverse-dmeter-range';

let names: Map<string, string> | null = null;
/** Thai name of every skill / basic attack / class passive id. */
function skillNames(): Map<string, string> {
  if (names) return names;
  names = new Map();
  for (const c of Object.values(CLASSES)) for (const s of c.skills) names.set(s.id, s.nameTh);
  for (const p of Object.values(CLASS_PASSIVES)) if (p) names.set(p.id, p.nameTh);
  return names;
}
const rxName = (id: string): string => REACTION_NAME[id as ReactionId] ?? id;

/** A row's name: the skill, or what kind of damage it is (meterKey in src/shared/sim/dmgMeter.ts). */
export function meterRowName(key: string): string {
  if (key === 'reflect') return 'สะท้อนดาเมจ';
  if (key === 'other') return 'อื่น ๆ';
  if (key.startsWith('rx:')) return `ปฏิกิริยา ${rxName(key.slice(3))}`;
  if (key.startsWith('dot:')) {
    const src = key.slice(4);
    if (src === 'el_fire') return 'ป้ายไฟ (ต่อเนื่อง)';
    if (src === 'el_poison') return 'ป้ายพิษ (ต่อเนื่อง)';
    if (src.startsWith('el_')) return `${rxName(src.slice(3))} (ต่อเนื่อง)`;
    return `${skillNames().get(src) ?? src} (ต่อเนื่อง)`;
  }
  return skillNames().get(key) ?? key;
}

/** 1,234 / 12.3k / 1.23M */
function short(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`;
  return Math.round(n).toLocaleString('en-US');
}
function clock(sec: number): string {
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export class DmgMeterUI {
  private readonly win: HTMLElement;
  private readonly sum: HTMLElement;
  private readonly list: HTMLElement;
  private readonly tabs: Record<Range, HTMLButtonElement>;
  private range: Range = 'a';
  /** Whether the button was shown last time we looked (the /admin switches can change while playing). */
  private wasOk = false;

  constructor(private readonly g: Game) {
    try {
      if (localStorage.getItem(RANGE_KEY) === 'f') this.range = 'f';
    } catch { /* storage blocked: since reset */ }
    this.win = el('div', 'panel hidden');
    this.win.id = 'dmeter-win';
    const head = el('div', 'panel-head');
    const close = el('button', '', '✕');
    close.onclick = () => this.toggle(false);
    head.append(el('span', '', 'มิเตอร์ดาเมจ'), close);
    const bar = el('div', 'dm-bar');
    const tab = (r: Range, text: string): HTMLButtonElement => {
      const b = el('button', 'dm-tab', text);
      b.onclick = () => this.setRange(r);
      return b;
    };
    this.tabs = { a: tab('a', 'ตั้งแต่รีเซ็ต'), f: tab('f', 'การต่อสู้ล่าสุด') };
    const reset = el('button', 'dm-reset', '↺ รีเซ็ต');
    reset.title = 'ล้างตัวเลขทั้งหมด เริ่มนับใหม่';
    reset.onclick = () => this.g.backend.dmgMeter('reset');
    bar.append(this.tabs.a, this.tabs.f, reset);
    this.sum = el('div', 'dm-sum');
    this.list = el('div', 'dm-list');
    this.win.append(head, bar, this.sum, this.list);
    document.getElementById('hud')!.append(this.win);
    onMeterSnap(() => {
      if (this.open) this.render();
    });
    this.wasOk = meterOk();
    // The /admin card or switches changed: show / hide the menu button, close the window if it is no longer ours.
    setInterval(() => {
      const ok = meterOk();
      if (ok === this.wasOk) return;
      this.wasOk = ok;
      if (!ok && this.open) this.toggle(false);
      this.g.sysMenu.rebuild();
    }, 2000);
    this.setRange(this.range);
  }

  get open(): boolean {
    return !this.win.classList.contains('hidden');
  }

  toggle(force?: boolean): void {
    const show = (force ?? !this.open) && meterOk();
    if (show === this.open) return;
    this.win.classList.toggle('hidden', !show);
    setMeterWanted(show);
    this.g.backend.dmgMeter(show ? 'open' : 'close');
    if (show) this.render();
  }

  private setRange(r: Range): void {
    this.range = r;
    try {
      localStorage.setItem(RANGE_KEY, r);
    } catch { /* storage blocked */ }
    this.tabs.a.classList.toggle('on', r === 'a');
    this.tabs.f.classList.toggle('on', r === 'f');
    if (this.open) this.render();
  }

  private render(): void {
    const snap = meterSnap();
    const v: MeterView = snap ? snap[this.range] : { sec: 0, rows: [] };
    const total = v.rows.reduce((t, r) => t + r[1], 0);
    // A lone hit has no fight time yet: count it as one second.
    const sec = Math.max(1, v.sec);
    this.sum.replaceChildren(
      el('span', 'dm-total', `รวม ${total.toLocaleString('en-US')}`),
      el('span', '', `${short(total / sec)}/วิ`),
      el('span', 'dm-time', clock(v.sec)),
    );
    if (!v.rows.length) {
      this.list.replaceChildren(el('div', 'dm-empty', 'ยังไม่มีดาเมจ ลองตีมอนดู'));
      return;
    }
    this.list.replaceChildren(...v.rows.map(([key, dmg, hits, crits]) => {
      const pct = total > 0 ? (dmg / total) * 100 : 0;
      const row = el('div', key.startsWith('dot:') ? 'dm-row dot' : key.startsWith('rx:') ? 'dm-row rx' : 'dm-row');
      const fill = el('div', 'dm-fill');
      fill.style.width = `${pct.toFixed(1)}%`;
      const name = el('span', 'dm-name', meterRowName(key));
      const nums = el('span', 'dm-nums');
      nums.append(el('b', '', short(dmg)), el('span', '', `${pct.toFixed(0)}%`), el('span', '', `${short(dmg / sec)}/วิ`));
      const sub = el('div', 'dm-sub', `โดน ${hits.toLocaleString('en-US')} ครั้ง · คริ ${hits ? Math.round((crits / hits) * 100) : 0}%`);
      row.append(fill, name, nums, sub);
      return row;
    }));
  }
}
