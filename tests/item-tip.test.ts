// The tier-aware item tooltip's data (owner 2026-11-30): per-line tier table, the five rarities side by side, and the /admin
// settings. Display only, so these checks read the existing tables and never change a roll.
import { ok, finish } from './check';
import { checkBalance, codeBalance } from '../src/shared/balance';
import { lineRanges, makeItem } from '../src/shared/data/items';
import { lineTierInfo, tierPos } from '../src/shared/itemTip';
import { RARITIES } from '../src/shared/types';

const it = makeItem('weapon_3', 'legendary', 50, 'sword');
ok(!!it?.lines?.length, 'a legendary item with lines');
if (it?.lines) {
  const ranges = lineRanges(it)!;
  it.lines.forEach((l, i) => {
    const info = lineTierInfo(it, i)!;
    ok(!!info, `line ${i} has tier info`);
    ok(info.main === ranges[i].main, `line ${i}: main flag follows rowRanges`);
    ok(info.tiers.length === 5 && info.tiers[0].tier === 1 && info.tiers[4].tier === 5, `line ${i}: T1…T5`);
    ok(Math.abs(info.chances.reduce((a, b) => a + b, 0) - 1) < 1e-9, `line ${i}: chances add up to 1`);
    ok(info.bands.length === 5 && info.bands.map((b) => b.rarity).join() === RARITIES.join(), `line ${i}: five rarities in order`);
    const own = info.bands[RARITIES.indexOf(it.rarity)];
    ok(own.min === ranges[i].min && own.max === ranges[i].max, `line ${i}: own rarity band = the line's whole range`);
    ok(info.bands[0].max <= info.bands[4].max, `line ${i}: common tops out at or below legendary`);
    const pos = tierPos(l.value, l.min, l.max);
    ok(pos >= 0 && pos <= 1, `line ${i}: bar position inside 0–1`);
  });
}
ok(tierPos(5, 5, 5) === 1, 'a one-value range counts as full');
ok(tierPos(5, 0, 10) === 0.5 && tierPos(-1, 0, 10) === 0 && tierPos(11, 0, 10) === 1, 'tierPos is clamped');

const code = codeBalance();
ok(code.itemTipHint === true, 'code default: Shift hint on');
ok(checkBalance({ itemTipHint: false }, true).tuning?.itemTipHint === false, 'Shift hint off is saved');
ok(code.itemTip && code.itemTipBar && code.itemTipShift === 'both', 'code defaults: on, bar on, Shift shows both');
const a = checkBalance({ itemTip: false, itemTipBar: false, itemTipShift: 'table' }, true);
ok('tuning' in a && a.tuning?.itemTip === false && a.tuning?.itemTipBar === false && a.tuning?.itemTipShift === 'table', 'non-default values are saved');
const b = checkBalance({ itemTip: true, itemTipShift: 'both' }, true);
ok('tuning' in b && b.tuning?.itemTip === undefined && b.tuning?.itemTipShift === undefined, 'code values are not saved');
ok(!('tuning' in checkBalance({ itemTipShift: 'nope' }, true)), 'a bad Shift choice is refused');
finish('item-tip');
