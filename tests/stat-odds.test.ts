// The blacksmith's "สุ่มสเตตัส" odds table (statRerollOdds) matches what rerollStat really rolls.
import { ok, finish } from './check';
import { applyBalance, checkBalance, codeBalance } from '../src/shared/balance';
import { lineRanges, makeItem, rerollStat, rollItem, statRerollDup, statRerollOdds, tierRanges, upgradeItem } from '../src/shared/data/items';
import { mulberry32 } from '../src/shared/rng';
import type { Item, StatKey } from '../src/shared/types';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ---- in general
const gen = statRerollOdds();
// 14 since the cooldown / buff time / armor pierce mods (owner 2026-11-19) and the DoT tick rate (2026-12-02), equally weighted in code.
ok(gen.stats.length === 14 && gen.stats.every((s) => near(s.chance, 1 / 14, 1e-9)), '14 stats, 1/14 each');
ok(gen.tiers.map((t) => Math.round(t * 100)).join() === '3,9,18,30,40', 'T1–T5: 3 / 9 / 18 / 30 / 40 %');
ok(near(sum(gen.tiers), 1, 1e-9), 'tiers add up to 100%');

// ---- the /admin switch: on in code, only an off switch is saved
ok(codeBalance().statRerollDup === true && statRerollDup(), 'code: "สุ่มสเตตัส" may repeat an extra stat');
ok(JSON.stringify(checkBalance({ statRerollDup: false }, true).tuning) === '{"statRerollDup":false}', 'check: off is saved');
ok(JSON.stringify(checkBalance({ statRerollDup: true }, true).tuning) === '{}', 'check: the code value is not saved');
ok(checkBalance({ statRerollDup: 0 }, true).error !== undefined, 'check: non-boolean refused');

// ---- for items, in both modes: every chance adds up and matches many real rolls
/** The item's extra stats (rows that are not its own or locked lines). */
const extrasOf = (it: Item) => {
  const ranges = lineRanges(it)!;
  return it.lines!.filter((_, i) => !ranges[i].main).map((l) => l.stat);
};
const repeated = (it: Item) => new Set(extrasOf(it)).size !== extrasOf(it).length;

for (const dup of [true, false]) {
  applyBalance({ statRerollDup: dup });
  ok(statRerollDup() === dup, `switch ${dup ? 'on' : 'off'} applied`);
  const r = mulberry32(7);
  const of = (rarity: Item['rarity']) => rollItem(r, 30, 'sword', 0, undefined, rarity);
  for (const rarity of ['epic', 'legendary', 'uncommon', 'common'] as const) {
    const item = of(rarity);
    const tag = `${dup ? 'repeats' : 'no repeats'}, ${rarity}`;
    const odds = statRerollOdds(item);
    ok(near(sum(odds.stats.map((s) => s.chance)), 1, 1e-9), `${tag}: stat chances add up to 100%`);
    ok(near(sum(odds.tiers), 1, 1e-9), `${tag}: tier chances add up to 100%`);
    ok(odds.mainOnly === (rarity === 'common'), `${tag}: mainOnly = ${odds.mainOnly}`);
    // With repeats an item's odds are the general ones, whatever its other lines are.
    if (dup && rarity !== 'common') ok(odds.stats.every((s, i) => near(s.chance, gen.stats[i].chance, 1e-9)), `${tag}: every stat as likely as in general`);
    const N = 40000;
    const seen = new Map<StatKey, number>();
    const tiers = [0, 0, 0, 0, 0];
    const rr = mulberry32(99);
    for (let i = 0; i < N; i++) {
      const copy: Item = JSON.parse(JSON.stringify(item));
      const at = rerollStat(copy, rr);
      const l = copy.lines![at];
      seen.set(l.stat, (seen.get(l.stat) ?? 0) + 1);
      tiers[l.tier - 1]++;
    }
    const statsOk = odds.stats.every((s) => near((seen.get(s.stat) ?? 0) / N, s.chance, 0.01));
    ok(statsOk, `${tag}: stat odds match ${N} real rolls`);
    ok(tiers.every((n, i) => near(n / N, odds.tiers[i], 0.01)), `${tag}: tier odds match ${N} real rolls`);
  }
}

