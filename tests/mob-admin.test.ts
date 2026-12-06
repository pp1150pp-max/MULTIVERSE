// /admin's "ปรับ มอน-บอส" menu (owner 2026-12-01), without a server: every monster and every move number has a panel to
// show on, its save part takes only its own keys (mobPart.ts), and floor 1's bosses scale with their new multipliers.
// The server side of the save part is in balance.test.ts.
import { applyBalance, checkBalance, mergeBalance } from '../src/shared/balance';
import { MONSTERS } from '../src/shared/data/monsters';
import { BOSS_ROOMS, FARM_IDS, NO_BOOST, type SpawnArea } from '../src/shared/data/zones';
import { bossKeys, homeMapId, mapMonsters, moveSections, powerKeys, speedKey } from '../src/shared/mobCatalog';
import { takeMobPart } from '../src/shared/mobPart';
import { MOVE_GROUPS, MOVE_PARAMS } from '../src/shared/moveTuning';
import { monsterStrength } from '../src/shared/power';
import { WitchSpells } from '../src/shared/sim/bogWitch';
import { Monster } from '../src/shared/sim/Monster';
import { finish, ok } from './check';

const all = Object.values(MONSTERS);

// ---------------------------------------------------------- nothing is left without a place
const homeless = all.filter((d) => !homeMapId(d)).map((d) => d.id);
ok(homeless.length === 0, `every monster has a map to be picked on (${homeless.join() || 'none left out'})`);
ok(FARM_IDS.flatMap((id) => mapMonsters(id)).length === all.length, 'each monster is listed on exactly one map');
const shown = new Set(all.flatMap((d) => [...bossKeys(d), ...moveSections(d).flatMap((s) => s.keys)]));
const hidden = Object.keys(MOVE_PARAMS).filter((k) => !shown.has(k));
ok(hidden.length === 0, `every move number is on some monster's panel (${hidden.join() || 'none left out'})`);
ok(all.every((d) => moveSections(d).every((s) => s.keys.length === s.labels.length && s.labels.every(Boolean))), 'every block has a label per number');
ok(all.filter((d) => d.behavior === 'boss').every((d) => powerKeys(d)?.every((k) => k in MOVE_PARAMS)), 'every boss has HP and ATK multipliers');
ok(moveSections(MONSTERS.cannon_crab).every((s) => s.keys.every((k) => !/(hp|atk|speed)Mult$/.test(k))), "the multipliers are not repeated among a boss's moves");
const walking = all.filter((d) => speedKey(d)).map((d) => d.id).sort().join();
ok(walking === 'bog_witch,cannon_crab,forest_bear,ghost_captain,pegleg_captain,yeti', `a walking speed multiplier for the bosses that walk, none for the heart or the kraken (${walking})`);
ok(all.every((d) => !speedKey(d) || (MOVE_PARAMS[speedKey(d)!].code === 1 && moveSections(d).every((s) => !s.keys.includes(speedKey(d)!)))), '…×1 in the code, not repeated among its moves');

const kraken = moveSections(MONSTERS.kraken).map((s) => s.title.replace(/\s*\([^)]*\)$/, ''));
ok(new Set(kraken).size === kraken.length, "a move's phase numbers share its block (the kraken's)");

// ---------------------------------------------------------- the save part
{
  const saved = checkBalance({ hpRegenMult: 0.5, bossSwitchSec: 20, mobPack: { emerald_forest: 2 }, fxLayer: { glow: 2, townEdge: 3 }, skills: { maxRank: 12 } }, true).tuning!;
  const draft = checkBalance({ hpRegenMult: 0.9, bossSwitchSec: 30, fxLayer: { glow: 3, bossFx: false } }, true).tuning!;
  const mob = checkBalance(takeMobPart(saved, draft), false).tuning!;
  ok(mob.bossSwitchSec === 30 && mob.mobPack === undefined && mob.fxLayer?.bossFx === false, 'the menu part takes its keys; one the draft leaves out goes back to the code');
  ok(mob.hpRegenMult === 0.5 && mob.skills?.maxRank === 12 && mob.fxLayer?.glow === 2 && mob.fxLayer?.townEdge === undefined,
    "…and leaves the rest alone, fxLayer's other settings included");
  const rest = checkBalance(takeMobPart(draft, saved), false).tuning!;
  ok(rest.hpRegenMult === 0.9 && rest.bossSwitchSec === 20 && rest.mobPack?.emerald_forest === 2 && rest.fxLayer?.glow === 3 && rest.fxLayer?.townEdge === 3 && rest.fxLayer?.bossFx === undefined,
    "the balance tab's part keeps the menu's keys as saved");
  ok(JSON.stringify(takeMobPart({}, {})) === '{}', 'nothing in, nothing out (no empty fxLayer)');
}

