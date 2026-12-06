// The Ghost Captain's hide-and-seek fog and his bell's ghost sirens (owner 2026-12-06, src/shared/sim/ghostCaptain.ts):
// look-alikes that can't be told apart (down to what the snapshot sends), the right ring lifts the fog, a wrong one blows up,
// no pick = no end, none can be hit, the arena-wide drain, his other moves while hidden, sirens pulling players, the switches.
// On real Sims, no server; the snapshot entries through server/monsterSnap.ts (what world.ts sends).
import { finish, ok } from './check';
import { BOSS_ROOMS, arenaRadius } from '../src/shared/data/zones';
import { applyBalance, checkBalance, mergeBalance } from '../src/shared/balance';
import { moveSections } from '../src/shared/mobCatalog';
import { MONSTERS } from '../src/shared/data/monsters';
import { Sim } from '../src/shared/sim/Sim';
import type { Monster } from '../src/shared/sim/Monster';
import type { Player } from '../src/shared/sim/Player';
import type { FogHazard, GhostCaptainBrain, GhostMarkHazard } from '../src/shared/sim/ghostCaptain';
import type { SimEvent } from '../src/shared/sim/types';
import { mv } from '../src/shared/sim/beachMoves';
import { IDLE_INTENT, type Intent } from '../src/shared/sim/types';
import { monsterShown, monsterSnap } from '../server/monsterSnap';

const TICK = 1 / 30;
const ROOM = BOSS_ROOMS.ghost_ship_graveyard;
const C = ROOM.boss!;
const HP = 1e9;
const MOVES = ['fog', 'bell', 'warp', 'shade', 'drain', 'sword', 'crew', 'cannon', 'hide', 'siren'] as const;
type Move = (typeof MOVES)[number];

function set(moves: Record<string, number>): void {
  const b = mergeBalance({});
  Object.assign(b.moves, moves);
  const c = checkBalance(b, true);
  if ('error' in c) throw new Error(c.error);
  applyBalance(c.tuning!);
}
/** Only `on` of his moves; his fog first thing. */
function only(on: Move[], more: Record<string, number> = {}): void {
  const m: Record<string, number> = {};
  for (const k of MOVES) m[`ghost.${k}On`] = on.includes(k) ? 1 : 0;
  m['ghost.swordFirst'] = 0;
  m['ghost.crewFirst'] = 0;
  set({ ...m, ...more });
}
function tough(sim: Sim, x: number, z: number): Player {
  const p = sim.addPlayer({ name: 'H', classId: 'sword', level: 70, exp: 0, gold: 0, equipment: {}, bag: [] });
  p.stats.maxHp = HP;
  p.hp = HP;
  p.stats.def = 0;
  p.stats.hpRegen = 0;
  p.stats.crit = 0;
  p.x = x;
  p.z = z;
  return p;
}
function room(px = 3): { sim: Sim; cap: Monster; p: Player; brain: () => GhostCaptainBrain } {
  const sim = new Sim(ROOM, { keys: 1 });
  const cap = sim.monsters.find((m) => m.isBoss)!;
  const p = tough(sim, cap.x + px, cap.z);
  cap.target = p;
  cap.state = 'chase';
  return { sim, cap, p, brain: () => cap.ghostCaptain! };
}
let events: SimEvent[] = [];
function run(sim: Sim, secs: number, each?: () => void, intent?: (q: Player) => Intent): void {
  for (let n = 0; n < Math.round(secs / TICK); n++) {
    each?.();
    sim.step(TICK, (q) => intent?.(q) ?? IDLE_INTENT);
    events.push(...sim.drainEvents());
  }
}
const place = (u: { x: number; z: number }, x: number, z: number) => () => {
  u.x = x;
  u.z = z;
};
const marks = (sim: Sim, kind?: GhostMarkHazard['kind']): GhostMarkHazard[] =>
  sim.hazards.filter((h): h is GhostMarkHazard => h.k === 'gmark' && (!kind || h.kind === kind));
