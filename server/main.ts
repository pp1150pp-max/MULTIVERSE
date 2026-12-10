// MULTIVERSE game server. Run with `npm run server` (or `npm run online` to build the game first).
// Serves the account API under /api and, when `dist/` exists, the game itself — so friends only
// need a browser and this computer's address.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { applyBalance, currentBalance } from '../src/shared/balance';
import { syncStatT1 } from './itemRewrite';
import { clientIp } from './clientIp';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { Db, type SessionAccount } from './db';
import { AttemptLimiter, hashPassword, newToken, SESSION_MS, verifyPassword } from './auth';
import {
  banMessage, checkCharacterName, checkPassword, checkUsername, GUEST_PER_IP_HOUR, isClassId, MAX_CHARACTERS,
  NET_ROUTE_PATH, type NetRouteResponse, type AuthResponse, type CharacterSummary, type GuestResponse, type MeResponse,
} from '../src/shared/api';
import { newCharacterData } from '../src/shared/sim/Player';
import { cleanLook, type CharLook } from '../src/shared/data/charLook';
import { GameWorld } from './world';
import { bearer, HttpError, readJson, send, str } from './http';
import { adminApi } from './admin';
import { mapsPublicApi } from './admin-maps';
import { rigsPublicApi } from './admin-rigs';
import { CLIENT_MEM_PATH, memConfig } from '../src/shared/fxLayerTuning';
import { landingPublicApi } from './landing';
import { contactPublicApi } from './contact';
import { GAME_ORIGIN, LANDING_HOSTS } from '../src/shared/landing';
import { applyMaps } from './maps-live';
import { warmChestGround } from '../src/shared/chestSpots';
import { ZONES } from '../src/shared/data/zones';
import { googleApi, googleLoginOn } from './google-api';
import { loadGoogleConfig } from './google';
import { accountApi } from './account-api';
import { LANG_CONFIG_PATH, type LangConfigResponse } from '../src/shared/i18n/translator';
import { directPort } from './direct';
import { Backups } from './backup';
import { HISTORY_DAYS } from '../src/shared/admin';
import { controlFilePath, CTRL_C_WINDOW_MS, DoublePress, isLocalControl, STOP_PATH, type ControlFile } from './control';
import { createInterface } from 'node:readline';
import { RESTART_EXIT_CODE, SHUTDOWN_SECONDS, SHUTDOWN_SECONDS_MAX, shutdownSeconds, shutdownWarning, type ShutdownMode } from '../src/shared/net/protocol';
import { rmSync, writeFileSync } from 'node:fs';
import { announceShared, runningTunnel, startTunnel } from './tunnel';
import { applyCardTuning } from '../src/shared/cardTuning';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT ?? 2567);
/** Address to listen on. 0.0.0.0 = the home network too (Windows PC); the VPS unit sets 127.0.0.1 so only
 * cloudflared on the same machine reaches it (tools/multiverse.service). */
const HOST = process.env.MULTIVERSE_HOST || '0.0.0.0';
const DB_FILE = process.env.DB_FILE ?? join(ROOT, 'server', 'data', 'multiverse.db');
const DIST = join(ROOT, 'dist');
/** `--public`: also open a Cloudflare link so friends can join from anywhere (npm run online). */
const PUBLIC = process.argv.includes('--public');

/** Set by npm run online (server/online-main.ts), which starts the server again after a restart. */
const SUPERVISED = process.env.MULTIVERSE_SUPERVISED === '1';
// Output goes through npm run online's pipe. If that process is gone, a write must not take the server
// down without the countdown and save: drop the output instead.
process.stdout.on('error', () => {});
process.stderr.on('error', () => {});
/** SHUTDOWN_SECONDS env only shortens every countdown, for tests. */
const TEST_COUNTDOWN_CAP = Math.max(0, Math.floor(Number(process.env.SHUTDOWN_SECONDS) || 0));
const countdownOf = (secs: number): number => (TEST_COUNTDOWN_CAP ? Math.max(1, Math.min(secs, TEST_COUNTDOWN_CAP)) : secs);
const CONTROL_FILE = controlFilePath(DB_FILE, PORT);
const CONTROL_TOKEN = randomBytes(32).toString('hex');