// ---------------------------------------------------------- floor 1's bosses scale now
const AREA = { monster: 'x', x: 0, z: 0, radius: 1, count: 1, respawn: [5, 5] } as SpawnArea;
const mk = (id: string) => new Monster(1, MONSTERS[id], MONSTERS[id].levels[0], AREA, 0, 0, NO_BOOST);
for (const id of ['forest_bear', 'bog_witch', 'yeti', 'volcano_heart']) {
  applyBalance({});
  const room = Object.values(BOSS_ROOMS).find((z) => z.boss?.monster === id)!;
  const before = mk(id);
  const strength = monsterStrength(room, mergeBalance({}));
  const tuning = checkBalance({ moves: { [`${id}.hpMult`]: 2, [`${id}.atkMult`]: 1.5 } }, true).tuning!;
  applyBalance(tuning);
  const after = mk(id);
  ok(Math.abs(after.maxHp - before.maxHp * 2) <= 1 && Math.abs(after.atk - before.atk * 1.5) < 1e-6, `${id}: HP ×2 and ATK ×1.5 (${before.maxHp} → ${after.maxHp})`);
  ok(Math.abs(monsterStrength(room, mergeBalance(tuning)) / strength - 3) < 1e-6, `${id}: Power's boss strength follows`);
  before.retune();
  ok(Math.abs(before.maxHp - after.maxHp) <= 1 && before.hp === before.maxHp, `${id}: one already out takes it at once, HP share kept`);
}
applyBalance({});
ok(checkBalance({ moves: { 'yeti.hpMult': 11 } }, true).error !== undefined, 'over ×10 refused');
ok([0.4, 3.1].every((n) => checkBalance({ moves: { 'yeti.speedMult': n } }, true).error !== undefined), 'walking speed outside ×0.5–×3 refused');
ok(checkBalance({ moves: { 'kraken.speedMult': 2 } }, true).error !== undefined, 'no walking speed for the kraken');
ok(checkBalance({ moves: { 'yeti.speedMult': 1 } }, true).tuning!.moves === undefined, '×1 is the code: not saved');
ok(checkBalance({ moves: { 'dragon.hpMult': 2 } }, true).error !== undefined, 'an unknown boss refused');

// ---------------------------------------------------------- each monster's own move numbers (monsterParams.ts)
const params = MOVE_GROUPS.flatMap((g) => g.params);
ok(new Set(params.map((q) => q.key)).size === params.length, 'no number is listed twice');
const outside = params.filter((q) => q.code < q.min || q.code > q.max).map((q) => q.key);
ok(outside.length === 0, `every code value is inside what /admin accepts (${outside.join() || 'all'})`);
const code = mergeBalance({}).moves;
ok(code['wild_boar.charge.cd'] === 6 && code['wild_boar.charge.warn'] === 0.65 && code['wild_boar.charge.len'] === 8 && code['wild_boar.charge.speed'] === 3.6 && code['wild_boar.charge.mult'] === 1.6 && code['wild_boar.charge.kb'] === 9,
  "charging starts from the game's old numbers");
ok(code['wild_rabbit.flee.chance'] === 0.4 && code['wild_rabbit.flee.sec'] === 1.2 && code['forest_wolf.pack.range'] === 9, '…fleeing and packs too');
ok(code['green_slime.hit.warn'] === 0.35 && code['snow_sprite.hit.warn'] === 0.5 && code['yeti.hit.warn'] === 0.5 && code['forest_wolf.pounce.warn'] === 0.35 && code['cutlass_pirate.pounce.warn'] === 0.35,
  '…and the wind-ups, the pounce of helpers included');
