// Contact channels over a real game server (free port, throwaway database, then stopped): the public GET /api/contact,
// the /admin card (who may look / change, strict checks, audit, back to the code's list) and the menu button's place.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish, ok } from './check';
import { CONTACT_MAX, cleanContacts, contactKind, contactMark, contactUrlOk, defaultContacts, readContacts } from '../src/shared/contact';
import { codeMenuLayout, mergeMenuLayout } from '../src/shared/menuLayout';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-contact-test-'));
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

// ---- pure helpers
const FB = 'https://www.facebook.com/profile.php?id=61596904743527';
const DC = 'https://discord.gg/2yYvm79BdU';
const def = defaultContacts();
ok(def.every((d) => contactMark(d.url, d.icon) === d.label.toLowerCase()), 'the code links show their paper marks');
ok(contactMark(def[0]!.url, '⭐') === null && contactMark(def[0]!.url, '') === null, 'another emoji (or none) is shown as set');
ok(contactMark(def[0]!.url, '💬') === null && contactMark('https://example.com', '📘') === null, 'only the matching emoji on its own site');
ok(def.length === 2 && def[0]!.url === FB && def[1]!.url === DC && def.every((l) => l.on), 'code list: Facebook + Discord, both on');
ok(contactUrlOk(FB) && contactUrlOk('http://example.com'), 'https / http accepted');
ok(!contactUrlOk('javascript:alert(1)') && !contactUrlOk('ftp://x.com') && !contactUrlOk('https://a b.com') && !contactUrlOk('discord.gg/x') && !contactUrlOk(''), 'javascript:, ftp:, spaces, no scheme, empty refused');
const row = { label: 'LINE', icon: '🟢', url: 'https://line.me/x', on: true };
ok('links' in cleanContacts([row]), 'a good row passes');
ok('error' in cleanContacts([{ ...row, label: '  ' }]), 'empty name refused');
ok('error' in cleanContacts([{ ...row, url: 'javascript:alert(1)' }]), 'javascript: link refused');
ok('error' in cleanContacts([{ ...row, on: 'yes' }]), 'on must be a boolean');
ok('error' in cleanContacts(Array.from({ length: CONTACT_MAX + 1 }, () => row)), `more than ${CONTACT_MAX} refused`);
ok('error' in cleanContacts('x'), 'not a list refused');
ok('links' in cleanContacts([]), 'an empty list is allowed (hides the links)');
ok(readContacts(null).length === 2 && readContacts('{bad').length === 2, 'no row / unreadable row → the code list');

ok(contactKind(FB) === 'facebook' && contactKind('https://fb.me/x') === 'facebook', 'Facebook links found by host');
ok(contactKind(DC) === 'discord' && contactKind('https://discord.com/invite/x') === 'discord', 'Discord links found by host');
ok(contactKind('https://line.me/x') === null && contactKind('https://notfacebook.com/x') === null && contactKind('bad') === null, 'other hosts / look-alikes / bad links: no button');
ok(['facebook', 'discord'].every((id) => codeMenuLayout().top.includes(id)), 'Facebook + Discord in the code top row');

// ---- menu button: in the code layout, and added to a layout an owner saved before it existed
ok(codeMenuLayout().menu.includes('contact'), 'ติดต่อเรา is in the code menu window');
const saved = mergeMenuLayout({ menu: ['bag', 'settings'], top: ['auto', 'menu'] });
ok(saved.menu.indexOf('contact') === saved.menu.indexOf('settings') - 1 || (saved.menu.includes('contact') && saved.menu.at(-1) === 'settings'), 'an older saved layout gets ติดต่อเรา before ตั้งค่า');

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
  rmSync(dir, { recursive: true, force: true });
}

async function api(method: string, path: string, body?: unknown, token?: string) {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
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

  // ---- public read, no login
  let pub = await api('GET', '/contact');
  ok(pub.status === 200 && pub.data.links.length === 2 && pub.data.links[0].url === FB && pub.data.links[1].url === DC, 'no login: Facebook + Discord');
  ok(pub.data.links.every((l: any) => Object.keys(l).sort().join() === 'icon,label,url'), 'a public link carries only label / icon / url');

  // ---- admin card: who may look / change
  ok((await api('GET', '/admin/contact')).status === 401, 'not logged in → 401');
  ok((await api('GET', '/admin/contact', undefined, plainTok)).status === 403, 'a player cannot read the card');
  ok((await api('GET', '/admin/contact', undefined, gmTok)).status === 403, 'a GM cannot (owner only)');
  const own = await api('GET', '/admin/contact', undefined, ownerTok);
  ok(own.status === 200 && own.data.isDefault === true && own.data.links.length === 2, 'owner sees the code list');

  // ---- saving
  const next = [{ ...def[1]!, on: false }, def[0]!, { label: 'LINE', icon: '🟢', url: 'https://line.me/ti/p/abc', on: true }];
  ok((await api('POST', '/admin/contact', { links: [{ ...next[2], url: 'javascript:alert(1)' }] }, ownerTok)).status === 400, 'bad link refused');
  ok((await api('POST', '/admin/contact', { links: next }, gmTok)).status === 403, 'GM cannot save');
  const saved2 = await api('POST', '/admin/contact', { links: next }, ownerTok);
  ok(saved2.status === 200 && saved2.data.isDefault === false && saved2.data.links.length === 3, 'owner saves 3 rows');
  pub = await api('GET', '/contact');
  ok(pub.data.links.length === 2 && pub.data.links[0].label === 'Facebook' && pub.data.links[1].label === 'LINE', 'public: switched-off Discord hidden, order kept');
  const audit = async () => (await api('GET', '/admin/audit', undefined, ownerTok)).data.filter((r: any) => r.action === 'contact');
  ok((await audit()).length === 1 && /LINE/.test((await audit())[0].details), 'one audit row naming the change');
  await api('POST', '/admin/contact', { links: next }, ownerTok);
  ok((await audit()).length === 1, 'saving the same again adds no audit row');
  ok((await api('POST', '/admin/contact', { links: [] }, ownerTok)).status === 200 && (await api('GET', '/contact')).data.links.length === 0, 'an empty list hides every link');

  // ---- back to the code list
  const reset = await api('POST', '/admin/contact', { reset: true }, ownerTok);
  ok(reset.status === 200 && reset.data.isDefault === true && (await api('GET', '/contact')).data.links.length === 2, 'reset: code list, no row stored');
  ok((await api('POST', '/admin/contact', { links: defaultContacts() }, ownerTok)).data.isDefault === true, 'saving the code list stores no row');
}

try {
  await run();
} finally {
  await stopServer();
}
finish('contact-server');
