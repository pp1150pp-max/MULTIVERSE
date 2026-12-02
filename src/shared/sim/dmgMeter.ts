// The damage meter (owner 2026-12-02, docs/systems/dmg-meter.md): what one player's character really dealt, skill by
// skill. Sim.hitMonster records every hit that lands (the HP it really took, as shares and EXP count it) on the
// player's `dmgMeter`, which the server keeps on the connection (so it survives map changes and boss rooms, where the
// character is made anew) and sends only to its owner while the meter window is open (PrivateSnap.dm).
//
// Rows are keyed by where the damage came from (meterKey): a skill or basic attack id, `dot:<source>` for a burn / poison
// tick, `rx:<reaction>` for an element reaction's own hit, `reflect` for damage bounced back, `other` when unknown.
// Fight time is the wall clock (each Sim has its own clock), counting only the gaps between hits up to `fightGap`.

import type { HitOpts } from './types';

/** One row as sent: [key, damage, hits, crits]. */
export type MeterRow = [string, number, number, number];
/** A tally as sent: seconds of fight time and its rows (biggest damage first). */
export interface MeterView {
  sec: number;
  rows: MeterRow[];
}
/** What the window gets: since the last reset (`a`) and the current / last fight (`f`). */
export interface MeterSnap {
  a: MeterView;
  f: MeterView;
}

/** Most rows sent per tally (the smallest are left out). */
const ROWS_MAX = 40;

class Tally {
  readonly rows = new Map<string, { d: number; h: number; c: number }>();
  sec = 0;
  add(key: string, dmg: number, crit: boolean): void {
    let r = this.rows.get(key);
    if (!r) this.rows.set(key, (r = { d: 0, h: 0, c: 0 }));
    r.d += dmg;
    r.h++;
    if (crit) r.c++;
  }
  view(): MeterView {
    const rows = [...this.rows].map(([k, r]): MeterRow => [k, r.d, r.h, r.c]).sort((x, y) => y[1] - x[1]).slice(0, ROWS_MAX);
    return { sec: Math.round(this.sec * 10) / 10, rows };
  }
}

export class DmgMeter {
  private all = new Tally();
  private fight = new Tally();
  /** Wall time (ms) of the last hit. */
  private last = -Infinity;
  /** Goes up with every change (the server sends a new view only when it moved). */
  rev = 0;

  /** A hit that took `dmg` HP. `gap` = seconds without a hit that end a fight (Balance.dmgMeter.fightGap). */
  record(key: string, dmg: number, crit: boolean, gap: number, now = Date.now()): void {
    const dt = (now - this.last) / 1000;
    if (dt > gap) this.fight = new Tally();
    else if (dt > 0) {
      this.all.sec += dt;
      this.fight.sec += dt;
    }
    this.last = Math.max(this.last, now);
    this.all.add(key, dmg, crit);
    this.fight.add(key, dmg, crit);
    this.rev++;
  }

  reset(): void {
    this.all = new Tally();
    this.fight = new Tally();
    this.last = -Infinity;
    this.rev++;
  }

  snap(): MeterSnap {
    return { a: this.all.view(), f: this.fight.view() };
  }
}

/**
 * Which meter row a hit goes in. `castSkill` = the skill running now (Sim.castingSkill). The tags (`dot`, `rx`,
 * `reflected`) win: a tick or a reaction runs while its skill is still "casting", so the skill id alone would hide it.
 */
export function meterKey(opts: HitOpts, castSkill: string | null): string {
  if (opts.reflected) return 'reflect';
  if (opts.rx) return `rx:${opts.rx}`;
  if (opts.dot) return `dot:${opts.dot}`;
  return opts.src ?? opts.skill?.id ?? castSkill ?? 'other';
}
