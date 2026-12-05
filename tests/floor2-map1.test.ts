// Floor 2, map 1: Shipwreck Beach (docs/plans/FLOOR2_PLAN.md 2, 5.1, 6, owner 2026-11-20). The map and its pier, the
// boss room, the Golden Crab Claw key and the navigator's key quest, the Lv50 gate, the four new monster moves (shell,
// steal, chain, thorns), the Giant Cannon Crab's moves, and their /admin numbers. On real Sims, no server.
import { finish, ok } from './check';
import { BOSS_ROOMS, ZONES, ZONE_HARBOR, ZONE_HUB, floorOf, hubOf } from '../src/shared/data/zones';
import { HARBOR_ID } from '../src/shared/data/harbor';
import { MONSTERS } from '../src/shared/data/monsters';
import { BOSS_KEY, BOSS_QUEST_KEY, STONE_DESC, STONE_NAME } from '../src/shared/data/stones';
import { blockingGate } from '../src/shared/data/bossGates';
import { gearMaps } from '../src/shared/gearQuests';
import { applyBalance, balanceChanges, checkBalance, currentBalance, mergeBalance } from '../src/shared/balance';
import { codeMoves, MOVE_PARAMS } from '../src/shared/moveTuning';
import { Sim } from '../src/shared/sim/Sim';
import type { Monster } from '../src/shared/sim/Monster';
import type { Player } from '../src/shared/sim/Player';
import { chainStrike, mv, stealGold } from '../src/shared/sim/beachMoves';
import { IDLE_INTENT } from '../src/shared/sim/types';
import type { ShellHazard } from '../src/shared/sim/cannonCrab';
import { oldSkills } from './skills';

const TICK = 1 / 30;
const BEACH = ZONES.shipwreck_beach;
const ROOM = BOSS_ROOMS.shipwreck_beach;
const hero = (extra: Record<string, unknown> = {}) => ({ name: 'H', classId: 'sword' as const, level: 48, exp: 0, gold: 0, equipment: {}, bag: [], ...extra });
const run = (sim: Sim, secs: number) => {
  for (let n = 0; n < Math.round(secs / TICK); n++) sim.step(TICK, () => IDLE_INTENT);
};
/** A sturdy player with no defense (damage easy to read), at (x, z). */
function tough(sim: Sim, x: number, z: number, extra: Record<string, unknown> = {}): Player {
  const p = sim.addPlayer(hero(extra));
  p.stats.maxHp = 1e9;
  p.hp = 1e9;
  p.stats.def = 0;
  p.stats.hpRegen = 0;
  p.x = x;
  p.z = z;
  return p;
}
/** A sim of the beach with only one monster of `kind` left, standing at (x, z). */
function alone(kind: string, x = 0, z = 0): { sim: Sim; m: Monster } {
  const sim = new Sim(BEACH);
  const m = sim.monsters.find((q) => q.def.id === kind)!;
  sim.monsters = [m];
  m.x = x;
  m.z = z;
  return { sim, m };
}

// ---- the map, its pier and its room
{
  ok(!!BEACH && floorOf(BEACH) === 2 && hubOf(BEACH).id === HARBOR_ID, 'shipwreck_beach is on floor 2, its town is the harbour');
  ok(BEACH.levels[0] === 41 && BEACH.levels[1] === 50 && BEACH.theme === 'beach', 'Lv41–50, beach theme');
  ok(BEACH.portals.length === 1 && BEACH.portals[0].to === HARBOR_ID, 'one portal, back to the harbour');
  ok(BEACH.lair?.boss === 'cannon_crab' && !!ROOM && ROOM.boss?.monster === 'cannon_crab' && floorOf(ROOM) === 2, 'its summoner opens the crab\'s room, on floor 2');
  const kinds = [...new Set(BEACH.spawns.map((s) => s.monster))];
  ok(kinds.join() === 'hermit_crab,thief_gull,shock_eel,spike_turtle', `four kinds, camp to boss (${kinds.join()})`);
  const sim = new Sim(BEACH);
  ok(sim.monsters.length >= BEACH.spawns.length && sim.monsters.every((m) => m.level >= 41 && m.level <= 49), 'its monsters are Lv41–49');
  ok(sim.terrain.props.some((p) => p.key === 'summoner_crab'), 'the crab summoner stands on the map');
  // The harbour's top pier is open now.
  const harbor = new Sim(ZONE_HARBOR);
  const p = harbor.addPlayer(hero({ unlocks: ['floor2'] }));
  const pier = ZONE_HARBOR.portals.find((pt) => pt.to === BEACH.id)!;
  p.x = pier.x + 6;
  p.z = pier.z;
  run(harbor, 0.1);
  p.x = pier.x;
  p.z = pier.z;
  harbor.drainEvents();
  run(harbor, 0.2);
  ok(harbor.drainEvents().some((e) => e.t === 'travel' && e.zone === BEACH.id), 'the harbour pier takes you to the beach');
}

