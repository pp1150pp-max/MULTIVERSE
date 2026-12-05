// Player bots, PR 4, over a real game server: what a real player gets when they act on an online bot is what they get
// from a real player who never answers, word for word. Party invite, trade request, whisper, party search, friend
// requests (online and offline bot), block and report. No path says "not found" while a bot is online, nothing a
// player receives says bot, and a bot leaving calls off a trade request to it like a real logout.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish, ok } from './check';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-bots-respond-test-'));
const DB_FILE = join(dir, 'test.db');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  env: { ...process.env, PORT: String(PORT), DB_FILE, BOT_STEP_MS: '100' },
  stdio: ['ignore', 'ignore', 'inherit'],
});

async function api(method: string, path: string, body?: unknown, token?: string) {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
}

function joinWorld(token: string, characterId: number) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws`);
  const msgs: any[] = [];
  const raw: string[] = [];
  const ready = new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error('join timed out')), 10_000);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', token, characterId }));
    ws.onmessage = (e) => {
      raw.push(String(e.data));
      const m = JSON.parse(String(e.data));
      msgs.push(m);
      if (m.t === 'snap') {
        clearTimeout(t);
        res();
      }
    };
  });
  const act = (o: object) => ws.send(JSON.stringify({ t: 'act', ...o }));
  const snap = () => msgs.filter((m) => m.t === 'snap').at(-1);
  return { ws, msgs, raw, ready, act, snap };
}
type Client = ReturnType<typeof joinWorld>;

async function account(user: string, name: string) {
  const tok = (await api('POST', '/register', { username: user, password: 'secret123' })).data.token as string;
  await api('POST', '/characters', { name, classId: 'sword' }, tok);
  const chars = (await api('GET', '/characters', undefined, tok)).data as { id: number; name: string }[];
  return { tok, char: chars.find((c) => c.name === name)!.id };
}

/** Waits until `f` is true (checked every 100 ms), up to `ms`. */
async function until(f: () => boolean, ms = 8000): Promise<boolean> {
  for (let t = 0; t < ms; t += 100) {
    if (f()) return true;
    await sleep(100);
  }
  return f();
}

const chat = (c: Client) => c.msgs.filter((m) => m.t === 'chat');
const lines = (c: Client) => chat(c).map((m) => m.text as string);
const said = (c: Client, text: string) => until(() => lines(c).includes(text), 3000);
const whisper = (c: Client, text: string, to: string) => c.ws.send(JSON.stringify({ t: 'chat', text, ch: 'whisper', to }));
const friendsView = (c: Client) => c.msgs.filter((m) => m.t === 'friends').at(-1)?.view;
const SAYS_BOT = /\bbots?\b|บอท/i;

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
  const owner = await account('owner1', 'Boss');
  const plain = await account('plain1', 'Plainy');
  const real = await account('real1', 'Realguy');
  const other = await account('other1', 'Quinn');
  const cli = spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', 'owner1', 'owner'], { cwd: ROOT, env: { ...process.env, DB_FILE }, encoding: 'utf8' });
  ok(cli.status === 0, 'owner1 is owner');

  const P = joinWorld(plain.tok, plain.char);
  const R = joinWorld(real.tok, real.char);
  const Q = joinWorld(other.tok, other.char);
  await Promise.all([P.ready, R.ready, Q.ready]);

  // ---- bots on (none plays in a party, so invites go out and run out)
  const gen = await api('POST', '/admin/bots/roster/generate', { n: 15 }, owner.tok);
  ok(gen.status === 200, 'roster of 15 names');
  const cfg = { ...gen.data.config, on: true, hours: Array(24).fill(100), perChTown: 6, partyPct: 0 };
  ok((await api('POST', '/admin/bots/config', { config: cfg }, owner.tok)).status === 200, 'switch on (partyPct 0)');
  const realNames = ['Plainy', 'Realguy', 'Quinn', 'Boss'];
  ok(await until(() => P.snap().players.some((p: any) => !realNames.includes(p.name))), 'a bot stands in the player’s CH');
  const bot = P.snap().players.find((p: any) => !realNames.includes(p.name)).name as string;
  ok(P.snap().players.some((p: any) => p.name === 'Realguy'), 'Realguy is in the same CH (to compare with)');

  // ---- party invite: the same line as to a real player
  P.act({ a: 'partyInvite', name: 'Realguy' });
  ok(await said(P, 'ส่งคำชวนปาร์ตี้ถึง Realguy แล้ว'), 'invite to a real player: sent');
  P.act({ a: 'partyInvite', name: bot.toLowerCase() });
  ok(await said(P, `ส่งคำชวนปาร์ตี้ถึง ${bot} แล้ว`), `invite to the bot (${bot}, any case): the same line`);

  // ---- trade request: the same line
  P.act({ a: 'tradeRequest', name: bot });
  ok(await said(P, `ส่งคำขอเทรดถึง ${bot} แล้ว`), 'trade request to the bot: sent');
  Q.act({ a: 'tradeRequest', name: 'Realguy' });
  ok(await said(Q, 'ส่งคำขอเทรดถึง Realguy แล้ว'), 'trade request to a real player: the same line');

  // ---- whisper: the sender sees their line; a name nobody has still gets the usual answer
  whisper(P, 'สวัสดีครับ', bot);
  ok(await until(() => chat(P).some((m) => m.ch === 'whisper' && m.to === bot && m.text === 'สวัสดีครับ'), 3000), 'whisper to the bot: shown to the sender like any whisper');
  await sleep(700); // chat is one line per 600 ms
  whisper(P, 'สวัสดี', 'Nobody');
  ok(await said(P, 'ไม่พบผู้เล่น Nobody (ต้องออนไลน์อยู่)'), 'whisper to a name nobody has: the usual not-found');

  // ---- party search: bots among real players, the same fields
  await sleep(300);
  P.act({ a: 'partySearch', req: 7, q: '' });
  ok(await until(() => P.msgs.some((m) => m.t === 'partyFound' && m.req === 7), 3000), 'party search answers');
  const found = P.msgs.find((m) => m.t === 'partyFound' && m.req === 7).list as any[];
  const fBot = found.find((f) => f.name === bot);
  const fReal = found.find((f) => f.name === 'Realguy');
  ok(!!fBot && !!fReal, 'the bot and the real player are both listed');
  ok(JSON.stringify(Object.keys(fBot).sort()) === JSON.stringify(Object.keys(fReal).sort()) && fBot.inParty === false, 'the same fields; not in a party (partyPct 0)');
  const names = found.map((f) => f.name as string);
  ok(names.every((nm, i) => i === 0 || names[i - 1]!.localeCompare(nm) <= 0), 'sorted by name together');

  // ---- friend requests: real player, online bot, offline bot; the rows in the window
  P.act({ a: 'friendRequest', name: 'Realguy' });
  ok(await said(P, 'ส่งคำขอเป็นเพื่อนถึง Realguy แล้ว'), 'friend request to a real player: sent');
  await sleep(300);
  P.act({ a: 'friendRequest', name: bot });
  ok(await said(P, `ส่งคำขอเป็นเพื่อนถึง ${bot} แล้ว`), 'friend request to the online bot: the same line');
  const st = await api('GET', '/admin/bots', undefined, owner.tok);
  const liveIds = new Set(st.data.live.bots.map((b: any) => b.id));
  const offBot = st.data.roster.find((b: any) => b.status === 'active' && !liveIds.has(b.id))?.name as string;
  ok(!!offBot, `an offline bot to ask (${offBot})`);
  await sleep(300);
  P.act({ a: 'friendRequest', name: offBot });
  ok(await said(P, `ส่งคำขอเป็นเพื่อนถึง ${offBot} แล้ว`), 'friend request to an offline bot: found and sent (like an offline person)');
  ok(await until(() => (friendsView(P)?.outgoing.length ?? 0) === 3, 3000), 'all three wait in the window');
  const outgoing = friendsView(P).outgoing as any[];
  const oReal = outgoing.find((e) => e.char?.name === 'Realguy');
  const oBot = outgoing.find((e) => e.char?.name === bot);
  const oOff = outgoing.find((e) => e.char?.name === offBot);
  ok(!!oReal && !!oBot && !!oOff, 'a row each');
  ok(JSON.stringify(Object.keys(oBot)) === JSON.stringify(Object.keys(oReal)) && JSON.stringify(Object.keys(oBot.char).sort()) === JSON.stringify(Object.keys(oReal.char).sort()), 'a bot row has the fields of a person’s');
  ok(oBot.online === true && oReal.online === true && oOff.online === false, 'online / offline like anyone');
  ok(Number.isSafeInteger(oBot.acc) && oBot.acc > 0 && oOff.acc > 0 && oBot.acc !== oOff.acc, `row ids look like account ids (${oBot.acc}, ${oOff.acc})`);

  // ---- block a bot
  Q.act({ a: 'friendBlock', name: bot });
  ok(await said(Q, `บล็อก ${bot} แล้ว — เขาจะส่งคำขอเพื่อน กระซิบ ชวนปาร์ตี้ หรือขอเทรดหาคุณไม่ได้`), 'blocking the bot: the usual line');
  ok(await until(() => (friendsView(Q)?.blocked ?? []).some((e: any) => e.name === bot && e.acc > 0), 3000), 'it is on the block list');

  // ---- a report naming the bot: the admin list tags it for staff with the bots tool
  P.act({ a: 'reportSend', req: 9, topic: 'player', text: `${bot} ยืนขวางทางตลอดเลยครับ` });
  ok(await until(() => P.msgs.some((m) => m.t === 'report' && m.req === 9 && m.ok), 3000), 'the report is accepted');
  const rep = await api('GET', '/admin/reports', undefined, owner.tok);
  ok(rep.data[0]?.names?.includes(bot), 'the admin list tags the report with the bot name');

  // ---- never "not found" for an online bot, and nothing that says bot
  const notFound = lines(P).filter((t) => t.includes('ไม่พบ'));
  ok(notFound.length === 1 && notFound[0] === 'ไม่พบผู้เล่น Nobody (ต้องออนไลน์อยู่)', 'the only "not found" the player got was for a name nobody has');
  ok(!lines(Q).some((t) => t.includes('ไม่พบ')), 'none for the other player either');
  ok(![...P.raw, ...Q.raw, ...R.raw].some((t) => SAYS_BOT.test(t)), 'nothing the players received says bot');

  // ---- the bot leaves: the trade request to it is called off like a real player logging out
  ok((await api('POST', '/admin/bots/stop', { mode: 'now' }, owner.tok)).status === 200, 'stop now');
  ok(await said(P, `คำขอเทรดของ ${bot} ถูกยกเลิก (${bot} ออกจากเกม)`), 'the trade request to the bot is called off (it left the game)');

  P.ws.close();
  R.ws.close();
  Q.ws.close();
}

try {
  await run();
} finally {
  server.kill();
  await new Promise((r) => server.once('exit', r));
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch { /* Windows may hold the file */ }
}
finish('bots-respond-server');
