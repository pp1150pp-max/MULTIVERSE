// Potion numbers (owner 2026-11-17): 100/500/1000 for HP and MP, prices scaling with the heal, swordsman +75% on HP;
// all of it tunable from /admin "ปรับสมดุล" → ยา, saved only when different from the code, effective at once.
import { applyBalance, balanceChanges, checkBalance } from '../src/shared/balance';
import { stackLimit, dropPotionSize, pctDropChance, potionAmount, potionHeal, potionPrice, potionSellPrice, POTION_SIZES, SHOP_POTION_SIZES, shopSells } from '../src/shared/data/potions';
import { LOOT_POTS_V, migrateLootPots, newCharacterData } from '../src/shared/sim/Player';
import { Sim } from '../src/shared/sim/Sim';
import { ZONES } from '../src/shared/data/zones';
import { finish, ok } from './check';
import { useStack } from '../src/shared/data/stones';

const eq = (a: unknown[], b: unknown[]) => JSON.stringify(a) === JSON.stringify(b);
const S = ['s', 'm', 'l'] as const;

applyBalance({});
ok(eq(S.map((z) => potionAmount('hp', z)), [100, 500, 1000]) && eq(S.map((z) => potionAmount('mp', z)), [100, 500, 1000]), 'heal 100/500/1000 for HP and MP');
ok(eq(S.map((z) => potionPrice('hp', z)), [25, 125, 220]), 'HP prices 25/125/220');
ok(eq(S.map((z) => potionPrice('mp', z)), [40, 208, 367]), 'MP prices 40/208/367');
ok(eq(S.map((z) => potionSellPrice('hp', z)), [12, 62, 110]) && eq(S.map((z) => potionSellPrice('mp', z)), [20, 104, 183]), 'buy-back is half, rounded down');
ok(eq(S.map((z) => potionHeal('hp', z, 'sword', 0)), [175, 875, 1750]), 'swordsman HP potions +75%');
ok(eq(S.map((z) => potionHeal('hp', z, 'mage', 0)), [100, 500, 1000]) && eq(S.map((z) => potionHeal('mp', z, 'sword', 0)), [100, 500, 1000]), 'others and MP potions are not boosted');

// ---------------------------------------------------------- what may be saved
ok(JSON.stringify(checkBalance({ potions: { hp: { s: { amount: 100, price: 25 } }, swordBonus: 75 } }, true).tuning) === '{}', 'the code values are not saved');
ok('error' in checkBalance({ potions: { hp: { s: { amount: 0 } } } }, true), 'a heal of 0 is refused');
ok('error' in checkBalance({ potions: { hp: { x: { amount: 5 } } } }, true), 'an unknown size is refused');
ok('error' in checkBalance({ potions: { sp: {} } }, true), 'an unknown kind is refused');
ok('error' in checkBalance({ potions: { swordBonus: -1 } }, true), 'a negative bonus is refused');
const t = checkBalance({ potions: { hp: { m: { amount: 600, price: 125 } }, mp: { l: { price: 400 } }, swordBonus: 100 } }, true).tuning!;
ok(eq([t.potions?.hp?.m?.amount, t.potions?.hp?.m?.price, t.potions?.mp?.l?.price, t.potions?.swordBonus], [600, undefined, 400, 100]), 'only the differing numbers are kept');
const ch = balanceChanges({}, t);
ok(ch.includes('ยา HP กลาง ฟื้น 500 → 600') && ch.includes('ยา MP ใหญ่ ราคา 367 → 400') && ch.includes('+75% → +100%'), 'the audit names the changes');

