// Player bots, PR 5 (docs/systems/bots.md): bots out on the farm maps. Plain Channels and Sims, no server.
// - Sim.quietHit (the bots' only way to hurt a monster): no loot, no EXP, no quest / card event, no share, no aggro, and a
//   kill comes back after respawnMult × the usual time.
// - A monster a real player is fighting (or is near, or hit in the last 10 s) is never touched; a real player walking
//   within R makes the bot let go at once, and the monster then heals back up.
// - The director: bots head out from town to a farm map that suits their level, farm, rest, move on through town.
import { finish, ok } from './check';
import { Channels } from '../server/channels';
import { BotDirector } from '../server/bots';
import { huntable, Puppet, seeded } from '../server/botPuppet';
import { Sim } from '../src/shared/sim/Sim';
import type { Monster } from '../src/shared/sim/Monster';
import { newCharacterData, type Player } from '../src/shared/sim/Player';
import { FLOOR_HUBS, HUB_ID, ZONES } from '../src/shared/data/zones';
import { botMaps, readBotConfig, type BotConfig, type BotRow } from '../src/shared/bots';
import { botCharacterData } from '../server/botPuppet';
import { CLASS_IDS } from '../src/shared/data/classes';
import type { SimEvent } from '../src/shared/sim/types';

const FOREST = 'emerald_forest';
const forest = ZONES[FOREST]!;
const DT = 1 / 30;

/** A farm Sim with its monsters up. */
function farmSim(): Sim {
  const sim = new Sim(forest);
  for (let i = 0; i < 30; i++) sim.step(DT);
  sim.drainEvents();
  return sim;
}
const spawnerOf = (sim: Sim, m: Monster) => (sim as unknown as { spawners: { area: unknown; queue: number[] }[] }).spawners.find((s) => s.area === m.area)!;
const isRewardEvent = (e: SimEvent): boolean => e.t === 'quest' || e.t === 'cardMail' || e.t === 'announce';
const run = (sim: Sim, pup: Puppet | null, secs: number, extra?: () => void): SimEvent[] => {
  const out: SimEvent[] = [];
  for (let i = 0; i < Math.round(secs / DT); i++) {
    pup?.step(DT);
    extra?.();
    sim.step(DT);
    out.push(...sim.drainEvents());
  }
  return out;
};

// ---- Sim.quietHit: a kill with nothing for anyone
{
  const sim = farmSim();
  const watcher = sim.addPlayer(newCharacterData('Watcher', 'sword'));
  const body = new Puppet(sim, 1, botCharacterData({ name: 'Quiet', classId: 'sword', level: 10, look: { seed: 7 } }), sim.spawnPoint()).body;
  const m = sim.monsters.find((x) => x.alive && !x.isBoss)!;
  const lootBefore = sim.loots.length;
  const expBefore = watcher.exp;
  const respawnBefore = spawnerOf(sim, m).queue.length;
  let guard = 0;
  let turned = false;
  const events: SimEvent[] = [];
  while (m.alive && guard++ < 500) {
    sim.quietHit(body, m, 1, 0.3);
    events.push(...sim.drainEvents());
    if (m.target) turned = true;
  }
  ok(!turned, 'quietHit: the monster never turns on the hitter');
  ok(!m.alive, 'quietHit kills in the end');
  ok(m.damageBy.size === 0, 'quietHit adds no damage share (EXP split never sees it)');
  sim.step(DT);
  events.push(...sim.drainEvents());
  ok(sim.loots.length === lootBefore, `a quiet kill drops no loot (${sim.loots.length - lootBefore} new)`);
  ok(watcher.exp === expBefore && body.exp === 0, 'a quiet kill gives no EXP to anyone');
  ok(!events.some(isRewardEvent), 'no quest / cardMail / announce event');
  ok(events.some((e) => e.t === 'text' && 'by' in e && e.by === body.id), 'damage numbers go out tagged with the hitter (own-numbers-only filters them)');
  const sp = spawnerOf(sim, m);
  const due = sp.queue[sp.queue.length - 1]! - sim.time;
  const [lo, hi] = m.area.respawn;
  ok(sp.queue.length === respawnBefore + 1 && due <= hi * 0.3 + 0.1 && due >= lo * 0.3 - DT * 2, `respawn queued at ×0.3 (${due.toFixed(1)} s, normal ${lo}–${hi})`);
}

