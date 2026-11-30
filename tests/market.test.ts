// Consignment market (market broker) against a throwaway database: listing, searching with filters,
// buying (including two buyers at once), the claim box, cancelling, expiry, slot limit, guests, and
// that every trade is saved together with the character (so a crash can't duplicate an item).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Db } from '../server/db';
import { Market, type MarketActor } from '../server/market';
import { Sim } from '../src/shared/sim/Sim';
import { newCharacterData, type Player } from '../src/shared/sim/Player';
import { cleanStash } from '../src/shared/sim/stash';
import { HUB_ID, ZONES } from '../src/shared/data/zones';
import { makeItem } from '../src/shared/data/items';
import { isItem, type Item } from '../src/shared/types';
import { cleanQuery, listingFee, MARKET_MS, MARKET_SLOTS, saleTax, sellerGets, unitFromTotal, type MarketCall, type MarketQuery, type MarketReply } from '../src/shared/sim/market';
import { CARD_IDS, type CardGroup, type CardRarity } from '../src/shared/data/cards';
import { cardDef } from '../src/shared/cardTuning';
import { finish, ok } from './check';

const dir = mkdtempSync(join(tmpdir(), 'multiverse-test-'));
let db = new Db(join(dir, 'market.db'));
let clock = Date.now();
let market = new Market(db, () => clock);
const sim = new Sim(ZONES[HUB_ID]);
const broker = sim.terrain.npcPos.broker!;
ok(!!broker, 'the hub has a market broker');

let n = 0;
function actor(name: string, guest = false): MarketActor {
  const accountId = guest ? db.createGuest(`g-${name}`, newCharacterData(name, 'mage')).accountId : db.createAccount(`acc-${name}`, 'x')!;
  const data = newCharacterData(name, 'mage');
  data.level = 40;
  const charId = guest ? db.listCharacters(accountId)[0].id : db.createCharacter(accountId, data).id;
  const player = sim.addPlayer(data);
  player.stash = cleanStash(null);
  player.x = broker.x + 1;
  player.z = broker.z;
  n++;
  return { accountId, charId, guest, player, sim };
}
const item = (base = 'necklace_3', rarity: Item['rarity'] = 'epic', level = 30): Item => makeItem(base, rarity, level, 'mage')!;
const call = (a: MarketActor, c: MarketCall): MarketReply => market.handle(a, c).reply;
const saved = (a: MarketActor) => db.loadCharacter(a.accountId, a.charId)!;
const bagHas = (p: Player, uid: string) => p.bag.some((e) => isItem(e) && e.uid === uid);

const seller = actor('Seller');
const buyer = actor('Buyer');
const rival = actor('Rival');
const guest = actor('Guesty', true);

// ------------------------------------------------------------ listing
const neck = item();
seller.player.bag[0] = neck;
seller.player.bag[1] = { potion: 'hp', size: 's', count: 5 };
seller.player.gold = 1000;
{
  const r = call(seller, { a: 'mktList', i: 0, price: 1000 });
  ok(r.ok, `list a necklace (${r.msg})`);
  ok(!seller.player.bag[0] && seller.player.gold === 1000 - listingFee(1000), 'it left the bag and the 5% fee was paid');
  ok(!saved(seller).bag.some((e) => isItem(e) && e.uid === neck.uid) && saved(seller).gold === 950, 'the character was saved with the listing');
  ok(!call(seller, { a: 'mktList', i: 1, price: 10 }).ok, 'potions cannot be listed');
  ok(!call(seller, { a: 'mktList', i: 5, price: 10 }).ok, 'an empty slot cannot be listed');
  seller.player.bag[2] = item('ring_jade', 'rare', 20);
  ok(!call(seller, { a: 'mktList', i: 2, price: 0 }).ok && !call(seller, { a: 'mktList', i: 2, price: 1.5 }).ok, 'price must be a whole number of at least 1');
  seller.player.bag[3] = { ...neck };
  ok(!call(seller, { a: 'mktList', i: 3, price: 5 }).ok && isItem(seller.player.bag[3]), 'the same item (uid) cannot be up twice, and stays in the bag');
  seller.player.bag[3] = null;
}

