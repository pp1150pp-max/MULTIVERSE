// "Go take a quest" rows of the quest tracker (owner 2026-11-29): one per NPC that has a quest to give this
// character now, the same ! as over their heads (floating.ts): The Seeker of each floor (key and gear quests),
// the NPC of the next tutorial step, and the navigator's way to floor 2. Each knows where its NPC stands.
import type { Game } from './Game';
import { questRows } from '../shared/quests';
import { gearRows } from '../shared/gearQuests';
import { tutRows, TUT_STEP_NAME } from '../shared/tutorial';
import { navState } from '../shared/floorGate';
import { floorUnlock, portalLock } from '../shared/floors';
import { currentBalance } from '../shared/balance';
import { npcLook, type NpcId } from '../shared/data/npcs';
import { floorOf, FLOOR_HUBS, HUB_ID, isHub } from '../shared/data/zones';
import type { QuestSpot } from '../shared/questWalk';

export interface QuestOffer { id: string; npcName: string; goal: string; spot: QuestSpot }

/** Where a tutorial NPC is: in the town you stand in if it is there, else nexus_city's. */
export function tutSpot(g: Game, npc: NpcId): QuestSpot {
  const here = g.backend.zone;
  return { zone: isHub(here) && g.backend.terrain.npcPos[npc] ? here.id : HUB_ID, npc };
}

export function questOffers(g: Game): QuestOffer[] {
  const p = g.player;
  const b = currentBalance();
  const out: QuestOffer[] = [];
  const rows = [...questRows(p), ...gearRows(p)].filter((r) => r.state === 'offer');
  for (const [floor, town] of Object.entries(FLOOR_HUBS)) {
    const f = Number(floor);
    // A floor whose way up is still shut for this player: its quest giver is out of reach.
    if (f > 1 && portalLock(p.unlocks, floorUnlock(f), b)) continue;
    const n = rows.filter((r) => floorOf(r.map) === f).length;
    if (n) out.push({ id: `seeker:${f}`, npcName: npcLook('seeker', f === 2 ? 'harbor' : undefined).name, goal: `มีเควสใหม่ให้รับ ${n} เควส`, spot: { zone: town, npc: 'seeker' } });
  }
  for (const r of tutRows(p.tut, p.name)) {
    if (r.state !== 'offer') continue;
    const spot = tutSpot(g, r.npc);
    out.push({ id: `tut:${r.step}`, npcName: npcLook(r.npc, spot.zone === HUB_ID ? undefined : g.backend.zone.town).name, goal: `เควสสอนระบบ: ${TUT_STEP_NAME[r.step]}`, spot });
  }
  // The way up (owner 2026-11-30): The Seeker in nexus_city, his "ไปมิติอื่น".
  if (navState(p, b) === 'offer') out.push({ id: 'navigator', npcName: npcLook('seeker').name, goal: 'ภารกิจ: ทางสู่ทะเลเมฆ (ไปมิติอื่น)', spot: { zone: HUB_ID, npc: 'seeker' } });
  return out;
}
