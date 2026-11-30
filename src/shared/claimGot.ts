// The "what you got" window (owner 2026-12-01): after collecting mail, the market claim box or a mystery box, and
// when a weekly point chest pays itself, a window lists what arrived. The server says what was given (never the
// browser guessing): this is that list. The /admin switches are in claimWinTuning.ts. Pure rules, no DOM.
import { isItem, isPotion, type BagEntry } from './types';
import { rollAttach, type MailAttach } from './mail';

export interface Got {
  gold: number;
  /** One entry per piece of gear; potions and stones of one kind are summed into one entry (its count may pass a stack). */
  entries: BagEntry[];
  /** Something stayed behind: a mail not claimed, a claim box row or a box with no room in the bag. */
  left?: true;
}

export const emptyGot = (): Got => ({ gold: 0, entries: [] });
export const hasGot = (g: Got): boolean => g.gold > 0 || g.entries.length > 0;

const stackKey = (e: BagEntry): string | null =>
  isItem(e) ? null : isPotion(e) ? `p:${e.potion}:${e.size}:${!!e.bound}` : `s:${e.stone}:${!!e.bound}`;

/** Adds a copy of `entry` to the list (the bag's own object is never kept or changed). */
export function addGotEntry(g: Got, entry: BagEntry): void {
  const key = stackKey(entry);
  const same = key === null ? undefined : g.entries.find((e) => stackKey(e) === key);
  if (same && !isItem(same) && !isItem(entry)) same.count += entry.count;
  else g.entries.push(structuredClone(entry));
}

export function mergeGot(into: Got, from: Got): void {
  into.gold += from.gold;
  if (from.left) into.left = true;
  for (const e of from.entries) addGotEntry(into, e);
}

/** A mailed quest reward as a list (gold, potions and stones: quest rewards have no gear, which is only rolled when claimed). */
export function attachGot(a: MailAttach): Got {
  const g: Got = { gold: a.gold, entries: [] };
  for (const e of rollAttach({ gold: 0, items: a.items.filter((x) => x.kind !== 'equip') }, 'sword', 1)) addGotEntry(g, e);
  return g;
}
