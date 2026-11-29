// Pets pick up loot (owner 2026-11-27, docs/systems/pet-loot.md). A player wearing a pet cosmetic that may collect
// (BalanceConfig.petLoot, /admin) has its pet walk to drops and fetch them (owner 2026-11-29):
// - Auto on: anything Auto itself may take (autoMayTake: the Auto circle around its anchor, the 10 s priority, the loot
//   filter, the "others' loot" option, the player's Auto looting switch, a full bag = skipped);
// - Auto off: drops whose loot owner is this player (the monsters it got the loot of), within `handRadius` of the player,
//   following the loot filter and the bag; party drops of other members are not taken.
// The pet walks (at `speed`, pushed off walls like a player) to the drop nearest to it, picks it up on getting there,
// rests `interval` s and goes on to the next one; with nothing left it walks back to the player. A failed try = not there
// in time / stuck / there but couldn't take it; after `tries` of them that drop is skipped `skipSec` s (0 = for good).
// Too far away (from the player by hand, past the Auto circle with Auto on), dead, or no pet = straight back home, no try lost.
// The Sim decides it all; the browser only gets the pet's goal (PlayerSnap.pg) and draws the walk and the drop flying to
// the player (fx 'petLoot').
import type { Sim } from './Sim';
import type { Player } from './Player';
import { LOOT_POP_TIME, type Loot } from './Loot';
import { autoMayTake, autoRadius } from './autoplay';
import { currentBalance } from '../balance';
import { petCollects } from '../petLootTuning';
import type { PetWalk } from './petWalk';

/** A drop must have landed (and sat a moment, as for walking over it) before a pet takes it. */
const PET_MIN_AGE = LOOT_POP_TIME + 0.15;
/** The pet's size against walls. */
const PET_RADIUS = 0.25;
/** Close enough to a drop to pick it up. */
export const PET_REACH = 0.6;
/** Back with the player within this. */
const PET_HOME = 1;
/** No 0.2 m nearer to the drop for this long = stuck (a failed try). */
const PET_STUCK = 1;
/** Walking back longer than this (stuck behind something near the player) = just home. */
const PET_BACK_MAX = 5;

/** Which drops the pet of `p` may take now (the rules above), or null when it takes none. */
function petCheck(sim: Sim, p: Player): ((l: Loot) => boolean) | null {
  const cfg = currentBalance();
  const pc = cfg.petLoot;
  if (!p.alive || !petCollects(pc, p.cosmetics.pet)) return null;
  // The player's own "Auto สัตว์เลี้ยงเก็บของ" switch (only while pets have their own settings, /admin `own`).
  if (pc.own && p.lootFilter.petOff) return null;
  if (p.autoOn) {
    if (!pc.auto || !p.autoSettings.loot) return null;
    const anchor = p.autoAnchor ?? p;
    const R = autoRadius(p);
    const others = p.autoSettings.othersLoot && cfg.auto.allow.othersLoot;
    return (l) => autoMayTake(p, l, sim.time, sim.zone, anchor, R, others, true);
  }
  if (!pc.hand) return null;
  const R = pc.handRadius;
  return (l) => l.owner === p.id && !l.dead && !l.dropped && Math.hypot(l.x - p.x, l.z - p.z) <= R
    && l.canTake(p, sim.time) && p.wantsLoot(l.kind, false, true) && p.canFit(l.kind);
}

/** The drop the pet of `p` would go for now (nearest to `from`, the pet's own spot by default), or null. */
export function petLootPick(sim: Sim, p: Player, from: { x: number; z: number } = p): Loot | null {
  const check = petCheck(sim, p);
  if (!check) return null;
  const fails = p.pet.fails;
  if (fails.size) {
    // Forget drops that are gone, and finished skips with no tries counted.
    const ids = new Set(sim.loots.map((l) => l.id));
    for (const [id, f] of fails) if (!ids.has(id) || (f.n === 0 && f.until <= sim.time)) fails.delete(id);
  }
  let best: Loot | null = null;
  let bd = Infinity;
  for (const l of sim.loots) {
    if (l.t < PET_MIN_AGE || (fails.get(l.id)?.until ?? 0) > sim.time || !check(l)) continue;
    const d = Math.hypot(l.x - from.x, l.z - from.z);
    if (d < bd) {
      bd = d;
      best = l;
    }
  }
  return best;
}

function goHome(w: PetWalk, p: Player): void {
  w.state = 'home';
  w.x = p.x;
  w.z = p.z;
  w.lootId = 0;
  w.goal = null;
}

/** Rest on the spot it is at (after a pickup or a failed try), then look for the next drop. */
function rest(w: PetWalk): void {
  w.state = 'rest';
  w.lootId = 0;
  w.goal = [w.x, w.z];
}

