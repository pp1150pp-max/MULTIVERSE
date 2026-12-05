// Player bots, PR 6, over a real game server (free port, throwaway database, then stopped): the market card of the
// /admin "บอทผู้เล่น" tab behind the `bots` tool (owner + GM by default), its checks and audit, the buttons that take
// bot listings down, and the system account the bots sell under: no login, not on the /admin accounts page.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish, ok } from './check';
import { Db } from '../server/db';
import { makeItem } from '../src/shared/data/items';
import { listingClass, listingFee, marketKind, searchStats, MARKET_MS } from '../src/shared/sim/market';
import { SYSTEM_USERNAME } from '../src/shared/botMarket';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-bot-market-server-test-'));
const DB_FILE = join(dir, 'test.db');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Before the server starts: the system account and two bot listings, as a running bot market would have left them.
{
  const db = new Db(DB_FILE);
  const sys = db.systemAccountId(SYSTEM_USERNAME);
  db.addBot({ name: 'KaoHom', classId: 'mage', level: 30, habit: 'farm', look: { seed: 1 } });
  const now = Date.now();
  for (const base of ['necklace_3', 'ring_jade']) {
    const e = makeItem(base, 'rare', 30, 'mage')!;
    db.marketBotInsert({
      sellerAccount: sys, sellerChar: -1, sellerName: 'KaoHom', entry: JSON.stringify(e), uid: e.uid, name: e.name, kind: marketKind(e),
      rarity: e.rarity, level: e.level, plus: 0, cls: listingClass(e), count: 1, price: 5000, fee: listingFee(5000),
      createdAt: now, expiresAt: now + MARKET_MS, stats: searchStats(e),
    }, now + 12 * 3_600_000);
  }
  db.close();
}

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

const PORT = await freePort();
const BASE = `http://localhost:${PORT}`;
const server: ChildProcess = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), DB_FILE },
  stdio: ['ignore', 'ignore', 'inherit'],
});

async function stopServer(): Promise<void> {
  if (server.exitCode === null) {
    server.kill();
    await new Promise((r) => server.once('exit', r));
  }
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch { /* Windows may still hold the database file */ }
}

async function api(method: string, path: string, body?: unknown, token?: string) {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data: any = {};
  try {
    data = JSON.parse(text);
  } catch { /* not JSON */ }
  return { status: r.status, data, text };
}
const account = async (username: string) => (await api('POST', '/register', { username, password: 'secret123' })).data.token as string;

async function run(): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await fetch(`${BASE}/api/me`);
      break;
    } catch {
      if (i > 100) throw new Error('test server did not start');
      await sleep(100);
    }
  }
  const ownerTok = await account('owner1');
  const gmTok = await account('gm1');
  const plainTok = await account('plain1');
  const cli = (user: string, role: string) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', user, role], { cwd: ROOT, env: { ...process.env, DB_FILE }, encoding: 'utf8' });
  ok(cli('owner1', 'owner').status === 0 && cli('gm1', 'gm').status === 0, 'owner1 is owner, gm1 is GM');

  // ---- who may use it: the `bots` tool (owner + GM by default)
  ok((await api('GET', '/admin/bots/market')).status === 401, 'not logged in → 401');
  ok((await api('GET', '/admin/bots/market', undefined, plainTok)).status === 403, 'a player → 403');
  ok((await api('POST', '/admin/bots/market/pull', {}, plainTok)).status === 403, 'a player cannot take listings down');
  const gm = await api('GET', '/admin/bots/market', undefined, gmTok);
  ok(gm.status === 200 && gm.data.active === 2 && gm.data.on === false, 'a GM opens the card: 2 bot listings up, switch off');
  ok(gm.data.config.rarityCap.common === 0 && gm.data.config.mult.legendary === 30, 'the code’s values (owner’s grades and prices)');

  // ---- settings: strict checks, only what changed stored, audit
  const cfg = gm.data.config;
  ok((await api('POST', '/admin/bots/market/config', { config: { ...cfg, perSeller: 0 } }, gmTok)).status === 400, 'per seller 0 refused');
  ok((await api('POST', '/admin/bots/market/config', { config: { ...cfg, banned: ['nope'] } }, gmTok)).status === 400, 'unknown item kind refused');
  const saved = await api('POST', '/admin/bots/market/config', { config: { ...cfg, max: 30, banned: ['ring_jade'] } }, gmTok);
  ok(saved.status === 200 && saved.data.config.max === 30 && saved.data.config.banned[0] === 'ring_jade', 'the GM saves 30 at once and bans a kind');
  const audit = async (action: string) => (await api('GET', '/admin/audit', undefined, ownerTok)).data.filter((r: any) => r.action === action);
  ok((await audit('bots-market-config')).length === 1, 'saving is in the audit');
  const reset = await api('POST', '/admin/bots/market/reset', {}, ownerTok);
  ok(reset.status === 200 && reset.data.config.max === 60 && reset.data.config.banned.length === 0, 'reset → the code’s values');

  // ---- the buttons: take all down / stop now
  const pull = await api('POST', '/admin/bots/market/pull', {}, ownerTok);
  ok(pull.status === 200 && pull.data.pulled === 2 && pull.data.active === 0, '"ถอดประกาศของบอททั้งหมด" takes both down');
  ok((await audit('bots-market-pull')).length === 1, 'in the audit');
  const stop = await api('POST', '/admin/bots/stop', { mode: 'now' }, ownerTok);
  ok(stop.status === 200 && stop.data.config.market === false, '"ปิดบอททั้งหมดทันที" switches the market off too');

  // ---- the system account
  const accs = await api('GET', '/admin/accounts', undefined, ownerTok);
  ok(accs.status === 200 && !JSON.stringify(accs.data).includes(SYSTEM_USERNAME), 'not on the /admin accounts page');
  const sysLogin = await api('POST', '/login', { username: SYSTEM_USERNAME, password: '!' });
  const noOne = await api('POST', '/login', { username: '~nobody', password: '!' });
  ok(sysLogin.status === noOne.status && sysLogin.text === noOne.text && sysLogin.status >= 400, `it cannot log in, same answer as no account (${sysLogin.status})`);
  ok((await api('POST', '/register', { username: SYSTEM_USERNAME, password: 'secret123' })).status === 400, 'nobody can register its name');
}

try {
  await run();
} finally {
  await stopServer();
}
finish('bot-market-server');
