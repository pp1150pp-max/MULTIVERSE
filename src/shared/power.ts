// Power (owner 2026-11-30, docs/systems/power.md): one number for how strong an item or a character is, and the
// Power a player should have for each farm map and boss. Shared so the browser and the server agree; the numbers are
// the /admin card's (powerTuning.ts).
//
// - Item Power = Σ weight × stat (its stats with the enhancement bonus) + Σ card weight × its cards' effects.
// - Character Power = the same weights on the stats BEFORE the class multipliers (so a sword and a mage with the same
//   gear come out close): class + level + gear + the cards' %, the set bonus and the album, plus the cards' other effects.
//   Temporary buffs (skills, shrines, scrolls) don't count, so the number stays still.
// - Recommended Power = a reference character's: the average of the three classes at the map's level, wearing the
//   average roll of each slot's newest kind at the /admin rarity and +. Farm map: its entry level, the previous map's
//   gear. Boss: the boss's level, its own map's gear. Times √keys in a boss room. Worked out once per balance version.
import { currentBalance, classBalance, monsterMults, type Balance } from './balance';
import { MONSTERS, type MonsterDef } from './data/monsters';
import { CARD_FX, type CardFx } from './data/cards';
import { CLASS_IDS } from './data/classes';
import { bonusPct, effectiveStats } from './data/enhance';
import { ITEM_BASES, expectedItemStats } from './data/items';
import { setBonusStats } from './data/sets';
import { BOSS_ROOMS, NO_BOOST, ZONES, isHub, zoneById, type ZoneDef } from './data/zones';
import { albumBonus } from './cardAlbum';
import { cardFxTotal, socketCards } from './cardSockets';
import { cardDef } from './cardTuning';
import { addInto, emptyStats } from './formulas';
import { SLOTS, STAT_KEYS, type ClassId, type EquipSlot, type Item, type Rarity, type Stats } from './types';
import type { CardId } from './data/cards';
import type { PowerConfig } from './powerTuning';

const cfg = (b: Balance = currentBalance()): PowerConfig => b.power;
/** Whether Power is shown at all (the /admin switch). */
export const powerOn = (): boolean => cfg().on;
/** Whether players see the recommended Power of maps and bosses (the /admin switch, off while fights are collected). */
export const recShown = (): boolean => cfg().on && cfg().showRec;

/** Σ weight × stat. Not rounded. */
export function statPower(s: Partial<Stats>, c: PowerConfig = cfg()): number {
  let p = 0;
  for (const k of STAT_KEYS) p += (s[k] ?? 0) * (c.w[k] ?? 0);
  return p;
}

/** Σ card weight × effect (percent points). Not rounded. */
export function cardFxPower(fx: Partial<Record<CardFx, number>>, c: PowerConfig = cfg()): number {
  let p = 0;
  for (const f of CARD_FX) p += (fx[f] ?? 0) * (c.card[f] ?? 0);
  return p;
}

/** An item's Power: its stats with the enhancement bonus, plus the cards socketed in it. Whole number. */
export function itemPower(item: Item, c: PowerConfig = cfg()): number {
  let p = statPower(effectiveStats(item), c);
  for (const id of socketCards(item)) {
    const d = id && cardDef(id);
    if (d) p += cardFxPower(d.fx, c);
  }
  return Math.round(p);
}

/** Where a character's Power comes from (each part whole; they add up to `total`). */
export interface PowerParts {
  total: number;
  /** Class and level. */
  base: number;
  /** The worn gear's stats (with enhancement). */
  gear: number;
  /** The cards on worn gear: their % on HP/MP/ATK/DEF and their other effects. */
  cards: number;
  /** Item-set bonuses. */
  sets: number;
  /** Completed card-album pages. */
  album: number;
}

export interface PowerInput {
  cls: ClassId;
  level: number;
  equipment: Partial<Record<EquipSlot, Item | null>>;
  album?: readonly CardId[];
}

/**
 * A character's Power, in the same order as Player.recompute builds its stats but without the class multipliers,
 * the regen cuts, the move-speed cap and any buff.
 */
