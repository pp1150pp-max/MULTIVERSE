// The players' own tooltip choices (owner 2026-11-30, docs/systems/items-and-forge.md): the quality bar at the end of each
// stat line, and what holding Shift shows. Kept in this browser only; /admin sets what they start as (BalanceTuning.itemTipBar /
// itemTipShift). Someone who never picked follows /admin, so a later change there still reaches them.
import { currentBalance, ITEM_TIP_SHIFTS, type ItemTipShift } from '../shared/balance';

interface Prefs {
  bar?: boolean;
  shift?: ItemTipShift;
}

const KEY = 'mv.itemTip';
let prefs: Prefs = load();

function load(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Prefs;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function save(p: Partial<Prefs>): void {
  prefs = { ...prefs, ...p };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // private window / storage off: the choice lasts until the page closes
  }
}

/** The new tooltip is on for everyone (/admin switch). */
export const itemTipOn = (): boolean => currentBalance().itemTip;
/** The Shift hint text and the ⇧ marks (/admin switch; only meaningful while the new tooltip is on). */
export const itemTipHintOn = (): boolean => currentBalance().itemTip && currentBalance().itemTipHint;
export const tipBarOn = (): boolean => prefs.bar ?? currentBalance().itemTipBar;
export const setTipBar = (on: boolean): void => save({ bar: on });
export const tipShiftMode = (): ItemTipShift =>
  prefs.shift && ITEM_TIP_SHIFTS.includes(prefs.shift) ? prefs.shift : currentBalance().itemTipShift;
export const setTipShift = (m: ItemTipShift): void => save({ shift: m });
