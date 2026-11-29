// Potions: five sizes each of HP and MP (small / medium / large / extra large, plus divine, which restores a % of
// max). They live in the bag like gear, so carrying more potions means less room for loot. The merchant sells all
// but divine, which only drops.
import { isPotion, isStone, type BagEntry, type PotionKind, type PotionSize, type PotionStack, type Stack } from '../types';
import { currentBalance } from '../balance';
import { itemName } from './enhance';
import { STONE_NAME, stoneStackMax, stoneStackValue, useStack } from './stones';
import { PCT_SIZE, POTION_SIZE_LABEL, POTION_SIZE_ORDER, SHOP_POTION_SIZES } from './potionTable';

export { PCT_SIZE, POTION_SIZE_LABEL, SHOP_POTION_SIZES };

/** Every size, smallest first (bag sort, quick-key fallback, pickup checkboxes). */
export const POTION_SIZES: PotionSize[] = [...POTION_SIZE_ORDER];
/** How much one bottle restores before any class bonus (the /admin balance tuning on top of the code). Divine: the % of max. */
export function potionAmount(kind: PotionKind, size: PotionSize): number {
  return currentBalance().potions[kind][size].amount;
}

/** The merchant's price for one bottle (divine: only used for the buy-back, which is half). */
export function potionPrice(kind: PotionKind, size: PotionSize): number {
  return currentBalance().potions[kind][size].price;
}

/** True when the merchant sells this size (the divine potion only drops, owner 2026-11-29). */
export function shopSells(size: PotionSize): boolean {
  return SHOP_POTION_SIZES.includes(size);
}

/**
 * HP/MP one bottle restores for this class, given the drinker's max HP/MP (`max`, only the divine potion uses it):
 * swordsmen fight up close, so their HP potions heal more (code: 75%). The divine potion restores its % of `max`
 * with no class bonus (owner 2026-11-29).
 */
export function potionHeal(kind: PotionKind, size: PotionSize, cls: string, max: number): number {
  const base = potionAmount(kind, size);
  if (size === PCT_SIZE) return Math.max(1, Math.round((Math.max(0, max) * base) / 100));
  return kind === 'hp' && cls === 'sword' ? Math.round((base * (100 + currentBalance().potions.swordBonus)) / 100) : base;
}

/** "+2,000" or "20% ของ HP สูงสุด" style text for tooltips. */
export function potionHealText(kind: PotionKind, size: PotionSize, cls: string, max: number): string {
  const n = potionHeal(kind, size, cls, max).toLocaleString();
  return size === PCT_SIZE ? `${potionAmount(kind, size)}% (${n})` : n;
}

/**
 * Size of a potion a monster of this level drops: small, medium from `dropM`, large from `dropL`, extra large from
 * `dropXl` (/admin card "ยา").
 */
export function dropPotionSize(level: number): PotionSize {
  const { dropM, dropL, dropXl } = currentBalance().potions;
  return level >= dropXl ? 'xl' : level >= dropL ? 'l' : level >= dropM ? 'm' : 's';
}

/** Chance (0–1) that a kill also drops one divine potion (/admin card "ยา" keeps it in %). */
export function pctDropChance(boss: boolean): number {
  const p = currentBalance().potions;
  return (boss ? p.pctBoss : p.pctMob) / 100;
}

/** The merchant buys potions back at half price. */
export function potionSellPrice(kind: PotionKind, size: PotionSize): number {
  return Math.floor(potionPrice(kind, size) / 2);
}

export function potionName(kind: PotionKind, size: PotionSize): string {
  return `ยา ${kind.toUpperCase()} ${POTION_SIZE_LABEL[size]}`;
}

export function stackSellValue(s: PotionStack): number {
  return potionSellPrice(s.potion, s.size) * s.count;
}

/** Most of this stack one bag or stash slot can hold. */
export function stackLimit(s: Stack): number {
  return isPotion(s) ? useStack() : stoneStackMax(s.stone);
}

/** What the merchant pays for a whole stack. */
export function anyStackValue(s: Stack): number {
  return isPotion(s) ? stackSellValue(s) : stoneStackValue(s);
}

/** Display name for any bag slot: gear name (with +N), "ยา HP เล็ก ×5" or "หินตีบวก ×3". */
export function entryName(e: BagEntry): string {
  if (isPotion(e)) return `${potionName(e.potion, e.size)} ×${e.count}`;
  if (isStone(e)) return `${STONE_NAME[e.stone]} ×${e.count}`;
  return itemName(e);
}
