// Daily and weekly quests (owner 2026-11-29, docs/systems/daily-quests.md): a fixed set per account, counted by
// the server from what really happened, each finished task mailed at once and once only, weekly points opening
// three chests, the day turning at 00:00 and the week on Monday (Thai time), everything set on /admin. Uses a
// throwaway database and a fake clock; the last part runs a GameWorld in this process. Nothing touches server/data.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { Db } from '../server/db';
import { DailyQuests } from '../server/dailyQuests';
import { Mail } from '../server/mail';
import { GameWorld } from '../server/world';
import { applyBalance, checkBalance, codeBalance, mergeBalance, balanceChanges } from '../src/shared/balance';
import { checkDailyQuestTuning, codeDailyQuests, questKeys, type QuestView } from '../src/shared/dailyQuests';
import { WS_PATH } from '../src/shared/net/protocol';
import { ZONES, ZONE_1, ZONE_HUB } from '../src/shared/data/zones';
import { makeItem, ITEM_BASES } from '../src/shared/data/items';
import { Sim } from '../src/shared/sim/Sim';
import { newCharacterData } from '../src/shared/sim/Player';
import { AutoPlay } from '../src/shared/sim/autoplay';
import type { Monster } from '../src/shared/sim/Monster';
import type { SimEvent } from '../src/shared/sim/types';
import { finish, ok } from './check';

const at = (iso: string) => Date.parse(iso);
const HOUR = 3_600_000;

// ---- days and weeks (Thai time; 2026-11-30 is a Monday)
{
  const sun = questKeys(at('2026-11-29T16:59:59Z'), 0, 1);
  ok(sun.day === '2026-11-29' && sun.week === '2026-11-23' && sun.dayLeft === 1000 && sun.weekLeft === 1000, 'Sunday 23:59:59: the week of Monday the 23rd ends in 1 s');
  const mon = questKeys(at('2026-11-29T17:00:00Z'), 0, 1);
  ok(mon.day === '2026-11-30' && mon.week === '2026-11-30' && mon.dayLeft === 24 * HOUR && mon.weekLeft === 7 * 24 * HOUR, 'Monday 00:00: a new day and week');
  const late = questKeys(at('2026-11-29T20:00:00Z'), 5, 1); // Monday 03:00 Thai
  ok(late.day === '2026-11-29' && late.week === '2026-11-23' && late.dayLeft === 2 * HOUR, 'reset at 05:00: 03:00 is still Sunday');
  ok(questKeys(at('2026-11-29T05:00:00Z'), 0, 0).week === '2026-11-29', 'a week starting on Sunday');
}

// ---- settings: only differences are kept, bad values refused
{
  const c = codeDailyQuests();
  const same = checkDailyQuestTuning(c, true);
  ok('tuning' in same && same.tuning === undefined, 'the code values store nothing');
  const diff = checkDailyQuestTuning({ resetHour: 5, daily: { tasks: { shrine: { on: true }, kill: { target: 100 } } } }, true);
  ok('tuning' in diff && JSON.stringify(diff.tuning) === '{"resetHour":5,"daily":{"tasks":{"shrine":{"on":true}}}}', 'only what differs');
  for (const bad of [{ resetHour: 24 }, { daily: { tasks: { kill: { target: 0 } } } }, { daily: { points: -1 } }, { chests: [] }, { weekly: { reward: { gold: -1, items: [] } } }, { nope: 1 }]) {
    ok('error' in checkDailyQuestTuning(bad, true), `refused: ${JSON.stringify(bad)}`);
  }
  const loose = checkDailyQuestTuning({ resetHour: 99, weekStart: 3 }, false);
  ok('tuning' in loose && loose.tuning?.weekStart === 3 && loose.tuning.resetHour === undefined, 'a bad saved value is dropped, the rest kept');
  const whole = checkBalance({ dailyQuests: { on: false } }, true);
  ok('tuning' in whole && mergeBalance(whole.tuning!).dailyQuests.on === false, 'part of the balance tuning');
  ok(balanceChanges({}, { dailyQuests: { on: false } }).includes('เควสรายวัน'), 'the change reaches the audit text');
  ok(codeBalance().dailyQuests.on, 'on in the code');
}

