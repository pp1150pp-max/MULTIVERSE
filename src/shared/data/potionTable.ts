// The code's own potion numbers (owner 2026-11-17). Kept apart from potions.ts so balance.ts can read them
// without a circular import. Nothing else should read this table: use potionAmount / potionPrice / potionHeal
// in potions.ts, which follow the /admin balance tuning.
import type { PotionKind, PotionSize } from '../types';

export type PotionNums = { amount: number; price: number };

/** Every size, smallest first: the bag sort and the quick key's fallback follow this order. */
export const POTION_SIZE_ORDER: readonly PotionSize[] = ['s', 'm', 'l', 'xl', 'pct'];
/** The "divine" size restores a percentage of max HP/MP (its `amount` is that %), not a fixed number. */
export const PCT_SIZE: PotionSize = 'pct';
/** Sizes the merchant sells (owner 2026-11-29: the divine potion only drops). */
export const SHOP_POTION_SIZES: readonly PotionSize[] = ['s', 'm', 'l', 'xl'];
/** Thai size words (the English dictionary in src/shared/i18n/en/extras.ts translates them). */
export const POTION_SIZE_LABEL: Record<PotionSize, string> = { s: 'เล็ก', m: 'กลาง', l: 'ใหญ่', xl: 'ใหญ่พิเศษ', pct: 'เทพ' };

/**
 * Heal 100 / 500 / 1,000 / 2,000 for HP and MP alike; prices scale with the heal (the old price per point healed).
 * Divine (pct): 20% of max HP/MP, drop only; its price is only what the merchant pays back (half).
 */
export const CODE_POTIONS: Record<PotionKind, Record<PotionSize, PotionNums>> = {
  hp: { s: { amount: 100, price: 25 }, m: { amount: 500, price: 125 }, l: { amount: 1000, price: 220 }, xl: { amount: 2000, price: 440 }, pct: { amount: 20, price: 800 } },
  mp: { s: { amount: 100, price: 40 }, m: { amount: 500, price: 208 }, l: { amount: 1000, price: 367 }, xl: { amount: 2000, price: 734 }, pct: { amount: 20, price: 1200 } },
};
/** Swordsmen's HP potions heal this many % more (owner 2026-11-09). Not the divine potion (owner 2026-11-29). */
export const CODE_SWORD_POTION_BONUS = 75;
/**
 * Dropped potions grow with the monster's level (owner 2026-11-21): from this level medium, from this level large,
 * from this level extra large (owner 2026-11-29: Lv61+).
 */
export const CODE_POTION_DROP = { dropM: 21, dropL: 41, dropXl: 61 } as const;
/** Chance in % that a kill also drops one divine potion (owner 2026-11-29: rare from monsters, more from bosses). */
export const CODE_PCT_DROP = { pctMob: 0.2, pctBoss: 15 } as const;
/** Ranges the /admin card accepts (a drop level of 81 = never, the cap is 80). */
export const POTION_RANGE = { amount: [1, 1000000], pctAmount: [1, 100], price: [0, 10000000], swordBonus: [0, 1000], dropLevel: [1, 81], pctChance: [0, 100] } as const;
