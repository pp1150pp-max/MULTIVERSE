// Player bots, PR 3 (docs/systems/bots.md): the BotDirector with plain Channels and Sims, no server. Placing real players
// ignores bots, a CH with only bots never gets (or keeps) a Sim, bodies exist only where real players are, real + bots
// never pass 20 in a CH, the CH window and "ในแมพนี้" count bots, the hour graph / switch / caps, and what a bot wears.
import { finish, ok } from './check';
import { Channels } from '../server/channels';
import { BotDirector, thaiHour } from '../server/bots';
import { botCharacterData, botGear, clearLine, Puppet, seeded } from '../server/botPuppet';
import { Sim } from '../src/shared/sim/Sim';
import { newCharacterData } from '../src/shared/sim/Player';
import { HUB_ID, ZONES } from '../src/shared/data/zones';
import { hasChannels, CH_SOLO_CAP } from '../src/shared/channels';
import { botMaps, readBotConfig, type BotConfig, type BotRow } from '../src/shared/bots';
import { CLASS_IDS } from '../src/shared/data/classes';

let clock = Date.UTC(2026, 11, 5, 13); // 20:00 Thai time
const now = () => clock;
const zones = Object.values(ZONES);
const hub = ZONES[HUB_ID]!;
ok(hasChannels(hub), 'the hub has channels in the code (CODE_HUB_CHANNELS)');

const roster: BotRow[] = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1, name: `Tester${i + 1}`, classId: CLASS_IDS[i % 3]!, level: 8 + (i % 5), habit: 'town', look: { seed: 1000 + i },
  status: 'active', retiredAt: null, lastPlayed: null, createdAt: 0,
}));
// Towns only here (PR 3): no bot is meant for a farm map (PR 5 has its own tests, tests/bots-farm.test.ts).
const noFarms = Object.fromEntries(botMaps().filter((m) => !m.town).map((m) => [m.id, 0]));
let cfg: BotConfig = { ...readBotConfig(null), on: true, hours: Array(24).fill(100), maps: { ...noFarms } };
const played: number[] = [];
const make = (ch: Channels, were: number[] = []) => new BotDirector(ch, {
  config: () => cfg, roster: () => roster, realOnline: () => 0, played: (id) => played.push(id),
}, now, seeded(42), were);

// ---- the Thai hour (the server clock may be UTC)
ok(thaiHour(Date.UTC(2026, 0, 1, 17)) === 0 && thaiHour(Date.UTC(2026, 0, 1, 12)) === 19, 'Thai hour = UTC+7');

// ---- what a bot wears: same bot, same level → same gear; always a weapon
const g1 = botGear(roster[0]!);
const g2 = botGear(roster[0]!);
ok(!!g1.weapon && g1.weapon.baseId === g2.weapon!.baseId && g1.weapon.rarity === g2.weapon!.rarity, 'gear comes from the seed (same every time)');
ok(Object.values(botGear({ classId: 'mage', level: 30, look: { seed: 9 } })).every((it) => it!.level <= 30), 'no piece above the bot’s level');
const data = botCharacterData({ ...roster[0]!, level: 30 });
ok(data.level === 30 && data.name === 'Tester1', 'the character is the roster’s name and level');

// ---- channels: none running on the hub at first
const channels = new Channels(zones, now);
const d = make(channels);
ok(channels.channels(HUB_ID).length === 0, 'no hub channel open with nobody in it');
for (let i = 0; i < 40; i++) d.step();
ok(d.count === 10, `bots join up to the town target (10), one step at a time (got ${d.count})`);
ok(played.length === d.count, 'each bot that came online is noted (last_played)');
ok(channels.channels(HUB_ID).length === 0, 'bots alone never open a CH: still no Sim');
ok(!roster.some((b) => b.level < 41 && d.live().bots.some((x) => x.id === b.id && x.zone !== HUB_ID)), 'low levels stay out of the floor-2 town');
d.frame(0.05);
ok(d.live().bots.every((b) => !b.shown), 'no real player anywhere: every bot is off screen (no body)');
const offCh = d.live().bots[0]!.ch;
ok(channels.list(HUB_ID, (ch) => d.countIn(HUB_ID, ch)).find((r) => r.ch === offCh)!.n === d.countIn(HUB_ID, offCh), 'the CH window counts off-screen bots in a CH with no Sim');

// ---- a real player arrives: bodies appear (older ids than theirs), in that Sim only, never in sim.players
const c1 = channels.place(HUB_ID)!;
d.entering(c1.sim);
const real1 = c1.sim.addPlayer(newCharacterData('RealOne', 'sword'));
d.step();
d.frame(0.05);
const bodies = d.bodiesIn(c1.sim);
ok(bodies.length > 0 && bodies.length === d.countIn(HUB_ID, c1.ch), `bodies in the real player’s CH (${bodies.length})`);
ok(c1.sim.players.length === 1 && c1.sim.players[0] === real1, 'bodies are never in sim.players');
ok(bodies.every((b) => b.id < real1.id), 'bodies made before the newcomer: older ids, like people already there');
ok(d.countInSim(c1.sim) + c1.sim.players.length === bodies.length + 1, '"ในแมพนี้" = real players + bots in the CH');
ok(bodies.every((b) => b.maxHp > 0 && b.hp === b.maxHp && !!b.equipment.weapon), 'bodies look like players (HP, weapon)');

