// Minigame "รอดมอนเป็นระลอก" (owner 2026-11-29): smarter wave monsters (some cut the player off, some ring them, the rest chase),
// more of them, and the server-load limits (at most maxAlive standing at once, the rest queued and let out spawnPerSec a second).
import { checkBalance, mergeBalance } from '../src/shared/balance';
import { cleanCustomDef, emptyMap, zoneFromCustom } from '../src/shared/customZones';
import { Sim } from '../src/shared/sim/Sim';
import type { Monster } from '../src/shared/sim/Monster';
import type { MapData } from '../src/shared/mapSchema';
import { codeWaves, waveRoles, type WaveConfig } from '../src/shared/waveGame';
import { finish, ok } from './check';

const TICK = 1 / 30;
const code = codeWaves();
// The same spawn spots and ring turns on every run (the Sim draws them with Math.random).
let seed = Number(process.env.WAVE_AI_SEED ?? 7);
Math.random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------------------------------------------------------- settings
ok(code.base === 8 && code.grow === 3 && code.cutPct === 25 && code.ringPct === 35 && code.lead === 0.8 && code.ringRadius === 5
  && code.maxAlive === 40 && code.spawnPerSec === 10 && code.maxRooms === 8, 'the new values in the code = what the owner agreed');
ok(checkBalance({ waves: { lead: 0.84 } }, true).tuning?.waves === undefined && checkBalance({ waves: { lead: 1.26 } }, true).tuning?.waves?.lead === 1.3,
  'the look-ahead keeps tenths (0.84 = the code value, not stored; 1.26 → 1.3)');
ok(checkBalance({ waves: { ringRadius: 6.3 } }, true).tuning?.waves?.ringRadius === 6.5, 'the ring radius goes by half metres');
ok(checkBalance({ waves: { base: 200, grow: 50 } }, true).tuning?.waves?.base === 200, 'up to 200 monsters in wave 1, +50 a wave');
ok('error' in checkBalance({ waves: { maxAlive: 1 } }, true) && 'error' in checkBalance({ waves: { cutPct: 101 } }, true), 'out of range: refused');
ok(mergeBalance({ waves: { maxRooms: 0 } }).waves.maxRooms === 0, 'no room limit can be set (0)');
ok(code.sideStep === true && code.sideSec === 1.5, 'walking along props: on in the code, 1.5 s');
ok(checkBalance({ waves: { sideStep: false, sideSec: 2.04 } }, true).tuning?.waves?.sideStep === false
  && checkBalance({ waves: { sideSec: 2.04 } }, true).tuning?.waves?.sideSec === 2
  && checkBalance({ waves: { sideStep: true, sideSec: 1.5 } }, true).tuning?.waves === undefined, 'the walk-along switch and seconds: stored only when they differ');
ok('error' in checkBalance({ waves: { sideStep: 1 } }, true) && 'error' in checkBalance({ waves: { sideSec: 0.2 } }, true), 'walk-along: a bad switch or too short: refused');

// ---------------------------------------------------------- roles
const seq = (): (() => number) => { let i = 0; return () => ((i++ * 0.618) % 1); };
const roles = waveRoles(code, 20, seq());
const n = (r: string, of = roles) => of.filter((x) => x === r).length;
ok(roles.length === 20 && n('cut') === 5 && n('ring') === 7 && n('chase') === 8, `20 monsters: 5 cut off, 7 ring, 8 chase (${n('cut')}/${n('ring')}/${n('chase')})`);
const over = waveRoles({ ...code, cutPct: 70, ringPct: 70 }, 10, seq());
ok(n('cut', over) === 7 && n('ring', over) === 3 && n('chase', over) === 0, 'cut + ring past 100%: the ring share is cut back');

// ---------------------------------------------------------- a test field
const def = (cleanCustomDef({ nameTh: 'ทดสอบ', name: '', floor: 1, levels: [1, 10], safe: false, channels: false, autoPlay: false, minigame: 'waves', waveMonsters: ['snow_owl'] }, 'c_ai') as { def: never }).def;
const exit = { field: 'nexus_city', x: 0, z: 0 };
function field(spots: MapData['waveSpots'], colliders: MapData['colliders'] = []): ReturnType<typeof zoneFromCustom> {
  const map = emptyMap('c_ai', 1, 'forest', 80);
  map.waveSpots = spots;
  map.colliders = colliders;
  return zoneFromCustom(def, map);
}
function room(cfg: Partial<WaveConfig>, spots: MapData['waveSpots'], colliders?: MapData['colliders']) {
  const sim = new Sim(field(spots, colliders), { waves: { ...code, countdown: 0, statUp: 0, ...cfg }, exit });
  const p = sim.addPlayer({ name: 'A', classId: 'sword', level: 1, exp: 0, gold: 0, equipment: {}, bag: [] });
  p.stats.maxHp = p.hp = 1e9;
  return { sim, p };
}
const wave = (sim: Sim): Monster[] => sim.monsters.filter((m) => m.alive && sim.waveRun!.ids.has(m.id));
const kill = (sim: Sim, m: Monster): void => (sim as unknown as { killMonster(m: Monster): void }).killMonster(m);

