// Boss rooms (owner 2026-12-01): a boss never loses someone who is up in its room (far away, got up far off, not hit
// for a long time), and a boss that does break off heals nothing back. Two switches; off = the old behaviour.
import { applyBalance, balanceChanges, checkBalance, mergeBalance } from '../src/shared/balance';
import { arenaRadius, BOSS_ROOMS, type ZoneDef } from '../src/shared/data/zones';
import { Sim } from '../src/shared/sim/Sim';
import type { Monster } from '../src/shared/sim/Monster';
import type { Player } from '../src/shared/sim/Player';
import { bossCardKey } from '../src/shared/moveTuning';
import { finish, ok } from './check';

const hero = (name: string) => ({ name, classId: 'sword' as const, level: 80, exp: 0, gold: 0, equipment: {}, bag: [] });
const TICK = 1 / 30;
/** Farther than any walking boss notices on sight (9). */
const FAR = 12;

// ---------------------------------------------------------- settings
ok(mergeBalance({}).bossRoomHunt === true && mergeBalance({}).bossRoomKeepHp === true, 'code defaults: both on');
ok(JSON.stringify(checkBalance({ bossRoomHunt: true, bossRoomKeepHp: true }, true).tuning) === '{}', 'code values are not saved');
const kept = checkBalance({ bossRoomHunt: false, bossRoomKeepHp: false }, true).tuning;
ok(kept?.bossRoomHunt === false && kept?.bossRoomKeepHp === false, 'changed values are kept');
ok('error' in checkBalance({ bossRoomHunt: 1 }, true) && 'error' in checkBalance({ bossRoomKeepHp: 'x' }, true), 'non-boolean switches are refused');
const ch = balanceChanges({}, { bossRoomHunt: false, bossRoomKeepHp: false });
ok(ch.includes('บอสในห้องไล่หาผู้เล่นทั้งลาน') && ch.includes('บอสในห้องไม่ฟื้นเลือดตอนเลิกสู้'), 'the audit names both');

// ---------------------------------------------------------- in every boss room
const keepUp = (p: Player) => { p.stats.maxHp = p.hp = 1e9; };
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const run = (sim: Sim, sec: number, each?: () => void) => {
  for (let i = 0; i < sec * 30; i++) {
    sim.step(TICK);
    each?.();
    sim.drainEvents();
  }
};
/** A room with one hero who has hit the boss, the boss hurt to 60%. */
const setup = (room: ZoneDef) => {
  const sim = new Sim(room, { keys: 1, bossDelay: 0 });
  const p = sim.addPlayer(hero('A'));
  keepUp(p);
  const boss = sim.monsters.find((m) => m.isBoss) as Monster;
  run(sim, 0.1);
  p.x = boss.x + 3;
  p.z = boss.z + 3;
  sim.hitMonster(p, boss, 0);
  boss.hp = boss.maxHp * 0.6;
  return { sim, p, boss };
};
/** Puts the boss and a player `FAR` apart, both on the floor. */
const apart = (boss: Monster, p: Player) => {
  boss.x = boss.area.x - FAR / 2;
  boss.z = boss.area.z;
  p.x = boss.x + FAR;
  p.z = boss.z;
};
const walks = (m: Monster) => !m.def.anchored && !m.def.pattern;

