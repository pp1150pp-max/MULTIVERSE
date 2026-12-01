// May this bag entry be sold / thrown away / stored / traded / listed? Anything not bound may. A bound kind follows
// its /admin rule (boundTuning.ts); a stack marked bound (old quest rewards) may do none of it.
import { currentBalance } from './balance';
import { isRuleKind, type BoundFlag } from './boundTuning';
import { isBound, isStack, isStone, type BagEntry } from './types';

export type BoundAction = BoundFlag | 'sell';

export function lockedFor(e: BagEntry | null | undefined, action: BoundAction): boolean {
  if (!e || !isBound(e)) return false;
  if ((isStack(e) && e.bound) || !isStone(e) || !isRuleKind(e.stone)) return true;
  const rule = currentBalance().boundItems[e.stone];
  return action === 'sell' ? rule.sell <= 0 : !rule[action];
}

/** What the player is told when a bound entry is refused. */
export const BOUND_ACTION_MSG: Record<BoundAction, string> = {
  sell: 'ของชิ้นนี้ผูกกับตัวละคร — ขายไม่ได้',
  drop: 'ของชิ้นนี้ผูกกับตัวละคร — ทิ้งไม่ได้',
  stash: 'ของชิ้นนี้ผูกกับตัวละคร — ฝากคลังไม่ได้',
  trade: 'ของชิ้นนี้ผูกกับตัวละคร — เทรดไม่ได้',
  market: 'ของชิ้นนี้ผูกกับตัวละคร — ลงตลาดไม่ได้',
};
