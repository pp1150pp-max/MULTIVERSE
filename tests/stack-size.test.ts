// Usable-tab stacks of 20 (owner 2026-11-29, /admin "จำนวนซ้อนต่อช่อง"): the limit, the one-time merge of old split
// stacks, lowering the number without losing anything, and the mail cap. Shared rules only, no server needed.
import { applyBalance, checkBalance } from '../src/shared/balance';
import { cleanBonus, BONUS_DEFAULT } from '../src/shared/daily';
import { CARD_IDS } from '../src/shared/data/cards';
import { stackLimit } from '../src/shared/data/potions';
import { MYSTERY_BOX_STACK, stoneStackMax, useStack } from '../src/shared/data/stones';
import { ZONES } from '../src/shared/data/zones';
import { cleanAttach, putAll } from '../src/shared/mail';
import { Player, newCharacterData, type CharacterData } from '../src/shared/sim/Player';
import { Sim } from '../src/shared/sim/Sim';
import { mergeStacks } from '../src/shared/sim/split';
import { cleanStash, newStash } from '../src/shared/sim/stash';
import { isStack, STONE_KINDS, type BagEntry } from '../src/shared/types';
import { finish, ok } from './check';

const hp = (count: number, extra: object = {}): BagEntry => ({ potion: 'hp', size: 'l', count, ...extra });
const stone = (count: number): BagEntry => ({ stone: 'enhance', count });
const box = (count: number): BagEntry => ({ stone: 'mystery_box', count });
/** The counts of every stack of one kind, in slot order. */
const counts = (list: readonly (BagEntry | null)[], like: BagEntry): number[] =>
  list.flatMap((e) => (isStack(e) && isStack(like) && ('potion' in like ? 'potion' in e && e.potion === like.potion && e.size === like.size : 'stone' in e && e.stone === like.stone) && !e.bound === !like.bound ? [e.count] : []));
const same = (a: number[], b: number[]) => JSON.stringify(a) === JSON.stringify(b);
const sim = new Sim(Object.values(ZONES)[0]);
const player = (data: CharacterData): Player => sim.addPlayer(data);
/** A save as it was before this change: gear tab empty, these in the usable tab, no `stacked` mark. */
const oldSave = (...use: (BagEntry | null)[]): CharacterData => ({
  ...newCharacterData('Old', 'sword'),
  bagSlots: { gear: 30, use: 30 },
  bag: [...Array<null>(30).fill(null), ...use, ...Array<null>(30 - use.length).fill(null)],
});
const U = 30;

// ---------------------------------------------------------- the limit
ok(useStack() === 20, 'the code stack size is 20');
ok([...STONE_KINDS, CARD_IDS[0], 'orb_1' as const].every((k) => stoneStackMax(k) === (k === 'mystery_box' ? 100 : 20)), 'stones, keys, scrolls, cards, orbs: 20; mystery box: 100');
ok(MYSTERY_BOX_STACK === 100 && stackLimit({ stone: 'mystery_box', count: 1 }) === 100 && stackLimit({ potion: 'mp', size: 's', count: 1 }) === 20, 'potions 20, mystery box still 100');
{
  const p = player(oldSave());
  ok(p.addPotions('hp', 'l', 20) && same(counts(p.bag, hp(1)), [20]), '20 potions fit one slot');
  ok(p.addPotions('hp', 'l', 1) && same(counts(p.bag, hp(1)), [20, 1]), 'the 21st goes to a new slot');
  ok(p.addStones('enhance', 21) && same(counts(p.bag, stone(1)), [20, 1]), 'stones: 20, then a new slot');
  ok(p.addStones('mystery_box', 101) && same(counts(p.bag, box(1)), [100, 1]), 'boxes: 100, then a new slot');
}

