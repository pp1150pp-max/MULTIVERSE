// The Forest Bear's own moves (owner 2026-12-01: rush, three swipes, a thrown rock or log, a roar when low), run in its
// real boss room. sim/forestBear.ts, numbers `forest_bear.<name>` (/admin).
import { applyBalance, checkBalance, mergeBalance } from '../src/shared/balance';
import { BOSS_ROOMS } from '../src/shared/data/zones';
import { MOVE_PARAMS } from '../src/shared/moveTuning';
import type { BoulderHazard } from '../src/shared/sim/forestBear';
import type { SweepHazard } from '../src/shared/sim/kraken';
import type { Monster } from '../src/shared/sim/Monster';
import type { Player } from '../src/shared/sim/Player';
import { Sim } from '../src/shared/sim/Sim';
import type { SimEvent } from '../src/shared/sim/types';
import { finish, ok } from './check';

const hero = (name: string) => ({ name, classId: 'sword' as const, level: 80, exp: 0, gold: 0, equipment: {}, bag: [] });
const TICK = 1 / 30;
type Name = 'rush' | 'swipe' | 'rock' | 'roar';
/** What the test pokes: the brain's own cooldowns, the monster's timers. */
interface Brain { cd: Record<Name, number>; gap: number; move: { k: Name } | null; roared: boolean }
interface Insides { slamCd: number; atkCd: number; rampT: number }
const inside = (m: Monster) => m as unknown as Insides;
const brain = (m: Monster) => m.bear as unknown as Brain;

const code = mergeBalance({}).moves;
ok(code['forest_bear.rush.cd'] === 11 && code['forest_bear.rush.warn'] === 1 && code['forest_bear.rush.min'] === 4 && code['forest_bear.rush.mult'] === 1.8 && code['forest_bear.rush.kb'] === 8, 'rush: the chosen numbers');
ok(code['forest_bear.rush.daze'] === 0, 'a crash does not daze it in the code (owner: too easy)');
ok(code['forest_bear.swipe.cd'] === 9 && code['forest_bear.swipe.warn'] === 0.8 && code['forest_bear.swipe.gap'] === 0.6 && code['forest_bear.swipe.arc'] === 100 && code['forest_bear.swipe.range'] === 4.5
  && code['forest_bear.swipe.mult1'] === 0.8 && code['forest_bear.swipe.mult2'] === 0.8 && code['forest_bear.swipe.mult3'] === 1.6 && code['forest_bear.swipe.kb'] === 6, 'swipe: the chosen numbers');
ok(code['forest_bear.rock.cd'] === 8 && code['forest_bear.rock.warn'] === 1.2 && code['forest_bear.rock.radius'] === 2.2 && code['forest_bear.rock.mult'] === 1.4 && code['forest_bear.rock.count'] === 1, 'rock: the chosen numbers');
ok(code['forest_bear.roar.at'] === 0.3 && code['forest_bear.roar.warn'] === 1 && code['forest_bear.roar.radius'] === 8 && code['forest_bear.roar.slow'] === 0.4 && code['forest_bear.roar.slowFor'] === 2
  && code['forest_bear.roar.every'] === 20 && code['forest_bear.roar.cdMult'] === 0.7, 'roar: the chosen numbers');
const switches = ['rush', 'swipe', 'rock', 'roar'].map((n) => MOVE_PARAMS[`forest_bear.${n}.on`]);
ok(switches.every((q) => q?.code === 1 && q.choices?.length === 2), 'each move has an on/off switch in /admin');
ok(!Object.keys(code).some((k) => /^(bog_witch|yeti)\.(rush|swipe|rock|roar)\./.test(k)), 'only the bear has them');
ok(checkBalance({ moves: { 'forest_bear.rush.on': 0.5 } }, true).error !== undefined, 'a switch takes whole values only');

