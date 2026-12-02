// The T1 table of every item stat (owner 2026-11-30, docs/systems/items-and-forge.md "ตาราง T1 สูงสุด"): code numbers
// = the /admin mockup, rarity %, level bands, slot groups, and old items brought to it (tier + place kept). Shared rules only.
import { ok, finish } from './check';
import {
  expectedItemStats, lineRanges, makeItem, rerollStat, rerollValues, rollItem, rowRanges, tierRanges, upgradeItem,
} from '../src/shared/data/items';
import { applyBalance, checkBalance, mergeBalance, withStatT1, type BalanceTuning } from '../src/shared/balance';
import { CODE_T1, CODE_T1_ON, checkStatT1Tuning, codeStatT1, t1Rows, T1_GROUPS, type StatT1Tuning } from '../src/shared/statT1Tuning';
import { lineTierInfo } from '../src/shared/itemTip';
import { CLASS_IDS } from '../src/shared/data/classes';
import { RARITIES, type Item, type StatKey } from '../src/shared/types';

const OFF: BalanceTuning = { statT1: { on: false } };
const on = (t1?: StatT1Tuning): BalanceTuning => (t1 ? { statT1: t1 } : {});

// ---- the code's numbers = the mockup the owner agreed (2026-11-30)
const D = { main: { weapon: { atk: [70, 199, 393, 652, 882, 1254, 1691, 2192], 'crit*': [2, 3, 4, 5, 5, 5, 5, 5] }, helmet: { def: [28, 66, 121, 192, 279, 382, 501, 636], maxHp: [56, 155, 302, 498, 743, 1036, 1378, 1768] }, armor: { def: [42, 111, 212, 345, 511, 709, 939, 1202], maxHp: [126, 332, 665, 1112, 1671, 2344, 3131, 4031] }, gloves: { atk: [7, 28, 60, 105, 162, 232, 313, 407], atkSpeed: [3.5, 11.1, 22.7, 38.3, 58, 81.8, 109.6, 141.4] }, belt: { maxHp: [42, 122, 242, 402, 604, 845, 1127, 1450], def: [7, 22, 45, 77, 116, 164, 219, 283] }, boots: { def: [21, 55, 106, 172, 255, 354, 470, 601], moveSpeed: [17.3, 21.4, 25.7, 30.1, 34.8, 39.7, 44.8, 50.1] }, necklace: { maxMp: [42, 100, 181, 287, 418, 572, 751, 955], crit: [2, 3, 4, 5, 5, 5, 5, 5] }, ring: { maxHp: [70, 199, 393, 652, 975, 1363, 1816, 2334] }, scabbard: { def: [14, 39, 76, 125, 186, 259, 344, 442], hpRegen: [2.1, 5.5, 10.6, 17.2, 25.5, 35.4, 47, 60.1] }, orb: { atk: [7, 22, 45, 77, 116, 164, 219, 283], mpRegen: [2.1, 5.5, 10.6, 17.2, 25.5, 35.4, 47, 60.1] }, pouch: { atk: [6, 11, 30, 57, 93, 136, 188, 248], critDmg: [14, 33.2, 60.5, 95.8, 139.3, 190.8, 250.5, 318.2] } }, extra: { atk: [11, 19, 28, 36, 45, 53, 62, 70], def: [19, 32, 46, 59, 73, 86, 100, 113], maxHp: [125, 226, 327, 428, 530, 631, 732, 833], maxMp: [84, 152, 219, 287, 354, 422, 489, 557], crit: [1.2, 1.8, 2.4, 3, 3, 3, 3, 3], critDmg: [24.5, 32.9, 41.3, 49.8, 58.2, 66.6, 75.1, 83.5], atkSpeed: [12.3, 15.7, 19.1, 22.4, 25.8, 29.2, 32.6, 35.9], moveSpeed: [16.5, 19.9, 23.3, 26.7, 30, 33.4, 36.8, 40.1], hpRegen: [6.4, 9.8, 13.2, 16.5, 19.9, 23.3, 26.7, 30], mpRegen: [6.4, 9.8, 13.2, 16.5, 19.9, 23.3, 26.7, 30], cdr: [1.9, 2.2, 2.6, 3, 3.4, 3.7, 4.1, 4.5], buffDur: [1.9, 2.2, 2.6, 3, 3.4, 3.7, 4.1, 4.5], armorPen: [1.9, 2.2, 2.6, 3, 3.4, 3.7, 4.1, 4.5], dotRate: [3.8, 4.4, 5.2, 6, 6.8, 7.4, 8.2, 9] } };
{
  const want: Record<string, Record<string, number[]>> = { extra: D.extra, ...D.main };
  let same = Object.keys(want).length === T1_GROUPS.length;
  for (const g of T1_GROUPS) {
    const rows = Object.keys(want[g] ?? {}).map((r) => (r === 'crit*' ? 'lockedCrit' : r));
    if (JSON.stringify(rows) !== JSON.stringify(t1Rows(g))) same = false;
    for (const [r, v] of Object.entries(want[g] ?? {})) {
      if (JSON.stringify(CODE_T1[g][(r === 'crit*' ? 'lockedCrit' : r) as StatKey]) !== JSON.stringify(v)) same = false;
    }
  }
  ok(same, 'code table = the mockup numbers, every group, row and band');
  ok(CODE_T1_ON && JSON.stringify(codeStatT1().rarity) === '[60,70,80,90,100]', 'code: switch on, rarity 60/70/80/90/100');
}

