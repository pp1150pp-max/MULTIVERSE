// "จัดหน้าจอเกม" (src/shared/hudLayout.ts, /admin tab): what may be saved (parts that keep the menu / moving reachable can't
// be hidden, windows can't be hidden, ranges), the CSS it makes, and the /admin API against a real game server on a free port
// with a throwaway database: a player can't read it, GM can draft and publish, the draft is not live until published, publish
// reaches players online, the balance tab and the menu-layout tab leave the published layout alone, reset = the code.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { balanceChanges, checkBalance, mergeBalance } from '../src/shared/balance';
import { checkHudLayoutTuning, codeHudLayout, HUD_PARTS, hudLayoutCss, withHoshiFrames } from '../src/shared/hudLayout';
import { codeMenuLayout } from '../src/shared/menuLayout';
import { HOSHI_SLOT_FIG, HOSHI_SLOT_PART, hoshiFit, hoshiHome } from '../src/shared/hoshi';
import { finish, ok } from './check';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-hudlayout-test-'));
const DB_FILE = join(dir, 'test.db');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let proc: ChildProcess | null = null;

// ---------------------------------------------------------- checks (no server)
const code = codeHudLayout();
ok(JSON.stringify(mergeBalance({}).hudLayout) === JSON.stringify(code), 'the balance carries the code layout (nothing moved)');
ok(new Set(HUD_PARTS.map((p) => p.id)).size === HUD_PARTS.length, 'part ids are unique');
ok(HUD_PARTS.every((p) => p.box.desktop || p.box.touch), 'every part is on some screen');
{
  // Every id must be a real element (index.html, or set in the client code), or moving it would silently do nothing.
  const files = [join(ROOT, 'index.html'), ...readdirSync(join(ROOT, 'src/client'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => join(ROOT, 'src/client', f))];
  const text = files.map((f) => readFileSync(f, 'utf8')).join('\n');
  for (const p of HUD_PARTS.filter((q) => !q.js)) ok(text.includes(`id="${p.id}"`) || text.includes(`id = '${p.id}'`) || text.includes(`'${p.id}')`) || text.includes(`id=\"${p.id}\"`), `#${p.id} exists in the game page`);
}
// Hoshi's frames: placed by her code (no CSS), one part per frame, the topic frame only resizes.
{
  const js = HUD_PARTS.filter((p) => p.js).map((p) => p.id).sort();
  ok(JSON.stringify(js) === JSON.stringify([...Object.values(HOSHI_SLOT_PART), ...Object.values(HOSHI_SLOT_FIG)].sort()), "the layout's Hoshi parts are her three frames and Hoshi on each");
  ok('tuning' in checkHudLayoutTuning({ touch: { 'hoshi-event-fig': { x: -4, y: 2, s: 1.3, hide: true } } }, true), 'Hoshi on a frame can be moved, sized and hidden');
  const cropped = checkHudLayoutTuning({ desktop: { 'hoshi-event-fig': { cut: [10, 0, 40.4, 5], lay: 'back' } } }, true);
  ok('tuning' in cropped && JSON.stringify(cropped.tuning) === JSON.stringify({ desktop: { 'hoshi-event-fig': { cut: [10, 0, 40, 5], lay: 'back' } } }), 'her picture can be cropped and put behind the frame');
  ok('error' in checkHudLayoutTuning({ desktop: { 'hoshi-event-fig': { cut: [50, 0, 50, 0] } } }, true), 'cropping all of her away is refused');
  ok('error' in checkHudLayoutTuning({ desktop: { 'hoshi-event': { cut: [10, 0, 0, 0] } } }, true), 'only her picture takes a crop, not a frame');
  ok('error' in checkHudLayoutTuning({ desktop: { 'hoshi-event-fig': { lay: 'side' } } }, true), 'front / behind only');
  const lay = { desktop: { 'hoshi-event': { x: 10, y: -20, s: 1.5, hide: true as const }, 'hoshi-announce': { s: 0.8 }, 'hoshi-topic': { s: 1.2 } }, touch: { 'hoshi-event': { y: -5 } } };
  const c = checkHudLayoutTuning(lay, true);
  ok('tuning' in c && JSON.stringify(c.tuning) === JSON.stringify(lay), 'Hoshi frames can be moved, resized and hidden');
  ok(hudLayoutCss({ ...codeHudLayout(), ...lay }) === '', 'no CSS for Hoshi frames (her code places them)');
  ok('tuning' in checkHudLayoutTuning({ desktop: { 'hoshi-topic': { x: 5 } } }, true), 'the topic frame can be moved (from beside its window)');
  ok('error' in checkHudLayoutTuning({ desktop: { 'hoshi-topic': { hide: true } } }, true), 'hiding the topic frame is refused (the tour needs it)');
  // The "โฮชิ" tab saves her frames alone: the other parts stay.
  const others = { desktop: { log: { hide: true as const }, 'hoshi-event': { x: 3 } }, touch: { 'tc-stick': { s: 1.2 } } };
  const both = withHoshiFrames(others, { desktop: { 'hoshi-announce': { y: 4 } }, touch: { 'hoshi-event': { s: 0.8 }, log: { hide: true } } });
  ok(JSON.stringify(both) === JSON.stringify({ desktop: { log: { hide: true }, 'hoshi-announce': { y: 4 } }, touch: { 'tc-stick': { s: 1.2 }, 'hoshi-event': { s: 0.8 } } }), 'saving Hoshi frames replaces only hers (and only hers can be given)');
  ok(withHoshiFrames({ desktop: { 'hoshi-event': { x: 1 } } }, {}) === undefined, 'no frames left = the code layout');
  // Placement: moved by % of the screen, scaled around its corner, kept on screen.
  const vw = 1280, vh = 720, w = 420, h = 150, room = { top: 60, left: 0 };
  const home = hoshiHome('event', w, h, vw, vh);
  const same = hoshiFit('event', home, w, h, vw, vh, undefined, room, 100);
  ok(same.x === home.x && same.y === home.y && same.s === 1, 'an unmoved reaction frame sits where the code puts it');
  const mv = hoshiFit('event', home, w, h, vw, vh, { x: 10, y: -10 }, room, 0);
  ok(Math.abs(mv.x - (home.x + 128)) < 1e-6 && Math.abs(mv.y - (home.y - 72)) < 1e-6, 'x / y move it by % of the screen');
  const far = hoshiFit('event', home, w, h, vw, vh, { x: 100, y: 100, s: 2 }, room, 0);
  ok(far.x + w * (1 + far.s) / 2 <= vw - 8 + 1e-6 && far.y + h <= vh - 8 + 1e-6, 'a frame pushed off the bottom right stays on screen (scaled size)');
  const up = hoshiFit('announce', hoshiHome('announce', w, h, vw, vh), w, h, vw, vh, { y: -100 }, room, 0);
  ok(up.y >= 8 + room.top - 1e-6, 'a frame pushed off the top leaves room for her peeking head');
  const tp = hoshiFit('topic', { x: 300, y: 300 }, w, h, vw, vh, { x: 5, y: 5, s: 1.2 }, room, 100);
  ok(Math.abs(tp.x - 364) < 1e-6 && Math.abs(tp.y - 336) < 1e-6 && tp.s === 1.2, 'the topic frame moves from its spot beside the window and takes the size');
}
const moved = { desktop: { 'minimap-wrap': { x: -10, y: 5, s: 1.2 }, log: { hide: true }, inventory: { x: -20 } }, touch: { 'tc-stick': { s: 1.3 } } };
const t = checkBalance({ hudLayout: moved }, true).tuning!;
ok(JSON.stringify(t.hudLayout) === JSON.stringify(moved), 'a moved / resized / hidden layout is stored as it is');
ok(JSON.stringify(mergeBalance(t).hudLayout) === JSON.stringify(moved), 'and merged back');
ok(JSON.stringify(checkBalance({ hudLayout: { desktop: { log: { x: 0, s: 1 } } } }, true).tuning) === '{}', 'values equal to the code are not stored');
for (const [what, v] of [
  ['hiding the top icon row (เมนู/AUTO)', { desktop: { 'hud-iconrow': { hide: true } } }],
  ['hiding the touch menu button', { touch: { 'tc-menu': { hide: true } } }],
  ['hiding the stick', { touch: { 'tc-stick': { hide: true } } }],
  ['hiding a window', { desktop: { inventory: { hide: true } } }],
  ['a touch-only part on desktop', { desktop: { 'tc-pad': { x: 1 } } }],
  ['a desktop-only part on touch', { touch: { 'hud-iconrow': { x: 1 } } }],
  ['scale too small', { desktop: { log: { s: 0.2 } } }],
  ['scale too big', { desktop: { log: { s: 3 } } }],
  ['moved off the screen', { desktop: { log: { x: 150 } } }],
  ['unknown part', { desktop: { nope: { x: 1 } } }],
  ['unknown device', { tv: {} }],
  ['unknown value', { desktop: { log: { z: 1 } } }],
] as const) ok('error' in checkHudLayoutTuning(v, true), `${what} refused`);
ok(checkBalance({ hudLayout: { desktop: { 'hud-iconrow': { hide: true }, log: { x: 5 } } } }, false).tuning?.hudLayout?.desktop?.['hud-iconrow'] === undefined, 'read back leniently: a bad part is dropped');
ok(/จัดหน้าจอเกม/.test(balanceChanges({}, t)), 'the audit names it');
const css = hudLayoutCss(mergeBalance(t).hudLayout);
ok(css.includes('body:not(.touch-ui) #minimap-wrap { translate: -10vw 5vh; scale: 1.2; transform-origin: top right; }'), 'CSS: move + scale on mouse screens');
ok(css.includes('body:not(.touch-ui) #log { display: none !important; }'), 'CSS: hidden');
ok(css.includes('body.touch-ui #tc-stick { scale: 1.3;'), 'CSS: touch screens on their own');
ok(hudLayoutCss(code) === '', 'CSS: nothing for the code layout');

// Floating shortcut buttons (part hud-btn-c<n>): an entry means "placed on this device", even one equal to the code.
{
  const f = checkHudLayoutTuning({ desktop: { 'hud-btn-c2': { x: 90, y: 50 }, 'hud-btn-c10': {} }, touch: { 'hud-btn-c2': { hide: true } } }, true);
  ok('tuning' in f && JSON.stringify(f.tuning) === '{"desktop":{"hud-btn-c2":{"x":90,"y":50},"hud-btn-c10":{}},"touch":{"hud-btn-c2":{"hide":true}}}', 'floating buttons: placed entries kept (an empty one too), sorted');
  ok('error' in checkHudLayoutTuning({ desktop: { 'hud-btn-x1': { x: 1 } } }, true), 'floating buttons: a bad id is refused');
  ok('error' in checkHudLayoutTuning({ desktop: { 'hud-btn-c1': { x: 1, z: 2 } } }, true), 'floating buttons: unknown value refused');
  const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`hud-btn-c${i + 1}`, {}]));
  ok('error' in checkHudLayoutTuning({ desktop: many }, true), 'floating buttons: at most 20');
  const fcss = hudLayoutCss(mergeBalance({ hudLayout: (f as { tuning: object }).tuning }).hudLayout);
  ok(fcss.includes('body:not(.touch-ui) #hud-btn-c2 { display: flex; }') && fcss.includes('body:not(.touch-ui) #hud-btn-c2 { translate: 90vw 50vh; }'), 'CSS: a placed button shows, moved');
  ok(fcss.includes('body:not(.touch-ui) #hud-btn-c10 { display: flex; }'), 'CSS: placed at the corner still shows');
  ok(!fcss.includes('body.touch-ui #hud-btn-c2 { display: flex; }') && fcss.includes('body.touch-ui #hud-btn-c2 { display: none !important; }'), 'CSS: hidden on touch');
  ok(/ปุ่มลัด c2: ไม่วาง → วางที่ 90%,50%/.test(balanceChanges({}, { hudLayout: (f as { tuning: object }).tuning } as never)), 'audit: says where a button was placed');
}