// ------------------------------------------------------------ distance and guests
{
  const far = actor('Far');
  far.player.x += 30;
  ok(call(far, { a: 'mktSearch', q: {} }).msg?.includes('ใกล้'), 'away from the broker: refused');
  guest.player.bag[0] = item();
  ok(!call(guest, { a: 'mktList', i: 0, price: 10 }).ok && isItem(guest.player.bag[0]), 'a guest cannot list');
  ok(call(guest, { a: 'mktSearch', q: {} }).ok, 'a guest can browse');
}

// ------------------------------------------------------------ searching
{
  // Each search waits out the per-account search limit (tests/market-throttle.test.ts covers that).
  const find = (q: object) => {
    clock += 1000;
    return call(buyer, { a: 'mktSearch', q }).page!;
  };
  ok(find({}).total === 1, 'search finds the listing');
  ok(find({ kind: 'necklace' }).total === 1 && find({ kind: 'weapon' }).total === 0, 'category filter');
  ok(find({ rarities: ['epic'] }).total === 1 && find({ rarities: ['common'] }).total === 0, 'rarity filter');
  ok(find({ stats: [{ stat: 'maxMp', min: 1 }] }).total === 1, 'stat filter: has max MP');
  ok(find({ stats: [{ stat: 'maxMp', min: 1 }, { stat: 'crit', min: 999 }] }).total === 0, 'stat filters must all match');
  ok(find({ name: 'Frost' }).total === 1 && find({ name: 'zzz' }).total === 0, 'name filter');
  ok(find({ lvMax: 10 }).total === 0 && find({ lvMin: 10, lvMax: 40 }).total === 1, 'level range');
  ok(find({ priceMax: 999 }).total === 0, 'price limit');
  ok(find({ cls: 'sword' }).total === 1, 'any-class gear shows for every class');
  ok(find({ name: '%' }).total === 0 && find({ name: "'; DROP TABLE x; --" }).total === 0, 'odd search text is just text');
  const row = find({}).rows[0];
  ok(row.price === 1000 && row.seller === 'Seller' && isItem(row.entry) && row.entry.uid === neck.uid, 'the row carries the item with its stats');
}

// ------------------------------------------------------------ buying
const id = call(buyer, { a: 'mktSearch', q: {} }).page!.rows[0].id;
{
  ok(!call(seller, { a: 'mktBuy', id, price: 1000 }).ok, 'cannot buy your own listing');
  buyer.player.gold = 999;
  ok(!call(buyer, { a: 'mktBuy', id, price: 1000 }).ok && buyer.player.gold === 999, 'not enough gold: refused');
  buyer.player.gold = 5000;
  rival.player.gold = 5000;
  ok(!call(buyer, { a: 'mktBuy', id, price: 1 }).ok, 'a price that does not match is refused');
  const out = market.handle(buyer, { a: 'mktBuy', id, price: 1000 });
  ok(out.reply.ok && buyer.player.gold === 4000 && bagHas(buyer.player, neck.uid), 'bought: gold paid, item in the bag');
  ok(saved(buyer).gold === 4000 && saved(buyer).bag.some((e) => isItem(e) && e.uid === neck.uid), 'the buyer was saved with the sale');
  ok(out.sold?.seller_account === seller.accountId, 'the seller is to be told');
  const late = call(rival, { a: 'mktBuy', id, price: 1000 });
  ok(!late.ok && rival.player.gold === 5000 && !bagHas(rival.player, neck.uid), 'a second buyer gets nothing and keeps the gold');
  ok(call(buyer, { a: 'mktSearch', q: {} }).page!.total === 0, 'sold listings leave the search');
}

// ------------------------------------------------------------ claim box: gold from the sale
{
  ok(market.boxCount(seller.accountId) === 1, 'the sale waits in the claim box');
  const before = seller.player.gold;
  const r = call(seller, { a: 'mktClaim', id: -1 });
  ok(r.ok && seller.player.gold === before + sellerGets(1000), `collected the gold minus 5% tax (${r.msg})`);
  ok(r.got?.gold === sellerGets(1000) && r.got.entries.length === 0, 'the reply lists the gold collected');
  ok(saved(seller).gold === seller.player.gold, 'the collected gold was saved');
  ok(!call(seller, { a: 'mktClaim', id: -1 }).ok && seller.player.gold === before + 950, 'cannot collect twice');
  ok(market.boxCount(seller.accountId) === 0, 'the box is empty');
}

