// The maelstrom's two fixes (owner 2026-12-01): once out of a bubble, no seahorse traps that player again for bubble.guard
// seconds (damage only); a shark knight under the ground is only its fin (dive.hide) and nothing aims at it: Auto, shots.
// On real Sims, no server.
import { finish, ok } from './check';
import { ZONES } from '../src/shared/data/zones';
import { applyBalance, mergeBalance } from '../src/shared/balance';
import { AutoPlay } from '../src/shared/sim/autoplay';
import { MONSTERS } from '../src/shared/data/monsters';
import { moveSections } from '../src/shared/mobCatalog';
import { Sim } from '../src/shared/sim/Sim';
import type { Monster } from '../src/shared/sim/Monster';
import type { Player } from '../src/shared/sim/Player';
import { Projectile } from '../src/shared/sim/Projectile';
import { mv } from '../src/shared/sim/beachMoves';
import { finOnly } from '../src/shared/sim/maelstromMoves';
import { IDLE_INTENT } from '../src/shared/sim/types';

const TICK = 1 / 30;
const SEA = ZONES.kraken_maelstrom;
const idle = () => IDLE_INTENT;

const tune = (moves: Record<string, number>): void => {
  const b = mergeBalance({});
  Object.assign(b.moves, moves);
  applyBalance({ moves });
};
function sea(kinds: string[]): { sim: Sim; ms: Monster[]; p: Player } {
  const sim = new Sim(SEA);
  const used = new Set<Monster>();
  const ms = kinds.map((k) => {
    const m = sim.monsters.find((q) => q.def.id === k && !used.has(q))!;
    used.add(m);
    return m;
  });
  sim.monsters = ms;
  const p = sim.addPlayer({ name: 'hero', classId: 'gunslinger', level: 80 } as never);
  p.stats.maxHp = p.hp = 1e9;
  p.stats.def = p.stats.hpRegen = p.stats.crit = 0;
  p.x = 46;
  p.z = 40;
  return { sim, ms, p };
}
const put = (m: Monster, x: number, z: number): void => {
  m.x = m.area.x = x;
  m.z = m.area.z = z;
};
const chase = (m: Monster, p: Player): void => {
  m.target = p;
  m.state = 'chase';
  m.aggroT = 30;
};

/** Two seahorses shooting a player who stands still, `secs` long: each time they were trapped, how long they had been free. */
function twoSeahorses(secs: number): { traps: number; shortest: number; hitsWhileSafe: number; freeShare: number } {
  const { sim, ms, p } = sea(['seahorse_soldier', 'seahorse_soldier']);
  let traps = 0;
  let shortest = Infinity;
  let freeAt = -Infinity;
  let hitsWhileSafe = 0;
  let free = 0;
  const ticks = Math.round(secs / TICK);
  for (let i = 0; i < ticks; i++) {
    put(ms[0], 40, 40);
    put(ms[1], 52, 40);
    p.x = 46;
    p.z = 40;
    for (const m of ms) chase(m, p);
    const was = p.stunT;
    const hp = p.hp;
    sim.step(TICK, idle);
    if (p.hp < hp && was <= 0 && p.stunT <= 0) hitsWhileSafe++;
    if (p.stunT > was) {
      traps++;
      if (traps > 1) shortest = Math.min(shortest, sim.time - freeAt);
    }
    if (was > 0 && p.stunT <= 0) freeAt = sim.time;
    if (p.stunT <= 0) free++;
  }
  return { traps, shortest, hitsWhileSafe, freeShare: free / ticks };
}

