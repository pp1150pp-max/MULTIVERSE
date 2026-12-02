// The warp gate in each floor's town (owner 2026-12-01, src/shared/warpGate.ts): it stands where nexus_city's and the harbour's
// fountains stood (old layouts still call it a fountain rest spot), restores nothing, and takes characters to the floors
// floorAccess lets them reach. /admin settings are overrides only.
import { ok, finish } from './check';
import { HUB_ID, ZONES, ZONE_HARBOR, ZONE_HUB } from '../src/shared/data/zones';
import { applyBalance, checkBalance, balanceChanges, mergeBalance } from '../src/shared/balance';
import { FLOOR2_UNLOCK } from '../src/shared/floorGate';
import { floorAccess, warpFloors } from '../src/shared/floors';
import { checkWarpGate, WARP_GATE_ART } from '../src/shared/warpGate';
import { MapRegistry } from '../src/shared/mapRegistry';
import { Sim } from '../src/shared/sim/Sim';
import { Terrain } from '../src/shared/sim/terrain';

const hero = (extra: Record<string, unknown> = {}) => ({ name: 'H', classId: 'sword' as const, level: 45, exp: 0, gold: 0, equipment: {}, bag: [], ...extra });

// ---- the gate takes the fountain's place, in both towns, from the bundled layout and with no layout at all
for (const z of [ZONE_HUB, ZONE_HARBOR]) {
  const t = new Terrain(z);
  ok(!!t.warpGate, `${z.id}: a warp gate`);
  ok(!t.restSpots.some((r) => r.kind === 'fountain'), `${z.id}: no fountain to rest at`);
  const gen = new Terrain(z, null);
  ok(!!gen.warpGate && !gen.restSpots.some((r) => r.kind === 'fountain'), `${z.id}: the old generator too`);
}
{
  const b = MapRegistry.bundled(HUB_ID)!;
  ok(b.rest.some((r) => r.kind === 'fountain'), 'the saved layout still calls it a fountain (old DB maps need nothing)');
  const t = new Terrain(ZONES[HUB_ID]);
  const f = b.rest.find((r) => r.kind === 'fountain')!;
  ok(t.warpGate!.x === f.x && t.warpGate!.z === f.z, 'the gate stands on that spot');
}
ok(!new Terrain(ZONES.emerald_forest).warpGate, 'a farm map has none');

// ---- a layout's old fountain prop is drawn as the gate: its own height, its foot on the plaza's middle
for (const [z, key] of [[ZONE_HUB, 'town_fountain'], [ZONE_HARBOR, 'hb_wheel_fountain']] as const) {
  const t = new Terrain(z);
  const p = t.props.find((q) => q.key === key)!;
  const art = WARP_GATE_ART[key];
  const d = (art.height * art.foot) / 0.716 / Math.SQRT2;
  ok(!!p && p.height === art.height && Math.abs(p.x - (t.warpGate!.x + d)) < 1e-9 && Math.abs(p.z - (t.warpGate!.z + d)) < 1e-9, `${z.id}: the gate's picture stands on the plaza's middle`);
}

// ---- floorAccess: one rule for the gate, The Seeker and the server
{
  const b = mergeBalance({ floorGateOpen: true });
  const low = { level: 10, bossKills: [], unlocks: [] };
  const ready = { level: 40, bossKills: ['volcano_heart'], unlocks: [] };
  const done = { level: 40, bossKills: ['volcano_heart'], unlocks: [FLOOR2_UNLOCK] };
  ok(floorAccess(low, 1, 1, b).state === 'here', 'floor 1 from floor 1: here');
  ok(floorAccess(low, 2, 1, b).state === 'locked' && floorAccess(low, 2, 1, b).reason.includes('Lv.35'), 'too low: locked with the level');
  ok(floorAccess(ready, 2, 1, b).state === 'quest', 'ready but not opened: talk to The Seeker');
  ok(floorAccess(done, 2, 1, b).state === 'go', 'opened: go');
  ok(floorAccess(done, 1, 2, b).state === 'go', 'back down to floor 1: always');
  ok(floorAccess(done, 2, 1, mergeBalance({ floorGateOpen: false })).state === 'closed', 'way up shut: closed');
  ok(floorAccess(done, 3, 1, b).state === 'soon', 'a floor with no town: not yet');
  ok(warpFloors([]).join() === '1,2' && warpFloors([2]).join() === '1', 'listed floors, less the hidden');
}

