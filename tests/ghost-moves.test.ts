// The Ghost Captain's five new moves and darker fog (owner 2026-12-02, src/shared/sim/ghostCaptain.ts): shades in the fog,
// the soul drain, the ghost sword's curse rings (no potions), the crew blowing up, the cannon curse when he is low, their gap,
// switches and /admin numbers. On real Sims, no server. These are his moves with hide-and-seek and sirens switched off (the
// timed fog, shades, sailors); those two are in tests/ghost-hide.test.ts.
import { finish, ok } from './check';
import { BOSS_ROOMS, arenaRadius } from '../src/shared/data/zones';
import { applyBalance, checkBalance, mergeBalance } from '../src/shared/balance';
import { SHOUT_MOVES } from '../src/shared/bossShout';
import { moveSections } from '../src/shared/mobCatalog';
import { MONSTERS } from '../src/shared/data/monsters';
import { moveSteps } from '../src/client/paperMoves';
import { Sim } from '../src/shared/sim/Sim';
import type { Monster } from '../src/shared/sim/Monster';
import type { Player } from '../src/shared/sim/Player';
import type { FogHazard, GhostCaptainBrain, GhostMarkHazard } from '../src/shared/sim/ghostCaptain';
import type { SimEvent } from '../src/shared/sim/types';
import { mv } from '../src/shared/sim/beachMoves';
import { IDLE_INTENT, type Intent } from '../src/shared/sim/types';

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
/** Only `on` of his moves, the big ones at once (first 0). */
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
function room(px = 4, keys = 1): { sim: Sim; cap: Monster; p: Player; brain: () => GhostCaptainBrain } {
  const sim = new Sim(ROOM, { keys });
  const cap = sim.monsters.find((m) => m.isBoss)!;
  const p = tough(sim, cap.x + px, cap.z);
  cap.target = p;
  cap.state = 'chase';
  return { sim, cap, p, brain: () => cap.ghostCaptain! };
}
const events: SimEvent[] = [];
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
function untilFog(sim: Sim, each?: () => void): FogHazard | undefined {
  for (let n = 0; n < 15 / TICK; n++) {
    const f = fogOf(sim);
    if (f) return f;
    run(sim, TICK, each);
  }
  return undefined;
}
const shades = (sim: Sim) => sim.monsters.filter((m) => m.alive && m.def.id === 'ghost_shade');
const R = arenaRadius(ROOM);

// ---- the fog: darker, from /admin
{
  only(['fog'], { 'ghost.fogDark': 70, 'ghost.fogEdge': 3 });
  const { sim, p } = room();
  const f = untilFog(sim, place(p, C.x + 4, C.z));
  ok(!!f && Math.abs(f.dark! - 0.7) < 1e-9 && f.edge === 3, 'the fog carries its darkness and soft edge from /admin');
  ok(!f!.dr, 'drain off: no drain line');
  only(['fog']);
  const g = untilFog(room().sim);
  ok(!!g && g.dark! >= 0.95, `code's fog is near black (${g?.dark})`);
}

// ---- shades
{
  only(['fog', 'shade']);
  const { sim, cap, p, brain } = room();
  const f = untilFog(sim, place(p, C.x + 4, C.z))!;
  cap.stunT = 1e3;
  ok(shades(sim).length === 0, 'no shades before the fog has closed');
  run(sim, f.hit - sim.time + mv('ghost.shadeDelay') + 0.1, place(p, C.x + 4, C.z));
  ok(shades(sim).length === mv('ghost.shadeCount') && brain().shadeCount === 3, `${mv('ghost.shadeCount')} shades split off`);
  const hp0 = p.hp;
  // One hit each: gone, nothing blows up.
  for (const s of shades(sim)) sim.hitMonster(p, s, 1);
  run(sim, 1, place(p, C.x + 4, C.z));
  ok(shades(sim).length === 0 && brain().shadeCount === 0, 'one hit and a shade is gone');
  ok(p.hp === hp0, 'shades hit down blow nothing up');
  ok(p.exp === 0 && sim.loots.length === 0, 'no reward for a shade');
}
{
  only(['fog', 'shade']);
  const { sim, cap, p } = room();
  const f = untilFog(sim, place(p, C.x + 6, C.z))!;
  cap.stunT = 1e3;
  run(sim, f.hit - sim.time + mv('ghost.shadeDelay') + 0.1, place(p, C.x + 6, C.z));
  const hp0 = p.hp;
  let blastSeen = false;
  run(sim, 5, () => {
    place(p, C.x + 6, C.z)();
    if (marks(sim, 'blast').length) blastSeen = true;
  });
  ok(blastSeen, 'a shade that reaches you shows its blast ring first');
  ok(p.hp < hp0, 'then it blows up on you');
  run(sim, f.end - sim.time + 0.2);
  ok(!fogOf(sim) && shades(sim).length === 0, 'the fog lifts: any shade left goes with it');
}