// ---- a monster a bot hit and let go: it stands while hit, then heals back to full within 5 s (plan §4.5)
{
  const sim = farmSim();
  const body = new Puppet(sim, 9, botCharacterData({ name: 'Letgo', classId: 'mage', level: 10, look: { seed: 8 } }), sim.spawnPoint()).body;
  const m = sim.monsters.find((x) => x.alive && !x.isBoss && x.maxHp > 30)!;
  // Small hits (a big crit could kill it outright and the check below would see a dead one).
  while (m.alive && m.hp > m.maxHp * 0.7) sim.quietHit(body, m, 0.01);
  const at = { x: m.x, z: m.z };
  run(sim, null, 1);
  ok(m.alive && m.hp < m.maxHp && Math.hypot(m.x - at.x, m.z - at.z) < 0.3, 'while it is being hit it stands there hurt (no walking home, no healing)');
  m.holdUntil = 0; // what Puppet.release does
  run(sim, null, 5);
  ok(m.hp >= m.maxHp, `let go: full HP again within 5 s (${Math.round(m.hp)}/${m.maxHp})`);
}

// ---- the same kill by a real player still pays (the change didn't touch hitMonster)
{
  const sim = farmSim();
  const p = sim.addPlayer(newCharacterData('Real', 'sword'));
  p.level = 10;
  const m = sim.monsters.find((x) => x.alive && !x.isBoss)!;
  const exp = p.exp;
  let guard = 0;
  while (m.alive && guard++ < 500) sim.hitMonster(p, m, 50);
  sim.step(DT);
  ok(!m.alive && (p.exp > exp || p.level > 10), 'a real kill still gives EXP');
}

// ---- huntable: what a bot may hit
{
  const sim = farmSim();
  const body = new Puppet(sim, 2, botCharacterData({ name: 'Rules', classId: 'mage', level: 8, look: { seed: 3 } }), sim.spawnPoint()).body;
  const free = sim.monsters.filter((x) => x.alive && !x.isBoss);
  const m = free[0]!;
  ok(huntable(sim, body, m, 12), 'an ordinary monster with nobody about: huntable');
  const p = sim.addPlayer(newCharacterData('Near', 'sword'));
  p.x = m.x + 5;
  p.z = m.z;
  ok(!huntable(sim, body, m, 12), 'a real player within R: not huntable');
  p.x = m.x + 40;
  ok(huntable(sim, body, m, 12), 'the player walked off: huntable again');
  m.target = p;
  ok(!huntable(sim, body, m, 12), 'chasing a real player: not huntable');
  m.target = null;
  m.hitAt = sim.time - 3;
  ok(!huntable(sim, body, m, 12), 'hit by a real player 3 s ago: not huntable');
  m.hitAt = sim.time - 11;
  ok(huntable(sim, body, m, 12), 'last real hit 11 s ago: huntable');
  m.damageBy.set(p.id, 5);
  ok(!huntable(sim, body, m, 12), 'a real player has a share of it: not huntable');
  m.damageBy.clear();
  const boss = new Sim(ZONES[HUB_ID]!).monsters.find((x) => x.isBoss);
  ok(!boss || !huntable(sim, body, boss, 12), 'never a boss');
}

