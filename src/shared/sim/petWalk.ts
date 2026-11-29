// The worn pet's walk to drops (owner 2026-11-29, docs/systems/pet-loot.md). Kept on the Player, never saved; the server's
// Sim moves it (sim/petLoot.ts), the browser only gets `goal` (PlayerSnap.pg) and walks its drawn pet there itself.

/** A drop the pet failed to fetch: `n` failed tries so far, skipped until sim time `until` (Infinity = for good). */
export interface PetFail { n: number; until: number }

export interface PetWalk {
  /** Where the pet is (server). Beside the player (= on its spot) while it rests at home. */
  x: number;
  z: number;
  /** 'home' = with the player · 'go' = walking to drop `lootId` · 'rest' = standing where it got (a pickup or a failed
   * try) for `interval` s · 'back' = walking back to the player. */
  state: 'home' | 'go' | 'rest' | 'back';
  /** The drop it walks to ('go'), and where it walks or stands ('go' / 'rest': what the snapshot sends as `pg`, the only
   * part the browser's copy has). Null at home or on the way back (the browser's pet then follows the player again). */
  lootId: number;
  goal: [number, number] | null;
  /** Seconds this walk has taken, and the most it may (more = a failed try). */
  tripT: number;
  tripMax: number;
  /** Stuck check: the nearest it got to the drop so far, and seconds since it last got 0.2 m nearer. */
  best: number;
  stuckT: number;
  /** Failed tries per drop id. */
  fails: Map<number, PetFail>;
  /** Browser only: where the server's pet just picked a drop up (fx 'petLoot'); the drawn pet jumps there once, so it
   * never drifts from the server's over a chain of drops. */
  snap?: [number, number];
}

export function newPetWalk(): PetWalk {
  return { x: 0, z: 0, state: 'home', lootId: 0, goal: null, tripT: 0, tripMax: 0, best: Infinity, stuckT: 0, fails: new Map() };
}
