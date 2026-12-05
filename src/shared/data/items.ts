import {
  RARITIES, STAT_KEYS, type ClassId, type EquipSlot, type Item, type Rarity, type SlotId, type StatKey, type StatLine, type Stats, type StatTier,
} from '../types';
import { mulberry32, pick, type Rng } from '../rng';
import type { SetId } from './sets';
import { cleanSockets } from '../cardSockets';
import { codeCritRange, critLevelPct, critRangeKey, type CritRangeConfig } from '../critRangeTuning';
import { CODE_T1, CODE_T1_RARITY, codeStatT1, statT1Tuning, T1_BANDS, type StatT1Config, type T1Group, type T1Row } from '../statT1Tuning';

interface BaseItem {
  id: string;
  slot: SlotId;
  names: Partial<Record<ClassId | 'any', string>>;
  main: Partial<Stats>;
  minLevel: number;
  /** The item set this kind belongs to (data/sets.ts). Set pieces come with the floor-2 maps. */
  set?: SetId;
}

const BASES: BaseItem[] = [
  { id: 'weapon_1', slot: 'weapon', names: { sword: 'Short Sword', mage: 'Oak Staff', gunslinger: 'Flintlock' }, main: { atk: 4 }, minLevel: 1 },
  { id: 'weapon_2', slot: 'weapon', names: { sword: 'Iron Blade', mage: 'Crystal Rod', gunslinger: 'Revolver' }, main: { atk: 7 }, minLevel: 5 },
  { id: 'weapon_3', slot: 'weapon', names: { sword: 'Knight Sword', mage: 'Arcane Staff', gunslinger: 'Rune Pistol' }, main: { atk: 10 }, minLevel: 9 },
  { id: 'cap', slot: 'helmet', names: { any: 'Leather Cap' }, main: { def: 2 }, minLevel: 1 },
  { id: 'helm', slot: 'helmet', names: { any: 'Iron Helm' }, main: { def: 4, maxHp: 8 }, minLevel: 6 },
  { id: 'tunic', slot: 'armor', names: { sword: 'Padded Tunic', mage: 'Cloth Robe', gunslinger: 'Duster Coat' }, main: { def: 3, maxHp: 10 }, minLevel: 1 },
  { id: 'leather', slot: 'armor', names: { sword: 'Leather Armor', mage: 'Silk Robe', gunslinger: 'Reinforced Coat' }, main: { def: 6, maxHp: 18 }, minLevel: 5 },
  { id: 'sandals', slot: 'boots', names: { any: 'Sandals' }, main: { def: 1, moveSpeed: 3 }, minLevel: 1 },
  { id: 'boots', slot: 'boots', names: { any: 'Leather Boots' }, main: { def: 3, moveSpeed: 5 }, minLevel: 5 },
  { id: 'ring_copper', slot: 'ring', names: { any: 'Copper Ring' }, main: {}, minLevel: 1 },
  { id: 'ring_jade', slot: 'ring', names: { any: 'Jade Ring' }, main: { maxHp: 10 }, minLevel: 6 },
  // Misty Marsh tier
  { id: 'weapon_4', slot: 'weapon', names: { sword: 'Bogsteel Saber', mage: 'Willow Wand', gunslinger: 'Marsh Repeater' }, main: { atk: 14 }, minLevel: 13 },
  { id: 'weapon_5', slot: 'weapon', names: { sword: 'Witchbane Blade', mage: 'Lantern Staff', gunslinger: 'Wisplight Pistol' }, main: { atk: 18 }, minLevel: 18 },
  { id: 'hood', slot: 'helmet', names: { any: 'Mossweave Hood' }, main: { def: 6, maxHp: 14 }, minLevel: 12 },
  { id: 'scale', slot: 'armor', names: { sword: 'Serpent Scale Mail', mage: 'Fen Robe', gunslinger: 'Oilskin Coat' }, main: { def: 10, maxHp: 30 }, minLevel: 14 },
  { id: 'waders', slot: 'boots', names: { any: 'Marsh Waders' }, main: { def: 5, moveSpeed: 6 }, minLevel: 12 },
  { id: 'ring_wisp', slot: 'ring', names: { any: 'Wisp Ring' }, main: { maxHp: 18 }, minLevel: 16 },
  // Frost Reach tier
  { id: 'weapon_6', slot: 'weapon', names: { sword: 'Frostbite Saber', mage: 'Icicle Wand', gunslinger: 'Glacier Repeater' }, main: { atk: 22 }, minLevel: 23 },
  { id: 'weapon_7', slot: 'weapon', names: { sword: 'Yeti Cleaver', mage: 'Aurora Staff', gunslinger: 'Permafrost Pistol' }, main: { atk: 26 }, minLevel: 28 },
  { id: 'frost_hood', slot: 'helmet', names: { any: 'Frostfur Hood' }, main: { def: 8, maxHp: 20 }, minLevel: 22 },
  { id: 'glacier', slot: 'armor', names: { sword: 'Glacier Plate', mage: 'Snowweave Robe', gunslinger: 'Fur-lined Coat' }, main: { def: 14, maxHp: 44 }, minLevel: 24 },
  { id: 'snowtreads', slot: 'boots', names: { any: 'Snowtread Boots' }, main: { def: 7, moveSpeed: 7 }, minLevel: 22 },
  { id: 'ring_frost', slot: 'ring', names: { any: 'Frost Ring' }, main: { maxHp: 26 }, minLevel: 26 },
  // Ashen Isle tier
  { id: 'weapon_8', slot: 'weapon', names: { sword: 'Cinder Saber', mage: 'Ember Wand', gunslinger: 'Magma Repeater' }, main: { atk: 30 }, minLevel: 33 },
  { id: 'weapon_9', slot: 'weapon', names: { sword: 'Volcanic Greatblade', mage: 'Heartflame Staff', gunslinger: 'Eruption Pistol' }, main: { atk: 34 }, minLevel: 38 },
  { id: 'ash_hood', slot: 'helmet', names: { any: 'Ashweave Hood' }, main: { def: 10, maxHp: 26 }, minLevel: 32 },
  { id: 'magma_plate', slot: 'armor', names: { sword: 'Magma Plate', mage: 'Cinderweave Robe', gunslinger: 'Soot-black Coat' }, main: { def: 18, maxHp: 58 }, minLevel: 34 },
  { id: 'cinder_boots', slot: 'boots', names: { any: 'Cinderstep Boots' }, main: { def: 9, moveSpeed: 8 }, minLevel: 32 },
  { id: 'ring_ember', slot: 'ring', names: { any: 'Ember Ring' }, main: { maxHp: 34 }, minLevel: 36 },
  { id: 'necklace_4', slot: 'necklace', names: { any: 'Magma Amulet' }, main: { maxMp: 15, crit: 2 }, minLevel: 35 },
  { id: 'gloves_4', slot: 'gloves', names: { any: 'Cinderhide Gauntlets' }, main: { atk: 5.5, atkSpeed: 2 }, minLevel: 32 },
  { id: 'belt_4', slot: 'belt', names: { any: 'Obsidian Girdle' }, main: { maxHp: 21, def: 4 }, minLevel: 32 },
  { id: 'scabbard_4', slot: 'offhand', names: { sword: 'Ember Scabbard' }, main: { def: 6.5, hpRegen: 0.9 }, minLevel: 34 },
  { id: 'orb_4', slot: 'offhand', names: { mage: 'Magma Orb' }, main: { atk: 4, mpRegen: 0.9 }, minLevel: 34 },
  { id: 'pouch_4', slot: 'offhand', names: { gunslinger: 'Cinder Ammo Case' }, main: { atk: 3, critDmg: 5 }, minLevel: 34 },
  // Necklaces, gloves and belts: one per map.
  { id: 'necklace_1', slot: 'necklace', names: { any: 'Bead Necklace' }, main: { maxMp: 6, crit: 0.5 }, minLevel: 4 },
  { id: 'necklace_2', slot: 'necklace', names: { any: 'Wisp Pendant' }, main: { maxMp: 9, crit: 1 }, minLevel: 15 },
  { id: 'necklace_3', slot: 'necklace', names: { any: 'Frost Amulet' }, main: { maxMp: 12, crit: 1.5 }, minLevel: 25 },
  { id: 'gloves_1', slot: 'gloves', names: { any: 'Leather Gloves' }, main: { atk: 1, atkSpeed: 0.5 }, minLevel: 2 },
  { id: 'gloves_2', slot: 'gloves', names: { any: 'Mossweave Gloves' }, main: { atk: 2.5, atkSpeed: 1 }, minLevel: 12 },
  { id: 'gloves_3', slot: 'gloves', names: { any: 'Frostfur Gauntlets' }, main: { atk: 4, atkSpeed: 1.5 }, minLevel: 22 },
  { id: 'belt_1', slot: 'belt', names: { any: 'Rope Belt' }, main: { maxHp: 6, def: 1 }, minLevel: 2 },
  { id: 'belt_2', slot: 'belt', names: { any: 'Serpent Belt' }, main: { maxHp: 11, def: 2 }, minLevel: 12 },
  { id: 'belt_3', slot: 'belt', names: { any: 'Glacier Girdle' }, main: { maxHp: 16, def: 3 }, minLevel: 22 },
  // Off-hands differ per class in stats too, so each is its own kind that only its class rolls.
  { id: 'scabbard_1', slot: 'offhand', names: { sword: 'Worn Scabbard' }, main: { def: 2, hpRegen: 0.3 }, minLevel: 3 },
  { id: 'scabbard_2', slot: 'offhand', names: { sword: 'Bogsteel Scabbard' }, main: { def: 3.5, hpRegen: 0.5 }, minLevel: 14 },
  { id: 'scabbard_3', slot: 'offhand', names: { sword: 'Frostbound Scabbard' }, main: { def: 5, hpRegen: 0.7 }, minLevel: 24 },
  { id: 'orb_1', slot: 'offhand', names: { mage: 'Glass Orb' }, main: { atk: 1, mpRegen: 0.3 }, minLevel: 3 },
  { id: 'tome_2', slot: 'offhand', names: { mage: 'Swamp Grimoire' }, main: { atk: 2, mpRegen: 0.5 }, minLevel: 14 },
  { id: 'orb_3', slot: 'offhand', names: { mage: 'Aurora Orb' }, main: { atk: 3, mpRegen: 0.7 }, minLevel: 24 },
  { id: 'pouch_1', slot: 'offhand', names: { gunslinger: 'Bullet Pouch' }, main: { atk: 0.5, critDmg: 2 }, minLevel: 3 },
  { id: 'pouch_2', slot: 'offhand', names: { gunslinger: 'Oilskin Ammo Pouch' }, main: { atk: 1, critDmg: 3 }, minLevel: 14 },
  { id: 'pouch_3', slot: 'offhand', names: { gunslinger: 'Glacier Ammo Case' }, main: { atk: 2, critDmg: 4 }, minLevel: 24 },
];

