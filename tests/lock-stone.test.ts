// The stat lock stone (หินกันเปลี่ยนสเตตัส, owner 2026-12-02): locked lines are kept through the blacksmith's rerolls,
// the server (Sim.reroll + checkLocks) refuses anything wrong and takes the stones and gold by the /admin tables.
// Runs on the shared rules the server runs, no server.
import { applyBalance, checkBalance } from '../src/shared/balance';
import { CASH_STONE_PRICE, CASH_STONES } from '../src/shared/cashShop';
import { lineRanges, makeItem, statRerollOdds } from '../src/shared/data/items';
import { checkLocks, lockable, lockedRerollCost, lockStones, maxLocks } from '../src/shared/data/lockRules';
import { rerollCost, type RerollKind } from '../src/shared/data/reroll';
import { REROLL_STONE, STONE_NAME } from '../src/shared/data/stones';
import { ZONES } from '../src/shared/data/zones';
import { codeLock } from '../src/shared/lockTuning';
import { newCharacterData, type Player } from '../src/shared/sim/Player';
import { Sim } from '../src/shared/sim/Sim';
import { BLACKSMITH_STONES, type Item, type StatLine } from '../src/shared/types';
import { finish, ok } from './check';

applyBalance({});
ok(STONE_NAME.lock === 'หินกันเปลี่ยนสเตตัส', 'the stone has its name');
ok(BLACKSMITH_STONES.includes('lock'), 'a blacksmith stone (boss drop, item picker, daily login)');
ok((CASH_STONES as readonly string[]).includes('lock') && CASH_STONE_PRICE.lock === 350, 'sold in the cash shop for 350 crystals');
const code = codeLock();
ok(code.stones.slice(0, 4).join() === '1,2,4,8' && code.gold.slice(0, 4).join() === '2,3,4,5', 'code tables: stones 1/2/4/8, gold ×2/×3/×4/×5');
ok(code.maxLock === 4 && code.bossPct === 5, 'code: lock up to 4 lines, bosses drop 5% per key');

const sim = new Sim(Object.values(ZONES)[0]);
const data = newCharacterData('T', 'sword');
data.level = 40;
data.gold = 100_000_000;
const leg = makeItem('weapon_3', 'legendary', 40, 'sword')!;
const common = makeItem('weapon_3', 'common', 40, 'sword')!;
data.bag = [leg, common];
const p = sim.addPlayer(data);
const near = (sim as unknown as { near(p: Player, id: string): boolean }).near.bind(sim);
outer: for (let x = -80; x <= 80; x++) for (let z = -80; z <= 80; z++) {
  p.x = x;
  p.z = z;
  if (near(p, 'blacksmith')) break outer;
}
ok(near(p, 'blacksmith'), 'standing at the blacksmith');
// Plenty of reroll stones (the bag holds 30 slots of 20 in the usable tab).
for (let i = 0; i < 5; i++) p.addStones('reroll_values', 20);
for (let i = 0; i < 6; i++) p.addStones('reroll_stat', 20);
ok(p.stoneCount('reroll_stat') === 120, 'test: 120 stat reroll stones');

const ranges = lineRanges(leg)!;
const extras = ranges.map((r, i) => (r.main ? -1 : i)).filter((i) => i >= 0);
const mains = ranges.map((r, i) => (r.main ? i : -1)).filter((i) => i >= 0);
ok(extras.length === 4 && mains.length >= 1, `legendary: 4 extra lines + ${mains.length} main`);
const copy = (l: StatLine[]) => JSON.stringify(l);
const same = (a: StatLine | undefined, b: StatLine | undefined) => JSON.stringify(a) === JSON.stringify(b);

/** One reroll from the Sim with the cooldown skipped; also what it took. */
function roll(item: Item, kind: RerollKind, locks?: unknown) {
  p.forgeAt = -Infinity;
  const before = { gold: p.gold, lock: p.stoneCount('lock'), stone: p.stoneCount(REROLL_STONE[kind]), lines: copy(item.lines!) };
  const out = sim.reroll(p, item.uid, kind, locks);
  return {
    out,
    goldTaken: before.gold - p.gold,
    lockTaken: before.lock - p.stoneCount('lock'),
    stoneTaken: before.stone - p.stoneCount(REROLL_STONE[kind]),
    untouched: before.gold === p.gold && before.lock === p.stoneCount('lock') && before.stone === p.stoneCount(REROLL_STONE[kind]) && before.lines === copy(item.lines!),
  };
}

