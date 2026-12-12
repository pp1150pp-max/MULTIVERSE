// Every quest the player can be doing right now, as rows for the quest tracker (top left) and the quest window
// (src/client/dailyQuests.ts): both draw the same list, and a tick per quest in the window hides it from the tracker
// (owner 2026-12-11). Groups: 0 main (key + gear hunts), 1 side (tutorial steps, quests to take), 2 daily, 3 weekly.
import type { Game } from './Game';
import { QUEST_KILLS, STONE_NAME } from '../shared/data/stones';
import { questRows } from '../shared/quests';
import { GEAR_PART_NAME, gearKills, gearRows } from '../shared/gearQuests';
import { TUT_STEP_NAME, TUT_TASK_NAME, TUT_TASKS, tutRows } from '../shared/tutorial';
import { npcLook } from '../shared/data/npcs';
import { floorOf, FLOOR_HUBS } from '../shared/data/zones';
import { currentBalance } from '../shared/balance';
import { questOffers, tutSpot } from './questOffers';
import type { QuestSpot } from '../shared/questWalk';

export interface QRow {
  id: string;
  name: string;
  goal: string;
  state: string;
  kills: number;
  max: number;
  giver: string;
  spot: QuestSpot | null;
  /** 0 main, 1 side, 2 daily, 3 weekly. */
  group: number;
  /** The picture on its paper note on the quest board (dailyQuests.ts, papercraft UI): a daily/weekly task kind, or key / gear / tut / offer. */
  pic: string;
}

export const GROUP_NAME = ['เควสหลัก', 'เควสรอง', 'เควสรายวัน', 'เควสรายสัปดาห์'];

/** Which group a row id belongs to. */
export const groupOf = (id: string): number => (id.startsWith('dq:') ? 2 : id.startsWith('wq:') ? 3 : id.startsWith('tut:') || id.startsWith('offer:') ? 1 : 0);

/** Who takes a hunt back: floor 1 The Seeker, floor 2 the harbour's navigator. */
const giverOf = (map: Parameters<typeof floorOf>[0]): string => npcLook('seeker', floorOf(map) === 2 ? 'harbor' : undefined).name;

/** Where a hunt is done: its map while going, its giver (floor 1 The Seeker, floor 2 the harbour's) once ready. */
const huntOrGiver = (map: Parameters<typeof floorOf>[0], state: string): QuestSpot =>
  state === 'ready' ? { zone: FLOOR_HUBS[floorOf(map)] ?? FLOOR_HUBS[1], npc: 'seeker' } : { zone: map.id };

/** All quests going, ready to hand in, or waiting to be taken, in group order (nothing hidden here). */
export function questEntries(g: Game): QRow[] {
  const hunt = (map: { nameTh: string }, _state: string, kills: number) => `ล่ามอนสเตอร์ใน${map.nameTh} ${kills}`;
  const rows: QRow[] = [
    ...tutRows(g.player.tut, g.player.name).map((r) => {
      const left = TUT_TASKS[r.step].filter((k) => !r.got.includes(k));
      const goal = r.state === 'ready' ? `ครบแล้ว — กลับไปหา${npcLook(r.npc, g.backend.zone.town).name}` : `ยังเหลือ: ${left.map((k) => TUT_TASK_NAME[k]).join(' · ')}`;
      return { id: `tut:${r.step}`, name: `สอนระบบ · ${TUT_STEP_NAME[r.step]}`, goal, state: r.state as string, kills: r.got.length, max: TUT_TASKS[r.step].length, giver: '', spot: tutSpot(g, r.npc) as QuestSpot | null, group: 1, pic: 'tut' };
    }),
    ...questRows(g.player).map((r) => ({ id: r.boss, name: STONE_NAME[r.key], goal: `${hunt(r.map, r.state, r.kills)}/${QUEST_KILLS}`, state: r.state as string, kills: r.kills, max: QUEST_KILLS, giver: giverOf(r.map), spot: huntOrGiver(r.map, r.state) as QuestSpot | null, group: 0, pic: 'key' })),
    ...gearRows(g.player).map((r) => ({ id: r.id, name: `${GEAR_PART_NAME[r.part]} · ${r.map.nameTh}`, goal: `${hunt(r.map, r.state, r.kills)}/${gearKills(r.map)}`, state: r.state as string, kills: r.kills, max: gearKills(r.map), giver: giverOf(r.map), spot: huntOrGiver(r.map, r.state) as QuestSpot | null, group: 0, pic: 'gear' })),
    // The day's and the week's quests still to do (src/client/dailyQuests.ts); a finished one pays itself and drops out.
    ...g.dailyQuests.trackerRows().map((r) => ({ ...r, spot: null as QuestSpot | null, group: groupOf(r.id) })),
  ].filter((r) => r.state === 'going' || r.state === 'ready');
  // NPCs with a quest to take now (the ! over their heads), after the quests under way.
  if (currentBalance().questWalk) rows.push(...questOffers(g).map((o) => ({ id: `offer:${o.id}`, name: `เควส · ${o.npcName}`, goal: o.goal, state: 'offer', kills: 0, max: 0, giver: '', spot: o.spot as QuestSpot | null, group: 1, pic: 'offer' })));
  // Stable sort keeps each group's own order.
  return rows.sort((a, b) => a.group - b.group);
}

// ------------------------------------------------------------ which quests the tracker shows

const HIDE_KEY = 'multiverse-quest-tick';

/** The player's ticks by quest id (true = shown in the tracker). */
function load(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(HIDE_KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/** Ticked = shown in the quest tracker. Not chosen yet: everything shows, except the weekly quests (owner 2026-12-11). */
export function questTicked(id: string): boolean {
  return load()[id] ?? groupOf(id) !== 3;
}

export function setQuestTick(id: string, on: boolean): void {
  const all = load();
  all[id] = on;
  try {
    localStorage.setItem(HIDE_KEY, JSON.stringify(all));
  } catch { /* private window: just not remembered */ }
}
