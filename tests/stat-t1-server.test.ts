// The T1 table of item stats against a real game server (owner 2026-11-30): its own save (POST /api/admin/balance/stat-t1)
// backs the database up and brings every item to the table (online, offline, market + its search stats), the normal
// balance save never changes it, and a server start with another table than the saved items follow brings them over
// (backup first). Starts a server on a free port with a throwaway database (never server/data or the real server).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { applyBalance, BALANCE_SETTING } from '../src/shared/balance';
import { makeItem } from '../src/shared/data/items';
import { finish, ok } from './check';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-stat-t1-test-'));
const DB_FILE = join(dir, 'test.db');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let proc: ChildProcess | null = null;

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
  });
}
const dbRead = <T>(f: (db: DatabaseSync) => T): T => {
  const db = new DatabaseSync(DB_FILE, { readOnly: true });
  try { return f(db); } finally { db.close(); }
};
const dbWrite = <T>(f: (db: DatabaseSync) => T): T => {
  const db = new DatabaseSync(DB_FILE);
  try { return f(db); } finally { db.close(); }
};
const setting = (key: string): string | null => dbRead((db) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null);
const auditCount = (): number => dbRead((db) => (db.prepare("SELECT COUNT(*) AS n FROM admin_audit WHERE action = 'balance'").get() as { n: number }).n);
const backupsOf = (kind: string): number => {
  try { return readdirSync(join(dir, 'backups')).filter((f) => f.includes(kind)).length; } catch { return 0; }
};