const db = new Db(DB_FILE);
// The owner's card numbers (/admin "การ์ด") are in force from the start.
applyCardTuning(db.cardTuning());
// The saved game balance (admin "ปรับสมดุล" tab) before any character, stash or listing is read.
applyBalance(db.balance());
// The published map layouts (admin map editor) replace the bundled JSON before any room is made (unless the switch is off).
applyMaps(db);
// Where treasure chests may come up, searched before anyone is in (src/shared/chestSpots.ts).
warmChestGround(Object.values(ZONES));
const backups = new Backups(db, DB_FILE);
// Saved items follow the T1 table in use (owner 2026-11-30): a changed table or switch is brought to every saved item now (backup first).
syncStatT1(db, backups);
const limiter = new AttemptLimiter();
/** Brake on making guests: each new guest counts as one "attempt" for its address. */
const guestLimiter = new AttemptLimiter(GUEST_PER_IP_HOUR, 60 * 60 * 1000);
const CLEANUP_MS = 60 * 60 * 1000;
db.deleteExpiredSessions();

/** The logged-in account (or guest) for this request, or a 401. */
function requireAccount(req: IncomingMessage): SessionAccount {
  const token = bearer(req);
  const acc = token ? db.sessionAccount(token) : undefined;
  if (!acc) throw new HttpError(401, 'กรุณาเข้าสู่ระบบใหม่');
  return acc;
}

/** Like requireAccount, but guests (who have exactly one character) are turned away. */
function requireRealAccount(req: IncomingMessage): SessionAccount {
  const acc = requireAccount(req);
  if (acc.guest) throw new HttpError(403, 'Guest ทำแบบนี้ไม่ได้ — สมัครสมาชิกก่อน');
  return acc;
}

/** Deletes guests nobody has played for a day (never one that is in the world right now). */
function cleanupGuests(): void {
  const n = db.deleteStaleGuests(world.onlineAccounts());
  if (n) console.log(`[guest] deleted ${n} guest(s) not online for a day`);
  db.deleteExpiredSessions();
}

/** `google`: the login came from Google (for a while it may set a new password without the old one). */
function startSession(accountId: number, username: string, google = false): AuthResponse {
  const token = newToken();
  const now = Date.now();
  db.createSession(token, accountId, now + SESSION_MS, google ? now : null);
  return { token, username };
}

// ------------------------------------------------------------ API