// ---------------------------------------------------------------- floor 2 item sets
// Owner 2026-11-24 (docs/systems/items-and-forge.md "เซ็ตไอเทม"): one set per floor-2 map, 11 kinds each: a weapon
// named per class, the three classes' off-hands, and seven pieces every class wears. Every piece is worn from the
// map's first level (41/51/61/71, for the equipment quests); main stats carry floor 1's step per map on.
// Ids are `<set>_<part>` (data/sets.ts SET_IDS), pictures item_<id>[_<class>].png cut from the owner's sheets.
interface SetRow {
  set: SetId;
  minLevel: number;
  weapon: { sword: string; mage: string; gunslinger: string };
  scabbard: string;
  orb: string;
  pouch: string;
  helmet: string;
  necklace: string;
  armor: string;
  gloves: string;
  belt: string;
  boots: string;
  ring: string;
}

const SET_ROWS: SetRow[] = [
  {
    set: 'beach', minLevel: 41,
    weapon: { sword: 'Driftwood Cutlass', mage: 'Conch Pearl Staff', gunslinger: 'Coral Flintlock' },
    scabbard: 'Rope-bound Scabbard', orb: 'Clamshell Pearl Orb', pouch: 'Palm-leaf Ammo Pouch',
    helmet: 'Beachcomber Sun Hat', necklace: 'Sharktooth Necklace', armor: 'Beachcomber Linen Vest',
    gloves: 'Rope-wrapped Gloves', belt: 'Shell-buckle Rope Belt', boots: 'Shell Sandals', ring: 'Coral Pearl Ring',
  },
  {
    set: 'pirate', minLevel: 51,
    weapon: { sword: 'Corsair Cutlass', mage: 'Compass Rose Staff', gunslinger: 'Corsair Blunderbuss' },
    scabbard: 'Gold-banded Scabbard', orb: 'Compass Orb', pouch: 'Corsair Powder Horn',
    helmet: 'Corsair Tricorn', necklace: 'Doubloon Necklace', armor: 'Corsair Coat',
    gloves: 'Corsair Gloves', belt: 'Corsair Belt', boots: 'Corsair Boots', ring: 'Skull Signet Ring',
  },
  {
    set: 'ghost_sailor', minLevel: 61,
    weapon: { sword: 'Drowned Sabre', mage: 'Ghostlantern Staff', gunslinger: 'Wisp Pistol' },
    scabbard: 'Barnacled Scabbard', orb: 'Bottled Wisp Orb', pouch: 'Ship-bell Ammo Case',
    helmet: 'Drowned Captain Hat', necklace: 'Ship-bell Necklace', armor: 'Drowned Sailor Coat',
    gloves: 'Barnacled Gloves', belt: 'Anchor Chain Belt', boots: 'Drowned Boots', ring: 'Ghostlight Ring',
  },
  {
    set: 'sea_king', minLevel: 71,
    weapon: { sword: 'Tidecrest Sword', mage: 'Sea King Trident', gunslinger: 'Nautilus Pistol' },
    scabbard: 'Pearl Wave Scabbard', orb: 'Nautilus Orb', pouch: 'Scallop Ammo Case',
    helmet: 'Sea King Crown', necklace: 'Great Pearl Necklace', armor: 'Sea King Scale Armor',
    gloves: 'Sea King Gauntlets', belt: 'Starfish Belt', boots: 'Sea King Greaves', ring: 'Kraken Eye Ring',
  },
];

/** Main stats of set `k` (0 = the beach, 3 = the sea king): floor 1's last map plus its step per map, k + 1 times. */
function setMain(k: number): Record<string, Partial<Stats>> {
  const n = k + 1;
  const r = (x: number) => Math.round(x * 10) / 10;
  return {
    weapon: { atk: 30 + 8 * n },
    scabbard: { def: r(6.5 + 1.5 * n), hpRegen: r(0.9 + 0.2 * n) },
    orb: { atk: 4 + n, mpRegen: r(0.9 + 0.2 * n) },
    pouch: { atk: 3 + n, critDmg: 5 + n },
    helmet: { def: 10 + 2 * n, maxHp: 26 + 6 * n },
    necklace: { maxMp: 15 + 3 * n, crit: r(2 + 0.5 * n) },
    armor: { def: 18 + 4 * n, maxHp: 58 + 14 * n },
    gloves: { atk: r(5.5 + 1.5 * n), atkSpeed: r(2 + 0.5 * n) },
    belt: { maxHp: 21 + 5 * n, def: 4 + n },
    boots: { def: 9 + 2 * n, moveSpeed: 8 + n },
    ring: { maxHp: 34 + 8 * n },
  };
}

for (const [k, row] of SET_ROWS.entries()) {
  const main = setMain(k);
  const add = (part: string, slot: SlotId, names: BaseItem['names']) =>
    BASES.push({ id: `${row.set}_${part}`, slot, names, main: main[part], minLevel: row.minLevel, set: row.set });
  add('weapon', 'weapon', { ...row.weapon });
  add('scabbard', 'offhand', { sword: row.scabbard });
  add('orb', 'offhand', { mage: row.orb });
  add('pouch', 'offhand', { gunslinger: row.pouch });
  for (const part of ['helmet', 'necklace', 'armor', 'gloves', 'belt', 'boots', 'ring'] as const) add(part, part, { any: row[part] });
}

/**
 * Level bands of the farm maps in the game (data/zones.ts registers them). Without a map band (the mystery box)
 * a set piece only rolls once a map of its level is in the game (owner 2026-11-24), so no pirate piece before the cove.
 */
let liveBands: readonly (readonly [number, number])[] = [];
export function setDropBands(bands: readonly (readonly [number, number])[]): void {
  liveBands = bands;
}
const setLive = (b: BaseItem): boolean => !b.set || liveBands.some(([lo, hi]) => b.minLevel >= lo && b.minLevel <= hi);

/** The class an item of this kind belongs to: `cls` if the kind has a version for it, else its only class. */
function ownerClass(base: BaseItem, cls: ClassId): ClassId {
  return base.names[cls] ? cls : (Object.keys(base.names)[0] as ClassId);
}

/** Names of every item's picture. Items named per class have one picture per class. */
export const ITEM_ART: string[] = BASES.flatMap((b) =>
  b.names.any ? [`item_${b.id}`] : Object.keys(b.names).map((cls) => `item_${b.id}_${cls}`),
);

/**
 * The picture for an item. An item doesn't record which class it dropped for, but its name does, so
 * everyone sees the same picture for it. An unknown base falls back to the first item of that slot.
 */
export function itemArt(item: Item): string {
  const base = BASES.find((b) => b.id === item.baseId) ?? BASES.find((b) => b.slot === item.slot)!;
  if (base.names.any) return `item_${base.id}`;
  const entries = Object.entries(base.names);
  const cls = entries.find(([, name]) => item.name.endsWith(name!)) ?? entries[0];
  return `item_${base.id}_${cls[0]}`;
}

/**
 * The class an item is made for, or null when every class can wear it (helmets, boots, rings).
 * Items from before `cls` existed are matched by their name, like itemArt does.
 */
export function itemClass(item: Item): ClassId | null {
  if (item.cls) return item.cls;
  const base = BASES.find((b) => b.id === item.baseId);
  if (!base || base.names.any) return null;
  const hit = (Object.entries(base.names) as [ClassId, string][]).find(([, name]) => item.name.endsWith(name));
  return hit ? hit[0] : null;
}

/** The set an item belongs to (from its kind, so saves need nothing new), or null. */
export function itemSet(item: Item): SetId | null {
  return BASES.find((b) => b.id === item.baseId)?.set ?? null;
}

