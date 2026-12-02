// The warp gate's floor-select window (src/shared/warpGate.ts, owner 2026-12-01): one row per floor the gate lists, the ones
// this character can't reach yet greyed with the reason (floorAccess, the same rule The Seeker and the server use).
// Choosing a floor asks the server (Sim.warpTravel), which checks it all again.
import { currentBalance } from '../shared/balance';
import { FLOOR_HUBS, ZONES } from '../shared/data/zones';
import { floorAccess, warpFloors } from '../shared/floors';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** One picture per floor's town (tools/cut_warp_gate.cjs writes floor_<n>.webp; CODEX_WARP_GATE.md items 3–4). */
const FLOOR_PICS = '/assets/sprites/paper/ui/warp/';

interface Who { level: number; bossKills: readonly string[]; unlocks: readonly string[] }

export class WarpGateWin {
  private readonly win: HTMLElement;
  /** What the rows were drawn from, so the window redraws only when something they show changes. */
  private drawn = '';

  constructor(private readonly go: (floor: number) => void) {
    this.win = el('div', 'panel hidden');
    this.win.id = 'warp-win';
    document.getElementById('hud')!.append(this.win);
  }

  get open(): boolean {
    return !this.win.classList.contains('hidden');
  }

  show(p: Who, here: number): void {
    this.drawn = '';
    this.win.classList.remove('hidden');
    this.update(p, here);
  }

  close(): void {
    this.win.classList.add('hidden');
  }

  /** Called every frame while open: redraws when the player's level, unlocks or the /admin settings change. */
  update(p: Who, here: number): void {
    if (!this.open) return;
    const b = currentBalance();
    const rows = warpFloors(b.warpGate.hide).map((f) => ({ f, ...floorAccess(p, f, here, b) }));
    const key = `${b.warpGate.on}|${here}|${rows.map((r) => `${r.f}:${r.state}:${r.reason}`).join(',')}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const shut = el('button', 'ww-close', '✕');
    shut.onclick = () => this.close();
    const list = el('div', 'ww-list');
    if (!b.warpGate.on) list.append(el('div', 'ww-off', 'ประตูวาร์ปปิดอยู่ชั่วคราว'));
    else {
      for (const r of rows) {
        const row = el('button', `ww-row ww-${r.state}`);
        const hub = ZONES[FLOOR_HUBS[r.f]];
        // The town's picture fills the card (a floor added later without a picture gets the plain card).
        row.style.backgroundImage = `linear-gradient(to top, rgba(30,18,8,0.88) 0%, rgba(30,18,8,0.15) 55%), url(${FLOOR_PICS}floor_${r.f}.webp)`;
        const info = el('span', 'ww-info');
        info.append(el('span', 'ww-floor', `ชั้น ${r.f}`), el('span', 'ww-name', hub?.nameTh ?? ''), el('span', 'ww-note', r.state === 'go' ? 'วาร์ป ➜' : r.reason));
        row.append(info);
        row.disabled = r.state !== 'go';
        if (r.state === 'go') row.onclick = () => {
          this.close();
          this.go(r.f);
        };
        list.append(row);
      }
    }
    this.win.replaceChildren(shut, el('div', 'ww-title', '🌀 ประตูวาร์ป'), el('div', 'ww-sub', 'เลือกชั้นที่จะไป'), list);
  }
}
