// The blacksmith's "สุ่มค่าหลัก" (owner 2026-12-05): one main row becomes a new stat; the item remembers which rows are main
// (StatLine.k) through loads and T1 table changes; the server (Sim.reroll) refuses anything wrong and takes gold + stones.
// Runs on the shared rules the server runs, no server.
import { applyBalance, checkBalance, currentBalance } from '../src/shared/balance';
import { CASH_STONE_PRICE, CASH_STONES } from '../src/shared/cashShop';
import { lineRanges, mainRerollOdds, mainRows, makeItem, rerollMain, rerollStat, upgradeItem } from '../src/shared/data/items';
import { checkLocks, lockable, lockStones, mainRerollDrop } from '../src/shared/data/lockRules';
import { REROLL_KINDS, rerollCost, type RerollKind } from '../src/shared/data/reroll';
import { REROLL_STONE, STONE_NAME } from '../src/shared/data/stones';
import { ZONES } from '../src/shared/data/zones';
import { codeMainReroll } from '../src/shared/mainRerollTuning';
import { newCharacterData, type Player } from '../src/shared/sim/Player';
import { Sim } from '../src/shared/sim/Sim';
import { BLACKSMITH_STONES, STAT_KEYS, type Item, type StatKey, type StatLine } from '../src/shared/types';
import { finish, ok } from './check';

applyBalance({});
/** Every new stat weighted 0 but `only`. */
const only = (stat: StatKey) => Object.fromEntries(STAT_KEYS.map((k) => [k, k === stat ? 1 : 0]));
const copy = (l: StatLine[] | undefined) => JSON.stringify(l);

// ---- the stone, the price, the code numbers
ok(STONE_NAME.reroll_main === 'หินสุ่มค่าหลัก' && REROLL_STONE.main === 'reroll_main', 'the stone has its name and is the menu\'s stone');
ok(BLACKSMITH_STONES.includes('reroll_main') && REROLL_KINDS.includes('main'), 'a blacksmith stone, and a reroll kind');
ok((CASH_STONES as readonly string[]).includes('reroll_main') && CASH_STONE_PRICE.reroll_main === 150, 'cash shop 150 crystals');
const code = codeMainReroll();
ok(code.on && code.gold === 10 && code.bossPct === 5, 'code: on, gold ×10, bosses 5% per key');
ok(mainRerollDrop() === 0.05, 'bosses drop it 5% per key');
const leg = makeItem('weapon_3', 'legendary', 40, 'sword')!;
ok(rerollCost(leg, 'main') === Math.round((15 + 40 * 6) * 10 * 5), 'gold = (15 + iLv × 6) × 10 × rarity');

// ---- the rule: a weapon's ATK and crit rows are the main rows; only one of them changes, extras never
ok(mainRows(leg).join() === '0,1', 'weapon: ATK (main) and crit (locked line) are the main rows');
ok(lockable(leg, 'main').join() === '0,1', 'main reroll: the main rows can be locked');
let extrasKept = true;
let oneChanged = true;
for (let i = 0; i < 60; i++) {
  const it = structuredClone(leg);
  const was = it.lines!.map((l) => ({ ...l }));
  const at = rerollMain(it);
  if (at !== 0 && at !== 1) oneChanged = false;
  if (!it.lines!.every((l, k) => k < 2 || copy([l]) === copy([was[k]]))) extrasKept = false;
  if (!it.lines!.every((l, k) => k === at || l.stat === was[k].stat)) oneChanged = false;
  if (it.lines![0].k !== 'm' || it.lines![1].k !== 'l' || it.lines!.slice(2).some((l) => l.k)) oneChanged = false;
}
ok(extrasKept, 'main reroll never touches the extra rows (60 rolls)');
ok(oneChanged, 'exactly one main row changes; main rows get their markers m / l, extras none');