// ---- key, quest key, gate, gear quests
{
  ok(BOSS_KEY.cannon_crab === 'key_crab' && STONE_NAME.key_crab === 'ก้ามปูทอง', 'its key is the Golden Crab Claw');
  ok(BOSS_QUEST_KEY.cannon_crab === 'qkey_crab' && STONE_DESC.qkey_crab.includes('นักเดินเรือ'), 'its quest key comes from the navigator');
  ok(!!blockingGate(50, []) && !blockingGate(50, ['cannon_crab']), 'the Lv50 gate now blocks until the crab is beaten');
  ok(gearMaps().some((z) => z.id === BEACH.id), 'the beach has gear quests (owner 2026-11-26, tests/gear-quests-f2.test.ts)');
  const harbor = new Sim(ZONE_HARBOR);
  const hub = new Sim(ZONE_HUB);
  ok(harbor.questOffers(harbor.addPlayer(hero({ level: 45 }))).includes('cannon_crab'), 'the navigator offers the crab key quest');
  ok(!hub.questOffers(hub.addPlayer(hero({ level: 45 }))).includes('cannon_crab'), 'The Seeker does not');
}

// ---- hermit crab: hides when hit, takes less damage, strikes back
{
  const { sim, m } = alone('hermit_crab');
  const p = tough(sim, 1.2, 0);
  p.stats.crit = 0;
  const hp0 = m.hp;
  sim.hitMonster(p, m, 1);
  const first = hp0 - m.hp;
  ok(m.hideT > 0 && sim.time < m.guardUntil, 'hit: it hides in its shell');
  const hp1 = m.hp;
  sim.hitMonster(p, m, 1);
  const second = hp1 - m.hp;
  ok(second < first * (1 - mv('shell.cut')) * 1.3 && second > 0, `in its shell it takes about ${Math.round((1 - mv('shell.cut')) * 100)}% (${first} → ${second})`);
  const before = p.hp;
  run(sim, mv('shell.hide') + 0.2);
  ok(m.hideT <= 0 && p.hp < before, 'out again, it strikes back');
}

// ---- thief gull: steals real gold, gives it back when shot down in time
{
  const { sim, m } = alone('thief_gull');
  const p = tough(sim, 1, 0, { gold: 10000 });
  stealGold(sim, m, p);
  const took = Math.min(mv('steal.max'), Math.floor(10000 * mv('steal.share')));
  ok(p.gold === 10000 - took && m.stolen?.gold === took, `it takes ${took} G`);
  stealGold(sim, m, p);
  ok(p.gold === 10000 - took, 'no second theft while it carries gold');
  m.hp = 1;
  sim.hitMonster(p, m, 5);
  ok(!m.alive && p.gold === 10000, 'shot down: the gold comes back');
}
{
  const { sim, m } = alone('thief_gull');
  const p = tough(sim, 1, 0, { gold: 1e7 });
  stealGold(sim, m, p);
  ok(p.gold === 1e7 - mv('steal.max'), 'never more than the most per theft');
  m.stolen!.until = sim.time;
  run(sim, 0.1);
  m.hp = 1;
  sim.hitMonster(p, m, 5);
  ok(!m.stolen && p.gold === 1e7 - mv('steal.max'), 'too late: the gold is gone');
}

