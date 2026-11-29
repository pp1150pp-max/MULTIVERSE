// Riding draws the character at its on-foot size (owner 2026-11-29): the per-class ride scale defaults to 1 for
// every mount, and the old saved values (tuned for the old, smaller sitting pictures) are cleared once.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Db, RIDER_RESET_SETTING } from '../server/db';
import { COSMETICS } from '../src/shared/data/cosmetics';
import { cosTuneDefaults } from '../src/shared/cosTuning';
import { finish, ok } from './check';

const mounts = COSMETICS.filter((c) => c.slot === 'mount');
ok(mounts.length > 0, 'there are mounts');
for (const m of mounts) {
  const d = cosTuneDefaults(m.id)!;
  ok(d.riderSword === 1 && d.riderMage === 1 && d.riderGunslinger === 1, `${m.id}: every class rides at ×1`);
}

const dir = mkdtempSync(join(tmpdir(), 'multiverse-rider-'));
const file = join(dir, 't.db');
try {
  let db = new Db(file);
  ok(db.getSetting(RIDER_RESET_SETTING) === '1', 'a new database is marked as reset');
  // an older database: the old per-class values saved, not yet reset
  db.setCosTuning({ mount_wolf: { riderGunslinger: 1.2, riderMage: 1.25, h: 1.7 }, mount_raptor: { riderSword: 1.05 }, wings_bat: { h: 2 } });
  db.setSetting(RIDER_RESET_SETTING, null);
  db.close();
  db = new Db(file); // opening resets it
  const t = db.cosTuning();
  ok(JSON.stringify(t.mount_wolf) === '{"h":1.7}', `the wolf keeps its other values (${JSON.stringify(t.mount_wolf)})`);
  ok(t.mount_raptor === undefined, 'a mount with nothing else left is removed');
  ok(JSON.stringify(t.wings_bat) === '{"h":2}', 'other pieces untouched');
  // the owner sets a ride scale afterwards: opening again keeps it
  db.setCosTuning({ ...t, mount_wolf: { h: 1.7, riderMage: 1.1 } });
  db.close();
  db = new Db(file);
  ok(!db.resetRiderScale() && db.cosTuning().mount_wolf?.riderMage === 1.1, 'runs once: a later value stays');
  db.close();
} finally {
  rmSync(dir, { recursive: true, force: true });
}

finish('rider-scale');