// ---- no locks = the old reroll, no lock stone needed
let r = roll(leg, 'values');
ok(r.out !== null && r.lockTaken === 0 && r.stoneTaken === 1 && r.goldTaken === rerollCost(leg, 'values'), 'no locks: plain reroll, plain price');
r = roll(leg, 'values', []);
ok(r.out !== null && r.lockTaken === 0, 'an empty lock list is a plain reroll too');

// ---- not enough lock stones: refused, nothing taken
r = roll(leg, 'values', [0, 2]);
ok(r.out === null && r.untouched, 'locks without lock stones: refused, nothing taken');
p.addStones('lock', 1);
r = roll(leg, 'values', [0, 2]);
ok(r.out === null && r.untouched, '2 locks with 1 lock stone (needs 2): refused');
p.addStones('lock', 19);

// ---- values: locked lines kept exactly, stones and gold by the tables
for (let n = 1; n <= 4; n++) {
  const locks = [0, 1, 2, 3, 4, 5].slice(0, n).filter((i) => i < leg.lines!.length);
  if (locks.length !== n || n >= leg.lines!.length) continue;
  const was = leg.lines!.map((l) => ({ ...l }));
  const cost = lockedRerollCost(leg, 'values', n);
  r = roll(leg, 'values', locks);
  ok(r.out !== null, `values, ${n} locked: works`);
  ok(locks.every((i) => same(leg.lines![i], was[i])), `values, ${n} locked: the locked lines are kept exactly`);
  ok(r.lockTaken === [1, 2, 4, 8][n - 1] && r.lockTaken === lockStones(n), `values, ${n} locked: ${lockStones(n)} lock stones taken`);
  ok(r.stoneTaken === 1, `values, ${n} locked: still one reroll stone`);
  ok(r.goldTaken === cost && cost === Math.round(rerollCost(leg, 'values') * [2, 3, 4, 5][n - 1]), `values, ${n} locked: gold ×${[2, 3, 4, 5][n - 1]}`);
  p.addStones('lock', r.lockTaken);
}

// ---- values: every line locked / too many / bad numbers: refused, nothing taken
const all = leg.lines!.map((_, i) => i);
ok(maxLocks(leg, 'values') === Math.min(4, all.length - 1), 'values: up to 4 locks, one line always left');
ok(roll(leg, 'values', all).out === null, 'values: every line locked is refused');
ok(roll(leg, 'values', all.slice(0, 5)).untouched, 'values: 5 locks (over the max 4) refused, nothing taken');
for (const bad of [[-1], [99], [1.5], ['0'], [0, 0], 'x', { 0: 1 }, [null], [NaN]]) {
  ok(roll(leg, 'values', bad).untouched, `values: bad locks ${JSON.stringify(bad)} refused, nothing taken`);
}

// ---- stat: only extra lines may be locked; the locked ones are never picked
ok(lockable(leg, 'stat').join() === extras.join(), 'stat: only the extra lines can be locked');
ok(roll(leg, 'stat', [mains[0]]).untouched, 'stat: locking a main line is refused');
ok(roll(leg, 'stat', extras).untouched, 'stat: all 4 extras locked is refused (nothing could change)');
const keep = extras.slice(0, 3);
const free = extras[3];
let kept = true;
let tookRight = true;
for (let i = 0; i < 40; i++) {
  const was = leg.lines!.map((l) => ({ ...l }));
  r = roll(leg, 'stat', keep);
  if (!r.out) {
    kept = false;
    break;
  }
  if (!leg.lines!.every((l, k) => k === free || same(l, was[k]))) kept = false;
  if (r.lockTaken !== 4 || r.stoneTaken !== 1 || r.goldTaken !== Math.round(rerollCost(leg, 'stat') * 4)) tookRight = false;
  p.addStones('lock', 4);
}
ok(kept, 'stat, 3 extras locked: only the free extra line ever changes (40 rolls)');
ok(tookRight, 'stat, 3 locked: 4 lock stones + 1 stat stone + gold ×4 every time');
const odds = statRerollOdds(leg, keep);
ok(Math.abs(odds.stats.reduce((s, x) => s + x.chance, 0) - 1) < 1e-9, 'the odds table with locks still adds up to 100%');

