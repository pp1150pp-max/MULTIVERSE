// Power data from real play (owner 2026-11-30, docs/systems/power.md): while the recommended Power is hidden from players,
// the server records every boss-room end (each member's class, level, Power and deaths) and farm-map minutes and deaths
// by Power band, and /admin shows how often each band wins or dies, to set the recommended Power from.
// Bands are the player's Power as a % of the recommended Power at that moment, in steps of 10 (70 = 70–79%).
import type { ClassId } from './types';

export const POWER_BAND_STEP = 10;
export const POWER_BAND_MAX = 300;
/** A band needs this many samples (fights or hours) before /admin calls it. */
export const POWER_MIN_SAMPLES = 5;

/** The band of `have` against `need`: 0, 10 … 300 (300 = 300% or more). */
export function powerBand(have: number, need: number): number {
  if (need <= 0) return POWER_BAND_MAX;
  const pct = (have / need) * 100;
  return Math.max(0, Math.min(POWER_BAND_MAX, Math.floor(pct / POWER_BAND_STEP) * POWER_BAND_STEP));
}

/** One member of a recorded boss fight. */
export interface FightMember { cls: ClassId; lv: number; pw: number; band: number; deaths: number }
export type FightResult = 'win' | 'lose';
export interface FightRow { at: number; boss: string; keys: number; result: string; sec: number; members: string }

export interface BandStat { band: number; n: number; wins: number }
export interface FightGroup {
  boss: string;
  keys: number;
  fights: number;
  /** Every member counted once per fight, by band: all classes, then each class. */
  all: BandStat[];
  byCls: Partial<Record<ClassId, BandStat[]>>;
  /** Lowest band with at least POWER_MIN_SAMPLES members that won half the time or more; null = not enough data yet. */
  half: number | null;
}

function addBand(list: BandStat[], band: number, win: boolean): void {
  let b = list.find((x) => x.band === band);
  if (!b) list.push((b = { band, n: 0, wins: 0 }));
  b.n++;
  if (win) b.wins++;
}
const lowestHalf = (list: BandStat[]): number | null =>
  list.filter((b) => b.n >= POWER_MIN_SAMPLES && b.wins * 2 >= b.n).reduce<number | null>((m, b) => (m === null || b.band < m ? b.band : m), null);

/** Boss-room ends grouped by boss and keys (rows with broken JSON are skipped). */
export function fightSummary(rows: readonly FightRow[]): FightGroup[] {
  const groups = new Map<string, FightGroup>();
  for (const r of rows) {
    let members: FightMember[];
    try {
      members = JSON.parse(r.members) as FightMember[];
    } catch {
      continue;
    }
    if (!Array.isArray(members)) continue;
    const k = `${r.boss}|${r.keys}`;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { boss: r.boss, keys: r.keys, fights: 0, all: [], byCls: {}, half: null }));
    g.fights++;
    const win = r.result === 'win';
    for (const m of members) {
      if (typeof m?.band !== 'number') continue;
      addBand(g.all, m.band, win);
      addBand((g.byCls[m.cls] ??= []), m.band, win);
    }
  }
  const out = [...groups.values()];
  for (const g of out) {
    g.all.sort((a, b) => a.band - b.band);
    for (const l of Object.values(g.byCls)) l!.sort((a, b) => a.band - b.band);
    g.half = lowestHalf(g.all);
  }
  return out.sort((a, b) => a.boss.localeCompare(b.boss) || a.keys - b.keys);
}

export interface FarmRow { zone: string; cls: string; band: number; minutes: number; deaths: number }
export interface FarmBand { band: number; minutes: number; deaths: number; perHour: number }
export interface FarmGroup { zone: string; minutes: number; deaths: number; bands: FarmBand[] }

/** Farm-map minutes and deaths by map and band (classes added together), with deaths per hour. */
export function farmSummary(rows: readonly FarmRow[]): FarmGroup[] {
  const groups = new Map<string, FarmGroup>();
  for (const r of rows) {
    let g = groups.get(r.zone);
    if (!g) groups.set(r.zone, (g = { zone: r.zone, minutes: 0, deaths: 0, bands: [] }));
    g.minutes += r.minutes;
    g.deaths += r.deaths;
    let b = g.bands.find((x) => x.band === r.band);
    if (!b) g.bands.push((b = { band: r.band, minutes: 0, deaths: 0, perHour: 0 }));
    b.minutes += r.minutes;
    b.deaths += r.deaths;
  }
  for (const g of groups.values()) {
    for (const b of g.bands) b.perHour = b.minutes > 0 ? Math.round((b.deaths / b.minutes) * 60 * 10) / 10 : 0;
    g.bands.sort((a, b) => a.band - b.band);
  }
  return [...groups.values()].sort((a, b) => a.zone.localeCompare(b.zone));
}