async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const method = req.method ?? 'GET';

  if (path.startsWith('/api/admin/')) {
    return adminApi(req, res, path, db, world, { supervised: SUPERVISED, stopping: () => stopMode, seconds: () => stopSeconds, stop: beginStop, cancel: cancelStop }, backups);
  }

  // npm run stop-server (server/stop-main.ts): only from this computer, with the token in CONTROL_FILE.
  if (method === 'POST' && path === STOP_PATH) {
    if (!isLocalControl(req, CONTROL_TOKEN)) throw new HttpError(403, 'Forbidden');
    const body = await readJson(req);
    const secs = shutdownSeconds(body.seconds);
    if (secs === null) throw new HttpError(400, `เวลานับถอยหลังต้องเป็น ${SHUTDOWN_SECONDS}–${SHUTDOWN_SECONDS_MAX} วินาที`);
    const err = beginStop(body.mode === 'restart' ? 'restart' : 'shutdown', 'npm run stop-server', secs);
    if (err && !stopMode) throw new HttpError(400, err);
    return send(res, 202, { seconds: stopSeconds, mode: stopMode, note: err });
  }
  // stop-server asks while it waits, to notice a cancelled countdown.
  if (method === 'GET' && path === STOP_PATH) {
    if (!isLocalControl(req, CONTROL_TOKEN)) throw new HttpError(403, 'Forbidden');
    return send(res, 200, { mode: stopMode });
  }

  // The browser reads these before it loads pictures (src/client/mapSync.ts).
  if (mapsPublicApi(res, path, method, new URL(req.url ?? '/', 'http://localhost'), db)) return;
  // The papercraft rig's published bone layout (/admin bone editor), read by src/client/rig/RigActor.ts; 404 = rig.json.
  if (rigsPublicApi(res, path, method, db)) return;
  // Low-memory mode settings (/admin, src/client/lowMem.ts): read before the game's pictures load, no login.
  if (method === 'GET' && path === CLIENT_MEM_PATH) return send(res, 200, memConfig(currentBalance().fxLayer));
  // The landing page (landing.html, docs/systems/landing.md): close beta window + latest notes, no login.
  if (landingPublicApi(res, path, method, db)) return;
  // Contact channels for the Login screen and the in-game menu (src/shared/contact.ts), no login.
  if (contactPublicApi(res, path, method, db)) return;

  if (await googleApi(req, res, path, { db, world, startSession })) return;
  if (await accountApi(req, res, path, { db, world, startSession, googleOn: () => googleLoginOn(db) && !!loadGoogleConfig(ROOT) })) return;

  // Where the game connection may go past Cloudflare (src/client/net/route.ts), asked before every (re)connect.
  if (method === 'GET' && path === `/api${NET_ROUTE_PATH}`) return send(res, 200, { direct: world.directUrl() } satisfies NetRouteResponse);

  // May players pick English? (/admin switch, read before the title screen: src/client/i18n.ts, docs/systems/i18n.md)
  if (method === 'GET' && path === `/api${LANG_CONFIG_PATH}`) return send(res, 200, { english: currentBalance().english, loginLook: currentBalance().loginLook, modularChar: currentBalance().modularChar.on } satisfies LangConfigResponse);

  if (method === 'POST' && path === '/api/register') {
    const ip = clientIp(req);
    if (limiter.blocked(ip)) throw new HttpError(429, 'ลองผิดหลายครั้งเกินไป รอสักครู่แล้วลองใหม่');
    const body = await readJson(req);
    const username = str(body.username).trim();
    const password = str(body.password);
    const bad = checkUsername(username) ?? checkPassword(password);
    if (bad) throw new HttpError(400, bad);
    if (db.findAccount(username)) {
      limiter.fail(ip);
      throw new HttpError(409, 'ชื่อผู้ใช้นี้มีคนใช้แล้ว');
    }
    const passHash = await hashPassword(password);
    // Signing up from a browser that plays a guest: that guest becomes the new account, character and all.
    const guestToken = str(body.guestToken);
    const guest = guestToken ? db.sessionAccount(guestToken) : undefined;
    if (guest?.guest) {
      world.kickAccount(guest.id, 'ตัวละคร Guest ย้ายเข้าบัญชีใหม่แล้ว — เข้าสู่ระบบเพื่อเล่นต่อ');
      if (!db.upgradeGuest(guest.id, username, passHash)) throw new HttpError(409, 'ชื่อผู้ใช้นี้มีคนใช้แล้ว');
      console.log(`[account] registered ${username} (from guest #${guest.id})`);
      return send(res, 201, startSession(guest.id, username));
    }
    const id = db.createAccount(username, passHash);
    if (id === null) {
      limiter.fail(ip);
      throw new HttpError(409, 'ชื่อผู้ใช้นี้มีคนใช้แล้ว');
    }
    console.log(`[account] registered ${username}`);
    return send(res, 201, startSession(id, username));
  }

  // New guest (name + class). Sent with a guest's token, it replaces that guest ("start a new guest").
  if (method === 'POST' && path === '/api/guest') {
    const ip = clientIp(req);
    if (guestLimiter.blocked(ip)) throw new HttpError(429, `สร้าง Guest ได้ไม่เกิน ${GUEST_PER_IP_HOUR} ตัวต่อชั่วโมง รอสักครู่แล้วลองใหม่`);
    const body = await readJson(req);
    const name = str(body.name).trim();
    const bad = checkCharacterName(name);
    if (bad) throw new HttpError(400, bad);
    if (!isClassId(body.classId)) throw new HttpError(400, 'กรุณาเลือกคลาส');
    const look = bodyLook(body);
    const token = bearer(req);
    const old = token ? db.sessionAccount(token) : undefined;
    const replacing = old?.guest ? old.id : -1;
    if (db.characterNameTaken(name, replacing)) throw new HttpError(409, 'ชื่อตัวละครนี้มีคนใช้แล้ว');
    if (replacing >= 0) {
      world.kickAccount(replacing, 'เริ่ม Guest ใหม่แล้ว');
      db.deleteGuest(replacing);
    }
    guestLimiter.fail(ip);
    const { accountId, character } = db.createGuest(randomBytes(8).toString('hex'), newCharacterData(name, body.classId, look));
    const session = startSession(accountId, '');
    console.log(`[guest] #${accountId} created ${name} (${body.classId})${replacing >= 0 ? ` replacing guest #${replacing}` : ''}`);
    return send(res, 201, { token: session.token, character } satisfies GuestResponse);
  }

  if (method === 'POST' && path === '/api/login') {
    const ip = clientIp(req);
    if (limiter.blocked(ip)) throw new HttpError(429, 'ลองผิดหลายครั้งเกินไป รอสักครู่แล้วลองใหม่');
    const body = await readJson(req);
    const acc = db.findAccount(str(body.username).trim());
    if (!acc || !(await verifyPassword(str(body.password), acc.pass_hash))) {
      limiter.fail(ip);
      throw new HttpError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
    limiter.clear(ip);
    // Checked after the password, so a ban (and its reason) is only shown to the account's owner.
    const ban = db.activeBan(acc.id);
    if (ban) throw new HttpError(403, banMessage(ban.until, ban.reason));
    return send(res, 200, startSession(acc.id, acc.username));
  }

  if (method === 'POST' && path === '/api/logout') {
    const token = bearer(req);
    if (token) db.deleteSession(token);
    return send(res, 200, {});
  }

  if (method === 'GET' && path === '/api/me') {
    const acc = requireAccount(req);
    const google = acc.guest ? null : db.googleOf(acc.id)?.email ?? null;
    return send(res, 200, { username: acc.guest ? 'Guest' : acc.username, guest: acc.guest, google, hasPassword: !acc.guest && db.hasPassword(acc.id) } satisfies MeResponse);
  }

  if (path === '/api/characters' && method === 'GET') {
    const acc = requireAccount(req);
    return send(res, 200, db.listCharacters(acc.id) satisfies CharacterSummary[]);
  }

  if (path === '/api/characters' && method === 'POST') {
    const acc = requireRealAccount(req);
    const body = await readJson(req);
    const name = str(body.name).trim();
    const bad = checkCharacterName(name);
    if (bad) throw new HttpError(400, bad);
    if (!isClassId(body.classId)) throw new HttpError(400, 'กรุณาเลือกคลาส');
    const look = bodyLook(body);
    if (db.countCharacters(acc.id) >= MAX_CHARACTERS) throw new HttpError(400, `สร้างตัวละครได้สูงสุด ${MAX_CHARACTERS} ตัวต่อบัญชี`);
    if (db.characterNameTaken(name)) throw new HttpError(409, 'ชื่อตัวละครนี้มีคนใช้แล้ว');
    const created = db.createCharacter(acc.id, newCharacterData(name, body.classId, look));
    console.log(`[character] ${acc.username} created ${name} (${body.classId})`);
    return send(res, 201, created);
  }

  // A character made before the modular look picks one, once (the dressing page, docs/systems/modular-char.md). Guests too.
  const dress = method === 'POST' && /^\/api\/characters\/(\d+)\/look$/.exec(path);
  if (dress) {
    const acc = requireAccount(req);
    const body = await readJson(req);
    const look = cleanLook(body.look);
    if (!look) throw new HttpError(400, 'หน้าตาตัวละครไม่ถูกต้อง');
    if (world.isCharacterOnline(Number(dress[1]))) throw new HttpError(409, 'ตัวละครนี้กำลังเล่นอยู่ — ออกจากเกมก่อน');
    const c = db.setCharacterLook(acc.id, Number(dress[1]), look);
    if (!c) throw new HttpError(409, 'ตัวละครนี้เลือกหน้าตาไปแล้ว');
    console.log(`[character] #${acc.id} dressed character #${dress[1]}`);
    return send(res, 200, c);
  }

  const del = method === 'DELETE' && /^\/api\/characters\/(\d+)$/.exec(path);
  if (del) {
    const acc = requireRealAccount(req);
    // Another device of the account may be playing it: its next save would bring it back.
    if (world.isCharacterOnline(Number(del[1]))) throw new HttpError(409, 'ตัวละครนี้กำลังเล่นอยู่ — ออกจากเกมก่อนแล้วค่อยลบ');
    const gone = db.listCharacters(acc.id).find((c) => c.id === Number(del[1]));
    if (!db.deleteCharacter(acc.id, Number(del[1]))) throw new HttpError(404, 'ไม่พบตัวละครนี้');
    if (gone) world.tutCharacterGone(acc.id, gone.name);
    console.log(`[character] ${acc.username} deleted character #${del[1]}`);
    return send(res, 200, {});
  }

  throw new HttpError(404, 'ไม่พบ API นี้');
}

// ------------------------------------------------------------ static game files

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
};