/** The picture of a slot's first item, as this class sees it. */
export function starterArt(worn: EquipSlot, cls: ClassId): string {
  const slot = worn === 'ring2' ? 'ring' : worn;
  const base = BASES.find((b) => b.slot === slot && (b.names.any || b.names[cls]))!;
  return base.names.any ? `item_${base.id}` : `item_${base.id}_${cls}`;
}

const AFFIXES: { stat: StatKey; min: number; max: number; per: number }[] = [
  { stat: 'atk', min: 1, max: 3, per: 0.5 },
  { stat: 'def', min: 1, max: 3, per: 0.4 },
  { stat: 'maxHp', min: 5, max: 15, per: 3 },
  { stat: 'maxMp', min: 4, max: 10, per: 2 },
  { stat: 'crit', min: 1, max: 4, per: 0.1 },
  { stat: 'critDmg', min: 5, max: 15, per: 0.5 },
  { stat: 'atkSpeed', min: 3, max: 8, per: 0.2 },
  { stat: 'moveSpeed', min: 2, max: 6, per: 0.1 },
  { stat: 'hpRegen', min: 0.5, max: 1.5, per: 0.1 },
  { stat: 'mpRegen', min: 0.5, max: 1.5, per: 0.1 },
  // Owner 2026-11-19: grow with item level and rarity like the rest; a legendary Lv40 T1 tops out at 3.0%.
  { stat: 'cdr', min: 0.3, max: 0.6, per: 0.0112 },
  { stat: 'buffDur', min: 0.3, max: 0.6, per: 0.0112 },
  { stat: 'armorPen', min: 0.3, max: 0.6, per: 0.0112 },
  // Owner 2026-12-02: twice the other mods (it only helps damage over time).
  { stat: 'dotRate', min: 0.6, max: 1.2, per: 0.0224 },
];

/**
 * How likely each stat is when an extra line is rolled (drops and the blacksmith's "สุ่มสเตตัส"), relative
 * to the others. Code: 1 each (owner 2026-11-19); the /admin "ปรับสมดุล" tab can change them
 * (src/shared/balance.ts calls setAffixWeights). Missing = 1.
 */
let AFFIX_WEIGHT: Partial<Record<StatKey, number>> = {};
export const affixWeight = (stat: StatKey): number => AFFIX_WEIGHT[stat] ?? 1;
/** Uses these extra-line weights from now on (already checked by src/shared/balance.ts). */
export function setAffixWeights(w: Partial<Record<StatKey, number>>): void {
  AFFIX_WEIGHT = { ...w };
}

/**
 * Each stat's chance (0..1, same order) when one extra line is picked from `pool` by affixWeight. Stats
 * weighted 0 never come up, unless every one in the pool is 0: then all are equally likely.
 */
function affixChances(pool: readonly { stat: StatKey }[]): number[] {
  const w = pool.map((a) => Math.max(0, affixWeight(a.stat)));
  const total = w.reduce((x, y) => x + y, 0);
  return total > 0 ? w.map((x) => x / total) : pool.map(() => 1 / pool.length);
}

/**
 * Whether the blacksmith's "สุ่มสเตตัส" may give an extra line a stat another extra already has, with no limit
 * (owner 2026-12-02, like PoE's Chaos Orb: every extra can end up crit). Off = the extras stay different from each
 * other. Drops never repeat an extra either way. Code: on; the /admin "ปรับสมดุล" tab can change it
 * (src/shared/balance.ts calls setStatRerollDup).
 */
export const CODE_STAT_REROLL_DUP = true;
let REROLL_DUP = CODE_STAT_REROLL_DUP;
export const statRerollDup = (): boolean => REROLL_DUP;
/** Uses this repeat rule from now on. Items that already have repeated extras keep them. */
export function setStatRerollDup(on: boolean): void {
  REROLL_DUP = on;
}

/** Index into `pool` of an extra line picked by affixWeight. */
function pickAffix(pool: readonly { stat: StatKey }[], r: Rng): number {
  const c = affixChances(pool);
  let roll = r();
  for (let i = 0; i < c.length; i++) {
    roll -= c[i];
    if (roll < 0 && c[i] > 0) return i;
  }
  // Rounding left a sliver: the last stat that can come up.
  for (let i = c.length - 1; i >= 0; i--) if (c[i] > 0) return i;
  return 0;
}

/** Extra stats rolled from rarity are this part of the AFFIXES table (owner 2026-11-08: damage stats halved). */
const EXTRA_SCALE: Partial<Record<StatKey, number>> = { atk: 0.5, atkSpeed: 0.5, crit: 0.5, critDmg: 0.5 };

/**
 * A locked line some kinds of item always have, right after their own stats (owner 2026-11-08: weapons get
 * crit, so a legendary weapon has 6 lines like the other slots). It counts as a main line (the stat stone
 * never changes it) but rolls in the AFFIXES range without EXTRA_SCALE.
 */
const LOCKED_LINE: Partial<Record<SlotId, StatKey>> = { weapon: 'crit' };

/**
 * Tier tables. The code defaults are below; the /admin "ปรับสมดุล" tab can change them server-wide
 * (src/shared/balance.ts calls setTierTables), so everything reads the `let`s, never the defaults.
 *
 * Tier widths are parts of a line's whole range (0 = its lowest roll, 100 = its highest), in %, T1 first.
 * Owner 2026-11-07: T1–T3 a quarter each, T4 15%, T5 the bottom 10%.
 */
export const CODE_TIER_WIDTH: readonly number[] = [25, 25, 25, 15, 10];
/** A line's lowest roll is this % of its highest (owner: medium spread, T5 starts at 40% of T1's top). */
export const CODE_RANGE_FLOOR = 40;
/** Chance of tier 1 (best) … tier 5. */
export const CODE_TIER_WEIGHT: readonly number[] = [3, 9, 18, 30, 40];
/** How much likelier bosses make the better tiers (rollTier's `boost`). Their rarity boost stays 1.5 in code. */
export const CODE_BOSS_TIER_BOOST = 1.5;

/** One tier table as given (checked by src/shared/balance.ts): widths in % T1 first adding up to 100, floor in %, chances T1 first, bosses' boost. */
export interface TierTableDef { width: readonly number[]; floor: number; weight: readonly number[]; bossBoost: number }

/** A tier table ready to use. */
interface TierTable {
  weight: readonly number[];
  bossBoost: number;
  /** A line's lowest roll as a part of its highest. */
  floor: number;
  /** Edges between tiers as parts of the range, lowest first (T5 starts at 0, T1 ends at 1). */
  edges: readonly number[];
  /**
   * Where an average roll lands in its range (0 = lowest, 1 = highest). Ranges are placed so that this point
   * is the stat's old average, so items stay as strong as before on average (owner's choice). It always uses
   * the CODE tier chances (owner 2026-11-11): tuning the chances changes new drops only, never the ranges.
   */
  meanPos: number;
  /** '' with the code's widths and floor; otherwise names them, so saved items know their labels are out of date. */
  key: string;
}

/** Tier edges from widths in % (T1 first): lowest first, the top edge exactly 1. */
function edgesOf(width: readonly number[]): number[] {
  const out = [0];
  let sum = 0;
  for (let i = width.length - 1; i > 0; i--) out.push((sum += width[i]) / 100);
  out.push(1);
  return out;
}

function tableOf(d: TierTableDef): TierTable {
  const edges = edgesOf(d.width);
  // Tier i (T1 = 0) spans edges 4 - i … 5 - i.
  const meanPos = CODE_TIER_WEIGHT.reduce((s, w, i) => s + w * (edges[4 - i] + edges[5 - i]) / 2, 0)
    / CODE_TIER_WEIGHT.reduce((a, b) => a + b, 0);
  const same = d.floor === CODE_RANGE_FLOOR && d.width.every((w, i) => w === CODE_TIER_WIDTH[i]);
  return { weight: [...d.weight], bossBoost: d.bossBoost, floor: d.floor / 100, edges, meanPos, key: same ? '' : `${d.width.join(',')}|${d.floor}` };
}

/**
 * Item-level bands a tier table can differ in (owner 2026-11-11: fixed, one per farm map; 2026-11-19: on to
 * Lv 80 for floor 2). An item uses the band of its own level. The /admin monster and EXP multipliers use them too.
 */
export const TIER_BANDS = ['1-10', '11-20', '21-30', '31-40', '41-50', '51-60', '61-70', '71-80'] as const;
export type TierBand = (typeof TIER_BANDS)[number];
export const TIER_BAND_NAME: Record<TierBand, string> = {
  '1-10': 'Lv1–10', '11-20': 'Lv11–20', '21-30': 'Lv21–30', '31-40': 'Lv31–40',
  '41-50': 'Lv41–50', '51-60': 'Lv51–60', '61-70': 'Lv61–70', '71-80': 'Lv71–80',
};
/** The band (index into TIER_BANDS) of an item level; below 1 counts as the first, above 80 as the last. */
export const tierBandOf = (level: number): number => Math.min(TIER_BANDS.length - 1, Math.max(0, Math.floor((level - 1) / 10)));

/** Which table a stat at a band uses, filled in whole (src/shared/balance.ts); `stat` null = the band's table for stats without their own. */
export type TierResolver = (stat: StatKey | null, band: number) => TierTableDef;

