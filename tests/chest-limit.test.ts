// One treasure chest a map (owner 2026-11-29, docs/systems/chests-shrines.md): never more than TreasureConfig.maxPerMap in
// play per channel, an opened one brings exactly one new one chestRespawn s later, and chests saved before the limit (#568:
// four a map) are cut down to it.
import { Channels, type ChestKeeper, type ChestSave } from '../server/channels';
import { applyBalance } from '../src/shared/balance';
import { ZONES } from '../src/shared/data/zones';
import type { MapChest } from '../src/shared/mapSchema';
import type { Sim } from '../src/shared/sim/Sim';
import { checkTreasureTuning, codeTreasure, type TreasureTuning } from '../src/shared/treasure';
import { finish, ok } from './check';

const cfg = codeTreasure();
const zone = ZONES.emerald_forest;
const pins = zone.chests!;
const KEY = `${zone.id}:1`;
const text = (x: unknown) => JSON.stringify(x);
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const tune = (treasure: TreasureTuning = {}) => applyBalance({ treasure });
const idle = () => ({ move: null, moveTo: null, aim: { x: 0, z: 0 }, basic: false, skills: [], dash: false, potion: null });

let now = 1_000_000_000;
const later = (sec: number) => (now += sec * 1000);
const rows = new Map<string, string>();
const keeper: ChestKeeper = { load: (k) => (rows.has(k) ? (JSON.parse(rows.get(k)!) as ChestSave) : undefined), save: (k, s) => void rows.set(k, JSON.stringify(s)) };
const saved = () => keeper.load(KEY)!;
/** A new server (or a restarted one) over the same saved chests. */
const server = () => new Channels([zone], () => now, undefined, undefined, undefined, keeper);
const boot = (state?: ChestSave): Sim => {
  rows.clear();
  if (state) keeper.save(KEY, state);
  return server().ensure(zone.id, 1)!.sim;
};
const shown = (sim: Sim): MapChest[] => sim.chestsShown();
function open(sim: Sim, c: MapChest): void {
  const p = sim.addPlayer({ name: 'O', classId: 'sword', level: 5, exp: 0, gold: 0, equipment: {}, bag: [] });
  p.x = c.x;
  p.z = c.z + 1;
  sim.openChest(p, c);
  sim.removePlayer(p);
}

tune();
ok(cfg.maxPerMap === 1 && pins.length === 4, 'code values: one chest a map, four pins to choose from');

// ---- never more than one, whatever happens
{
  let sim = boot();
  let most = 0;
  let mostSaved = 0;
  let opened = 0;
  for (let i = 0; i < 400; i++) {
    const here = shown(sim);
    most = Math.max(most, here.length, sim.chests.length);
    if (here.length && i % 3 === 0) {
      open(sim, here[0]);
      opened++;
    }
    later([1, 200, 599, 700, 90000][i % 5]);
    sim.monsters = [];
    sim.step(0.1, idle);
    if (i % 41 === 40) sim = server().ensure(zone.id, 1)!.sim;
    most = Math.max(most, shown(sim).length, sim.chests.length);
    mostSaved = Math.max(mostSaved, saved().spots.length);
  }
  ok(opened > 20 && most === 1 && mostSaved === 1, `${opened} opened, restarts between: never more than one (${most}, saved ${mostSaved})`);
}

// ---- opened: exactly one new one, after the delay
{
  const sim = boot();
  ok(shown(sim).length === 1 && saved().spots.length === 1, 'one chest to start');
  let was = shown(sim)[0];
  for (let i = 0; i < 20; i++) {
    open(sim, was);
    let none = true;
    for (let t = 0; t < 5; t++) {
      none &&= shown(sim).length === 0 && sim.chests.length === 1;
      later(100);
    }
    later(cfg.chestRespawn - 501);
    none &&= shown(sim).length === 0;
    ok(none, `${i}: nothing else while it waits, up to one second early`);
    later(1);
    const next = shown(sim);
    ok(next.length === 1 && sim.chests.length === 1 && saved().spots.length === 1, `${i}: exactly one on time`);
    ok(next[0].id !== was.id && dist(next[0], was) >= cfg.spotGap, `${i}: another pin, another spot`);
    later(86400);
    ok(text(shown(sim)) === text(next), `${i}: and it stays`);
    was = next[0];
  }
  open(sim, was);
  later(200);
  const again = server().ensure(zone.id, 1)!.sim;
  ok(shown(again).length === 0 && Math.abs(again.chestBackIn(was.id) - 400) < 1e-6, 'restart while waiting: still none, counting on');
  later(400);
  ok(shown(again).length === 1, 'then one');
}

