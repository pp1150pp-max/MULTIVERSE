// Player bots, PR 2 (docs/systems/bots.md): the settings and their checks (everything off in the code), the roster
// generators, the bot_roster table reserving names, bots on no leaderboard, and the game's browser code never importing
// the bot module (plan §0.1: players must not find bots in the game's code).
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish, ok } from './check';
import { Db } from '../server/db';
import { Leaderboard } from '../server/leaderboard';
import { newCharacterData } from '../src/shared/sim/Player';
import { checkCharacterName } from '../src/shared/api';
import { CLASS_IDS } from '../src/shared/data/classes';
import {
  BOT_DEFAULTS, BOT_HOURS_DEFAULT, botClass, botConfigDiff, botDraft, botLevel, botMaps, botName, classWeights, cleanBotConfig, mapDefault,
  mapTargets, readBotConfig, type BotConfig,
} from '../src/shared/bots';
import { FEATURE_ROLES, roleFeatures } from '../src/shared/admin';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

// A seeded random source, so the checks are the same every run.
const seeded = (seed: number) => () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);

// ---- the code's settings: every switch off
ok(BOT_DEFAULTS.on === false && BOT_DEFAULTS.market === false, 'main switch and market switch are OFF in the code');
ok(BOT_DEFAULTS.perChTown === 10 && BOT_DEFAULTS.perChFarm === 5 && BOT_DEFAULTS.total === 60, 'owner’s Beta numbers: CH town 10 / farm 5, total 60');
ok(BOT_HOURS_DEFAULT.length === 24 && BOT_HOURS_DEFAULT.slice(19, 23).every((v) => v === 100) && BOT_HOURS_DEFAULT.slice(2, 7).every((v) => v <= 20), 'hour graph: 19–22 full, 02–06 quiet');
ok(readBotConfig(null).on === false && readBotConfig('{bad').on === false, 'no row / unreadable row → off');
ok(readBotConfig(JSON.stringify({ on: 'yes', total: 9999 })).on === false && readBotConfig(JSON.stringify({ total: 9999 })).total === 60, 'a bad stored value falls back to the code’s');
ok(botConfigDiff(readBotConfig(null)) === null, 'the code’s values store nothing');

// ---- maps: towns + farm maps, never boss rooms
const maps = botMaps();
ok(maps.some((m) => m.id === 'nexus_city' && m.town) && maps.some((m) => m.id === 'emerald_forest' && !m.town), 'the town and the farm maps are listed');
ok(!maps.some((m) => /room|lair/i.test(m.id)), 'no boss room');
ok(mapTargets(readBotConfig(null)).nexus_city === 10 && mapTargets(readBotConfig(null)).emerald_forest === 4 && mapDefault(true) === 10, 'per map: town 10, farm 4');

// ---- the checks
const good = (patch: Partial<BotConfig> = {}): unknown => ({ ...readBotConfig(null), ...patch });
ok(typeof cleanBotConfig(good()) === 'object', 'the code’s values pass');
for (const [what, patch] of [
  ['CH over 20', { perChTown: 21 }], ['CH below 0', { perChFarm: -1 }], ['CH not whole', { perChTown: 2.5 }],
  ['total over 300', { total: 301 }], ['map over 100', { maps: { nexus_city: 101 } }], ['unknown map', { maps: { boss_room_x: 1 } }],
  ['23 hours', { hours: BOT_HOURS_DEFAULT.slice(0, 23) }], ['hour over 100', { hours: [...BOT_HOURS_DEFAULT.slice(0, 23), 101] }],
  ['session min > max', { sessionMin: [90, 30] as [number, number] }], ['R zero', { releaseR: 0 }], ['respawn × 2', { respawnMult: 2 }],
  ['% over 100', { cashPct: 101 }], ['switch not boolean', { on: 1 as unknown as boolean }],
] as const) ok(typeof cleanBotConfig(good(patch as Partial<BotConfig>)) === 'string', `refused: ${what}`);
const changed = cleanBotConfig(good({ on: true, maps: { nexus_city: 6, emerald_forest: 4 } })) as BotConfig;
ok(JSON.stringify(botConfigDiff(changed)) === JSON.stringify({ on: true, maps: { nexus_city: 6 } }), 'stores only what differs (a map at its default is dropped)');
const kept = readBotConfig(JSON.stringify({ maps: { floor9_map: 3, nexus_city: 7 } }));
ok(kept.maps.floor9_map === 3 && kept.maps.nexus_city === 7, 'a stored map this code doesn’t know is kept (another branch’s)');

// ---- the generators
const rand = seeded(7);
const names = Array.from({ length: 300 }, () => botName(rand));
ok(names.every((n) => checkCharacterName(n) === null), 'every rolled name passes the character-name rules');
ok(names.some((n) => /[฀-๿]/.test(n)) && names.some((n) => /^[A-Za-z]+$/.test(n)) && names.some((n) => /[_\d]|xX/.test(n)), 'all three name styles come up');
ok(!names.some((n) => /bot/i.test(n)), 'no name says bot');
const w = classWeights({ sword: 100, mage: 0, gunslinger: 0 });
ok(CLASS_IDS.every((c) => w[c] >= 0.15 - 1e-9) && Math.abs(CLASS_IDS.reduce((s, c) => s + w[c], 0) - 1) < 1e-9, 'every class at least 15%, shares add up to 1');
ok(Math.abs(classWeights({}).mage - 1 / 3) < 1e-9, 'no data → even');
const classes = new Set(Array.from({ length: 200 }, () => botClass(w, rand)));
ok(classes.size === 3, 'a class played by nobody still gets bots');
const lvls = Array.from({ length: 300 }, () => botLevel([12, 14, 15, 30], rand));
ok(lvls.every((l) => l >= 1 && l <= 30) && lvls.some((l) => l === 30), 'levels near real ones, never above the highest real level');
ok(Array.from({ length: 100 }, () => botLevel([], rand)).every((l) => l >= 1 && l <= 40), 'no data: a floor-1 farm map’s range');
ok(botDraft(() => true, w, [], rand) === null, 'gives up when every name is taken');