const CODE_TABLE: TierTableDef = { width: CODE_TIER_WIDTH, floor: CODE_RANGE_FLOOR, weight: CODE_TIER_WEIGHT, bossBoost: CODE_BOSS_TIER_BOOST };
/** Per band: the table of stats without their own (central, or the band's own). */
let BAND: TierTable[] = [];
/** Per stat, per band: the table it uses (owner 2026-11-11: a stat × level band can each have its own; none in code). */
let TABLE: Record<StatKey, TierTable[]> = {} as Record<StatKey, TierTable[]>;
const tableFor = (stat: StatKey, level: number): TierTable => TABLE[stat][tierBandOf(level)];

/**
 * Uses these tier tables from now on (already checked by src/shared/balance.ts): `resolve` gives the whole
 * table of every stat (and of stats without their own) at every level band. No resolver = the code's tables.
 */
export function setTierTables(resolve: TierResolver = () => CODE_TABLE): void {
  BAND = TIER_BANDS.map((_, b) => tableOf(resolve(null, b)));
  TABLE = {} as Record<StatKey, TierTable[]>;
  for (const k of STAT_KEYS) TABLE[k] = TIER_BANDS.map((_, b) => tableOf(resolve(k, b)));
}
setTierTables();

/** Lines' min–max follow the current tier tables. Older items are upgraded on load (upgradeItem). */
export const TIER_VERSION = 3;

/**
 * The key naming the tuned widths/floor an item's lines follow: its level band's table ('' = the code's,
 * same form as before stats and bands had their own), plus `;stat=key` for each stat on the item whose own
 * table labels differently. Untuned servers give '' so they never touch old saves, and tuning one stat's
 * (or band's) table only marks the items it applies to.
 */
function itemTierKey(item: Item): string {
  const band = tierBandOf(item.level);
  let key = BAND[band].key;
  const stats = new Set(item.lines?.map((l) => l.stat));
  for (const k of STAT_KEYS) {
    const own = TABLE[k][band];
    if (stats.has(k) && own.key !== BAND[band].key) key += `;${k}=${own.key}`;
  }
  // Lines with the crit T1 top are measured with today's numbers (owner 2026-11-30): name them when tuned.
  if (CRIT_KEY && item.lines?.some((l) => l.cv)) key += `;cv=${CRIT_KEY}`;
  return key;
}

/** Marks an item's lines as following the current tier tables: TIER_VERSION, plus `tierK` (itemTierKey, left out when ''). */
export function stampTier(item: Item): void {
  item.tierV = TIER_VERSION;
  const key = itemTierKey(item);
  if (key) item.tierK = key;
  else delete item.tierK;
  stampMult(item);
  stampMoveGrowth(item);
  const t1 = itemT1Key(item);
  if (t1) item.t1K = t1;
  else delete item.t1K;
}

// ------------------------------------------------------------ move speed main line: its own growth per level

/** How fast every main stat grows per item level: ×(1 + (level − 1) × this). */
const MAIN_GROWTH = 0.12;
/**
 * Per-level growth of the boots' move speed main line (owner 2026-11-26: legendary T1 about 10 at Lv1, 30 at Lv40,
 * 50 at Lv80, where 0.12 like the other main stats gave up to 424). The /admin "ปรับสมดุล" tab can change it.
 */
export const CODE_MOVE_GROWTH = 0.003;
let MOVE_GROWTH = CODE_MOVE_GROWTH;
/** Item kinds whose own (main) stats include move speed: the boots. */
const MOVE_BASES: ReadonlySet<string> = new Set(BASES.filter((b) => b.main.moveSpeed !== undefined).map((b) => b.id));
const mainGrowth = (stat: StatKey): number => (stat === 'moveSpeed' ? MOVE_GROWTH : MAIN_GROWTH);

/** Uses this move speed main-line growth from now on (already checked by src/shared/balance.ts). */
export function setMoveGrowth(g: number): void {
  MOVE_GROWTH = g;
}

/**
 * Marks a boots item as rolled with the current move speed growth (`mvG`); other kinds carry none, and neither do items
 * under the T1 table (it has its own move speed numbers; switching it off again stamps `mvG` as the item converts back).
 */
function stampMoveGrowth(item: Item): void {
  if (MOVE_BASES.has(item.baseId) && !T1.on) item.mvG = MOVE_GROWTH;
  else delete item.mvG;
}

/** Whether a boots item's move speed main line was made with another growth than today's (missing `mvG` = 0.12). Never under the T1 table. */
const moveStale = (it: Item): boolean => !T1.on && MOVE_BASES.has(it.baseId) && (it.mvG ?? MAIN_GROWTH) !== MOVE_GROWTH;

/**
 * Brings a boots item's move speed main line (the first moveSpeed line, see rowKinds) from the growth it was made with
 * to today's, at its item level: value × (1 + (L−1)·new) ÷ (1 + (L−1)·old), once (it is stamped after). Extra lines
 * keep their values. Items from before lines existed keep theirs (the character's move cap still holds them).
 */
function scaleMoveGrowth(it: Item): void {
  if (!moveStale(it)) return;
  const from = it.mvG ?? MAIN_GROWTH;
  const lv = Math.max(0, it.level - 1);
  const ratio = (1 + lv * MOVE_GROWTH) / (1 + lv * from);
  const base = BASES.find((b) => b.id === it.baseId);
  const kinds = base && it.lines ? rowKinds(base, it.lines) : [];
  const at = it.lines?.findIndex((l, i) => l.stat === 'moveSpeed' && kinds[i] === 'main') ?? -1;
  if (it.lines && at >= 0) {
    it.lines = it.lines.map((l, i) => (i === at ? { ...l, value: fmt(l.stat, l.value * ratio) } : l));
    it.stats = sumLines(it.lines);
  }
  it.mvG = MOVE_GROWTH;
}

/**
 * Item stat multipliers (owner 2026-11-11, the /admin "ปรับสมดุล" tab, owner only): one per stat, on every
 * line of that stat (main, locked and extra), at every level and tier. New rolls use them through the line's
 * whole range, and items rolled under other multipliers are scaled to them by upgradeItem (see `mulK`).
 * Missing = ×1. Set by src/shared/balance.ts.
 */
let STAT_MULT: Partial<Record<StatKey, number>> = {};
/** The multipliers' key (`mulK`): '' when all are ×1. */
let MUL_KEY = '';
export const itemStatMult = (stat: StatKey): number => STAT_MULT[stat] ?? 1;

/** A multipliers key: `stat=mult` for each stat not ×1, in STAT_KEYS order, joined with ';' ('' = none). */
export function multKey(m: Partial<Record<StatKey, number>>): string {
  return STAT_KEYS.filter((k) => (m[k] ?? 1) !== 1).map((k) => `${k}=${m[k]}`).join(';');
}

/** The multipliers a key names (unknown or bad entries count as ×1). */
function parseMultKey(key: string | undefined): Partial<Record<StatKey, number>> {
  const out: Partial<Record<StatKey, number>> = {};
  for (const part of (key ?? '').split(';')) {
    const [k, v] = part.split('=');
    const n = Number(v);
    if ((STAT_KEYS as readonly string[]).includes(k) && Number.isFinite(n) && n > 0) out[k as StatKey] = n;
  }
  return out;
}

/** Uses these item stat multipliers from now on (already checked by src/shared/balance.ts). */
export function setItemStatMult(m: Partial<Record<StatKey, number>>): void {
  STAT_MULT = {};
  for (const k of STAT_KEYS) if ((m[k] ?? 1) !== 1) STAT_MULT[k] = m[k];
  MUL_KEY = multKey(STAT_MULT);
}

/** Marks an item's values as following the current multipliers (`mulK`, left out when all are ×1). */
function stampMult(item: Item): void {
  if (MUL_KEY) item.mulK = MUL_KEY;
  else delete item.mulK;
}

/**
 * Scales an item's values from the multipliers it was made under (its `mulK`) to the current ones, rounded
 * like the stat is stored, then stamps it. Each stat is scaled by current ÷ applied, so doing it again
 * changes nothing. Items with lines scale their lines (the caller sums them); older items their stats.
 */
function scaleToMult(it: Item): void {
  if ((it.mulK ?? '') === MUL_KEY) return;
  const applied = parseMultKey(it.mulK);
  const ratio = (k: StatKey) => itemStatMult(k) / (applied[k] ?? 1);
  if (it.lines?.length) {
    it.lines = it.lines.map((l) => (ratio(l.stat) === 1 ? l : { ...l, value: fmt(l.stat, l.value * ratio(l.stat)) }));
    it.stats = sumLines(it.lines);
  } else if (it.stats) {
    for (const k of Object.keys(it.stats) as StatKey[]) {
      const v = it.stats[k];
      if (typeof v === 'number' && ratio(k) !== 1) it.stats[k] = fmt(k, v * ratio(k));
    }
  }
  stampMult(it);
}

// ------------------------------------------------------------ crit lines: a fixed T1 top (owner 2026-11-30)

/** The crit T1 top rules in use (critRangeTuning.ts). Set by src/shared/balance.ts. */
let CRIT: CritRangeConfig = codeCritRange();
/** critRangeKey of CRIT ('' = the code's numbers). */
let CRIT_KEY = '';

/** Uses these crit rules from now on (already checked by src/shared/balance.ts). */
export function setCritRange(c: CritRangeConfig): void {
  CRIT = { ...c, rarity: [...c.rarity], lv: [...c.lv], pct: [...c.pct] };
  CRIT_KEY = critRangeKey(CRIT);
}