/** Vite's build output: `assets/<name>-<hash>.<ext>`. A new build gets new names, so these never change. */
const HASHED = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|png|jpg|svg)$/;

/**
 * Browser caching. Hashed build files are cached for a year: new code ships under new names.
 * Everything else (index.html, the sprites copied from public/ under fixed names) is `no-cache`:
 * the browser keeps its copy but checks every time, and gets a body-less 304 when the file is
 * unchanged. So art and code changed before a restart reach players right away.
 */
function cacheControl(path: string): string {
  return HASHED.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache';
}

/** True when the browser's copy (If-None-Match, else If-Modified-Since) is still current. */
function notModified(req: IncomingMessage, etag: string, mtime: Date): boolean {
  const inm = req.headers['if-none-match'];
  if (inm) return inm.split(',').some((t) => t.trim() === etag || t.trim() === '*');
  const ims = req.headers['if-modified-since'];
  // HTTP dates carry whole seconds only.
  return !!ims && Math.floor(mtime.getTime() / 1000) <= Math.floor(Date.parse(ims) / 1000);
}

async function serveStatic(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  let file = resolve(DIST, '.' + decodeURIComponent(path));
  if (file !== DIST && !file.startsWith(DIST + sep)) throw new HttpError(403, 'Forbidden');
  try {
    let info = await stat(file);
    if (info.isDirectory()) {
      file = join(file, 'index.html');
      info = await stat(file);
    }
    const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    const headers = { 'Cache-Control': cacheControl(path), ETag: etag, 'Last-Modified': info.mtime.toUTCString() };
    if (notModified(req, etag, info.mtime)) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    const data = await readFile(file);
    res.writeHead(200, {
      ...headers,
      'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': data.length,
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    if (path === '/' || path === '/index.html') {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('ยังไม่ได้ build ตัวเกม — ปิด server แล้วรัน npm run online แทน npm run server');
      return;
    }
    throw new HttpError(404, 'Not found');
  }
}

// ------------------------------------------------------------ server

/** Pages served without `.html`: the admin page (its data comes from /api/admin, which checks the role) and the public /privacy, /terms and /landing pages. */
const PAGES = new Set(['/admin', '/privacy', '/terms', '/landing']);

/** The request came in on the owner's main domain (LANDING_HOSTS), not the game's own (docs/systems/landing.md). */
function onMainDomain(req: IncomingMessage): boolean {
  const host = (req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
  return LANDING_HOSTS.includes(host);
}

/**
 * The main domain: "/" is the landing page (switch `apex` in /admin, off = the game), /landing goes to "/", and the
 * game's own pages (the game, /admin, /privacy, /terms) go to the game's domain, so logins stay there. Files and /api
 * stay (the page loads its pictures and reads /api/landing). True = answered.
 */
async function mainDomain(req: IncomingMessage, res: ServerResponse, path: string, search: string): Promise<boolean> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const to = (loc: string, code = 302) => {
    res.writeHead(code, { Location: loc, 'Cache-Control': 'no-store' });
    res.end();
    return true;
  };
  if (path === '/landing' || path === '/landing/' || path === '/landing.html') return to('/' + search);
  if (path === '/') {
    if (!db.landingConfig().apex) return to(GAME_ORIGIN + '/' + search);
    await serveStatic(req, res, '/landing.html');
    return true;
  }
  if (path === '/index.html' || path === '/admin/' || PAGES.has(path) || path === '/admin.html') return to(GAME_ORIGIN + path + search);
  return false;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  try {
    if (!path.startsWith('/api/') && onMainDomain(req) && (await mainDomain(req, res, path, url.search))) return;
    if (path.startsWith('/api/')) await api(req, res, path);
    else if ((req.method === 'GET' || req.method === 'HEAD') && PAGES.has(path)) await serveStatic(req, res, path + '.html');
    else if (path === '/landing/') {
      res.writeHead(301, { Location: '/landing' });
      res.end();
    }
    else if (path === '/admin/') {
      // The page loads its files by relative paths (Vite base './'), which only work from /admin.
      res.writeHead(301, { Location: '/admin' });
      res.end();
    }
    else if (req.method === 'GET' || req.method === 'HEAD') await serveStatic(req, res, path);
    else throw new HttpError(405, 'Method not allowed');
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    console.error(e);
    send(res, 500, { error: 'server มีปัญหา ลองใหม่อีกครั้ง' });
  }
});

const world = new GameWorld(db, server);

// Direct game connections (server/direct.ts): Caddy passes wss://<direct hostname>/ws here. Only the WebSocket
// upgrade on /ws is answered; every other request gets a 404 (login and /admin stay behind Cloudflare).
const DIRECT_PORT = directPort(PORT);
if (DIRECT_PORT > 0) {
  const direct = createServer((_req, res) => {
    res.writeHead(404).end();
  });
  direct.on('error', (e) => console.error(`[direct] port ${DIRECT_PORT} ใช้ไม่ได้ — ต่อตรงปิดอยู่ (${(e as Error).message})`));
  direct.listen(DIRECT_PORT, '127.0.0.1', () => world.attachDirect(direct, DIRECT_PORT));
}
cleanupGuests();
setInterval(cleanupGuests, CLEANUP_MS);
// "มีอะไรใหม่": a note added by tools/add-news.ts (another process) reaches players online within a few seconds.
world.newsPoll();
setInterval(() => world.newsPoll(), 5000).unref();
backups.startDaily();

// History for the admin page's graphs: who is online, once a minute (STATS_SAMPLE_MS only for tests),
// and old sessions/chat/samples deleted every hour (HISTORY_DAYS).
const SAMPLE_MS = Math.max(1000, Number(process.env.STATS_SAMPLE_MS) || 60_000);
setInterval(() => {
  try {
    db.addSample(world.sample());
  } catch (e) {
    console.error('[stats] sample failed', e);
  }
}, SAMPLE_MS).unref();
const prune = () => {
  try {
    const n = db.pruneHistory(Date.now(), HISTORY_DAYS);
    if (n) console.log(`[history] deleted ${n} old row(s)`);
  } catch (e) {
    console.error('[history] cleanup failed', e);
  }
};
prune();
setInterval(prune, CLEANUP_MS).unref();

server.listen(PORT, HOST, () => {
  writeFileSync(CONTROL_FILE, JSON.stringify({ pid: process.pid, port: PORT, token: CONTROL_TOKEN } satisfies ControlFile));
  console.log(`\nMULTIVERSE server พร้อมแล้ว — port ${PORT}`);
  console.log(`  เครื่องนี้:   http://localhost:${PORT}`);
  if (HOST === '0.0.0.0') for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      console.log(`  Wi-Fi บ้าน:  http://${a.address}:${PORT}`);
    }
  }
  console.log(`  ฐานข้อมูล:  ${DB_FILE}\n`);
  // A tunnel window (npm run tunnel) that is already up keeps its link across server restarts.
  const shared = PUBLIC ? runningTunnel(PORT) : null;
  if (shared) announceShared(shared);
  else if (PUBLIC) void startTunnel(PORT).then((t) => (tunnel = t));
  else if (!SUPERVISED) console.log('  (อยากได้ลิงก์ให้เพื่อนนอกบ้าน: ปิดหน้าต่างนี้ แล้วใช้ npm run online แทน)\n');
});