// ---------------------------------------------------------- old saves merge once
{
  const p = player(oldSave(hp(10), stone(10), hp(10), box(60), hp(10, { bound: true }), stone(10), box(60), hp(3)));
  // upgradeCharacter strips old `bound` marks from saves, so that stack merges with the plain ones.
  ok(same(counts(p.bag, hp(1)), [20, 13]), `old split potions merge into 20s on load, nothing lost (${counts(p.bag, hp(1))})`);
  ok(same(counts(p.bag, stone(1)), [20]) && (p.bag[U + 1] as { count: number }).count === 20 && !p.bag[U + 5], 'two ×10 stacks become one ×20 in the first one\'s slot, the other is emptied');
  ok(same(counts(p.bag, box(1)), [100, 20]), 'old box stacks fill up to 100');
  const data = p.toData();
  ok(data.stacked === true, 'the save is marked');
  const mirror = new Player(2, null as never, { ...oldSave(hp(5), hp(5)) });
  ok(same(counts(mirror.bag, hp(1)), [5, 5]), 'only the server's addPlayer merges: a mirror Player keeps the slots');
  // Split by hand afterwards: it stays split through the next load.
  p.bag.fill(null);
  p.bag[U] = hp(5);
  p.bag[U + 1] = hp(5);
  ok(same(counts(player(structuredClone(p.toData())).bag, hp(1)), [5, 5]), 'a stack the player split stays split on the next load');
  p.sortBag('rarity', true);
  ok(same(counts(p.bag, hp(1)), [10]), 'the sort button merges it');
}
{
  const items = [hp(10), stone(10), hp(10), stone(10), box(100)];
  const s = cleanStash({ size: 30, gold: 5, items });
  ok(same(counts(s.items, hp(1)), [20]) && same(counts(s.items, stone(1)), [20]) && same(counts(s.items, box(1)), [100]) && s.stacked === true, 'an old stash merges once');
  const again = cleanStash({ size: 30, gold: 0, items: [hp(5), hp(5)], stacked: true });
  ok(same(counts(again.items, hp(1)), [5, 5]), 'a merged stash keeps later splits');
  const mixed: (BagEntry | null)[] = [hp(4, { bound: true }), hp(4), hp(4, { bound: true })];
  mergeStacks(mixed);
  ok(same(counts(mixed, hp(1, { bound: true })), [8]) && same(counts(mixed, hp(1)), [4]), 'a bound stack never merges with a plain one');
  ok(newStash().stacked === true, 'a new stash needs no merge');
  ok(same(counts(cleanStash({ size: 30, items: [box(500)] }).items, box(1)), [100]), 'a stored box stack is still capped at 100');
}

// ---------------------------------------------------------- merging into stacks from elsewhere
{
  const p = player(oldSave(stone(10)));
  ok(putAll(p.bag, [stone(15)], p.bagSlots) && same(counts(p.bag, stone(1)), [20, 5]), 'mail / trade: tops up to 20, the rest in a new slot');
  p.bag.fill(null);
  p.bag[U] = hp(15);
  p.bag[U + 1] = hp(15);
  p.moveInBag(U + 1, U);
  ok(same(counts(p.bag, hp(1)), [20, 10]), 'dragging a stack onto another merges up to 20');
}

// ---------------------------------------------------------- /admin
{
  ok('error' in checkBalance({ useStack: 9 }, true) && 'error' in checkBalance({ useStack: 1000 }, true), '/admin refuses under 10 or over 999');
  ok(checkBalance({ useStack: 20 }, true).tuning?.useStack === undefined && checkBalance({ useStack: 50 }, true).tuning?.useStack === 50, 'only a value other than the code is kept');
  applyBalance({ useStack: 50 });
  ok(stackLimit(hp(1) as never) === 50 && stoneStackMax('mystery_box') === 100, 'the setting changes the limit, not the mystery box');

  // Lowered under what a player holds: nothing is cut, sorting loses nothing even with no free slot.
  applyBalance({ useStack: 10 });
  const data = oldSave(...Array.from({ length: 30 }, (_, i) => (i < 2 ? hp(20) : stone(20))));
  const p = player({ ...data, stacked: true });
  const sum = (l: readonly (BagEntry | null)[]) => l.reduce((n, e) => n + (isStack(e) ? e.count : 0), 0);
  const total = sum(p.bag);
  ok(total === 600 && !p.addPotions('hp', 'l', 1), 'over-limit stacks take no more');
  p.moveInBag(U + 1, U);
  ok(same(counts(p.bag, hp(1)), [20, 20]), 'dragging one onto another changes nothing');
  p.sortBag('rarity', true);
  ok(sum(p.bag) === total, `sorting a full bag loses nothing (${sum(p.bag)})`);
  ok(same(counts(cleanStash({ size: 30, items: [hp(20), stone(20)], stacked: true }).items, hp(1)), [20]), 'loading the stash cuts nothing');
  // With room to spare the sort still never uses more slots than the kind had.
  const q = player({ ...oldSave(hp(20), hp(5)), stacked: true });
  q.sortBag('rarity', true);
  ok(sum(q.bag) === 25 && counts(q.bag, hp(1)).length === 2, 'sorting keeps the total and the slot count');
  ok(typeof cleanBonus(BONUS_DEFAULT) !== 'string', 'the daily bonus table does not depend on the stack size');
  applyBalance({});
}

// ---------------------------------------------------------- mail cap (owner 2026-11-29: 20 pieces per mail)
ok(typeof cleanAttach({ items: [{ kind: 'stone', stone: 'enhance', count: 20 }] }) !== 'string', 'a mail takes 20 pieces');
ok(typeof cleanAttach({ items: [{ kind: 'stone', stone: 'enhance', count: 20 }, { kind: 'stone', stone: 'protect', count: 1 }] }) === 'string', '21 are refused');

finish('stack-size');