/** The bear's room with `n` heroes who cannot die, the bear awake, its own moves held back until asked for. */
const setup = (moves: Record<string, number> = {}, n = 1) => {
  applyBalance(checkBalance({ moves: { 'forest_bear.summon.count': 0, ...moves } }, true).tuning!);
  const sim = new Sim(BOSS_ROOMS.emerald_forest, { keys: 1, bossDelay: 0 });
  const ps = Array.from({ length: n }, (_, i) => sim.addPlayer(hero('P' + i)));
  const boss = sim.monsters.find((m) => m.isBoss) as Monster;
  for (const p of ps) p.stats.maxHp = p.hp = 1e9;
  Object.assign(boss, { x: 0, z: 0 });
  sim.step(TICK);
  Object.assign(boss, { x: 0, z: 0 });
  hold(boss);
  sim.drainEvents();
  return { sim, ps, p: ps[0], boss };
};
/** No hit, slam or move of its own on its own; `only` = that move is ready now. */
const hold = (boss: Monster, only?: Name) => {
  Object.assign(inside(boss), { slamCd: 999, atkCd: 999 });
  const b = brain(boss);
  b.cd = { rush: 999, swipe: 999, rock: 999, roar: 999 };
  b.gap = 0;
  if (only) b.cd[only] = 0;
};
const put = (u: { x: number; z: number; kbx: number; kbz: number }, x: number, z: number) => Object.assign(u, { x, z, kbx: 0, kbz: 0 });
/** Steps `sec`; returns the events. `each` runs before every tick. */
const run = (sim: Sim, sec: number, each?: () => void): SimEvent[] => {
  const out: SimEvent[] = [];
  for (let t = 0; t < sec - 1e-9; t += TICK) {
    each?.();
    sim.step(TICK);
    out.push(...sim.drainEvents());
  }
  return out;
};
/** Damage numbers player `p` took. */
const hurts = (ev: SimEvent[], p: Player) => ev.flatMap((e) => (e.t === 'text' && e.cls === 'hurt' && e.by === p.id ? [-Number(e.text)] : []));
const fxs = (ev: SimEvent[], name: string) => ev.flatMap((e) => (e.t === 'fx' && e.name === name ? [e.args as unknown[]] : []));

// ---------------------------------------------------------- all four in a plain fight
{
  applyBalance({});
  const sim = new Sim(BOSS_ROOMS.emerald_forest, { keys: 1, bossDelay: 0 });
  const p = sim.addPlayer(hero('A'));
  const boss = sim.monsters.find((m) => m.isBoss) as Monster;
  p.stats.maxHp = p.hp = 1e9;
  const used = new Set<string>();
  let t = 0;
  run(sim, 90, () => {
    t += TICK;
    // Up close most of the time, backing off to the far side every so often; the bear is brought low half way.
    const far = t % 12 > 8;
    put(p, boss.x > 0 ? boss.x - (far ? 8 : 3) : boss.x + (far ? 8 : 3), boss.z * 0.5);
    sim.terrain.resolve(p);
    if (t > 45 && boss.hp > boss.maxHp * 0.25) boss.hp = boss.maxHp * 0.25;
    const m = boss.bear ? brain(boss).move : null;
    if (m) used.add(m.k);
  });
  ok(['rush', 'swipe', 'rock', 'roar'].every((k) => used.has(k)), `a plain fight shows all four moves (${[...used].join()})`);
  ok(boss.enraged && brain(boss).roared, 'it raged at half HP as before, then roared');
}

