// Power data from real play (owner 2026-11-30, docs/systems/power.md): bands, the boss-fight and farm summaries /admin shows,
// and the two DB tables (temporary DB, never server/data/).
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ok, finish } from './check';
import { Db } from '../server/db';
import { codeBalance } from '../src/shared/balance';
import { POWER_MIN_SAMPLES, farmSummary, fightSummary, powerBand, type FightMember } from '../src/shared/powerStats';

// ---- bands
ok(powerBand(100, 100) === 100 && powerBand(99, 100) === 90 && powerBand(0, 100) === 0, 'bands step 10 and round down');
ok(powerBand(1e9, 100) === 300 && powerBand(5, 0) === 300, 'capped at 300% (and no recommended = top band)');
ok(codeBalance().power.showRec === false, 'players do not see the recommended Power by default while data is collected');

// ---- fight summary
const m = (cls: FightMember['cls'], band: number): FightMember => ({ cls, lv: 10, pw: band * 10, band, deaths: 0 });
const row = (result: string, members: FightMember[], keys = 1) => ({ at: 0, boss: 'forest_bear', keys, result, sec: 30, members: JSON.stringify(members) });
const rows = [
  ...Array.from({ length: POWER_MIN_SAMPLES }, (_, i) => row(i < 3 ? 'win' : 'lose', [m('mage', 60)])), // 60%: 3/5 wins
  ...Array.from({ length: POWER_MIN_SAMPLES }, () => row('lose', [m('mage', 40)])), // 40%: never
  row('win', [m('sword', 30)]), // one lucky sword: too few to count
  row('win', [m('sword', 100), m('mage', 100)], 4),
  { at: 0, boss: 'forest_bear', keys: 1, result: 'win', sec: 1, members: '{broken' },
];
const sum = fightSummary(rows);
const one = sum.find((g) => g.keys === 1)!;
ok(sum.length === 2 && one.fights === 2 * POWER_MIN_SAMPLES + 1, 'grouped by boss and keys; broken rows skipped');
ok(one.all.find((b) => b.band === 60)?.wins === 3 && one.all.find((b) => b.band === 60)?.n === POWER_MIN_SAMPLES, 'wins counted per band');
ok(one.half === 60, `"wins half from" = the lowest band with enough samples (${one.half})`);
ok(one.byCls.sword?.[0]?.band === 30 && one.byCls.mage?.length === 2, 'split by class too');
ok(sum.find((g) => g.keys === 4)!.all[0].n === 2, 'a party counts each member');
ok(sum.find((g) => g.keys === 4)!.half === null, 'too few samples: no call');

// ---- farm summary
const farm = farmSummary([
  { zone: 'misty_marsh', cls: 'mage', band: 80, minutes: 60, deaths: 3 },
  { zone: 'misty_marsh', cls: 'sword', band: 80, minutes: 60, deaths: 1 },
  { zone: 'misty_marsh', cls: 'mage', band: 120, minutes: 30, deaths: 0 },
]);
ok(farm.length === 1 && farm[0].minutes === 150 && farm[0].deaths === 4, 'farm totals per map');
ok(farm[0].bands[0].band === 80 && farm[0].bands[0].perHour === 2 && farm[0].bands[1].perHour === 0, 'deaths per hour by band, classes added');

// ---- the DB tables
const dir = mkdtempSync(join(tmpdir(), 'multiverse-power-test-'));
try {
  const db = new Db(join(dir, 'p.db'));
  db.powerFightAdd({ at: 1, boss: 'forest_bear', keys: 1, result: 'win', sec: 12.5, members: JSON.stringify([m('sword', 90)]) });
  db.powerFightAdd({ at: 2, boss: 'yeti', keys: 4, result: 'lose', sec: 80, members: '[]' });
  const f = db.powerFights(10);
  ok(f.length === 2 && f[0].boss === 'yeti' && f[1].sec === 12.5, 'fights stored, newest first');
  db.powerFarmAdd('misty_marsh', 'mage', 80, 1, 0);
  db.powerFarmAdd('misty_marsh', 'mage', 80, 1, 1);
  db.powerFarmAdd('misty_marsh', 'mage', 90, 0, 1);
  const fm = db.powerFarm();
  ok(fm.length === 2 && fm.find((r) => r.band === 80)?.minutes === 2 && fm.find((r) => r.band === 80)?.deaths === 1, 'farm minutes and deaths add up per band');
  db.powerReset();
  ok(db.powerFights(10).length === 0 && db.powerFarm().length === 0, 'reset clears both');
  db.close?.();
} finally {
  rmSync(dir, { recursive: true, force: true });
}

finish('power-stats');