// ---------------------------------------------------------- the queue (server load)
{
  const { sim, p } = room({ base: 30, grow: 0, maxAlive: 10, spawnPerSec: 60 }, [{ x: 0, z: -20, radius: 3 }]);
  const hold = (): void => { p.x = 0; p.z = 20; p.hp = p.stats.maxHp; };
  hold();
  sim.step(TICK);
  ok(wave(sim).length === 10 && sim.waveLeft() === 30, `30 monsters, at most 10 standing: the rest wait (${wave(sim).length}, left ${sim.waveLeft()})`);
  for (const m of wave(sim).slice(0, 5)) kill(sim, m);
  for (let t = 0; t < 0.2; t += TICK) { hold(); sim.step(TICK); }
  ok(wave(sim).length === 10 && sim.waveLeft() === 25, `5 fall: 5 more come out (${wave(sim).length}, left ${sim.waveLeft()})`);
  for (let i = 0; i < 3; i++) {
    for (const m of wave(sim)) kill(sim, m);
    for (let t = 0; t < 0.2; t += TICK) { hold(); sim.step(TICK); }
  }
  ok(sim.waveRun!.wave === 1 && sim.waveLeft() === 0 && sim.waveRun!.nextAt !== null, 'the wave falls only once the queue is out and down too');
}
{
  const { sim, p } = room({ base: 20, grow: 0, maxAlive: 20, spawnPerSec: 4 }, [{ x: 0, z: -20, radius: 3 }]);
  p.x = 0; p.z = 20;
  sim.step(TICK);
  ok(wave(sim).length === 4, `4 a second: the first second's worth at once (${wave(sim).length})`);
  for (let t = 0; t < 1; t += TICK) { p.x = 0; p.z = 20; sim.step(TICK); }
  ok(wave(sim).length === 8, `and 4 more over the next second (${wave(sim).length})`);
}

// ---------------------------------------------------------- cutting off
/** Two monsters out at the same spot: one cuts off, one chases; the player walks along x. Where are they after `sec`? */
function race(sec: number, colliders?: MapData['colliders']): { cut: Monster; chase: Monster; p: { x: number; z: number } } {
  const { sim, p } = room({ base: 2, grow: 0, cutPct: 0, ringPct: 0, lead: 2 }, [{ x: 0, z: -18, radius: 0.5 }], colliders);
  p.x = -10; p.z = 0;
  sim.step(TICK);
  const [a, b] = wave(sim);
  a.waveRole = 'cut';
  a.x = b.x = 0; a.z = b.z = -18;
  for (let t = 0; t < sec; t += TICK) {
    p.x += 2 * TICK; // walking +x at 2 m/s
    p.hp = p.stats.maxHp;
    sim.step(TICK);
  }
  return { cut: a, chase: b, p };
}
{
  const { cut, chase, p } = race(3);
  ok(cut.x > chase.x + 1, `the cutting-off monster runs ahead of where the player walks (cut x ${cut.x.toFixed(1)}, chaser x ${chase.x.toFixed(1)}, player x ${p.x.toFixed(1)})`);
}
{
  // A player standing still: nothing to cut off, it runs straight in like the rest.
  const { sim, p } = room({ base: 1, grow: 0, cutPct: 100, ringPct: 0 }, [{ x: 0, z: -18, radius: 0.5 }]);
  p.x = 0; p.z = 0;
  for (let t = 0; t < 7; t += TICK) { p.x = 0; p.z = 0; p.hp = p.stats.maxHp; sim.step(TICK); }
  const [m] = wave(sim);
  ok(m.waveRole === 'cut' && Math.hypot(m.x, m.z) < 3 && Math.abs(m.x) < 0.5, `a player standing still: straight at them (${m.x.toFixed(1)}, ${m.z.toFixed(1)})`);
}

// ---------------------------------------------------------- the ring (and cutting off), on a player walking away
/**
 * 8 monsters come out of one spot behind a player who walks away along x at 1.5 m/s (slower than them): the share of them in front
 * of the player (x past theirs) over the last 8 s. Chasers trail behind (round a player who stays put they spread anyway, pushing
 * each other apart); ringers get round to the sides and the front. (Cutting off from behind just catches up: see the race above.)
 */
