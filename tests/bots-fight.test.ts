// Player bots: monsters fight them back for show (owner 2026-12-06, docs/systems/bots.md "มอนสู้กลับบอท"). Plain Sims, no server.
// - Every ordinary monster kind a bot may hunt, engaged with a stand-in (Monster.engage), uses its moves on it while a real
//   player stands right beside it: the real player gets nothing at all (HP, stun, slow, charm, gold, knockback, hit events).
// - The stand-in's HP bar drops with the hits but never under its floor, and it never dies.
// - Moves already under way when the fight ends (a leap in the air, a shot in flight, a curse ring on the ground) stay harmless.
// - The puppet: the monster it hits walks up to it and swings; a real player within R ends it at once; switch off = as before.
import { finish, ok } from './check';
import { huntable, Puppet, seeded, botCharacterData, type FarmRules } from '../server/botPuppet';
import { Sim } from '../src/shared/sim/Sim';
import { Monster } from '../src/shared/sim/Monster';
import { newCharacterData, type Player } from '../src/shared/sim/Player';
import { ZONES } from '../src/shared/data/zones';
import { MONSTERS, type MonsterDef } from '../src/shared/data/monsters';
import { EnemyShot } from '../src/shared/sim/Projectile';
import { curseLand } from '../src/shared/sim/graveMoves';
import type { SimEvent } from '../src/shared/sim/types';

const FOREST = ZONES['emerald_forest']!;
const DT = 1 / 30;
/** Kinds a bot never hunts (botPuppet SKIP_MOVES): they are never engaged. 'double' = the Ghost Captain's look-alikes. */
const SKIP = new Set(['keg', 'parrot', 'barrel', 'split', 'steal', 'tentacle', 'shade', 'double']);

/** An empty forest Sim: no monsters, no spawners (only what a test puts in). */
function emptySim(): Sim {
  const sim = new Sim(FOREST);
  (sim as unknown as { spawners: unknown[] }).spawners = [];
  sim.monsters.length = 0;
  sim.drainEvents();
  return sim;
}

/** A clear spot to stand on in the forest (a spawn spot's middle, out of any safe area). */
function openSpot(sim: Sim): { x: number; z: number } {
  const s = FOREST.spawns.find((a) => !sim.inSafe(a) && !sim.terrain.isBlocked(a.x, a.z, 1) && !sim.terrain.isBlocked(a.x + 7, a.z, 1))!;
  return { x: s.x, z: s.z };
}

/** Any event that lands on `p`: a flash or hit animation on them, a number over them, anything sent to them alone. */
const touches = (e: SimEvent, p: Player): boolean =>
  (e.t === 'flash' && e.id === p.id) || (e.t === 'anim' && e.id === p.id) || ('to' in e && e.to === p.id && e.t !== 'shake');

/**
 * One monster of `def`, 7 units from a bot body, a real player half a unit beside the body. The monster is engaged for show
 * (moves on), its sight of players turned off so it keeps on the stand-in (the "sees a real player" rule has its own test).
 */
function stage(def: MonsterDef, moves = true) {
  const sim = emptySim();
  const at = openSpot(sim);
  const pup = new Puppet(sim, 1, botCharacterData({ name: 'Stand', classId: 'sword', level: def.levels[0], look: { seed: 5 } }), at);
  const body = pup.body;
  body.face(1, 0);
  const real = sim.addPlayer(newCharacterData('Bystander', 'mage'));
  real.x = at.x;
  real.z = at.z + 0.5;
  real.gold = 5000;
  const area = { monster: def.id, x: at.x + 7, z: at.z, radius: 2, count: 1, respawn: [5, 5] as [number, number] };
  const m = new Monster(sim.newUnitId(), def, def.levels[0], area, at.x + 7, at.z);
  (m as unknown as { aggroRange: number }).aggroRange = 0;
  sim.monsters.push(m);
  m.engage(sim, body, moves);
  sim.drainEvents();
  return { sim, pup, body, real, m };
}

const huntableKinds = Object.values(MONSTERS).filter((d) => d.behavior !== 'boss' && !d.pattern && !d.anchored && !d.brain && !d.spells && !(d.move && SKIP.has(d.move)));

