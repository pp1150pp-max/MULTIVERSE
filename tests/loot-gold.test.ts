// The gold category of the pickup filter (owner 2026-12-05, docs/systems/loot-pickup-filter.md): old saves and old
// /admin defaults keep picking up gold, the player can leave gold to the pet (Auto and walking skip it, clicking still
// takes it, the pet fetches it), an older page can't untick gold by accident, and the /admin switch brings back
// "gold always". On a real Sim, no server.
import { ok, finish } from './check';
import { ZONE_1 } from '../src/shared/data/zones';
import { Sim } from '../src/shared/sim/Sim';
import { Loot, lootCat, type LootKind } from '../src/shared/sim/Loot';
import { lootPick, petFilterOf } from '../src/shared/sim/Player';
import { autoMayTake } from '../src/shared/sim/autoplay';
import { tickPetLoot } from '../src/shared/sim/petLoot';
import { newPetWalk } from '../src/shared/sim/petWalk';
import { applyBalance, checkBalance, currentBalance } from '../src/shared/balance';
import { cleanPickup, LOOT_CATS, PICKUP_V, type LootCat } from '../src/shared/autoTuning';
import { RARITIES } from '../src/shared/types';

const GOLD: LootKind = { type: 'gold', amount: 50 };
const OLD_CATS = LOOT_CATS.filter((c) => c !== 'gold');
const pick = (cats: LootCat[]) => ({ cats, gearTier: 5, gearLvMin: 1, gearLvMax: 80, v: PICKUP_V });

applyBalance({});
ok(lootCat(GOLD) === 'gold', 'gold has its own category');
ok(LOOT_CATS.includes('gold') && currentBalance().auto.pickup.cats.includes('gold'), 'code default: gold ticked');
ok(currentBalance().auto.goldCat === true, '/admin switch on in the code');

// ---- old saves (8 categories, no gold, no `v`) still pick up gold, for the player and the pet's own ticks
const sim = new Sim(ZONE_1);
const old = sim.addPlayer({
  name: 'Old', classId: 'sword', level: 30, exp: 0, gold: 0, equipment: {}, bag: [],
  lootFilter: {
    rarities: [...RARITIES], potions: true,
    pick: { cats: ['gear', 'potion'], gearTier: 5, gearLvMin: 1, gearLvMax: 80 } as never,
    pet: { rarities: [...RARITIES], pots: { hp: [], mp: [] }, pick: { cats: ['box'], gearTier: 5, gearLvMin: 1, gearLvMax: 80 } as never },
  },
});
ok(old.wantsLoot(GOLD, false), 'old save: player still picks up gold');
ok(old.wantsLoot(GOLD, false, true), 'old save: pet\'s own ticks still pick up gold');
ok(old.lootFilter.pick?.cats.join() === 'gold,gear,potion', 'old save: other ticks kept, gold added');
ok(cleanPickup({ cats: OLD_CATS }).cats.includes('gold'), 'cleanPickup: categories without `v` get gold');
ok(!cleanPickup({ cats: OLD_CATS, v: PICKUP_V }).cats.includes('gold'), 'cleanPickup: with `v`, unticked gold stays off');

// ---- the save keeps gold unticked (it isn't added back on the next load)
sim.setLootFilter(old, { rarities: [...RARITIES], potions: true, pick: pick(['gear']) });
ok(!old.wantsLoot(GOLD, false), 'player unticked gold');
const back = new Sim(ZONE_1).addPlayer(structuredClone(old.toData()));
ok(!back.wantsLoot(GOLD, false), 'reloaded save: gold still off');

// ---- an older page (no `v`) sending the 8 old categories keeps the gold tick as it was
sim.setLootFilter(old, { rarities: [...RARITIES], potions: true, pick: { cats: OLD_CATS } as never });
ok(!old.wantsLoot(GOLD, false) && old.wantsLoot({ type: 'stone', stone: 'mystery_box', count: 1 }, false), 'old page: gold stays off, others taken as sent');
sim.setLootFilter(old, { rarities: [...RARITIES], potions: true, pick: pick(['gold', 'gear']) });
sim.setLootFilter(old, { rarities: [...RARITIES], potions: true, pick: { cats: ['gear'] } as never });
ok(old.wantsLoot(GOLD, false), 'old page: gold stays on');
sim.setPetLootFilter(old, { rarities: [...RARITIES], pots: { hp: [], mp: [] }, pick: pick(['box']) }, true);
ok(!old.wantsLoot(GOLD, false, true), 'pet unticked gold');
sim.setPetLootFilter(old, { rarities: [...RARITIES], pots: { hp: [], mp: [] }, pick: { cats: ['box', 'card'] } }, true);
ok(!old.wantsLoot(GOLD, false, true) && petFilterOf(old.lootFilter).pick?.cats.join() === 'card,box', 'old page: pet gold stays off');