let tunnel: Awaited<ReturnType<typeof startTunnel>> = null;

// ------------------------------------------------------------ stopping

/**
 * Every way of stopping (Ctrl+C twice, npm run stop-server, the admin page) warns the players for
 * SHUTDOWN_SECONDS, then saves everyone and exits. A restart exits with RESTART_EXIT_CODE, and
 * npm run online (server/online-main.ts) starts the server again. While counting down, typing
 * `c` + Enter in this window (or the admin page's button) cancels; `f` + Enter stops at once.
 */
let stopMode: ShutdownMode | null = null;
let stopTimer: ReturnType<typeof setTimeout> | undefined;
let finished = false;
const STOP_HINT = '  พิมพ์ c แล้ว Enter เพื่อยกเลิก · พิมพ์ f แล้ว Enter เพื่อปิดทันที (ยังเซฟทุกคน)';

/** Length of the countdown running now (seconds). */
let stopSeconds = countdownOf(SHUTDOWN_SECONDS);

function beginStop(mode: ShutdownMode, by: string, seconds = SHUTDOWN_SECONDS): string | null {
  if (stopMode) return `กำลัง${stopMode === 'restart' ? 'รีสตาร์ท' : 'ปิด'}อยู่แล้ว`;
  if (mode === 'restart' && !SUPERVISED) return 'server นี้ไม่ได้เปิดด้วย npm run online จึงเปิดใหม่เองไม่ได้ — ใช้ "ปิด server" แล้วเปิดใหม่เอง';
  stopMode = mode;
  stopSeconds = countdownOf(seconds);
  console.log(`\n[server] ${by}: ${mode === 'restart' ? 'restarting' : 'shutting down'} in ${stopSeconds} s (players warned)`);
  console.log(STOP_HINT);
  let left = stopSeconds;
  // The owner's wording from the admin page (or the default), read once when the countdown starts.
  const template = db.shutdownTexts()[mode];
  const tick = () => {
    if (left <= 0) return finishStop(mode);
    world.announceShutdown(mode, left, shutdownWarning(mode, left, template));
    left--;
    stopTimer = setTimeout(tick, 1000);
  };
  tick();
  return null;
}