const dir = mkdtempSync(join(tmpdir(), 'multiverse-quest-test-'));
try {
  // ---- /admin: what the balance tab sends is saved, read back and written to the audit
  {
    const draft = mergeBalance({});
    draft.dailyQuests.daily.tasks.kill.target = 50;
    draft.dailyQuests.chests[0].reward.gold = 100;
    const sent = checkBalance(draft, true);
    ok('tuning' in sent && sent.tuning?.dailyQuests?.daily?.tasks?.kill?.target === 50 && sent.tuning.dailyQuests.chests?.[0].reward.gold === 100,
      'the card’s draft (the whole config) becomes the differences');

    const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
    const file = join(dir, 'admin.db');
    const port = await new Promise<number>((res) => {
      const probe = createServer().listen(0, () => {
        const free = (probe.address() as { port: number }).port;
        probe.close(() => res(free));
      });
    });
    const server = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
      cwd: root, env: { ...process.env, PORT: String(port), DB_FILE: file }, stdio: ['ignore', 'ignore', 'inherit'],
    });
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    try {
      const api = async (method: string, path: string, body?: unknown, token?: string) => {
        const r = await fetch(`http://localhost:${port}/api${path}`, {
          method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
      };
      for (let i = 0; ; i++) {
        try {
          await fetch(`http://localhost:${port}/api/me`);
          break;
        } catch {
          if (i > 100) throw new Error('test server did not start');
          await sleep(100);
        }
      }
      const token = (await api('POST', '/register', { username: 'questowner', password: 'secret123' })).data.token as string;
      spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', 'questowner', 'owner'], { cwd: root, env: { ...process.env, DB_FILE: file } });
      const tuning = 'tuning' in sent ? sent.tuning : undefined;
      const saved = await api('POST', '/admin/balance', { tuning, part: 'rest' }, token);
      const back = await api('GET', '/admin/balance', undefined, token);
      ok(saved.status === 200 && back.data.tuning?.dailyQuests?.daily?.tasks?.kill?.target === 50, `saved and read back (${saved.status})`);
      const raw = new DatabaseSync(file, { readOnly: true });
      const audit = raw.prepare("SELECT details FROM admin_audit WHERE action = 'balance'").all() as { details: string }[];
      raw.close();
      ok(audit.some((r) => r.details.includes('เควสรายวัน')), 'the audit says what changed');
      ok((await api('POST', '/admin/balance', { tuning: { dailyQuests: { resetHour: 30 } }, part: 'rest' }, token)).status === 400, 'a bad value is refused');
    } finally {
      server.kill();
      await new Promise((r) => (server.exitCode === null && server.signalCode === null ? server.once('exit', r) : r(undefined)));
    }
  }

  // ---- counting and paying
  {
    applyBalance({});
    const db = new Db(join(dir, 'rules.db'));
    let now = at('2026-11-30T03:00:00Z'); // Monday 10:00 Thai
    const q = new DailyQuests(db, () => now);
    const mail = new Mail(db, () => now);
    const a = db.createAccount('alice', 'x')!;
    const b = db.createAccount('bob', 'x')!;
    const unread = (id: number) => mail.unread({ accountId: id, charId: 0 });
    const daily = (v: QuestView, kind: string) => v.daily.rows.find((r) => r.kind === kind)!;
    const weekly = (v: QuestView, kind: string) => v.weekly.rows.find((r) => r.kind === kind)!;

    let v = q.view(a)!;
    ok(v.daily.rows.map((r) => r.kind).join() === 'kill,auto,chest,forge,boss' && v.weekly.rows.map((r) => r.kind).join() === 'kill,auto,boss', 'the owner’s fixed sets: 5 a day, 3 a week');
    for (let i = 0; i < 99; i++) q.count(a, 'kill');
    ok(unread(a) === 0 && daily(q.view(a)!, 'kill').n === 99, '99 kills: nothing yet');
    const paid = q.count(a, 'kill');
    v = q.view(a)!;
    ok(paid.length === 1 && unread(a) === 1 && daily(v, 'kill').done && v.points === 10, 'the 100th: mailed at once, 10 points');
    ok(q.count(a, 'kill').length === 0 && unread(a) === 1, 'never twice');
    ok(weekly(v, 'kill').n === 100, 'the same kills count for the week');
    ok(q.count(a, 'shrine').length === 0 && !q.view(a)!.daily.rows.some((r) => r.kind === 'shrine'), 'a task switched off is not shown or counted');
    q.count(a, 'auto', 59);
    ok(daily(q.view(a)!, 'auto').n === 0, '59 s of Auto is not a minute yet');
    q.count(a, 'auto', 29 * 60 + 1);
    ok(daily(q.view(a)!, 'auto').done && unread(a) === 2, '30 minutes of Auto');
    q.count(b, 'boss');
    ok(unread(b) === 1 && unread(a) === 2, 'another account counts for itself (shares the mail send)');

    // The reward is the owner's.
    const box = mail.handle({ accountId: a, charId: 0, guest: false } as never, { a: 'mailList' }) as { list: { id: number; title: string }[] };
    const one = box.list.find((m) => m.title.includes('ล่ามอนสเตอร์ 100'))!;
    const full = mail.handle({ accountId: a, charId: 0, guest: false } as never, { a: 'mailRead', id: one.id }) as { mail: { body: string } };
    ok(full.mail.body.includes('5,000'), 'daily reward: 5,000 G');

    // Counts survive being dropped from memory; a fresh process pays nothing again.
    q.forget(a);
    const q2 = new DailyQuests(db, () => now);
    v = q2.view(a)!;
    ok(daily(v, 'kill').done && weekly(v, 'kill').n === 101 && v.points === 20, 'saved and read back');
    ok(q2.settle(a).length === 0, 'nothing paid again after a restart');

    // Lowering a target pays whoever is past it.
    q2.count(a, 'forge');
    ok(!daily(q2.view(a)!, 'forge').done, '1 of 3 forge');
    applyBalance({ dailyQuests: { daily: { tasks: { forge: { target: 1 } } } } });
    ok(q2.settle(a).length === 1 && daily(q2.view(a)!, 'forge').done && unread(a) === 2, 'target lowered to 1: paid (one of the three mails was read above)');
    applyBalance({});
    ok(q2.settle(a).length === 0 && daily(q2.view(a)!, 'forge').done, 'raised again: stays paid');

    // The day turns; the week's counts and points stay.
    now = at('2026-11-30T17:00:10Z');
    v = q2.view(a)!;
    ok(daily(v, 'kill').n === 0 && !daily(v, 'kill').done && weekly(v, 'kill').n === 101 && v.points === 30, 'Tuesday: a new day, same week');
    for (let i = 0; i < 100; i++) q2.count(a, 'kill');
    ok(unread(a) === 3 && q2.view(a)!.points === 40, 'paid again on the new day');

    // Point chests, mailed as soon as the points are there. Points: 40 so far, +30 per weekly task.
    const before = unread(a);
    q2.count(a, 'boss', 3); // daily boss (+10) and weekly boss (+30) = 80
    ok(q2.view(a)!.points === 80 && !q2.view(a)!.chests[0].got && unread(a) === before + 2, '80 points: no chest yet');
    const notes = q2.count(a, 'kill', 500); // weekly kill (+30) = 110
    v = q2.view(a)!;
    ok(v.points === 110 && v.chests[0].got && !v.chests[1].got && notes.length === 2, '110 points: the first chest, with the task');
    const shown = q2.takeChests(a);
    ok(shown?.points.join() === '100' && shown.got.entries.length === 2 && shown.got.entries.some((e) => 'stone' in e && e.stone === 'reroll_values' && e.count === 2), 'the "what you got" list of the first chest');
    ok(q2.takeChests(a) === null, 'taken once');
    ok(q2.settle(a).length === 0 && q2.takeChests(a) === null, 'a chest once');

    // A new week: points and chests start over.
    now = at('2026-12-06T17:00:10Z');
    v = q2.view(a)!;
    ok(v.points === 0 && !v.chests[0].got && weekly(v, 'kill').n === 0, 'Monday: a new week');

    // Switched off: nothing counted, shown or paid; progress is kept.
    for (let i = 0; i < 50; i++) q2.count(a, 'kill');
    applyBalance({ dailyQuests: { on: false } });
    ok(q2.view(a) === null && q2.count(a, 'kill', 500).length === 0, 'off');
    applyBalance({});
    ok(daily(q2.view(a)!, 'kill').n === 50, 'back on: the progress is still there');
    q2.flush();
    db.deleteAccount(a);
    ok(db.questPoints(a, '2026-11-30') === 0 && db.loadQuests(a).daily.key === '', 'deleted with the account');
    db.close();
  }

  // ---- what the Sim reports
  {
    const priv = (s: Sim) => s as unknown as { killMonster(m: Monster): void };
    const quests = (list: SimEvent[]) => list.filter((e): e is Extract<SimEvent, { t: 'quest' }> => e.t === 'quest');
    const field = new Sim(ZONE_1);
    const p = field.addPlayer(newCharacterData('Hunter', 'sword'));
    const other = field.addPlayer(newCharacterData('Helper', 'mage'));
    const [m, boss, minion] = field.monsters;
    field.drainEvents();
    m.damageBy.set(p.id, 5);
    m.damageBy.set(other.id, 1);
    priv(field).killMonster(m);
    let got = quests(field.drainEvents());
    ok(got.length === 2 && got.every((e) => e.kind === 'kill' && e.of === m.id), 'a kill counts for everyone who hit it');
    Object.defineProperty(boss, 'isBoss', { value: true });
    boss.damageBy.set(p.id, 5);
    priv(field).killMonster(boss);
    got = quests(field.drainEvents());
    ok(got.map((e) => e.kind).sort().join() === 'boss,kill', 'a boss counts as a kill and a boss');
    minion.summoned = true;
    minion.damageBy.set(p.id, 5);
    priv(field).killMonster(minion);
    ok(quests(field.drainEvents()).length === 0, 'a summoned monster does not count');

    const forest = new Sim(ZONES.emerald_forest);
    const c = forest.addPlayer(newCharacterData('Opener', 'sword'));
    forest.drainEvents();
    forest.openChest(c, forest.chests[0]);
    ok(quests(forest.drainEvents()).map((e) => e.kind).join() === 'chest', 'opening a chest');

    const hub = new Sim(ZONE_HUB);
    const s = hub.addPlayer(newCharacterData('Smith', 'sword'));
    const spot = hub.terrain.npcPos.blacksmith!;
    s.x = spot.x + 1;
    s.z = spot.z + 1;
    const item = makeItem(ITEM_BASES.find((x) => x.slot === 'weapon' && x.names.sword)!.id, 'common', 1, 'sword')!;
    s.bag[0] = item;
    s.gold = 10_000_000;
    s.addStones('enhance', 10);
    hub.drainEvents();
    ok(!!hub.enhance(s, item.uid, false) && quests(hub.drainEvents()).map((e) => e.kind).join() === 'forge', 'one enhance, success or not');
  }

  // ---- the GameWorld: per account, from the Sim's events and its own clock
  {
    applyBalance({});
    const db = new Db(join(dir, 'world.db'));
    const http = createServer();
    await new Promise<void>((res) => http.listen(0, res));
    const port = (http.address() as { port: number }).port;
    const world = new GameWorld(db, http);
    const inner = world as unknown as { sessions: Set<any>; questTick(): void; questAt: number };
    const acc = db.createAccount('quester', 'x')!;
    const chars = ['One', 'Two'].map((n) => db.createCharacter(acc, newCharacterData(n, 'sword')).id);
    db.createSession('quest-token', acc, Date.now() + HOUR);
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const joinWorld = (characterId: number) => {
      const ws = new WebSocket(`ws://localhost:${port}${WS_PATH}`);
      const msgs: any[] = [];
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', token: 'quest-token', characterId }));
      ws.onmessage = (e) => void msgs.push(JSON.parse(String(e.data)));
      const waitFor = async (pred: (m: any) => boolean): Promise<any> => {
        for (let i = 0; i < 80; i++) {
          const m = [...msgs].reverse().find(pred);
          if (m) return m;
          await sleep(100);
        }
        return undefined;
      };
      return { ws, msgs, waitFor };
    };
    const c1 = joinWorld(chars[0]);
    const c2 = joinWorld(chars[1]);
    const first = await c1.waitFor((m) => m.t === 'dquests');
    ok(first?.view?.daily.rows.length === 5 && first.view.weekly.rows.length === 3, 'joining sends the account’s quests');
    ok(!!(await c2.waitFor((m) => m.t === 'dquests')), 'to each of its characters');
    const sessions = [...inner.sessions];
    for (const s of sessions) s.sim.events.push({ t: 'quest', to: s.player.id, kind: 'kill', of: 424242 });
    const killed = await c1.waitFor((m) => m.t === 'dquests' && m.view.daily.rows[0].n > 0);
    ok(killed?.view.daily.rows[0].n === 1, 'two characters of one account on one monster count once');
    ok(!c1.msgs.some((m) => m.t === 'snap' && m.ev?.some((e: SimEvent) => e.t === 'quest')), 'the event stays on the server');

    // A minute of Auto, both characters at once: one minute for the account (called directly, so no game tick runs between).
    for (const s of sessions) s.auto = new AutoPlay();
    for (let i = 0; i < 12; i++) {
      inner.questAt = Date.now() - 5000;
      inner.questTick();
    }
    for (const s of sessions) s.auto = null;
    const auto = await c2.waitFor((m) => m.t === 'dquests' && m.view.daily.rows[1].n > 0);
    ok(auto?.view.daily.rows[1].n === 1, `Auto counts once per account (${auto?.view.daily.rows[1].n})`);
    // Away after a dropped connection: not counted.
    for (const s of sessions) {
      s.auto = new AutoPlay();
      s.awayAt = Date.now();
    }
    for (let i = 0; i < 12; i++) {
      inner.questAt = Date.now() - 5000;
      inner.questTick();
    }
    for (const s of sessions) {
      s.auto = null;
      s.awayAt = null;
    }
    await sleep(200);
    ok(c2.msgs.filter((m) => m.t === 'dquests').at(-1)?.view.daily.rows[1].n === 1, 'Auto while disconnected does not count');

    // The owner lowers the target: paid within a second, with a chat line and the mail badge.
    world.balanceChanged({ dailyQuests: { daily: { tasks: { kill: { target: 1 } } } } });
    const line = await c1.waitFor((m) => m.t === 'chat' && m.text.includes('เควสรายวันสำเร็จ'));
    ok(!!line, 'a chat line says the reward is in the mailbox');
    ok(!!(await c1.waitFor((m) => m.t === 'mailNote' && m.unread >= 1)), 'the mail badge updates');
    world.balanceChanged({ dailyQuests: { on: false } });
    ok((await c1.waitFor((m) => m.t === 'dquests' && m.view === null)) !== undefined, 'switched off: the browser is told');
    world.closeAll('shutdown');
    ok(db.loadQuests(acc).daily.n.kill === 1, 'saved when the server stops');
    http.close();
    db.close();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
finish('daily-quests');