// ---------------------------------------------------------- an /admin override is live
{
  applyBalance(t);
  ok(potionAmount('hp', 'm') === 600 && potionPrice('mp', 'l') === 400 && potionSellPrice('mp', 'l') === 200, 'override changes amount and prices');
  ok(potionHeal('hp', 'm', 'sword', 0) === 1200 && potionHeal('hp', 'm', 'mage', 0) === 600, 'the swordsman bonus follows the override');
  const sim = new Sim(Object.values(ZONES)[0]);
  const data = newCharacterData('T', 'mage');
  data.level = 30;
  data.gold = 1000;
  const p = sim.addPlayer(data);
  const near = (sim as unknown as { near(p: unknown, id: string): boolean }).near.bind(sim);
  outer: for (let x = -60; x <= 60; x++) for (let z = -60; z <= 60; z++) {
    p.x = x;
    p.z = z;
    if (near(p, 'merchant')) break outer;
  }
  ok(sim.buyPotion(p, 'mp', 'l', 2) && p.gold === 1000 - 800, 'the shop charges the overridden price');
  applyBalance({});
  const g = p.gold;
  ok(sim.buyPotion(p, 'hp', 's', 4) && p.gold === g - 100, 'back to the code price after the override is removed');
}
// Dropped potion size follows the monster's level (owner 2026-11-21): small, medium from Lv21, large from Lv41; tunable.
applyBalance({});
ok(eq([1, 20, 21, 40, 41, 60, 61, 80].map(dropPotionSize), ['s', 's', 'm', 'm', 'l', 'l', 'xl', 'xl']), 'drops: Lv1-20 small, Lv21-40 medium, Lv41-60 large, Lv61+ extra large');
ok(JSON.stringify(checkBalance({ potions: { dropM: 21, dropL: 41 } }, true).tuning) === '{}', 'drop levels equal to the code are not stored');
const dt = checkBalance({ potions: { dropM: 11, dropL: 81 } }, true).tuning!;
ok(dt.potions?.dropM === 11 && dt.potions?.dropL === 81, 'changed drop levels are stored');
ok('error' in checkBalance({ potions: { dropM: 0 } }, true) && 'error' in checkBalance({ potions: { dropL: 82 } }, true), 'drop levels out of 1-81 are refused');
applyBalance(dt);
ok(eq([10, 11, 60].map(dropPotionSize), ['s', 'm', 'm']), 'tuned: medium from Lv11, large never (81)');
ok(balanceChanges({}, dt).includes('ยากลางตั้งแต่ Lv 21 → 11'), 'the audit names the drop-level change');
applyBalance({});

