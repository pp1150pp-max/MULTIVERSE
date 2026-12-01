// /admin's "ปรับ มอน-บอส" menu (owner 2026-12-01), without a server: every monster and every move number has a panel to
// show on, its save part takes only its own keys (mobPart.ts), and floor 1's bosses scale with their new multipliers.
// The server side of the save part is in balance.test.ts.
import { applyBalance, checkBalance, mergeBalance } from '../src/shared/balance';
import { MONSTERS } from '../src/shared/data/monsters';
import { BOSS_ROOMS, FARM_IDS, NO_BOOST, type SpawnArea } from '../src/shared/data/zones';
import { homeMapId, mapMonsters, moveSections, powerKeys } from '../src/shared/mobCatalog';
import { takeMobPart } from '../src/shared/mobPart';
import { MOVE_PARAMS } from '../src/shared/moveTuning';
import { monsterStrength } from '../src/shared/power';
import { Monster } from '../src/shared/sim/Monster';
import { finish, ok } from './check';

const all = Object.values(MONSTERS);

// ---------------------------------------------------------- nothing is left without a place
const homeless = all.filter((d) => !homeMapId(d)).map((d) => d.id);
ok(homeless.length === 0, `every monster has a map to be picked on (${homeless.join() || 'none left out'})`);
ok(FARM_IDS.flatMap((id) => mapMonsters(id)).length === all.length, 'each monster is listed on exactly one map');
const shown = new Set(all.flatMap((d) => [...(powerKeys(d) ?? []), ...moveSections(d).flatMap((s) => s.keys)]));
const hidden = Object.keys(MOVE_PARAMS).filter((k) => !shown.has(k));
ok(hidden.length === 0, `every move number is on some monster's panel (${hidden.join() || 'none left out'})`);
ok(all.every((d) => moveSections(d).every((s) => s.keys.length === s.labels.length && s.labels.every(Boolean))), 'every block has a label per number');
ok(all.filter((d) => d.behavior === 'boss').every((d) => powerKeys(d)?.every((k) => k in MOVE_PARAMS)), 'every boss has HP and ATK multipliers');
ok(moveSections(MONSTERS.cannon_crab).every((s) => s.keys.every((k) => !/(hp|atk)Mult$/.test(k))), "the multipliers are not repeated among a boss's moves");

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
ok(checkBalance({ moves: { 'dragon.hpMult': 2 } }, true).error !== undefined, 'an unknown boss refused');

finish('mob-admin');
