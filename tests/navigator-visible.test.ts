// The floor 2 navigator in nexus_city (owner 2026-11-30): his quest row and the NPC follow one rule. A nexus_city layout
// published before he came in (#476, 2026-11-24) had no pin for him, so the quest pointed at someone who wasn't there.
import { ok, finish } from './check';
import { HUB_ID, ZONES } from '../src/shared/data/zones';
import { MapRegistry, withBundledNpcs } from '../src/shared/mapRegistry';
import { Terrain } from '../src/shared/sim/terrain';
import { questLeg, FLOOR2_SHUT } from '../src/shared/questWalk';
import type { MapData } from '../src/shared/mapSchema';

const bundled = MapRegistry.bundled(HUB_ID)!;
const pin = bundled.npcs.find((n) => n.id === 'navigator')!;
ok(!!pin, 'the bundled nexus_city has the navigator');

// An old published layout: every NPC but him.
const old: MapData = { ...bundled, rev: 7, npcs: bundled.npcs.filter((n) => n.id !== 'navigator') };
const fixed = withBundledNpcs(old);
const got = fixed.npcs.find((n) => n.id === 'navigator');
ok(!!got && got.x === pin.x && got.z === pin.z, 'a layout without him gets the bundled pin');
ok(fixed.npcs.length === bundled.npcs.length, 'nothing else is added');
ok(old.npcs.every((n) => n.id !== 'navigator'), 'the saved layout itself is left alone');

// The owner moved him: his spot stays.
const moved: MapData = { ...bundled, npcs: bundled.npcs.map((n) => (n.id === 'navigator' ? { ...n, x: n.x + 2 } : n)) };
ok(withBundledNpcs(moved).npcs.find((n) => n.id === 'navigator')!.x === pin.x + 2, 'a moved navigator keeps the owner\'s spot');
ok(withBundledNpcs(moved) === moved, 'a layout with every NPC comes back as it was');

// Through the registry, as the server and browser load a published layout: the town's Terrain places him.
MapRegistry.set(old);
ok(!!new Terrain(ZONES[HUB_ID]).npcPos.navigator, 'nexus_city from an old published layout still has the navigator');
MapRegistry.clear(HUB_ID);

// The way up shut for everyone: the 📍 walk says so instead of heading for him.
const who = { level: 80, unlocks: ['floor2'] };
const shut = questLeg(ZONES[HUB_ID], { zone: 'harbor_town', npc: 'seeker' }, who, { floorGateOpen: false, floorGateQuest: true });
ok(shut.t === 'stop' && shut.msg === FLOOR2_SHUT, 'gate shut: "ทางขึ้นชั้น 2 ปิดอยู่ชั่วคราว"');
const away = questLeg(ZONES.emerald_forest, { zone: 'harbor_town', npc: 'seeker' }, who, { floorGateOpen: false, floorGateQuest: true });
ok(away.t === 'stop' && away.msg === FLOOR2_SHUT, 'gate shut, away from town: the same');
const go = questLeg(ZONES[HUB_ID], { zone: 'harbor_town', npc: 'seeker' }, who, { floorGateOpen: true, floorGateQuest: true });
ok(go.t === 'npc' && go.npc === 'navigator', 'gate open: walk to the navigator');

finish('navigator-visible');
