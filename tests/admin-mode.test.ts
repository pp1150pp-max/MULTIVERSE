// Admin mode in the Sim (owner 2026-12-04, src/shared/adminMode.ts), real Sims, no server:
//  - "monsters don't hit": no damage of any kind, monsters and bosses let go of the admin, but the admin can still fight;
//  - "kill nearby": bosses too, no drops, no EXP; "respawn": the waiting ordinary monsters come back now;
//  - warp to a point, run speed.
import { BOSS_ROOMS, ZONE_1 } from '../src/shared/data/zones';
import { Sim } from '../src/shared/sim/Sim';
import { cleanAdminMode, isAdminModeRole } from '../src/shared/adminMode';
import { finish, ok } from './check';

const hero = (name: string) => ({ name, classId: 'sword' as const, level: 40, exp: 0, gold: 0, equipment: {}, bag: [] });
const TICK = 1 / 30;
const run = (sim: Sim, s: number): void => { for (let i = 0; i < s * 30; i++) { sim.step(TICK); sim.drainEvents(); } };

// ---------------------------------------------------------- rules
ok(isAdminModeRole('owner') && isAdminModeRole('gm') && !isAdminModeRole('support') && !isAdminModeRole(null), 'only owner and GM');
ok(JSON.stringify(cleanAdminMode({ god: 'yes', invis: true, speed: 7 })) === JSON.stringify({ god: false, invis: true, speed: 1 }), 'odd values fall back to off');

// ---------------------------------------------------------- damage and targets
{
  const sim = new Sim(ZONE_1);
  const m = sim.monsters.find((x) => x.alive && !x.isBoss)!;
  const adm = sim.addPlayer(hero('Adm'));
  const pl = sim.addPlayer(hero('Pl'));
  for (const p of [adm, pl]) {
    p.x = m.x + 1;
    p.z = m.z;
  }
  adm.adminGod = true;
  const hp0 = adm.hp;
  sim.hitPlayer(m, adm, 5, { stun: 2, kb: 5 });
  sim.hurtPlayer(m, adm, 500);
  ok(adm.hp === hp0 && adm.stunT === 0, `no hit or set damage reaches the admin (${adm.hp}/${hp0})`);
  const plHp = pl.hp;
  sim.hitPlayer(m, pl, 5, {});
  ok(pl.hp < plHp, 'an ordinary player still takes the hit');
  ok(sim.shielded(adm) && !sim.shielded(pl), 'boss moves skip the admin (Sim.shielded), not the player');

  // Tough enough not to die to one hit (a dead monster runs no AI).
  m.hp = 1e9;
  const mHp = m.hp;
  m.target = null;
  sim.hitMonster(adm, m, 1);
  ok(m.hp < mHp, 'the admin can still hit monsters');
  ok(m.target !== adm, 'being hit by the admin does not make it the target');
  m.target = adm;
  run(sim, 0.1);
  ok(m.target !== adm, 'a monster that had the admin as target lets go');
  adm.slowT = 3;
  adm.slowAmt = 0.5;
  run(sim, 0.1);
  ok(adm.slowT === 0 && adm.stunT === 0, 'slows / stuns set by boss moves without a hit are cleared');

  // Kill nearby: no drops, no EXP; respawn brings them back.
  const other = sim.monsters.find((x) => x.alive && x !== m && !x.isBoss)!;
  adm.x = other.x + 1;
  adm.z = other.z;
  const near = sim.monsters.filter((x) => x.alive && Math.hypot(x.x - adm.x, x.z - adm.z) <= 12).length;
  const exp0 = adm.exp + pl.exp;
  const loots0 = sim.loots.length;
  const killed = sim.adminKill(adm, 12);
  ok(killed === near && killed > 0, `kill nearby kills every monster in reach (${killed}/${near})`);
  run(sim, 1);
  ok(sim.loots.length === loots0 && adm.exp + pl.exp === exp0, 'no drops and no EXP from kill nearby');
  const alive0 = sim.monsters.filter((x) => x.alive).length;
  const coming = sim.adminRespawn();
  run(sim, 0.2);
  ok(coming >= killed && sim.monsters.filter((x) => x.alive).length >= alive0 + killed, `respawn brings the waiting ones back now (${coming} on the way)`);

  // Heal, warp, speed.
  adm.hp = 1;
  adm.mp = 0;
  adm.cd.dash = 5;
  sim.adminHeal(adm);
  ok(adm.hp === adm.maxHp && adm.mp === adm.stats.maxMp && !adm.cd.dash, 'heal: full HP / MP, cooldowns ready');
  const sp = adm.moveSpeed;
  adm.adminSpeed = 3;
  ok(Math.abs(adm.moveSpeed - sp * 3) < 1e-9, 'run speed ×3');
  const to = { x: ZONE_1.camp?.x ?? 0, z: ZONE_1.camp?.z ?? 0 };
  ok(sim.adminTeleport(adm, to.x, to.z) && Math.hypot(adm.x - to.x, adm.z - to.z) < 3, 'warp to a point of the map');
  ok(!sim.adminTeleport(adm, 1e9, 0) && !sim.adminTeleport(adm, NaN, 0), 'a point outside the map is refused');
}

// ---------------------------------------------------------- a boss never picks the admin, and dies to kill nearby with no rewards
{
  const zone = Object.values(BOSS_ROOMS)[0];
  const sim = new Sim(zone);
  const b = sim.monsters.find((x) => x.isBoss);
  if (b) {
    const adm = sim.addPlayer(hero('Adm'));
    adm.x = b.x + 2;
    adm.z = b.z;
    adm.adminGod = true;
    const hp0 = adm.hp;
    let picked = false;
    for (let i = 0; i < 5 * 30; i++) {
      sim.step(TICK);
      sim.drainEvents();
      if (b.target === adm) picked = true;
    }
    ok(!picked && adm.hp === hp0, `the boss never targets or hurts the admin (${zone.id})`);
    sim.adminKill(adm, 50);
    run(sim, 1);
    ok(!b.alive && sim.loots.length === 0 && adm.exp === 0, 'kill nearby kills the boss too, with no drops or EXP');
  } else ok(false, 'a boss room has its boss');
}

finish('admin-mode');
