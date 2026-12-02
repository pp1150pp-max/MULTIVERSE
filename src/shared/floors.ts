// Floors of the world and the way between them (docs/plans/FLOOR2_PLAN.md 4.2, 4.3).
// Pure rules shared by the Sim (portals) and the server (where a login lands).
import { currentBalance, type Balance } from './balance';
import { FLOOR_HUBS, floorOf, hubOf, ZONE_HUB, zoneById, type ZoneDef } from './data/zones';
import { navState, type FloorGateRules } from './floorGate';

/** The unlock (Player.unlocks) that opens the way up to this floor: set by The Seeker's quest. */
export function floorUnlock(floor: number): string {
  return `floor${floor}`;
}

/** A saved unlock list, cleaned: strings only, no repeats. Missing or broken = none. */
export function cleanUnlocks(v: unknown): string[] {
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : [];
}

/**
 * Why a portal that needs `requires` stays shut for this player, or null when it lets them through.
 * Two /admin switches (owner 2026-11-19): floorGateOpen off = shut to everyone; floorGateQuest off = no
 * unlock needed (the portal's minLevel still holds, checked by the caller).
 */
export function portalLock(
  unlocks: readonly string[],
  requires: string | undefined,
  b: Pick<Balance, 'floorGateOpen' | 'floorGateQuest'> = currentBalance(),
): 'closed' | 'quest' | null {
  if (!requires) return null;
  if (!b.floorGateOpen) return 'closed';
  if (b.floorGateQuest && !unlocks.includes(requires)) return 'quest';
  return null;
}

/**
 * Where a fresh login lands (owner 2026-11-19, plan 12.3): the town of the floor the character logged
 * out on, or floor 1's when the way up to that floor is shut for them now.
 */
export function loginHub(
  data: { zone?: string; unlocks?: unknown },
  b: Pick<Balance, 'floorGateOpen' | 'floorGateQuest'> = currentBalance(),
): ZoneDef {
  const hub = hubOf(zoneById(data.zone));
  const floor = floorOf(hub);
  if (floor > 1 && portalLock(cleanUnlocks(data.unlocks), floorUnlock(floor), b)) return ZONE_HUB;
  return hub;
}

/** Where a character stands with one floor in the warp gate's window (and The Seeker's "ไปมิติอื่น"). */
export type FloorAccessState =
  /** They are on this floor now. */
  | 'here'
  /** They may go. */
  | 'go'
  /** Not yet: level or the boss missing (`reason` says what). */
  | 'locked'
  /** Ready, but The Seeker's quest opens the way the first time. */
  | 'quest'
  /** The way up is shut for everyone (/admin floorGateOpen off). */
  | 'closed'
  /** No way to that floor exists yet. */
  | 'soon';

/**
 * One place for whether a character may travel to a floor's town (owner 2026-12-01): the warp gate's window, The Seeker's
 * list and the server's checks all read this. Floor 2 follows The Seeker's rules (navState); floor 1 is always open; a
 * floor with no rule yet stays shut. `reason` is the Thai line shown beside a floor that can't be reached.
 */
export function floorAccess(
  p: { level: number; bossKills: readonly string[]; unlocks: readonly string[] },
  floor: number,
  here: number,
  b: FloorGateRules = currentBalance(),
): { state: FloorAccessState; reason: string } {
  if (floor === here) return { state: 'here', reason: 'อยู่ที่นี่' };
  if (!FLOOR_HUBS[floor]) return { state: 'soon', reason: 'ยังไม่เปิด' };
  if (floor === 1) return { state: 'go', reason: '' };
  if (floor !== 2) return { state: 'soon', reason: 'ยังไม่เปิด' };
  const nav = navState(p, b);
  const c = b.floorGate;
  if (nav === 'locked') return { state: 'locked', reason: `ต้อง Lv.${c.minLevel}${c.needBoss && b.floorGateQuest ? ' และปราบหัวใจภูเขาไฟ' : ''}` };
  if (nav === 'closed') return { state: 'closed', reason: 'ปิดอยู่ชั่วคราว' };
  if (nav === 'offer') return { state: 'quest', reason: 'คุยกับ The Seeker ที่เมืองกลางก่อน' };
  return { state: 'go', reason: '' };
}

/** The floors the warp gate lists, lowest first: every floor with a town, less the ones /admin hides. */
export function warpFloors(hide: readonly number[] = currentBalance().warpGate.hide): number[] {
  return Object.keys(FLOOR_HUBS).map(Number).filter((f) => !hide.includes(f)).sort((a, b) => a - b);
}