async function run(): Promise<void> {
  const port = await freePort();
  const base = `http://localhost:${port}`;
  const startServer = async (): Promise<void> => {
    proc = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
      cwd: ROOT, env: { ...process.env, PORT: String(port), DB_FILE }, stdio: ['ignore', 'ignore', 'inherit'],
    });
    for (let i = 0; ; i++) {
      try { await fetch(`${base}/api/me`); break; } catch {
        if (i > 150) throw new Error('test server did not start');
        await sleep(100);
      }
    }
  };
  const stopServer = async (): Promise<void> => {
    const p = proc;
    proc = null;
    if (!p) return;
    const gone = new Promise((r) => p.once('exit', r));
    p.kill();
    await gone;
    await sleep(200);
  };
  const api = async (method: string, path: string, body?: unknown, token?: string) => {
    const r = await fetch(`${base}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
  };
  const joinWorld = (token: string, characterId: number) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
    const msgs: any[] = [];
    const ready = new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('join timed out')), 10_000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', token, characterId }));
      ws.onmessage = (e) => {
        const m = JSON.parse(String(e.data));
        msgs.push(m);
        if (m.t === 'snap') { clearTimeout(t); res(); }
      };
    });
    return { ws, msgs, ready };
  };
  const lastInv = (msgs: any[]) => msgs.filter((m) => m.t === 'snap' && m.me?.inv).at(-1)?.me.inv;
  const charData = (id: number) => dbRead((db) => JSON.parse((db.prepare('SELECT data FROM characters WHERE id = ?').get(id) as { data: string }).data));

  await startServer();
  ok(setting('stat_t1_key') !== null && backupsOf('before-stat-table') === 0, 'first start on an empty database: key saved, no backup needed');

  const tok: Record<string, string> = {};
  const chars: Record<string, number> = {};
  for (const u of ['owner1', 'gm1', 'plain1']) {
    tok[u] = (await api('POST', '/register', { username: u, password: 'secret123' })).data.token;
    chars[u] = (await api('POST', '/characters', { name: `C_${u}`, classId: 'sword' }, tok[u])).data.id;
  }
  spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', 'owner1', 'owner'], { cwd: ROOT, env: { ...process.env, DB_FILE } });
  ok((await api('POST', '/admin/roles', { username: 'gm1', role: 'gm' }, tok.owner1)).status === 200, 'gm1 made GM');
  ok(charData(chars.owner1).equipment.weapon.t1K === '1', 'a new character\'s weapon is rolled with the table (t1K 1)');

  ok((await api('POST', '/admin/balance/stat-t1', { t1: { on: false } }, tok.plain1)).status === 403, 'a player cannot save the table');
  ok((await api('POST', '/admin/balance/stat-t1', { t1: { cells: { 'weapon.atk.9': 5 } } }, tok.gm1)).status === 400, 'a bad cell is refused');

  // Off (GM with "ปรับสมดุล" may save, owner 2026-11-30): every saved item goes back to the old formula.
  const off = await api('POST', '/admin/balance/stat-t1', { t1: { on: false } }, tok.gm1);
  ok(off.status === 200 && off.data.tuning.statT1?.on === false && off.data.scaled?.characters >= 3 && typeof off.data.backup === 'string', `GM switches the table off (${JSON.stringify(off.data.scaled)}, ${off.data.ms} ms)`);
  ok(backupsOf('before-stat-table') === 1, 'a backup was made first');
  ok(setting('stat_t1_key') === 'off', 'the saved items key says off');
  const offWeapon = charData(chars.owner1).equipment.weapon;
  ok(offWeapon.t1K === undefined && offWeapon.lines.every((l: any) => l.value >= l.min - 1e-9 && l.value <= l.max + 1e-9), 'an offline weapon is back on the old formula, inside its tier');

  // A market listing with an old-formula Lv80 legendary weapon (written straight into the database) and its search stats.
  applyBalance({ statT1: { on: false } });
  const old = makeItem('weapon_9', 'legendary', 80, 'sword', () => 0.99)!;
  applyBalance({});
  const oldAtk = old.stats.atk!;
  const listingId = dbWrite((db) => {
    const id = Number(db.prepare(`INSERT INTO market_listings (seller_account, seller_char, seller_name, entry, uid, name, kind, rarity, level, plus, cls, count, price, fee, created_at, expires_at, status)
      VALUES (1, ?, 'C_owner1', ?, ?, ?, 'equip', ?, ?, 0, 'sword', 1, 100, 5, ?, ?, 'active')`).run(
      chars.owner1, JSON.stringify(old), old.uid, old.name, old.rarity, old.level, Date.now(), Date.now() + 3_600_000).lastInsertRowid);
    db.prepare("INSERT INTO market_listing_stats (listing_id, stat, value) VALUES (?, 'atk', ?)").run(id, oldAtk);
    return id;
  });

  // On again with one cell changed, a player online: the worn weapon moves at once, the listing in the database too.
  const p = joinWorld(tok.plain1, chars.plain1);
  await p.ready;
  const w0 = lastInv(p.msgs)?.equipment?.weapon;
  const audit0 = auditCount();
  const on = await api('POST', '/admin/balance/stat-t1', { t1: { cells: { 'weapon.atk.7': 1000 } } }, tok.owner1);
  await sleep(400);
  ok(on.status === 200 && on.data.scaled?.listings === 1 && auditCount() === audit0 + 1, `owner switches it on with a cell changed (${JSON.stringify(on.data.scaled)})`);
  ok(backupsOf('before-stat-table') === 2, 'another backup first');
  const w1 = lastInv(p.msgs)?.equipment?.weapon;
  ok(w1?.t1K === '1' && w1.lines.every((l: any, i: number) => l.tier === w0.lines[i].tier), 'the online player\'s Lv1 weapon is on the table at once, tiers kept');
  const lst = dbRead((db) => ({
    entry: JSON.parse((db.prepare('SELECT entry FROM market_listings WHERE id = ?').get(listingId) as { entry: string }).entry),
    atk: (db.prepare("SELECT value FROM market_listing_stats WHERE listing_id = ? AND stat = 'atk'").get(listingId) as { value: number }).value,
  }));
  ok(lst.entry.t1K === '1;weapon.atk.7=1000' && lst.entry.lines[0].value <= 1000 && lst.entry.lines[0].tier === old.lines![0].tier
    && lst.atk === lst.entry.stats.atk, `the Lv80 listing follows the changed cell, search stats redone (ATK ${oldAtk} → ${lst.atk})`);
  ok((await api('POST', '/admin/balance/stat-t1', { t1: { cells: { 'weapon.atk.7': 1000 } } }, tok.owner1)).data.scaled === undefined && auditCount() === audit0 + 1, 'saving the same again does nothing');

  // The normal save and its reset never change the table.
  await api('POST', '/admin/balance', { tuning: { hpRegenMult: 1, statT1: { on: false } } }, tok.owner1);
  ok(JSON.parse(setting(BALANCE_SETTING) ?? '{}').statT1?.cells?.['weapon.atk.7'] === 1000, 'a normal save keeps the table (its statT1 is ignored)');
  const rs = await api('POST', '/admin/balance', { reset: true }, tok.owner1);
  ok(JSON.stringify(rs.data.tuning) === '{"statT1":{"cells":{"weapon.atk.7":1000}}}', 'the reset keeps the table too');
  p.ws.close();

  // A start with another table than the saved items follow (as after a deploy): brought over at once, backup first.
  await stopServer();
  dbWrite((db) => db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify({ statT1: { cells: { 'weapon.atk.7': 800 } } }), BALANCE_SETTING));
  await startServer();
  ok(backupsOf('before-stat-table') === 3, 'server start with a changed table: backup made');
  const lst2 = dbRead((db) => JSON.parse((db.prepare('SELECT entry FROM market_listings WHERE id = ?').get(listingId) as { entry: string }).entry));
  ok(lst2.t1K === '1;weapon.atk.7=800' && lst2.lines[0].value <= 800, `server start: the listing follows the new table (ATK ${lst2.lines[0].value})`);
  ok(JSON.parse(setting('stat_t1_key') ?? '{}').t?.weapon?.atk?.[7] === 800, 'the saved items key follows');
  await stopServer();
  await startServer();
  ok(backupsOf('before-stat-table') === 3, 'next start with the same table: nothing done');
}

run()
  .catch((e) => ok(false, `crashed: ${(e as Error).stack ?? e}`))
  .finally(async () => {
    proc?.kill();
    await sleep(300);
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold the database */ }
    finish('stat-t1-server');
  });
