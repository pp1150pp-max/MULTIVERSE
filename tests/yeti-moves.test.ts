// The ground slam's trigger distance and leading throws (owner 2026-12-01: the yeti's slam and snowball were too easy to
// dodge), run in real boss rooms. `<boss>.slam.trigger` and `<monster>.thrown.lead`.
import { applyBalance, checkBalance, mergeBalance } from '../src/shared/balance';
import { BOSS_ROOMS } from '../src/shared/data/zones';
import type { Monster } from '../src/shared/sim/Monster';
import type { Player } from '../src/shared/sim/Player';
import { Sim } from '../src/shared/sim/Sim';
import { finish, ok } from './check';

const hero = (name: string) => ({ name, classId: 'sword' as const, level: 80, exp: 0, gold: 0, equipment: {}, bag: [] });
const TICK = 1 / 30;
/** What the test pokes: a monster's own timers and wind-up. */
interface Insides { slamCd: number; thrownCd: number; atkCd: number; windKind: string; shotAngle: number }
const inside = (m: Monster) => m as unknown as Insides;

const code = mergeBalance({}).moves;
ok(code['yeti.slam.trigger'] === 3 && code['forest_bear.slam.trigger'] === 5 && code['bog_witch.slam.trigger'] === 5, 'the yeti waits until 3, the bear and witch trigger at 5 as before');
ok(code['yeti.thrown.lead'] === 0.5 && code['yeti_minion.thrown.lead'] === 0 && code['keg_prisoner.thrown.lead'] === 0 && code['ghost_monkey.thrown.lead'] === 0,
  'only the yeti leads its throws');

/** A boss room with one hero who cannot die; the boss free to act, every move of its off. */
const setup = (zone: string) => {
  const sim = new Sim(BOSS_ROOMS[zone], { keys: 1, bossDelay: 0 });
  const p = sim.addPlayer(hero('A'));
  const boss = sim.monsters.find((m) => m.isBoss) as Monster;
  sim.step(TICK);
  p.stats.maxHp = p.hp = 1e9;
  Object.assign(boss, { windupT: 0, slamCd: 999, thrownCd: 999, atkCd: 999 });
  if (boss.spells) boss.spells.cd = 999;
  return { sim, p, boss };
};
/** Puts the hero `dx`, `dz` from the boss's home, the boss held at home. */
const place = (boss: Monster, p: Player, dx: number, dz: number) => {
  boss.x = boss.area.x;
  boss.z = boss.area.z;
  p.x = boss.x + dx;
  p.z = boss.z + dz;
};

// ---------------------------------------------------------- the slam's trigger
/** Whether a slam starts at a hero `d` away. */
const slams = (zone: string, d: number, moves: Record<string, number> = {}) => {
  applyBalance(checkBalance({ moves }, true).tuning!);
  const { sim, p, boss } = setup(zone);
  place(boss, p, d, 0);
  boss.target = p;
  inside(boss).slamCd = 0;
  sim.step(TICK);
  return boss.windupT > 0 && inside(boss).windKind === 'slam';
};
ok(!slams('frost_reach', 4) && !slams('frost_reach', 5.4), 'yeti: no slam at 4 or at the old edge');
ok(slams('frost_reach', 2.8), 'yeti: slams once someone is inside 3');
ok(slams('frost_reach', 5.4, { 'yeti.slam.trigger': 5.5 }), 'yeti: the distance set in /admin is used');
ok(!slams('frost_reach', 4, { 'yeti.slam.radius': 8 }), "yeti: a wider circle doesn't start it sooner");
ok(slams('emerald_forest', 4.8) && !slams('emerald_forest', 5.2), 'bear: as before');

// ---------------------------------------------------------- leading the throw
/**
 * The yeti throws at a hero 8 away who has been walking sideways for a second; `after` = what they do once it winds up.
 * Returns the aim's angle off the hero's spot at that moment, and whether the snowball hit.
 */
const throwAt = (lead: number, walking: boolean, after: 'on' | 'stop') => {
  applyBalance(checkBalance({ moves: { 'yeti.thrown.lead': lead } }, true).tuning!);
  const { sim, p, boss } = setup('frost_reach');
  const speed = walking ? 3.5 : 0;
  let z = walking ? -3.5 : 0;
  const tick = (move: boolean) => {
    if (move) z += speed * TICK;
    place(boss, p, 8, z);
    sim.step(TICK);
    sim.drainEvents();
  };
  boss.target = null;
  for (let i = 0; i < 30; i++) {
    tick(true);
    boss.windupT = 0;
  }
  boss.target = p;
  inside(boss).thrownCd = 0;
  p.hp = p.stats.maxHp;
  tick(true);
  const off = inside(boss).shotAngle - Math.atan2(p.z - boss.z, p.x - boss.x);
  const thrown = inside(boss).windKind === 'throw' && boss.windupT > 0;
  inside(boss).thrownCd = 999;
  const hp = p.hp;
  let hit = false;
  for (let i = 0; i < 90; i++) {
    tick(after === 'on');
    hit ||= p.hp < hp - 1;
  }
  return { thrown, off, hit };
};
const straight = throwAt(0, true, 'on');
ok(straight.thrown && Math.abs(straight.off) < 0.05 && !straight.hit, `straight throw: aimed at where they are, walking on gets clear (off ${straight.off.toFixed(2)})`);
const led = throwAt(1, true, 'on');
ok(led.thrown && led.off > 0.2 && led.hit, `leading throw: aimed ahead, hits someone who walks on (off ${led.off.toFixed(2)})`);
ok(!throwAt(1, true, 'stop').hit, 'leading throw: stopping gets clear');
const still = throwAt(1, false, 'on');
ok(still.thrown && Math.abs(still.off) < 0.01 && still.hit, 'leading throw: at someone standing, aimed straight at them');
{
  const real = Math.random;
  const aimed = (roll: number) => {
    Math.random = () => roll;
    try {
      return Math.abs(throwAt(0.5, true, 'on').off) > 0.2;
    } finally {
      Math.random = real;
    }
  };
  ok(aimed(0.4) && !aimed(0.6), 'the chance decides which throw it is');
}
applyBalance({});
finish('yeti-moves');