// ---- a monster a real player is fighting is never touched; walking within R makes the bot let go at once
{
  const sim = farmSim();
  const real = sim.addPlayer(newCharacterData('Fighter', 'gunslinger'));
  real.level = 10;
  const pup = new Puppet(sim, 3, botCharacterData({ name: 'Hunter', classId: 'gunslinger', level: 9, look: { seed: 11 } }), sim.spawnPoint(), seeded(4), () => null, () => ({ releaseR: 12, respawnMult: 0.3 }));
  pup.mode = 'farm';
  // The real player takes the monster nearest the bot, from out of R of nobody else's business: they stand on it and hit it.
  const theirs = sim.monsters.filter((x) => x.alive && !x.isBoss).sort((a, b) => Math.hypot(a.x - pup.body.x, a.z - pup.body.z) - Math.hypot(b.x - pup.body.x, b.z - pup.body.z))[0]!;
  real.x = theirs.x + 1.5;
  real.z = theirs.z;
  let touched = false;
  let other: string | null = null;
  const before = new Map<Monster, number>();
  run(sim, pup, 20, () => {
    if (theirs.alive && sim.time % 1 < DT) sim.hitMonster(real, theirs, 0.2);
    real.x = theirs.x + 1.5;
    real.z = theirs.z;
    if (pup.target === theirs) touched = true;
    else if (pup.target) other = pup.target.def.id;
    before.set(theirs, theirs.damageBy.get(real.id) ?? 0);
  });
  ok(!touched, 'the bot never takes the monster a real player is fighting');
  ok(other !== null, `meanwhile it found another one to hunt (${other ?? 'none'})`);
  ok(!theirs.alive || theirs.damageBy.size === 1, 'the real player’s monster: only their damage on it');

  // Its own monster: the real player walks up within R → it lets go before the next think is over.
  // (It may be between monsters right now: let it pick the next one.)
  for (let i = 0; i < 300 && !pup.target; i++) run(sim, pup, DT, () => { real.x = theirs.x + 1.5; real.z = theirs.z; });
  const mine = pup.target!;
  ok(mine !== null, 'it has a monster of its own');
  const events = run(sim, pup, 3);
  ok(events.some((e) => e.t === 'text' && 'by' in e && e.by === pup.body.id), 'the bot hits its own monster (numbers appear)');
  const hurt = mine.alive && mine.hp < mine.maxHp;
  real.x = mine.x + 4;
  real.z = mine.z;
  run(sim, pup, 0.25, () => {
    real.x = mine.x + 4;
    real.z = mine.z;
  });
  ok(pup.target !== mine, 'a real player within R: the bot lets go at once');
  ok(mine.target !== pup.body, 'the monster never targets the bot');
  if (hurt && mine.alive) {
    // Nobody fights it now: it walks home healing, full again within ~5 s (unless the real player picks it up).
    real.x = mine.x + 30;
    run(sim, pup, 5.5, () => {
      real.x = mine.x + 30;
    });
    ok(!mine.alive || mine.hp >= mine.maxHp || mine.damageBy.size > 0, `let go: the monster heals back up (${Math.round(mine.hp)}/${mine.maxHp})`);
  }
  ok(sim.players.length === 1 && !sim.players.includes(pup.body), 'the bot body is never in sim.players');
}

// ---- a whole farm stint: bot kills give nothing, no quest event, the monsters keep coming back
{
  const sim = farmSim();
  const watcher = sim.addPlayer(newCharacterData('FarAway', 'mage'));
  watcher.x = forest.start.x;
  watcher.z = forest.start.z;
  const pup = new Puppet(sim, 4, botCharacterData({ name: 'Grinder', classId: 'sword', level: 10, look: { seed: 21 } }), { x: 0, z: 0 }, seeded(9), () => null, () => ({ releaseR: 12, respawnMult: 0.3 }));
  pup.mode = 'farm';
  const loot = sim.loots.length;
  const exp = watcher.exp;
  let kills = 0;
  const seen = new Set<Monster>();
  const events = run(sim, pup, 90, () => {
    const m = pup.target;
    if (m) seen.add(m);
  });
  for (const m of seen) if (!m.alive) kills++;
  ok(kills > 0, `the bot kills monsters (${kills} in 90 s)`);
  ok(sim.loots.length === loot, 'no loot on the ground from bot kills');
  ok(watcher.exp === exp, 'no EXP for anyone');
  ok(!events.some(isRewardEvent), 'no quest / cardMail / announce event');
  ok(pup.body.hp < pup.body.maxHp && pup.body.hp >= pup.body.maxHp * 0.6 - 1, `its HP bar dips while it fights (${Math.round((pup.body.hp / pup.body.maxHp) * 100)}%, never under 60%)`);
  pup.mode = 'rest';
  const restAt = { x: pup.body.x, z: pup.body.z };
  run(sim, pup, 10);
  ok(pup.target === null && pup.body.x === restAt.x && pup.body.z === restAt.z, 'resting: stands still, no monster');
  ok(pup.body.hp > pup.body.maxHp * 0.6, 'resting: HP comes back');
}

