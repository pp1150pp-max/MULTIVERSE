// The part of the balance tuning that /admin's "ปรับ มอน-บอส" pages own (owner 2026-12-01: its own menu, out of the
// ปรับสมดุล tab). It has its own save and reset (`part: 'mob'` on POST /api/admin/balance), so the two never write
// over each other: the 'rest' part leaves these as they are saved.
import type { BalanceTuning } from './balance';

/** Top-level keys of BalanceTuning edited on those pages. */
export const MOB_KEYS = [
  'monsters', 'mobPack', 'spawnRadius', 'farmSpots',
  'mobGiveUpSec', 'mobReturnIgnoreHits', 'mobDropOnSafe', 'mobRoam', 'mobRoamReach',
  'bossSwitchSec', 'bossWipeKeepHp', 'bossRoomHunt', 'bossRoomKeepHp', 'roomWipeSec', 'roomBossDelay', 'roomLoadWait', 'reviveGuard', 'reviveGuardSec',
  'bossLootSpread', 'bossLootBase', 'bossLootK', 'bossLootMax',
  'heartBlastRandom', 'heartBlastSpots', 'heartBlastMinDist', 'heartBlastReach',
  'moves', 'bossShout', 'hubChannels', 'simPerf',
] as const satisfies readonly (keyof BalanceTuning)[];

/** The keys inside `fxLayer` edited there too (the boss-room and town-edge switches); the rest of fxLayer is ปรับสมดุล's. */
export const MOB_FX_KEYS = ['bossFx', 'bossExtras', 'bossExtrasK', 'townEdge', 'townRound'] as const;

/** `to` with the mob part taken from `from`; what `from` leaves out goes back to the code. Not re-ordered (checkBalance does). */
export function takeMobPart(to: BalanceTuning, from: BalanceTuning): BalanceTuning {
  const out: Record<string, unknown> = { ...to };
  for (const k of MOB_KEYS) {
    if (from[k] === undefined) delete out[k];
    else out[k] = from[k];
  }
  const fx: Record<string, unknown> = { ...to.fxLayer };
  for (const k of MOB_FX_KEYS) {
    const v = from.fxLayer?.[k];
    if (v === undefined) delete fx[k];
    else fx[k] = v;
  }
  if (Object.keys(fx).length) out.fxLayer = fx;
  else delete out.fxLayer;
  return out as BalanceTuning;
}
