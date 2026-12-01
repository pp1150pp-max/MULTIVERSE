// The Peg-Leg Captain's deck moves (owner 2026-12-02, src/shared/sim/captainMoves.ts): the broadside on half the arena,
// the rolling powder kegs, the rope swing with its cut, the pistol duel, their gap, switches and /admin numbers.
// On real Sims, no server.
import { finish, ok } from './check';
import { BOSS_ROOMS, arenaRadius } from '../src/shared/data/zones';
import { applyBalance, checkBalance, mergeBalance } from '../src/shared/balance';
import { SHOUT_MOVES } from '../src/shared/bossShout';
import { moveSections } from '../src/shared/mobCatalog';
import { MONSTERS } from '../src/shared/data/monsters';
import { moveSteps } from '../src/client/paperMoves';
import { Sim } from '../src/shared/sim/Sim';
import type { Monster } from '../src/shared/sim/Monster';
import type { Player } from '../src/shared/sim/Player';
import type { PeglegCaptainBrain } from '../src/shared/sim/peglegCaptain';
import type { Hazard } from '../src/shared/sim/volcanoHeart';
import type { SimEvent } from '../src/shared/sim/types';
import { mv } from '../src/shared/sim/beachMoves';
import { IDLE_INTENT } from '../src/shared/sim/types';

const TICK = 1 / 30;
const ROOM = BOSS_ROOMS.smugglers_cove;
const C = ROOM.boss!;
const HP = 1e9;

/** /admin numbers on top of the code's. */
function set(moves: Record<string, number>): void {
  const b = mergeBalance({});
  Object.assign(b.moves, moves);
  const c = checkBalance(b, true);
  if ('error' in c) throw new Error(c.error);
  applyBalance(c.tuning!);
}
/** Only `move` of the four, at once and again after `cd`; his anchor, parrot shells and the rest left out of the way. */
function only(move: 'broadside' | 'barrel' | 'swing' | 'duel' | null, more: Record<string, number> = {}): void {
  const m: Record<string, number> = { 'captain.anchorRange': 2, 'captain.parrotShots': 1, 'captain.parrotRadius': 0.5, 'captain.parrotMult': 0 };
  for (const k of ['broadside', 'barrel', 'swing', 'duel']) m[`captain.${k}On`] = k === move ? 1 : 0;
  if (move) m[`captain.${move}First`] = 0;
  set({ ...m, ...more });
}

function tough(sim: Sim, x: number, z: number): Player {
  const p = sim.addPlayer({ name: 'H', classId: 'sword', level: 60, exp: 0, gold: 0, equipment: {}, bag: [] });
  p.stats.maxHp = HP;
  p.hp = HP;
  p.stats.def = 0;
  p.stats.hpRegen = 0;
  p.stats.crit = 0;
  p.x = x;
  p.z = z;
  return p;
}
function room(px = 6): { sim: Sim; cap: Monster; p: Player; brain: () => PeglegCaptainBrain } {
  const sim = new Sim(ROOM);
  const cap = sim.monsters.find((m) => m.isBoss)!;
  const p = tough(sim, cap.x + px, cap.z);
  cap.target = p;
  cap.state = 'chase';
  return { sim, cap, p, brain: () => cap.captain! };
}
const events: SimEvent[] = [];
/** Steps `secs`, calling `each` before every tick. */
function run(sim: Sim, secs: number, each?: () => void, dash?: Player): void {
  for (let n = 0; n < Math.round(secs / TICK); n++) {
    each?.();
    sim.step(TICK, (q) => (q === dash ? { ...IDLE_INTENT, dash: true, aim: { x: 0, z: 1 } } : IDLE_INTENT));
    events.push(...sim.drainEvents());
  }
}
/** Steps until a hazard of `kind` is out, calling `each` before every tick. */
function until<K extends Hazard['k']>(sim: Sim, kind: K, each?: () => void, secs = 12): Extract<Hazard, { k: K }> | undefined {
  for (let n = 0; n < secs / TICK; n++) {
    const h = sim.hazards.find((q) => q.k === kind);
    if (h) return h as Extract<Hazard, { k: K }>;
    run(sim, TICK, each);
  }
  return undefined;
}
const place = (u: { x: number; z: number }, x: number, z: number) => () => {
  u.x = x;
  u.z = z;
};
const all = (...f: (() => void)[]) => () => f.forEach((g) => g());

