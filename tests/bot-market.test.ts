// Player bots, PR 6 (plan docs/plans/BOT_PLAYERS_PLAN.md §12, docs/systems/bots.md): bots listing gear on the
// consignment market, against a throwaway database. Nothing listed while switched off; caps and pace; prices never
// below a real player's (and pulled when a real player later prices above); a sale's gold reaches no one (no claim box,
// no mail); a bot listing looks exactly like a player's; the system account shows in no account list, board or mail.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish, ok } from './check';
import { Db, type MarketDbRow } from '../server/db';
import { Market, toRow, type MarketActor } from '../server/market';
import { BotMarket, botMarketConfig, botItemKinds } from '../server/bot-market';
import { Leaderboard } from '../server/leaderboard';
import { Sim } from '../src/shared/sim/Sim';
import { newCharacterData } from '../src/shared/sim/Player';
import { cleanStash } from '../src/shared/sim/stash';
import { HUB_ID, ZONES } from '../src/shared/data/zones';
import { makeItem } from '../src/shared/data/items';
import { plusOf, sellValue } from '../src/shared/data/enhance';
import { isItem, type Item } from '../src/shared/types';
import { listingFee, MARKET_MS } from '../src/shared/sim/market';
import { BOTS_SETTING } from '../src/shared/bots';
import {
  BOT_MARKET_DEFAULTS, BOT_MARKET_SETTING, SYSTEM_USERNAME, botMarketDiff, cleanBotMarket, humanPrice, readBotMarket, rollPlus,
} from '../src/shared/botMarket';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const seeded = (seed: number) => () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
const kinds = botItemKinds();

// ---- settings and helpers
ok(botMarketDiff(readBotMarket(null, kinds)) === null, 'the code’s values store nothing');
ok(BOT_MARKET_DEFAULTS.rarityCap.common === 0 && BOT_MARKET_DEFAULTS.rarityCap.uncommon === 0, 'owner: no white / green gear');
ok(BOT_MARKET_DEFAULTS.mult.rare === 10 && BOT_MARKET_DEFAULTS.mult.epic === 20 && BOT_MARKET_DEFAULTS.mult.legendary === 30, 'owner: rare ×10, epic ×20, legendary ×30');
ok(BOT_MARKET_DEFAULTS.rarityCap.legendary === 2 && BOT_MARKET_DEFAULTS.rarityCap.epic === 6 && BOT_MARKET_DEFAULTS.max === 60, 'plan caps: legendary 2, epic 6, 60 at once');
ok(BOT_MARKET_DEFAULTS.overReal[0] === 1.5 && BOT_MARKET_DEFAULTS.overReal[1] === 2, 'owner: 1.5–2× a real player’s price');
const good = readBotMarket(null, kinds);
ok(typeof cleanBotMarket({ ...good, max: 501 }, kinds) === 'string', 'over 500 at once refused');
ok(typeof cleanBotMarket({ ...good, banned: ['no_such_kind'] }, kinds) === 'string', 'an unknown item kind refused');
ok(typeof cleanBotMarket({ ...good, hours: [30, 12] }, kinds) === 'string', 'hours backwards refused');
ok(readBotMarket(JSON.stringify({ max: 9999, perItem: 4 }), kinds).max === 60 && readBotMarket(JSON.stringify({ perItem: 4 }), kinds).perItem === 4, 'a bad stored value falls back, a good one is kept');
{
  const r = seeded(7);
  const n = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 20000; i++) n[rollPlus(5, r)]++;
  ok(n.every((x, i) => i === 0 || x < n[i - 1]) && n[5] > 0, `plus odds fall as the plus rises (${n.join('/')})`);
  ok([...Array(200)].every(() => rollPlus(3, r) <= 3), 'never over the cap');
}
ok(humanPrice(1537, () => 0.9) === 1600 && humanPrice(1537, () => 0) === 1590 && humanPrice(1591, () => 0) === 1600 && humanPrice(42) === 42, 'prices a person would type, never below the floor');
for (let p = 100; p < 200_000; p = Math.ceil(p * 1.37)) ok(humanPrice(p, () => 0) >= p && humanPrice(p, () => 0.9) >= p, `rounding never goes under ${p}`);