ok(code['yeti.thrown.cd'] === 2.5 && code['yeti_minion.thrown.cd'] === 6 && code['yeti_minion.leap.warn'] === 1 && code['yeti_minion.leap.kb'] === 5, "throws show the cooldown in use (the yeti's halved) and leaps theirs");
ok(code['snow_sprite.shot.speed'] === 8 && code['snow_sprite.shot.range'] === 11 && !('shotgunner.shot.range' in code) && code['shotgunner.shot.speed'] === 11, "shots start from the monster's own, the blunderbuss without a second range");
ok(!('volcano_heart.hit.warn' in code) && !('parrot.hit.warn' in code) && !('kraken_tentacle.hit.warn' in code) && !('green_slime.charge.cd' in code), 'a monster only has what it can do');
// Whatever the sim may ask a monster for is there (it would read undefined otherwise).
const missing = all.flatMap((d) => [
  ...(d.anchored || d.pattern || d.move === 'parrot' || d.move === 'barrel' || d.move === 'shade' || d.move === 'double' ? [] : ['hit.warn']),
  ...(d.behavior === 'charger' ? ['charge.cd', 'charge.warn', 'charge.min', 'charge.max', 'charge.len', 'charge.speed', 'charge.mult', 'charge.kb'] : []),
  ...(d.behavior === 'skittish' ? ['flee.chance', 'flee.sec', 'flee.speed'] : []),
  ...(d.pack ? ['pack.range'] : []),
  ...(d.shot ? ['shot.speed', 'shot.radius', ...(d.move === 'spread' ? [] : ['shot.range', 'shot.mult'])] : []),
  ...(d.thrown ? ['thrown.cd', 'thrown.warn', 'thrown.min', 'thrown.lead', 'thrown.range', 'thrown.speed', 'thrown.radius', 'thrown.mult'] : []),
  ...(d.leap ? ['leap.cd', 'leap.warn', 'leap.radius', 'leap.mult', 'leap.kb', 'leap.min', 'leap.max']
    : all.some((b) => b.summon?.monster === d.id) ? ['pounce.warn', 'pounce.len', 'pounce.speed', 'pounce.mult', 'pounce.kb'] : []),
].map((n) => `${d.id}.${n}`)).filter((k) => !(k in code));
ok(missing.length === 0, `nothing the sim reads is missing (${missing.join() || 'complete'})`);

ok(params.every((q) => q.step < 1 || Number.isInteger(q.code)), 'a whole-number box starts on a whole number');

// ---------------------------------------------------------- bosses' own numbers
ok(code['forest_bear.rage.at'] === 0.5 && code['forest_bear.rage.speed'] === 1.3 && code['forest_bear.rage.atkcd'] === 0.75 && code['forest_bear.ramp.step'] === 0.2 && code['forest_bear.ramp.max'] === 3 && code['forest_bear.summon.count'] === 4,
  "the bear starts from the game's old numbers");
ok(code['forest_bear.slam.cd'] === 7 && code['forest_bear.slam.cdRage'] === 5 && code['forest_bear.slam.radius'] === 4.2 && code['forest_bear.slam.mult'] === 2 && code['forest_bear.slam.stun'] === 0.7 && code['forest_bear.slam.kb'] === 7, '…its slam too');
ok(code['yeti.slam.cd'] === 3.5 && code['yeti.slam.cdRage'] === 2.5 && code['yeti.slam.radius'] === 5.5 && code['yeti.rage.at'] === 0.3 && code['yeti.ramp.step'] === 0.5 && code['yeti.ramp.max'] === 4 && code['yeti.ramp.skillMax'] === 3 && code['yeti.ramp.wait'] === 3 && !('yeti.rage.speed' in code),
  "the yeti's own");
ok(code['yeti.summon.count'] === 3 && code['yeti.summon.at'] === 0.5 && code['yeti.summon.away'] === 20 && code['yeti.summon.near'] === 30, 'its leap away and helpers');
ok(code['bog_witch.rage.speed'] === 3 && code['bog_witch.rage.skill'] === 0.5 && code['bog_witch.slam.cd'] === 7 && !('bog_witch.slam.cdRage' in code) && code['bog_witch.vial.flight'] === 0.5 && code['bog_witch.grasp.extra'] === 4 && code['bog_witch.hex.toad'] === 2 && code['bog_witch.spell.gapMax'] === 12,
  "the witch's frenzy and spells");
ok(code['volcano_heart.meteor.count'] === 5 && code['volcano_heart.ring.gapArc'] === 50 && code['volcano_heart.blast.mult'] === 35 && code['volcano_heart.p1.beamSpin'] === 30 && code['volcano_heart.p3.rest'] === 1.5 && code['volcano_heart.phase.3'] === 0.3,
  "the heart's attacks and phases");
ok(code['pegleg_captain.summon.count'] === 3 && code['cannon_crab.rage.at'] === 0.5 && !('cannon_crab.slam.cd' in code) && !('kraken.rage.at' in code) && !('volcano_heart.rage.at' in code),
  'floor 2: rage and speed-up where the boss walks, no slam, nothing for the kraken or the heart');