// ---- a long fight: all four come by themselves, one big move at a time
{
  applyBalance({});
  const { sim, cap, p, brain } = room(10);
  const q = tough(sim, C.x - 4, C.z + 3);
  const seen = new Set<string>();
  let stacked = 0;
  let unsafe = 0;
  run(sim, 120, () => {
    // One far off, one near; both held there.
    p.x = C.x + 11;
    p.z = C.z;
    q.x = C.x - 3;
    q.z = C.z + 2;
    cap.hp = cap.maxHp;
    for (const h of sim.hazards) seen.add(h.k);
    const big = sim.hazards.filter((h) => (h.k === 'broadside' || h.k === 'swing' || h.k === 'cutlass' || h.k === 'aim') && h.hit > sim.time);
    if (big.length > 1) stacked++;
    const broad = sim.hazards.some((h) => h.k === 'broadside' && h.hit > sim.time);
    if (broad && (brain()?.moves.rolling || sim.hazards.some((h) => h.k === 'shell' && h.hit > sim.time))) unsafe++;
  });
  ok(['broadside', 'barrel', 'swing', 'cutlass', 'aim'].every((k) => seen.has(k)), `all four deck moves come by themselves (${[...seen].join()})`);
  ok(seen.has('shell'), 'and the parrot still calls the gunboats');
  ok(stacked === 0, `never two big warnings at once (${stacked})`);
  ok(unsafe === 0, `no keg rolling or parrot shell while a broadside is on its way (${unsafe})`);
  const shouted = new Set(events.filter((e) => e.t === 'text').map((e) => (e as { text: string }).text));
  const lines = SHOUT_MOVES.filter((s) => ['captain.broadside', 'captain.barrel', 'captain.swing', 'captain.duel'].includes(s.id)).map((s) => s.code);
  ok(lines.every((l) => shouted.has(l)), 'he shouts a line for each');
}

// ---- broadside: the target's half is shelled, the other half is safe
{
  only('broadside');
  const { sim, p } = room(6);
  const q = tough(sim, C.x - 6, C.z);
  const h = until(sim, 'broadside', all(place(p, C.x + 6, C.z), place(q, C.x - 6, C.z)))!;
  ok(!!h, 'broadside ordered');
  ok(Math.abs(h.hit - h.start - mv('captain.broadsideWarn')) < 0.01, `warned ${mv('captain.broadsideWarn')} s ahead`);
  const ux = Math.cos(h.a);
  const uz = Math.sin(h.a);
  ok((p.x - C.x) * ux + (p.z - C.z) * uz >= 0, 'the shelled half is the target\'s');
  const r = arenaRadius(ROOM) - 3;
  const hp0 = [p.hp, q.hp];
  // p stays deep in the red, q on the other side.
  run(sim, h.hit - sim.time + 0.1, all(place(p, C.x + ux * r, C.z + uz * r), place(q, C.x - ux * 6, C.z - uz * 6)));
  ok(p.hp < hp0[0], 'on the red half: hit');
  ok(q.hp === hp0[1], 'on the safe half: untouched');
  ok(h.balls.every((b) => (b.x - C.x) * ux + (b.z - C.z) * uz >= -0.01), 'every ball drawn lands on the red half');
}

