// Every boss move has its own wind-up in /admin "ปรับ มอน-บอส" (owner 2026-12-05). The ones split off a shared number or
// taken out of the code start at exactly what the game used, and an old saved crab.clawWindup still counts for both claws.
import { applyBalance, checkBalance, currentBalance, mergeBalance } from '../src/shared/balance';
import { BOSS_ROOMS } from '../src/shared/data/zones';
import { codeMoves, MOVE_PARAMS } from '../src/shared/moveTuning';
import { Sim } from '../src/shared/sim/Sim';
import type { Monster } from '../src/shared/sim/Monster';
import type { Player } from '../src/shared/sim/Player';
import { IDLE_INTENT } from '../src/shared/sim/types';
import { finish, ok } from './check';

// ---------------------------------------------------------- the code values are the old ones
const code = codeMoves();
const was: Record<string, number> = {
  'crab.cannonWindup': 0.5, 'crab.holdWindup': 0.7, 'crab.flingWindup': 0.7,
  'captain.shoutWindup': 0.6,
  'ghost.fogIn': 0.8, 'ghost.bellWindup': 0.8, 'ghost.swordPlant': 0.4,
  'kraken.suckWarn': 1, 'kraken.sharkWarn': 1,
  'yeti.summon.jump': 0.9, 'yeti.summon.fall': 1.1,
};
const wrong = Object.entries(was).filter(([k, v]) => code[k] !== v).map(([k]) => k);
ok(wrong.length === 0, `every new wind-up starts at the old number (${wrong.join() || 'all equal'})`);
ok(Object.keys(was).every((k) => MOVE_PARAMS[k].unit === 'วิ' && MOVE_PARAMS[k].min <= 0.1 && MOVE_PARAMS[k].max >= 5), '…in seconds, 0.1–5 like floor 2’s moves');
ok(!('crab.clawWindup' in MOVE_PARAMS), 'the shared claw wind-up is gone from the table');

// ---------------------------------------------------------- an old saved crab.clawWindup
{
  const loose = checkBalance({ moves: { 'crab.clawWindup': 1.5 } }, false).tuning?.moves ?? {};
  ok(loose['crab.holdWindup'] === 1.5 && loose['crab.flingWindup'] === 1.5 && !('crab.clawWindup' in loose), 'loading: an old claw wind-up counts for both claws, the old key is not kept');
  const strict = checkBalance({ moves: { 'crab.clawWindup': 1.5 } }, true);
  ok('tuning' in strict && strict.tuning?.moves?.['crab.holdWindup'] === 1.5 && strict.tuning?.moves?.['crab.flingWindup'] === 1.5, 'saving: the old key is taken too (not an error)');
  const mixed = checkBalance({ moves: { 'crab.clawWindup': 1.5, 'crab.holdWindup': 0.3 } }, false).tuning?.moves ?? {};
  ok(mixed['crab.holdWindup'] === 0.3 && mixed['crab.flingWindup'] === 1.5, 'a new key already saved wins over the old one');
  ok(checkBalance({ moves: { 'crab.clawWindup': 0.7 } }, false).tuning?.moves === undefined, 'the old key at the code value saves nothing');
  ok(!checkBalance({ moves: { 'crab.clawWindup': 99 } }, false).tuning?.moves, 'an old number out of range is dropped on load');
  ok('error' in checkBalance({ moves: { 'crab.clawWindup': 99 } }, true), '…and refused on save');
  const merged = mergeBalance({ moves: { 'crab.clawWindup': 2 } }).moves;
  ok(merged['crab.holdWindup'] === 2 && merged['crab.flingWindup'] === 2, 'merging an unchecked tuning reads the old key too');
}

// ---------------------------------------------------------- the crab really waits that long
const TICK = 1 / 30;
const ROOM = BOSS_ROOMS.shipwreck_beach;
const run = (sim: Sim, secs: number) => {
  for (let n = 0; n < Math.round(secs / TICK); n++) sim.step(TICK, () => IDLE_INTENT);
};
type CrabState = { holdCd: number; flingCd: number; sideCd: number; cannonCd: number };
function fight(kind: 'hold' | 'fling' | 'cannon'): { sim: Sim; crab: Monster; p: Player } {
  const sim = new Sim(ROOM);
  const crab = sim.monsters.find((m) => m.isBoss)!;
  const p = sim.addPlayer({ name: 'H', classId: 'sword', level: 48, exp: 0, gold: 0, equipment: {}, bag: [] });
  p.stats.maxHp = 1e9;
  p.hp = 1e9;
  p.stats.def = 0;
  p.stats.hpRegen = 0;
  p.x = crab.x + 2.2;
  p.z = crab.z;
  crab.target = p;
  crab.state = 'chase';
  sim.step(TICK, () => IDLE_INTENT);
  const b = crab.crab as unknown as CrabState;
  b.sideCd = 99;
  b.holdCd = kind === 'hold' ? 0 : 99;
  b.flingCd = kind === 'fling' ? 0 : 99;
  b.cannonCd = kind === 'cannon' ? 0 : 99;
  (crab as unknown as { atkCd: number }).atkCd = 99;
  crab.windupT = 0;
  p.x = crab.x + 2.2;
  p.z = crab.z;
  return { sim, crab, p };
}
/** Seconds until the claw lands on `p` (its first damage). */
function clawTime(kind: 'hold' | 'fling'): number {
  const { sim, p } = fight(kind);
  const t0 = sim.time;
  for (let i = 0; i < 200; i++) {
    const before = p.hp;
    run(sim, TICK);
    if (p.hp < before) return sim.time - t0;
  }
  return Infinity;
}
/** Seconds until the cannon's balls are in the air. */
function cannonTime(): number {
  const { sim } = fight('cannon');
  const t0 = sim.time;
  for (let i = 0; i < 200; i++) {
    run(sim, TICK);
    if (sim.hazards.some((h) => h.k === 'shell')) return sim.time - t0;
  }
  return Infinity;
}
const near = (a: number, b: number) => Math.abs(a - b) <= TICK * 2.5;
try {
  applyBalance({});
  const hold0 = clawTime('hold');
  const fling0 = clawTime('fling');
  const cannon0 = cannonTime();
  ok(near(hold0, 0.7) && near(fling0, 0.7) && near(cannon0, 0.5), `code: hold ${hold0.toFixed(2)} s, fling ${fling0.toFixed(2)} s, cannon ${cannon0.toFixed(2)} s, as before`);

  applyBalance(checkBalance({ moves: { 'crab.clawWindup': 1.5 } }, false).tuning!);
  ok(currentBalance().moves['crab.holdWindup'] === 1.5, 'the old saved number is in use');
  const hold1 = clawTime('hold');
  const fling1 = clawTime('fling');
  ok(near(hold1, 1.5) && near(fling1, 1.5), `old clawWindup 1.5: both claws wait 1.5 s (hold ${hold1.toFixed(2)}, fling ${fling1.toFixed(2)})`);

  applyBalance(checkBalance({ moves: { 'crab.holdWindup': 0.3, 'crab.flingWindup': 1.2, 'crab.cannonWindup': 1 } }, true).tuning!);
  const hold2 = clawTime('hold');
  const fling2 = clawTime('fling');
  const cannon2 = cannonTime();
  ok(near(hold2, 0.3) && near(fling2, 1.2) && near(cannon2, 1), `each move its own: hold ${hold2.toFixed(2)}, fling ${fling2.toFixed(2)}, cannon ${cannon2.toFixed(2)}`);
} finally {
  applyBalance({});
}

finish('boss-windups');