// ---------------------------------------------------------- rush
{
  const { sim, p, boss } = setup();
  put(p, 6, 0);
  boss.target = p;
  hold(boss, 'rush');
  const first = run(sim, TICK);
  const line = fxs(first, 'lineTelegraph')[0] as number[] | undefined;
  ok(!!line && Math.abs(line[3] - (10 + boss.radius)) < 0.3 && line[4] === 2.4, `a straight lane is marked (${line?.[3]} long, ${line?.[4]} wide)`);
  const from = { x: boss.x, z: boss.z };
  const warn = run(sim, 0.9, () => put(p, 6, 0));
  ok(Math.hypot(boss.x - from.x, boss.z - from.z) < 0.01 && !hurts(warn, p).length, 'it waits out the warning');
  let reached = 0;
  const go = run(sim, 1, () => { reached = Math.max(reached, boss.x); });
  ok(hurts(go, p).length === 1, 'whoever stands in the lane is hit once');
  ok(p.x > 6.3, `and knocked on (${p.x.toFixed(1)})`);
  ok(Math.abs(reached - 10) < 0.3 && boss.stunT <= 0 && !brain(boss).move, `it runs the whole lane, past them, and is not dazed (${reached.toFixed(2)})`);
}
{
  const { sim, p, boss } = setup();
  put(p, 6, 0);
  boss.target = p;
  hold(boss, 'rush');
  run(sim, TICK);
  const ev = run(sim, 2, () => put(p, 6, 3));
  ok(!hurts(ev, p).length, 'a step off the lane is safe');
}
for (const daze of [0, 2]) {
  // From off centre toward the near edge: the lane stops at the wall.
  const { sim, p, boss } = setup({ 'forest_bear.rush.daze': daze });
  put(boss, 5, 0);
  put(p, 10.5, 0);
  boss.target = p;
  hold(boss, 'rush');
  const line = fxs(run(sim, TICK), 'lineTelegraph')[0] as number[];
  ok(line[3] < 5.8 + boss.radius + 0.01, `the lane ends where it will stop, at the edge (${line[3].toFixed(2)})`);
  let dazed = 0;
  const ev = run(sim, 2.5, () => { put(p, 0, 8); dazed = Math.max(dazed, boss.stunT); });
  ok(Math.hypot(boss.x, boss.z) < sim.terrain.roomEdge! - boss.radius + 0.05, 'it stays in the arena');
  ok(ev.some((e) => e.t === 'sfx' && e.name === 'bear_crash'), 'it crashes');
  ok(daze ? dazed > 1.8 : dazed === 0, daze ? `dazed ${dazed.toFixed(2)} s when /admin says so` : 'no daze at 0');
}
{
  const { sim, ps: [a, b], boss } = setup({}, 2);
  put(a, 2, 0);
  put(b, 0, 8);
  boss.target = a;
  hold(boss, 'rush');
  const line = fxs(run(sim, TICK), 'lineTelegraph')[0] as number[];
  ok(Math.abs(line[2] - Math.PI / 2) < 0.05, 'its target too close: it rushes whoever is farthest');
}

// ---------------------------------------------------------- swipe
{
  const { sim, ps: [front, back, side], boss } = setup({}, 3);
  const stay = () => { put(front, 3.5, 0); put(back, -3, 0); put(side, 0, 3); };
  stay();
  boss.target = front;
  hold(boss, 'swipe');
  const first = run(sim, TICK, stay);
  const fan = sim.hazards[0] as SweepHazard;
  ok(fan?.k === 'sweep' && Math.abs(fan.angle) < 0.01 && Math.abs(fan.arc - (100 * Math.PI) / 180) < 1e-6 && fan.r === 4.5 && Math.abs(fan.hit - fan.start - 0.8) < 1e-6, 'a fan is marked in front, 0.8 s ahead');
  const ev = [...first, ...run(sim, 2.4, stay)];
  const d = hurts(ev, front);
  ok(d.length === 3 && d[2] > d[0] * 1.5 && d[2] > d[1] * 1.5, `in front: three claws, the last the hardest (${d.join()})`);
  ok(!hurts(ev, back).length && !hurts(ev, side).length, 'behind and beside: untouched');
  ok(!brain(boss).move && !sim.hazards.length, 'over, nothing left on the ground');
}
{
  const { sim, p, boss } = setup();
  put(p, 3, 0);
  boss.target = p;
  hold(boss, 'swipe');
  run(sim, TICK);
  const ev = run(sim, 2.4, () => put(p, -3, 0));
  ok(!hurts(ev, p).length, 'it does not turn after them: stepping round behind dodges all three');
}
{
  const { sim, p, boss } = setup();
  put(p, 3, 0);
  boss.target = p;
  hold(boss, 'swipe');
  boss.enraged = true;
  inside(boss).rampT = 100;
  run(sim, TICK, () => { inside(boss).rampT = 100; });
  const fan = sim.hazards[0] as SweepHazard;
  ok(boss.ramp > 2 && Math.abs(fan.hit - fan.start - 0.8) < 1e-6, 'however fast it has got, the warning takes its full time');
  boss.stunT = 0.3;
  const ev = run(sim, 1.5);
  ok(!sim.hazards.length && !brain(boss).move && !hurts(ev, p).length, 'a stun cancels the move and its warning');
}