// ---- powder kegs
{
  // Left alone with nobody in the way: they roll straight and blow up by themselves.
  only('barrel', { 'captain.barrelCd': 120 });
  const { sim, cap, p, brain } = room(6);
  const aside = () => {
    p.x = C.x - 9;
    p.z = C.z + 9;
  };
  p.x = C.x + 6;
  const h = until(sim, 'barrel', place(p, C.x + 6, C.z))!;
  const kegs = sim.monsters.filter((m) => m.def.id === 'powder_barrel');
  ok(!!h && kegs.length === 3 && brain().moves.rolling === 3, `three kegs kicked (${kegs.length})`);
  ok(events.some((e) => e.t === 'fx' && e.name === 'lineTelegraph'), 'their paths marked first');
  const x0 = kegs[1].x;
  const hp0 = p.hp;
  run(sim, 0.3, all(aside, place(cap, C.x, C.z)));
  ok(kegs[1].x > x0 + 1, 'the middle one rolls toward where the target stood');
  // Him held in the middle so his own blows stay out of it.
  run(sim, mv('captain.barrelLife') + 0.2, all(aside, place(cap, C.x, C.z)));
  ok(brain().moves.rolling === 0 && !sim.monsters.some((m) => m.def.id === 'powder_barrel') && !sim.hazards.some((q) => q.k === 'barrel'), 'all gone after their time');
  ok(p.hp === hp0 && cap.hp === cap.maxHp, 'nobody in their way, nobody hurt');
}
{
  // Standing in the way: it blows up on the player.
  only('barrel', { 'captain.barrelCd': 120, 'captain.barrelCount': 1 });
  const { sim, p, brain } = room(8);
  until(sim, 'barrel', place(p, C.x + 8, C.z));
  const hp0 = p.hp;
  const t0 = sim.time;
  for (let i = 0; i < 120 && brain().moves.rolling; i++) run(sim, TICK, place(p, C.x + 8, C.z));
  ok(p.hp < hp0 && sim.time - t0 < mv('captain.barrelLife') - 0.5, 'blows up on the player in its path');
}
{
  // Hit by a player: it blows up at once, hurting them and the captain nearby (never to death).
  only('barrel', { 'captain.barrelCd': 120, 'captain.barrelCount': 1, 'captain.barrelSpeed': 1, 'captain.barrelRadius': 4 });
  const { sim, cap, p, brain } = room(7);
  until(sim, 'barrel', place(p, C.x + 7, C.z));
  const keg = sim.monsters.find((m) => m.def.id === 'powder_barrel')!;
  const hp0 = p.hp;
  const boss0 = cap.hp;
  p.x = keg.x + 1.5;
  p.z = keg.z;
  const exp0 = p.exp;
  sim.hitMonster(p, keg, 1);
  const hp1 = cap.hp;
  sim.hitMonster(p, keg, 1);
  ok(cap.hp === hp1 && keg.untargetable, 'a second hit does nothing');
  run(sim, TICK * 2);
  ok(brain().moves.rolling === 0 && !sim.monsters.includes(keg), 'hit once: blown up at once');
  ok(p.hp < hp0, 'whoever popped it from inside the blast is hurt');
  const lost = boss0 - cap.hp;
  ok(Math.abs(lost - cap.maxHp * mv('captain.barrelShare')) <= 2, `the captain loses ${mv('captain.barrelShare') * 100}% of his max HP (${lost})`);
  ok((cap.damageBy.get(p.id) ?? 0) >= lost - 1, 'counted for the player who popped it');
  ok(p.exp === exp0 && sim.loots.length === 0, 'no reward for a keg');
  // Never to death.
  sim.hurtBoss(cap, cap.maxHp * 2, p);
  ok(cap.alive && cap.hp >= 1, 'the blast alone never kills him');
}

// ---- rope swing: onto the farthest, then the cut all round
{
  only('swing', { 'captain.swingCd': 120 });
  const { sim, cap, p } = room(5);
  const q = tough(sim, C.x - 11, C.z);
  const hold = all(place(p, C.x + 3, C.z), place(q, C.x - 11, C.z));
  const h = until(sim, 'swing', hold)!;
  ok(!!h && Math.hypot(h.x - q.x, h.z - q.z) < 0.1, 'aimed at whoever is farthest');
  const [hp0, far0] = [p.hp, q.hp];
  let high = 0;
  let cut: Extract<Hazard, { k: 'cutlass' }> | undefined;
  for (let i = 0; i < 120 && !cut; i++) {
    run(sim, TICK, hold);
    high = Math.max(high, cap.lift);
    cut = sim.hazards.find((x) => x.k === 'cutlass') as typeof cut;
  }
  ok(high > 3 && !!cut && cap.lift === 0 && Math.hypot(cap.x - h.x, cap.z - h.z) < 2, `he flies over and lands there (peak ${high.toFixed(1)})`);
  ok(q.hp < far0 && p.hp === hp0, 'the landing hits only who stayed in its circle');
  const far1 = q.hp;
  run(sim, mv('captain.sweepWarn') + 0.1, all(place(p, C.x + 3, C.z), () => {
    q.x = cap.x + mv('captain.sweepRadius') - 1;
    q.z = cap.z;
  }));
  ok(q.hp < far1, 'then the cut all round him');
}
{
  // Out of both circles: untouched. A stun mid-flight still lands him.
  only('swing', { 'captain.swingCd': 120 });
  const { sim, cap, p } = room(11);
  const h = until(sim, 'swing', place(p, C.x + 11, C.z))!;
  const hp0 = p.hp;
  run(sim, mv('captain.swingGrab') + 0.2, place(p, C.x - 6, C.z));
  cap.stunT = 5;
  run(sim, mv('captain.swingFly') + mv('captain.sweepWarn') + 0.3, place(p, C.x - 6, C.z));
  ok(cap.lift === 0 && Math.hypot(cap.x - h.x, cap.z - h.z) < 2.5 && !sim.hazards.some((x) => x.k === 'swing'), 'stunned in the air, he still comes down on the spot');
  ok(p.hp === hp0, 'who ran out of both circles is untouched');
}
{
  // Nobody far enough: no swing.
  only('swing');
  const { sim, p } = room(4);
  ok(!until(sim, 'swing', place(p, C.x + 4, C.z), 6), 'nobody far enough: he does not swing');
}