// ---- shock eel: the shock jumps from player to player, weaker each time
{
  const { sim, m } = alone('shock_eel');
  const a = tough(sim, 2, 0);
  const b = tough(sim, 2 + mv('chain.jumpRange') - 0.5, 0);
  const c = tough(sim, 2 + 2 * (mv('chain.jumpRange') - 0.5), 0);
  const far = tough(sim, 40, 40);
  m.target = a;
  chainStrike(sim, m, a);
  const lost = [a, b, c].map((q) => 1e9 - q.hp);
  ok(lost.every((n) => n > 0) && far.hp === 1e9, `three linked players hit, the far one not (${lost.map(Math.round).join(' / ')})`);
  ok(lost[1] < lost[0] && lost[2] < lost[1], 'weaker at each jump');
}

// ---- spike turtle: close hits bounce back, no loop with the sword's Thorn Armor
{
  const { sim, m } = alone('spike_turtle');
  const p = tough(sim, 1.2, 0);
  const hp0 = m.hp;
  sim.hitMonster(p, m, 1);
  const dealt = hp0 - m.hp;
  const back = 1e9 - p.hp;
  ok(Math.abs(back - Math.round(dealt * mv('thorns.share'))) <= 1, `a close hit: ${Math.round(mv('thorns.share') * 100)}% back (${dealt} → ${back})`);
  const far = tough(sim, 9, 0);
  sim.hitMonster(far, m, 1);
  ok(far.hp === 1e9, 'from afar: nothing back');
  p.reflect = 0.5;
  p.reflectUntil = sim.time + 10;
  const hp1 = m.hp;
  sim.hitMonster(p, m, 1);
  ok(m.hp < hp1, 'thorns against Thorn Armor ends (no endless bounce)');
}