// ---- the director: town → farm map by level → rest → on through town
{
  let clock = Date.UTC(2026, 11, 5, 13);
  const now = () => clock;
  const roster: BotRow[] = Array.from({ length: 30 }, (_, i) => ({
    id: i + 1, name: `Farmer${i + 1}`, classId: CLASS_IDS[i % 3]!, level: i < 20 ? 5 + (i % 5) : 45, habit: 'farm', look: { seed: 500 + i },
    status: 'active', retiredAt: null, lastPlayed: null, createdAt: 0,
  }));
  // Only the floor-1 forest wants bots (4), the towns none.
  const only = Object.fromEntries(botMaps().map((m) => [m.id, m.id === FOREST ? 4 : 0]));
  let cfg: BotConfig = { ...readBotConfig(null), on: true, hours: Array(24).fill(100), maps: only, farmMin: [1, 1], restEvery: [1, 1], restSec: [5, 5] };
  const channels = new Channels(Object.values(ZONES), now);
  const d = new BotDirector(channels, { config: () => cfg, roster: () => roster, realOnline: () => 0 }, now, seeded(77));
  for (let i = 0; i < 30; i++) d.step();
  const live = () => d.live().bots;
  ok(live().length === 4, `bots join for the forest's target (4, got ${live().length})`);
  ok(live().every((b) => b.zone === HUB_ID && b.state === 'town'), 'they come into the game in town (like a login)');
  ok(live().every((b) => roster.find((r) => r.id === b.id)!.level <= forest.levels[1] + 3), 'only levels that suit the forest (no Lv 45)');
  clock += 100_000;
  d.step();
  ok(live().every((b) => b.zone === FOREST && b.state === 'farm'), 'off screen: after the town stop they are in the forest, farming');
  ok(channels.channels(FOREST).length === 0, 'bots alone never open a farm CH');

  // A real player in the forest: bodies there, farming among the monsters, none in sim.players.
  const c = channels.place(FOREST)!;
  for (let i = 0; i < 30; i++) c.sim.step(DT);
  d.entering(c.sim);
  const real = c.sim.addPlayer(newCharacterData('Visitor', 'sword'), HUB_ID);
  d.step();
  d.frame(DT);
  const bodies = d.bodiesIn(c.sim);
  ok(bodies.length > 0 && bodies.length === d.countIn(FOREST, c.ch), `bodies in the forest CH with the real player (${bodies.length})`);
  ok(!c.sim.players.some((p) => bodies.includes(p as Player)), 'bodies never in sim.players');
  ok(d.countIn(FOREST, c.ch) + c.sim.players.length <= 20, 'real + bots ≤ 20');
  const lootBefore = c.sim.loots.length;
  const evs: SimEvent[] = [];
  for (let i = 0; i < 30 * 20; i++) {
    d.frame(DT);
    c.sim.step(DT);
    evs.push(...c.sim.drainEvents());
  }
  ok(evs.some((e) => e.t === 'text' && 'by' in e && bodies.some((b) => b.id === e.by)), 'the bodies fight (their numbers show)');
  ok(c.sim.loots.length === lootBefore && !evs.some(isRewardEvent), 'no loot, no quest event from them');
  ok(c.sim.monsters.every((m) => !m.target || m.target === real), 'monsters only ever target the real player');

  // Rest, then the stint ends (1 min here): on to town (or another farm map through town).
  clock += 61_000;
  d.step();
  ok(live().some((b) => b.state === 'rest') || live().some((b) => b.zone !== FOREST), 'after a minute of farming: a rest');
  clock += 10_000;
  d.step();
  // Walking to the gate takes a while on screen; give them time.
  for (let i = 0; i < 30 * 60 && live().some((b) => b.zone === FOREST); i++) {
    d.frame(DT);
    c.sim.step(DT);
  }
  ok(live().some((b) => b.zone === HUB_ID), `stint over: back through the gate to town (${live().map((b) => b.zone).join(', ')})`);
  ok(live().filter((b) => b.zone === HUB_ID).every((b) => b.state === 'town'), 'in town again: state town');

  // Floor 2: a Lv 45 is only ever meant for floor-2 maps.
  cfg = { ...cfg, maps: Object.fromEntries(botMaps().map((m) => [m.id, m.id === 'shipwreck_beach' ? 2 : 0])) };
  for (let i = 0; i < 40; i++) d.step();
  const beach = live().filter((b) => roster.find((r) => r.id === b.id)!.level === 45);
  ok(beach.length > 0 && beach.every((b) => b.zone === FLOOR_HUBS[2] || b.zone === 'shipwreck_beach'), 'a Lv 45 goes to the floor-2 town / beach');
  ok(live().every((b) => roster.find((r) => r.id === b.id)!.level === 45 || ZONES[b.zone]!.floor !== 2), 'no low level on floor 2');

  cfg = { ...cfg, on: false, drainMin: 0 };
  d.step();
  ok(d.count === 0, 'switch off: everyone leaves, farm maps too');
}

finish('bots-farm');