// ---------------------------------------------------------- rock
{
  const { sim, ps: [near, far], boss } = setup({}, 2);
  const stay = () => { put(near, 2.5, 0); put(far, -9, 0); };
  stay();
  boss.target = near;
  hold(boss, 'rock');
  const first = run(sim, TICK, stay);
  const rock = sim.hazards[0] as BoulderHazard;
  ok(rock?.k === 'boulder' && Math.hypot(rock.x + 9, rock.z) < 0.05 && rock.r === 2.2 && Math.abs(rock.hit - rock.start - 1.2) < 1e-6, 'a circle under the farthest player, 1.2 s ahead');
  const early = run(sim, 1, stay);
  ok(!hurts([...first, ...early], far).length, 'nothing before it lands');
  const ev = run(sim, 0.8, stay);
  ok(hurts(ev, far).length === 1 && !hurts(ev, near).length, 'it hurts whoever is in the circle');
  ok(!sim.hazards.length, 'and is gone');
}
{
  const { sim, p, boss } = setup();
  put(p, 7, 0);
  boss.target = p;
  hold(boss, 'rock');
  run(sim, TICK);
  ok(!hurts(run(sim, 1.5, () => put(p, 7, 4)), p).length, 'walking out of the circle dodges it');
}
for (const [when, hit] of [[0.2, false], [0.8, true]] as const) {
  const { sim, p, boss } = setup();
  put(p, 7, 0);
  boss.target = p;
  hold(boss, 'rock');
  run(sim, when, () => put(p, 7, 0));
  boss.stunT = 0.3;
  const ev = run(sim, 1.5, () => put(p, 7, 0));
  ok(!!hurts(ev, p).length === hit, hit ? 'stunned after the throw: the rock still lands' : 'stunned while heaving: no throw');
}