// ---- pistol duel
{
  only('duel', { 'captain.duelCd': 120 });
  const { sim, cap, p } = room(8);
  const h = until(sim, 'aim', place(p, C.x + 8, C.z))!;
  ok(!!h && Math.abs(h.hit - h.start - mv('captain.duelAim') - mv('captain.duelFlash')) < 0.01, 'aims, blinks, then fires');
  const hp0 = p.hp;
  // Walking off sideways: the line follows.
  let step = 0;
  run(sim, h.hit - sim.time - 0.2, () => {
    p.x = C.x + 8;
    p.z = C.z + (step += 0.1);
  });
  ok(Math.hypot(h.tx - p.x, h.tz - p.z) < 0.3, 'the line follows its target');
  run(sim, 0.4, () => {
    p.x = C.x + 8;
    p.z = C.z + step;
  });
  ok(p.hp < hp0 && h.fired === 1, 'walking does not avoid it');
  ok(cap.alive, 'one shot');
}
{
  // A dash just before the shot: missed, and a Perfect Dodge.
  only('duel', { 'captain.duelCd': 120 });
  const { sim, p } = room(8);
  const h = until(sim, 'aim', place(p, C.x + 8, C.z))!;
  const hp0 = p.hp;
  run(sim, h.hit - sim.time - 0.12, place(p, C.x + 8, C.z));
  events.length = 0;
  run(sim, TICK, undefined, p);
  run(sim, 0.3);
  ok(p.hp === hp0 && h.fired === 1, 'dashed as the line blinked: no damage');
  ok(events.some((e) => e.t === 'text' && e.text === 'PERFECT DODGE!'), 'and it counts as a Perfect Dodge');
}
{
  // Someone standing in the line takes the shot instead.
  only('duel', { 'captain.duelCd': 120 });
  const { sim, p } = room(10);
  const h = until(sim, 'aim', place(p, C.x + 10, C.z))!;
  const q = tough(sim, C.x + 5, C.z);
  const [a, b] = [p.hp, q.hp];
  run(sim, h.hit - sim.time + 0.1, all(place(p, C.x + 10, C.z), place(q, C.x + 5, C.z)));
  ok(p.hp === a && q.hp < b, 'whoever stands between takes the shot');
}

// ---- switches, keys, the end of the fight
{
  only(null);
  const { sim, p } = room(11);
  const seen = new Set<string>();
  run(sim, 40, () => {
    p.x = C.x + 11;
    p.z = C.z;
    for (const h of sim.hazards) seen.add(h.k);
  });
  ok([...seen].every((k) => k === 'shell'), `all four switched off in /admin: only his old moves (${[...seen].join()})`);
}
{
  // Damage grows with the keys put in, like his other moves.
  only('duel', { 'captain.duelCd': 120 });
  const shot = (keys: number): number => {
    const sim = new Sim(ROOM, { keys });
    const cap = sim.monsters.find((m) => m.isBoss)!;
    const p = tough(sim, cap.x + 8, cap.z);
    cap.target = p;
    cap.state = 'chase';
    const h = until(sim, 'aim', place(p, C.x + 8, C.z))!;
    const hp0 = p.hp;
    run(sim, h.hit - sim.time + 0.05, place(p, C.x + 8, C.z));
    return hp0 - p.hp;
  };
  const one = shot(1);
  const three = shot(3);
  ok(one > 0 && three > one * 2.3 && three < one * 3.7, `3 keys, about 3 times the damage (${one} → ${three})`);
}
{
  only('barrel', { 'captain.barrelCd': 120 });
  const { sim, cap, p } = room(8);
  until(sim, 'barrel', place(p, C.x + 8, C.z));
  cap.hp = 1;
  sim.hitMonster(p, cap, 5);
  run(sim, 1.2);
  ok(!cap.alive && sim.hazards.length === 0 && !sim.monsters.some((m) => m.def.id === 'powder_barrel'), 'he dies: kegs and warnings go with him');
}

// ---- /admin and the pictures
{
  applyBalance({});
  const titles = moveSections(MONSTERS.pegleg_captain).map((s) => s.title);
  ok(['จังหวะท่า', 'สั่งยิงเต็มกำลัง', 'ถังกลิ้ง', 'โหนเชือก', 'ดวลปืน'].every((t) => titles.includes(t)), `a block for each on his panel (${titles.join(', ')})`);
  ok(moveSections(MONSTERS.powder_barrel).some((s) => s.keys.includes('captain.barrelHp')), 'the keg\'s panel shows its numbers');
  const moves = ['walk', 'anchor', 'shout'];
  ok(['broadside', 'kick', 'swing', 'sweep', 'duel'].every((n) => !!moveSteps('peg_captain', moves, n, 1)?.length), 'each move has pictures on his sheet');
}

applyBalance({});
finish('pegleg-moves');