// ---- chests saved before the limit (#568: four a map)
tune({ maxPerMap: 4 });
const four = shown(boot()).map((c): ChestSave['spots'][number] => [c.id, { x: c.x, z: c.z, opened: false }]);
tune();
ok(four.length === 4, 'four saved chests to start from');
{
  const sim = boot({ gone: [], spots: four });
  const here = shown(sim);
  ok(here.length === 1 && sim.chests.length === 1, 'four alive: one left');
  ok(four.some(([id, s]) => id === here[0].id && s.x === here[0].x && s.z === here[0].z), 'one of them, where it stood');
  ok(saved().spots.length === 1 && saved().gone.length === 0, 'and the saved state says one');
  ok(text(shown(server().ensure(zone.id, 1)!.sim)) === text(here), 'the same one after another restart');
}
{
  const wait = (i: number, sec: number): [string, number] => [four[i][0], now / 1000 + sec];
  const as = (i: number, opened: boolean): ChestSave['spots'][number] => [four[i][0], { ...four[i][1], opened }];
  const sim = boot({ gone: [wait(0, 100)], spots: [as(0, true), as(1, false), as(2, false), as(3, false)] });
  const here = shown(sim);
  ok(here.length === 1 && here[0].id !== four[0][0] && saved().gone.length === 0, 'one waiting + three alive: an alive one stays');
  later(100);
  ok(text(shown(sim)) === text(here), 'the dropped wait brings nothing');

  const all = boot({ gone: [wait(0, 500), wait(1, 90), wait(2, 300), wait(3, 600)], spots: four.map((_, i) => as(i, true)) });
  ok(shown(all).length === 0 && saved().gone.length === 1 && saved().gone[0][0] === four[1][0], 'four waiting: the soonest wait is kept');
  later(90);
  ok(shown(all).length === 1, 'it brings one');
  later(1000);
  ok(shown(all).length === 1 && saved().spots.length === 1, 'and only one');

  const due = boot({ gone: [wait(0, -5)], spots: [as(0, true), as(1, false), as(2, false), as(3, false)] });
  ok(shown(due).length === 1 && saved().spots.length === 1, 'one due while down + three alive: one');

  // Opened with random spots off, saved with no spot of its own.
  const bare = boot({ gone: [wait(2, 60)], spots: [] });
  ok(shown(bare).length === 0, 'a wait without a spot still holds the place');
  later(60);
  ok(shown(bare).length === 1, 'then one');
}

// ---- the /admin number
{
  tune();
  const sim = boot();
  const first = shown(sim)[0];
  tune({ maxPerMap: 3 });
  const three = shown(sim);
  ok(three.length === 3 && three.some((c) => text(c) === text(first)), 'raised to 3: two more at once, the first unmoved');
  ok(three.every((a, i) => three.slice(i + 1).every((b) => dist(a, b) >= cfg.spotGap)), 'apart from each other');
  let apart = true;
  let most = 0;
  for (let i = 0; i < 30; i++) {
    open(sim, shown(sim)[i % 3]);
    apart &&= shown(sim).length === 2;
    later(cfg.chestRespawn);
    const now3 = shown(sim);
    most = Math.max(most, sim.chests.length);
    apart &&= now3.length === 3 && now3.every((a, j) => now3.slice(j + 1).every((b) => dist(a, b) >= cfg.spotGap));
  }
  ok(apart && most === 3, `3: one back for each opened, still apart, never a fourth (${most})`);
  open(sim, shown(sim)[0]);
  const standing = shown(sim);
  tune();
  ok(shown(sim).length === 1 && standing.some((c) => text(c) === text(shown(sim)[0])) && saved().spots.length === 1 && saved().gone.length === 0, 'lowered to 1: a standing one stays');
  tune({ maxPerMap: 30 });
  ok(shown(sim).length === pins.length, 'never more than the map has pins');
  ok('error' in checkTreasureTuning({ maxPerMap: 0 }, true) && 'error' in checkTreasureTuning({ maxPerMap: 31 }, true), 'out of range: refused');
  ok((checkTreasureTuning({ maxPerMap: 1 }, true) as { tuning: unknown }).tuning === undefined, 'the code value is not stored');
}

// ---- random spots off: one pin at a time, drawn at random
{
  tune({ randomSpots: false });
  const sim = boot();
  const seen = new Set<string>();
  let good = true;
  let last = '';
  for (let i = 0; i < 60; i++) {
    const here = shown(sim);
    good &&= here.length === 1 && pins.some((p) => text(p) === text(here[0])) && here[0].id !== last;
    last = here[0].id;
    seen.add(last);
    open(sim, here[0]);
    good &&= shown(sim).length === 0;
    later(cfg.chestRespawn);
  }
  ok(good && seen.size === pins.length, `one at a pin, never the same pin twice running, all pins used (${seen.size})`);
  tune();
}

finish('chest-limit');