const fogOf = (sim: Sim): FogHazard | undefined => sim.hazards.find((h): h is FogHazard => h.k === 'fog');
const doubles = (sim: Sim) => sim.monsters.filter((m) => m.alive && m.def.id === 'ghost_double');
/** Until his look-alikes stand and their rings are open (players held where `each` puts them). */
function untilSeek(sim: Sim, brain: () => GhostCaptainBrain, each?: () => void): void {
  for (let n = 0; n < 15 / TICK && !brain()?.lookAlikes.length; n++) run(sim, TICK, each);
  run(sim, mv('ghost.fogIn') + mv('ghost.pickDelay') + 0.1, each);
}
/** Where a player stands to be in no ring: the arena's middle (the rings are out at the arena's edge). */
const middle = (p: Player) => place(p, C.x, C.z);

// ---- his fog: he leaves the field and his look-alikes stand round the arena
{
  only(['fog', 'hide']);
  const { sim, cap, p, brain } = room();
  untilSeek(sim, brain, middle(p));
  const f = fogOf(sim)!;
  const alike = brain().lookAlikes;
  ok(!!f && cap.veiled && cap.untargetable, 'fog up: he is off the field and can\'t be hit');
  ok(alike.length === mv('ghost.decoys') + 1 && doubles(sim).length === alike.length, `${mv('ghost.decoys')} look-alikes + his real spot (${alike.length})`);
  ok(alike.filter((d) => d.real).length === 1, 'exactly one is him');
  ok(marks(sim, 'pick').length === alike.length, 'a ring round each');
  ok(!f.dr && f.bx === undefined, 'no drain line round him (it would show where he is)');
  ok(alike.every((d) => d.s.untargetable), 'none of them can be hit');
  // A hit on any does nothing, on him neither.
  const hps = alike.map((d) => d.s.hp);
  for (const d of alike) sim.hitMonster(p, d.s, 50);
  sim.hitMonster(p, cap, 50);
  ok(alike.every((d, i) => d.s.hp === hps[i]) && cap.hp === cap.maxHp, 'hits pass them by');
}

// ---- what a browser gets can't tell them apart
{
  only(['fog', 'hide', 'sword', 'bell', 'cannon'], { 'ghost.cannonAt': 0.95, 'ghost.swordCd': 3, 'ghost.bellCd': 3, 'ghost.cannonCd': 3, 'ghost.moveGap': 0 });
  const { sim, cap, p, brain } = room();
  cap.hp = cap.maxHp * 0.6;
  untilSeek(sim, brain, middle(p));
  events = [];
  run(sim, 15, middle(p));
  const shown = sim.monsters.filter(monsterShown);
  ok(!shown.includes(cap), 'his own entry is not sent at all while hidden');
  const alike = brain().lookAlikes.map((d) => d.s);
  const strip = (m: Monster) => {
    const { id: _id, x: _x, z: _z, fx: _fx, fz: _fz, ...rest } = monsterSnap(m, sim.time, p.id);
    return JSON.stringify({ ...rest, def: m.def.id, lv: m.level, mhp: m.maxHp });
  };
  const looks = new Set(alike.map(strip));
  ok(looks.size === 1, `every look-alike's entry is the same but for id and spot (${[...looks].join(' | ')})`);
  ok(alike.every((s) => s.hp === cap.hp && s.maxHp === cap.maxHp && s.level === cap.level), 'his HP and level on every one');
  ok(MONSTERS.ghost_double.name === MONSTERS.ghost_captain.name && MONSTERS.ghost_double.nameTh === MONSTERS.ghost_captain.nameTh, 'his names on every one');
  const rings = marks(sim, 'pick').map(({ id: _id, x: _x, z: _z, ...rest }) => JSON.stringify(rest));
  ok(new Set(rings).size === 1, 'their rings alike too');
  // His other moves while hidden still come, and send nothing on him.
  const sfx = new Set(events.filter((e) => e.t === 'sfx').map((e) => (e as { name: string }).name));
  ok(cap.veiled && ['ghost_sword', 'boss_slam', 'ghost_cannon'].every((n) => sfx.has(n)), `sword, bell and cannon still come while he hides (${[...sfx].join()})`);
  ok(!events.some((e) => e.t === 'anim' && e.id === cap.id), 'no swing of his own goes out');
  ok(!events.some((e) => e.t === 'fx' && e.name === 'sprite' && e.args[5] === cap.id), 'no effect stuck to him');
  // Which one is him moves around from fight to fight (so neither the ids nor the order say).
  const spots = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const r = room();
    untilSeek(r.sim, r.brain, middle(r.p));
    spots.add(r.brain().lookAlikes.findIndex((d) => d.real));
  }
  ok(spots.size >= 2, `his place among them changes (${[...spots].join()})`);
}