// ---- every kind a bot may hunt: its moves reach the stand-in alone
{
  const moved = new Set<string>();
  for (const def of huntableKinds) {
    const { sim, body, real, m } = stage(def);
    const before = { hp: real.hp, x: real.x, z: real.z, gold: real.gold };
    const floor = Math.round(body.maxHp * 0.8);
    let bad: string | null = null;
    let swings = 0;
    let hurtAt = 0;
    for (let i = 0; i < Math.round(25 / DT); i++) {
      // Keeps at it like a bot hitting it now and then (a real bot's hits also re-engage it).
      if (i % 15 === 0 && m.alive) m.engage(sim, body, true);
      sim.step(DT);
      // Knocked back / pulled / charmed into walking: it moved.
      if (Math.hypot(real.x - before.x, real.z - before.z) > 1e-6) bad ??= 'real player moved';
      for (const e of sim.drainEvents()) {
        if (touches(e, real) && !bad) bad = `${e.t}`;
        if (e.t === 'anim' && e.id === m.id) swings++;
        if (e.t === 'flash' && e.id === body.id && !hurtAt) hurtAt = sim.time;
      }
      if (real.hp !== before.hp || real.stunT > 0 || real.slowT > 0 || real.charmT > 0 || real.gold !== before.gold) bad ??= `state hp ${real.hp}/${before.hp} stun ${real.stunT} slow ${real.slowT} charm ${real.charmT} gold ${real.gold}`;
      if (!body.alive || body.hp < floor) bad ??= `stand-in hp ${body.hp} under floor ${floor}`;
    }
    ok(!bad, `${def.id}: a real player beside the stand-in gets nothing (${bad ?? 'ok'})`);
    ok(swings > 0 && hurtAt > 0, `${def.id}: it goes at the stand-in and hits it (${swings} swings, first hit at ${hurtAt.toFixed(1)} s)`);
    ok(body.alive && body.hp < body.maxHp && body.hp >= floor, `${def.id}: the stand-in's HP bar drops, never under its floor (${body.hp}/${body.maxHp}, floor ${floor})`);
    ok(!sim.players.includes(body), `${def.id}: the stand-in is never in sim.players`);
    if (def.move || def.leap || def.thrown || def.behavior === 'charger') moved.add(def.move ?? (def.leap ? 'leap' : def.thrown ? 'thrown' : 'charge'));
  }
  ok(['chain', 'curse', 'song', 'dive', 'wave', 'bubble', 'spread', 'combo', 'phase', 'shell', 'chainball', 'leap', 'charge'].every((k) => moved.has(k)),
    `every special move kind is covered (${[...moved].join(', ')})`);
}

// ---- a crushing hit: the stand-in stays at its floor, alive
{
  const def = huntableKinds.find((d) => !d.move && !d.shot)!;
  const { sim, body, m } = stage(def);
  m.atk = 1e7;
  for (let i = 0; i < Math.round(10 / DT); i++) {
    if (i % 15 === 0) m.engage(sim, body, true);
    sim.step(DT);
  }
  ok(body.alive && body.hp === Math.round(body.maxHp * 0.8), `a hit for millions: stand-in at its floor, alive (${body.hp}/${body.maxHp})`);
}

