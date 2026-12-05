// The stat lock stone (หินกันเปลี่ยนสเตตัส, owner 2026-12-02): which lines a blacksmith reroll may keep, what it costs, and the
// server's check of what a client sent. Apart from reroll.ts, which stays import-free (cardSockets → items needs it).
import type { Item } from '../types';
import { currentBalance } from '../balance';
import { LOCK_ROWS, type LockConfig } from '../lockTuning';
import { lineRanges } from './items';
import { rerollCost, type RerollKind } from './reroll';

/** The blacksmith's "สุ่มค่าหลัก" is switched on (/admin card "สุ่มค่าหลัก", mainRerollTuning.ts). */
export const mainRerollOn = (): boolean => currentBalance().mainReroll.on;
/** Chance (0..1) a boss drops one "หินสุ่มค่าหลัก" per key: none while the menu is off. */
export const mainRerollDrop = (): number => (mainRerollOn() ? currentBalance().mainReroll.bossPct / 100 : 0);

/** The lock stone's numbers in use (/admin card "หินกันเปลี่ยนสเตตัส", lockTuning.ts). */
export const lockConfig = (): LockConfig => currentBalance().lock;
/** Lines can be locked in this reroll (the whole system and that menu switched on). */
export const lockOn = (kind: RerollKind): boolean => {
  const c = lockConfig();
  return c.on && c[kind] && (kind !== 'main' || currentBalance().mainReroll.on);
};

/**
 * The lines a lock can keep in this reroll: every line for "สุ่มค่าตัวเลข"; for "สุ่มสเตตัส" the extra lines (its main lines
 * never change anyway), or every line on an item with no extras (commons), since that reroll then picks one of them; for
 * "สุ่มค่าหลัก" the main rows (owner 2026-12-05).
 */
export function lockable(item: Item, kind: RerollKind): number[] {
  const ranges = lineRanges(item);
  if (!ranges || !item.lines) return [];
  const all = item.lines.map((_, i) => i);
  if (kind === 'values') return all;
  if (kind === 'main') return all.filter((i) => ranges[i]?.main);
  const extras = all.filter((i) => !ranges[i]?.main);
  return extras.length ? extras : all;
}

/** Most lines that may be locked on this item now: the /admin max, and always one rerollable line left. */
export const maxLocks = (item: Item, kind: RerollKind): number =>
  lockOn(kind) ? Math.max(0, Math.min(lockConfig().maxLock, lockable(item, kind).length - 1)) : 0;

/** Lock stones one reroll takes with `n` lines locked (0 = none). */
export const lockStones = (n: number): number => (n > 0 ? lockConfig().stones[Math.min(n, LOCK_ROWS) - 1] ?? 0 : 0);

/** Gold for one reroll with `n` lines locked: the plain price × the /admin multiplier for n. */
export function lockedRerollCost(item: Item, kind: RerollKind, n: number): number {
  const base = rerollCost(item, kind);
  return n > 0 ? Math.round(base * (lockConfig().gold[Math.min(n, LOCK_ROWS) - 1] ?? 1)) : base;
}

/**
 * The locks a client sent, checked (never trust the client): missing or empty = no lock (the old reroll). Otherwise whole,
 * distinct line numbers this reroll can lock, at most maxLocks (so one line is always left to change), with the system
 * and the menu switched on. Returns them sorted, or null when anything is wrong.
 */
export function checkLocks(item: Item, kind: RerollKind, locks: unknown): number[] | null {
  if (locks === undefined || locks === null) return [];
  if (!Array.isArray(locks)) return null;
  if (!locks.length) return [];
  if (!locks.every((n) => typeof n === 'number' && Number.isInteger(n))) return null;
  const set = new Set(locks as number[]);
  if (set.size !== locks.length || set.size > maxLocks(item, kind)) return null;
  const can = new Set(lockable(item, kind));
  if ([...set].some((n) => !can.has(n))) return null;
  return [...set].sort((a, b) => a - b);
}