// ---- no pick: the fog never lifts, the drain takes the whole arena
{
  only(['fog', 'hide', 'drain']);
  const { sim, cap, p, brain } = room();
  untilSeek(sim, brain, middle(p));
  const hp0 = p.hp;
  run(sim, mv('ghost.fogSec') + 30, middle(p));
  ok(!!fogOf(sim) && cap.veiled && brain().lookAlikes.length === mv('ghost.decoys') + 1, 'nobody picks: the fog stays, so do they');
  ok(p.hp < hp0, 'in the arena\'s middle (near nothing): still drained');
  const per = mv('ghost.drainAllMult') * cap.atk;
  const times = (hp0 - p.hp) / per;
  ok(times > 25 && times < 50, `about once a second (${times.toFixed(1)} drains in ~37 s)`);
}
{
  // Drain off: standing in the middle beside where he is parked, nothing hurts (he neither hits nor warps).
  only(['fog', 'hide', 'warp']);
  const { sim, cap, p, brain } = room();
  untilSeek(sim, brain, middle(p));
  const hp0 = p.hp;
  let faded = false;
  run(sim, 20, () => {
    middle(p)();
    if (cap.fade) faded = true;
  });
  ok(cap.veiled && p.hp === hp0 && !faded, 'while hidden he stands: no hits, no warp');
}

// ---- a wrong ring: it warns, blows up on who is in it, and that look-alike is gone
{
  only(['fog', 'hide'], { 'ghost.decoyWarn': 0.6 });
  const { sim, cap, p, brain } = room();
  untilSeek(sim, brain, middle(p));
  const fake = brain().lookAlikes.find((d) => !d.real)!.s;
  const stand = place(p, fake.x + 0.5, fake.z);
  const hp0 = p.hp;
  run(sim, 0.2, stand);
  const blast = marks(sim, 'blast');
  ok(blast.length === 1 && Math.hypot(blast[0].x - fake.x, blast[0].z - fake.z) < 0.01, 'stepped in: its ring turns to a blast warning');
  ok(p.hp === hp0, 'not before the warning is up');
  run(sim, 0.7, stand);
  const one = mv('ghost.decoyMult') * cap.atk;
  ok(p.hp < hp0 && hp0 - p.hp > one * 0.7 && hp0 - p.hp < one * 1.4, `then it blows up (${hp0 - p.hp} ~ ${Math.round(one)})`);
  ok(!fake.alive && brain().lookAlikes.length === mv('ghost.decoys'), 'and that one is gone, one fewer left');
  ok(!!fogOf(sim) && cap.veiled, 'the fog stays: he is not found');
  ok(p.exp === 0 && sim.loots.length === 0, 'no reward for a look-alike');
}

// ---- the right ring: the fog lifts for everyone, he is back there
{
  only(['fog', 'hide', 'drain']);
  const { sim, cap, p, brain } = room();
  const q = tough(sim, C.x, C.z);
  untilSeek(sim, brain, () => {
    middle(p)();
    middle(q)();
  });
  const real = brain().lookAlikes.find((d) => d.real)!.s;
  const at = { x: real.x, z: real.z };
  // Tick by tick, so he is looked at the moment he is found (after that he fights and gets shoved about).
  for (let i = 0; i < 8 && fogOf(sim); i++)
    run(sim, 0.025, () => {
      middle(p)();
      place(q, at.x + 0.5, at.z)();
    });
  ok(!fogOf(sim) && !cap.veiled && !cap.untargetable, 'found: the fog lifts at once, he is back and can be hit');
  ok(Math.hypot(cap.x - at.x, cap.z - at.z) < 1.5, 'where his ring was (the player standing on him shoves him a little)');
  ok(Math.hypot(at.x - C.x, at.z - C.z) > arenaRadius(sim.zone) - mv('ghost.pickEdge') - 1, 'out at the arena edge');
  ok(doubles(sim).length === 0 && !marks(sim, 'pick').length && !marks(sim, 'blast').length, 'the other look-alikes and every ring go');
  ok(sim.monsters.filter(monsterShown).includes(cap), 'his entry is sent again');
  const hp0 = cap.hp;
  sim.hitMonster(p, cap, 2);
  ok(cap.hp < hp0, 'and he takes hits');
  // His fog comes back on its own cooldown, not at once.
  run(sim, mv('ghost.fogCd') * 0.5);
  ok(!fogOf(sim), 'no fog straight back');
  run(sim, mv('ghost.fogCd') * 0.6 + 2);
  ok(!!fogOf(sim), 'the fog comes back on its cooldown');
}