// ---- moves under way when the fight for show ends stay harmless
{
  // A leap in the air.
  const leaper = huntableKinds.find((d) => d.leap)!;
  const { sim, body, real, m } = stage(leaper);
  const hp = real.hp;
  let inAir = false;
  for (let i = 0; i < Math.round(15 / DT) && !inAir; i++) {
    m.engage(sim, body, true);
    sim.step(DT);
    inAir = m.state === 'leap';
  }
  ok(inAir, `${leaper.id} leaps at the stand-in`);
  m.leaveStandIn();
  real.x = body.x;
  real.z = body.z;
  for (let i = 0; i < 30; i++) sim.step(DT);
  ok(real.hp === hp, `a leap already in the air when the fight ended lands on nobody real (${real.hp}/${hp})`);
}
{
  // A shot in flight.
  const shooter = huntableKinds.find((d) => d.shot && !d.move)!;
  const { sim, body, real, m } = stage(shooter);
  const hp = real.hp;
  real.x = body.x + 30;
  let shot = false;
  for (let i = 0; i < Math.round(15 / DT) && !shot; i++) {
    m.engage(sim, body, true);
    sim.step(DT);
    shot = sim.projectiles.some((p) => p instanceof EnemyShot && !p.dead);
  }
  ok(shot, `${shooter.id} shoots at the stand-in`);
  m.leaveStandIn();
  const s = sim.projectiles.find((p) => p instanceof EnemyShot && !p.dead)!;
  // The real player steps right into its path, between the shot and the stand-in.
  real.x = (s.x + body.x) / 2;
  real.z = (s.z + body.z) / 2;
  body.x += 50;
  for (let i = 0; i < 60; i++) sim.step(DT);
  ok(real.hp === hp, `a shot already flying when the fight ended passes through a real player (${real.hp}/${hp})`);
}
{
  // A curse ring on the ground.
  const monkey = MONSTERS['ghost_monkey']!;
  const { sim, body, real, m } = stage(monkey);
  real.x = body.x + 30;
  // Its throw is ready at once (from 7 units off, before it walks inside the throw's shortest range).
  (m as unknown as { thrownCd: number }).thrownCd = 0;
  for (let i = 0; i < Math.round(15 / DT) && !sim.hazards.length; i++) {
    m.engage(sim, body, true);
    sim.step(DT);
  }
  const ring = sim.hazards.find((h) => h.k === 'curse');
  ok(!!ring && sim.showHazards.has(ring.id), 'the ghost monkey\'s skull at the stand-in leaves a ring for show');
  m.leaveStandIn();
  if (ring) {
    real.x = ring.x;
    real.z = ring.z;
  }
  for (let i = 0; i < 20; i++) sim.step(DT);
  ok(real.slowT <= 0, 'standing in that ring slows a real player not at all');
  // A ring from an ordinary fight still slows (the old rule untouched).
  const sim2 = emptySim();
  const p2 = sim2.addPlayer(newCharacterData('Cursed', 'sword'));
  const at = openSpot(sim2);
  p2.x = at.x;
  p2.z = at.z;
  curseLand(sim2, at.x, at.z);
  sim2.step(DT);
  ok(p2.slowT > 0, 'a ring from a real fight still slows');
}

// ---- moves switched off: only its plain hit
{
  const leaper = huntableKinds.find((d) => d.leap)!;
  const { sim, body, m } = stage(leaper, false);
  let leapt = false;
  let swung = false;
  for (let i = 0; i < Math.round(15 / DT); i++) {
    if (i % 15 === 0) m.engage(sim, body, false);
    sim.step(DT);
    if (m.state === 'leap') leapt = true;
    for (const e of sim.drainEvents()) if (e.t === 'flash' && e.id === body.id) swung = true;
  }
  ok(!leapt && swung, `moves off: ${leaper.id} walks up and hits, no leap (leap ${leapt}, hit ${swung})`);
}

// ---- a real player's doings end the fight for show at once
{
  const def = huntableKinds.find((d) => !d.move && !d.shot && d.behavior !== 'charger')!;
  // Hit by a real player: it turns on them.
  {
    const { sim, body, real, m } = stage(def);
    for (let i = 0; i < 30; i++) sim.step(DT);
    sim.hitMonster(real, m, 0.01);
    ok(m.standIn === null && m.target === real, 'a real hit: it drops the stand-in and turns on the real player');
    void body;
  }
  // A real player walks into its sight (aggressive kinds).
  const aggro = huntableKinds.find((d) => d.behavior === 'aggressive' && !d.move && d.aggroRange > 2)!;
  {
    const { sim, real, m } = stage(aggro);
    (m as unknown as { aggroRange: number }).aggroRange = aggro.aggroRange;
    real.x = m.x + 1;
    real.z = m.z;
    sim.step(DT);
    ok(m.standIn === null && m.target === real, `${aggro.id} sees a real player: drops the stand-in for them`);
  }
}

