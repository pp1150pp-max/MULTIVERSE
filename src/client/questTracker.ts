// The quest tracker under the "online" line at the top left: every quest taken from The Seeker, how far
// along it is, and when it is ready to hand in. It folds away (remembered per browser); on a narrow
// portrait screen it starts folded, on any touch screen too while Balance.touchFit is on (owner 2026-11-29). Clicking a quest opens the map; its "นำทางไป" (📍) walks there and acts on arrival: the NPC's quest card, or Auto on the monsters (src/client/questWalk.ts),
// and a row per NPC with a quest to take says where to go (owner 2026-11-29, /admin switch Balance.questWalk).
import type { Game } from './Game';
import { playSound } from './audio/sfx';
import { QUEST_KILLS, STONE_NAME } from '../shared/data/stones';
import { questRows } from '../shared/quests';
import { GEAR_PART_NAME, gearKills, gearRows } from '../shared/gearQuests';
import { TUT_STEP_NAME, TUT_TASK_NAME, TUT_TASKS, tutRows } from '../shared/tutorial';
import { npcLook } from '../shared/data/npcs';
import { floorOf, FLOOR_HUBS } from '../shared/data/zones';
import { currentBalance } from '../shared/balance';
import { questOffers, tutSpot } from './questOffers';
import type { QuestSpot } from '../shared/questWalk';
import { powerOn } from '../shared/power';
import { myPower, zoneRecHtml } from './ui/powerHtml';

/** Who takes a hunt back: floor 1 The Seeker, floor 2 the harbour's navigator. */
const giverOf = (map: Parameters<typeof floorOf>[0]): string => npcLook('seeker', floorOf(map) === 2 ? 'harbor' : undefined).name;

/** Where a hunt is done: its map while going, its giver (floor 1 The Seeker, floor 2 the harbour's) once ready. */
const huntOrGiver = (map: Parameters<typeof floorOf>[0], state: string): QuestSpot =>
  state === 'ready' ? { zone: FLOOR_HUBS[floorOf(map)] ?? FLOOR_HUBS[1], npc: 'seeker' } : { zone: map.id };

/** The tracker's groups, in order: main quests, side quests (tutorial steps and quests to take), daily quests. */
const GROUP_NAME = ['เควสหลัก', 'เควสรอง', 'เควสรายวัน'];
const groupOf = (id: string): number => (id.startsWith('dq:') ? 2 : id.startsWith('tut:') || id.startsWith('offer:') ? 1 : 0);

const FOLD_KEY ='multiverse-quest-tracker-folded';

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
    // Tutorial step, key quests then gear quests, each as a name, the goal, how far along and how far to go.
    // (A ready hunt says "go back to The Seeker" instead, below.)
    const hunt = (map: { nameTh: string }, _state: string, kills: number) => `ล่ามอนสเตอร์ใน${map.nameTh} ${kills}`;
    const rows = [
      ...tutRows(this.g.player.tut, this.g.player.name).map((r) => {
        const left = TUT_TASKS[r.step].filter((k) => !r.got.includes(k));
        const goal = r.state === 'ready' ? `ครบแล้ว — กลับไปหา${npcLook(r.npc, this.g.backend.zone.town).name}` : `ยังเหลือ: ${left.map((k) => TUT_TASK_NAME[k]).join(' · ')}`;
        return { id: `tut:${r.step}`, name: `สอนระบบ · ${TUT_STEP_NAME[r.step]}`, goal, state: r.state as string, kills: r.got.length, max: TUT_TASKS[r.step].length, giver: '', spot: tutSpot(this.g, r.npc) as QuestSpot | null };
      }),
      ...questRows(this.g.player).map((r) => ({ id: r.boss, name: STONE_NAME[r.key], goal: `${hunt(r.map, r.state, r.kills)}/${QUEST_KILLS}`, state: r.state as string, kills: r.kills, max: QUEST_KILLS, giver: giverOf(r.map), spot: huntOrGiver(r.map, r.state) })),
      ...gearRows(this.g.player).map((r) => ({ id: r.id, name: `${GEAR_PART_NAME[r.part]} · ${r.map.nameTh}`, goal: `${hunt(r.map, r.state, r.kills)}/${gearKills(r.map)}`, state: r.state as string, kills: r.kills, max: gearKills(r.map), giver: giverOf(r.map), spot: huntOrGiver(r.map, r.state) })),
      // The day's quests still to do (src/client/dailyQuests.ts); a finished one pays itself and drops out.
      ...this.g.dailyQuests.trackerRows().map((r) => ({ ...r, spot: null as QuestSpot | null })),
    ].filter((r) => r.state === 'going' || r.state === 'ready');
    // NPCs with a quest to take now (the ! over their heads), after the quests under way.
    const walk = currentBalance().questWalk;
    if (walk) rows.push(...questOffers(this.g).map((o) => ({ id: `offer:${o.id}`, name: `เควส · ${o.npcName}`, goal: o.goal, state: 'offer', kills: 0, max: 0, giver: '', spot: o.spot as QuestSpot | null })));
    // Three groups (owner 2026-12-11): main (key + gear hunts), side (tutorial, quests to take), daily. Stable sort keeps each group's order.
    rows.sort((a, b) => groupOf(a.id) - groupOf(b.id));
    // A quest that just became ready to hand in (not the ones already ready when the game loaded).
    if (this.lastStates && rows.some((r) => r.state === 'ready' && this.lastStates!.get(r.id) === 'going')) playSound('quest_done');
    this.lastStates = new Map(rows.map((r) => [r.id, r.state]));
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
      const daily = r.id.startsWith('dq:');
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