// ---- fight over while hidden: fog, look-alikes, rings gone, he is back
{
  only(['fog', 'hide']);
  const { sim, cap, p, brain } = room();
  untilSeek(sim, brain, middle(p));
  // Everyone down with the boss-room wait on (bossWipeKeepHp): he waits as he is, still hidden, for a feather.
  p.alive = false;
  p.hp = 0;
  run(sim, 2);
  ok(!!fogOf(sim) && cap.veiled && doubles(sim).length === mv('ghost.decoys') + 1, 'everyone down, the room waits: all stays as it is');
  // Nobody left in the room: the fight is over.
  sim.removePlayer(p);
  run(sim, 2);
  ok(!fogOf(sim) && doubles(sim).length === 0 && !marks(sim).length && !cap.veiled, 'room empty: fog, look-alikes and rings go, he is back');
}
{
  // His target goes down while a partner is still up: all stays, and the partner can still find him.
  only(['fog', 'hide']);
  const { sim, cap, p, brain } = room();
  const q = tough(sim, C.x, C.z);
  const hold = () => {
    middle(p)();
    middle(q)();
  };
  untilSeek(sim, brain, hold);
  ok(cap.target === p, 'p is his target');
  p.alive = false;
  p.hp = 0;
  let lifted = false;
  run(sim, 3, () => {
    middle(q)();
    if (!fogOf(sim) || !cap.veiled) lifted = true;
  });
  ok(!lifted && brain().lookAlikes.length === mv('ghost.decoys') + 1, 'his target down, a partner up: fog and look-alikes stay');
  const real = brain().lookAlikes.find((d) => d.real)!.s;
  run(sim, 0.2, place(q, real.x + 0.5, real.z));
  ok(!fogOf(sim) && !cap.veiled, 'the partner finds him: the fog lifts');
}
{
  // His death takes them too (hard to reach while hidden, but whatever ends him).
  only(['fog', 'hide']);
  const { sim, p, brain } = room();
  untilSeek(sim, brain, middle(p));
  brain().remove(sim, sim.monsters.find((m) => m.isBoss)!);
  run(sim, 1.2);
  ok(!fogOf(sim) && doubles(sim).length === 0 && !marks(sim).length && !sim.monsters.find((m) => m.isBoss)!.veiled, 'he dies: fog, look-alikes and rings go, his death is seen');
}

