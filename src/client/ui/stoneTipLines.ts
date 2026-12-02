// Two lines of a stone stack's tooltip that depend on what /admin lets a bound item do (shared/boundRules.ts): the
// "consumable" line under the name and the last line (what can be done with it). Each phrase sits in its own element
// so the English page translates it.
import { currentBalance } from '../../shared/balance';
import { lockedFor } from '../../shared/boundRules';
import { BOUND_FLAGS, isRuleKind, type BoundFlag } from '../../shared/boundTuning';
import { stoneSellPrice, stoneStackMax, stoneUnit } from '../../shared/data/stones';
import type { StoneStack } from '../../shared/types';

const CAN: Record<BoundFlag, string> = { stash: 'ฝากคลังได้', trade: 'เทรดได้', market: 'ลงตลาดได้', drop: 'ทิ้งได้' };

/** A bound consumable: tied to the character, to the account once the stash takes it, to nobody once it can be passed on. */
export function boundSub(s: StoneStack): string {
  const rule = isRuleKind(s.stone) ? currentBalance().boundItems[s.stone] : null;
  const max = stoneStackMax(s.stone);
  const unit = stoneUnit(s.stone);
  // Whole lines, one per case: each is a key of the English dictionary.
  if (rule?.trade || rule?.market) return `ของใช้ · ${s.count} / ${max} ${unit}`;
  if (rule?.stash) return `ของใช้ · ${s.count} / ${max} ${unit} · ผูกกับบัญชี`;
  return `ของใช้ · ${s.count} / ${max} ${unit} · ผูกกับตัวละคร`;
}

export const sellLine = (s: StoneStack): string => `ขายให้พ่อค้าได้${stoneUnit(s.stone)}ละ ${stoneSellPrice(s.stone).toLocaleString()} G`;

export function boundValue(s: StoneStack): string {
  const may = BOUND_FLAGS.filter((f) => !lockedFor(s, f)).map((f) => CAN[f]);
  if (!lockedFor(s, 'sell')) may.push(sellLine(s));
  if (!may.length) return 'ขาย ทิ้ง ฝากคลัง หรือเทรดไม่ได้';
  if (may.length <= BOUND_FLAGS.length) may.push('อย่างอื่นทำไม่ได้');
  return may.map((line) => `<span>${line}</span>`).join(' · ');
}