// ---- the Giant Cannon Crab
{
  ok(MONSTERS.cannon_crab.brain === 'cannon_crab' && MONSTERS.cannon_crab.levels[0] === 50, 'the crab is the Lv50 boss with its own moves');
  const sim = new Sim(ROOM);
  const crab = sim.monsters.find((m) => m.isBoss)!;
  const p = tough(sim, crab.x + 6, crab.z);
  run(sim, 6);
  const shells = () => sim.hazards.filter((h): h is ShellHazard => h.k === 'shell');
  let saw = 0;
  let hurt = false;
  for (let i = 0; i < 400 && !(saw && hurt); i++) {
    // Stand on a ball about to land (and nowhere near the crab's claw), see it hurt.
    const ball = shells().find((h) => h.hit > sim.time);
    if (ball) {
      p.x = ball.x;
      p.z = ball.z;
    }
    const before = p.hp;
    run(sim, 0.1);
    saw = Math.max(saw, shells().length);
    if (ball && p.hp < before) hurt = true;
  }
  ok(saw > 0 && hurt, `cannonballs marked and landing (${saw} at once)`);
}
/** The crab's brain, its private timers reachable for the tests below. */
type CrabState = { holdCd: number; flingCd: number; sideCd: number; cannonCd: number; dashT: number; busy: boolean };
const brainOf = (sim: Sim, crab: Monster): CrabState => {
  sim.step(TICK, () => IDLE_INTENT);
  return crab.crab as unknown as CrabState;
};
/** A crab room with `p` beside the crab, fighting it, only the claw `kind` ready. */
function clawFight(kind: 'hold' | 'fling'): { sim: Sim; crab: Monster; p: Player; b: CrabState } {
  const sim = new Sim(ROOM);
  const crab = sim.monsters.find((m) => m.isBoss)!;
  const p = tough(sim, crab.x + 2.2, crab.z);
  crab.target = p;
  crab.state = 'chase';
  const b = brainOf(sim, crab);
  b.sideCd = b.cannonCd = 99;
  b.holdCd = kind === 'hold' ? 0 : 99;
  b.flingCd = kind === 'fling' ? 0 : 99;
  p.x = crab.x + 2.2;
  p.z = crab.z;
  return { sim, crab, p, b };
}
/** Runs `f` with these move numbers changed, then puts the balance back. */
function withMoves(moves: Record<string, number>, f: () => void): void {
  applyBalance({ moves });
  try {
    f();
  } finally {
    applyBalance({});
  }
}
{
  // Hold: held 2.3 s where they stand (no fling), and the cannon fires at them as the grab lands (code mode).
  const { sim, crab, p, b } = clawFight('hold');
  const anims: string[] = [];
  let heldAt = -1;
  let freeAt = -1;
  let shellsAtGrab = 0;
  let startX = 0;
  let maxMove = 0;
  let hurtByBall = false;
  for (let i = 0; i < 400 && freeAt < 0; i++) {
    const before = p.hp;
    run(sim, TICK);
    for (const e of sim.drainEvents()) if (e.t === 'anim' && e.id === crab.id && e.name.startsWith('claw')) anims.push(e.name);
    if (heldAt < 0 && p.snareT > 0) {
      heldAt = sim.time;
      startX = p.x;
      shellsAtGrab = sim.hazards.filter((h) => h.k === 'shell' && Math.hypot(h.x - p.x, h.z - p.z) < 0.01).length;
    } else if (heldAt >= 0) {
      maxMove = Math.max(maxMove, Math.abs(p.x - startX));
      if (p.snareT <= 0) freeAt = sim.time;
      if (p.hp < before && sim.hazards.some((h) => h.k === 'shell' && Math.abs(h.hit - sim.time) < 0.05)) hurtByBall = true;
    }
  }
  const held = freeAt - heldAt;
  ok(heldAt >= 0 && Math.abs(held - mv('crab.holdSec')) < 0.1, `hold claw: held ${held.toFixed(2)} s (${mv('crab.holdSec')})`);
  ok(anims.join() === 'claw,claw_hold', `no fling after the hold (${anims.join()})`);
  ok(maxMove < 0.05, `let go where they were (moved ${maxMove.toFixed(2)})`);
  ok(shellsAtGrab === 1 && hurtByBall, `cannon at the held one as the grab lands, hits them while held (${shellsAtGrab} on them)`);
  ok(b.holdCd > 5 && b.flingCd > 50, 'only the hold claw went on cooldown');
}
withMoves({ 'crab.holdCannon': 0 }, () => {
  // Hold, "on cooldown" mode: no cannon at the grab, one once its cooldown is up during the hold.
  const { sim, p, b } = clawFight('hold');
  let grabShells = -1;
  let laterShells = 0;
  for (let i = 0; i < 200; i++) {
    run(sim, TICK);
    if (p.snareT > 0 && grabShells < 0) {
      grabShells = sim.hazards.length;
      b.cannonCd = 0.5;
    }
    if (grabShells >= 0 && p.snareT > 0) laterShells = Math.max(laterShells, sim.hazards.length);
  }
  ok(grabShells === 0 && laterShells === mv('crab.cannonShells'), `mode "on cooldown": none at the grab, ${laterShells} once ready while holding`);
});
{
  // Fling: thrown at once, stunned through the slide, dazed 2 s from the moment the slide stops.
  const { sim, crab, p } = clawFight('fling');
  const anims: string[] = [];
  let flungAt = -1;
  let stopAt = -1;
  let freeAt = -1;
  let maxD = 0;
  let snared = false;
  let actedMidAir = false;
  for (let i = 0; i < 400 && freeAt < 0; i++) {
    run(sim, TICK);
    for (const e of sim.drainEvents()) if (e.t === 'anim' && e.id === crab.id && e.name.startsWith('claw')) anims.push(e.name);
    if (p.snareT > 0) snared = true;
    const sliding = Math.abs(p.kbx) + Math.abs(p.kbz) > 0.05;
    if (flungAt < 0 && sliding) flungAt = sim.time;
    if (flungAt >= 0) {
      maxD = Math.max(maxD, Math.hypot(p.x - crab.x, p.z - crab.z));
      if (stopAt < 0 && !sliding) stopAt = sim.time;
      if (sliding && p.stunT <= 0) actedMidAir = true;
      if (stopAt >= 0 && p.stunT <= 0) freeAt = sim.time;
    }
  }
  ok(!snared && anims.join() === 'claw,claw_fling', `fling claw: no hold, flung at once (${anims.join()})`);
  ok(maxD > 6, `flung far (${maxD.toFixed(1)} away)`);
  const daze = freeAt - stopAt;
  ok(!actedMidAir && stopAt > flungAt, `stunned all through the slide (${(stopAt - flungAt).toFixed(2)} s)`);
  ok(Math.abs(daze - mv('crab.flingDaze')) < 0.1, `then dazed ${daze.toFixed(2)} s counted from the stop (${mv('crab.flingDaze')})`);
  run(sim, 1);
  ok(Math.hypot(p.x - ROOM.boss!.x, p.z - ROOM.boss!.z) <= (ROOM.arenaRadius ?? 11) + 1.6, 'and never out of the arena');
}
{
  // Both claws ready at once: either, about half each.
  let holds = 0;
  const N = 200;
  for (let i = 0; i < N; i++) {
    const { sim, b } = clawFight('hold');
    b.flingCd = 0;
    run(sim, Math.max(mv('crab.holdWindup'), mv('crab.flingWindup')) + 0.2);
    if (b.holdCd > 5) holds++;
  }
  ok(holds > N * 0.35 && holds < N * 0.65, `both ready: hold ${holds}/${N}, fling the rest`);
}
{
  // Low HP: into the shell; 3 waves 1.5 s apart, each 12 balls + one under each player (where they stand then),
  // landing 1.2 s after; hidden until the last wave is down.
  const sim = new Sim(ROOM);
  const crab = sim.monsters.find((m) => m.isBoss)!;
  const p = tough(sim, crab.x + 5, crab.z);
  const q = tough(sim, crab.x - 5, crab.z + 3);
  crab.target = p;
  crab.state = 'chase';
  crab.hp = crab.maxHp * mv('crab.lowHp') * 0.9;
  const seen = new Map<number, ShellHazard>();
  const shells = () => sim.hazards.filter((h): h is ShellHazard => h.k === 'shell');
  let hideStart = -1;
  let underQ = 0;
  for (let i = 0; i < Math.round(6 / TICK); i++) {
    // q walks between waves: each wave's ball under them follows.
    if (i % 20 === 10) q.x += 1;
    run(sim, TICK);
    if (hideStart < 0 && sim.time < crab.guardUntil) hideStart = sim.time;
    for (const h of shells()) {
      // Barrage balls only (its plain cannon fires again once it is out of the shell).
      if (seen.has(h.id) || !h.up) continue;
      seen.set(h.id, { ...h });
      if (Math.hypot(h.x - q.x, h.z - q.z) < 0.01) underQ++;
    }
  }
  const all = [...seen.values()];
  const starts = [...new Set(all.map((h) => h.start.toFixed(3)))].map(Number).sort((a, b) => a - b);
  const per = starts.map((s) => all.filter((h) => Math.abs(h.start - s) < 1e-3).length);
  const gaps = starts.slice(1).map((s, i) => s - starts[i]);
  ok(hideStart >= 0 && crab.guard === mv('crab.shellCut'), 'low HP: hides in its shell');
  ok(starts.length === mv('crab.barrageWaves'), `${mv('crab.barrageWaves')} waves (${starts.length})`);
  ok(gaps.every((g) => Math.abs(g - mv('crab.barrageGap')) < 0.05), `${mv('crab.barrageGap')} s apart (${gaps.map((g) => g.toFixed(2)).join(', ')})`);
  ok(per.every((n) => n === mv('crab.barrageShells') + 2), `each wave ${mv('crab.barrageShells')} + 2 players (${per.join(', ')})`);
  ok(underQ === starts.length, `a ball under the walking player each wave (${underQ})`);
  ok(all.every((h) => Math.abs(h.hit - h.start - mv('crab.barrageFall')) < 1e-6 && h.up === 1), `every barrage ball lands ${mv('crab.barrageFall')} s after its wave, drawn up into the sky`);
  const hide = crab.guardUntil - starts[0];
  ok(Math.abs(hide - (2 * mv('crab.barrageGap') + mv('crab.barrageFall'))) < 0.05, `hidden until the last wave lands (${hide.toFixed(2)} s)`);
  ok(Math.abs(Math.max(...all.map((h) => h.hit)) - crab.guardUntil) < 0.05, 'the shell opens as the last ball lands');
  crab.hp = 0;
  sim.hitMonster(p, crab, 1);
  ok(!crab.alive && sim.hazards.length === 0, 'dead: nothing left on the ground');
}
{
  // Skills near it: about 30% of the time a sidestep (only when free and the shared cooldown is ready).
  const sim = new Sim(ROOM);
  const crab = sim.monsters.find((m) => m.isBoss)!;
  const p = tough(sim, crab.x + 6, crab.z);
  crab.target = p;
  crab.state = 'chase';
  const b = brainOf(sim, crab);
  const tries = (from: Player, n: number, before: () => void): number => {
    let k = 0;
    for (let i = 0; i < n; i++) {
      before();
      b.dashT = 0;
      sim.onPlayerSkill(from);
      if (b.dashT > 0) k++;
    }
    b.dashT = 0;
    return k;
  };
  const N = 4000;
  const dodged = tries(p, N, () => { b.sideCd = 0; });
  ok(Math.abs(dodged / N - mv('crab.dodgeChance')) < 0.03, `dodges a skill ${(100 * dodged / N).toFixed(1)}% of the time (${100 * mv('crab.dodgeChance')}%)`);
  b.sideCd = 0;
  for (let i = 0; i < 200 && b.dashT <= 0; i++) sim.onPlayerSkill(p);
  ok(b.dashT > 0 && b.sideCd > 6, 'a dodge spends the shared sidestep cooldown');
  b.dashT = 0;
  const far = tough(sim, crab.x + mv('crab.dodgeRange') + crab.radius + 2, crab.z);
  ok(tries(far, 300, () => { b.sideCd = 0; }) === 0, 'not for a skill from further than its range');
  ok(tries(p, 300, () => { b.sideCd = 3; }) === 0, 'not while the sidestep cooldown runs');
  crab.windupT = 0.5;
  ok(tries(p, 300, () => { b.sideCd = 0; }) === 0, 'not in the middle of a wind-up');
  crab.windupT = 0;
  crab.stunT = 1;
  ok(tries(p, 300, () => { b.sideCd = 0; }) === 0, 'not while stunned');
  crab.stunT = 0;
  withMoves({ 'crab.dodgeChance': 1 }, () => {
    b.sideCd = 0;
    sim.onPlayerSkill(p);
    const hp = crab.hp;
    sim.hitMonster(p, crab, 1);
    ok(b.dashT > 0 && crab.hp < hp && !crab.untargetable, 'switch off (code): still hittable while dodging');
    run(sim, 0.5);
  });
  withMoves({ 'crab.dodgeChance': 1, 'crab.dodgeInvuln': 1 }, () => {
    b.sideCd = 0;
    sim.onPlayerSkill(p);
    const hp = crab.hp;
    sim.hitMonster(p, crab, 1);
    ok(b.dashT > 0 && crab.hp === hp && crab.untargetable, 'switch on: not hurt while dodging');
    run(sim, 0.5);
    ok(!crab.untargetable, 'and hittable again after the dash');
  });
}
{
  // Stunned mid-hold or mid-hide: neither lasts longer than it should (both end on sim time).
  const { sim, crab, p } = clawFight('hold');
  let heldAt = -1;
  let freeAt = -1;
  for (let i = 0; i < 400 && freeAt < 0; i++) {
    run(sim, TICK);
    if (heldAt < 0 && p.snareT > 0) {
      heldAt = sim.time;
      crab.stunT = 1.5;
    } else if (heldAt >= 0 && p.snareT <= 0) freeAt = sim.time;
  }
  run(sim, 1.5);
  ok(Math.abs(freeAt - heldAt - mv('crab.holdSec')) < 0.1 && p.snareT <= 0, `stunned crab: hold still ends on time (${(freeAt - heldAt).toFixed(2)} s), not held again after`);
  const sim2 = new Sim(ROOM);
  const crab2 = sim2.monsters.find((m) => m.isBoss)!;
  const q = tough(sim2, crab2.x + 5, crab2.z);
  crab2.target = q;
  crab2.state = 'chase';
  crab2.hp = crab2.maxHp * mv('crab.lowHp') * 0.9;
  run(sim2, 1);
  crab2.stunT = 2;
  const end = crab2.guardUntil;
  run(sim2, end - sim2.time + 0.1);
  ok((crab2.crab as unknown as { hideUntil: number }).hideUntil === 0 && crab2.stunT <= 0, 'stunned crab: out of the shell as the last wave lands');
}
{
  // Defaults, standing next to it for 20 s: when each claw goes (printed for the owner's numbers).
  const sim = new Sim(ROOM);
  const crab = sim.monsters.find((m) => m.isBoss)!;
  const p = tough(sim, crab.x + 2.2, crab.z);
  crab.target = p;
  crab.state = 'chase';
  const log: string[] = [];
  for (let i = 0; i < Math.round(20 / TICK); i++) {
    if (p.snareT <= 0 && p.stunT <= 0 && Math.abs(p.kbx) + Math.abs(p.kbz) < 0.05) {
      p.x = crab.x + 2.2;
      p.z = crab.z;
    }
    run(sim, TICK);
    for (const e of sim.drainEvents()) if (e.t === 'anim' && e.id === crab.id && (e.name === 'claw_hold' || e.name === 'claw_fling')) log.push(`${e.name === 'claw_hold' ? 'จับ' : 'เหวี่ยง'}@${sim.time.toFixed(1)}`);
  }
  ok(log.length >= 2, `claws in 20 s with the code numbers: ${log.join(' ')}`);
}
withMoves({ 'crab.dodgeChance': 1 }, () => {
  // A real Q cast next to it: it sidesteps, and an instant hit of that skill has still landed.
  const sim = new Sim(ROOM);
  const crab = sim.monsters.find((m) => m.isBoss)!;
  const p = tough(sim, crab.x + 1.5, crab.z, { skills: oldSkills('sword') });
  crab.target = p;
  crab.state = 'chase';
  const b = brainOf(sim, crab);
  b.sideCd = 0;
  b.holdCd = b.flingCd = b.cannonCd = 99;
  crab.windupT = 0;
  p.x = crab.x + 1.5;
  p.z = crab.z;
  p.mp = 1e6;
  p.cd = {};
  const hp = crab.hp;
  sim.step(TICK, (x) => (x === p ? { ...IDLE_INTENT, aim: { x: crab.x, z: crab.z }, skills: ['q'] } : IDLE_INTENT));
  ok(b.dashT > 0, 'a real Q cast next to it makes it sidestep');
  ok(crab.hp < hp, `and the instant hit of that skill still landed (${Math.round(hp - crab.hp)} damage)`);
});

