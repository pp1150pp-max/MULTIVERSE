// The full map's "whole floor" tab (owner 2026-11-29, docs/systems/world-and-ui.md "แผนที่ทั้งชั้น"): one painted
// picture per floor (art_templates/floor_maps/raw, prompt in CODEX_FLOOR_MAPS.md) with each map's island at a fixed
// spot, and whether this player may walk to a map from where they stand. The walking itself is the quest walk
// (src/shared/questWalk.ts), so the way it picks and the portals it skips are the same.
import { HARBOR_ID } from './data/harbor';
import { floorOf, FLOOR_HUBS, ZONES, ZONE_1, ZONE_2, ZONE_3, ZONE_4, ZONE_BEACH, ZONE_COVE, ZONE_GRAVE, ZONE_HUB, ZONE_MAELSTROM, type ZoneDef } from './data/zones';
import { portalLock } from './floors';
import { questLeg, type WalkHolder } from './questWalk';
import { currentBalance, type Balance } from './balance';
import { navState } from './floorGate';

/** A map's island on its floor's picture: centre and hit radius, as fractions of the picture's side. */
export interface FloorSpot { zone: string; x: number; y: number; r: number }

/** The islands of each floor's picture, town first (the picture puts the four lands where their portals point). */
export const FLOOR_SPOTS: Record<number, FloorSpot[]> = {
  1: [
    { zone: ZONE_HUB.id, x: 0.5, y: 0.5, r: 0.13 },
    { zone: ZONE_1.id, x: 0.5, y: 0.18, r: 0.14 },
    { zone: ZONE_2.id, x: 0.82, y: 0.5, r: 0.14 },
    { zone: ZONE_3.id, x: 0.5, y: 0.82, r: 0.14 },
    { zone: ZONE_4.id, x: 0.18, y: 0.5, r: 0.14 },
  ],
  2: [
    { zone: HARBOR_ID, x: 0.5, y: 0.5, r: 0.14 },
    { zone: ZONE_BEACH.id, x: 0.5, y: 0.16, r: 0.14 },
    { zone: ZONE_COVE.id, x: 0.84, y: 0.5, r: 0.14 },
    { zone: ZONE_MAELSTROM.id, x: 0.5, y: 0.84, r: 0.14 },
    { zone: ZONE_GRAVE.id, x: 0.16, y: 0.5, r: 0.14 },
  ],
};

/** The floors that have a picture, lowest first. */
export const MAP_FLOORS = Object.keys(FLOOR_SPOTS).map(Number).sort((a, b) => a - b);

type Rules = Pick<Balance, 'floorGateOpen' | 'floorGateQuest' | 'floorGate'>;
/** What the lock reads from a player (Player has it). */
export type FloorWalker = WalkHolder & { bossKills: readonly string[] };

/**
 * Whether this player standing in `here` can walk toward map `to` from the whole-floor tab: null = yes (or already
 * there), otherwise the short reason shown on the greyed island. A map on another floor (owner's pick 2026-11-29)
 * is walkable as far as the way between floors: up = to the navigator in nexus_city while he is there for this
 * player (Game.shownNpcs) and the way is open; down = to the harbour's way back. The player goes through themselves.
 */
export function floorWalkLock(here: ZoneDef, to: string, p: FloorWalker, b: Rules = currentBalance()): string | null {
  if (here.id === to) return null;
  const dest = ZONES[to];
  if (!dest) return 'ยังไม่เปิด';
  if (floorOf(dest) > floorOf(here)) {
    const nav = navState(p, b);
    if (nav === 'closed') return 'ยังไม่เปิด';
    if (nav === 'locked') return p.level < b.floorGate.minLevel ? `ต้อง Lv.${b.floorGate.minLevel}` : 'ต้องปราบบอสก่อน';
  }
  if (questLeg(here, { zone: to, at: dest.start }, p, b).t !== 'stop') return null;
  if (floorOf(dest) !== floorOf(here)) return 'ไปจากที่นี่ไม่ได้';
  // No way: say why from the portals that lead there (the town's door to it, as a rule).
  for (const z of Object.values(ZONES)) {
    if (floorOf(z) !== floorOf(dest)) continue;
    for (const pt of z.portals) {
      if (pt.to !== to) continue;
      if (p.level < pt.minLevel) return `ต้อง Lv.${pt.minLevel}`;
      const lock = portalLock(p.unlocks, pt.requires, b);
      if (lock === 'quest') return 'ต้องทำเควสก่อน';
      if (lock === 'closed') return 'ยังไม่เปิด';
    }
  }
  return 'ไปจากที่นี่ไม่ได้';
}

/** Where a walk to `to` ends: its town square or its way in (ZoneDef.start). */
export function floorWalkSpot(to: string): { zone: string; at: { x: number; z: number } } | null {
  const dest = ZONES[to];
  return dest ? { zone: to, at: { ...dest.start } } : null;
}

/** The map a boss room belongs to (its field) for the "you are here" mark; any other zone is itself. */
export function floorHome(here: ZoneDef): string {
  return here.roomOf ?? here.id;
}

/** The town of a floor, for the tab's title. */
export function floorTown(floor: number): ZoneDef | undefined {
  return ZONES[FLOOR_HUBS[floor]];
}