// ---- Sim.warpTravel: at the gate, a listed floor they may reach
{
  applyBalance({ floorGateOpen: true });
  const sim = new Sim(ZONE_HUB);
  const g = sim.terrain.warpGate!;
  const p = sim.addPlayer(hero({ bossKills: ['volcano_heart'], unlocks: [FLOOR2_UNLOCK] }));
  p.x = g.x + 4;
  p.z = g.z;
  sim.drainEvents();
  ok(sim.warpTravel(p, 2) && sim.drainEvents().some((e) => e.t === 'travel' && e.zone === ZONE_HARBOR.id && e.atCamp), 'opened: to the harbour');
  ok(!sim.warpTravel(p, 1), 'not to the floor they are on');
  ok(!sim.warpTravel(p, 3) && !sim.warpTravel(p, 2.5), 'not to a floor with no town or a bad number');
  p.x = g.x + 12;
  ok(!sim.warpTravel(p, 2), 'not from across the plaza');
  p.x = g.x + 4;
  const q = sim.addPlayer(hero({ bossKills: ['volcano_heart'] }));
  q.x = g.x;
  q.z = g.z + 4;
  ok(!sim.warpTravel(q, 2) && !q.unlocks.includes(FLOOR2_UNLOCK), 'not opened yet: no trip, no unlock (The Seeker does that)');
  applyBalance({ floorGateOpen: true, warpGate: { hide: [2] } });
  ok(!sim.warpTravel(p, 2), 'a hidden floor: no');
  applyBalance({ floorGateOpen: true, warpGate: { on: false } });
  ok(!sim.warpTravel(p, 2), 'gate off: no');
  applyBalance({ floorGateOpen: true });
  const h = new Sim(ZONE_HARBOR);
  const hg = h.terrain.warpGate!;
  const r = h.addPlayer(hero({ unlocks: [FLOOR2_UNLOCK] }), HUB_ID);
  r.x = hg.x + 3;
  r.z = hg.z;
  h.drainEvents();
  ok(h.warpTravel(r, 1) && h.drainEvents().some((e) => e.t === 'travel' && e.zone === HUB_ID), 'harbour gate: back down to floor 1');
  r.hp = 1;
  ok(!h.rest(r) && r.hp === 1, 'the gate restores nothing');
  applyBalance({});
}

// ---- /admin: overrides only, checked, audited
{
  ok(JSON.stringify(checkWarpGate({ on: true, hide: [] }, true)) === JSON.stringify({ tuning: undefined }), 'code values store nothing');
  const c = checkWarpGate({ on: false, hide: [2, 2] }, true);
  ok('tuning' in c && c.tuning?.on === false && c.tuning.hide?.join() === '2', 'off + hide floor 2 (deduped)');
  ok('error' in checkWarpGate({ hide: [0] }, true) && 'error' in checkWarpGate({ x: 1 }, true), 'strict: bad values refused');
  ok(JSON.stringify(checkWarpGate({ hide: ['a'] }, false)) === JSON.stringify({ tuning: undefined }), 'loose: bad parts dropped');
  const t = checkBalance({ warpGate: { on: false } }, true);
  ok(t.tuning?.warpGate?.on === false, 'through the balance check');
  const lines = balanceChanges({}, { warpGate: { on: false, hide: [2] } });
  ok(lines.includes('ประตูวาร์ป เปิด → ปิด') && lines.includes('ชั้นที่ซ่อน'), 'audit lines');
}

finish('warp-gate');
