// Brings every saved item (characters, stashes, market listings) to the item rules in use, in one transaction:
// the item stat multipliers (`mulK`) and the T1 table (`t1K`, owner 2026-11-30) both need it. upgradeItem stamps each
// item, so running it again changes nothing.
import type { Db } from './db';
import type { Backups } from './backup';
import { currentBalance } from '../src/shared/balance';
import { upgradeItem } from '../src/shared/data/items';
import { searchStats } from '../src/shared/sim/market';
import type { Item, StoneStack } from '../src/shared/types';

export type RewriteCount = { characters: number; stashes: number; listings: number };

/** Runs upgradeItem on every saved item; rows that come out the same are left alone. */
export function upgradeSavedItems(db: Db): RewriteCount {
  const fix = (json: string): string | null => {
    try {
      const v: unknown = JSON.parse(json);
      const walk = (x: unknown): void => {
        if (Array.isArray(x)) x.forEach(walk);
        else if (x && typeof x === 'object') {
          if ('baseId' in x) upgradeItem(x);
          else Object.values(x).forEach(walk);
        }
      };
      walk(v);
      const out = JSON.stringify(v);
      return out === json ? null : out;
    } catch {
      return null;
    }
  };
  return db.rewriteSavedItems(fix, (entry) => searchStats(JSON.parse(entry) as Item | StoneStack) as Record<string, number>);
}

/** The setting naming the T1 table every saved item was last brought to. */
export const STAT_T1_SETTING = 'stat_t1_key';

/** The T1 table in use as a key ('off' when switched off). */
export function statT1Key(): string {
  const c = currentBalance().statT1;
  return c.on ? JSON.stringify({ r: c.rarity, t: c.table }) : 'off';
}

/**
 * At server start (after the balance is applied): when the T1 table in use isn't the one saved items were last brought
 * to (a deploy that changed the code's table or switch, or the first start with it), backs the database up and brings
 * every saved item to it now (owner 2026-11-30), so market search and offline characters agree with the game at once.
 */
export function syncStatT1(db: Db, backups: Backups): void {
  const key = statT1Key();
  if (db.getSetting(STAT_T1_SETTING) === key) return;
  const t0 = Date.now();
  const backup = db.hasSavedItems() ? backups.make('before-stat-table').name : null;
  const n = upgradeSavedItems(db);
  db.setSetting(STAT_T1_SETTING, key);
  console.log(`[stat-t1] saved items brought to the T1 table (${key === 'off' ? 'off' : 'on'}): characters ${n.characters} stashes ${n.stashes} listings ${n.listings} · ${Date.now() - t0} ms${backup ? ` · backup ${backup}` : ''}`);
}
