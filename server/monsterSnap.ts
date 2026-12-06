// What of a monster goes out in a snapshot (server/world.ts), apart from its look bundle (def, level, max HP). Kept on its own
// so tests can check exactly what a browser gets, e.g. that the Ghost Captain's look-alikes can't be told apart
// (sim/ghostCaptain.ts, owner 2026-12-06).
import { r2, type MonsterSnap } from '../src/shared/net/protocol';
import { debuffMask } from '../src/shared/sim/debuffs';
import { markCode } from '../src/shared/sim/elements';
import type { Monster } from '../src/shared/sim/Monster';

/** Sent at all: the Ghost Captain while players pick among his look-alikes is not (nothing to tell which is him). */
export const monsterShown = (m: Monster): boolean => !m.veiled;

/** A monster's debuffs for the snapshot, as this viewer sees them (nothing when it has none). */
function debuffField(m: Monster, now: number, viewer: number): { db?: number; ds?: string } {
  const db = debuffMask(m, now, viewer);
  return db ? (m.debuffSkill ? { db, ds: m.debuffSkill } : { db }) : {};
}

/** Its snapshot entry as `viewer` sees it, without the look bundle. */
export function monsterSnap(m: Monster, now: number, viewer: number): MonsterSnap {
  const el = markCode(m, now);
  return {
    id: m.id,
    x: r2(m.x), z: r2(m.z), fx: r2(m.faceX), fz: r2(m.faceZ), mv: m.moving,
    alive: m.alive, deadT: r2(m.deadT), hp: Math.round(m.hp),
    st: m.state, wind: m.windupT > 0, enr: m.enraged, y: r2(m.lift),
    ...(m.fade ? { inv: 1 as const } : {}),
    ...(m.freed ? { fr: 1 as const } : {}),
    ...debuffField(m, now, viewer),
    ...(el ? { el } : {}),
  };
}