{
  const r = twoSeahorses(60);
  ok(mv('bubble.guard') === 3 && r.traps >= 3, `they still trap (${r.traps} times in 60 s)`);
  ok(r.shortest >= 3 - TICK, `never again within 3 s of letting go (shortest ${r.shortest.toFixed(2)} s)`);
  ok(r.hitsWhileSafe > 0, `bubbles landing meanwhile only hurt (${r.hitsWhileSafe})`);
  ok(r.freeShare > 0.65, `free most of the time (${Math.round(r.freeShare * 100)}%)`);
  tune({ 'bubble.guard': 6 });
  const long = twoSeahorses(60);
  ok(long.shortest >= 6 - TICK, `/admin 6 s: ${long.shortest.toFixed(2)} s`);
  tune({ 'bubble.guard': 0 });
  const off = twoSeahorses(60);
  ok(off.shortest < 3 && off.freeShare < r.freeShare, `0 = as before (shortest ${off.shortest.toFixed(2)} s, free ${Math.round(off.freeShare * 100)}%)`);
  applyBalance({});
}

/** A shark knight about to dive at the player; `step` until it is under. */
function diver(extra: string[] = []): { sim: Sim; ms: Monster[]; p: Player; shark: Monster; dive: () => boolean } {
  const w = sea(['shark_knight', ...extra]);
  const shark = w.ms[0];
  put(shark, 40, 40);
  chase(shark, w.p);
  shark.sea = { cd: 0, t: 0, kind: null, angle: 0, x: 0, z: 0 };
  return {
    ...w, shark, dive: () => {
      for (let i = 0; i < 60 && !shark.fade; i++) w.sim.step(TICK, idle);
      return shark.fade;
    },
  };
}
const fins = (sim: Sim): number => sim.drainEvents().filter((e) => e.t === 'fx' && e.name === 'sprite' && JSON.stringify(e).includes('fx_shark_fin')).length;

{
  const { sim, p, shark, ms, dive } = diver(['ghost_pirate_king']);
  const other = ms[1];
  put(other, 46, 48);
  const auto = new AutoPlay();
  auto.start(p.x, p.z);
  p.autoSettings = { ...p.autoSettings, range: 500, loot: false };
  const think = () => auto.intent({ player: p, monsters: sim.monsters, loots: [], time: sim.time, zone: SEA }, IDLE_INTENT);
  const at = (m: Monster, v: { x: number; z: number } | null | undefined): boolean => !!v && Math.hypot(v.x - m.x, v.z - m.z) < 0.01;
  ok(at(shark, think().aim), 'Auto goes for the shark while it is up');
  ok(dive() && shark.untargetable && finOnly(shark), 'it dives: can\'t be hit, only its fin to be drawn');
  ok(at(other, think().aim), 'Auto drops it at once for another');
  other.alive = false;
  sim.monsters = [shark];
  const alone = think();
  ok(!at(shark, alone.aim) && !alone.basic && !alone.skills.length, 'only the diver left: Auto neither aims, shoots nor casts at it');
  for (let i = 0; i < 150 && shark.fade; i++) sim.step(TICK, idle);
  ok(!shark.fade && at(shark, think().aim), 'up again: Auto takes it back');
}

{
  const { sim, p, shark, dive } = diver();
  sim.drainEvents();
  ok(dive() && fins(sim) === 0, 'hidden: no fin picture is left standing where it went under');
  const shot = new Projectile(999999, sim, p, { x: shark.x - 1, z: shark.z, angle: 0, speed: 10, range: 8, radius: 0.5, mult: 1, color: '#fff', size: 0.3 } as never);
  for (let i = 0; i < 4; i++) shot.update(TICK);
  ok(!shot.dead, 'a shot flies on past it');
}

{
  tune({ 'dive.hide': 0 });
  const { sim, shark, dive } = diver();
  sim.drainEvents();
  ok(dive() && !finOnly(shark) && fins(sim) === 1 && shark.untargetable, 'switch off: drawn as before, still can\'t be hit');
  applyBalance({});
}

// ---- /admin: each new number is on its monster's own page
{
  const onPage = (id: string, key: string): boolean => moveSections(MONSTERS[id]).some((b) => b.keys.includes(key));
  ok(onPage('seahorse_soldier', 'bubble.guard') && onPage('shark_knight', 'dive.hide'), '/admin: bubble.guard on the seahorse page, dive.hide on the shark page');
}

finish('maelstrom-fixes');
