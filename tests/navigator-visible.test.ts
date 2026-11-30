// The way up to floor 2 (owner 2026-11-30): The Seeker in nexus_city takes players to the other floors ("ไปมิติอื่น" in his
// talk window), in place of the navigator by the fountain, who was missing from a nexus_city layout published before he came
// in (#476, 2026-11-24) while his quest still pointed at him. Plus: a published layout without some NPC gets the bundled pin.
import { ok, finish } from './check';
import { HUB_ID, ZONES, ZONE_HARBOR, ZONE_HUB } from '../src/shared/data/zones';
import { NPC_IDS } from '../src/shared/data/npcs';
import { MapRegistry, withBundledNpcs } from '../src/shared/mapRegistry';
import { applyBalance } from '../src/shared/balance';
import { FLOOR2_UNLOCK } from '../src/shared/floorGate';
import { Sim } from '../src/shared/sim/Sim';
import { Terrain } from '../src/shared/sim/terrain';
import { questLeg, FLOOR2_SHUT } from '../src/shared/questWalk';
import type { MapData } from '../src/shared/mapSchema';

const hero = (extra: Record<string, unknown> = {}) => ({ name: 'H', classId: 'sword' as const, level: 45, exp: 0, gold: 0, equipment: {}, bag: [], ...extra });

// ---- no navigator in nexus_city any more
const bundled = MapRegistry.bundled(HUB_ID)!;
ok(!(NPC_IDS as string[]).includes('navigator') && !bundled.npcs.some((n) => n.id === 'navigator'), 'no navigator NPC in nexus_city');
ok(!!new Terrain(ZONES[HUB_ID]).npcPos.seeker, 'The Seeker stands there');

// ---- a published layout saved before an NPC existed gets the bundled pin; ones it has keep the owner's spot
{
  const pin = bundled.npcs.find((n) => n.id === 'crystal')!;
  const old: MapData = { ...bundled, rev: 7, npcs: bundled.npcs.filter((n) => n.id !== 'crystal') };
  const fixed = withBundledNpcs(old);
  const got = fixed.npcs.find((n) => n.id === 'crystal');
  ok(!!got && got.x === pin.x && got.z === pin.z && fixed.npcs.length === bundled.npcs.length, 'a missing NPC gets the bundled pin, nothing else');
  ok(old.npcs.every((n) => n.id !== 'crystal'), 'the saved layout itself is left alone');
  const moved: MapData = { ...bundled, npcs: bundled.npcs.map((n) => (n.id === 'seeker' ? { ...n, x: n.x + 2 } : n)) };
  ok(withBundledNpcs(moved) === moved, 'a layout with every NPC (one moved) comes back as it was');
  MapRegistry.set(old);
  ok(!!new Terrain(ZONES[HUB_ID]).npcPos.crystal, 'through the registry (server and browser): the town has it');
  MapRegistry.clear(HUB_ID);
}

// ---- The Seeker takes them up: the first trip is the quest (server/world.ts mails the reward, then travels)
{
  applyBalance({ floorGateOpen: true });
  const sim = new Sim(ZONE_HUB);
  const s = sim.terrain.npcPos.seeker!;
  const p = sim.addPlayer(hero({ bossKills: ['volcano_heart'] }));
  p.x = s.x + 1;
  p.z = s.z + 1;
  ok(!!sim.floorTurnIn(p) && p.unlocks.includes(FLOOR2_UNLOCK), 'beside The Seeker: the first trip opens the way');
  sim.drainEvents();
  ok(sim.floorTravel(p) && sim.drainEvents().some((e) => e.t === 'travel' && e.zone === ZONE_HARBOR.id), 'and takes them up');
  // The harbour's quest giver stands in The Seeker's place too: he does not "take them up" from there.
  const harbor = new Sim(ZONE_HARBOR);
  const hs = harbor.terrain.npcPos.seeker!;
  const q = harbor.addPlayer(hero({ bossKills: ['volcano_heart'], unlocks: [FLOOR2_UNLOCK] }), HUB_ID);
  q.x = hs.x + 1;
  q.z = hs.z + 1;
  ok(!harbor.floorTravel(q) && !harbor.floorTurnIn(q), 'not from the harbour');
  applyBalance({});
}

// ---- the 📍 walk: to The Seeker; with the way up shut it says so
{
  const who = { level: 80, unlocks: ['floor2'] };
  const shut = { floorGateOpen: false, floorGateQuest: true };
  const a = questLeg(ZONES[HUB_ID], { zone: 'harbor_town', npc: 'seeker' }, who, shut);
  ok(a.t === 'stop' && a.msg === FLOOR2_SHUT, 'gate shut: "ทางขึ้นชั้น 2 ปิดอยู่ชั่วคราว"');
  const b = questLeg(ZONES.emerald_forest, { zone: 'harbor_town', npc: 'seeker' }, who, shut);
  ok(b.t === 'stop' && b.msg === FLOOR2_SHUT, 'gate shut, away from town: the same');
  const c = questLeg(ZONES[HUB_ID], { zone: 'harbor_town', npc: 'seeker' }, who, { floorGateOpen: true, floorGateQuest: true });
  ok(c.t === 'npc' && c.npc === 'seeker', 'gate open: walk to The Seeker');
}

finish('navigator-visible');