// ---------------------------------------------------------- roar
{
  const { sim, ps: [near, far, dasher], boss } = setup({}, 3);
  const stay = () => { put(near, 4, 0); put(far, -10.5, 0); put(dasher, 0, 4); dasher.invulnT = 1; };
  stay();
  boss.target = near;
  hold(boss, 'roar');
  boss.enraged = true;
  run(sim, 0.2, stay);
  ok(!brain(boss).move, 'no roar above 30%');
  boss.hp = boss.maxHp * 0.29;
  const first = run(sim, TICK, stay);
  const circle = fxs(first, 'telegraph')[0] as number[] | undefined;
  ok(!!circle && circle[2] === 8 && circle[3] === 1, 'low: it rears up behind a warning circle');
  const ev = run(sim, 1.1, stay);
  ok(near.slowT > 1.7 && near.slowAmt === 0.4, `near: slowed 40% for 2 s (${near.slowT.toFixed(2)})`);
  ok(far.slowT <= 0 && dasher.slowT <= 0, 'far off, or dashing through it: not slowed');
  ok(ev.some((e) => e.t === 'banner'), 'the first roar is announced');
  ok(boss.bear!.cdMult(boss) === 0.7, 'from now on everything comes round sooner');
  hold(boss);
  brain(boss).cd.rock = 0;
  run(sim, TICK, stay);
  ok(Math.abs(brain(boss).cd.rock - 8 * 0.7) < 1e-6, 'a move waits ×0.7');
  run(sim, 1.5, stay);
  Object.assign(inside(boss), { atkCd: 0, slamCd: 0 });
  put(near, 3, 0);
  run(sim, TICK);
  ok(Math.abs(inside(boss).slamCd - 5 * 0.7) < 1e-6, `its slam too (${inside(boss).slamCd.toFixed(2)})`);
}
{
  // A fight broken off with someone still in the room keeps the roar's effect, like the HP and rage it keeps.
  const { sim, boss } = setup();
  brain(boss).roared = true;
  boss.bear!.reset(sim, boss);
  ok(boss.bear!.cdMult(boss) === 0.7, 'a reset in a room that keeps its HP leaves it fierce');
  sim.players = [];
  boss.bear!.reset(sim, boss);
  ok(boss.bear!.cdMult(boss) === 1, 'an empty room: calm again');
}
{
  const { sim, p, boss } = setup();
  boss.enraged = true;
  boss.hp = boss.maxHp * 0.2;
  const at: number[] = [];
  const banners: number[] = [];
  boss.target = p;
  hold(boss);
  brain(boss).cd.roar = 0;
  for (let t = 0; t < 45; t += TICK) {
    put(p, 4, 0);
    Object.assign(inside(boss), { slamCd: 999, atkCd: 999 });
    Object.assign(brain(boss).cd, { rush: 999, swipe: 999, rock: 999 });
    sim.step(TICK);
    for (const e of sim.drainEvents()) {
      if (e.t === 'sfx' && e.name === 'bear_rise') at.push(t);
      if (e.t === 'banner') banners.push(t);
    }
  }
  ok(at.length === 3 && Math.abs(at[1] - at[0] - 20) < 0.2 && banners.length === 1, `it roars again every 20 s, announced once (${at.map((n) => n.toFixed(1)).join()})`);
}

// ---------------------------------------------------------- rage first, switches, the end
{
  const { sim, p, boss } = setup();
  put(p, 3, 0);
  boss.target = p;
  hold(boss, 'roar');
  boss.hp = boss.maxHp * 0.1;
  run(sim, TICK);
  ok(boss.enraged, 'dropped past both marks at once: it rages first');
}
{
  const { sim, p, boss } = setup({ 'forest_bear.rush.on': 0, 'forest_bear.swipe.on': 0, 'forest_bear.rock.on': 0, 'forest_bear.roar.on': 0 });
  boss.hp = boss.maxHp * 0.2;
  boss.target = p;
  const used = new Set<string>();
  let t = 0;
  run(sim, 30, () => {
    t += TICK;
    put(p, t % 6 > 3 ? 8 : 3, 0);
    const m = brain(boss).move;
    if (m) used.add(m.k);
  });
  ok(used.size === 0, 'switched off: none of them');
}
{
  const { sim, p, boss } = setup();
  put(p, 7, 0);
  boss.target = p;
  hold(boss, 'rock');
  run(sim, 0.7, () => put(p, 7, 0));
  ok(sim.hazards.length === 1, 'a rock in the air');
  sim.hitMonster(p, boss, 1e9);
  ok(!boss.alive && !sim.hazards.length && !hurts(run(sim, 1.5), p).length, 'it dies: nothing left to land');
}
// A hit thrown back at it (the sword's Thorn Armor) kills it in the middle of a move: nothing of the move stays.
for (const move of ['swipe', 'rush', 'rock'] as const) {
  const { sim, p, boss } = setup();
  put(p, 4, 0);
  boss.target = p;
  hold(boss, move);
  run(sim, TICK);
  boss.hp = 1;
  Object.assign(p, { reflect: 50, reflectFlat: 1000, reflectUntil: 1e9 });
  const ev = run(sim, 3, () => { if (boss.alive) put(p, 4, 0); });
  ok(!boss.alive && !sim.hazards.length && hurts(ev, p).length === 1, `thorns kill it mid-${move}: one hit, nothing left (${hurts(ev, p).length})`);
}
applyBalance({});

finish('forest-bear');