/** Whether new crit lines roll with the crit T1 top (its switch, and only while the whole T1 table is off: it has crit rows of its own). */
export const critCapOn = (): boolean => CRIT.on && !T1.on;

// ------------------------------------------------------------ the T1 table of every stat (owner 2026-11-30)

/** The T1 table in use (statT1Tuning.ts). Set by src/shared/balance.ts. */
let T1: StatT1Config = codeStatT1();
/** Whether every number of T1 is the code's (the item key is then just '1'). */
let T1_CODE = true;

/** Uses this T1 table from now on (already checked by src/shared/balance.ts). */
export function setStatT1(c: StatT1Config): void {
  T1 = structuredClone(c);
  const t = statT1Tuning(T1);
  T1_CODE = !t || (t.rarity === undefined && t.cells === undefined);
}

/** Whether item lines follow the T1 table (its switch). */
export const statT1On = (): boolean => T1.on;

/** The T1 table an item kind's own lines use: its slot, the off-hand by class (scabbard / orb / ammo pouch). */
function t1GroupOf(base: BaseItem): Exclude<T1Group, 'extra'> {
  if (base.slot !== 'offhand') return base.slot;
  return base.names.sword ? 'scabbard' : base.names.mage ? 'orb' : 'pouch';
}

/** The table and row of a line of this kind ('extra' for extras; a stat the slot's table lacks uses the extra row). */
function t1Cell(base: BaseItem, stat: StatKey, kind: RowKind): { g: T1Group; row: T1Row } {
  if (kind === 'extra') return { g: 'extra', row: stat };
  const g = t1GroupOf(base);
  const row: T1Row = kind === 'locked' && stat === 'crit' ? 'lockedCrit' : stat;
  return T1.table[g][row] ? { g, row } : { g: 'extra', row: stat };
}

/** A line's whole-range top under the T1 table: the cell of its level band × the rarity's %, before the item stat multiplier. */
function t1Top(base: BaseItem, rarity: Rarity, level: number, stat: StatKey, kind: RowKind): number {
  const { g, row } = t1Cell(base, stat, kind);
  const band = Math.min(T1_BANDS - 1, tierBandOf(level));
  return T1.table[g][row]![band] * (T1.rarity[RARITIES.indexOf(rarity)] / 100);
}

/**
 * The T1 table an item's lines follow (`t1K`): '' while it is off (or the item has no lines / unknown kind), else '1'
 * plus each number its own lines use that differs from the code (`;r=%` for its rarity, `;group.row.band=value`), so
 * changing one cell only touches the items that use it.
 */
function itemT1Key(item: Item): string {
  if (!T1.on || !item.lines?.length) return '';
  if (T1_CODE) return '1';
  const base = BASES.find((b) => b.id === item.baseId);
  if (!base) return '';
  const ri = RARITIES.indexOf(item.rarity);
  let key = '1';
  if (T1.rarity[ri] !== CODE_T1_RARITY[ri]) key += `;r=${T1.rarity[ri]}`;
  const band = Math.min(T1_BANDS - 1, tierBandOf(item.level));
  const kinds = rowKinds(base, item.lines);
  const seen = new Set<string>();
  item.lines.forEach((l, i) => {
    const { g, row } = t1Cell(base, l.stat, kinds[i]);
    const id = `${g}.${row}.${band}`;
    const v = T1.table[g][row]![band];
    if (!seen.has(id) && v !== CODE_T1[g][row]![band]) key += `;${id}=${v}`;
    seen.add(id);
  });
  return key;
}

/**
 * A line's value moved from its tier's old range (`from`, as the line stored it) to the same tier's new range `to`:
 * the same place in the range (0 = its lowest, 1 = its highest; a one-value range counts as the middle), rounded and
 * kept inside. Values above or below the old range (admin-made) are scaled by the change of that end instead.
 */
function moveInRange(stat: StatKey, v: number, from: { min: number; max: number }, to: TierRange): number {
  if (v > from.max + 1e-9 && from.max > 0) return fmt(stat, v * (to.max / from.max));
  if (v < from.min - 1e-9 && from.min > 0) return fmt(stat, v * (to.min / from.min));
  const pos = from.max > from.min ? (v - from.min) / (from.max - from.min) : 0.5;
  const step = statStep(stat);
  const at = Math.round((to.min + pos * (to.max - to.min)) / step) * step;
  return fmt(stat, Math.min(to.max, Math.max(to.min, at)));
}

/**
 * Brings an item's lines to the T1 table in use (or back to the old formula when it is off), in place: each line keeps
 * its tier and its place in that tier's range (owner 2026-11-30), so no roll gets better or worse than it was. Lines
 * whose tier range did not change keep their value exactly. Covers the item stat multipliers and the boots' move speed
 * growth too (the new ranges already use today's), then stamps the item.
 */
function convertT1(it: Item): void {
  const lines = it.lines!;
  const cap = critCapOn();
  const ranges = rowRanges(it.baseId, it.rarity, it.level, lines, lines.map(() => cap));
  if (!ranges) return;
  it.lines = lines.map((l, i) => {
    const r = ranges[i];
    const known = Number.isFinite(l.min) && Number.isFinite(l.max) && l.tier >= 1 && l.tier <= 5;
    if (!known) {
      const t = tierOf(l.stat, it.level, l.value, r.lo, r.hi);
      return withMark(marked({ stat: l.stat, value: l.value, tier: t.tier, min: t.min, max: t.max }, cap), l);
    }
    const to = tierRanges(l.stat, it.level, r.lo, r.hi)[l.tier - 1];
    const value = to.min === l.min && to.max === l.max ? l.value : moveInRange(l.stat, l.value, l, to);
    return withMark(marked({ stat: l.stat, value, tier: l.tier, min: to.min, max: to.max }, cap), l);
  });
  it.stats = sumLines(it.lines);
  stampTier(it);
}

/** Each line of an item: rolled with the crit T1 top (`cv`). */
export const lineCapped = (item: Item): boolean[] => (item.lines ?? []).map((l) => !!l.cv);

/**
 * T1's top of a capped crit line, before the item stat multiplier: the main or extra top × the rarity's % × the level
 * step's %. It doesn't grow past the last step (Lv31+ in code: Lv80 = Lv31).
 */
function critTop(extra: boolean, rarity: Rarity, level: number): number {
  return (extra ? CRIT.extra : CRIT.main) * (CRIT.rarity[RARITIES.indexOf(rarity)] / 100) * (critLevelPct(CRIT, level) / 100);
}

/** A line as rolled: crit lines rolled with the T1 top get `cv`. */
/** `line` with the main-row marker (`k`, set by "สุ่มค่าหลัก") of the line it replaces, so a rebuilt line keeps its row kind. */
function withMark(line: StatLine, from: { k?: RowMark }): StatLine {
  if (from.k) line.k = from.k;
  else delete line.k;
  return line;
}

function marked(line: StatLine, capped: boolean): StatLine {
  if (line.stat === 'crit' && capped) line.cv = 1;
  else delete line.cv;
  return line;
}

/** A line's whole range (lo = lowest roll, hi = highest) whose average roll (the table's meanPos) is `mean`. */
function rangeAround(stat: StatKey, level: number, mean: number): [number, number] {
  const t = tableFor(stat, level);
  const hi = mean / (t.floor + t.meanPos * (1 - t.floor));
  return [t.floor * hi, hi];
}

/** Chance of T1 … T5 (adding up to 1) for this stat on an item of this level, from a boss (`boss`) or not. */
export function tierChances(stat: StatKey, level: number, boss = false): number[] {
  const t = tableFor(stat, level);
  const boost = boss ? t.bossBoost : 0;
  const w = t.weight.map((x, i) => x * (1 + boost * (t.weight.length - 1 - i)));
  const total = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / total);
}

/** A tier for this stat at this item level from its table; `boss` makes the better tiers likelier by the table's boss boost. */
export function rollTier(stat: StatKey, level: number, r: Rng, boss = false): StatTier {
  const c = tierChances(stat, level, boss);
  let roll = r();
  for (let i = 0; i < c.length; i++) {
    roll -= c[i];
    if (roll <= 0) return (i + 1) as StatTier;
  }
  return 5;
}

/** Stats stored with one decimal (regen and the % stats); the rest are whole numbers. */
const DECIMAL: ReadonlySet<StatKey> = new Set<StatKey>(['hpRegen', 'mpRegen', 'crit', 'critDmg', 'atkSpeed', 'moveSpeed', 'cdr', 'buffDur', 'armorPen', 'dotRate']);

/** The smallest step a stat's value moves in (0.1 for decimal stats, else 1). */
export const statStep = (k: StatKey): number => (DECIMAL.has(k) ? 0.1 : 1);

/** One tier's range in stored values (both ends included). */
export interface TierRange { tier: StatTier; min: number; max: number }

/**
 * The five tier ranges of a line whose whole range is lo–hi, T1 first, as stored values: next to each
 * other with no gap or overlap, each at least one step wide (small numbers push the higher tiers up).
 */
export function tierRanges(stat: StatKey, level: number, lo: number, hi: number): TierRange[] {
  const step = statStep(stat);
  const units = (v: number) => Math.round(v / step);
  const value = (u: number) => (step === 1 ? u : u / 10);
  const edges = tableFor(stat, level).edges;
  const out: TierRange[] = [];
  let from = Math.max(1, units(lo));
  for (let i = 0; i < 5; i++) {
    const to = Math.max(from, units(lo + edges[i + 1] * (hi - lo)));
    out.unshift({ tier: (5 - i) as StatTier, min: value(from), max: value(to) });
    from = to + 1;
  }
  return out;
}

