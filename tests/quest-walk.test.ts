// The quest tracker's 📍 (owner 2026-11-29): which way the walk to a quest heads from each map (src/shared/questWalk.ts).
import { ok, finish } from './check';
import { HUB_ID, ZONES } from '../src/shared/data/zones';
import { HARBOR_ID } from '../src/shared/data/harbor';
import { questLeg, huntSpots } from '../src/shared/questWalk';
import { floorUnlock } from '../src/shared/floors';

const open = { floorGateOpen: true, floorGateQuest: true };
const low = { level: 1, unlocks: [] as string[] };
const up = { level: 80, unlocks: [floorUnlock(2)] };
const hub = ZONES[HUB_ID];
const forest = ZONES.emerald_forest;
const marsh = ZONES.misty_marsh;
const harbor = ZONES[HARBOR_ID];
const beach = ZONES.shipwreck_beach;

// Same map.
ok(questLeg(forest, { zone: forest.id }, low, open).t === 'hunt', 'hunt in the map you stand in: walk to a monster spot');
const npc = questLeg(hub, { zone: HUB_ID, npc: 'seeker' }, low, open);
ok(npc.t === 'npc' && npc.npc === 'seeker', 'The Seeker in the town you stand in: walk up to him');

// Town → farm map: its corner portal, and the trip goes on.
const toForest = questLeg(hub, { zone: forest.id }, low, open);
ok(toForest.t === 'portal' && toForest.to === forest.id && !toForest.last, 'town → farm map: into its portal, then on');

// Farm map → another farm map: back to town first.
const viaHub = questLeg(forest, { zone: marsh.id }, up, open);
ok(viaHub.t === 'portal' && viaHub.to === HUB_ID && !viaHub.last, 'farm map → other farm map: the portal back to town first');

// Farm map → giver in town.
const back = questLeg(marsh, { zone: HUB_ID, npc: 'seeker' }, low, open);
ok(back.t === 'portal' && back.to === HUB_ID, 'hunt done in a farm map: the portal back to The Seeker');

// Floor 1 → floor 2: to The Seeker (his "ไปมิติอื่น", owner 2026-11-30), then stop.
const navHub = questLeg(hub, { zone: beach.id }, up, open);
ok(navHub.t === 'npc' && navHub.npc === 'seeker', 'floor 2 quest from nexus_city: walk to The Seeker');
const navFarm = questLeg(forest, { zone: HARBOR_ID, npc: 'seeker' }, up, open);
ok(navFarm.t === 'portal' && navFarm.to === HUB_ID, 'floor 2 quest from a floor 1 farm map: back to town first');

// Floor 2 inside: harbour → pier → map.
const pier = questLeg(harbor, { zone: beach.id }, up, open);
ok(pier.t === 'portal' && pier.to === beach.id && !pier.last, 'harbour → floor 2 map: its pier');

// Floor 2 → floor 1: the harbour's way down, then stop.
const down = questLeg(harbor, { zone: forest.id }, up, open);
ok(down.t === 'portal' && down.to === HUB_ID && down.last, 'floor 1 quest from the harbour: the way down, then stop');
const downFarm = questLeg(beach, { zone: HUB_ID, npc: 'seeker' }, up, open);
ok(downFarm.t === 'portal' && downFarm.to === HARBOR_ID && !downFarm.last, 'floor 1 quest from a floor 2 map: to the harbour first');

// No way: a room with no portals.
const room = Object.values(ZONES).find((z) => !z.portals.length);
if (room) ok(questLeg(room, { zone: forest.id }, up, open).t === 'stop', 'a map with no portals: stop with a message');

// Hunt spots: the map's spots that spawn.
ok(huntSpots(forest).length > 0, 'a farm map has monster spots to walk to');

finish('quest-walk');