// ------------------------------------------------------------ cancel, expiry and the box with a full bag
{
  const ring = seller.player.bag[2] as Item;
  ok(call(seller, { a: 'mktList', i: 2, price: 300 }).ok, 'list a ring');
  const rid = market.mine(seller.accountId).active[0].id;
  ok(!call(buyer, { a: 'mktCancel', id: rid }).ok, 'someone else cannot cancel it');
  ok(call(seller, { a: 'mktCancel', id: rid }).ok && market.boxCount(seller.accountId) === 1, 'cancelled: it waits in the box');
  ok(!call(buyer, { a: 'mktBuy', id: rid, price: 300 }).ok, 'a cancelled listing cannot be bought');
  const keep = seller.player.bag.slice();
  seller.player.bag.fill(item('ring_jade', 'common', 1));
  ok(!call(seller, { a: 'mktClaim', id: rid }).ok && market.boxCount(seller.accountId) === 1, 'bag full: it stays in the box');
  seller.player.bag.splice(0, seller.player.bag.length, ...keep);
  const back = call(seller, { a: 'mktClaim', id: rid });
  ok(back.ok && bagHas(seller.player, ring.uid), 'collected back into the bag');
  ok(back.got?.gold === 0 && back.got.entries.length === 1 && (back.got.entries[0] as Item).uid === ring.uid, 'the reply lists the item that came back');

  seller.player.bag[4] = item('belt_3', 'rare', 30);
  ok(call(seller, { a: 'mktList', i: 4, price: 50 }).ok, 'list a belt');
  clock += MARKET_MS + 1000;
  const ended = market.expire();
  ok(ended.length === 1 && ended[0].status === 'expired', 'after 48 hours it expires');
  const note = market.awayNote(seller.accountId);
  ok(!!note?.text.includes('หมดเวลา 1 ชิ้น'), `the seller hears about it on joining (${note?.text})`);
  ok(market.awayNote(seller.accountId) === null, 'and only once');
}

// ------------------------------------------------------------ stones, and the slot limit
{
  seller.player.bag[6] = { stone: 'enhance', count: 4 };
  seller.player.gold = 1_000_000;
  ok(call(seller, { a: 'mktList', i: 6, price: 4000 }).ok, 'a stack of stones can be listed');
  const sid = call(buyer, { a: 'mktSearch', q: { kind: 'stone' } }).page!.rows[0].id;
  ok(call(buyer, { a: 'mktBuy', id: sid, price: 4000 }).ok && buyer.player.stoneCount('enhance') === 4, 'bought the whole stack');
  // Listing only part of a stack: the rest stays in the bag, bad amounts change nothing
  seller.player.bag[7] = { stone: 'protect', count: 5 };
  const gold0 = seller.player.gold;
  for (const bad of [0, -1, 6, 2.5, NaN, '2' as unknown as number, null as unknown as number]) {
    ok(!call(seller, { a: 'mktList', i: 7, price: 100, n: bad }).ok, `listing ${String(bad)} of 5 stones is refused`);
  }
  ok(seller.player.gold === gold0 && (seller.player.bag[7] as { count: number }).count === 5, 'bad amounts cost nothing and keep the stack');
  seller.player.bag[8] = item('ring_jade', 'common', 1);
  ok(!call(seller, { a: 'mktList', i: 8, price: 100, n: 1 }).ok && isItem(seller.player.bag[8]), 'an amount on gear is refused');
  seller.player.bag[8] = null;
  ok(call(seller, { a: 'mktList', i: 7, price: 100, n: 2 }).ok && (seller.player.bag[7] as { count: number }).count === 3, 'part of the stack is listed, 3 stay');
  const part = market.mine(seller.accountId).active.find((r) => 'stone' in r.entry && r.entry.stone === 'protect');
  ok((part?.entry as { count: number } | undefined)?.count === 2, 'the listing holds exactly 2');
  ok(call(seller, { a: 'mktList', i: 7, price: 100, n: 3 }).ok && !seller.player.bag[7], 'n = the whole count lists everything and clears the slot');
  let listed = market.mine(seller.accountId).active.length;
  for (let k = 0; listed < MARKET_SLOTS; k++) {
    seller.player.bag[10] = item('ring_jade', 'common', 1);
    if (call(seller, { a: 'mktList', i: 10, price: 10 }).ok) listed++;
    else break;
  }
  ok(listed === MARKET_SLOTS, `${MARKET_SLOTS} listings at once`);
  seller.player.bag[10] = item('ring_jade', 'common', 1);
  ok(!call(seller, { a: 'mktList', i: 10, price: 10 }).ok && isItem(seller.player.bag[10]), 'one more is refused and stays in the bag');
}

