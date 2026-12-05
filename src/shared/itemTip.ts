// Data behind the item tooltip's tier display (owner 2026-11-30, docs/systems/items-and-forge.md). Display only: every number
// comes from the existing tier tables (data/items.ts), nothing here changes how items roll.
import { lineCapped, rowRanges, tierChances, tierRanges, type TierRange } from './data/items';
import { RARITIES, type Item, type Rarity, type StatKey } from './types';

/** One rarity's whole range of a line on an item of the same kind and level, split into its five tiers (T1 first). */
export interface RarityBand {
  rarity: Rarity;
  min: number;
  max: number;
  tiers: TierRange[];
}

export interface LineTierInfo {
  stat: StatKey;
  /** Kind's own stats and the slot's locked line = main; everything else (mods included) = extra. */
  main: boolean;
  /** This item's tier table: ranges T1…T5, and the chance of each tier (adds up to 1). */
  tiers: TierRange[];
  chances: number[];
  /** The five rarities side by side, common … legendary. */
  bands: RarityBand[];
}

/** Where a value sits in its tier's range, 0 (lowest) … 1 (highest). A one-value range counts as full. */
export function tierPos(value: number, min: number, max: number): number {
  if (!(max > min)) return 1;
  return Math.max(0, Math.min(1, (value - min) / (max - min)));
}

/** Tier table and rarity comparison of the item's line `i`; null for items without lines or of an unknown kind. */
export function lineTierInfo(item: Item, i: number): LineTierInfo | null {
  const lines = item.lines;
  if (!lines?.length || !lines[i]) return null;
  // The lines themselves: their main-row markers ("สุ่มค่าหลัก") say which rows are main.
  const stats = lines;
  // Each line measured with the formula it was rolled with (old crit lines keep the old one, owner 2026-11-30).
  const capped = lineCapped(item);
  const own = rowRanges(item.baseId, item.rarity, item.level, stats, capped)?.[i];
  if (!own) return null;
  const stat = lines[i].stat;
  const bands: RarityBand[] = [];
  for (const rarity of RARITIES) {
    const r = rowRanges(item.baseId, rarity, item.level, stats, capped)?.[i];
    if (!r) continue;
    const tiers = tierRanges(stat, item.level, r.lo, r.hi);
    bands.push({ rarity, min: r.min, max: r.max, tiers });
  }
  return {
    stat,
    main: own.main,
    tiers: tierRanges(stat, item.level, own.lo, own.hi),
    chances: tierChances(stat, item.level),
    bands,
  };
}