// ---- the puppet: fight back on / off, R
const rules = (fightBack: boolean): (() => FarmRules) => () => ({ releaseR: 12, respawnMult: 0.3, fightBack, fightMoves: true });
function farm(fightBack: boolean, seed: number) {
  const sim = new Sim(FOREST);
  for (let i = 0; i < 30; i++) sim.step(DT);
  sim.drainEvents();
  // Tough monsters, so the fight lasts long enough to see them walk up and swing (the bot would kill them in a few shots).
  for (const m of sim.monsters) {
    m.hpOverride = 20000;
    m.retune();
    m.hp = m.maxHp;
  }
  const watcher = sim.addPlayer(newCharacterData('FarAway', 'mage'));
  watcher.x = FOREST.start.x;
  watcher.z = FOREST.start.z;
  const pup = new Puppet(sim, 7, botCharacterData({ name: 'Brawler', classId: 'gunslinger', level: 8, look: { seed } }), { x: 0, z: 0 }, seeded(seed), () => null, rules(fightBack));
  pup.mode = 'farm';
  return { sim, pup, watcher };
}
{
  const { sim, pup, watcher } = farm(true, 31);
  const hpW = watcher.hp;
  let closed = false;
  let hit = false;
  let seen: Monster | null = null;
  let start = Infinity;
  let near = Infinity;
  const exp = watcher.exp;
  const loot = sim.loots.length;
  for (let i = 0; i < Math.round(60 / DT); i++) {
    pup.step(DT);
    sim.step(DT);
    const t = sim.monsters.find((m) => m.target === pup.body && m.alive);
    if (t && !seen) {
      seen = t;
      start = Math.hypot(t.x - pup.body.x, t.z - pup.body.z);
    }
    if (seen?.alive) near = Math.min(near, Math.hypot(seen.x - pup.body.x, seen.z - pup.body.z));
    if (seen?.alive && near < start - 1) closed = true;
    for (const e of sim.drainEvents()) if (e.t === 'flash' && e.id === pup.body.id) hit = true;
    if (!pup.body.alive || pup.body.hp < pup.body.maxHp * 0.6 - 1) break;
  }
  ok(!!seen, 'on: the monster the bot hits turns on it');
  ok(closed, `on: it walks up to the bot (${seen?.def.id} from ${start.toFixed(1)}, nearest ${near.toFixed(1)})`);
  ok(hit, 'on: it hits the bot (flash on the bot)');
  ok(pup.body.alive && pup.body.hp >= pup.body.maxHp * 0.6 - 1, `on: the bot never drops under 60% (${Math.round((pup.body.hp / pup.body.maxHp) * 100)}%)`);
  ok(watcher.hp === hpW && watcher.exp === exp && sim.loots.length === loot, 'on: no EXP, no loot, nobody real hurt');
  ok(!sim.players.includes(pup.body), 'on: the bot body is never in sim.players');

  // A real player walks within R of the fight: every monster on the bot lets go at once.
  for (let i = 0; i < 300 && !sim.monsters.some((m) => m.target === pup.body); i++) {
    pup.step(DT);
    sim.step(DT);
  }
  const foe = sim.monsters.find((m) => m.target === pup.body)!;
  ok(!!foe, 'on: a monster is on the bot');
  const real = sim.addPlayer(newCharacterData('Walker', 'sword'));
  const place = () => {
    real.x = foe.x + 4;
    real.z = foe.z;
  };
  place();
  for (let i = 0; i < 8; i++) {
    place();
    pup.step(DT);
    sim.step(DT);
  }
  ok(sim.monsters.every((m) => m.target !== pup.body && m.standIn !== pup.body), 'a real player within R: every monster leaves the bot at once');
  ok(!huntable(sim, pup.body, foe, 12), 'and the bot may not hit it');

  // Gone: nothing stays on its body.
  pup.mode = 'rest';
  ok(sim.monsters.every((m) => m.standIn !== pup.body), 'resting: no monster on it');
}
{
  const { sim, pup } = farm(false, 31);
  let turned = false;
  let hit = false;
  for (let i = 0; i < Math.round(40 / DT); i++) {
    pup.step(DT);
    sim.step(DT);
    if (sim.monsters.some((m) => m.target === pup.body || m.standIn)) turned = true;
    for (const e of sim.drainEvents()) if (e.t === 'flash' && e.id === pup.body.id) hit = true;
  }
  ok(!turned && !hit, 'off: monsters never turn on the bot or hit it (as before)');
  ok(pup.body.hp < pup.body.maxHp, 'off: its HP bar still dips on its own (as before)');
}

finish('bots-fight');