for (const room of Object.values(BOSS_ROOMS)) {
  const id = room.id;
  {
    // Party: its target dies, the other one is far away and does nothing.
    applyBalance({});
    const { sim, p, boss } = setup(room);
    const q = sim.addPlayer(hero('B'));
    keepUp(q);
    if (walks(boss)) apart(boss, q);
    boss.target = p;
    p.alive = false;
    p.hp = 0;
    const hp = boss.hp;
    const d = dist(boss, q);
    let healed = false;
    let home = false;
    let near = d;
    run(sim, 8, () => {
      keepUp(q);
      healed ||= boss.hp > hp + 1e-6;
      home ||= boss.state === 'return';
      near = Math.min(near, dist(boss, q));
    });
    ok(!healed && boss.hp < boss.maxHp && !home, `${id}: the target dies, a far survivor: no healing, no walking home (${boss.state})`);
    if (walks(boss)) ok(boss.target === q && near < 6, `${id}: it walks to the survivor (${d.toFixed(1)} → closest ${near.toFixed(1)})`);
  }
  {
    // Solo, far away, not hitting for longer than a boss's 12 s of interest.
    applyBalance({});
    const { sim, p, boss } = setup(room);
    const hp = boss.hp;
    let home = false;
    run(sim, 15, () => {
      keepUp(p);
      // Held at the room's edge: kept far from wherever it is.
      if (walks(boss)) {
        const dx = boss.x - boss.area.x;
        const dz = boss.z - boss.area.z;
        const l = Math.hypot(dx, dz) || 1;
        const r = arenaRadius(room) - 0.5;
        p.x = boss.area.x - (dx / l) * r;
        p.z = boss.area.z - (dz / l || 0) * r;
      }
      home ||= boss.state === 'return';
    });
    ok(!home && boss.hp <= hp + 1e-6, `${id}: 15 s without a hit: still fighting, HP not up (${hp} → ${boss.hp})`);
  }
  {
    // Whole group down, then a phoenix feather far from the boss.
    applyBalance({});
    const { sim, p, boss } = setup(room);
    if (walks(boss)) apart(boss, p);
    const hp = boss.hp;
    const d = dist(boss, p);
    p.alive = false;
    p.hp = 0;
    run(sim, 3);
    p.addStones('phoenix', 1);
    ok(sim.reviveHere(p), `${id}: a feather gets the hero up`);
    let home = false;
    let near = d;
    run(sim, 4, () => {
      keepUp(p);
      home ||= boss.state === 'return';
      near = Math.min(near, dist(boss, p));
    });
    ok(!home && boss.hp <= hp + 1e-6, `${id}: after getting up far off: no walking home, HP not up (${hp} → ${boss.hp})`);
    if (walks(boss)) ok(near < 6, `${id}: it comes over (${d.toFixed(1)} → closest ${near.toFixed(1)})`);
  }
  {
    // Everyone down with the wipe switch off: whatever it does then, nothing comes back while they are in the room.
    applyBalance({ bossWipeKeepHp: false });
    const { sim, p, boss } = setup(room);
    if (walks(boss)) apart(boss, p);
    const hp = boss.hp;
    // (The kraken starts under water: the setup's hit did not count on it.)
    const shares = boss.damageBy.size;
    p.alive = false;
    p.hp = 0;
    let returned = false;
    let flips = 0;
    let last = boss.state;
    run(sim, 20, () => {
      returned ||= boss.state === 'return';
      if (boss.state !== last) flips++;
      last = boss.state;
    });
    ok(boss.hp <= hp + 1e-6 && boss.damageBy.size === shares, `${id}: group down, wipe switch off: HP and damage shares kept (${hp} → ${boss.hp})`);
    if (walks(boss)) ok(returned && boss.state === 'idle' && flips <= 3, `${id}: it walked home once and stays there (${boss.state}, ${flips} changes)`);
  }
  {
    // Both switches off: the old behaviour heals.
    applyBalance({ bossWipeKeepHp: false, bossRoomHunt: false, bossRoomKeepHp: false });
    const { sim, p, boss } = setup(room);
    if (walks(boss)) apart(boss, p);
    const hp = boss.hp;
    p.alive = false;
    p.hp = 0;
    run(sim, 20);
    ok(boss.hp > hp, `${id}: switches off: heals as before (${hp} → ${boss.hp})`);
  }
}
// The Heart's room: its floor reaches past the arena; someone at that rim is in the fight, not "nobody".
{
  applyBalance({});
  const room = Object.values(BOSS_ROOMS).find((r) => r.boss!.monster === 'volcano_heart')!;
  const { sim, p, boss } = setup(room);
  const hp = boss.hp;
  let seen = false;
  run(sim, 15, () => {
    keepUp(p);
    p.x = boss.x + arenaRadius(room) + 0.4;
    p.z = boss.z;
    seen ||= sim.hazards.length > 0;
  });
  ok(seen && boss.hp <= hp, `heart: attacks go on for a player at the room's rim (${hp} → ${boss.hp})`);
}
// ---------------------------------------------------------- the walking speed multiplier (owner 2026-12-01)
for (const room of Object.values(BOSS_ROOMS)) {
  /** How far the boss walks in half a second at a hero far off, and how far it got in a tick of walking home. */
  const walked = (tuning: Parameters<typeof applyBalance>[0], saveLater = false) => {
    applyBalance(saveLater ? {} : tuning);
    const { sim, p, boss } = setup(room);
    if (saveLater) {
      applyBalance(tuning);
      boss.retune();
    }
    apart(boss, p);
    // No move of its own in the way: only the plain walk is measured.
    const quiet = { reset: () => {}, tick: () => {}, act: () => false } as never;
    if (boss.def.brain === 'cannon_crab') boss.crab = quiet;
    if (boss.def.brain === 'pegleg_captain') boss.captain = quiet;
    if (boss.def.brain === 'ghost_captain') boss.ghostCaptain = quiet;
    Object.assign(boss, { stunT: 0, windupT: 0, slamCd: 999, thrownCd: 999 });
    if (boss.spells) boss.spells.cd = 999;
    boss.target = p;
    const x = boss.x;
    const z = boss.z;
    run(sim, 0.5, () => keepUp(p));
    return Math.hypot(boss.x - x, boss.z - z);
  };
  const def = new Sim(room, { keys: 1, bossDelay: 0 });
  def.addPlayer(hero('A'));
  run(def, 0.1);
  const boss = def.monsters.find((m) => m.isBoss) as Monster;
  if (!walks(boss)) continue;
  const key = `${bossCardKey(boss.def)}.speedMult`;
  const one = walked({});
  const same = walked({ moves: { [key]: 1 } });
  const two = walked({ moves: { [key]: 2 } });
  const half = walked({ moves: { [key]: 0.5 } });
  const late = walked({ moves: { [key]: 2 } }, true);
  ok(one > 0.3 && Math.abs(same - one) < 0.05, `${room.id}: ×1 walks as the code does (${one.toFixed(2)} / ${same.toFixed(2)})`);
  ok(Math.abs(two / one - 2) < 0.15 && Math.abs(half / one - 0.5) < 0.08, `${room.id}: ×2 walks twice as far, ×0.5 half (${half.toFixed(2)} < ${one.toFixed(2)} < ${two.toFixed(2)})`);
  ok(Math.abs(late - two) < 0.05, `${room.id}: a boss already out takes a saved speed at once (${late.toFixed(2)})`);
}
applyBalance({});
finish('boss-room-hunt');