// ---- soul drain
{
  only(['fog', 'drain']);
  const { sim, cap, p } = room();
  const far = tough(sim, cap.x - mv('ghost.drainDist') - 2, cap.z);
  const stay = () => {
    p.x = cap.x + 3;
    p.z = cap.z;
    far.x = cap.x - mv('ghost.drainDist') - 2;
    far.z = cap.z;
  };
  const f = untilFog(sim, stay)!;
  ok(f.dr === mv('ghost.drainDist'), 'the drain line goes out with the fog');
  run(sim, f.hit - sim.time + mv('ghost.drainGrace') - 0.2, stay);
  ok(far.hp === HP, 'not before its grace once the fog has closed');
  run(sim, 2.5, stay);
  ok(far.hp < HP, 'too far from him in the fog: drained');
  ok(p.hp === HP, 'close to him: untouched');
  ok(Math.hypot((fogOf(sim)!.bx ?? 0) - cap.x, (fogOf(sim)!.bz ?? 0) - cap.z) < 0.01, 'its line follows him');
}

// ---- the ghost sword
{
  only(['sword'], { 'ghost.swordCd': 120 });
  const { sim, p, cap } = room();
  const q = tough(sim, cap.x - 5, cap.z + 2);
  const bag = [{ potion: 'hp' as const, size: 's' as const, count: 5 }];
  p.bag.splice(0, p.bag.length, ...(bag as typeof p.bag));
  let h: GhostMarkHazard | undefined;
  for (let n = 0; n < 6 / TICK && !h; n++) {
    run(sim, TICK);
    h = marks(sim, 'sword')[0];
  }
  const rings = marks(sim, 'sword');
  ok(rings.length === 2, `a curse ring under every player (${rings.length})`);
  ok(Math.abs(h!.hit - h!.start - 0.4 - mv('ghost.swordWarn')) < 0.01, `warned ${mv('ghost.swordWarn')} s after the plant`);
  const qx = q.x;
  const qz = q.z;
  // q runs out of its ring, p stays in.
  const hp0 = p.hp;
  run(sim, h!.hit - sim.time + 0.1, place(q, qx + 6, qz));
  ok(p.hp < hp0 && q.hp === HP, 'stayed in the ring: hurt; ran out: untouched');
  ok(p.noPotUntil > sim.time && q.noPotUntil === 0, 'only who stayed is cursed');
  p.hp = HP / 2;
  run(sim, 0.2, undefined, (x) => (x === p ? { ...IDLE_INTENT, potion: 'hp' } : IDLE_INTENT));
  ok((p.bag[0] as { count: number }).count === 5, 'cursed: no potion is drunk (none used up)');
  run(sim, mv('ghost.swordNoPot') + 0.2);
  run(sim, 0.2, undefined, (x) => (x === p ? { ...IDLE_INTENT, potion: 'hp' } : IDLE_INTENT));
  ok((p.bag[0] as { count: number }).count === 4, 'after the curse: drinking again');
}