// ------------------------------------------------------------ cards: own category, card rarity and group filters
{
  const carder = actor('Carder');
  carder.player.gold = 1_000_000;
  const pick = (r: CardRarity, gr: CardGroup) => CARD_IDS.find((id) => cardDef(id)?.rarity === r && cardDef(id)?.group === gr);
  const a = pick('rare', 'weapon');
  const b = CARD_IDS.find((id) => cardDef(id)?.rarity !== 'rare' && cardDef(id)?.group !== 'weapon');
  ok(!!a && !!b, 'test cards: a rare weapon card and another of other rarity and group');
  carder.player.bag[0] = { stone: a!, count: 2 };
  carder.player.bag[1] = { stone: b!, count: 1 };
  carder.player.bag[2] = { stone: 'enhance', count: 1 };
  ok(call(carder, { a: 'mktList', i: 0, price: 500 }).ok && call(carder, { a: 'mktList', i: 1, price: 600 }).ok, 'cards can be listed');
  ok(call(carder, { a: 'mktList', i: 2, price: 700 }).ok, 'and a stone next to them');
  const find = (q: MarketQuery) => call(buyer, { a: 'mktSearch', q }).page!.rows.filter((r) => r.seller === 'Carder')
    .map((r) => ('stone' in r.entry ? r.entry.stone : '')).sort();
  ok(JSON.stringify(find({ kind: 'card' })) === JSON.stringify([a, b].sort()), 'the "การ์ด" category shows both cards, not the stone');
  ok(!find({ kind: 'stone' }).some((s) => s.startsWith('card_')), 'cards are no longer under blacksmith stones');
  ok(JSON.stringify(find({ kind: 'card', rarities: ['rare'] })) === JSON.stringify([a]), 'card rarity filter');
  ok(JSON.stringify(find({ kind: 'card', cardGroups: ['weapon'] })) === JSON.stringify([a]), 'card group filter');
  ok(find({ kind: 'card', rarities: [cardDef(b!)!.rarity], cardGroups: ['weapon'] }).length === 0, 'rarity and group together');
  ok(cleanQuery({ cardGroups: ['weapon', 'bogus'] }).cardGroups?.join() === 'weapon', 'unknown groups are dropped');
  ok(find({ kind: 'card', lvMin: 50 }).length === 2, 'the level range does not hide cards');
  // A card listed before the category existed (kind 'stone') moves over when the server starts.
  const raw = (db as unknown as { db: { prepare(s: string): { run(...a: unknown[]): unknown } } }).db;
  raw.prepare("UPDATE market_listings SET kind = 'stone' WHERE json_extract(entry, '$.stone') = ?").run(a);
  // (sort 'newest': a query the market has not cached yet)
  ok(!find({ kind: 'card', sort: 'newest' }).includes(a!), 'set up an old card listing under stones');
  db.close();
  db = new Db(join(dir, 'market.db'));
  market = new Market(db, () => clock);
  ok(find({ kind: 'card' }).includes(a!), 'old card listings move to the card category on start');
}

// ------------------------------------------------------------ history cleanup
{
  const claimedBefore = (db as unknown as { db: { prepare(s: string): { get(): { n: number } } } }).db
    .prepare('SELECT COUNT(*) AS n FROM market_listings WHERE claimed_at IS NOT NULL').get().n;
  const gone = db.pruneHistory(clock + 31 * 86400e3, { sessions: 9999, chat: 9999, samples: 9999 });
  ok(claimedBefore > 0 && gone === Number(claimedBefore), 'collected listings are deleted after 30 days, nothing else');
  ok(market.mine(seller.accountId).active.length === MARKET_SLOTS, 'listings still up are kept');
}

