// The account-wide storage box kept by the warehouse keeper in town. Every character on the same
// account opens the same stash, so gear and gold can be passed between characters (guests have none). Saved apart from the characters themselves.
import { POTION_SIZES } from '../data/potions';
import { isStoneKind, RARITIES, SLOTS, type BagEntry, type PotionSize } from '../types';
import { BALANCE_RANGE } from '../balance';
import { MYSTERY_BOX_STACK } from '../data/stones';
import { mergeStacks } from './split';
import { upgradeItem } from '../data/items';

/** Slots a new stash starts with. */
export const STASH_START = 30;
/** Slots per row, and per purchase. */
export const STASH_ROW = 10;
export const STASH_MAX = 90;
/** Price of each extra row, in order (owner 2026-11-08: ×10 of the first prices, 5,000 … 160,000 G). */
export const STASH_ROW_PRICES = [5000, 10000, 20000, 40000, 80000, 160000];
/** Most gold the stash will hold (keeps numbers sane; far above anything earned in play). */
export const STASH_GOLD_MAX = 1_000_000_000;

export interface StashData {
  /** Slots bought so far (STASH_START to STASH_MAX, in steps of STASH_ROW). */
  size: number;
  gold: number;
  /** Always `size` long; null = empty slot. */
  items: (BagEntry | null)[];
  /** The one-time merge of split stacks has run (see CharacterData.stacked). Missing = merged on load. */
  stacked?: true;
}

export function newStash(): StashData {
  return { size: STASH_START, gold: 0, items: Array.from({ length: STASH_START }, () => null), stacked: true };
}

/** What the next row costs, or null once the stash is at its maximum. */
export function nextRowPrice(s: StashData): number | null {
  if (s.size >= STASH_MAX) return null;
  return STASH_ROW_PRICES[(s.size - STASH_START) / STASH_ROW] ?? null;
}

/** A bag entry read from storage that looks sane enough to keep. */
function cleanEntry(e: unknown): BagEntry | null {
  if (!e || typeof e !== 'object') return null;
  const o = e as Record<string, unknown>;
  if ('potion' in o) {
    const count = o.count;
    if ((o.potion !== 'hp' && o.potion !== 'mp') || !POTION_SIZES.includes(o.size as never)) return null;
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return null;
    // Capped at the highest stack size /admin allows, not today's: lowering the number never cuts what a player has.
    return { potion: o.potion, size: o.size as PotionSize, count: Math.min(count, BALANCE_RANGE.useStack[1]) };
  }
  if ('stone' in o) {
    const count = o.count;
    if (!isStoneKind(o.stone)) return null;
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return null;
    return { stone: o.stone, count: Math.min(count, o.stone === 'mystery_box' ? MYSTERY_BOX_STACK : BALANCE_RANGE.useStack[1]) };
  }
  if (typeof o.uid !== 'string' || !SLOTS.includes(o.slot as never) || !RARITIES.includes(o.rarity as never)) return null;
  return upgradeItem(e as BagEntry);
}

/** Fills in a stash from storage (missing = a new empty one), so old saves keep working. */
export function cleanStash(raw: unknown): StashData {
  const r = (raw ?? {}) as Partial<StashData>;
  let size = typeof r.size === 'number' && Number.isFinite(r.size) ? Math.floor(r.size) : STASH_START;
  size = Math.min(STASH_MAX, Math.max(STASH_START, size - ((size - STASH_START) % STASH_ROW)));
  const gold = typeof r.gold === 'number' && Number.isFinite(r.gold) ? Math.min(STASH_GOLD_MAX, Math.max(0, Math.floor(r.gold))) : 0;
  const src = Array.isArray(r.items) ? r.items : [];
  const items = Array.from({ length: size }, (_, i) => cleanEntry(src[i]));
  if (!r.stacked) mergeStacks(items);
  return { size, gold, items, stacked: true };
}