// ---- the player leaves gold to the pet
const p = sim.addPlayer({ name: 'P', classId: 'sword', level: 30, exp: 0, gold: 0, equipment: {}, bag: [] });
sim.setLootFilter(p, { rarities: [...RARITIES], potions: true, pick: pick(LOOT_CATS.filter((c) => c !== 'gold')) });
sim.setPetLootFilter(p, { rarities: [...RARITIES], pots: { hp: [], mp: [] }, pick: pick([...LOOT_CATS]) }, true);
ok(!p.wantsLoot(GOLD, false) && p.wantsLoot(GOLD, false, true), 'player: no gold · pet: gold');
ok(p.canFit(GOLD), 'canFit(gold) still true');

let id = 770000;
const landed = (dx: number, owner: number | null = p.id): Loot => {
  const l = new Loot(id++, p.x + dx, p.z, p.x, p.z, GOLD, owner === null ? {} : { owner, ownerUntil: sim.time + 10 });
  l.t = 5;
  sim.loots.push(l);
  return l;
};
const anchor = { x: p.x, z: p.z };
const g1 = landed(2);
ok(!autoMayTake(p, g1, sim.time, sim.zone, anchor, 20, true), 'Auto doesn\'t go for gold');
ok(autoMayTake(p, g1, sim.time, sim.zone, anchor, 20, true, true), 'the pet (Auto on) may take it');

// Walking over it: the drop never flies to the player.
const walk = landed(0.2);
for (let i = 0; i < 30; i++) walk.update(1 / 30, sim);
ok(!walk.dead, 'walking over gold leaves it on the ground');

// Clicking it still picks it up.
const gold0 = p.gold;
ok(sim.pickupLoot(p, walk.id) && walk.dead && p.gold === gold0 + 50, 'clicking gold still picks it up');

// The pet fetches gold, playing by hand (Auto off).
p.cosmetics = { pet: 'pet_cat' };
sim.loots.length = 0;
p.pet = newPetWalk();
p.petLootCd = 0;
const g2 = landed(2);
const gold1 = p.gold;
for (let t = 0; t < 6; t += 0.05) {
  sim.time += 0.05;
  tickPetLoot(sim, 0.05);
}
ok(g2.dead && p.gold === gold1 + 50, 'the pet fetched the gold');

// ---- /admin switch off: gold always picked up, the ticks are kept
const setAuto = (t: object) => applyBalance(checkBalance({ auto: t }, true).tuning ?? {});
setAuto({ goldCat: false });
ok(currentBalance().auto.goldCat === false && p.wantsLoot(GOLD, false), 'switch off: gold always picked up');
ok(!lootPick(p.lootFilter).cats.includes('gold'), 'switch off: the player\'s tick is kept');
setAuto({});
ok(!p.wantsLoot(GOLD, false), 'switch back on: the tick applies again');
ok('error' in checkBalance({ auto: { goldCat: 1 } }, true), 'switch must be on/off');

// ---- /admin defaults: an old stored default (no gold, no `v`) still has gold; a new one can untick it
applyBalance({ auto: { pickup: { cats: ['gear', 'potion'] } } });
ok(currentBalance().auto.pickup.cats.join() === 'gold,gear,potion', 'old /admin default: gold added');
setAuto({ pickup: { cats: ['gear'], gearTier: 5, gearLvMin: 1, gearLvMax: 80, v: PICKUP_V } });
ok(!currentBalance().auto.pickup.cats.includes('gold'), 'new /admin default can untick gold');
const stored = checkBalance({ auto: { pickup: { cats: ['gear'], v: PICKUP_V } } }, true);
ok('tuning' in stored && stored.tuning?.auto?.pickup?.v === PICKUP_V, 'stored categories carry `v`');
const fresh = sim.addPlayer({ name: 'F', classId: 'mage', level: 10, exp: 0, gold: 0, equipment: {}, bag: [] });
ok(!fresh.wantsLoot(GOLD, false), 'a player on the default follows it');
ok('tuning' in checkBalance({ auto: { pickup: { cats: [...LOOT_CATS], v: PICKUP_V } } }, true) &&
  !checkBalance({ auto: { pickup: { cats: [...LOOT_CATS], v: PICKUP_V } } }, true).tuning?.auto, 'code default is not stored');
applyBalance({});

finish('loot-gold');
