// Power (owner 2026-11-30, docs/systems/power.md): the item and character formula, the recommended Power of every farm
// map and boss (code defaults), keys, colours, the cache and the /admin checks. Pure shared code, no server.
import { ok, finish } from './check';
import { applyBalance, checkBalance, codeBalance, currentBalance } from '../src/shared/balance';
import { makeItem } from '../src/shared/data/items';
import { BOSS_ROOMS, FARM_IDS, HUB_ID, ZONES } from '../src/shared/data/zones';
import { HARBOR_ID } from '../src/shared/data/harbor';
import { CLASS_IDS } from '../src/shared/data/classes';
import {
  bossRecommendedFor, characterPower, monsterStrength, STRENGTH_BASELINE, strengthFactor, itemPower, powerColor, recommendedFor, recommendedTable, statPower, withKeys,
} from '../src/shared/power';
import { CODE_POWER_W } from '../src/shared/powerTuning';
import { STAT_KEYS, type EquipSlot, type Item } from '../src/shared/types';

const mid = () => 0.5;

// ---- item Power
const blade = makeItem('weapon_9', 'epic', 40, 'sword', mid)!;
let hand = 0;
for (const k of STAT_KEYS) hand += (blade.stats[k] ?? 0) * CODE_POWER_W[k];
ok(itemPower(blade) === Math.round(hand), `item Power = Σ weight × stat (${itemPower(blade)})`);
const plus7: Item = { ...blade, plus: 7 };
ok(itemPower(plus7) > itemPower(blade), 'enhancement raises item Power');
const forMage = makeItem('weapon_9', 'epic', 40, 'mage', mid)!;
ok(itemPower(forMage) === itemPower(blade), 'the same roll gives the same Power for every class');
const carded: Item = { ...blade, sockets: 1, cards: ['card_forest_fox'] };
ok(itemPower(carded) > itemPower(blade), 'a socketed card adds Power');
ok(itemPower(makeItem('weapon_1', 'common', 1, 'sword', mid)!) < itemPower(blade), 'a Lv1 common weapon is far below a Lv40 epic');

// ---- character Power
for (const cls of CLASS_IDS) {
  const naked = characterPower({ cls, level: 1, equipment: {} });
  ok(naked.total === naked.base && naked.gear === 0 && naked.cards === 0, `${cls}: naked Lv1 is only class + level`);
  ok(characterPower({ cls, level: 40, equipment: {} }).base > naked.base, `${cls}: levels add Power`);
}
const eq: Partial<Record<EquipSlot, Item | null>> = { weapon: blade };
const sw = characterPower({ cls: 'sword', level: 40, equipment: eq });
ok(Math.abs(sw.gear - itemPower(blade)) <= 1, 'the gear part is the worn items\' Power');
ok(sw.total === sw.base + sw.gear + sw.cards + sw.sets + sw.album, 'the parts add up to the total');
const mg = characterPower({ cls: 'mage', level: 40, equipment: { weapon: forMage } });
ok(Math.abs(sw.total - mg.total) / sw.total < 0.1, `sword and mage with the same gear are within 10% (${sw.total} / ${mg.total})`);
const withCard = characterPower({ cls: 'sword', level: 40, equipment: { weapon: carded } });
ok(withCard.cards > 0 && withCard.total > sw.total, 'cards on worn gear count');