// ---- ATK → DEF: the row stays main, measured on its own row; an extra ATK is not promoted
applyBalance({ affixWeight: only('atk') });
const w = makeItem('weapon_3', 'legendary', 40, 'sword')!;
applyBalance({ mainReroll: { weight: only('def') } });
ok(w.lines![2].stat === 'atk', 'test weapon: its first extra is ATK');
const at = rerollMain(w, Math.random, [1]);
ok(at === 0 && w.lines![0].stat === 'def' && w.lines![0].k === 'm', 'ATK → DEF with the crit row locked: row 0 is DEF, marked main');
let r = lineRanges(w)!;
ok(r[0].main && r[1].main && !r[2].main, 'DEF row is main, crit row main, the extra ATK stays extra');
ok(r[0].hi > 0 && w.lines![0].value >= r[0].min && w.lines![0].value <= r[0].max, 'DEF row rolled inside its range');
const extraDef = lineRanges({ ...structuredClone(w), lines: [...w.lines!, { stat: 'def', value: 1, tier: 5, min: 0, max: 0 }] })!.at(-1)!;
ok(Math.abs(extraDef.hi - r[0].hi) < 1e-9, 'a weapon has no DEF main row in the T1 table: DEF uses the extra row\'s numbers');
// Saved and loaded back: nothing changes.
const saved = JSON.parse(JSON.stringify(w)) as Item;
upgradeItem(saved);
ok(copy(saved.lines) === copy(w.lines), 'a reload keeps the lines and markers exactly');
// The T1 table edited (extra DEF band Lv31–40 doubled): the DEF main row follows that cell, keeps its tier and stays main.
const oldTier = w.lines![0].tier;
applyBalance({ mainReroll: { weight: only('def') }, statT1: { cells: { 'extra.def.3': 2 * (r[0].hi / 1) } } });
const moved = JSON.parse(JSON.stringify(w)) as Item;
upgradeItem(moved);
r = lineRanges(moved)!;
ok(moved.lines![0].stat === 'def' && moved.lines![0].k === 'm' && moved.lines![0].tier === oldTier, 'T1 cell edit: the DEF row keeps stat, marker and tier');
ok(r[0].main && !r[2].main && moved.lines![2].stat === 'atk', 'T1 cell edit: still main / extra as before');
ok(moved.lines![0].value >= r[0].min && moved.lines![0].value <= r[0].max, 'T1 cell edit: the DEF value moved into its new range');
// T1 table switched off and on again: markers kept, ranges never 0.
applyBalance({ statT1: { on: false } });
const off = JSON.parse(JSON.stringify(w)) as Item;
upgradeItem(off);
r = lineRanges(off)!;
ok(off.lines![0].k === 'm' && r[0].main && r[0].hi > 0, 'T1 off (old formula): the DEF main row has a real range');
applyBalance({});
upgradeItem(off);
ok(off.lines![0].k === 'm' && off.lines![0].stat === 'def' && lineRanges(off)![0].main, 'T1 back on: still a DEF main row');

// "สุ่มสเตตัส" on a marked item: the DEF main row is never picked.
applyBalance({});
let statKeepsMain = true;
for (let i = 0; i < 40; i++) {
  const it = structuredClone(w);
  rerollStat(it);
  if (copy(it.lines!.slice(0, 2)) !== copy(w.lines!.slice(0, 2))) statKeepsMain = false;
}
ok(statKeepsMain, 'stat reroll on a main-rerolled item still leaves the main rows alone');

// ---- the weapon's crit row → crit again: the locked-crit cell, same range as before
applyBalance({ mainReroll: { weight: only('crit') } });
const c = makeItem('weapon_3', 'legendary', 40, 'sword')!;
const critBefore = lineRanges(c)![1];
rerollMain(c, Math.random, [0]);
const critAfter = lineRanges(c)![1];
ok(c.lines![1].stat === 'crit' && c.lines![1].k === 'l' && Math.abs(critBefore.hi - critAfter.hi) < 1e-9, 'crit row rolled to crit: still the weapon\'s locked-crit numbers');
applyBalance({ mainReroll: { weight: only('maxHp') } });
rerollMain(c, Math.random, [0]);
ok(c.lines![1].stat === 'maxHp' && c.lines![1].k === 'l' && lineRanges(c)![1].main, 'crit row → HP: still a main row');
// Repeats allowed: ATK → ATK.
applyBalance({ mainReroll: { weight: only('atk') } });
const a = makeItem('weapon_3', 'legendary', 40, 'sword')!;
rerollMain(a, Math.random, [1]);
ok(a.lines![0].stat === 'atk', 'the row may get the stat it had');
const odds = mainRerollOdds(a);
ok(odds.stats.find((s) => s.stat === 'atk')!.chance === 1 && Math.abs(odds.tiers.reduce((x, y) => x + y, 0) - 1) < 1e-9, 'odds table follows the weights and adds up');
applyBalance({});