// ------------------------------------------------------------ stacks: per piece or whole lot (owner 2026-11-29)
{
  ok(saleTax(7) === 0 && saleTax(1000) === 50, 'tax on a whole lot or gear: 5% rounded down, as before');
  ok(saleTax(1, true) === 0 && saleTax(7, true) === 1 && saleTax(19, true) === 1 && saleTax(1000, true) === 50, 'per piece: at least 1 G a sale (none on a 1 G sale)');
  ok(unitFromTotal(100, 3) === 33 && unitFromTotal(2, 3) === 1 && unitFromTotal(90, 3) === 30, 'a total splits per piece rounded down, at least 1 G');
  const st = actor('Stacker');
  const b1 = actor('PieceBuyer');
  const b2 = actor('PieceRival');
  st.player.gold = 1_000_000;
  st.player.bag[0] = { stone: 'enhance', count: 10 };
  st.player.bag[1] = { stone: 'protect', count: 3 };
  st.player.bag[2] = item('ring_jade', 'common', 1);
  st.player.bag[3] = { stone: 'reroll_values', count: 1 };
  const gold0 = st.player.gold;
  for (const bad of [0, -2, 1.5, NaN, '7' as unknown as number]) ok(!call(st, { a: 'mktList', i: 0, unit: bad }).ok, `per piece at ${String(bad)} G is refused`);
  ok(!call(st, { a: 'mktList', i: 0, unit: 20_000_000 }).ok, 'per piece with a total over the price cap is refused');
  ok(!call(st, { a: 'mktList', i: 2, unit: 5 }).ok && isItem(st.player.bag[2]), 'gear cannot be listed per piece');
  ok(!call(st, { a: 'mktList', i: 3, unit: 5 }).ok && !call(st, { a: 'mktList', i: 0, unit: 5, n: 1 }).ok, 'one piece cannot be listed per piece');
  ok(st.player.gold === gold0 && (st.player.bag[0] as { count: number }).count === 10, 'refusals cost nothing and keep the stack');
  ok(call(st, { a: 'mktList', i: 0, unit: 7 }).ok && !st.player.bag[0], 'ten stones listed per piece at 7 G');
  ok(st.player.gold === gold0 - listingFee(70), 'the listing fee is 5% of the whole total (70 G)');
  ok(call(st, { a: 'mktList', i: 1, price: 100 }).ok, 'three stones listed as a whole lot at 100 G');
  const mine = market.mine(st.accountId).active;
  const per = mine.find((r) => 'stone' in r.entry && r.entry.stone === 'enhance')!;
  const lot = mine.find((r) => 'stone' in r.entry && r.entry.stone === 'protect')!;
  ok(per.unit === 7 && per.price === 70 && lot.unit === undefined && lot.price === 100, 'rows carry the unit price only when sold per piece');

  b1.player.gold = 1000;
  b2.player.gold = 30;
  ok(!call(b1, { a: 'mktBuy', id: lot.id, unit: 33, n: 1 }).ok && b1.player.gold === 1000, 'a whole lot cannot be bought in part');
  ok(!call(b1, { a: 'mktBuy', id: per.id, unit: 6, n: 3 }).ok, 'a unit price that does not match is refused');
  for (const bad of [0, 2.5, 11, -1]) ok(!call(b1, { a: 'mktBuy', id: per.id, unit: 7, n: bad }).ok, `buying ${bad} pieces is refused`);
  ok(b1.player.gold === 1000 && b1.player.stoneCount('enhance') === 0, 'refusals cost nothing');
  const out = market.handle(b1, { a: 'mktBuy', id: per.id, unit: 7, n: 3 });
  ok(out.reply.ok && b1.player.gold === 1000 - 21 && b1.player.stoneCount('enhance') === 3, `bought 3 of 10 for 21 G (${out.reply.msg})`);
  ok(saved(b1).gold === 979, 'the buyer was saved with the part sale');
  ok(out.sold?.count === 3 && out.sold.price === 21 && out.sold.tax === 1 && out.sold.status === 'sold', 'the seller is told about a row of just those 3');
  ok(!!market.note(out.sold!).text.includes('×3'), `the note names the 3 sold (${market.note(out.sold!).text})`);
  let left = market.mine(st.accountId).active.find((r) => r.id === per.id)!;
  ok(left.price === 49 && (left.entry as { count: number }).count === 7 && left.unit === 7, 'the listing keeps the other 7 at 7 G each');
  ok(market.mine(st.accountId).active.length === 2, 'and still takes one slot');

  ok(!call(b2, { a: 'mktBuy', id: per.id, unit: 7, n: 5 }).ok && b2.player.gold === 30, 'not enough gold for 5 × 7: refused');
  b2.player.gold = 1000;
  ok(call(b1, { a: 'mktBuy', id: per.id, unit: 7, n: 5 }).ok, 'one buyer takes 5 of the 7');
  const late = call(b2, { a: 'mktBuy', id: per.id, unit: 7, n: 5 });
  ok(!late.ok && b2.player.gold === 1000 && b2.player.stoneCount('enhance') === 0, `a second buyer cannot take more than is left (${late.msg})`);
  ok(!call(b2, { a: 'mktBuy', id: per.id, price: 49 }).ok, 'nor buy all at the old total');
  ok(call(b2, { a: 'mktBuy', id: per.id, unit: 7, n: 2 }).ok && b2.player.stoneCount('enhance') === 2, 'the last 2 are bought');
  ok(!market.mine(st.accountId).active.some((r) => r.id === per.id), 'nothing left: the listing is sold out');
  ok(!call(b1, { a: 'mktBuy', id: per.id, unit: 7, n: 1 }).ok, 'and cannot be bought again');
  ok(b1.player.stoneCount('enhance') + b2.player.stoneCount('enhance') === 10, 'exactly the 10 listed went out');

  const box = market.mine(st.accountId).box;
  ok(box.length === 3 && box.reduce((n, r) => n + ('stone' in r.entry ? r.entry.count : 0), 0) === 10, 'three sales wait in the claim box, 10 stones in all');
  const before = st.player.gold;
  ok(call(st, { a: 'mktClaim', id: -1 }).ok && st.player.gold === before + (21 - 1) + (35 - 1) + (14 - 1), 'the seller collects each sale less its own tax');

  // Buying all that is left of a per-piece listing at its total, and cancelling what is left after a part sale.
  st.player.bag[0] = { stone: 'enhance', count: 4 };
  ok(call(st, { a: 'mktList', i: 0, unit: 10 }).ok, 'four more per piece at 10 G');
  const p2 = market.mine(st.accountId).active.find((r) => r.unit === 10)!;
  ok(call(b1, { a: 'mktBuy', id: p2.id, unit: 10, n: 1 }).ok, 'one bought');
  ok(call(st, { a: 'mktCancel', id: p2.id }).ok, 'the rest is cancelled');
  ok(call(st, { a: 'mktClaim', id: -1 }).ok && st.player.stoneCount('enhance') === 3, 'the 3 left come back to the seller');
  ok(call(b1, { a: 'mktBuy', id: lot.id, price: 100 }).ok && b1.player.stoneCount('protect') === 3, 'a whole lot is bought all at once as before');

  // Databases made before per-piece listings get the column; their listings are whole lots.
  const raw = (db as unknown as { db: { exec(s: string): void; prepare(s: string): { all(): { name: string }[] } } }).db;
  raw.exec('ALTER TABLE market_listings DROP COLUMN unit_price');
  db.close();
  db = new Db(join(dir, 'market.db'));
  market = new Market(db, () => clock);
  const cols = (db as unknown as { db: typeof raw }).db.prepare('PRAGMA table_info(market_listings)').all().map((c) => c.name);
  ok(cols.includes('unit_price'), 'an old database gets the unit price column');
  ok(market.mine(seller.accountId).active.every((r) => r.unit === undefined), 'old listings stay whole lots');
}

db.close();
rmSync(dir, { recursive: true, force: true });
finish('market');