const walkers = all.filter((d) => d.behavior === 'boss' && !d.anchored && !d.pattern);
const bossMissing = walkers.flatMap((d) => [
  'rage.at', 'ramp.step', 'ramp.max', 'ramp.skillMax',
  ...(d.frenzy ? ['rage.speed', 'rage.skill'] : ['rage.atkcd', ...(d.enrageRamp ? [] : ['rage.speed'])]),
  ...(d.enrageRamp ? ['ramp.wait'] : []),
  ...(d.summon ? ['summon.count', ...(d.summon.vanish ? ['summon.at', 'summon.away', 'summon.near', 'summon.jump', 'summon.fall'] : [])] : []),
  ...(d.brain ? [] : ['slam.trigger', 'slam.cd', 'slam.warn', 'slam.radius', 'slam.mult', 'slam.stun', 'slam.kb', ...(d.frenzy ? [] : ['slam.cdRage'])]),
].map((n) => `${d.id}.${n}`)).filter((k) => !(k in code));
ok(walkers.length === 6 && bossMissing.length === 0, `nothing a walking boss reads is missing (${bossMissing.join() || 'complete'})`);
{
  applyBalance(checkBalance({ moves: { 'forest_bear.ramp.max': 6, 'forest_bear.ramp.step': 1, 'bog_witch.rage.skill': 0.2, 'bog_witch.vial.radius': 6, 'bog_witch.vial.flight': 2 } }, true).tuning!);
  const bear = mk('forest_bear');
  ok(bear.ramp === 1, 'no ramp before it misses');
  bear.rampT = 100;
  ok(bear.ramp === 6, 'the speed-up stops at the set maximum');
  ok(bear.skillMult() === 1 / 3, "…while its attacks stop at their own cap (3x), however fast it runs");
  const kraken = mk('kraken');
  kraken.rampT = 100;
  ok(mk('kraken').skillMult() === 1, 'a boss with no speed-up numbers has none');
  const witch = mk('bog_witch');
  witch.enraged = true;
  ok(Math.abs(witch.skillMult() - 0.2) < 1e-9, "the witch's frenzy takes its set multiplier");
  const player = { id: 7, x: 3, z: 0, alive: true };
  let n = 0;
  const sim = { players: [player], hazards: [] as { k: string; r: number; start: number; hit: number }[], time: 0, inSafe: () => false, shielded: () => false, nextHazardId: () => ++n, anim: () => {}, sfx: () => {}, text: () => {} };
  new WitchSpells().cast(sim as never, witch, null);
  ok(sim.hazards[0]?.k === 'vial' && sim.hazards[0].r === 6 && sim.hazards[0].hit - sim.hazards[0].start === 2, 'a spell takes its set size and timing');
  applyBalance({});
}

// And a saved number reaches the monster.
{
  const lines: number[] = [];
  const circles: number[] = [];
  const sim = { fx: (kind: string, ...a: number[]) => { if (kind === 'lineTelegraph') lines.push(a[3]); if (kind === 'telegraph') circles.push(a[2]); } } as never;
  applyBalance(checkBalance({ moves: {
    'wild_boar.charge.len': 3, 'wild_boar.charge.cd': 20, 'forest_wolf.pounce.len': 5, 'yeti_minion.leap.radius': 4, 'yeti_minion.leap.warn': 2,
    'snow_sprite.shot.speed': 20, 'shotgunner.shot.radius': 1, 'wild_rabbit.flee.chance': 1, 'wild_rabbit.flee.sec': 7,
  } }, true).tuning!);
  const boar = mk('wild_boar');
  boar.startCharge(sim, 5, 0, 1);
  ok(lines[0] === 3 && (boar as never as { chargeCd: number }).chargeCd === 20, 'a charge takes its length and cooldown');
  mk('forest_wolf').startCharge(sim, 5, 0, 1, 'pounce');
  ok(lines[1] === 5, "a pounce takes the helper's own length");
  const minion = mk('yeti_minion');
  minion.startLeap(sim, 3, 0);
  ok(circles[0] === 4 && minion.windupT === 2, 'a leap takes its circle and warning');
  ok(mk('snow_sprite').shotOf('shot').speed === 20 && mk('shotgunner').shotOf('shot').radius === 1 && mk('ash_mage').shotOf('shot').speed === 8, 'shots take theirs, others unchanged');
  const rabbit = mk('wild_rabbit');
  rabbit.onHit({ monsters: [] } as never, { alive: true } as never);
  ok((rabbit as never as { fleeT: number }).fleeT === 7, 'a rabbit flees as set');
  applyBalance({});
}

finish('mob-admin');