// ---------------------------------------------------------- extra large (2000) and divine (20% of max), owner 2026-11-29
{
  applyBalance({});
  ok(potionAmount('hp', 'xl') === 2000 && potionAmount('mp', 'xl') === 2000, 'extra large heals 2000 for HP and MP');
  ok(potionHeal('hp', 'xl', 'sword', 0) === 3500 && potionHeal('mp', 'xl', 'sword', 0) === 2000, 'the swordsman bonus applies to extra large HP');
  ok(potionHeal('hp', 'pct', 'mage', 5000) === 1000 && potionHeal('mp', 'pct', 'mage', 1234) === 247, 'divine restores 20% of max (rounded)');
  ok(potionHeal('hp', 'pct', 'sword', 5000) === 1000, 'divine has no swordsman bonus');
  ok(potionHeal('hp', 'pct', 'mage', 0) === 1, 'divine restores at least 1');
  ok(shopSells('xl') && !shopSells('pct') && SHOP_POTION_SIZES.length === 4, 'the merchant sells extra large but not divine');
  // tuning: the divine % has its own 1-100 range, drop chances 0-100
  const pt = checkBalance({ potions: { hp: { pct: { amount: 25 }, xl: { price: 500 } }, dropXl: 71, pctMob: 1, pctBoss: 30 } }, true).tuning!;
  ok(pt.potions?.hp?.pct?.amount === 25 && pt.potions?.hp?.xl?.price === 500 && pt.potions?.dropXl === 71 && pt.potions?.pctMob === 1 && pt.potions?.pctBoss === 30, 'the new numbers are stored');
  ok('error' in checkBalance({ potions: { hp: { pct: { amount: 101 } } } }, true), 'a divine heal above 100% is refused');
  ok('error' in checkBalance({ potions: { pctBoss: 101 } }, true), 'a drop chance above 100% is refused');
  ok(JSON.stringify(checkBalance({ potions: { dropXl: 61, pctMob: 0.2, pctBoss: 15 } }, true).tuning) === '{}', 'the new code values are not saved');
  const pc = balanceChanges({}, pt);
  ok(pc.includes('ยา HP เทพ ฟื้น 20% → 25%') && pc.includes('มอนดรอปยาใหญ่พิเศษตั้งแต่ Lv 61 → 71') && pc.includes('บอสดรอปยาเทพ 15% → 30%'), 'the audit names the new changes');
  applyBalance(pt);
  ok(potionHeal('hp', 'pct', 'mage', 1000) === 250 && pctDropChance(true) === 0.3 && pctDropChance(false) === 0.01, 'the divine tuning is live');
  applyBalance({});
  // An old tuning without the new sizes still loads.
  ok(!('error' in checkBalance({ potions: { hp: { l: { price: 300 } }, dropL: 41 } }, true)), 'an old potion tuning still loads');

  // The player: 20% of own max, buying divine is refused, extra large is sold.
  const sim = new Sim(Object.values(ZONES)[0]);
  const data = newCharacterData('D', 'mage');
  data.level = 30;
  data.gold = 10000;
  const p = sim.addPlayer(data);
  ok(p.potionHealOf('hp', 'pct') === Math.round(p.maxHp * 0.2) && p.potionHealOf('mp', 'pct') === Math.round(p.stats.maxMp * 0.2), 'divine uses the player\'s own max HP / MP');
  ok(p.potionHealLabel('hp', 'pct').startsWith('20% (') && p.potionHealLabel('hp', 'xl') === '2,000', 'tooltip text');
  const near = (sim as unknown as { near(p: unknown, id: string): boolean }).near.bind(sim);
  outer: for (let x = -60; x <= 60; x++) for (let z = -60; z <= 60; z++) {
    p.x = x;
    p.z = z;
    if (near(p, 'merchant')) break outer;
  }
  const g = p.gold;
  ok(!sim.buyPotion(p, 'hp', 'pct', 1) && p.gold === g && p.potionCount('hp', 'pct') === 0, 'the shop refuses to sell divine');
  ok(sim.buyPotion(p, 'mp', 'xl', 1) && p.gold === g - 734 && p.potionCount('mp', 'xl') === 1, 'the shop sells extra large MP at 734');
  // Quick key / Auto fallback: smallest first, divine last.
  ok(p.addPotions('hp', 'pct', 1) && p.addPotions('hp', 'xl', 1), 'new sizes go in the bag');
  p.potSel.hp = 'm';
  ok(p.potionToUse('hp') === 's' || p.potionCount('hp', 's') === 0, 'the fallback keeps smallest-first');
  for (const z of ['s', 'm', 'l'] as const) while (p.potionCount('hp', z) > 0) (p as unknown as { takePotion(k: string, s: string): boolean }).takePotion('hp', z);
  ok(p.potionToUse('hp') === 'xl', 'extra large before divine');
  p.potSel.hp = 'pct';
  ok(p.potionToUse('hp') === 'pct', 'the chosen size wins');
}

// ---------------------------------------------------------- pickup filter: old saves get the new sizes once
{
  const sim = new Sim(Object.values(ZONES)[0]);
  const old = newCharacterData('O', 'sword');
  old.lootFilter = { rarities: [], potions: true, pots: { hp: ['s', 'm', 'l'], mp: [] } };
  const p = sim.addPlayer(old);
  ok(eq(p.lootFilter.pots!.hp, ['s', 'm', 'l', 'xl', 'pct']) && eq(p.lootFilter.pots!.mp, []), 'an old save picking up HP gets the new HP sizes; MP stays off');
  const only = newCharacterData('L', 'sword');
  only.lootFilter = { rarities: [], potions: true, pots: { hp: ['l'], mp: ['s'] } };
  ok(eq(sim.addPlayer(only).lootFilter.pots!.hp, ['l', 'xl', 'pct']), 'an old save with only large ticked also gets the new sizes');
  ok(eq(migrateLootPots(undefined).hp, POTION_SIZES), 'no filter = every size');
  ok(eq(migrateLootPots({ rarities: [], potions: true }).mp, POTION_SIZES), 'the oldest saves (no pots) take every size');
  // The player unticks the new sizes: it sticks, also after a save and load.
  sim.setLootFilter(p, { rarities: [], potions: true, pots: { hp: ['s', 'm', 'l'], mp: [] } });
  ok(eq(p.lootFilter.pots!.hp, ['s', 'm', 'l']) && p.lootFilter.potsV === LOOT_POTS_V, 'unticking the new sizes sticks');
  const again = sim.addPlayer({ ...p.toData(), name: 'O2' });
  ok(eq(again.lootFilter.pots!.hp, ['s', 'm', 'l']), 'and survives a save and reload');
  ok(p.wantsLoot({ type: 'potion', pot: 'hp', size: 'l', count: 1 }, false) && !p.wantsLoot({ type: 'potion', pot: 'hp', size: 'pct', count: 1 }, false), 'the pickup check follows it');
  // An old save with the new sizes in the bag and quick key still loads.
  const d = newCharacterData('Q', 'mage');
  d.potSel = { hp: 'xl', mp: 'pct' };
  const q = sim.addPlayer(d);
  ok(q.potSel.hp === 'xl' && q.potSel.mp === 'pct', 'the quick key keeps a new size');
  const legacy = newCharacterData('R', 'mage');
  delete (legacy as { potSel?: unknown }).potSel;
  delete (legacy as { lootFilter?: unknown }).lootFilter;
  const r = sim.addPlayer(legacy);
  ok(r.potSel.hp === 's' && eq(r.lootFilter.pots!.hp, POTION_SIZES), 'a save without quick-key or filter data still loads');
}