/** The tier range a value falls in: above T1 counts as T1, below T5 as T5. */
export function tierOf(stat: StatKey, level: number, value: number, lo: number, hi: number): TierRange {
  const t = tierRanges(stat, level, lo, hi);
  return t.find((x) => value >= x.min - 1e-9) ?? t[4];
}

/** A value inside a tier range, any step equally likely. */
function rollIn(stat: StatKey, t: TierRange, r: Rng): number {
  const step = statStep(stat);
  const n = Math.round((t.max - t.min) / step);
  return fmt(stat, t.min + Math.min(n, Math.floor(r() * (n + 1))) * step);
}

/** A line of this tier: its value inside the tier's range, which the line keeps as min–max. */
function lineOfTier(stat: StatKey, level: number, tier: StatTier, lo: number, hi: number, r: Rng): StatLine {
  const t = tierRanges(stat, level, lo, hi)[tier - 1];
  return { stat, value: rollIn(stat, t, r), tier, min: t.min, max: t.max };
}

/** Rolls one stat in lo–hi on an item of this level: first its tier (from a boss: `boss`), then a value inside that tier's range. */
function rollLine(stat: StatKey, level: number, lo: number, hi: number, r: Rng, boss = false): StatLine {
  return lineOfTier(stat, level, rollTier(stat, level, r, boss), lo, hi, r);
}

/** How often each grade drops (common → legendary); server code reuses it to roll between allowed grades. */
export const RARITY_WEIGHT: readonly number[] = [62, 24, 10, 3.4, 0.6];
const RARITY_MULT: Record<Rarity, number> = { common: 1, uncommon: 1.15, rare: 1.3, epic: 1.5, legendary: 1.8 };
const AFFIX_COUNT: Record<Rarity, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };
const PREFIX: Partial<Record<Rarity, string[]>> = {
  epic: ['Verdant', 'Wild', 'Sylvan'],
  legendary: ['Emerald', 'Primordial', 'Cosmic'],
};

let uidCounter = 0;
export function newUid(): string {
  return Date.now().toString(36) + (uidCounter++).toString(36) + Math.floor(Math.random() * 1e6).toString(36);
}

function fmt(stat: StatKey, v: number): number {
  if (DECIMAL.has(stat)) return Math.round(v * 10) / 10;
  return Math.max(1, Math.round(v));
}

/** boost > 0 shifts weight toward higher rarities (bosses use ~1.5). */
export function rollRarity(r: Rng, boost = 0): Rarity {
  const w = RARITY_WEIGHT.map((x, i) => x * (1 + boost * i));
  let roll = r() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) {
    roll -= w[i];
    if (roll <= 0) return RARITIES[i];
  }
  return 'common';
}

function build(base: BaseItem, rarity: Rarity, level: number, cls: ClassId, r: Rng, boost = 0): Item {
  // `boost` is the rarity boost (bosses 1.5); boosted drops roll their tiers with each stat's tuned boss tier boost.
  const tierBoost = boost > 0;
  const cap = critCapOn();
  const lines: StatLine[] = [];
  // Main stats first (the kind's own stats), then the extras, each picked once.
  for (const k of Object.keys(base.main) as StatKey[]) lines.push(marked(rollLine(k, level, ...rowRange(base, rarity, level, k, 'main', cap), r, tierBoost), cap));
  const locked = LOCKED_LINE[base.slot];
  if (locked) lines.push(marked(rollLine(locked, level, ...rowRange(base, rarity, level, locked, 'locked', cap), r, tierBoost), cap));
  let n = AFFIX_COUNT[rarity] + (base.slot === 'ring' ? 1 : 0);
  const pool = [...AFFIXES];
  while (n-- > 0 && pool.length) {
    const a = pool.splice(pickAffix(pool, r), 1)[0];
    lines.push(marked(rollLine(a.stat, level, ...rowRange(base, rarity, level, a.stat, 'extra', cap), r, tierBoost), cap));
  }
  const stats = sumLines(lines);
  const owner = ownerClass(base, cls);
  let name = base.names.any ?? base.names[owner] ?? base.id;
  const pre = PREFIX[rarity];
  if (pre) name = `${pick(r, pre)} ${name}`;
  const value = Math.round((5 + level * 3) * (1 + RARITIES.indexOf(rarity) * 1.5));
  const item: Item = { uid: newUid(), baseId: base.id, name, slot: base.slot, rarity, level, stats, value, lines };
  stampTier(item);
  if (!base.names.any) item.cls = owner;
  return item;
}

/**
 * A drop. `band` is the map's level range (its `levels`): only the kinds made for that map drop there
 * (frost weapons in the snow, fire weapons on the volcano), whatever their minLevel inside it, so a
 * level-40 monster never drops a level-1 Flintlock. Without a band, or when no kind fits it, any kind
 * up to the level can drop.
 */
export function rollItem(r: Rng, level: number, cls: ClassId, boost = 0, band?: readonly [number, number], rarity?: Rarity): Item {
  const forClass = BASES.filter((b) => b.names.any || b.names[cls]);
  const ofMap = band ? forClass.filter((b) => b.minLevel >= band[0] && b.minLevel <= band[1]) : [];
  const candidates = ofMap.length ? ofMap : forClass.filter((b) => b.minLevel <= level + 1 && setLive(b));
  return build(pick(r, candidates), rarity ?? rollRarity(r, boost), level, cls, r, boost);
}

export function starterWeapon(cls: ClassId): Item {
  return build(BASES[0], 'common', 1, cls, Math.random);
}

/** Every item kind, for the admin page's spawn form. */
export const ITEM_BASES: readonly Readonly<BaseItem>[] = BASES;

/**
 * A new item of one kind and rarity, rolled the same way as a drop (admin spawn). Null for an unknown
 * kind. The caller checks rarity and level.
 */
export function makeItem(baseId: string, rarity: Rarity, level: number, cls: ClassId, r: Rng = Math.random): Item | null {
  const base = BASES.find((b) => b.id === baseId);
  return base ? build(base, rarity, level, cls, r) : null;
}

// ------------------------------------------------------------ admin: items with chosen stats

/**
 * The normal range of one stat row on an item of this kind, rarity and level, as a drop would roll it
 * (before rounding). `main`: the item kind's own stat (a weapon's ATK…); `locked`: its LOCKED_LINE;
 * `extra`: a stat from rarity.
 */
export type RowKind = 'main' | 'locked' | 'extra';
function rowRange(base: BaseItem, rarity: Rarity, level: number, stat: StatKey, kind: RowKind, capped: boolean): [number, number] {
  // The T1 table (owner 2026-11-30): the top is the band's cell × rarity % × the item stat multiplier, the bottom the
  // tier table's floor of it. Every kind of a slot shares its numbers; `capped` (the old crit rules) doesn't apply.
  if (T1.on) {
    const hi = t1Top(base, rarity, level, stat, kind) * itemStatMult(stat);
    return [tableFor(stat, level).floor * hi, hi];
  }
  // Crit with the T1 top (owner 2026-11-30): the top is fixed per kind/rarity/level step, the bottom the table's floor
  // of it; the item stat multiplier still scales it (like every stat, see `mulK`). Rarity and EXTRA_SCALE are in the top.
  if (stat === 'crit' && capped) {
    const hi = critTop(kind === 'extra', rarity, level) * itemStatMult(stat);
    return [tableFor(stat, level).floor * hi, hi];
  }
  return rangeAround(stat, level, rowMean(base, rarity, level, stat, kind, false));
}
/** The average roll of one stat row (what rowRange is built around; capped crit: the average of its T1-top range). */
function rowMean(base: BaseItem, rarity: Rarity, level: number, stat: StatKey, kind: RowKind, capped: boolean): number {
  if (T1.on) {
    const t = tableFor(stat, level);
    return t1Top(base, rarity, level, stat, kind) * itemStatMult(stat) * (t.floor + t.meanPos * (1 - t.floor));
  }
  if (stat === 'crit' && capped) {
    const t = tableFor(stat, level);
    return critTop(kind === 'extra', rarity, level) * itemStatMult(stat) * (t.floor + t.meanPos * (1 - t.floor));
  }
  // The item stat multiplier scales the whole range, so every tier moves with it.
  const rm = RARITY_MULT[rarity] * itemStatMult(stat);
  if (kind === 'main' && base.main[stat] !== undefined) return base.main[stat]! * (1 + (level - 1) * mainGrowth(stat)) * rm;
  // A main row "สุ่มค่าหลัก" gave a stat the kind doesn't have (owner 2026-12-05): its table row, like a locked line.
  // Extras average the middle of their table min–max, raised with item level.
  const a = AFFIXES.find((x) => x.stat === stat)!;
  const scale = kind === 'extra' ? EXTRA_SCALE[stat] ?? 1 : 1;
  return ((a.min + a.max) / 2 + a.per * (level - 1)) * rm * scale;
}

/**
 * The average stats of a fresh drop of this kind, rarity and level (not rounded, no enhancement): every main and
 * locked row at its average, plus each extra stat at its average times its chance of being picked (affixWeight).
 * The Power system's reference character wears these (src/shared/power.ts). Null for an unknown kind.
 */
