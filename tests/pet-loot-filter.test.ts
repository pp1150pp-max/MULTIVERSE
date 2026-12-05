// The pet's own pickup ticks (owner 2026-11-29, docs/systems/pet-loot.md): old saves follow the player's ticks, the
// first change keeps a copy, the pet tab changes only the pet, the "Auto สัตว์เลี้ยงเก็บของ" switch, the /admin `own`
// switch, cleaning what a client or a save sends, and that the save keeps it all.
import { ok, finish } from './check';
import { ZONE_1 } from '../src/shared/data/zones';
import { Sim } from '../src/shared/sim/Sim';
import { Loot, type LootKind } from '../src/shared/sim/Loot';
import { cleanPetFilter, petFilterOf } from '../src/shared/sim/Player';
import { tickPetLoot } from '../src/shared/sim/petLoot';
import { newPetWalk } from '../src/shared/sim/petWalk';
import { applyBalance, checkBalance, currentBalance } from '../src/shared/balance';
import { cleanPickup, LOOT_CATS, PICKUP_V } from '../src/shared/autoTuning';
import { RARITIES, type Item } from '../src/shared/types';

const sword = (): LootKind => ({
  type: 'item',
  item: { uid: `u${Math.random()}`, baseId: 'x', name: 'x', slot: 'weapon', rarity: 'rare', level: 10, stats: {}, value: 1 } as Item,
});
const BOX: LootKind = { type: 'stone', stone: 'mystery_box', count: 1 };

applyBalance({});
const sim = new Sim(ZONE_1);
// An old save: a player filter without the pet's ticks.
const p = sim.addPlayer({
  name: 'A', classId: 'sword', level: 30, exp: 0, gold: 0, equipment: {}, bag: [],
  lootFilter: { rarities: [...RARITIES], potions: true, pick: cleanPickup({ cats: [...LOOT_CATS], v: PICKUP_V }) },
});
ok(p.lootFilter.pet === undefined && !p.lootFilter.petOff, 'old save: no pet ticks, pet switch on');
ok(p.wantsLoot(BOX, false, true), 'old save: the pet follows the player\'s ticks');

// ---- until the pet tab is used, the pet follows the player's changes
sim.setLootFilter(p, { rarities: [...RARITIES], potions: true, pick: cleanPickup({ cats: ['gear'], v: PICKUP_V }) });
ok(!p.wantsLoot(BOX, false) && p.wantsLoot(sword(), false), 'player: only gear now');
ok(!p.lootFilter.pet && !p.wantsLoot(BOX, false, true) && p.wantsLoot(sword(), false, true), 'pet: still follows the player (no own ticks yet)');
sim.setPetLootFilter(p, undefined, true);
ok(p.lootFilter.pet?.pick?.cats.join() === 'gear', 'first pet tab change starts from a copy of the player\'s ticks');

// ---- the pet tab changes only the pet
sim.setPetLootFilter(p, { rarities: ['common'], pots: { hp: [], mp: [] }, pick: cleanPickup({ cats: ['stone', 'box'], v: PICKUP_V }) }, true);
ok(p.wantsLoot(BOX, false, true) && !p.wantsLoot(sword(), false, true), 'pet: box yes, gear no');
ok(!p.wantsLoot(BOX, false) && p.wantsLoot(sword(), false), 'player ticks unchanged by the pet tab');
sim.setLootFilter(p, { rarities: [...RARITIES], potions: true, pick: cleanPickup({ cats: ['gear', 'box'], v: PICKUP_V }) });
ok(p.lootFilter.pet?.pick?.cats.join() === 'stone,box', 'a later player change leaves the pet\'s own ticks alone');
sim.setLootFilter(p, { rarities: [...RARITIES], potions: true, pick: cleanPickup({ cats: ['gear'], v: PICKUP_V }) });

// ---- the pet really picks up by its own ticks
let id = 880000;
const landed = (kind: LootKind, dx: number): Loot => {
  const l = new Loot(id++, p.x + dx, p.z, p.x, p.z, kind, { owner: p.id, ownerUntil: sim.time + 10 });
  l.t = 5;
  sim.loots.push(l);
  return l;
};
const run = () => {
  for (let t = 0; t < 6; t += 0.05) {
    sim.time += 0.05;
    tickPetLoot(sim, 0.05);
  }
};
const reset = () => {
  sim.loots.length = 0;
  p.petLootCd = 0;
  p.pet = newPetWalk();
};
p.cosmetics = { pet: 'pet_cat' };
reset();
const box = landed(BOX, 2);
const gear = landed(sword(), -2);
run();
ok(box.dead && !gear.dead, 'pet fetched the box (its ticks) and left the gear (only the player\'s)');

// ---- "Auto สัตว์เลี้ยงเก็บของ" off
sim.setPetLootFilter(p, undefined, false);
ok(p.lootFilter.petOff === true && p.lootFilter.pet?.pick?.cats.join() === 'stone,box', 'switch off keeps the ticks');
reset();
const box2 = landed(BOX, 2);
run();
ok(!box2.dead, 'switch off: the pet picks nothing up');

// ---- /admin `own` off: the pet uses the player's ticks and the switch is ignored
const setPet = (t: object) => applyBalance(checkBalance({ petLoot: t }, true).tuning ?? {});
setPet({ own: false });
ok(currentBalance().petLoot.own === false, '/admin own off applied');
ok(!p.wantsLoot(BOX, false, true) && p.wantsLoot(sword(), false, true), 'own off: the pet follows the player\'s ticks');
reset();
const gear2 = landed(sword(), 2);
run();
ok(gear2.dead, 'own off: the player\'s pet switch is ignored');
setPet({});
const saved = checkBalance({ petLoot: { own: true } }, true);
ok('tuning' in saved && !saved.tuning?.petLoot, 'own = code value is not saved');
const bad = checkBalance({ petLoot: { own: 1 } }, true);
ok('error' in bad, 'own must be on/off');

// ---- cleaning
ok(cleanPetFilter('x') === undefined && cleanPetFilter([1]) === undefined, 'junk is not a pet filter');
const c = cleanPetFilter({ rarities: ['rare', 'nope'], pots: { hp: ['s', 'zz'], mp: 5 }, pick: { cats: ['card', 'bad'], gearTier: 99 } });
ok(c?.rarities.join() === 'rare' && c.pots.hp.join() === 's' && c.pots.mp.length === 0, 'rarities and sizes cleaned');
ok(c?.pick?.cats.join() === 'gold,card' && c.pick.gearTier >= 1 && c.pick.gearTier <= 5, 'categories and tier cleaned (no `v` = from before the gold category: gold added)');
sim.setPetLootFilter(p, 'junk', true);
ok(p.lootFilter.pet?.pick?.cats.join() === 'stone,box' && !p.lootFilter.petOff, 'junk ticks keep the old ones, switch back on');

// ---- the save keeps it
const back = new Sim(ZONE_1).addPlayer(structuredClone(p.toData()));
ok(back.lootFilter.pet?.pick?.cats.join() === 'stone,box', 'save keeps the pet ticks');
sim.setPetLootFilter(p, undefined, false);
const back2 = new Sim(ZONE_1).addPlayer(structuredClone(p.toData()));
ok(back2.lootFilter.petOff === true, 'save keeps the pet switch');
ok(petFilterOf(back2.lootFilter).rarities.join() === 'common', 'pet rarities kept');

finish('pet-loot-filter');