// ---- his bell calls ghost sirens: they pull players to them, a dash breaks it, killing one stops it
{
  only(['bell', 'siren'], { 'ghost.bellCount': 2 });
  const { sim, cap, p } = room(6);
  let sirens: Monster[] = [];
  for (let n = 0; n < 10 / TICK && !sirens.length; n++) {
    run(sim, TICK, place(p, cap.x + 6, cap.z));
    sirens = sim.monsters.filter((m) => m.alive && m.def.id === 'ghost_siren');
  }
  ok(sirens.length === 2 && sirens.every((s) => s.summoned), `his bell calls ghost sirens (${sirens.length})`);
  ok(!sim.monsters.some((m) => m.def.id === 'ghost_sailor'), 'no sailors');
  cap.stunT = 1e3;
  const s = sirens[0];
  sirens[1].alive = false;
  for (let n = 0; n < 15 / TICK && p.charmT <= 0; n++) {
    run(sim, TICK, () => {
      // Out of her melee reach, inside her song.
      p.x = s.x + 4;
      p.z = s.z;
    });
  }
  ok(p.charmT > 0 && p.charmBy === s, 'her song pulls the player to her');
  const d0 = Math.hypot(p.x - s.x, p.z - s.z);
  run(sim, 0.4, undefined, (q) => (q === p ? { ...IDLE_INTENT, move: { x: 1, z: 0 } } : IDLE_INTENT));
  ok(Math.hypot(p.x - s.x, p.z - s.z) < d0 - 0.3, 'charmed, they walk to her');
  p.cd.dash = 0;
  run(sim, TICK, undefined, (q) => (q === p ? { ...IDLE_INTENT, dash: true, move: { x: 1, z: 0 } } : IDLE_INTENT));
  run(sim, 0.1);
  ok(p.charmT === 0 && p.charmBy === null, 'a dash breaks it');
  // Charmed again, then she is killed: the pull stops.
  for (let n = 0; n < 15 / TICK && p.charmT <= 0; n++) run(sim, TICK, place(p, s.x + 4, s.z));
  ok(p.charmT > 0, 'charmed again');
  sim.hitMonster(p, s, 1e7);
  run(sim, TICK);
  ok(!s.alive && p.charmBy === null, 'killed: her pull stops');
  ok(p.exp === 0, 'a siren he called gives no EXP');
}
{
  // The crew order sends his sirens charging; one killed on the way blows nothing.
  only(['bell', 'siren', 'crew'], { 'ghost.bellCount': 2, 'ghost.crewCd': 120, 'song.cd': 60 });
  const { sim, cap, p } = room(7);
  let rushed: Monster[] = [];
  for (let n = 0; n < 12 / TICK && !rushed.length; n++) {
    run(sim, TICK, place(p, C.x + 7, C.z));
    rushed = sim.monsters.filter((m) => m.alive && m.ghostRush);
  }
  ok(rushed.length === 2 && rushed.every((m) => m.def.id === 'ghost_siren'), `the crew order sends his sirens (${rushed.length})`);
  cap.stunT = 1e3;
  for (const m of rushed) sim.hitMonster(p, m, 1e7);
  const hp0 = p.hp;
  run(sim, 7, place(p, C.x + 7, C.z));
  ok(p.hp === hp0, 'killed on the way: no blast');
}

// ---- switches off: the old fog and sailors
{
  only(['fog', 'bell', 'shade'], { 'ghost.bellCount': 2 });
  const { sim, cap, p, brain } = room(6);
  let f: FogHazard | undefined;
  run(sim, 12, () => {
    place(p, cap.x + 6, cap.z)();
    f ??= fogOf(sim);
  });
  ok(!!f && f.end - f.hit === mv('ghost.fogSec'), 'hide-and-seek off: the fog lasts its time');
  ok(!brain().lookAlikes.length && !cap.veiled && doubles(sim).length === 0, 'no look-alikes, he stays');
  ok(sim.monsters.some((m) => m.def.id === 'ghost_shade') || sim.monsters.some((m) => m.def.id === 'ghost_sailor'), 'the old shades / sailors');
  ok(!sim.monsters.some((m) => m.def.id === 'ghost_siren'), 'sirens off: no sirens');
}

// ---- /admin
{
  applyBalance({});
  ok(mv('ghost.hideOn') === 1 && mv('ghost.sirenOn') === 1, 'both on in the code');
  ok(mv('ghost.decoys') === 3 && mv('ghost.decoyMult') === 1.2 && mv('ghost.drainAllMult') === 0.3, 'the owner\'s numbers in the code');
  const keys = moveSections(MONSTERS.ghost_captain).flatMap((s) => s.keys);
  ok(['ghost.hideOn', 'ghost.decoys', 'ghost.pickRadius', 'ghost.decoyWarn', 'ghost.decoyMult', 'ghost.drainAllMult', 'ghost.sirenOn'].every((k) => keys.includes(k)), 'all on his /admin panel');
  ok(moveSections(MONSTERS.ghost_double).some((s) => s.keys.includes('ghost.decoyMult')), 'and on the look-alike\'s');
}

applyBalance({});
finish('ghost-hide');
