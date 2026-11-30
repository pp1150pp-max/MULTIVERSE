// Crit lines on items: a fixed T1 top (owner 2026-11-30, docs/systems/items-and-forge.md). New crit lines roll under
// the T1 top and carry `cv`; old lines keep their value and label (old formula) until rerolled. Shared rules only.
import { ok, finish } from './check';
import {
  lineRanges, makeItem, rerollStat, rerollValues, rollItem, rowRanges, tierRanges, upgradeItem,
} from '../src/shared/data/items';
import { applyBalance as applyBalanceRaw, checkBalance } from '../src/shared/balance';
import type { BalanceTuning } from '../src/shared/balance';
import { customItem } from '../src/shared/admin';
import { lineTierInfo } from '../src/shared/itemTip';
import { CLASS_IDS } from '../src/shared/data/classes';
import { RARITIES, type Item, type StatKey } from '../src/shared/types';

// These test the old formula's rules, which apply only with the T1 table of item stats switched off (stat-t1.test.ts).
const applyBalance = (t: BalanceTuning): void => applyBalanceRaw({ statT1: { on: false }, ...t });
applyBalance({});

applyBalance({});

/** T1's top (stored value) of row `i` of these stats. */
const t1Max = (baseId: string, rar: Item['rarity'], lv: number, stats: StatKey[], i: number, capped: boolean | boolean[] = true): number => {
  const r = rowRanges(baseId, rar, lv, stats, capped)![i];
  return tierRanges(stats[i], lv, r.lo, r.hi)[0].max;
};

// ---- the table
ok(t1Max('necklace_4', 'legendary', 48, ['maxMp', 'crit'], 1) === 5, 'legendary necklace Lv48: main crit T1 top 5');
ok(t1Max('necklace_4', 'legendary', 80, ['maxMp', 'crit'], 1) === 5, 'legendary necklace Lv80: still 5 (no growth past Lv31)');
ok(t1Max('necklace_1', 'rare', 5, ['maxMp', 'crit'], 1) === 1.6, 'rare necklace Lv5: 5 × 0.8 × 2/5 = 1.6');
ok(t1Max('ring_wisp', 'rare', 15, ['maxHp', 'crit'], 1) === 1.4, 'rare ring Lv15: extra crit 3 × 0.8 × 3/5 = 1.44 → 1.4');
ok(t1Max('weapon_9', 'legendary', 80, ['atk', 'crit', 'crit'], 1) === 5 && t1Max('weapon_9', 'legendary', 80, ['atk', 'crit', 'crit'], 2) === 3,
  'legendary weapon Lv80: locked crit 5, extra crit 3');
ok(t1Max('weapon_1', 'common', 25, ['atk', 'crit'], 1) === 2.4, 'common weapon Lv25: 5 × 0.6 × 4/5 = 2.4');
{
  const r = rowRanges('necklace_4', 'legendary', 48, ['maxMp', 'crit'])![1];
  ok(Math.abs(r.lo - 2) < 1e-9 && Math.abs(r.hi - 5) < 1e-9, 'whole range lo = 40% of the top (the tier table floor)');
  const old = t1Max('necklace_4', 'legendary', 48, ['maxMp', 'crit'], 1, false);
  ok(old > 30, `old formula unchanged for old lines (Lv48 legendary necklace T1 top ${old})`);
}

// ---- new drops
{
  let good = true, crits = 0;
  for (let i = 0; i < 3000; i++) {
    const it = rollItem(Math.random, 1 + (i % 80), CLASS_IDS[i % 3], i % 4 === 0 ? 1.5 : 0, undefined, RARITIES[i % 5]);
    const r = lineRanges(it)!;
    it.lines!.forEach((l, k) => {
      const t = tierRanges(l.stat, it.level, r[k].lo, r[k].hi)[l.tier - 1];
      if (l.value < l.min - 1e-9 || l.value > l.max + 1e-9 || t.min !== l.min || t.max !== l.max) good = false;
      if (l.stat === 'crit') {
        crits++;
        if (l.cv !== 1 || l.value > 5 + 1e-9) good = false;
      } else if (l.cv) good = false;
    });
  }
  ok(good && crits > 500, `3000 new drops: every line inside its tier, ${crits} crit lines all marked and ≤ 5`);
}