// ---- the server: Sim.reroll checks everything and takes gold + stones
const sim = new Sim(Object.values(ZONES)[0]);
const data = newCharacterData('T', 'sword');
data.level = 40;
data.gold = 100_000_000;
const item = makeItem('weapon_3', 'legendary', 40, 'sword')!;
const copper = makeItem('ring_copper', 'legendary', 40, 'sword')!;
data.bag = [item, copper];
const p = sim.addPlayer(data);
const near = (sim as unknown as { near(p: Player, id: string): boolean }).near.bind(sim);
outer: for (let x = -80; x <= 80; x++) for (let z = -80; z <= 80; z++) {
  p.x = x;
  p.z = z;
  if (near(p, 'blacksmith')) break outer;
}
ok(near(p, 'blacksmith'), 'standing at the blacksmith');

function roll(it: Item, kind: RerollKind | string, locks?: unknown) {
  p.forgeAt = -Infinity;
  const before = { gold: p.gold, lock: p.stoneCount('lock'), stone: p.stoneCount('reroll_main'), lines: copy(it.lines) };
  const out = sim.reroll(p, it.uid, kind as RerollKind, locks);
  return {
    out,
    goldTaken: before.gold - p.gold,
    lockTaken: before.lock - p.stoneCount('lock'),
    stoneTaken: before.stone - p.stoneCount('reroll_main'),
    untouched: before.gold === p.gold && before.lock === p.stoneCount('lock') && before.stone === p.stoneCount('reroll_main') && before.lines === copy(it.lines),
  };
}

ok(roll(item, 'main').untouched, 'no main reroll stone: refused, nothing taken');
p.addStones('reroll_main', 20);
let x = roll(item, 'main');
ok(x.out !== null && x.stoneTaken === 1 && x.goldTaken === rerollCost(item, 'main') && x.lockTaken === 0, 'main reroll: 1 stone + gold ×10');
ok(roll(item, 'bogus').untouched, 'an unknown reroll kind is refused');
ok(roll(copper, 'main').untouched, 'a copper ring (no main rows) is refused');
ok(roll(item, 'main', [2]).untouched, 'locking an extra row in the main reroll is refused');
ok(roll(item, 'main', [0, 1]).untouched, 'locking every main row is refused (nothing could change)');
ok(roll(item, 'main', [0]).untouched, 'a lock without lock stones is refused');
p.addStones('lock', 5);
const keep = { ...item.lines![0] };
x = roll(item, 'main', [0]);
ok(x.out !== null && x.lockTaken === lockStones(1) && copy([item.lines![0]]) === copy([keep]), 'one main row locked: kept exactly, 1 lock stone taken');
ok(checkLocks(item, 'main', [1]) !== null && checkLocks(item, 'main', [3]) === null, 'checkLocks: main rows only');
applyBalance({ lock: { main: false } });
ok(roll(item, 'main', [0]).untouched && roll(item, 'main').out !== null, 'lock switched off for this menu: locks refused, plain reroll fine');
applyBalance({ mainReroll: { on: false } });
ok(roll(item, 'main').untouched && mainRerollDrop() === 0, 'menu switched off: refused, and bosses drop no stone');
p.addStones('reroll_values', 1);
ok(roll(item, 'values').out !== null, 'menu off: the other rerolls still work');
applyBalance({ mainReroll: { gold: 2.5 } });
x = roll(item, 'main');
ok(x.out !== null && x.goldTaken === Math.round((15 + 40 * 6) * 2.5 * 5), 'tuned gold multiplier ×2.5');
applyBalance({});
ok(currentBalance().mainReroll.on, 'back to the code numbers');

// ---- the /admin check
const chk = (mainReroll: unknown) => checkBalance({ mainReroll }, true);
ok('error' in chk({ gold: -1 }) && 'error' in chk({ gold: 1001 }), 'admin: gold multiplier 0–1000');
ok('error' in chk({ bossPct: 101 }) && 'error' in chk({ on: 'yes' }) && 'error' in chk({ what: 1 }), 'admin: bad drop %, switch, unknown key refused');
ok('error' in chk({ weight: { atk: 101 } }) && 'error' in chk({ weight: { nope: 1 } }), 'admin: weights 0–100 on known stats');
const same = chk({ ...codeMainReroll() });
ok('tuning' in same && same.tuning?.mainReroll === undefined, 'admin: the code values are not saved');
const diff = chk({ on: true, gold: 8, bossPct: 5, weight: { atk: 1, moveSpeed: 0 } });
ok('tuning' in diff && JSON.stringify(diff.tuning?.mainReroll) === '{"gold":8,"weight":{"moveSpeed":0}}', 'admin: only what differs is saved');
ok('error' in checkBalance({ lock: { main: 'no' } }, true), 'admin: the lock card\'s main switch is checked too');

finish('main-reroll');
