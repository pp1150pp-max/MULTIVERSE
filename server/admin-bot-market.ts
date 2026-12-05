// The market part of the /admin "บอทผู้เล่น" tab (plan docs/plans/BOT_PLAYERS_PLAN.md §12.4, docs/systems/bots.md): the
// bot market settings (only what differs from the code is stored), the "take every bot listing down" button, and what the
// bots sold per day. Behind the same `bots` tool (owner + GM by default); every change goes to the audit.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db';
import { HttpError, readJson, send } from './http';
import { log, requireFeature } from './admin';
import { BOTS_SETTING, readBotConfig } from '../src/shared/bots';
import {
  BOT_MARKET_SETTING, botMarketDiff, cleanBotMarket, readBotMarket, thaiDay, type AdminBotMarket, type BotMarketConfig,
} from '../src/shared/botMarket';
import { ITEM_BASES } from '../src/shared/data/items';
import type { Rarity } from '../src/shared/types';
import { botItemKinds, botMarketConfig } from './bot-market';

/** Days of sales the card shows. */
const DAYS = 14;

function state(db: Db): AdminBotMarket {
  const now = Date.now();
  const active = db.marketBotActive();
  const activeBy: Partial<Record<Rarity, number>> = {};
  for (const r of active) if (r.rarity) activeBy[r.rarity as Rarity] = (activeBy[r.rarity as Rarity] ?? 0) + 1;
  const days = new Map<string, { sold: number; gold: number }>();
  for (const s of db.marketBotSales(now - DAYS * 86_400_000)) {
    const d = thaiDay(s.at);
    const v = days.get(d) ?? { sold: 0, gold: 0 };
    v.sold++;
    v.gold += s.price;
    days.set(d, v);
  }
  return {
    config: botMarketConfig(db),
    defaults: readBotMarket(null, botItemKinds()),
    on: readBotConfig(db.getSetting(BOTS_SETTING)).market,
    sellers: db.botRoster().filter((b) => b.status === 'active').length,
    active: active.length,
    activeBy,
    days: [...days].map(([day, v]) => ({ day, ...v })).sort((a, b) => (a.day < b.day ? 1 : -1)),
    kinds: ITEM_BASES.map((b) => ({ id: b.id, name: b.names.any ?? b.names.sword ?? b.id, slot: b.slot, minLevel: b.minLevel })),
  };
}

/** What changed, for the audit (keys in Thai). */
function changes(before: BotMarketConfig, after: BotMarketConfig): string {
  const names: Record<keyof BotMarketConfig, string> = {
    max: 'ประกาศพร้อมกัน', perSeller: 'ต่อชื่อผู้ขาย', perItem: 'ต่อของชนิดเดียวกัน', rarityCap: 'เพดานต่อเกรด', mult: 'ตัวคูณราคาต่อเกรด',
    overReal: 'ตัวคูณเมื่อมีของคนจริง', slots: 'ช่องอุปกรณ์', banned: 'ของที่ห้ามลง', hours: 'อายุประกาศ (ชม.)', checkMin: 'รอบเช็ก (นาที)',
  };
  const out: string[] = [];
  for (const k of Object.keys(names) as (keyof BotMarketConfig)[]) {
    const a = JSON.stringify(before[k]);
    const b = JSON.stringify(after[k]);
    if (a !== b) out.push(`${names[k]}: ${a} → ${b}`);
  }
  return out.join(' · ');
}

/** Takes every bot listing down (the card's button, and "ปิดบอททั้งหมดทันที"). */
export const pullAllBotListings = (db: Db): number => db.marketBotPullAll(Date.now());

/** Handles /api/admin/bots/market…; returns false for any other path. */
export async function botMarketAdminApi(req: IncomingMessage, res: ServerResponse, path: string, method: string, db: Db): Promise<boolean> {
  if (path !== '/api/admin/bots/market' && !path.startsWith('/api/admin/bots/market/')) return false;
  const a = requireFeature(req, db, 'bots');
  if (method === 'GET' && path === '/api/admin/bots/market') {
    send(res, 200, state(db));
    return true;
  }
  if (method !== 'POST') return false;
  const body = await readJson(req);

  if (path === '/api/admin/bots/market/config') {
    const c = cleanBotMarket(body.config, botItemKinds());
    if (typeof c === 'string') throw new HttpError(400, c);
    const before = botMarketConfig(db);
    const diff = botMarketDiff(c);
    db.setSetting(BOT_MARKET_SETTING, diff ? JSON.stringify(diff) : null);
    const what = changes(before, botMarketConfig(db));
    if (what) log(db, a, 'bots-market-config', 'บอทลงขายในตลาด', what);
    send(res, 200, state(db));
    return true;
  }

  if (path === '/api/admin/bots/market/reset') {
    const before = botMarketConfig(db);
    db.setSetting(BOT_MARKET_SETTING, null);
    log(db, a, 'bots-market-reset', 'บอทลงขายในตลาด', `คืนค่าในโค้ด (${changes(before, botMarketConfig(db)) || 'เหมือนเดิม'})`);
    send(res, 200, state(db));
    return true;
  }

  if (path === '/api/admin/bots/market/pull') {
    const n = pullAllBotListings(db);
    log(db, a, 'bots-market-pull', 'บอทลงขายในตลาด', `ถอดประกาศของบอททั้งหมด ${n} รายการ`);
    send(res, 200, { ...state(db), pulled: n });
    return true;
  }
  return false;
}