// ---- the crew blowing up
{
  only(['bell', 'crew'], { 'ghost.bellCount': 2, 'ghost.crewCd': 120 });
  const { sim, cap, p } = room(7);
  const hold = place(p, C.x + 7, C.z);
  let rushed: Monster[] = [];
  for (let n = 0; n < 10 / TICK && !rushed.length; n++) {
    run(sim, TICK, hold);
    rushed = sim.monsters.filter((m) => m.alive && m.ghostRush);
  }
  ok(rushed.length === 2, `his bell's sailors sent charging (${rushed.length})`);
  ok(marks(sim, 'rush').length === 2, 'each with its ring round it');
  ok(rushed.every((c) => !c.noHit && !c.fade), 'in sight and open to hits');
  // Kill one on the way: no blast from it. He stands stunned meanwhile (his own hits left out).
  cap.stunT = 1e3;
  for (const m of sim.monsters) if (m.alive && m.def.id === 'ghost_sailor' && !m.ghostRush) m.alive = false;
  const [a, b] = rushed;
  sim.hitMonster(p, a, 1e6);
  const hp0 = p.hp;
  let fused = false;
  run(sim, 6, () => {
    hold();
    if (marks(sim, 'blast').length) fused = true;
  });
  ok(!a.alive && fused && !b.alive, 'the other one reaches you, shows its blast ring and blows up');
  const one = mv('ghost.crewMult') * cap.atk;
  const lost = hp0 - p.hp;
  ok(lost > one * 0.7 && lost < one * 1.4, `one blast taken, not two (${lost} ~ ${Math.round(one)})`);
  ok(!sim.hazards.some((h) => h.k === 'gmark'), 'their rings go');
}

// ---- the cannon curse when he is low
{
  only(['cannon'], { 'ghost.cannonCd': 120 });
  const { sim, cap, p, brain } = room();
  run(sim, 2);
  ok(!brain().enraged && !marks(sim, 'ball').length, 'full HP: no cannon');
  cap.hp = cap.maxHp * (mv('ghost.cannonAt') - 0.05);
  run(sim, 0.5, place(p, C.x + 4, C.z));
  ok(brain().enraged, 'under his share: enraged');
  ok(events.some((e) => e.t === 'banner' && e.text === 'คำสาปปืนใหญ่เรือผี!'), 'with a banner');
  const balls = marks(sim, 'ball');
  ok(balls.length === mv('ghost.cannonBalls') + 1, `a ring under the player and ${mv('ghost.cannonBalls')} across the arena (${balls.length})`);
  ok(balls.every((b) => Math.hypot(b.x - C.x, b.z - C.z) <= R + 0.01 && b.fromX !== undefined), 'all in the arena, each lobbed from outside');
  ok(balls.every((b) => b.hit - b.start >= mv('ghost.cannonWarn') - 0.01), 'every ring warns first');
  const under = balls.find((b) => Math.hypot(b.x - p.x, b.z - p.z) < 0.01)!;
  const hp0 = p.hp;
  run(sim, under.hit - sim.time + 0.1, place(p, C.x + 4, C.z));
  ok(p.hp < hp0, 'stood on its ring: hit');
}
{
  // Enraged, his cooldowns are shorter.
  only(['warp'], { 'ghost.cannonOn': 1, 'ghost.cannonBalls': 0, 'ghost.cannonCd': 120 });
  const count = (low: boolean): number => {
    const { sim, cap, p } = room(6);
    if (low) cap.hp = cap.maxHp * 0.1;
    let n = 0;
    let was = false;
    run(sim, 60, () => {
      place(p, cap.x + 6, cap.z)();
      if (cap.fade && !was) n++;
      was = cap.fade;
    });
    return n;
  };
  const calm = count(false);
  const rage = count(true);
  ok(rage > calm, `enraged he warps more often (${calm} → ${rage})`);
}