// ---- the bots permission: owner + GM by default (GM same as owner)
ok(JSON.stringify(FEATURE_ROLES.bots) === JSON.stringify(['owner', 'gm']), '`bots` tool: owner + GM by default');
ok(roleFeatures('owner').includes('bots') && roleFeatures('gm').includes('bots') && !roleFeatures('gm', { bots: false }).includes('bots'), 'GM has it by default; the owner can still take it away');
ok(roleFeatures('gm', { dmgMeter: false }).includes('bots'), 'an older saved override for another tool leaves the GM bots tool on');

// ---- the table: names reserved both ways, and no leaderboard sees a bot
const dir = mkdtempSync(join(tmpdir(), 'multiverse-bots-test-'));
try {
  const file = join(dir, 'test.db');
  const db = new Db(file);
  // Plain SQL on the same file for what Db has no method for (a bot that played; reading a sample back).
  const raw = new DatabaseSync(file);
  const now = Date.now();
  const make = (account: string, name: string, level: number, gold = 0) => {
    const acc = db.findAccount(account)?.id ?? db.createAccount(account, 'x')!;
    const data = { ...newCharacterData(name, 'mage'), level, gold };
    const c = db.createCharacter(acc, data);
    db.saveCharacter(c.id, data);
    return { a: acc, c: c.id };
  };
  const ann = make('ann', 'Ann', 20, 500);
  const draft = (name: string) => ({ name, classId: 'sword' as const, level: 50, habit: 'farm' as const, look: { seed: 3 } });
  const id = db.addBot(draft('NongBeam'), now);
  ok(typeof id === 'number', 'a bot is added');
  ok(db.characterNameTaken('nongbeam') && db.characterNameTaken('NONGBEAM'), 'its name is taken for real characters, any letter case');
  ok(db.addBot(draft('nongBEAM')) === 'taken', 'two bots cannot share a name');
  ok(db.addBot(draft('ann')) === 'taken', 'a bot cannot take a real character’s name');
  db.createGuest('g-1', newCharacterData('Guesty', 'sword'));
  ok(db.addBot(draft('GUESTY')) === 'taken', '…nor a guest’s');
  ok(db.addBot(draft('ต้นกล้า')) !== 'taken' && db.characterNameTaken('ต้นกล้า'), 'Thai names reserved too');

  const lb = new Leaderboard(db, () => now + 1000);
  for (const board of ['level', 'gold', 'cards'] as const) {
    const rows = lb.view(ann.a, ann.c, { board })?.rows ?? [];
    ok(!rows.some((r) => r.names.some((n) => /nongbeam|ต้นกล้า/i.test(n))), `no bot on the ${board} board`);
  }
  ok(lb.view(ann.a, ann.c, { board: 'level' })!.rows.length === 1, 'the level board has only the real character');
  const real = db.recentRealPlayers(7, now + 1000);
  ok(real.levels.length === 1 && real.levels[0] === 20 && real.classes.mage === 1, 'new bots read only real, non-guest characters');

  // Removing: never played → deleted (name free); played → retired, still reserved, freed after 30 days.
  ok(db.removeBot(id as number) === 'deleted' && !db.characterNameTaken('NongBeam'), 'a bot that never played is deleted and its name freed');
  const played = db.addBot(draft('Tonkla_99'), now) as number;
  raw.prepare('UPDATE bot_roster SET last_played = ? WHERE id = ?').run(now, played);
  ok(db.removeBot(played, now) === 'retired' && db.characterNameTaken('tonkla_99'), 'one that played is retired and keeps its name');
  ok(db.removeBot(played) === 'gone', 'removing it again → gone');
  ok(db.purgeRetiredBots(now + 29 * 86_400_000) === 0 && db.purgeRetiredBots(now + 31 * 86_400_000) === 1 && !db.characterNameTaken('Tonkla_99'), 'retired names are freed after 30 days');

  db.addSample({ total: 3, zones: {}, avgLevel: null, avgRtt: null }, now);
  ok((raw.prepare('SELECT total, bots FROM online_samples WHERE at = ?').get(now) as { total: number; bots: number }).bots === 0, 'online_samples has a bots column apart from total');
  raw.close();
  db.close();
} finally {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch { /* Windows may still hold the database file */ }
}

// ---- the game's browser code never imports the bot module (the /admin page may)
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : f.endsWith('.ts') ? [join(d, f)] : []));
const gameSide = [...files(join(ROOT, 'src/client')), ...files(join(ROOT, 'src/shared'))].filter((f) => !f.endsWith(join('shared', 'bots.ts')));
const importers = gameSide.filter((f) => /from\s+['"][./]*(?:shared\/)?bots['"]/.test(readFileSync(f, 'utf8')));
ok(importers.length === 0, `no game-side file imports the bot module (${importers.map((f) => f.slice(ROOT.length)).join(', ')})`);

finish('bots');
