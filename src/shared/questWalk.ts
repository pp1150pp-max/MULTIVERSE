// Walking to where a quest is done (owner 2026-11-29, docs/systems/world-and-ui.md "เดินไปจุดเควส"): the 📍 on a
// quest tracker row. Pure rules, so a test can check them: which way to head from the zone you stand in. The
// browser does the walking with Game.walkTo, one leg per map, and carries on after each portal.
import { floorOf, FLOOR_HUBS, HUB_ID, ZONES, type SpawnArea, type ZoneDef } from './data/zones';
import { portalLock } from './floors';
import { currentBalance, packCount, type Balance } from './balance';
import type { NpcId } from './data/npcs';

/**
 * Where a quest is done: an NPC in a zone, or (no npc) the monsters of a zone. `at` = a point in that zone instead
 * (the full map's whole-floor tab walks to a map's town or way in, owner 2026-11-29).
 */
export interface QuestSpot { zone: string; npc?: NpcId; at?: { x: number; z: number } }

/**
 * The next leg from here:
 * - portal: walk into it (`last` = stop once through: the way to another floor ends there, owner's pick)
 * - npc: walk up beside this NPC here and stop
 * - hunt: walk to the nearest monster spot here and stop
 * - point: walk to this point here (QuestSpot.at) and stop
 * - stop: no way from here (a boss room, a shut portal), with why
 */
export type QuestLeg =
  | { t: 'portal'; x: number; z: number; to: string; last: boolean }
  | { t: 'npc'; npc: NpcId }
  | { t: 'hunt' }
  | { t: 'point'; x: number; z: number }
  | { t: 'stop'; msg: string };

/** What the way reads from a player (Player has it). */
export interface WalkHolder { level: number; unlocks: readonly string[] }

type Rules = Pick<Balance, 'floorGateOpen' | 'floorGateQuest'>;

/** Whether this player can walk through this portal now (as Sim.checkPortals lets them). */
function open(pt: ZoneDef['portals'][number], p: WalkHolder, b: Rules): boolean {
  return !!ZONES[pt.to] && p.level >= pt.minLevel && !portalLock(p.unlocks, pt.requires, b);
}

/** The first portal on the shortest way (portal count) from `from` to `to`, staying on `from`'s floor. Null = none. */
function firstPortal(from: ZoneDef, to: string, p: WalkHolder, b: Rules): ZoneDef['portals'][number] | null {
  const floor = floorOf(from);
  const seen = new Set([from.id]);
  let wave: { zone: ZoneDef; first: ZoneDef['portals'][number] | null }[] = [{ zone: from, first: null }];
  while (wave.length) {
    const next: typeof wave = [];
    for (const w of wave) {
      for (const pt of w.zone.portals) {
        const dest = ZONES[pt.to];
        if (!dest || seen.has(dest.id) || floorOf(dest) !== floor || !open(pt, p, b)) continue;
        const first = w.first ?? pt;
        if (dest.id === to) return first;
        seen.add(dest.id);
        next.push({ zone: dest, first });
      }
    }
    wave = next;
  }
  return null;
}

const NO_WAY = 'ไปจุดเควสจากที่นี่ไม่ได้';
/** The way up from floor 1 shut for everyone (/admin "เปิดทางขึ้นชั้น 2" off). */
export const FLOOR2_SHUT = 'ทางขึ้นชั้น 2 ปิดอยู่ชั่วคราว';

/** The next leg toward `spot` for this player standing in `here`. */
export function questLeg(here: ZoneDef, spot: QuestSpot, p: WalkHolder, b: Rules = currentBalance()): QuestLeg {
  if (here.id === spot.zone) return spot.at ? { t: 'point', x: spot.at.x, z: spot.at.z } : spot.npc ? { t: 'npc', npc: spot.npc } : { t: 'hunt' };
  const target = ZONES[spot.zone];
  if (!target) return { t: 'stop', msg: NO_WAY };
  const leg = (to: string, last: boolean): QuestLeg => {
    if (here.id === to) return { t: 'stop', msg: NO_WAY };
    const pt = firstPortal(here, to, p, b);
    return pt ? { t: 'portal', x: pt.x, z: pt.z, to: pt.to, last: last && pt.to === to } : { t: 'stop', msg: NO_WAY };
  };
  const floor = floorOf(here);
  const want = floorOf(target);
  if (want === floor) return leg(spot.zone, false);
  // Another floor (owner: walk to the navigator / the way down, then stop).
  if (want > floor) {
    // Up from floor 1: the navigator of the dimensions in nexus_city takes you (his talk window, not a portal). The way shut
    // for everyone (/admin floorGateOpen): say so rather than walk to a window that only says the same.
    if (floor === 1 && !b.floorGateOpen) return { t: 'stop', msg: FLOOR2_SHUT };
    if (here.id === HUB_ID) return { t: 'npc', npc: 'navigator' };
    return floor === 1 ? leg(HUB_ID, false) : { t: 'stop', msg: NO_WAY };
  }
  // Down: the portal out of this floor's town to the floor below (the harbour's lighthouse gate).
  const town = ZONES[FLOOR_HUBS[floor]];
  const down = town?.portals.find((pt) => ZONES[pt.to] && floorOf(ZONES[pt.to]) < floor && open(pt, p, b));
  if (!town || !down) return { t: 'stop', msg: NO_WAY };
  if (here.id === town.id) return { t: 'portal', x: down.x, z: down.z, to: down.to, last: true };
  return leg(town.id, false);
}

/** The monster spots of a zone that spawn now (/admin can switch farm spots off: Balance.farmSpots, as Sim.wanted reads it). */
export function huntSpots(zone: ZoneDef, b: Balance = currentBalance()): SpawnArea[] {
  return zone.spawns.filter((s, i) => packCount(zone.id, s.count, i, b, s.radius === 0) > 0);
}