const dir = mkdtempSync(join(tmpdir(), 'multiverse-bot-market-test-'));
try {
  const file = join(dir, 'test.db');
  const db = new Db(file);
  const raw = new DatabaseSync(file);
  let clock = Date.UTC(2026, 11, 5, 13); // 20:00 Thai time
  const market = new Market(db, () => clock);
  let changes = 0;
  const bm = new BotMarket(db, () => changes++, () => clock, seeded(42));
  const sim = new Sim(ZONES[HUB_ID]);
  const broker = sim.terrain.npcPos.broker!;
  const actor = (name: string, level = 40): MarketActor => {
    const accountId = db.createAccount(`acc_${name}`, 'x')!;
    const data = newCharacterData(name, 'mage');
    data.level = level;
    const charId = db.createCharacter(accountId, data).id;
    db.saveCharacter(charId, data);
    const player = sim.addPlayer(data);
    player.stash = cleanStash(null);
    player.x = broker.x + 1;
    player.z = broker.z;
    return { accountId, charId, guest: false, player, sim };
  };
  const real = actor('RealSeller');
  const buyer = actor('Buyer');
  for (const n of ['NongBeam', 'Tonkla_99', 'PloyZa', 'xXBeamXx', 'Mintra', 'KaoHom', 'Pond_77', 'Earthy', 'Fahsai', 'Jaew', 'Bank_01', 'Toey', 'Ice_TH', 'Namwan', 'Golf_88', 'Mild', 'Nut', 'Prae', 'Win_9', 'Oat'])
    db.addBot({ name: n, classId: 'sword', level: 40, habit: 'farm', look: { seed: 1 } });
  const botRows = () => raw.prepare('SELECT *, json_extract(entry, \'$.baseId\') AS base_id FROM market_listings WHERE bot = 1').all() as unknown as (MarketDbRow & { base_id: string })[];
  const activeBots = () => botRows().filter((r) => r.status === 'active');
  const setBots = (o: object) => db.setSetting(BOTS_SETTING, JSON.stringify(o));
  const allHours = Array(24).fill(100);

  // ---- switched off: nothing
  for (let i = 0; i < 30; i++) bm.tick();
  ok(botRows().length === 0, 'market switch off → no bot listing');

  // ---- on: one at most per round, every cap kept
  setBots({ market: true, hours: allHours });
  let most = 0;
  for (let i = 0; i < 400; i++) {
    const before = activeBots().length;
    clock += 60_000;
    bm.tick();
    most = Math.max(most, activeBots().length - before);
  }
  const up = activeBots();
  const cfg = botMarketConfig(db);
  ok(most === 1, 'never more than one new listing per round (they come in one by one)');
  ok(up.length > 20 && up.length <= cfg.max, `listings up within the cap (${up.length}/${cfg.max})`);
  const by = (k: (r: (typeof up)[number]) => string) => up.reduce((m, r) => m.set(k(r), (m.get(k(r)) ?? 0) + 1), new Map<string, number>());
  ok([...by((r) => r.seller_name).values()].every((n) => n <= cfg.perSeller), 'at most 3 per seller name');
  ok([...by((r) => r.base_id).values()].every((n) => n <= cfg.perItem), 'at most 2 of one item kind');
  ok(up.every((r) => r.rarity === 'rare' || r.rarity === 'epic' || r.rarity === 'legendary'), 'only rare / epic / legendary (owner)');
  ok((by((r) => r.rarity!).get('epic') ?? 0) <= 6 && (by((r) => r.rarity!).get('legendary') ?? 0) <= 2, 'grade caps: epic 6, legendary 2');
  ok(up.every((r) => r.plus >= 0 && r.plus <= 5), 'plus +0 to +5');
  const sys = db.systemAccountId(SYSTEM_USERNAME);
  ok(up.every((r) => r.seller_account === sys && r.seller_char < 0 && r.count === 1), 'sold under the system account, a negative seller id');
  ok(up.every((r) => r.expires_at - r.created_at === MARKET_MS && r.fee === listingFee(r.price)), 'shown end and fee exactly like a player’s listing');
  ok(up.every((r) => r.bot_pull! - r.created_at >= 12 * 3_600_000 && r.bot_pull! - r.created_at <= 48 * 3_600_000), 'taken down 12–48 h after going up');
  ok(up.every((r) => { const e = JSON.parse(r.entry) as Item; return isItem(e) && e.level >= 1 && e.level <= 40 && plusOf(e) === r.plus; }), 'gear at real players’ levels');
  ok(changes > 0, 'the search cache is told when listings change');
  ok(up.every((r) => { const t = parseInt(r.uid!.slice(0, 8), 36); return t < r.created_at - 500_000 && t > r.created_at - 4 * 86_400_000; }), 'each item’s uid dates from before it was listed, like a dropped piece');
  ok(new Set(up.map((r) => r.uid)).size === up.length, 'uids unique');

  // ---- the same rows look exactly like a player's
  const realItem = makeItem((JSON.parse(up[0].entry) as Item).baseId, up[0].rarity as Item['rarity'], 40, 'mage')!;
  realItem.plus = up[0].plus;
  real.player.bag[0] = realItem;
  real.player.gold = 10_000_000;
  const realPrice = up[0].price + 1000;
  ok(market.handle(real, { a: 'mktList', i: 0, price: realPrice }).reply.ok, 'a real player lists the same kind, grade and plus, above the bot');
  const realRow = raw.prepare('SELECT * FROM market_listings WHERE bot = 0 ORDER BY id DESC').get() as unknown as MarketDbRow;
  const keys = (r: MarketDbRow) => Object.keys(toRow(r, buyer.accountId)!).sort().join(',');
  ok(keys(up[0]) === keys(realRow) && !('bot' in toRow(up[0], buyer.accountId)!), 'a bot row sends the same fields as a player’s, nothing named bot');
  const search = market.handle(buyer, { a: 'mktSearch', q: {} }).reply;
  ok(search.ok && search.page!.rows.length > 0 && search.page!.rows.every((r) => !('bot' in r) && !('sellerChar' in r)), 'search results carry no bot mark');

  // ---- a real player now above a bot: the bot listing comes down at the next check, never repriced
  bm.pullUndercuts(clock);
  const pulled = botRows().find((r) => r.id === up[0].id)!;
  ok(pulled.status === 'cancelled' && pulled.claimed_at !== null && pulled.price === up[0].price, 'pulled like a cancel, price never changed, settled at once');
  // …and every bot listing left is at or above every real one of its kind (plus ±1).
  const realUp = raw.prepare("SELECT price, rarity, plus, json_extract(entry, '$.baseId') AS b FROM market_listings WHERE bot = 0 AND status = 'active'").all() as { price: number; rarity: string; plus: number; b: string }[];
  ok(activeBots().every((r) => realUp.every((x) => x.b !== r.base_id || x.rarity !== r.rarity || Math.abs(x.plus - r.plus) > 1 || r.price >= x.price)), 'no bot listing priced below a real player’s');

  // ---- prices: over a real listing 1.5–2×; none = NPC price × grade ±15%
  for (let i = 0; i < 40; i++) {
    const p = bm.priceFor(realItem, cfg, clock);
    ok(p >= realPrice * 1.5 && p <= realPrice * 2 * 1.11, `over a real listing: ${p} in 1.5–2× ${realPrice}`);
  }
  const lone = makeItem('necklace_3', 'epic', 30, 'mage')!;
  for (let i = 0; i < 40; i++) {
    const p = bm.priceFor(lone, cfg, clock);
    const base = sellValue(lone) * 20;
    ok(p >= base * 0.85 && p <= base * 1.15 * 1.11, `no real listing: ${p} ≈ NPC ${sellValue(lone)} × 20 ±15%`);
  }

  // ---- buying a bot listing: item to the buyer, gold to no one
  const target = activeBots()[0];
  buyer.player.gold = target.price + 5;
  const out = market.handle(buyer, { a: 'mktBuy', id: target.id, price: target.price });
  ok(out.reply.ok && buyer.player.gold === 5, `bought (${out.reply.msg})`);
  ok(buyer.player.bag.some((e) => isItem(e) && e.uid === target.uid), 'the buyer has the item');
  ok(!out.sold && !out.boxChanged, 'no seller to tell, no claim box changed');
  const sold = botRows().find((r) => r.id === target.id)!;
  ok(sold.status === 'sold' && sold.claimed_at !== null && sold.notified_at !== null, 'the row is settled at once (the history prune removes it later)');
  ok(db.marketBox(sys).length === 0 && db.marketBoxCount(sys) === 0, 'the gold waits in no claim box');
  ok(Number((raw.prepare('SELECT COUNT(*) AS n FROM mail_box').get() as { n: number }).n) === 0, 'no mail to anyone');
  ok(db.marketBotSales(0).some((s) => s.price === target.price), 'the sale is recorded for the /admin day table');
  const ref = db.marketPriceRef(target.name, target.kind, clock);
  ok(ref.soldN === 0, 'the price hint players see never counts a bot sale');
  const realNames = new Set((raw.prepare('SELECT name FROM market_listings WHERE bot = 0').all() as { name: string }[]).map((r) => r.name));
  const anyBot = activeBots().find((r) => !realNames.has(r.name))!;
  ok(!!anyBot && db.marketPriceRef(anyBot.name, anyBot.kind, clock).lowest === null, 'the "lowest now" hint never counts a bot listing');

  // ---- time's up / 48 h end: settled, nothing goes back to anyone
  raw.prepare('UPDATE market_listings SET expires_at = ? WHERE id = ?').run(clock - 1, anyBot.id);
  const ended = market.expire();
  ok(!ended.some((r) => r.id === anyBot.id), 'an ended bot listing is not handed to anyone to tell');
  ok(botRows().find((r) => r.id === anyBot.id)!.claimed_at !== null && db.marketBoxCount(sys) === 0, 'and is settled at once');
  const due = activeBots()[0];
  raw.prepare('UPDATE market_listings SET bot_pull = ? WHERE id = ?').run(clock - 1, due.id);
  bm.tick();
  ok(botRows().find((r) => r.id === due.id)!.status === 'cancelled', 'pulled when its own time comes');

  // ---- switched off again: no new ones, the ones up stay until they end (owner 2026-12-05)
  const left = activeBots().length;
  setBots({ market: false, hours: allHours });
  for (let i = 0; i < 20; i++) bm.tick();
  ok(activeBots().length === left, 'switch off → nothing added, nothing taken down');

  // ---- removing a seller name: its listings come down, the name stays reserved
  const name = activeBots()[0].seller_name;
  const bot = db.botRoster().find((b) => b.name === name)!;
  ok(db.removeBot(bot.id, clock) === 'retired' && db.characterNameTaken(name), 'a name that sold stays reserved (retired), even never played');
  ok(!activeBots().some((r) => r.seller_name === name), 'its listings came down first');
  const still = activeBots().length;
  ok(still > 0 && db.marketBotPullAll(clock) === still && activeBots().length === 0, 'the button takes every bot listing down');

  // ---- the system account: no login, no list, no board, no mail
  ok(db.findAccount(SYSTEM_USERNAME) === undefined, 'it cannot log in');
  ok(!db.adminAccounts().some((a) => a.id === sys), 'not on the /admin accounts page');
  ok(!db.lbAccountSearch('market', 50).some((a) => a.accountId === sys), 'not in the leaderboard account search');
  ok(!db.passwordAccounts().has(sys), 'no password');
  const sendId = db.mailSendInsert({ senderId: null, senderName: 'GM', target: 'all', title: 't', body: 'b', attach: '[]', hasAttach: false, at: clock, expiresAt: clock + 1 });
  db.mailBoxFanout(sendId, 'accounts');
  ok(!(raw.prepare('SELECT account_id FROM mail_box').all() as { account_id: number }[]).some((r) => r.account_id === sys), 'mail to every account skips it');
  ok(db.signupTimes(0).length === 2, 'sign-up graph counts only the 2 real accounts');
  const lb = new Leaderboard(db, () => clock + 1000);
  for (const board of ['level', 'gold', 'cards'] as const) ok((lb.view(real.accountId, real.charId, { board })?.rows ?? []).every((r) => !r.names.some((n) => /market/i.test(n))), `not on the ${board} board`);
  ok(db.systemAccountId(SYSTEM_USERNAME) === sys, 'one system account only');

  // ---- the history prune removes settled bot rows like any other
  raw.prepare('UPDATE market_listings SET claimed_at = 1 WHERE bot = 1').run();
  db.pruneHistory(clock, { sessions: 30, chat: 30, samples: 30 });
  ok(botRows().length === 0, 'old bot rows pruned');

  raw.close();
  db.close();
} finally {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch { /* Windows may still hold the database file */ }
}

// ---- the game's browser code never imports the bot market module
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : f.endsWith('.ts') ? [join(d, f)] : []));
const gameSide = [...files(join(ROOT, 'src/client')), ...files(join(ROOT, 'src/shared'))].filter((f) => !f.endsWith(join('shared', 'botMarket.ts')));
const importers = gameSide.filter((f) => /from\s+['"][./]*(?:shared\/)?botMarket['"]/.test(readFileSync(f, 'utf8')));
ok(importers.length === 0, `no game-side file imports the bot market module (${importers.map((f) => f.slice(ROOT.length)).join(', ')})`);

finish('bot-market');