// ---- placing real players ignores bots: CH1 has 1 real + bots, CH2 has 2 real → a newcomer goes to CH1
const c2 = channels.ensure(HUB_ID, 2)!;
c2.sim.addPlayer(newCharacterData('RealTwo', 'mage'));
c2.sim.addPlayer(newCharacterData('RealThree', 'mage'));
d.step();
ok(channels.count(c1) === 1 && d.countIn(HUB_ID, c1.ch) > 0, 'CH1: one real player plus bots');
ok(channels.place(HUB_ID) === c1, 'placing picks the CH with the fewest REAL players (bots not counted)');

// ---- real + bots never past 20 in a CH
for (let i = 0; i < 15; i++) c1.sim.addPlayer(newCharacterData(`Crowd${i}`, 'gunslinger'));
d.step();
ok(channels.count(c1) + d.countIn(HUB_ID, c1.ch) <= CH_SOLO_CAP, `real + bots ≤ ${CH_SOLO_CAP} (${channels.count(c1)} + ${d.countIn(HUB_ID, c1.ch)})`);
const row = channels.list(HUB_ID, (ch) => d.countIn(HUB_ID, ch)).find((r) => r.ch === c1.ch)!;
ok(row.n <= CH_SOLO_CAP && row.n === channels.count(c1) + d.countIn(HUB_ID, c1.ch), 'the CH window row is real + bots, never past 20');

// ---- the last real player leaves: the CH closes as before (bots don't hold it) and the bodies go
for (const p of [...c1.sim.players]) c1.sim.removePlayer(p);
for (const p of [...c2.sim.players]) c2.sim.removePlayer(p);
const closed = channels.sweep();
ok(closed.length === 2 && channels.channels(HUB_ID).length === 0, 'empty CHs close even with bots assigned to them');
d.frame(0.05);
ok(d.bodiesIn(c1.sim).length === 0 && d.live().bots.every((b) => !b.shown), 'bodies dropped with the Sim: bots off screen again');
ok(d.count > 0, 'the bots themselves stay online (off screen)');

// ---- bodies walk (a straight, clear line) and never stand on a gate
const c3 = channels.place(HUB_ID)!;
d.entering(c3.sim);
c3.sim.addPlayer(newCharacterData('Walker', 'sword'));
d.frame(0.05);
const b0 = d.bodiesIn(c3.sim)[0]!;
const start = { x: b0.x, z: b0.z };
for (let i = 0; i < 30 * 120; i++) d.frame(1 / 30);
ok(Math.hypot(b0.x - start.x, b0.z - start.z) > 0.5 || d.bodiesIn(c3.sim).some((b) => b.moving), 'bodies walk around town');
ok(d.bodiesIn(c3.sim).every((b) => !c3.sim.terrain.isBlocked(b.x, b.z, 0.3)), 'nobody stands inside a wall');
ok(d.bodiesIn(c3.sim).every((b) => hub.portals.every((g) => Math.hypot(g.x - b.x, g.z - b.z) >= 3)), 'nobody stands on a gate');
const p = new Puppet(c3.sim, 999, botCharacterData(roster[1]!), c3.sim.spawnPoint(), seeded(3));
ok(!c3.sim.players.includes(p.body), 'a Puppet is never added to the Sim’s players');
const sp = c3.sim.spawnPoint();
ok(clearLine(c3.sim, sp, sp) && !clearLine(c3.sim, sp, hub.start), 'line check: a free spot is clear, a line into the fountain is not');

// ---- the hour graph: 0% → they leave, one per step
cfg = { ...cfg, hours: Array(24).fill(0) };
for (let i = 0; i < 40; i++) d.step();
ok(d.count === 0, 'hour graph at 0% → every bot leaves over the steps');

// ---- caps: total and per CH
cfg = { ...cfg, hours: Array(24).fill(100), total: 3 };
for (let i = 0; i < 40; i++) d.step();
ok(d.count === 3, `total cap 3 (got ${d.count})`);
cfg = { ...cfg, total: 60, perChTown: 2, maps: { ...noFarms, [HUB_ID]: 4 } };
for (let i = 0; i < 40; i++) d.step();
ok(d.count === 4 && d.live().maps.every((m) => m.bots <= 2), `per map 4, per CH 2 (got ${d.count})`);

// ---- the switch off: all gone at the next step
cfg = { ...cfg, on: false, drainMin: 0 };
d.step();
ok(d.count === 0, 'switch off → every bot leaves');

// ---- back after a restart: the bots online before come back first (within the return window)
cfg = { ...cfg, on: true, maps: { ...noFarms }, perChTown: 10 };
const d2 = make(new Channels(zones, now), [5, 6, 7]);
clock += 5 * 60_000;
d2.step();
ok([5, 6, 7].every((id) => d2.live().bots.some((b) => b.id === id)), 'bots online at the last stop come back after the restart');

finish('bots-town');
