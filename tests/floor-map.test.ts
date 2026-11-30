// The full map's whole-floor tab (owner 2026-11-29): which islands are walkable and why not (src/shared/floorMap.ts),
// and the quest walk's `at` leg that ends a trip at a map's town or way in.
import { ok, finish } from './check';
import { HUB_ID, ZONES } from '../src/shared/data/zones';
import { HARBOR_ID } from '../src/shared/data/harbor';
import { FLOOR_SPOTS, MAP_FLOORS, floorWalkLock, floorWalkSpot, floorHome } from '../src/shared/floorMap';
import { questLeg } from '../src/shared/questWalk';
import { floorUnlock } from '../src/shared/floors';
import { currentBalance } from '../src/shared/balance';
import { FLOOR2_BOSS } from '../src/shared/floorGate';

const gate = { ...currentBalance().floorGate, minLevel: 40, needBoss: true };
const open = { floorGateOpen: true, floorGateQuest: true, floorGate: gate };
const shut = { floorGateOpen: false, floorGateQuest: true, floorGate: gate };
const low = { level: 1, unlocks: [] as string[], bossKills: [] as string[] };
const up = { level: 80, unlocks: [floorUnlock(2)], bossKills: [FLOOR2_BOSS] };
const ready = { level: 45, unlocks: [] as string[], bossKills: [FLOOR2_BOSS] };
const noBoss = { level: 45, unlocks: [] as string[], bossKills: [] as string[] };
const hub = ZONES[HUB_ID];
const forest = ZONES.emerald_forest;
const marsh = ZONES.misty_marsh;
const harbor = ZONES[HARBOR_ID];

// Every island is a real map of its floor, once.
for (const f of MAP_FLOORS) {
  const ids = FLOOR_SPOTS[f].map((s) => s.zone);
  ok(new Set(ids).size === ids.length, `floor ${f}: no map twice`);
  ok(ids.every((id) => ZONES[id]), `floor ${f}: every island is in ZONES`);
  ok(ids.every((id) => (ZONES[id].floor ?? 1) === f), `floor ${f}: every island is on floor ${f}`);
}
ok(MAP_FLOORS.join() === '1,2', 'floors 1 and 2 have a picture');

// Same floor: walkable.
ok(floorWalkLock(hub, forest.id, low, open) === null, 'town → farm map: walkable');
ok(floorWalkLock(forest, marsh.id, low, open) === null, 'farm map → other farm map (through town): walkable');
ok(floorWalkLock(forest, forest.id, low, open) === null, 'the map you stand in: no lock');
ok(floorWalkLock(harbor, ZONES.shipwreck_beach.id, up, open) === null, 'harbour → beach: walkable');

// Other floor (owner's pick): walk as far as the way between floors, while it is there for this player.
ok(floorWalkLock(hub, HARBOR_ID, up, open) === null, 'floor 1 → floor 2, way open: walkable (to the navigator)');
const upLeg = questLeg(hub, floorWalkSpot(ZONES.shipwreck_beach.id)!, up, open);
ok(upLeg.t === 'npc' && upLeg.npc === 'seeker', 'floor 1 → floor 2 from town: the leg is The Seeker (his "ไปมิติอื่น")');
ok(floorWalkLock(hub, HARBOR_ID, ready, open) === null, 'quest not done yet but the navigator offers it: walkable');
ok(floorWalkLock(hub, HARBOR_ID, low, open) === 'ต้อง Lv.40', 'navigator not there yet (level): needs Lv');
ok(floorWalkLock(hub, HARBOR_ID, noBoss, open) === 'ต้องปราบบอสก่อน', 'navigator not there yet (boss): beat the boss first');
ok(floorWalkLock(hub, HARBOR_ID, up, shut) === 'ยังไม่เปิด', 'way up switched shut: not open yet');
ok(floorWalkLock(harbor, forest.id, up, open) === null, 'floor 2 → floor 1: walkable (to the way back)');
const downLeg = questLeg(harbor, floorWalkSpot(forest.id)!, up, open);
ok(downLeg.t === 'portal' && downLeg.to === HUB_ID && downLeg.last, 'floor 2 → floor 1 from the harbour: its way back, then stop');

// A portal the player may not pass yet: greyed with why.
const gated = { ...hub, id: 'test_gate_town', portals: [{ to: forest.id, x: 10, z: 10, minLevel: 0, requires: floorUnlock(2) }] };
ZONES[gated.id] = gated;
const real = forest.portals;
forest.portals = [];
ok(floorWalkLock(gated, forest.id, low, open) === 'ต้องทำเควสก่อน', 'portal needs a quest: says so');
ok(floorWalkLock(gated, forest.id, low, shut) === 'ยังไม่เปิด', 'portal switched shut: not open yet');
ZONES[gated.id] = { ...gated, portals: [{ to: forest.id, x: 10, z: 10, minLevel: 30 }] };
ok(floorWalkLock(ZONES[gated.id], forest.id, low, open) === 'ต้อง Lv.30', 'portal level too high: needs Lv');
delete ZONES[gated.id];
forest.portals = real;

// A map not in the game.
ok(floorWalkLock(hub, 'no_such_map', low, open) === 'ยังไม่เปิด', 'unknown map: not open');

// Where a trip ends, and the leg there.
const spot = floorWalkSpot(HUB_ID)!;
ok(spot.zone === HUB_ID && spot.at.x === hub.start.x && spot.at.z === hub.start.z, 'a walk to town ends at its start (the square)');
const leg = questLeg(hub, spot, low, open);
ok(leg.t === 'point' && leg.x === hub.start.x, 'standing in the target map: walk to the point, no hunt');
const first = questLeg(forest, floorWalkSpot(marsh.id)!, low, open);
ok(first.t === 'portal' && first.to === HUB_ID && !first.last, 'farm → other farm with `at`: through town first, trip goes on');

// A boss room counts as its map for "you are here".
ok(floorHome({ ...forest, id: 'emerald_forest_room', roomOf: forest.id }) === forest.id, 'boss room: marked on its map');

finish('floor-map');