/** Stops a countdown: players are told, joins are allowed again. Returns why it can't, or null. */
function cancelStop(by: string): string | null {
  if (!stopMode || finished) return 'ไม่ได้นับถอยหลังอยู่';
  clearTimeout(stopTimer);
  const mode = stopMode;
  stopMode = null;
  world.cancelShutdown(mode);
  console.log(`[server] ${by}: ${mode === 'restart' ? 'restart' : 'shutdown'} cancelled`);
  return null;
}

function finishStop(mode: ShutdownMode): void {
  if (finished) return;
  finished = true;
  clearTimeout(stopTimer);
  let n = 0;
  try {
    n = world.closeAll(mode);
  } catch (e) {
    console.error('[server] saving players failed', e);
  }
  console.log(`[server] saved and disconnected ${n} player(s); ${mode === 'restart' ? 'restarting' : 'stopped'}`);
  rmSync(CONTROL_FILE, { force: true });
  tunnel?.kill();
  server.close();
  // A moment for the goodbye messages to go out before the process ends.
  setTimeout(() => {
    db.close();
    process.exit(mode === 'restart' ? RESTART_EXIT_CODE : 0);
  }, 300);
}

// Ctrl+C: one press only prints a hint; a second within CTRL_C_WINDOW_MS starts the countdown. During the
// countdown Ctrl+C does nothing more (c / f + Enter instead). SIGTERM starts the countdown right away.
const ctrlC = new DoublePress(CTRL_C_WINDOW_MS);
process.on('SIGINT', () => {
  if (stopMode) return console.log(`\n[server] กำลังนับถอยหลังอยู่\n${STOP_HINT}`);
  if (ctrlC.press(Date.now())) beginStop('shutdown', 'Ctrl+C');
  else console.log(`\n  กด Ctrl+C อีกครั้งภายใน ${CTRL_C_WINDOW_MS / 1000} วินาทีเพื่อปิด server`);
});
process.on('SIGTERM', () => {
  if (!stopMode) beginStop('shutdown', 'SIGTERM');
});

// Typed commands in the server window. stdin may be a pipe or already closed (npm, a background
// task, tests): then there is simply nothing to read.
try {
  const rl = createInterface({ input: process.stdin, terminal: false });
  rl.on('line', (line) => {
    const cmd = line.trim().toLowerCase();
    if (cmd === 'c') {
      const err = cancelStop('typed c');
      if (err) console.log(`  ${err}`);
    } else if (cmd === 'f') {
      if (stopMode) {
        console.log('[server] stopping now');
        finishStop(stopMode);
      } else console.log('  ไม่ได้นับถอยหลังอยู่ (f ใช้ระหว่างนับถอยหลังเท่านั้น)');
    }
  });
  rl.on('error', () => {});
  process.stdin.on('error', () => {});
} catch {
  // no stdin at all
}

/** The look a creation request carries: none = undefined (an old browser); one not on the lists = 400. */
function bodyLook(body: Record<string, unknown>): CharLook | undefined {
  if (body.look === undefined || body.look === null) return undefined;
  const look = cleanLook(body.look);
  if (!look) throw new HttpError(400, 'หน้าตาตัวละครไม่ถูกต้อง');
  return look;
}