// ---- /admin numbers
{
  const code = codeMoves();
  ok(Object.keys(code).length === Object.keys(MOVE_PARAMS).length && code['crab.cannonMult'] === 1.5, 'every move number has its code value');
  const b = mergeBalance({});
  b.moves['steal.max'] = 900;
  b.moves['crab.hpMult'] = 2;
  const c = checkBalance(b, true);
  ok('tuning' in c && c.tuning?.moves?.['steal.max'] === 900 && Object.keys(c.tuning?.moves ?? {}).length === 2, 'saved: only what differs');
  ok(balanceChanges({}, { moves: b.moves }).includes('ขโมยได้สูงสุดต่อครั้ง 500 → 900'), 'and in the audit line');
  const bad = mergeBalance({});
  bad.moves['chain.jumps'] = 99;
  ok('error' in checkBalance(bad, true), 'out of range is refused');
  if ('tuning' in c && c.tuning) applyBalance(c.tuning);
  ok(mv('steal.max') === 900 && currentBalance().moves['crab.hpMult'] === 2, 'in use at once');
  const sim = new Sim(ROOM);
  const crab = sim.monsters.find((m) => m.isBoss)!;
  ok(Math.abs(crab.maxHp / (MONSTERS.cannon_crab.hp * 7 * 0.5) - 2) < 0.01, `the crab's HP ×2 from /admin (${crab.maxHp})`);
  applyBalance({});
}

finish('floor2-map1');
