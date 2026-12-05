// What the game bundle needs from the admin limits (mail attachments, redeem codes): kept out of ./admin so the
// player's browser code doesn't carry the admin page's tables (feature names, permissions). ./admin re-exports all of it.
import { isPotion, isStack, sameStack, STONE_KINDS, type BagEntry, type PotionKind, type PotionStack, type StoneStack } from './types';
import { tabRange, type BagSlots } from './bagTabs';
import { POTION_SIZES, potionName, stackLimit } from './data/potions';
import { STONE_NAME } from './data/stones';
import { isCardId } from './data/cards';

/** Most gold one action may give or take. */
export const ADMIN_GOLD_MAX = 1_000_000;
/** Most items one action may spawn. */
export const ADMIN_ITEMS_MAX = 20;

/** What the spawn form may give besides gear: one kind of potion or stone, stacked like a pickup. */
export type AdminStack = PotionStack | StoneStack;

/**
 * The potion or stone the page asked for (`kind` 'potion' with `potion` + `size`, or 'stone' with
 * `stone`), with count 0; a Thai error if any value is wrong.
 */
export function adminStack(body: Record<string, unknown>): AdminStack | string {
  if (body.kind === 'potion') {
    const potion = (['hp', 'mp'] as PotionKind[]).find((k) => k === body.potion);
    if (!potion) return 'ชนิดยาไม่ถูกต้อง';
    const size = POTION_SIZES.find((s) => s === body.size);
    if (!size) return 'ขนาดยาไม่ถูกต้อง';
    return { potion, size, count: 0 };
  }
  if (body.kind === 'stone') {
    // A fixed stone kind or a monster card (card_<monster>, plan card-system PR 1); orb items are not made here.
    const stone = STONE_KINDS.find((k) => k === body.stone) ?? (isCardId(body.stone) ? body.stone : undefined);
    if (!stone) return 'ชนิดหินไม่ถูกต้อง';
    return { stone, count: 0 };
  }
  return 'ประเภทไอเทมไม่ถูกต้อง';
}

/** Display name of a potion or stone kind ("ยา HP ใหญ่", "หินตีบวก"). */
export const adminStackName = (s: AdminStack): string => (isPotion(s) ? potionName(s.potion, s.size) : STONE_NAME[s.stone]);

/**
 * Puts up to `n` of this potion/stone into the bag's usable tab like a pickup: tops up stacks of the same kind
 * first, then fills empty slots (each slot holds at most a stack's limit). Returns how many went in.
 */
export function addStackToBag(bag: (BagEntry | null)[], slots: BagSlots, kind: AdminStack, n: number): number {
  const limit = stackLimit(kind);
  let left = n;
  const [ua, ub] = tabRange(slots, 'use');
  for (let i = 0; i < ub && left > 0; i++) {
    const e = bag[i];
    if (e && sameStack(e, kind) && isStack(e) && e.count < limit) {
      const add = Math.min(left, limit - e.count);
      e.count += add;
      left -= add;
    }
  }
  for (let i = ua; i < ub && left > 0; i++) {
    if (bag[i]) continue;
    const add = Math.min(left, limit);
    bag[i] = { ...kind, count: add };
    left -= add;
  }
  return n - left;
}