// ---------------------------------------------------------- against a real server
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
const auditOf = (): { action: string; details: string }[] => {
  const db = new DatabaseSync(DB_FILE, { readOnly: true });
  const rows = db.prepare("SELECT action, details FROM admin_audit WHERE action LIKE 'hud-%' ORDER BY id").all() as { action: string; details: string }[];
  db.close();
  return rows;
};

async function run(): Promise<void> {
  const port = await freePort();
  const base = `http://localhost:${port}`;
  proc = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
    cwd: ROOT, env: { ...process.env, PORT: String(port), DB_FILE }, stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; ; i++) {
    try {
      await fetch(`${base}/api/me`);
      break;
    } catch {
      if (i > 100) throw new Error('test server did not start');
      await sleep(100);
    }
  }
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
      const tm = setTimeout(() => rej(new Error('join timed out')), 10_000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', token, characterId }));
      ws.onmessage = (e) => {
        const m = JSON.parse(String(e.data));
        msgs.push(m);
        if (m.t === 'snap') {
          clearTimeout(tm);
          res();
        }
      };
    });
    return { ws, msgs, ready };
  };

  const tok: Record<string, string> = {};
  const chars: Record<string, number> = {};
  for (const u of ['owner1', 'gm1', 'plain1']) {
    tok[u] = (await api('POST', '/register', { username: u, password: 'secret123' })).data.token;
    chars[u] = (await api('POST', '/characters', { name: `C_${u}`, classId: 'sword' }, tok[u])).data.id;
  }
  spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', 'owner1', 'owner'], { cwd: ROOT, env: { ...process.env, DB_FILE } });
  ok((await api('POST', '/admin/roles', { username: 'gm1', role: 'gm' }, tok.owner1)).status === 200, 'gm1 made GM');

  ok((await api('GET', '/admin/hud-layout', undefined, tok.plain1)).status === 403, 'a player cannot read it');
  ok((await api('POST', '/admin/hud-layout', { draft: moved }, tok.plain1)).status === 403, 'a player cannot save');
  const g0 = await api('GET', '/admin/hud-layout', undefined, tok.gm1);
  ok(g0.status === 200 && g0.data.canEdit === true && g0.data.draft === null && JSON.stringify(g0.data.published) === JSON.stringify(code), 'GM may edit; no draft, code layout published');
  ok((await api('POST', '/admin/hud-layout', { draft: { desktop: { 'hud-iconrow': { hide: true } } } }, tok.gm1)).status === 400, 'hiding the icon row is refused by the server');
  ok((await api('POST', '/admin/hud-layout', { publish: true }, tok.gm1)).status === 400, 'nothing to publish without a draft');

  const p1 = joinWorld(tok.plain1, chars.plain1);
  await p1.ready;
  const d = await api('POST', '/admin/hud-layout', { draft: moved }, tok.gm1);
  ok(d.status === 200 && JSON.stringify(d.data.draft) === JSON.stringify(moved) && d.data.draftBy === 'gm1', 'GM saves a draft');
  ok(JSON.stringify(d.data.published) === JSON.stringify(code), 'a draft is not live');
  await sleep(300);
  ok(!p1.msgs.some((m) => m.t === 'balance'), 'players get nothing for a draft');
  ok(auditOf().length === 1 && auditOf()[0].action === 'hud-draft', 'the draft is in the audit log');

  const pub = await api('POST', '/admin/hud-layout', { publish: true }, tok.gm1);
  ok(pub.status === 200 && pub.data.draft === null && JSON.stringify(pub.data.published) === JSON.stringify(moved), 'publish makes it live and clears the draft');
  await sleep(300);
  const pushed = p1.msgs.filter((m) => m.t === 'balance');
  ok(pushed.length === 1 && JSON.stringify(pushed[0].tuning.hudLayout) === JSON.stringify(moved), 'a player online gets it at once');
  ok(auditOf().at(-1)?.action === 'hud-publish' && /จัดหน้าจอเกม/.test(auditOf().at(-1)!.details), 'publish is in the audit log in Thai');

  // The other saves of the balance tuning must keep it.
  const gmBal = await api('POST', '/admin/balance', { tuning: { hpRegenMult: 1.5, hudLayout: { desktop: { log: { x: 3 } } } } }, tok.gm1);
  ok(gmBal.status === 200 && JSON.stringify(gmBal.data.tuning.hudLayout) === JSON.stringify(moved), 'a balance save does not change the HUD layout');
  ok(JSON.stringify((await api('POST', '/admin/balance', { reset: true }, tok.owner1)).data.tuning.hudLayout) === JSON.stringify(moved), 'the balance reset keeps it');
  const menu = { ...codeMenuLayout(), top: ['auto', 'bag', 'menu'] };
  ok((await api('POST', '/admin/menu-layout', { layout: menu }, tok.owner1)).status === 200, 'menu layout saved');
  ok(JSON.stringify((await api('GET', '/admin/hud-layout', undefined, tok.gm1)).data.published) === JSON.stringify(moved), 'the menu-layout save keeps the HUD layout');

  const p2 = joinWorld(tok.owner1, chars.owner1);
  await p2.ready;
  ok(JSON.stringify(p2.msgs.find((m) => m.t === 'welcome')?.balance?.hudLayout) === JSON.stringify(moved), 'joining sends the layout in welcome');

  await api('POST', '/admin/hud-layout', { draft: { desktop: { log: { x: 4 } } } }, tok.gm1);
  const disc = await api('POST', '/admin/hud-layout', { discard: true }, tok.gm1);
  ok(disc.status === 200 && disc.data.draft === null && JSON.stringify(disc.data.published) === JSON.stringify(moved), 'discard drops the draft only');

  const reset = await api('POST', '/admin/hud-layout', { reset: true }, tok.gm1);
  ok(reset.status === 200 && JSON.stringify(reset.data.published) === JSON.stringify(code), 'reset = the code layout');
  ok(auditOf().at(-1)?.action === 'hud-reset', 'the reset is logged');

  // History: what was live before the first publish, the publish, the reset (newest first); any can come back as the draft.
  const hist = reset.data.history as { at: number; by: string; what: string; layout: unknown }[];
  ok(hist.length === 3 && hist.map((v) => v.what).join() === 'reset,publish,before', `history keeps reset, publish and what was before (${hist.map((v) => v.what)})`);
  ok(JSON.stringify(hist[1].layout) === JSON.stringify(moved) && hist[1].by === 'gm1', 'the published version is kept whole, with who');
  ok((await api('POST', '/admin/hud-layout', { restore: 123 }, tok.gm1)).status === 400, 'restoring an unknown version is refused');
  ok((await api('POST', '/admin/hud-layout', { restore: hist[1].at }, tok.plain1)).status === 403, 'a player cannot restore');
  const back = await api('POST', '/admin/hud-layout', { restore: hist[1].at }, tok.gm1);
  ok(back.status === 200 && JSON.stringify(back.data.draft) === JSON.stringify(moved) && JSON.stringify(back.data.published) === JSON.stringify(code), 'restore = that version becomes the draft, nothing live yet');
  ok(auditOf().at(-1)?.action === 'hud-rollback', 'the restore is logged');
  const repub = await api('POST', '/admin/hud-layout', { publish: true }, tok.gm1);
  ok(JSON.stringify(repub.data.published) === JSON.stringify(moved) && repub.data.history.length === 4, 'publishing it makes it live again and adds to the history');
  for (let i = 0; i < 20; i++) {
    await api('POST', '/admin/hud-layout', { draft: { desktop: { log: { x: i + 1 } } } }, tok.gm1);
    await api('POST', '/admin/hud-layout', { publish: true }, tok.gm1);
  }
  const full = await api('GET', '/admin/hud-layout', undefined, tok.gm1);
  ok(full.data.history.length === 20 && full.data.history[0].layout.desktop.log.x === 20, 'the history keeps the newest 20');
  await api('POST', '/admin/hud-layout', { reset: true }, tok.gm1);
  await sleep(200);
  ok(p1.msgs.filter((m) => m.t === 'balance').at(-1)?.tuning?.hudLayout === undefined, 'and sent (no layout left in the tuning)');
  p1.ws.close();
  p2.ws.close();
}

run()
  .catch((e) => ok(false, `crashed: ${(e as Error).stack ?? e}`))
  .finally(async () => {
    proc?.kill();
    await sleep(300);
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may still hold the database for a moment; it is in the temp folder anyway.
    }
    finish('hud layout');
  });