export function characterPower(p: PowerInput, b: Balance = currentBalance()): PowerParts {
  const c = cfg(b);
  const cb = b.classes[p.cls] ?? classBalance(p.cls);
  const s = emptyStats();
  addInto(s, cb.base);
  addInto(s, cb.growth, Math.max(0, p.level - 1));
  const p0 = statPower(s, c);
  const worn = Object.values(p.equipment);
  for (const it of worn) if (it) addInto(s, effectiveStats(it));
  const p1 = statPower(s, c);
  const fx = cardFxTotal(worn);
  const pct = { maxHp: fx.hpPct, maxMp: fx.mpPct, atk: fx.atkPct, def: fx.defPct } as const;
  for (const k of Object.keys(pct) as (keyof typeof pct)[]) s[k] *= 1 + pct[k] / 100;
  const flatFx: Partial<Record<CardFx, number>> = { ...fx, hpPct: 0, mpPct: 0, atkPct: 0, defPct: 0 };
  const p2 = statPower(s, c) + cardFxPower(flatFx, c);
  const set = setBonusStats(p.equipment, b.sets);
  for (const k of Object.keys(pct) as (keyof typeof pct)[]) if (set[k]) set[k] = set[k]! * (1 + pct[k] / 100);
  addInto(s, set);
  const p3 = statPower(s, c) + cardFxPower(flatFx, c);
  const ab = albumBonus([...(p.album ?? [])]);
  s.maxHp *= 1 + ab.hpPct / 100;
  s.maxMp *= 1 + ab.mpPct / 100;
  s.atk *= 1 + ab.atkPct / 100;
  s.def *= 1 + ab.defPct / 100;
  const p4 = statPower(s, c) + cardFxPower(flatFx, c);
  const r = Math.round;
  const parts = { base: r(p0), gear: r(p1) - r(p0), cards: r(p2) - r(p1), sets: r(p3) - r(p2), album: r(p4) - r(p3) };
  return { total: r(p4), ...parts };
}

// ------------------------------------------------------------------ recommended Power

/** The average Power of the three classes at `level`, each slot wearing the newest kind made by `gearLevel`. */
export function referencePower(level: number, gearLevel: number, rarity: Rarity, plus: number, b: Balance = currentBalance()): number {
  const c = cfg(b);
  const mult = 1 + bonusPct(plus) / 100;
  let sum = 0;
  for (const cls of CLASS_IDS) {
    const cb = b.classes[cls];
    const s = emptyStats();
    addInto(s, cb.base);
    addInto(s, cb.growth, Math.max(0, level - 1));
    for (const slot of SLOTS) {
      const base = ITEM_BASES.filter((x) => x.slot === slot && x.minLevel <= gearLevel && (x.names.any || x.names[cls]))
        .reduce<(typeof ITEM_BASES)[number] | null>((best, x) => (!best || x.minLevel > best.minLevel ? x : best), null);
      if (!base) continue;
      const st = expectedItemStats(base.id, rarity, Math.max(1, gearLevel));
      if (st) addInto(s, st, mult * (slot === 'ring' ? 2 : 1));
    }
    sum += statPower(s, c);
  }
  return sum / CLASS_IDS.length;
}

export type PowerKind = 'farm' | 'boss';
export interface Recommended {
  power: number;
  kind: PowerKind;
}

const round10 = (n: number): number => Math.max(10, Math.round(n / 10) * 10);

/** What kind of place a zone is for Power: a farm map (monsters, not a town or room), a boss room, or neither. */
function kindOf(z: ZoneDef): PowerKind | null {
  if (z.roomOf) return z.boss ? 'boss' : null;
  if (isHub(z) || z.safe || !z.spawns.length || z.waves) return null;
  return 'farm';
}

/** A boss's own HP / ATK multipliers: floor 2's boss cards (moveTuning.ts, like Monster.bossMults); ×1 for the others. */
function bossHpAtk(def: MonsterDef, b: Balance): [number, number] {
  const card = BOSS_CARD[def.brain ?? ''];
  return card ? [b.moves[`${card}.hpMult`] ?? 1, b.moves[`${card}.atkMult`] ?? 1] : [1, 1];
}
const BOSS_CARD: Record<string, string> = { cannon_crab: 'crab', pegleg_captain: 'captain', ghost_captain: 'ghost', kraken: 'kraken' };

/**
 * How strong a zone's monsters are, as HP × ATK at their top level (zone boost and /admin multipliers in, keys out): the
 * boss of a boss room; a farm map's kinds averaged (geometric mean). 0 when it has none.
 */
export function monsterStrength(z: ZoneDef, b: Balance = currentBalance()): number {
  const areas = z.boss ? [z.boss] : z.spawns;
  const seen = new Set<string>();
  let logSum = 0;
  let n = 0;
  for (const a of areas) {
    const def = MONSTERS[a.monster];
    if (!def || seen.has(def.id) || def.summonOnly) continue;
    seen.add(def.id);
    const boost = a.boost ?? z.monsterBoost ?? NO_BOOST;
    const boss = def.behavior === 'boss';
    const tough = def.ignoreTough ? 1 : (boost.tough ?? 1) * (boss ? 1 : boost.mobTough ?? 1);
    const sc = 1 + 0.18 * (def.levels[1] - def.levels[0]);
    const [mh, ma] = boss ? bossHpAtk(def, b) : (() => { const m = monsterMults(def, b); return [m.hp, m.atk]; })();
    const hp = def.hp * sc * boost.stats * tough * mh;
    const atk = def.atk * sc * boost.stats * ma;
    if (hp <= 0 || atk <= 0) continue;
    logSum += Math.log(hp * atk);
    n++;
  }
  return n ? Math.exp(logSum / n) : 0;
}