/** Row i's whole range (lo, hi) and T1 top (stored value). */
const range = (baseId: string, rar: Item['rarity'], lv: number, stats: StatKey[], i: number) => {
  const r = rowRanges(baseId, rar, lv, stats)![i];
  return { lo: r.lo, hi: r.hi, top: tierRanges(stats[i], lv, r.lo, r.hi)[0].max };
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

// ---- ranges with the code table
applyBalance({});
ok(range('weapon_9', 'legendary', 40, ['atk', 'crit'], 0).top === 652, 'legendary weapon Lv40 ATK T1 top 652');
ok(range('weapon_8', 'legendary', 31, ['atk', 'crit'], 0).top === 652, 'the whole band shares it: another kind at Lv31 also 652');
ok(range('weapon_1', 'legendary', 1, ['atk', 'crit'], 0).top === 70, 'Lv1 Short Sword legendary = band 1–10 number 70');
ok(range('weapon_9', 'legendary', 40, ['atk', 'crit'], 1).top === 5, 'weapon locked crit (row lockedCrit) 5 at Lv31–40');
ok(range('weapon_9', 'legendary', 40, ['atk', 'crit', 'crit'], 2).top === 3, 'a second crit line on a weapon is an extra: 3');
ok(range('gloves_4', 'legendary', 80, ['atk', 'atkSpeed'], 1).top === 141.4, 'gloves Lv80 attack speed 141.4 (band 71–80)');
ok(range('pouch_1', 'legendary', 40, ['atk', 'critDmg'], 1).top === 95.8 && range('orb_1', 'legendary', 40, ['atk', 'mpRegen'], 1).top === 17.2
  && range('scabbard_1', 'legendary', 40, ['def', 'hpRegen'], 1).top === 17.2, 'off-hand per class: pouch / orb / scabbard tables');
ok(range('sandals', 'legendary', 80, ['def', 'moveSpeed'], 1).top === 50.1, 'boots move speed from the table (no growth)');
ok(range('ring_copper', 'legendary', 80, ['maxHp'], 0).top === 833, 'ring without own stats: maxHp is an extra (833)');
ok(range('weapon_9', 'legendary', 10, ['atk'], 0).hi === 70 && range('weapon_9', 'legendary', 11, ['atk'], 0).hi === 199, 'band edge Lv10 → Lv11');
{
  const leg = range('helm', 'legendary', 55, ['def', 'maxHp'], 1);
  const pct = RARITIES.map((r) => range('helm', r, 55, ['def', 'maxHp'], 1).hi / leg.hi);
  ok(pct.every((p, i) => near(p, [0.6, 0.7, 0.8, 0.9, 1][i])), `rarity % of the top: ${pct.map((p) => p.toFixed(2)).join('/')}`);
  ok(near(leg.lo, leg.hi * 0.4), 'lowest roll = 40% of the top (tier table floor)');
}
{
  // Stat multiplier still scales the table.
  applyBalance({ itemStatMult: { atk: 0.5 } } as BalanceTuning);
  const half = range('weapon_9', 'legendary', 40, ['atk'], 0).hi;
  applyBalance({});
  ok(near(half, 326), 'item stat multiplier ×0.5 → 326');
}
{
  const e = expectedItemStats('weapon_9', 'legendary', 40)!;
  ok(e.atk! > 652 * 0.4 && e.atk! < 652, `Power reference uses the table (avg ATK ${e.atk!.toFixed(1)})`);
}

// ---- new drops, rerolls, tooltip
{
  let good = true;
  for (let i = 0; i < 2000; i++) {
    const it = rollItem(Math.random, 1 + (i % 80), CLASS_IDS[i % 3], i % 4 === 0 ? 1.5 : 0, undefined, RARITIES[i % 5]);
    const r = lineRanges(it)!;
    if (it.t1K !== '1' || it.mvG !== undefined) good = false;
    it.lines!.forEach((l, k) => {
      const t = tierRanges(l.stat, it.level, r[k].lo, r[k].hi)[l.tier - 1];
      if (l.value < t.min - 1e-9 || l.value > t.max + 1e-9 || t.min !== l.min || t.max !== l.max || l.cv) good = false;
    });
    if (i % 7 === 0) {
      rerollValues(it);
      rerollStat(it);
      const r2 = lineRanges(it)!;
      it.lines!.forEach((l, k) => { if (l.value > r2[k].max + 1e-9 || l.cv) good = false; });
      if (it.t1K !== '1') good = false;
    }
    const before = JSON.stringify(it);
    upgradeItem(it);
    if (JSON.stringify(it) !== before) good = false;
  }
  ok(good, '2000 drops + rerolls: inside the table ranges, stamped t1K 1, no cv / mvG, loading changes nothing');
  const g = makeItem('gloves_4', 'legendary', 75, 'sword')!;
  const info = lineTierInfo(g, 1)!;
  ok(info.bands[4].max === 141.4 && info.bands[0].max === tierRanges('atkSpeed', 75, 141.4 * 0.6 * 0.4, 141.4 * 0.6)[0].max, 'tooltip rarity bands from the table');
}

// ---- old items: tier and place in the tier kept
/** Items as saved under the old formula, at every slot, level band and tier. */
function oldItems(): Item[] {
  applyBalance(OFF);
  const out: Item[] = [];
  const kinds = ['weapon_9', 'weapon_1', 'gloves_4', 'necklace_4', 'sandals', 'pouch_4', 'orb_1', 'scabbard_3', 'ring_copper', 'beach_gloves', 'sea_king_boots', 'helm', 'magma_plate', 'belt_2'];
  let n = 0;
  for (const id of kinds) for (const lv of [3, 18, 35, 47, 66, 80]) for (const rar of RARITIES) {
    const it = makeItem(id, rar, lv, CLASS_IDS[n++ % 3], () => ((n * 7919) % 1000) / 1000 + 0.0001);
    if (it) out.push(it);
  }
  return out;
}
const olds = oldItems();
ok(olds.length > 300 && olds.every((it) => !it.t1K), `old-formula items: ${olds.length}, none stamped t1K`);
const pos = (v: number, lo: number, hi: number) => (hi > lo ? (v - lo) / (hi - lo) : 0.5);
{
  applyBalance({});
  let tiersKept = true, inRange = true, place = 0, worst = 0;
  const moved = olds.map((o) => {
    const it = structuredClone(o);
    upgradeItem(it);
    const r = lineRanges(it)!;
    it.lines!.forEach((l, i) => {
      const was = o.lines![i];
      if (l.tier !== was.tier) tiersKept = false;
      const t = tierRanges(l.stat, it.level, r[i].lo, r[i].hi)[l.tier - 1];
      if (l.value < t.min - 1e-9 || l.value > t.max + 1e-9 || l.min !== t.min || l.max !== t.max || l.cv) inRange = false;
      const d = Math.abs(pos(l.value, l.min, l.max) - pos(was.value, was.min, was.max));
      // One rounding step of the new range.
      const step = l.stat === 'atk' || l.stat === 'def' || l.stat === 'maxHp' || l.stat === 'maxMp' ? 1 : 0.1;
      if (l.max > l.min && d > step / (l.max - l.min) + 0.5 / Math.max(1, (was.max - was.min) / step) + 1e-6) place++;
      worst = Math.max(worst, d);
    });
    return it;
  });
  ok(tiersKept, 'switch on: every line keeps its tier');
  ok(inRange, 'switch on: every value inside its tier range of the table, labels redone, no cv');
  ok(place === 0, `switch on: place in the tier kept (biggest shift ${worst.toFixed(3)})`);
  ok(moved.every((it) => it.t1K === '1' && it.mvG === undefined), 'converted items stamped t1K 1, mvG dropped');
  const lowGloves = moved.find((it) => it.baseId === 'gloves_4' && it.level === 80 && it.rarity === 'legendary')!;
  ok(lowGloves.lines![1].value <= 141.4, `Lv80 legendary gloves attack speed now ≤ 141.4 (${lowGloves.lines![1].value})`);
  const again = moved.map((it) => JSON.stringify(upgradeItem(structuredClone(it))));
  ok(again.every((s, i) => s === JSON.stringify(moved[i])), 'loading again changes nothing (idempotent)');

  // One cell edited: only items that use it move.
  const cell: StatT1Tuning = { cells: { 'gloves.atkSpeed.7': 70 } };
  applyBalance(on(cell));
  let onlyThose = true, halved = true;
  for (const it of moved) {
    const c = structuredClone(it);
    upgradeItem(c);
    const uses = it.baseId.endsWith('gloves') || it.baseId.startsWith('gloves');
    const inBand = it.level > 70;
    if (uses && inBand) {
      if (c.t1K !== '1;gloves.atkSpeed.7=70') halved = false;
      const l = c.lines![1];
      if (l.stat !== 'atkSpeed' || l.tier !== it.lines![1].tier || l.max > 70 * (RARITIES.indexOf(it.rarity) * 0.1 + 0.6) + 0.1) halved = false;
      if (c.lines![0].value !== it.lines![0].value) halved = false;
    } else if (JSON.stringify(c) !== JSON.stringify(it)) onlyThose = false;
  }
  ok(onlyThose, 'one cell edited: items not using it stay byte-for-byte the same');
  ok(halved, 'one cell edited: Lv71–80 gloves attack speed moved into the new range, other line untouched');

  // Rarity % edited: only that rarity.
  applyBalance(on({ rarity: [60, 70, 80, 90, 50] }));
  let rarOk = true;
  for (const it of moved) {
    const c = upgradeItem(structuredClone(it));
    if ((it.rarity === 'legendary') !== (JSON.stringify(c) !== JSON.stringify(it))) rarOk = false;
  }
  ok(rarOk, 'rarity % edited: only items of that rarity change');

  // Off again: back to the old formula ranges, tiers kept, mvG / crit cv stamped like a new old-formula roll.
  applyBalance(OFF);
  let back = true, drift = 0;
  const offs = moved.map((it) => upgradeItem(structuredClone(it)));
  offs.forEach((c, k) => {
    const o = olds[k];
    if (c.t1K !== undefined) back = false;
    if ((c.baseId === 'sandals' || c.baseId === 'sea_king_boots') && c.mvG === undefined) back = false;
    c.lines!.forEach((l, i) => {
      if (l.tier !== o.lines![i].tier || l.min !== o.lines![i].min || l.max !== o.lines![i].max) back = false;
      if (l.stat === 'crit' && l.cv !== 1) back = false;
      drift = Math.max(drift, Math.abs(l.value - o.lines![i].value) / Math.max(1e-9, o.lines![i].max - o.lines![i].min + (l.stat === 'atk' || l.stat === 'def' || l.stat === 'maxHp' || l.stat === 'maxMp' ? 1 : 0.1)));
    });
  });
  ok(back, 'switch off: back to the old ranges (same tiers and min–max as before), mvG and crit cv stamped, no t1K');
  ok(drift <= 1, `on → off round trip stays in the same tier, near the old value (worst ${drift.toFixed(2)} of a tier)`);
}

// ---- checking tuning
{
  ok('error' in checkStatT1Tuning({ cells: { 'gloves.nope.1': 3 } }, true), 'strict: unknown cell is an error');
  ok('error' in checkStatT1Tuning({ cells: { 'gloves.atk.9': 3 } }, true), 'strict: band out of range is an error');
  ok('error' in checkStatT1Tuning({ rarity: [60, 70, 80, 90] }, true), 'strict: rarity needs 5 numbers');
  ok('error' in checkStatT1Tuning({ cells: { 'weapon.atk.0': -1 } }, true), 'strict: a negative cell is an error');
  const c = checkStatT1Tuning({ on: true, rarity: [60, 70, 80, 90, 100], cells: { 'weapon.atk.0': 70, 'weapon.lockedCrit.3': 4.04, 'extra.atk.2': 30.4 } }, true);
  ok('tuning' in c && JSON.stringify(c.tuning) === '{"cells":{"extra.atk.2":30,"weapon.lockedCrit.3":4}}', `code values left out, cells rounded like the stat (${JSON.stringify('tuning' in c ? c.tuning : c)})`);
  const lax = checkStatT1Tuning({ cells: { 'x.y.1': 3, 'ring.maxHp.0': 80 } }, false);
  ok('tuning' in lax && JSON.stringify(lax.tuning) === '{"cells":{"ring.maxHp.0":80}}', 'not strict: bad cells dropped, good ones kept');
  // The /admin page checks its whole merged draft (the full table form): it must pass and give only the differences.
  const merged = mergeBalance({ statT1: { cells: { 'pouch.critDmg.7': 150 } } });
  const mc = checkBalance(merged, true);
  ok(!!mc.tuning && JSON.stringify(mc.tuning.statT1) === '{"cells":{"pouch.critDmg.7":150}}', `a whole merged balance passes the strict check (${mc.error ?? JSON.stringify(mc.tuning?.statT1)})`);
  const plain = checkBalance(mergeBalance({}), true);
  ok(!!plain.tuning && plain.tuning.statT1 === undefined, 'the code balance merged and checked = no T1 changes');
  const t = checkBalance({ statT1: { on: false } }, true);
  ok(!!t.tuning && t.tuning.statT1?.on === false, 'balance check keeps statT1');
  // The general balance save never changes the table (only its own endpoint).
  const before: BalanceTuning = { statT1: { cells: { 'ring.maxHp.0': 80 } } };
  const next = withStatT1(checkBalance({ critCap: 90 }, true).tuning!, before.statT1);
  ok(JSON.stringify(next.statT1) === JSON.stringify(before.statT1) && next.critCap === 90, 'withStatT1 keeps the table in use under a normal save');
  ok(withStatT1({ critCap: 90 }, undefined).statT1 === undefined, 'withStatT1 with none = the code table');
}

applyBalance({});
finish('stat-t1');
