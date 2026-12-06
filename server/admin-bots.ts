// "บอทผู้เล่น" tab of the admin page (src/admin/bots.ts, docs/systems/bots.md, plan docs/plans/BOT_PLAYERS_PLAN.md §7):
// the bot settings (only what differs from the code is stored), the emergency stop buttons, and the roster of names.
// Everything is behind the `bots` tool (owner + GM by default) and goes to the audit. The bots in the game (server/bots.ts)
// read these settings every few seconds; the "ตอนนี้" block (real players and bots apart) comes from them.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db';
import { HttpError, readJson, send } from './http';
import { log, requireFeature } from './admin';
import { pullAllBotListings } from './admin-bot-market';
import { checkCharacterName, isClassId } from '../src/shared/api';
import { MAX_LEVEL } from '../src/shared/formulas';
import {
  BOT_GENERATE_MAX, BOT_HABIT_NAME, BOT_HABITS, BOT_RETIRE_DAYS, BOT_ROSTER_MAX, BOTS_SETTING,
  botConfigDiff, botDraft, botHabit, botLevel, botMaps, botClass, classWeights, cleanBotConfig, mapDefault, readBotConfig,
  type AdminBots, type BotConfig, type BotHabit, type BotLive,
} from '../src/shared/bots';

/** What the page needs from the bots in the game (server/bots.ts BotDirector). */
export interface BotsLiveSource {
  live(): BotLive;
  /** Every bot leaves at once. */
  clear(): void;
}

const NO_LIVE: BotLive = { online: 0, real: 0, target: 0, maps: [], bots: [], ms: 0, scale: 1, busy: 1, drainEnd: null };

export const botConfig = (db: Db): BotConfig => readBotConfig(db.getSetting(BOTS_SETTING));

function stateOf(db: Db, game?: BotsLiveSource): AdminBots {
  db.purgeRetiredBots();
  return {
    config: botConfig(db),
    defaults: readBotConfig(null),
    maps: botMaps().map((m) => ({ id: m.id, name: m.name, town: m.town, floor: m.floor, def: mapDefault(m.town) })),
    roster: db.botRoster(),
    live: game?.live() ?? NO_LIVE,
    limits: { rosterMax: BOT_ROSTER_MAX, generateMax: BOT_GENERATE_MAX, retireDays: BOT_RETIRE_DAYS },
  };
}

/** Saves a config: only what differs from the code; map ids of maps this code doesn't know (another branch's) are kept. */
function save(db: Db, next: BotConfig): void {
  const kept = Object.fromEntries(Object.entries(botConfig(db).maps).filter(([id]) => !botMaps().some((m) => m.id === id)));
  const diff = botConfigDiff({ ...next, maps: { ...kept, ...next.maps } });
  db.setSetting(BOTS_SETTING, diff ? JSON.stringify(diff) : null);
}

/** What changed, in Thai, for the audit line. */
function changes(before: BotConfig, after: BotConfig): string {
  const names: Record<keyof BotConfig, string> = {
    on: 'สวิตช์หลัก', market: 'ลงขายในตลาด', perChTown: 'บอทต่อ CH เมือง', perChFarm: 'บอทต่อ CH แมพฟาร์ม', maps: 'บอทต่อแมพ',
    total: 'บอทรวม', hours: 'กราฟเวลาของวัน', reduceAt: 'ลดบอทเมื่อคนจริงถึง', sessionMin: 'เวลาเล่นต่อรอบ', releaseR: 'ระยะ R',
    respawnMult: 'ตัวคูณเวลาเกิดมอน', cashPct: '% ของจากร้านเงินจริง', skinPct: '% สกินพิเศษ', perfMs: 'เกณฑ์ลดบอท (ms/tick)',
    partyPct: '% บอทที่อยู่ในปาร์ตี้', blockKeep: 'ระยะหลบคนที่บล็อก',
    farmMin: 'เวลาอยู่แมพฟาร์ม (นาที)', restSec: 'เวลาพัก (วิ)', restEvery: 'ฟาร์มก่อนพัก (นาที)',
    drainMin: 'เวลาทยอยปิด (นาที)', levelDay: 'เลเวลขึ้นต่อวัน', levelSlow: 'เลเวลที่เริ่มขึ้นช้า', skillSec: 'ใช้สกิลทุก (วิ)',
    fightBack: 'มอนสู้กลับบอท', fightMoves: 'มอนใช้ท่าพิเศษกับบอท',
  };
  const show = (v: unknown): string => (typeof v === 'boolean' ? (v ? 'เปิด' : 'ปิด') : JSON.stringify(v));
  const parts: string[] = [];
  for (const k of Object.keys(names) as (keyof BotConfig)[]) {
    if (k === 'hours' || k === 'maps') {
      if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) parts.push(`${names[k]} เปลี่ยน`);
    } else if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) parts.push(`${names[k]} ${show(before[k])} → ${show(after[k])}`);
  }
  return parts.join(' · ');
}