// ---- old items keep value and label
/** A weapon and a necklace as saved before 2026-11-30 (crit lines without `cv`). */
function oldItems(): Item[] {
  const w = makeItem('weapon_9', 'legendary', 80, 'sword')!;
  const n = makeItem('necklace_4', 'epic', 48, 'mage')!;
  // Old formula ranges: put the crit lines where an old drop would be.
  for (const it of [w, n]) {
    const stats = it.lines!.map((l) => l.stat);
    const r = rowRanges(it.baseId, it.rarity, it.level, stats, false)!;
    it.lines = it.lines!.map((l, i) => {
      if (l.stat !== 'crit') return l;
      const t = tierRanges('crit', it.level, r[i].lo, r[i].hi)[0];
      return { stat: 'crit', value: t.max, tier: 1, min: t.min, max: t.max };
    });
    it.stats = {};
    for (const l of it.lines) it.stats[l.stat] = (it.stats[l.stat] ?? 0) + l.value;
  }
  return [w, n];
}
{
  const before = oldItems();
  const after = before.map((x) => upgradeItem(JSON.parse(JSON.stringify(x)) as Item));
  ok(after.every((it, j) => JSON.stringify(it.lines) === JSON.stringify(before[j].lines)), 'old items: upgradeItem leaves crit values and labels alone');
  ok(after[1].lines!.some((l) => l.stat === 'crit' && l.value > 30), 'old epic necklace Lv48 keeps its big crit');
  // Shift panel: the old line is compared with old-formula ranges.
  const i = after[1].lines!.findIndex((l) => l.stat === 'crit');
  const info = lineTierInfo(after[1], i)!;
  ok(info.tiers[0].max === after[1].lines![i].max && info.bands.at(-1)!.max > 30, 'tooltip panel measures old crit with the old formula');

  // Retuning a tier table relabels every item, but old crit lines stay on the old formula.
  const tuned = checkBalance({ tierWidth: [30, 20, 25, 15, 10] }, true);
  applyBalance(tuned.tuning!);
  const re = oldItems().map((x) => upgradeItem(x));
  const ok1 = re.every((it) => it.lines!.every((l, k) => {
    const r = rowRanges(it.baseId, it.rarity, it.level, it.lines!.map((x) => x.stat), !!l.cv)![k];
    const t = tierRanges(l.stat, it.level, r.lo, r.hi)[l.tier - 1];
    return t.min === l.min && t.max === l.max && !l.cv;
  }));
  ok(ok1 && re[1].lines!.some((l) => l.stat === 'crit' && l.value > 30), 'tier table retune: old crit relabelled with the old formula, value kept');
  applyBalance({});
}

// ---- rerolls
{
  const [w] = oldItems();
  rerollValues(w);
  ok(w.lines!.filter((l) => l.stat === 'crit').every((l) => l.cv === 1 && l.value <= 5), 'reroll values: old crit lines roll with the new top');
}
{
  // Stat stone on an old weapon: the locked crit stays old, a new crit extra is new.
  let mixed = false;
  for (let k = 0; k < 400 && !mixed; k++) {
    const [w] = oldItems();
    const locked = w.lines![1];
    rerollStat(w);
    if (w.lines![1].value !== locked.value || w.lines![1].cv) break;
    const extra = w.lines!.slice(2).find((l) => l.stat === 'crit');
    if (extra) {
      const again = upgradeItem(JSON.parse(JSON.stringify(w)) as Item);
      mixed = extra.cv === 1 && extra.value <= 3 && !again.lines![1].cv && again.lines![1].value === locked.value
        && again.lines!.slice(2).some((l) => l.stat === 'crit' && l.cv === 1);
    }
  }
  ok(mixed, 'reroll stat: new crit extra is new, the locked crit keeps its old value and label (and after reload)');
}

// ---- switch and tuning
{
  applyBalance(checkBalance({ critRange: { on: false } }, true).tuning!);
  const it = makeItem('necklace_4', 'legendary', 48, 'mage')!;
  const c = it.lines!.find((l) => l.stat === 'crit')!;
  ok(!c.cv && c.min > 5, 'switch off: new crit lines use the old formula (even T5 is above 5)');
  applyBalance({});
}
{
  const it = makeItem('necklace_4', 'legendary', 48, 'mage')!;
  const value = it.lines!.find((l) => l.stat === 'crit')!.value;
  applyBalance(checkBalance({ critRange: { main: 10 } }, true).tuning!);
  ok(t1Max('necklace_4', 'legendary', 48, ['maxMp', 'crit'], 1) === 10, 'tuned main top 10 → T1 top 10');
  upgradeItem(it);
  const c = it.lines!.find((l) => l.stat === 'crit')!;
  const r = rowRanges('necklace_4', 'legendary', 48, ['maxMp', 'crit'], true)![1];
  const t = tierRanges('crit', 48, r.lo, r.hi).find((x) => value >= x.min - 1e-9) ?? tierRanges('crit', 48, r.lo, r.hi)[4];
  ok(c.value === value && c.tier === t.tier && c.min === t.min && c.max === t.max && (it.tierK ?? '').includes(';cv='), 'tuned top: marked lines relabelled with the new numbers, value kept');
  applyBalance({});
}
{
  ok('error' in checkBalance({ critRange: { lv: [10, 10, 30] } }, true), 'check: level edges must go up');
  ok('error' in checkBalance({ critRange: { rarity: [60, 70] } }, true), 'check: 5 rarity %');
  const t = checkBalance({ critRange: { main: 5, extra: 4 } }, true);
  ok('tuning' in t && JSON.stringify(t.tuning!.critRange) === '{"extra":4}', 'check: only values that differ from the code are kept');
}

// ---- admin-made items
{
  const name = makeItem('necklace_4', 'epic', 48, 'mage')!.name;
  const oldRow = customItem('necklace_4', 'epic', 48, 'mage', name, [{ stat: 'maxMp', value: 100 }, { stat: 'crit', value: 35, cv: false }]);
  ok(typeof oldRow !== 'string' && !oldRow.lines![1].cv, 'admin edit: an old crit row (cv false) keeps the old formula');
  const newRow = customItem('necklace_4', 'epic', 48, 'mage', name, [{ stat: 'maxMp', value: 100 }, { stat: 'crit', value: 4 }]);
  ok(typeof newRow !== 'string' && newRow.lines![1].cv === 1, 'admin new row: crit follows the switch (marked)');
  ok(typeof customItem('necklace_4', 'epic', 48, 'mage', name, [{ stat: 'crit', value: 35 }]) === 'string', 'admin new row: 35 is far over the new range');
}

finish('crit-range');