// ---- stat on a common (no extras): its own lines may be locked, one left
const cr = lineRanges(common)!;
ok(cr.every((x) => x.main) && common.lines!.length >= 2, 'common: only main lines');
ok(lockable(common, 'stat').length === common.lines!.length, 'common, stat: every line can be locked (the reroll picks among them)');
const cFree = common.lines!.length - 1;
const cKeep = common.lines!.map((_, i) => i).filter((i) => i !== cFree);
let cKept = true;
for (let i = 0; i < 20; i++) {
  const was = common.lines!.map((l) => ({ ...l }));
  r = roll(common, 'stat', cKeep);
  if (!r.out || !common.lines!.every((l, k) => k === cFree || same(l, was[k]))) cKept = false;
  p.addStones('lock', r.lockTaken);
}
ok(cKept, 'common, stat: the locked main lines are kept');
ok(roll(common, 'stat', common.lines!.map((_, i) => i)).untouched, 'common, stat: every line locked is refused');

// ---- /admin switches
applyBalance({ lock: { stat: false } });
ok(roll(leg, 'stat', [extras[0]]).untouched, 'stat switched off: locks refused');
ok(roll(leg, 'stat').out !== null, 'stat switched off: a plain stat reroll still works');
ok(roll(leg, 'values', [0]).out !== null, 'stat switched off: values locks still work');
applyBalance({ lock: { values: false } });
ok(roll(leg, 'values', [0]).untouched, 'values switched off: locks refused');
applyBalance({ lock: { on: false } });
ok(roll(leg, 'stat', [extras[0]]).untouched && roll(leg, 'values', [0]).untouched, 'whole system off: locks refused in both');
ok(checkLocks(leg, 'values', []) !== null && maxLocks(leg, 'values') === 0, 'system off: no lock may be ticked, plain rerolls fine');
applyBalance({ lock: { maxLock: 1, stones: [3, 2, 4, 8, 16, 32], gold: [1.5, 3, 4, 5, 6, 7] } });
ok(roll(leg, 'values', [0, 1]).untouched, 'max 1 lock: 2 locks refused');
r = roll(leg, 'values', [1]);
ok(r.out !== null && r.lockTaken === 3 && r.goldTaken === Math.round(rerollCost(leg, 'values') * 1.5), 'tuned tables: 3 stones and gold ×1.5 for one lock');
p.addStones('lock', 3);
applyBalance({});

// ---- the /admin check
const chk = (lock: unknown) => checkBalance({ lock }, true);
ok('error' in chk({ stones: [1, 2, 3] }), 'admin: a stone table of the wrong length is refused');
ok('error' in chk({ stones: [0, 2, 4, 8, 16, 32] }), 'admin: 0 stones refused (1–999)');
ok('error' in chk({ gold: [0.5, 3, 4, 5, 6, 7] }), 'admin: a gold multiplier under ×1 refused');
ok('error' in chk({ maxLock: 7 }) && 'error' in chk({ maxLock: 1.5 }), 'admin: max locks 1–6 whole');
ok('error' in chk({ bossPct: 101 }) && 'error' in chk({ on: 'yes' }) && 'error' in chk({ what: 1 }), 'admin: bad drop %, switch, unknown key refused');
const same1 = chk({ ...codeLock() });
ok('tuning' in same1 && same1.tuning?.lock === undefined, 'admin: the code values are not saved');
const diff = chk({ ...codeLock(), bossPct: 7.5, stat: false });
ok('tuning' in diff && JSON.stringify(diff.tuning?.lock) === '{"stat":false,"bossPct":7.5}', 'admin: only what differs is saved');
const loose = checkBalance({ lock: { bossPct: 500, maxLock: 2 } }, false);
ok('tuning' in loose && JSON.stringify(loose.tuning?.lock) === '{"maxLock":2}', 'a bad value read back from the DB is dropped, the rest kept');

finish('lock-stone');