export function expectedItemStats(baseId: string, rarity: Rarity, level: number): Partial<Stats> | null {
  const base = BASES.find((b) => b.id === baseId);
  if (!base) return null;
  const out: Partial<Stats> = {};
  const add = (k: StatKey, v: number) => { out[k] = (out[k] ?? 0) + v; };
  for (const k of Object.keys(base.main) as StatKey[]) add(k, rowMean(base, rarity, level, k, 'main', critCapOn()));
  const locked = LOCKED_LINE[base.slot];
  if (locked) add(locked, rowMean(base, rarity, level, locked, 'locked', critCapOn()));
  const n = AFFIX_COUNT[rarity] + (base.slot === 'ring' ? 1 : 0);
  if (n > 0) {
    const chance = affixChances(AFFIXES);
    AFFIXES.forEach((a, i) => add(a.stat, Math.min(1, n * chance[i]) * rowMean(base, rarity, level, a.stat, 'extra', critCapOn())));
  }
  return out;
}

/**
 * Each row's kind, in order: the first row of each of the kind's own stats is main, then the first row of
 * its LOCKED_LINE stat is locked, every other row is extra. `withLocked = false` gives the rules from
 * before locked lines (TIER_VERSION < 3).
 */
function rowKinds(base: BaseItem, rows: readonly RowIn[], withLocked = true): RowKind[] {
  // An item that went through "สุ่มค่าหลัก" (owner 2026-12-05) has its main rows marked: the marks say it all.
  if (rows.some((r) => typeof r !== 'string' && r.k)) return rows.map((r) => (typeof r === 'string' || !r.k ? 'extra' : r.k === 'l' ? 'locked' : 'main'));
  const seen = new Set<StatKey>();
  let lockedSeen = !withLocked || !LOCKED_LINE[base.slot];
  return rows.map(rowStat).map((stat) => {
    if (stat in base.main && !seen.has(stat)) {
      seen.add(stat);
      return 'main';
    }
    if (!lockedSeen && stat === LOCKED_LINE[base.slot]) {
      lockedSeen = true;
      return 'locked';
    }
    return 'extra';
  });
}

/**
 * Every row an item of this kind can have, for the admin preview: its own stats, its locked line, then
 * every extra stat (kinds as rowKinds gives them, so rowRanges of these stats measures each one right).
 */
export function itemRowKinds(baseId: string): { stat: StatKey; kind: RowKind }[] | null {
  const base = BASES.find((b) => b.id === baseId);
  if (!base) return null;
  const locked = LOCKED_LINE[base.slot];
  const stats = [...(Object.keys(base.main) as StatKey[]), ...(locked ? [locked] : []), ...AFFIXES.map((a) => a.stat)];
  const kinds = rowKinds(base, stats);
  return stats.map((stat, i) => ({ stat, kind: kinds[i] }));
}

/**
 * A row's kind marker (`StatLine.k`, owner 2026-12-05): m = main, l = the slot's locked line. Only items that went
 * through "สุ่มค่าหลัก" carry them (then on every main row, and no mark = extra); others are read by stat (rowKinds).
 */
export type RowMark = 'm' | 'l';
/** A row given to rowRanges: a stat, or a line with its marker (an item's own lines). */
export type RowIn = StatKey | { stat: StatKey; k?: RowMark };
const rowStat = (r: RowIn): StatKey => (typeof r === 'string' ? r : r.stat);

/** Item stats: the total of its lines. */
function sumLines(lines: StatLine[]): Partial<Stats> {
  const stats: Partial<Stats> = {};
  for (const l of lines) stats[l.stat] = fmt(l.stat, (stats[l.stat] ?? 0) + l.value);
  return stats;
}

/** One row of a chosen-stats item with the whole range it is measured against (lo–hi before rounding, min–max as stored). */
export interface RowRange { stat: StatKey; main: boolean; level: number; lo: number; hi: number; min: number; max: number }

/**
 * The normal ranges of a list of rows, in order (see rowKinds). Locked lines count as main: the stat
 * stone never changes them. Null for an unknown kind. `capped`: crit rows measured with the crit T1 top, one for
 * all or per row (an item's own lines: lineCapped); default = how a crit line rolls now (the switch).
 */
export function rowRanges(baseId: string, rarity: Rarity, level: number, rows: readonly RowIn[], capped: boolean | readonly boolean[] = critCapOn()): RowRange[] | null {
  const base = BASES.find((b) => b.id === baseId);
  if (!base) return null;
  const kinds = rowKinds(base, rows);
  return rows.map(rowStat).map((stat, i) => {
    const main = kinds[i] !== 'extra';
    const [lo, hi] = rowRange(base, rarity, level, stat, kinds[i], typeof capped === 'boolean' ? capped : !!capped[i]);
    const t = tierRanges(stat, level, lo, hi);
    return { stat, main, level, lo, hi, min: t[4].min, max: t[0].max };
  });
}

/** A stat value as items store it (one decimal for regen and % stats, whole numbers of at least 1 for the rest). */
export const roundStat = fmt;

/** The names an item of this kind and rarity can get (the rarity's prefixes, if any). */
export function itemNames(baseId: string, rarity: Rarity, cls: ClassId): string[] {
  const base = BASES.find((b) => b.id === baseId);
  if (!base) return [];
  const name = base.names.any ?? base.names[ownerClass(base, cls)] ?? base.id;
  const pre = PREFIX[rarity];
  return pre ? pre.map((p) => `${p} ${name}`) : [name];
}

// ------------------------------------------------------------ tiers on saved items, rerolls

/** Each line's whole range on this item, in order (null: no lines, or an unknown kind). See rowRanges. */
export function lineRanges(item: Item): RowRange[] | null {
  if (!item.lines?.length) return null;
  return rowRanges(item.baseId, item.rarity, item.level, item.lines, lineCapped(item));
}

/** A string's 32-bit hash, to seed rolls that must come out the same every time (FNV-1a). */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * Brings an item's lines to the current tier tables (TIER_VERSION), in place: each line gets the tier its
 * value falls in now and that tier's range. Items saved before TIER_VERSION 3 also get the 2026-11-08
 * balance: extra lines of the EXTRA_SCALE stats are scaled down, and weapons get their locked crit line,
 * rolled from the item's uid so every load (and every market read) gives the same value. Items from before
 * tiers (no lines) and unknown kinds are left alone. Returns the same item.
 */
export function upgradeItem<T>(item: T): T {
  const it = item as unknown as Item;
  if (!it || typeof it !== 'object' || !('baseId' in it)) return item;
  // Card sockets (cardSockets.ts): a bad count or unknown card ids from an old or edited save are cleaned every load.
  cleanSockets(it);
  const t1Stale = (it.t1K ?? '') !== itemT1Key(it);
  if (it.tierV === TIER_VERSION && (it.tierK ?? '') === itemTierKey(it) && (it.mulK ?? '') === MUL_KEY && !moveStale(it) && !t1Stale) return item;
  const base = BASES.find((b) => b.id === it.baseId);
  if (!base) return item;
  // The T1 table switched on, off or edited (owner 2026-11-30): tiers and places in them kept, values to the new ranges.
  if (t1Stale && it.tierV === TIER_VERSION && it.lines?.length) {
    convertT1(it);
    return item;
  }
  // Values first: from the multipliers the item was made under to today's (before the v3 locked line,
  // which is rolled with today's).
  scaleToMult(it);
  // The boots' move speed main line, from the growth it was made with to today's (owner 2026-11-26).
  scaleMoveGrowth(it);
  if (!it.lines?.length) return item;
  if ((it.tierV ?? 0) < 3) {
    const old = rowKinds(base, it.lines.map((l) => l.stat), false);
    const lines = it.lines.map((l, i) => {
      const scale = old[i] === 'extra' ? EXTRA_SCALE[l.stat] : undefined;
      return scale ? { ...l, value: fmt(l.stat, l.value * scale) } : l;
    });
    const locked = LOCKED_LINE[base.slot];
    if (locked) {
      const at = old.filter((k) => k === 'main').length;
      const r = mulberry32(hash(String(it.uid)));
      // The old formula: items from before 2026-11-08, upgraded the same way on every load.
      lines.splice(at, 0, rollLine(locked, it.level, ...rowRange(base, it.rarity, it.level, locked, 'locked', false), r));
    }
    it.lines = lines;
    it.stats = sumLines(lines);
  }
  const ranges = lineRanges(it)!;
  it.lines = it.lines.map((l, i) => {
    const t = tierOf(l.stat, it.level, l.value, ranges[i].lo, ranges[i].hi);
    return withMark(marked({ stat: l.stat, value: l.value, tier: t.tier, min: t.min, max: t.max }, !!l.cv), l);
  });
  stampTier(it);
  return item;
}

/** Why an item can't be rerolled at the blacksmith, or null when it can. */
export function rerollBlock(item: Item): string | null {
  return lineRanges(item) ? null : 'ไอเทมรุ่นเก่า (ไม่มีข้อมูล tier) สุ่มค่าไม่ได้';
}

/** New stats total after the lines changed. */
function relines(item: Item, lines: StatLine[]): void {
  item.lines = lines;
  item.stats = sumLines(lines);
  stampTier(item);
}