// ---- recommended Power: every farm map and every boss, the code defaults
const EXPECTED: Record<string, number> = {
  // With the T1 table of item stats (2026-11-30): a band's first level gets the band's numbers, so the reference gear is stronger.
  // 2026-12-02: the extra lines are averaged over 14 stats with the new "ความถี่ดาเมจต่อเนื่อง %" (a little lower).
  emerald_forest: 730, misty_marsh: 1130, frost_reach: 2150, ashen_isle: 3530,
  shipwreck_beach: 5250, smugglers_cove: 7130, ghost_ship_graveyard: 9500, kraken_maelstrom: 12220,
  emerald_forest_room: 1390, misty_marsh_room: 2650, frost_reach_room: 4350, ashen_isle_room: 6450,
  shipwreck_beach_room: 8750, smugglers_cove_room: 11630, ghost_ship_graveyard_room: 14940, kraken_maelstrom_room: 18650,
};
let lastFarm = 0;
for (const id of FARM_IDS) {
  const r = recommendedFor(id);
  ok(r?.kind === 'farm', `${id}: a farm map`);
  ok(r?.power === EXPECTED[id], `${id}: recommended ${r?.power} (expected ${EXPECTED[id]})`);
  ok((r?.power ?? 0) > lastFarm, `${id}: above the map before it`);
  lastFarm = r?.power ?? 0;
  const b = bossRecommendedFor(id);
  ok(!!b && b.kind === 'boss' && b.power > r!.power, `${id}: its boss wants more than the map`);
}
let lastBoss = 0;
for (const room of Object.values(BOSS_ROOMS)) {
  const r = recommendedFor(room.id);
  ok(r?.kind === 'boss', `${room.id}: a boss`);
  ok(r?.power === EXPECTED[room.id], `${room.id}: recommended ${r?.power} (expected ${EXPECTED[room.id]})`);
  ok((r?.power ?? 0) > lastBoss, `${room.id}: above the boss before it`);
  lastBoss = r?.power ?? 0;
}
ok(Object.keys(EXPECTED).every((id) => recommendedTable().some((r) => r.id === id)), 'the /admin table lists every map and boss');
ok(recommendedFor(HUB_ID) === null && recommendedFor(HARBOR_ID) === null, 'towns have no recommended Power');
ok(recommendedFor('no_such_map') === null, 'an unknown id has none');
ok(recommendedFor(FARM_IDS[0]) === recommendedFor(FARM_IDS[0]), 'the value is cached (same object)');
ok(Object.keys(ZONES).length > 0, 'zones loaded');

// ---- recommended Power follows the monsters (owner 2026-11-30): ⁴√(HP × ATK now / then), the same rule as keys
for (const z of [...FARM_IDS.map((id) => ZONES[id]), ...Object.values(BOSS_ROOMS)]) {
  const now = monsterStrength(z);
  ok(Math.abs(now / STRENGTH_BASELINE[z.id] - 1) < 1e-4, `${z.id}: baseline matches the code's monsters`);
  ok(Math.abs(strengthFactor(z) - 1) < 1e-4, `${z.id}: factor 1 at the code's numbers`);
}
const crab = recommendedFor('shipwreck_beach_room')!.power;
applyBalance({ moves: { 'crab.hpMult': 2, 'crab.atkMult': 2 } });
const crab2 = recommendedFor('shipwreck_beach_room')!.power;
ok(Math.abs(crab2 - withKeys(crab, 2)) <= 10, `boss HP+ATK ×2 = like 2 keys (${crab} → ${crab2})`);
ok(recommendedFor('shipwreck_beach')!.power === EXPECTED.shipwreck_beach, 'a boss card leaves its farm map alone');
applyBalance({ monsters: { bands: { '11-20': { hp: 2, atk: 2 } } } });
const marsh = recommendedFor('misty_marsh')!.power;
ok(Math.abs(marsh / EXPECTED.misty_marsh - Math.SQRT2) < 0.02, `farm monsters HP+ATK ×2 → map ×√2 (${marsh})`);
ok(recommendedFor('emerald_forest')!.power === EXPECTED.emerald_forest, 'other bands unchanged');
applyBalance({});

// ---- keys and colours
ok(withKeys(1000, 1) === 1000 && withKeys(1000, 4) === 2000, 'keys: × √keys');
ok(powerColor(100, 100) === 'green' && powerColor(85, 100) === 'yellow' && powerColor(70, 100) === 'red', 'colours at 100% / 80%');

// ---- /admin: checks, and a change reaches the table
ok('error' in checkBalance({ power: { farmPlus: 99 } }, true), 'strict: + out of range refused');
ok('error' in checkBalance({ power: { w: { atk: -1 } } }, true), 'strict: negative weight refused');
ok('error' in checkBalance({ power: { green: 50, yellow: 90 } }, true), 'strict: yellow above green refused');
ok('error' in checkBalance({ power: { farmRarity: 'mythic' } }, true), 'strict: unknown rarity refused');
const same = checkBalance({ power: codeBalance().power }, true);
ok(!('error' in same) && same.tuning?.power === undefined, 'the code\'s own numbers save nothing');
const before = recommendedFor('misty_marsh')!.power;
applyBalance({ power: { farmPlus: 10 } });
ok(currentBalance().power.farmPlus === 10 && recommendedFor('misty_marsh')!.power > before, 'a saved change is used at once (cache follows the balance)');
applyBalance({ power: { w: { atk: 8 } } });
ok(statPower({ atk: 1 }) === 8, 'weights come from the balance');
applyBalance({});
ok(recommendedFor('misty_marsh')!.power === before, 'back to the code');

finish('power');