/**
 * Monster strength of each map and boss room the day the recommended Power was set (owner 2026-11-30): when the monsters
 * get stronger or weaker (code or /admin), the recommended Power follows by ⁴√(now / then), the same rule as keys. A map
 * not listed (a custom one) doesn't follow. tests/power.test.ts checks these still match the code's monsters.
 */
export const STRENGTH_BASELINE: Readonly<Record<string, number>> = {
  emerald_forest: 901.941,
  misty_marsh: 24819.5,
  frost_reach: 773040,
  ashen_isle: 10416500,
  shipwreck_beach: 23435300,
  smugglers_cove: 38536000,
  ghost_ship_graveyard: 69951900,
  kraken_maelstrom: 127235000,
  emerald_forest_room: 99372,
  misty_marsh_room: 3129140,
  frost_reach_room: 192780000,
  ashen_isle_room: 1466330000,
  shipwreck_beach_room: 3057600000,
  smugglers_cove_room: 5664400000,
  ghost_ship_graveyard_room: 10320900000,
  kraken_maelstrom_room: 18764600000,
};

/** ⁴√(strength now / strength the day it was set): 1 for a map without a baseline. */
export function strengthFactor(z: ZoneDef, b: Balance = currentBalance()): number {
  const base = STRENGTH_BASELINE[z.id];
  const now = base ? monsterStrength(z, b) : 0;
  return base && now > 0 ? Math.pow(now / base, 0.25) : 1;
}

function compute(z: ZoneDef, b: Balance): Recommended | null {
  const kind = kindOf(z);
  if (!kind || !z.levels) return null;
  const c = cfg(b);
  const [lo, hi] = z.levels;
  const p = kind === 'boss'
    ? referencePower(hi, hi, c.bossRarity, c.bossPlus, b)
    : referencePower(lo, Math.max(1, lo - 1), c.farmRarity, c.farmPlus, b);
  return { power: round10(p * strengthFactor(z, b)), kind };
}

// The table, worked out once per balance version (applyBalance makes a new Balance object) and per zone object
// (refreshZone swaps it when a map is republished), so the server spends nothing on it per tick.
let cacheFor: Balance | null = null;
const cache = new Map<string, { zone: ZoneDef; rec: Recommended | null }>();

/** A zone's recommended Power (farm map or boss room), null for towns, rooms without a boss and minigames. */
export function recommendedFor(zoneId: string, b: Balance = currentBalance()): Recommended | null {
  // Any other balance (the /admin draft, edited in place) is worked out fresh every time.
  if (b !== currentBalance()) {
    const z = zoneById(zoneId);
    return z.id === zoneId ? compute(z, b) : null;
  }
  if (b !== cacheFor) {
    cache.clear();
    cacheFor = b;
  }
  const z = zoneById(zoneId);
  if (z.id !== zoneId) return null;
  const hit = cache.get(zoneId);
  if (hit && hit.zone === z) return hit.rec;
  const rec = compute(z, b);
  cache.set(zoneId, { zone: z, rec });
  return rec;
}

/** The recommended Power of the boss whose summoner stands on this farm map (null when it has none). */
export function bossRecommendedFor(fieldId: string, b: Balance = currentBalance()): Recommended | null {
  const room = BOSS_ROOMS[fieldId];
  return room ? recommendedFor(room.id, b) : null;
}

/** A boss room's recommended Power with this many keys: HP and damage both grow with keys, so × √keys. */
export function withKeys(power: number, keys: number): number {
  return round10(power * Math.sqrt(Math.max(1, keys)));
}

/** Every farm map and boss room with its recommended Power (the /admin card and the tests). */
export function recommendedTable(b: Balance = currentBalance()): { id: string; name: string; levels: [number, number]; rec: Recommended }[] {
  const out: { id: string; name: string; levels: [number, number]; rec: Recommended }[] = [];
  for (const z of [...Object.values(ZONES), ...Object.values(BOSS_ROOMS)]) {
    const rec = recommendedFor(z.id, b);
    if (rec) out.push({ id: z.id, name: z.name, levels: z.levels, rec });
  }
  return out;
}

export type PowerColor = 'green' | 'yellow' | 'red';
/** green: at least the /admin green % of the recommended Power, yellow: at least its yellow %, else red. */
export function powerColor(have: number, need: number, c: PowerConfig = cfg()): PowerColor {
  if (need <= 0) return 'green';
  const pct = (have / need) * 100;
  return pct >= c.green ? 'green' : pct >= c.yellow ? 'yellow' : 'red';
}
export const POWER_CSS: Record<PowerColor, string> = { green: '#6fdc6f', yellow: '#ffd24a', red: '#ff6a5a' };
/** The placeholder icon until the owner's own (docs/systems/power.md has the prompt). */
export const POWER_ICON = '⚔';
/** "12,345". */
export const fmtPower = (n: number): string => Math.round(n).toLocaleString('en-US');