/**
 * Rerolls the value of every line, each staying in its tier (the blacksmith's "สุ่มค่าตัวเลข"). Lines above
 * the normal range (admin-made) count as T1 and come back inside it. False if the item can't be rerolled.
 */
export function rerollValues(item: Item, r: Rng = Math.random, locks: readonly number[] = []): boolean {
  // Every line is a new roll, so crit lines follow today's rules, old ones too (owner 2026-11-30).
  const cap = critCapOn();
  const ranges = item.lines?.length ? rowRanges(item.baseId, item.rarity, item.level, item.lines, cap) : null;
  if (!ranges || !item.lines) return false;
  // Locked lines (stat lock stone, owner 2026-12-02) stay exactly as they are: value, tier and crit marker.
  relines(item, item.lines.map((l, i) => (locks.includes(i) ? { ...l } : withMark(marked(lineOfTier(l.stat, item.level, l.tier, ranges[i].lo, ranges[i].hi, r), cap), l))));
  return true;
}

/** The stats "สุ่มสเตตัส" can give the extra line `at`: all of AFFIXES, or without the other extras' while repeats are off. */
function rerollPool(lines: readonly StatLine[], extras: readonly number[], at: number): typeof AFFIXES {
  if (REROLL_DUP) return AFFIXES;
  const taken = new Set(extras.filter((i) => i !== at).map((i) => lines[i].stat));
  return AFFIXES.filter((a) => !taken.has(a.stat));
}

/**
 * The blacksmith's "สุ่มสเตตัส" (like Path of Exile's Chaos Orb): one random extra line becomes a new stat
 * (see rerollPool) with a new tier and value. The kind's own stats are never touched,
 * unless the item has no extras (commons): then one of them gets a new tier and value instead.
 * Locked lines (stat lock stone, owner 2026-12-02) are never picked; the caller checks one is left (checkLocks).
 * Returns the index of the changed line, or -1 if the item can't be rerolled.
 */
export function rerollStat(item: Item, r: Rng = Math.random, locks: readonly number[] = []): number {
  const ranges = lineRanges(item);
  const base = BASES.find((b) => b.id === item.baseId);
  if (!ranges || !item.lines || !base) return -1;
  const lines = [...item.lines];
  const extras = ranges.map((x, i) => (x.main ? -1 : i)).filter((i) => i >= 0);
  const free = (extras.length ? extras : lines.map((_, i) => i)).filter((i) => !locks.includes(i));
  if (!free.length) return -1;
  let at: number;
  if (extras.length) {
    at = free[Math.floor(r() * free.length)];
    const pool = rerollPool(lines, extras, at);
    const stat = pool[pickAffix(pool, r)].stat;
    // The new line follows today's crit rules; the other lines keep theirs (owner 2026-11-30).
    lines[at] = marked(rollLine(stat, item.level, ...rowRange(base, item.rarity, item.level, stat, 'extra', critCapOn()), r), critCapOn());
  } else {
    at = free[Math.floor(r() * free.length)];
    const own = lineCapped(item);
    own[at] = critCapOn();
    const nr = rowRanges(item.baseId, item.rarity, item.level, lines, own)![at];
    lines[at] = withMark(marked(rollLine(lines[at].stat, item.level, nr.lo, nr.hi, r), critCapOn()), lines[at]);
  }
  relines(item, lines);
  return at;
}

/**
 * How likely each stat is when "สุ่มค่าหลัก" picks a main row's new stat (owner 2026-12-05: every stat of AFFIXES,
 * weight 1 each), apart from the extras' affixWeight. Set from the /admin card "สุ่มค่าหลัก" (mainRerollTuning.ts). Missing = 1.
 */
let MAIN_WEIGHT: Partial<Record<StatKey, number>> = {};
export const mainRerollWeight = (stat: StatKey): number => MAIN_WEIGHT[stat] ?? 1;
/** Uses these main-row weights from now on (already checked by mainRerollTuning.ts). */
export function setMainRerollWeights(w: Partial<Record<StatKey, number>>): void {
  MAIN_WEIGHT = { ...w };
}
/** Each AFFIXES stat's chance (0..1, same order) as a main row's new stat; all equal when every weight is 0. */
function mainChances(): number[] {
  const w = AFFIXES.map((a) => Math.max(0, mainRerollWeight(a.stat)));
  const total = w.reduce((x, y) => x + y, 0);
  return total > 0 ? w.map((x) => x / total) : AFFIXES.map(() => 1 / AFFIXES.length);
}

/** The main rows of an item (its own stats and its locked line), in order; [] when it has none or can't be rerolled. */
export function mainRows(item: Item): number[] {
  const ranges = lineRanges(item);
  return ranges ? ranges.map((x, i) => (x.main ? i : -1)).filter((i) => i >= 0) : [];
}

/**
 * The blacksmith's "สุ่มค่าหลัก" (owner 2026-12-05): one random unlocked main row (the kind's own stats, a weapon's crit
 * line too) becomes a new stat from every stat of AFFIXES by mainRerollWeight, with a new tier and value. Repeats are
 * allowed (the stat it had, another main row's, an extra's). The new line's numbers follow the row it sits on: the slot's
 * main T1 row of that stat when the slot has one, else the extra row (the T1 rule, t1Cell). Every main row gets its
 * kind marker (`k`) so the item still knows which rows are main. Locked lines are never picked; the caller checks one
 * is left (checkLocks). Returns the index of the changed line, or -1 if the item has no main row to change.
 */
export function rerollMain(item: Item, r: Rng = Math.random, locks: readonly number[] = []): number {
  const ranges = lineRanges(item);
  const base = BASES.find((b) => b.id === item.baseId);
  if (!ranges || !item.lines || !base) return -1;
  const kinds = rowKinds(base, item.lines);
  const free = mainRows(item).filter((i) => !locks.includes(i));
  if (!free.length) return -1;
  const at = free[Math.floor(r() * free.length)];
  const c = mainChances();
  let roll = r();
  let pick = c.length - 1;
  for (let i = 0; i < c.length; i++) {
    roll -= c[i];
    if (roll < 0 && c[i] > 0) { pick = i; break; }
  }
  const stat = AFFIXES[pick].stat;
  const lines = item.lines.map((l, i): StatLine => (kinds[i] === 'extra' ? { ...l } : { ...l, k: kinds[i] === 'locked' ? 'l' : 'm' }));
  const cap = critCapOn();
  lines[at] = withMark(marked(rollLine(stat, item.level, ...rowRange(base, item.rarity, item.level, stat, kinds[at], cap), r), cap), lines[at]);
  relines(item, lines);
  return at;
}

/** What "สุ่มค่าหลัก" can give, for the blacksmith's odds table: every stat's chance, and T1 … T5 over all of them. */
export function mainRerollOdds(item?: Item | null): { stats: { stat: StatKey; chance: number }[]; tiers: number[] } {
  const level = item?.level ?? 1;
  const c = mainChances();
  const tiers = [0, 0, 0, 0, 0];
  AFFIXES.forEach((a, i) => tierChances(a.stat, level).forEach((t, j) => (tiers[j] += c[i] * t)));
  return { stats: AFFIXES.map((a, i) => ({ stat: a.stat, chance: c[i] })), tiers };
}

/** What "สุ่มสเตตัส" can give, for the blacksmith's odds table. Chances are 0..1. */
export interface StatRerollOdds {
  /** Every stat an extra line can become, in AFFIXES order (0 = can't on this item). */
  stats: { stat: StatKey; chance: number }[];
  /** Chance of T1 … T5 over every stat it can give (each stat rolls from its own tier table). */
  tiers: number[];
  /** The item has no extras (commons): one of its own lines is rerolled, its kind stays. */
  mainOnly: boolean;
}

/** The odds rerollStat rolls with, exactly: for this item (with these lines locked), or in general (no item, or one that can't be rerolled). */
export function statRerollOdds(item?: Item | null, locks: readonly number[] = []): StatRerollOdds {
  // Tiers follow the item's level band (no item: the first band).
  const level = item?.level ?? 1;
  const ranges = item && lineRanges(item);
  const chance = new Map<StatKey, number>(AFFIXES.map((a) => [a.stat, 0]));
  const add = (s: StatKey, c: number) => chance.set(s, (chance.get(s) ?? 0) + c);
  const lines = item?.lines;
  let mainOnly = false;
  if (!ranges || !lines) {
    affixChances(AFFIXES).forEach((c, i) => add(AFFIXES[i].stat, c));
  } else {
    const extras = ranges.map((x, i) => (x.main ? -1 : i)).filter((i) => i >= 0);
    const free = (extras.length ? extras : lines.map((_, i) => i)).filter((i) => !locks.includes(i));
    if (!extras.length) {
      // Same stat, new tier and value: each unlocked line is equally likely.
      mainOnly = true;
      chance.clear();
      for (const i of free) add(lines[i].stat, 1 / free.length);
    } else {
      for (const at of free) {
        const pool = rerollPool(lines, extras, at);
        affixChances(pool).forEach((c, i) => add(pool[i].stat, c / free.length));
      }
    }
  }
  // Each stat rolls its tier from its own table (owner 2026-11-11): one row of all of them together.
  const tiers = [0, 0, 0, 0, 0];
  for (const [stat, c] of chance) tierChances(stat, level).forEach((t, i) => (tiers[i] += c * t));
  return { stats: [...chance].map(([stat, c]) => ({ stat, chance: c })), tiers, mainOnly };
}