// ---- all together: never two big warnings at once
{
  set({ 'ghost.hideOn': 0, 'ghost.sirenOn': 0 });
  const { sim, cap, p } = room(5);
  const q = tough(sim, cap.x - 5, cap.z);
  const seen = new Set<string>();
  let stacked = 0;
  run(sim, 100, () => {
    if (sim.time > 50 && cap.hp > cap.maxHp * 0.2) cap.hp = cap.maxHp * 0.2;
    const open = marks(sim).filter((h) => (h.kind === 'sword' || h.kind === 'ball') && sim.time < h.hit);
    for (const h of marks(sim)) seen.add(h.kind);
    if (fogOf(sim)) seen.add('fog');
    if (shades(sim).length) seen.add('shade');
    if (cap.fade) seen.add('warp');
    if (open.some((h) => h.kind === 'sword') && open.some((h) => h.kind === 'ball')) stacked++;
    p.hp = q.hp = HP;
    // Kept out of his reach (in the arena), so he warps to them.
    if (sim.time % 20 < 10) {
      const side = cap.x > C.x ? -1 : 1;
      place(p, cap.x + side * 6, cap.z)();
    }
  });
  ok(['fog', 'shade', 'warp', 'sword', 'rush', 'blast', 'ball'].every((k) => seen.has(k)), `every move comes by itself (${[...seen].join()})`);
  ok(stacked === 0, `sword rings and cannonballs never warn at once (${stacked})`);
  const lines = SHOUT_MOVES.filter((s) => s.id.startsWith('ghost.')).map((s) => s.code as string);
  const shouted = new Set(events.filter((e) => e.t === 'text').map((e) => (e as { text: string }).text));
  ok(lines.length === 4 && lines.every((l) => shouted.has(l)), 'he shouts a line for each');
}

// ---- switches
{
  only(['fog', 'bell', 'warp'], { 'ghost.cannonOn': 0 });
  const { sim, cap } = room(5);
  events.length = 0;
  run(sim, 40, () => {
    if (sim.time > 10) cap.hp = cap.maxHp * 0.1;
  });
  ok(!events.some((e) => e.t === 'banner' && e.text === 'คำสาปปืนใหญ่เรือผี!') && !cap.ghostCaptain!.enraged, 'cannon off: no rage');
  ok(!sim.monsters.some((m) => m.def.id === 'ghost_shade') && !sim.hazards.some((h) => h.k === 'gmark'), 'all five off: only his old moves');
}

// ---- keys
{
  only(['sword'], { 'ghost.swordCd': 120 });
  const hit = (keys: number): number => {
    const { sim, cap, p } = room(4, keys);
    let h: GhostMarkHazard | undefined;
    for (let n = 0; n < 6 / TICK && !h; n++) {
      run(sim, TICK, place(p, C.x + 4, C.z));
      h = marks(sim, 'sword')[0];
    }
    // Only the ring's hit counted: he stands stunned meanwhile.
    cap.stunT = 1e3;
    const hp0 = p.hp;
    run(sim, h!.hit - sim.time + 0.1, place(p, C.x + 4, C.z));
    return hp0 - p.hp;
  };
  const one = hit(1);
  const three = hit(3);
  ok(one > 0 && three > one * 2.3 && three < one * 3.7, `3 keys, about 3 times the damage (${one} → ${three})`);
}

// ---- his death
{
  only(['fog', 'shade', 'bell', 'crew'], { 'ghost.bellCount': 2 });
  const { sim, cap, p } = room(6);
  const f = untilFog(sim, place(p, C.x + 6, C.z))!;
  run(sim, f.hit - sim.time + mv('ghost.shadeDelay') + 0.2, place(p, C.x + 6, C.z));
  ok(shades(sim).length > 0, 'shades out');
  cap.hp = 1;
  sim.hitMonster(p, cap, 5);
  run(sim, 1.2);
  ok(!cap.alive && sim.hazards.length === 0 && shades(sim).length === 0 && !sim.monsters.some((m) => m.alive && m.def.id === 'ghost_sailor'),
    'he dies: fog, shades, crew and warnings go with him');
}

// ---- /admin and the pictures
{
  applyBalance({});
  const titles = moveSections(MONSTERS.ghost_captain).map((s) => s.title);
  ok(['หมอกผี', 'หมอกซ่อนหา', 'เงาแยกร่าง', 'หมอกดูดวิญญาณ', 'ดาบผีสิงร่าง', 'ลูกน้องพุ่งระเบิด', 'คำสาปปืนใหญ่'].every((t) => titles.includes(t)), `a block for each on his panel (${titles.join(', ')})`);
  ok(moveSections(MONSTERS.ghost_shade).some((s) => s.keys.includes('ghost.shadeHp')), 'the shade\'s panel shows its numbers');
  const moves = ['walk', 'slash', 'bell', 'vanish'];
  ok(['sword', 'order', 'cannon'].every((n) => !!moveSteps('ghost_captain', moves, n, 1)?.length), 'each move has pictures on his sheet');
}

applyBalance({});
finish('ghost-moves');