function setOff(w: PetWalk, l: Loot, speed: number): void {
  const d = Math.hypot(l.x - w.x, l.z - w.z);
  w.state = 'go';
  w.lootId = l.id;
  w.goal = [l.x, l.z];
  w.tripT = 0;
  w.tripMax = (d / speed) * 1.5 + 1;
  w.best = d;
  w.stuckT = 0;
}

/** One step toward (tx, tz), pushed off walls; returns the distance left. */
function stepTo(sim: Sim, w: PetWalk, tx: number, tz: number, step: number): number {
  const dx = tx - w.x;
  const dz = tz - w.z;
  const d = Math.hypot(dx, dz);
  if (d <= step) {
    w.x = tx;
    w.z = tz;
  } else {
    w.x += (dx / d) * step;
    w.z += (dz / d) * step;
  }
  const u = { x: w.x, z: w.z, radius: PET_RADIUS };
  sim.terrain.resolve(u);
  w.x = u.x;
  w.z = u.z;
  return Math.hypot(tx - w.x, tz - w.z);
}

function fail(sim: Sim, p: Player, id: number): void {
  const pc = currentBalance().petLoot;
  const f = p.pet.fails.get(id) ?? { n: 0, until: 0 };
  f.n++;
  if (f.n >= pc.tries) {
    f.n = 0;
    f.until = pc.skipSec > 0 ? sim.time + pc.skipSec : Infinity;
  }
  p.pet.fails.set(id, f);
  p.petLootCd = pc.interval;
  rest(p.pet);
}

/** Called once per Sim step, before the drops update: every player's pet walks, and fetches what it reached. */
export function tickPetLoot(sim: Sim, dt: number): void {
  const pc = currentBalance().petLoot;
  for (const p of sim.players) {
    const w = p.pet;
    if (!pc.on || !p.alive || !petCollects(pc, p.cosmetics.pet)) {
      goHome(w, p);
      continue;
    }
    if (p.petLootCd > 0) p.petLootCd -= dt;
    if (w.state === 'home') {
      w.x = p.x;
      w.z = p.z;
    } else {
      // Too far away: straight back beside the player, no try lost. Measured like the pick (petCheck), so a drop it may
      // pick is never past it (no walk-out-and-back loop): with Auto from the Auto circle, by hand at least past handRadius.
      const far = p.autoOn
        ? Math.hypot(w.x - (p.autoAnchor ?? p).x, w.z - (p.autoAnchor ?? p).z) > autoRadius(p) + pc.leash
        : Math.hypot(w.x - p.x, w.z - p.z) > Math.max(pc.leash, pc.handRadius + 1);
      if (far) {
        goHome(w, p);
        sim.fx('petHome', p.x, p.z, p.id);
        continue;
      }
    }
    const step = pc.speed * dt;
    if (w.state !== 'home' && w.state !== 'back' && !petCheck(sim, p)) {
      // Looting switched off meanwhile (the player's Auto looting, an /admin switch): just walk back, no try lost.
      w.state = 'back';
      w.lootId = 0;
      w.goal = null;
      w.tripT = 0;
    }
    if (w.state === 'go') {
      const l = sim.loots.find((o) => o.id === w.lootId);
      if (!l || l.dead) {
        // Someone else took it, or it timed out: not a failed try, just look again.
        rest(w);
      } else {
        w.tripT += dt;
        const left = stepTo(sim, w, l.x, l.z, step);
        if (left < w.best - 0.2) {
          w.best = left;
          w.stuckT = 0;
        } else {
          w.stuckT += dt;
        }
        if (left <= PET_REACH) {
          const check = petCheck(sim, p);
          const { x, z } = l;
          // pickup() fails when the bag has no room after all: no "bag full" text from the pet, a failed try instead.
          if (check && check(l) && sim.pickup(p, l)) {
            l.dead = true;
            w.fails.delete(l.id);
            p.petLootCd = pc.interval;
            rest(w);
            sim.fx('petLoot', x, z, p.id, l.kind.type);
          } else {
            fail(sim, p, l.id);
          }
        } else if (w.tripT > w.tripMax || w.stuckT > PET_STUCK) {
          fail(sim, p, l.id);
        }
        continue;
      }
    }
    if (w.state === 'back') {
      w.tripT += dt;
      if (stepTo(sim, w, p.x, p.z, step) <= PET_HOME) goHome(w, p);
      else if (w.tripT > PET_BACK_MAX) {
        // Stuck behind something on the way back: home at once (the browser's pet jumps there too).
        goHome(w, p);
        sim.fx('petHome', p.x, p.z, p.id);
      }
    }
    if (p.petLootCd > 0) continue;
    // Rested (or at home, or on the way back): the next drop nearest to the pet, else back to the player.
    const next = petLootPick(sim, p, w);
    if (next) setOff(w, next, pc.speed);
    else if (w.state === 'rest') {
      w.state = 'back';
      w.lootId = 0;
      w.goal = null;
      w.tripT = 0;
    }
  }
}