// ---- rerolling the same item over and over
/** Rerolls a legendary weapon `n` times: how often its extras repeat, and whether every state stays a sound item. */
function chain(n: number, seed: number) {
  const it = makeItem('weapon_9', 'legendary', 45, 'sword', mulberry32(seed))!;
  const extraCount = extrasOf(it).length;
  const rr = mulberry32(seed + 1);
  let twice = 0, most = 0, sound = true;
  for (let i = 0; i < n; i++) {
    rerollStat(it, rr);
    if (repeated(it)) twice++;
    const ex = extrasOf(it);
    for (const s of ex) most = Math.max(most, ex.filter((x) => x === s).length);
    const ranges = lineRanges(it)!;
    // Own stats stay the main lines, and an extra repeating one of them stays an extra.
    if (it.lines![0].stat !== 'atk' || it.lines![1].stat !== 'crit' || !ranges[0].main || !ranges[1].main || ex.length !== extraCount) sound = false;
    it.lines!.forEach((l, k) => {
      const t = tierRanges(l.stat, it.level, ranges[k].lo, ranges[k].hi)[l.tier - 1];
      if (l.value < t.min - 1e-9 || l.value > t.max + 1e-9) sound = false;
    });
    // The totals are the sum of every line, repeats included.
    for (const s of new Set(it.lines!.map((l) => l.stat))) {
      if (!near(it.stats[s]!, sum(it.lines!.filter((l) => l.stat === s).map((l) => l.value)), 0.11)) sound = false;
    }
    const before = JSON.stringify(it);
    upgradeItem(it);
    if (JSON.stringify(it) !== before) sound = false;
  }
  return { it, twice, most, sound };
}

applyBalance({});
const on = chain(20000, 5);
ok(on.twice > 5000 && on.most >= 3, `repeats: 20000 rerolls often give the same extra twice or more (${on.twice} times, up to ${on.most} lines of one stat)`);
ok(on.sound, 'repeats: own stats stay main, every line in its tier, totals are the sum, loading changes nothing');
// Weights still decide: with only crit weighted, every extra ends up crit (no limit).
applyBalance({ affixWeight: Object.fromEntries(gen.stats.map((s) => [s.stat, s.stat === 'crit' ? 1 : 0])) });
const crit = chain(200, 11);
ok(extrasOf(crit.it).every((s) => s === 'crit') && crit.sound, `repeats: every extra can be crit (${extrasOf(crit.it).join()})`);

applyBalance({ statRerollDup: false });
const off = chain(20000, 5);
ok(off.twice === 0 && off.sound, `no repeats: 20000 rerolls never give the same extra twice (${off.twice})`);
// Switched off, an item that already repeats keeps its lines; the line rerolled takes no other extra's stat.
{
  const it: Item = JSON.parse(JSON.stringify(crit.it));
  const rr = mulberry32(3);
  let good = repeated(it);
  for (let i = 0; i < 500; i++) {
    const before = it.lines!.map((l) => ({ ...l }));
    const at = rerollStat(it, rr);
    const ranges = lineRanges(it)!;
    const others = it.lines!.filter((_, k) => k !== at && !ranges[k].main).map((l) => l.stat);
    if (others.includes(it.lines![at].stat) || it.lines!.some((l, k) => k !== at && (l.stat !== before[k].stat || l.value !== before[k].value))) good = false;
  }
  ok(good, 'no repeats: an item that already repeats keeps its other lines, the new one is none of theirs');
}

// ---- drops never repeat an extra, whatever the switch says
applyBalance({});
{
  const r = mulberry32(21);
  let dups = 0;
  for (let i = 0; i < 3000; i++) if (repeated(rollItem(r, 1 + (i % 80), 'sword', 0, undefined, 'legendary'))) dups++;
  ok(dups === 0, `repeats on: 3000 legendary drops have no repeated extra (${dups})`);
}

finish('stat-odds');