// The new sizes stack like every other usable (PR #590: useStack, /admin setting).
{
  applyBalance({});
  const sim = new Sim(Object.values(ZONES)[0]);
  const p = sim.addPlayer(newCharacterData('S', 'mage'));
  for (const size of ['xl', 'pct'] as const) {
    ok(stackLimit({ potion: 'hp', size, count: 1 }) === useStack(), `${size} stacks to useStack (${useStack()})`);
    ok(p.addPotions('hp', size, useStack()) && p.potionCount('hp', size) === useStack(), `${useStack()} ${size} potions fit one slot`);
  }
}
// Divine potions land at once (owner 2026-12-02): no 3 s fill, a hit spills nothing; other sizes keep the slow fill.
// /admin "ยา" → "ยาเทพเติมทันที" (pctInstant, code on).
{
  applyBalance({});
  ok(JSON.stringify(checkBalance({ pctInstant: true }, true).tuning) === '{}', 'pctInstant on is the code value, not saved');
  ok(checkBalance({ pctInstant: false }, true).tuning?.pctInstant === false, 'pctInstant off is kept');
  ok('error' in checkBalance({ pctInstant: 1 }, true), 'a non-boolean pctInstant is refused');
  ok(balanceChanges({}, { pctInstant: false }).includes('ยาเทพเติมทันที เปิด → ปิด'), 'the audit names the switch');

  const sim = new Sim(Object.values(ZONES)[0]);
  const data = newCharacterData('I', 'mage');
  data.level = 30;
  const p = sim.addPlayer(data);
  type Pp = { usePotion(k: string): void; potCd: number; potHeals: unknown[] };
  const pp = p as unknown as Pp;
  const drink = (kind: 'hp' | 'mp', size: 'pct' | 's'): void => {
    p.potSel[kind] = size;
    pp.potCd = 0;
    pp.usePotion(kind);
  };
  p.addPotions('hp', 'pct', 3);
  p.addPotions('mp', 'pct', 1);
  p.addPotions('hp', 's', 1);
  const heal = p.potionHealOf('hp', 'pct');
  p.hp = 1;
  drink('hp', 'pct');
  ok(p.hp === 1 + heal && pp.potHeals.length === 0 && p.potionPending('hp') === 0, 'divine HP lands at once, nothing pending');
  p.interruptPotions();
  ok(p.hp === 1 + heal, 'a hit takes nothing back');
  p.hp = p.maxHp - 5;
  drink('hp', 'pct');
  ok(p.hp === p.maxHp, 'divine is capped at max HP');
  p.mp = 0;
  drink('mp', 'pct');
  ok(p.mp === p.potionHealOf('mp', 'pct') && pp.potHeals.length === 0, 'divine MP lands at once');
  p.hp = 1;
  drink('hp', 's');
  ok(p.hp === 1 && pp.potHeals.length === 1 && p.potionPending('hp') > 0, 'a small potion still fills over time');
  p.interruptPotions();
  ok(pp.potHeals.length === 0, 'and a hit still spills it');
  applyBalance({ pctInstant: false });
  p.hp = 1;
  drink('hp', 'pct');
  ok(p.hp === 1 && pp.potHeals.length === 1, 'switch off: divine fills slowly again');
  applyBalance({});
}
finish('potions');
