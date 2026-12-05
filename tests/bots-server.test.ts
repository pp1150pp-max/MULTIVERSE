// Player bots, PR 2, over a real game server (free port, throwaway database, then stopped): the /admin "บอทผู้เล่น" card
// behind the `bots` tool (who may use it, strict checks, audit, everything off), and bot names reserved for real players
// with exactly the answer a name another player has gets (plan §0.1: nothing may tell a bot from a player).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish, ok } from './check';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-bots-server-test-'));
const DB_FILE = join(dir, 'test.db');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  const otherTok = await account('other1');
  const cli = (user: string, role: string) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', user, role], { cwd: ROOT, env: { ...process.env, DB_FILE }, encoding: 'utf8' });
  ok(cli('owner1', 'owner').status === 0 && cli('gm1', 'gm').status === 0, 'owner1 is owner, gm1 is GM');

  // ---- who may use the card: the `bots` tool, owner only by default
  ok((await api('GET', '/admin/bots')).status === 401, 'not logged in → 401');
  ok((await api('GET', '/admin/bots', undefined, plainTok)).status === 403, 'a player → 403');
  ok((await api('GET', '/admin/bots', undefined, gmTok)).status === 200, 'a GM → 200 (owner + GM by default)');
  ok((await api('POST', '/admin/bots/stop', { mode: 'now' }, plainTok)).status === 403, 'a player cannot press stop');
  const me = await api('GET', '/admin/me', undefined, gmTok);
  ok(me.status === 200 && me.data.features.includes('bots'), 'the GM’s tool list has bots');

  const own = await api('GET', '/admin/bots', undefined, ownerTok);
  ok(own.status === 200, 'the owner opens the card');
  ok(own.data.config.on === false && own.data.config.market === false, 'every switch starts OFF');
  ok(own.data.live.online === 0 && own.data.roster.length === 0, 'no bot in the game, empty roster');
  ok(own.data.maps.some((m: any) => m.id === 'nexus_city' && m.def === 10), 'the map table lists the town at 10');

  // The owner can still take the tool from GMs on the Permissions tab → 403, then give it back.
  const defs = await api('GET', '/admin/role-defs', undefined, ownerTok);
  const gmDef = defs.data.roles.find((r: any) => r.id === 'gm');
  const without = gmDef.features.filter((f: string) => f !== 'bots');
  ok((await api('POST', '/admin/role-defs', { id: 'gm', name: gmDef.name, features: without }, ownerTok)).status === 200
    && (await api('GET', '/admin/bots', undefined, gmTok)).status === 403
    && (await api('POST', '/admin/bots/roster/add', { name: 'Sneaky' }, gmTok)).status === 403, 'owner takes bots from GMs → 403');
  ok((await api('POST', '/admin/role-defs', { id: 'gm', name: gmDef.name, features: gmDef.features }, ownerTok)).status === 200
    && (await api('GET', '/admin/bots', undefined, gmTok)).status === 200, 'given back → 200 again');

  // ---- settings: strict checks, only changes stored, audit
  const cfg = own.data.config;
  ok((await api('POST', '/admin/bots/config', { config: { ...cfg, perChTown: 21 } }, ownerTok)).status === 400, 'CH over 20 refused');
  ok((await api('POST', '/admin/bots/config', { config: { ...cfg, total: 301 } }, ownerTok)).status === 400, 'total over 300 refused');
  ok((await api('POST', '/admin/bots/config', { config: { ...cfg, maps: { some_boss_room: 3 } } }, ownerTok)).status === 400, 'unknown map refused');
  const saved = await api('POST', '/admin/bots/config', { config: { ...cfg, on: true, maps: { nexus_city: 6 } } }, ownerTok);
  ok(saved.status === 200 && saved.data.config.on === true && saved.data.config.maps.nexus_city === 6, 'owner switches on and sets the town to 6');
  const audit = async (action: string) => (await api('GET', '/admin/audit', undefined, ownerTok)).data.filter((r: any) => r.action === action);
  ok((await audit('bots-config')).length === 1 && /สวิตช์หลัก ปิด → เปิด/.test((await audit('bots-config'))[0].details), 'audit row names the change');
  await api('POST', '/admin/bots/config', { config: saved.data.config }, ownerTok);
  ok((await audit('bots-config')).length === 1, 'saving the same again adds no audit row');
  const stop = await api('POST', '/admin/bots/stop', { mode: 'now' }, ownerTok);
  ok(stop.status === 200 && stop.data.config.on === false && stop.data.config.maps.nexus_city === 6, '"ปิดทันที" switches bots off, keeps the rest');
  ok((await audit('bots-stop-now')).length === 1, 'stop is in the audit');
  ok((await api('POST', '/admin/bots/stop', { mode: 'boom' }, ownerTok)).status === 400, 'unknown stop mode refused');
  const reset = await api('POST', '/admin/bots/reset', {}, ownerTok);
  ok(reset.status === 200 && reset.data.config.on === false && reset.data.config.maps.nexus_city === undefined, 'reset → the code’s values');

  // ---- the roster and reserved names
  ok((await api('POST', '/admin/bots/roster/add', { name: 'x' }, ownerTok)).status === 400, 'a name breaking the name rules refused');
  ok((await api('POST', '/admin/bots/roster/add', { name: 'NongBeam', classId: 'mage', level: 12 }, ownerTok)).status === 200, 'owner adds NongBeam');
  ok((await api('POST', '/admin/bots/roster/add', { name: 'NONGBEAM' }, ownerTok)).status === 409, 'the same name in other case refused');
  ok((await api('POST', '/admin/bots/roster/add', { name: 'Zed', level: 999 }, ownerTok)).status === 400, 'level over the cap refused');

  // A real character takes a name; the answer for another player who wants it, and for a bot's name, must be the same.
  ok((await api('POST', '/characters', { name: 'RealOne', classId: 'sword' }, plainTok)).status === 201, 'a player makes RealOne');
  const realDup = await api('POST', '/characters', { name: 'realone', classId: 'sword' }, otherTok);
  const botDup = await api('POST', '/characters', { name: 'nongbeam', classId: 'sword' }, otherTok);
  ok(realDup.status === 409 && botDup.status === 409 && botDup.text === realDup.text, `a bot's name answers exactly like a taken name (${botDup.status} ${botDup.text})`);
  const guestDup = await api('POST', '/guest', { name: 'NongBeam', classId: 'mage' });
  const guestReal = await api('POST', '/guest', { name: 'RealOne', classId: 'mage' });
  ok(guestDup.status === 409 && guestDup.text === guestReal.text, 'a new guest cannot take it either, same answer');
  ok((await api('POST', '/admin/bots/roster/add', { name: 'realONE' }, ownerTok)).status === 409, 'a bot cannot take a real character’s name');

  // Roll names, then remove one: a bot that never played frees its name.
  const gen = await api('POST', '/admin/bots/roster/generate', { n: 15 }, ownerTok);
  ok(gen.status === 200 && gen.data.added === 15 && gen.data.roster.length === 16, '🎲 adds 15 names');
  ok(gen.data.roster.every((b: any) => ['sword', 'mage', 'gunslinger'].includes(b.classId) && b.level >= 1 && b.status === 'active'), 'each has a class, a level, active');
  ok((await api('POST', '/admin/bots/roster/generate', { n: 0 }, ownerTok)).status === 400 && (await api('POST', '/admin/bots/roster/generate', { n: 101 }, ownerTok)).status === 400, 'count outside 1–100 refused');
  const nb = gen.data.roster.find((b: any) => b.name === 'NongBeam');
  ok((await api('POST', `/admin/bots/roster/${nb.id}/delete`, {}, ownerTok)).status === 200, 'NongBeam removed');
  ok((await api('POST', '/characters', { name: 'NongBeam', classId: 'sword' }, otherTok)).status === 201, 'its name is free for a player again');
  ok((await api('POST', `/admin/bots/roster/${nb.id}/delete`, {}, ownerTok)).status === 404, 'removing it twice → 404');
  ok((await audit('bots-add')).length === 1 && (await audit('bots-generate')).length === 1 && (await audit('bots-remove')).length === 1, 'add / roll / remove are in the audit');
  const swap = await api('POST', '/admin/bots/roster/generate', { n: 5, replace: true }, ownerTok);
  ok(swap.status === 200 && swap.data.roster.filter((b: any) => b.status === 'active').length === 5, '"สุ่มชื่อชุดใหม่" replaces the whole set');

  // ---- no public answer knows the roster
  const lv = await api('GET', '/landing');
  ok(!swap.data.roster.some((b: any) => lv.text.includes(b.name)), 'the landing page data has no bot name');
}

try {
  await run();
} finally {
  await stopServer();
}
finish('bots-server');
