// The quest tracker under the "online" line at the top left: every quest taken from The Seeker, how far
// along it is, and when it is ready to hand in. It folds away (remembered per browser); on a narrow
// portrait screen it starts folded, on any touch screen too while Balance.touchFit is on (owner 2026-11-29). Clicking a quest opens the map; its "นำทางไป" (📍) walks there and acts on arrival: the NPC's quest card, or Auto on the monsters (src/client/questWalk.ts),
// and a row per NPC with a quest to take says where to go (owner 2026-11-29, /admin switch Balance.questWalk).
import type { Game } from './Game';
import { playSound } from './audio/sfx';
import { currentBalance } from '../shared/balance';
import type { QuestSpot } from '../shared/questWalk';
import { powerOn } from '../shared/power';
import { myPower, zoneRecHtml } from './ui/powerHtml';
import { GROUP_NAME, groupOf, questEntries, questTicked } from './questRows';

const FOLD_KEY = 'multiverse-quest-tracker-folded';

/** Folded state the player chose, or null if they never chose. */
function savedFold(): boolean | null {
  try {
    const v = localStorage.getItem(FOLD_KEY);
    return v === null ? null : v === '1';
  } catch {
    return null;
  }
}

export class QuestTracker {
  private readonly box: HTMLElement;
  private readonly head: HTMLButtonElement;
  private readonly list: HTMLElement;
  /** The fold the player chose here (remembered), or null: then it follows the screen. */
  private chosen: boolean | null = savedFold();
  private drawn = '';
  /** Each row's state last update (null before the first), to hear a quest turning ready. */
  private lastStates: Map<string, string> | null = null;

  constructor(private readonly g: Game) {
    this.box = document.createElement('div');
    this.box.id = 'quest-tracker';
    this.box.className = 'hidden';
    this.head = document.createElement('button');
    this.head.className = 'qt-head';
    this.head.onclick = () => {
      this.chosen = !this.folded;
      try {
        localStorage.setItem(FOLD_KEY, this.chosen ? '1' : '0');
      } catch { /* private window: just not remembered */ }
      this.drawn = '';
      this.update();
    };
    this.list = document.createElement('div');
    this.list.className = 'qt-list';
    this.box.append(this.head, this.list);
    // Right under the online line, above the guest badge.
    document.getElementById('hud-online')!.after(this.box);
  }

  /** Folded: the player's choice, else folded on a narrow portrait screen or (touchFit) any touch screen. */
  private get folded(): boolean {
    if (this.chosen !== null) return this.chosen;
    if (currentBalance().touchFit && document.body.classList.contains('touch-ui')) return true;
    return matchMedia('(max-width: 700px) and (orientation: portrait)').matches;
  }

  update(): void {
    // Touch-screen fit (death screen, smaller tracker) is CSS under body.touch-fit (src/styles/touch.css).
    document.body.classList.toggle('touch-fit', currentBalance().touchFit);
    // Every quest in the three-to-four groups (src/client/questRows.ts); the ticks in the quest window pick what shows here.
    const walk = currentBalance().questWalk;
    const all = questEntries(this.g);
    const rows = all.filter((r) => questTicked(r.id));
    // A quest that just became ready to hand in (not the ones already ready when the game loaded).
    if (this.lastStates && all.some((r) => r.state === 'ready' && this.lastStates!.get(r.id) === 'going')) playSound('quest_done');
    this.lastStates = new Map(all.map((r) => [r.id, r.state]));
    // Power (owner 2026-11-30): the hunt map's recommended Power under its row, so the colour follows the player's Power.
    const have = powerOn() ? myPower(this.g.player).total : -1;
    const sig = JSON.stringify([this.folded, walk, have, rows.map((r) => [r.id, r.state, r.kills, r.goal, r.spot])]);
    if (sig === this.drawn) return;
    this.drawn = sig;
    this.box.classList.toggle('hidden', !rows.length);
    this.box.classList.toggle('folded', this.folded);
    const ready = rows.some((r) => r.state === 'ready');
    this.head.innerHTML = `<span class="qt-arrow">${this.folded ? '▸' : '▾'}</span> 📜 เควส (${rows.length})` +
      (this.folded && ready ? ' <span class="qt-ready-dot">?</span>' : '');
    this.head.title = this.folded ? 'กางรายการเควส' : 'พับรายการเควส';
    this.list.replaceChildren();
    if (this.folded) return;
    let lastGroup = -1;
    for (const r of rows) {
      const grp = groupOf(r.id);
      if (grp !== lastGroup) {
        lastGroup = grp;
        const h = document.createElement('div');
        h.className = 'qt-group';
        h.textContent = GROUP_NAME[grp];
        this.list.append(h);
      }
      const row = document.createElement('div');
      row.className = `qt-row ${r.state}`;
      const daily = groupOf(r.id) >= 2;
      row.title = daily ? 'คลิกเพื่อเปิดหน้าต่างเควสรายวัน' : 'คลิกเพื่อเปิดแผนที่';
      row.onclick = () => (daily ? this.g.dailyQuests.toggle(true) : this.g.hud.toggleMap(true));
      const name = document.createElement('div');
      name.className = 'qt-name';
      name.textContent = r.name;
      const goal = document.createElement('div');
      goal.className = 'qt-goal';
      goal.textContent = r.state === 'ready' && !r.id.startsWith('tut:') ? `ล่าครบแล้ว — กลับไปหา ${r.giver}` : r.goal;
      const bar = document.createElement('div');
      bar.className = 'qt-bar';
      const fill = document.createElement('div');
      fill.style.width = `${Math.min(100, (r.kills / r.max) * 100)}%`;
      bar.append(fill);
      if (walk && r.spot) {
        const spot = r.spot;
        const pin = document.createElement('button');
        pin.className = 'qt-pin';
        pin.textContent = '📍 นำทางไป';
        pin.title = spot.npc ? 'เดินไปหา NPC แล้วเปิดหน้าต่างเควสทันที' : 'เดินไปจุดล่ามอนแล้วเปิด Auto ทันที';
        pin.onclick = (e) => {
          e.stopPropagation(); // not the row's map
          this.g.questWalk.start(spot, undefined, true);
        };
        name.prepend(pin); // in front of the quest's name (owner 2026-12-11)
      }
      row.append(name, goal);
      const pw = r.spot && have >= 0 ? zoneRecHtml(r.spot.zone, have) : '';
      if (pw) {
        const tag = document.createElement('div');
        tag.className = 'qt-power';
        tag.innerHTML = pw;
        row.append(tag);
      }
      if (r.max > 0) row.append(bar);
      this.list.append(row);
    }
  }
}
