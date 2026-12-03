// The /admin bone editor's server side (server/admin-rigs.ts, docs/systems/rig-editor.md), against a real game server this
// script starts on a free port with a throwaway database (never the real server or server/data), then stops.
// Covers: who may do what (401 / 403), bad views refused, draft → publish → rollback with revs going up, the public
// route the game reads (404 before the first publish, the file's animations always), and admin_audit.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { parseRig } from '../src/shared/rig/rigMath';
import { rigFileText, withViews } from '../src/shared/rig/rigEdit';
import { finish, ok } from './check';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-rig-test-'));
const DB_FILE = join(dir, 'test.db');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FILE_TEXT = readFileSync(join(ROOT, 'public/assets/sprites/player/sword_rig/rig.json'), 'utf8');
const FILE = parseRig(JSON.parse(FILE_TEXT));

const PORT = await new Promise<number>((res, rej) => {
  const s = createServer();
  s.once('error', rej);
  s.listen(0, () => {
    const port = (s.address() as { port: number }).port;
    s.close(() => res(port));
  });
});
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
  rmSync(dir, { recursive: true, force: true });
}

async function api(method: string, path: string, body?: unknown, token?: string) {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
}

async function account(username: string): Promise<string> {
  const r = await api('POST', '/register', { username, password: 'secret123' });
  return r.data.token as string;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const bone = (views: any, view: string, id: string) => views[view].bones.find((b: any) => b.id === id);

async function run(): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await fetch(`${BASE}/api/me`);
      break;
    } catch {
      if (i > 150) throw new Error('test server did not start');
      await sleep(100);
    }
  }
  const owner = await account('owner1');
  const gm = await account('gm1');
  const plain = await account('plain1');
  const dbw = new DatabaseSync(DB_FILE);
  dbw.prepare("UPDATE accounts SET admin_role = 'owner' WHERE username = 'owner1'").run();
  dbw.prepare("UPDATE accounts SET admin_role = 'gm' WHERE username = 'gm1'").run();

  // ---------------------------------------------------------- export: unchanged bones give back the file exactly (no diff in the repo)
  ok(rigFileText(FILE) === FILE_TEXT.replace(/\r\n/g, '\n'), 'exporting the file’s own rig writes the same text as rig.json');
  ok(parseRig(JSON.parse(rigFileText(withViews(FILE, FILE.views)))).anims.idle !== undefined, 'an export reads back as a rig');

  // ---------------------------------------------------------- who may use it
  ok((await api('GET', '/admin/rigs/sword/draft')).status === 401, 'no login → 401');
  ok((await api('GET', '/admin/rigs/sword/draft', undefined, plain)).status === 403, 'a player → 403');
  ok((await api('GET', '/admin/rigs/nope/draft', undefined, owner)).status === 404, 'unknown rig → 404');
  const start = await api('GET', '/admin/rigs/sword/draft', undefined, gm);
  ok(start.status === 200 && start.data.source === 'bundled' && start.data.baseRev === 0 && start.data.publishedRev === null, 'GM sees the file before anything is saved');
  ok(JSON.stringify(start.data.views) === JSON.stringify(FILE.views), 'the views served are the file’s');
  ok((await api('GET', '/rigs/sword')).status === 404, 'nothing published → the public route says 404 (the game uses the file)');

  // ---------------------------------------------------------- bad views are refused
  const bad = async (what: string, change: (v: any) => void) => {
    const v = clone(FILE.views) as any;
    change(v);
    const r = await api('PUT', '/admin/rigs/sword/draft', { views: v }, owner);
    ok(r.status === 400 && typeof r.data.error === 'string', `refused: ${what} (${r.status} ${r.data.error ?? ''})`);
  };
  await bad('no views', (v) => { for (const k of Object.keys(v)) delete v[k]; });
  await bad('pivot far outside the picture', (v) => { bone(v, 'front', 'head').pivot = [5, 0.5]; });
  await bad('pivot not a number', (v) => { bone(v, 'front', 'head').pivot = ['a', 0.5]; });
  await bad('at far outside the parent', (v) => { bone(v, 'back', 'torso').at = [0.5, -3]; });
  await bad('rest angle too big', (v) => { bone(v, 'front', 'sword').rot = 9999; });
  await bad('unknown picture', (v) => { bone(v, 'front', 'head').part = 'dragon_head'; });
  await bad('changed parent', (v) => { bone(v, 'front', 'head').parent = 'hips'; });
  await bad('a bone removed', (v) => { v.front.bones = v.front.bones.filter((b: any) => b.id !== 'cape_3'); v.front.order = v.front.order.filter((id: string) => id !== 'cape_3'); });
  await bad('a bone added', (v) => { v.front.bones.push({ id: 'tail', parent: 'hips', at: [0.5, 0.5], pivot: [0.5, 0.5] }); });
  await bad('a bone twice in the order', (v) => { v.front.order[1] = v.front.order[0]; });
  await bad('a bone left out of the order', (v) => { v.back.order.pop(); });
  await bad('root far away', (v) => { v.front.root = [0, 99999]; });
  await bad('a loop of parents', (v) => { bone(v, 'front', 'hips').parent = 'torso'; bone(v, 'front', 'hips').at = [0.5, 0.5]; });
  const big = await api('PUT', '/admin/rigs/sword/draft', JSON.stringify({ views: FILE.views, note: 'x'.repeat(70 * 1024) }), owner);
  ok(big.status === 413, `too big a body → 413 (${big.status})`);
  ok((await api('POST', '/admin/rigs/sword/publish', {}, owner)).status === 400, 'publishing with no draft is refused');

  // ---------------------------------------------------------- draft → publish
  const v1 = clone(FILE.views) as any;
  bone(v1, 'front', 'head').pivot = [0.52, 0.9];
  bone(v1, 'front', 'sword').rot = 150;
  bone(v1, 'back', 'hand_f').part = 'hand_r';
  v1.front.order.reverse();
  v1.front.root = [3, 200];
  ok((await api('PUT', '/admin/rigs/sword/draft', { views: v1, baseRev: 0, note: 'หัว' }, plain)).status === 403, 'a player cannot save a draft');
  const saved = await api('PUT', '/admin/rigs/sword/draft', { views: v1, baseRev: 0, note: 'หัว', anims: { junk: 1 } }, gm);
  ok(saved.status === 200, `GM saves a draft (${saved.data.error ?? ''})`);
  const d = await api('GET', '/admin/rigs/sword/draft', undefined, owner);
  ok(d.data.source === 'draft' && bone(d.data.views, 'front', 'head').pivot[0] === 0.52 && d.data.views.front.root[0] === 3, 'the draft comes back as saved');
  ok((await api('GET', '/rigs/sword')).status === 404, 'a draft is not in the game');
  const p1 = await api('POST', '/admin/rigs/sword/publish', { note: 'ครั้งแรก' }, gm);
  ok(p1.status === 200 && p1.data.rev === 1, `GM publishes rev 1 (${JSON.stringify(p1.data)})`);
  const after = await api('GET', '/admin/rigs/sword/draft', undefined, owner);
  ok(after.data.source === 'published' && after.data.baseRev === 1, 'after publishing the editor starts from rev 1');
  const pub = await api('GET', '/rigs/sword');
  ok(pub.status === 200 && pub.data.rev === 1, 'the game reads rev 1');
  const game = parseRig(pub.data);
  ok(bone(game.views, 'front', 'sword').rot === 150 && bone(game.views, 'back', 'hand_f').part === 'hand_r', 'the game rig has the edited bones');
  ok(JSON.stringify(game.anims) === JSON.stringify(FILE.anims) && game.pxPerUnit === FILE.pxPerUnit, 'animations and scale are the file’s, whatever the page sent');

  // a second publish, then the owner goes back to rev 1
  const v2 = clone(v1);
  bone(v2, 'front', 'head').pivot = [0.6, 0.9];
  await api('PUT', '/admin/rigs/sword/draft', { views: v2, baseRev: 1 }, owner);
  const p2 = await api('POST', '/admin/rigs/sword/publish', {}, owner);
  ok(p2.data.rev === 2, 'rev 2');
  const revs = await api('GET', '/admin/rigs/sword/revisions', undefined, gm);
  ok(revs.data.revisions?.map((r: any) => r.rev).join() === '2,1', 'revisions listed newest first');
  const r1 = await api('GET', '/admin/rigs/sword/revisions/1', undefined, gm);
  ok(bone(r1.data.views, 'front', 'head').pivot[0] === 0.52, 'an old revision can be looked at');
  ok((await api('POST', '/admin/rigs/sword/rollback', { rev: 1 }, gm)).status === 403, 'GM cannot roll back (owner only)');
  ok((await api('POST', '/admin/rigs/sword/rollback', { rev: 99 }, owner)).status === 404, 'rolling back to a missing revision → 404');
  const rb = await api('POST', '/admin/rigs/sword/rollback', { rev: 1 }, owner);
  ok(rb.status === 200 && rb.data.rev === 3, 'owner rolls back: published as rev 3');
  const now = parseRig((await api('GET', '/rigs/sword')).data);
  ok(bone(now.views, 'front', 'head').pivot[0] === 0.52, 'the game now reads rev 1’s layout again');

  // throwing a draft away
  await api('PUT', '/admin/rigs/sword/draft', { views: v2 }, owner);
  ok((await api('DELETE', '/admin/rigs/sword/draft', undefined, owner)).status === 200, 'the draft can be thrown away');
  ok((await api('GET', '/admin/rigs/sword/draft', undefined, owner)).data.source === 'published', 'then the editor starts from the published one');

  // ---------------------------------------------------------- audit
  const acts = (dbw.prepare("SELECT action FROM admin_audit WHERE target = 'sword' ORDER BY id").all() as { action: string }[]).map((r) => r.action);
  ok(['rig-draft', 'rig-publish', 'rig-rollback', 'rig-draft-delete'].every((a) => acts.includes(a)), `audit has every kind (${acts.join()})`);
  dbw.close();
}

try {
  await run();
} catch (e) {
  ok(false, `test crashed: ${(e as Error).stack ?? e}`);
} finally {
  await stopServer();
}
finish('rig-editor');