const idOf = (path: string, what: string): number | null => {
  const m = new RegExp(`^/api/admin/bots/roster/(\\d{1,9})/${what}$`).exec(path);
  return m ? Number(m[1]) : null;
};

/** Handles /api/admin/bots…; returns false for any other path. */
export async function botsAdminApi(req: IncomingMessage, res: ServerResponse, path: string, method: string, db: Db, game?: BotsLiveSource): Promise<boolean> {
  if (path !== '/api/admin/bots' && !path.startsWith('/api/admin/bots/')) return false;
  const a = requireFeature(req, db, 'bots');
  const state = (d: Db): AdminBots => stateOf(d, game);

  if (method === 'GET' && path === '/api/admin/bots') {
    send(res, 200, state(db));
    return true;
  }
  if (method !== 'POST') return false;
  const body = await readJson(req);

  // The whole settings card.
  if (path === '/api/admin/bots/config') {
    const c = cleanBotConfig(body.config);
    if (typeof c === 'string') throw new HttpError(400, c);
    const before = botConfig(db);
    save(db, c);
    const what = changes(before, botConfig(db));
    if (what) log(db, a, 'bots-config', 'บอทผู้เล่น', what);
    send(res, 200, state(db));
    return true;
  }

  // Back to the code's values (every switch off).
  if (path === '/api/admin/bots/reset') {
    const before = botConfig(db);
    db.setSetting(BOTS_SETTING, null);
    log(db, a, 'bots-reset', 'บอทผู้เล่น', `คืนค่าในโค้ด (${changes(before, readBotConfig(null)) || 'เหมือนเดิม'})`);
    send(res, 200, state(db));
    return true;
  }

  // Emergency stop: 'now' = every bot gone at once (and off the market, PR 6); 'drain' = the main switch off, so they leave
  // one by one at random over BotConfig.drainMin minutes (server/bots.ts, like any switch-off).
  if (path === '/api/admin/bots/stop') {
    const mode = body.mode === 'now' ? 'now' : body.mode === 'drain' ? 'drain' : null;
    if (!mode) throw new HttpError(400, 'ไม่รู้จักวิธีปิด');
    const before = botConfig(db);
    save(db, { ...before, on: false, market: mode === 'now' ? false : before.market });
    if (mode === 'now') game?.clear();
    // 'now' also takes every bot listing off the market (plan §12.4).
    const pulled = mode === 'now' ? pullAllBotListings(db) : 0;
    log(db, a, mode === 'now' ? 'bots-stop-now' : 'bots-stop-drain', 'บอทผู้เล่น', mode === 'now' ? `ปิดบอททั้งหมดทันที (ถอดประกาศในตลาด ${pulled} รายการ)` : `ทยอยปิดใน ${before.drainMin} นาที`);
    send(res, 200, state(db));
    return true;
  }

  // Add one bot by name; class / level / habit optional (rolled like the generator when left out).
  if (path === '/api/admin/bots/roster/add') {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const bad = checkCharacterName(name);
    if (bad) throw new HttpError(400, bad);
    if (db.botRoster().filter((b) => b.status === 'active').length >= BOT_ROSTER_MAX) throw new HttpError(400, `รายชื่อบอทได้ไม่เกิน ${BOT_ROSTER_MAX} ชื่อ`);
    const real = db.recentRealPlayers();
    if (body.classId !== undefined && body.classId !== null && !isClassId(body.classId)) throw new HttpError(400, 'อาชีพไม่ถูกต้อง');
    if (body.level !== undefined && body.level !== null && !(Number.isInteger(body.level) && (body.level as number) >= 1 && (body.level as number) <= MAX_LEVEL))throw new HttpError(400, `เลเวลต้องเป็น 1–${MAX_LEVEL}`);
    if (body.habit !== undefined && body.habit !== null && !BOT_HABITS.includes(body.habit as BotHabit)) throw new HttpError(400, 'นิสัยไม่ถูกต้อง');
    const id = db.addBot({
      name,
      classId: isClassId(body.classId) ? body.classId : botClass(classWeights(real.classes)),
      level: typeof body.level === 'number' ? body.level : botLevel(real.levels),
      habit: (body.habit as BotHabit | undefined) ?? botHabit(),
      look: { seed: 1 + Math.floor(Math.random() * (2 ** 31 - 2)) },
    });
    if (id === 'taken') throw new HttpError(409, 'ชื่อนี้มีตัวละครหรือบอทใช้อยู่แล้ว');
    const b = db.botRoster().find((r) => r.id === id)!;
    log(db, a, 'bots-add', b.name, `${b.classId} Lv.${b.level} ${BOT_HABIT_NAME[b.habit]}`);
    send(res, 200, state(db));
    return true;
  }

  // Roll `n` new names. `replace` = first remove every active bot (retired names stay reserved).
  if (path === '/api/admin/bots/roster/generate') {
    const n = body.n;
    if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > BOT_GENERATE_MAX) throw new HttpError(400, `สุ่มได้ครั้งละ 1–${BOT_GENERATE_MAX} ชื่อ`);
    let removed = 0;
    if (body.replace === true) for (const b of db.botRoster()) if (b.status === 'active' && db.removeBot(b.id) !== 'gone') removed++;
    const active = db.botRoster().filter((b) => b.status === 'active').length;
    const want = Math.min(n as number, BOT_ROSTER_MAX - active);
    if (want <= 0) throw new HttpError(400, `รายชื่อบอทได้ไม่เกิน ${BOT_ROSTER_MAX} ชื่อ`);
    const real = db.recentRealPlayers();
    const classes = classWeights(real.classes);
    const added: string[] = [];
    for (let i = 0; i < want; i++) {
      const d = botDraft((x) => db.characterNameTaken(x), classes, real.levels);
      if (!d) break;
      if (db.addBot(d) !== 'taken') added.push(d.name);
    }
    log(db, a, 'bots-generate', 'บอทผู้เล่น', `${removed ? `ลบชุดเดิม ${removed} ชื่อ · ` : ''}สุ่มเพิ่ม ${added.length} ชื่อ: ${added.slice(0, 20).join(', ')}${added.length > 20 ? ' …' : ''}`);
    send(res, 200, { ...state(db), added: added.length } satisfies AdminBots & { added: number });
    return true;
  }

  const del = idOf(path, 'delete');
  if (del !== null) {
    const b = db.botRoster().find((r) => r.id === del);
    const r = db.removeBot(del);
    if (r === 'gone' || !b) throw new HttpError(404, 'ไม่มีบอทนี้ หรือเลิกใช้ไปแล้ว');
    log(db, a, 'bots-remove', b.name, r === 'deleted' ? 'ลบชื่อ (ชื่อว่างให้คนจริงใช้ได้)' : `เลิกใช้ (จองชื่อต่อ ${BOT_RETIRE_DAYS} วัน)`);
    send(res, 200, state(db));
    return true;
  }
  return false;
}