function aheadShare(ringPct: number): number {
  const { sim, p } = room({ base: 8, grow: 0, cutPct: 0, ringPct, spawnPerSec: 60 }, [{ x: -35, z: 0, radius: 2 }]);
  p.x = -15; p.z = 0;
  let ahead = 0, n = 0;
  for (let t = 0; t < 22; t += TICK) {
    p.x += 1.5 * TICK; p.hp = p.stats.maxHp;
    sim.step(TICK);
    if (t >= 14) for (const m of wave(sim)) { n++; if (m.x > p.x) ahead++; }
  }
  return ahead / n;
}
{
  const chase = aheadShare(0);
  const ring = aheadShare(100);
  ok(chase < 0.2, `chasing only: they trail behind a walking player (${Math.round(chase * 100)}% in front)`);
  ok(ring > chase + 0.1, `ringing: round to the sides and the front too (${Math.round(ring * 100)}% in front)`);
}

// ---------------------------------------------------------- walls and props (no pathfinding)
{
  // Cutting off a walking player with a big prop on the way there: it gets round it (or gives up and chases), never into it.
  const wall = [{ x: 2, z: -7, r: 3 }];
  const { sim, p } = room({ base: 1, grow: 0, cutPct: 100, ringPct: 0, lead: 2 }, [{ x: 0, z: -18, radius: 0.5 }], wall);
  p.x = -12; p.z = 0;
  let inside = false;
  for (let t = 0; t < 12; t += TICK) {
    p.x = Math.min(10, p.x + 1.5 * TICK); p.hp = p.stats.maxHp;
    sim.step(TICK);
    const [m] = wave(sim);
    if (Math.hypot(m.x - wall[0].x, m.z - wall[0].z) < wall[0].r - 0.05) inside = true;
  }
  const [m] = wave(sim);
  ok(!inside && Math.hypot(m.x - p.x, m.z - p.z) < 3, `a prop on the way: it still gets to the player, never inside the prop (${Math.hypot(m.x - p.x, m.z - p.z).toFixed(1)} m)`);
}
{
  // A wall of props between the spot they come out of and their ring sides on one flank: the ones pressed against it give up
  // their side and come straight in (the straight way is clear).
  const wall = Array.from({ length: 11 }, (_, i) => ({ x: 6, z: -6 + i * 2, r: 1.2 }));
  const { sim, p } = room({ base: 6, grow: 0, cutPct: 0, ringPct: 100, ringRadius: 8, spawnPerSec: 60 }, [{ x: 0, z: 25, radius: 1 }], wall);
  for (let t = 0; t < 25; t += TICK) { p.x = 0; p.z = 0; p.hp = p.stats.maxHp; sim.step(TICK); }
  const far = Math.max(...wave(sim).map((m) => Math.hypot(m.x - p.x, m.z - p.z)));
  ok(far < 6, `a wall of props between them and their sides: nobody stays stuck behind it (furthest ${far.toFixed(1)} m)`);
}
{
  // Plain chasers with a wall of props straight between them and the player: pressed against it, they walk along it and round.
  const wall = Array.from({ length: 9 }, (_, i) => ({ x: -8 + i * 2, z: 8, r: 1.2 }));
  const { sim, p } = room({ base: 6, grow: 0, cutPct: 0, ringPct: 0, spawnPerSec: 60 }, [{ x: 0, z: 25, radius: 1 }], wall);
  for (let t = 0; t < 25; t += TICK) { p.x = 0; p.z = 0; p.hp = p.stats.maxHp; sim.step(TICK); }
  const far = Math.max(...wave(sim).map((m) => Math.hypot(m.x - p.x, m.z - p.z)));
  ok(far < 6, `a wall of props straight between them and the player: the chasers get round it (furthest ${far.toFixed(1)} m)`);
}
{
  // The same with the walk-along switched off in /admin: they stay pressed against the wall.
  const wall = Array.from({ length: 9 }, (_, i) => ({ x: -8 + i * 2, z: 8, r: 1.2 }));
  const { sim, p } = room({ base: 6, grow: 0, cutPct: 0, ringPct: 0, spawnPerSec: 60, sideStep: false }, [{ x: 0, z: 25, radius: 1 }], wall);
  for (let t = 0; t < 25; t += TICK) { p.x = 0; p.z = 0; p.hp = p.stats.maxHp; sim.step(TICK); }
  const far = Math.max(...wave(sim).map((m) => Math.hypot(m.x - p.x, m.z - p.z)));
  ok(far > 6, `walk-along off: the chasers stay behind the wall (furthest ${far.toFixed(1)} m)`);
}

finish('wave-ai');
