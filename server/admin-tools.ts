// Owner tools on the admin page: every account, account details, temporary passwords, bans, broadcasts,
// deleting accounts/characters, and database backups. Each tool is allowed by FEATURE_ROLES
// (src/shared/admin.ts), checked here on every call; deleting is always owner only.
import { randomInt } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db';
import type { GameWorld } from './world';
import type { Backups } from './backup';
import { HttpError, readJson, send, str } from './http';
import { charRow, log, mayTouch, requireAdmin, requireFeature, type Admin } from './admin';
import { hashPassword } from './auth';
import {
  ADMIN_NO_RIGHTS, BAN_DURATIONS, BAN_FOREVER, BAN_REASON_MAX, BROADCAST_EVERY_MS, BROADCAST_MAX, OWNER_ROLE,
  type AdminAccountDetail, type AdminAccountRow, type AdminAccountsResponse, type AdminCharDetail, type AdminFeature,
} from '../src/shared/admin';
import { banMessage } from '../src/shared/api';
import { VIP_DAYS_MAX, vipExtend, vipLeftText } from '../src/shared/vip';
import { ADMIN_CRYSTAL_MAX, HISTORY_PAGE, type AdminStats, type StatsPoint, type StatsRange } from '../src/shared/admin';
import { SESSION_PAGE_SIZES, SESSION_SEARCH_MAX, SESSION_SORTS, type SessionPage, type SessionQuery, type SessionSort } from '../src/shared/admin';
import { layOutBag } from '../src/shared/sim/Player';
import type { AdminShutdownText } from '../src/shared/admin';
import { checkShutdownText, DEFAULT_SHUTDOWN_TEXT, type ShutdownMode } from '../src/shared/net/protocol';
import { SHUTDOWN_TEXT_KEY } from './db';
import { checkDirectHost } from './direct';
import { DIRECT_WS_IP_MAX_RANGE } from '../src/shared/admin';
import { checkOrbLook, DEFAULT_ORB_LOOK, orbLookChanges, ORB_LOOK_RANGES, ORB_PALETTE_IDS, ORB_SHAPE_IDS, sameOrbLook } from '../src/shared/orbLook';
import type { AdminAnimLook, AdminCardTune, AdminCosLook, AdminCosShop, AdminOrbItems, AdminOrbLook } from '../src/shared/admin';
import { animTuningChanges, checkAnimTuning, sameAnimTuning } from '../src/shared/animTuning';
import { applyCardTuning, cardTuningChanges, checkCardTuning, sameCardTuning } from '../src/shared/cardTuning';
import { cardName } from '../src/shared/data/cards';
import { checkCosTuning, cosTuningChanges, pasteCosTuning, sameCosTuning } from '../src/shared/cosTuning';
import { checkCosShop, cosHiddenIds, cosShopChanges, sameCosShop } from '../src/shared/cosShop';
import { checkOrbItems, checkOrbName, orbItemId, orbItemsChanges, ORB_ITEM_MAX, type OrbItems } from '../src/shared/orbItems';
import { COS_SLOT_NAME, cosById } from '../src/shared/data/cosmetics';
import { balanceChanges, checkBalance, currentBalance, currentBalanceTuning, sameBalance, withHudLayout, withItemStatMult, withMenuLayout, withStatT1, type BalanceTuning } from '../src/shared/balance';
import { STAT_T1_SETTING, statT1Key, upgradeSavedItems } from './itemRewrite';
import { takeMobPart } from '../src/shared/mobPart';
import { checkMenuLayoutTuning, freeBtnDomId } from '../src/shared/menuLayout';
import { checkHudLayoutTuning, HOSHI_FRAME_PARTS, HUD_DEVICES, hudLayoutChanges, isFreeBtnPart, mergeHudLayout, withHoshiFrames, type HudLayoutTuning } from '../src/shared/hudLayout';
import type { AdminBalance, AdminHudLayout, AdminMenuLayout } from '../src/shared/admin';
import { BONUS_DEFAULT, bonusItems, DAILY_BONUS_DAYS, DAILY_DEFAULT } from '../src/shared/daily';
import { STONE_NAME } from '../src/shared/data/stones';
import { boxChanges, boxConfig, boxOrbs, cleanBoxOverrides, type AdminBox } from '../src/shared/mysteryBox';
import { albumBonus } from '../src/shared/cardAlbum';

/** The /admin mystery box tab's data. */
const boxState = (db: Db): AdminBox => ({
  overrides: db.boxOverrides(),
  orbs: boxOrbs().map((id) => ({ id, name: cosById(id)?.name ?? id })),
});

const MODE_NAME: Record<ShutdownMode, string> = { restart: 'ข้อความรีสตาร์ท', shutdown: 'ข้อความปิด server' };
const orbLookState = (db: Db, canEdit: boolean): AdminOrbLook => ({
  look: db.orbLook(), defaults: { ...DEFAULT_ORB_LOOK }, canEdit,
  palettes: [...ORB_PALETTE_IDS], shapes: [...ORB_SHAPE_IDS], ranges: ORB_LOOK_RANGES,
});
const cosLookState = (db: Db, canEdit: boolean): AdminCosLook => ({ tuning: db.cosTuning(), canEdit });
const cosShopState = (db: Db, a: Admin): AdminCosShop => {
  const orbs = db.orbItems();
  return {
    shop: db.cosShop(), tuning: db.cosTuning(), canEdit: a.features.includes('cosManageEdit'), canPaste: a.features.includes('cosLook'),
    orbs, orbOwners: Object.fromEntries(orbs.items.map((i) => [i.id, db.cosmeticOwners(i.id)])),
  };
};
const orbItemsState = (db: Db, a: Admin, added?: string): AdminOrbItems => ({
  orbs: db.orbItems(), canAdd: a.features.includes('orbShopAdd'), canEdit: a.features.includes('cosManageEdit'), ...(added ? { added } : {}),
});
const cardTuneState = (db: Db, canEdit: boolean): AdminCardTune => ({ tuning: db.cardTuning(), canEdit });
const shutdownTextState = (db: Db): AdminShutdownText => ({ texts: db.shutdownTexts(), defaults: { ...DEFAULT_SHUTDOWN_TEXT } });

const NO_RIGHTS = ADMIN_NO_RIGHTS;

/** The play-session table's query string, every value checked (400 on anything odd). */
function sessionQuery(p: URLSearchParams): SessionQuery {
  const bad = (what: string): never => {
    throw new HttpError(400, `ค่า ${what} ไม่ถูกต้อง`);
  };
  /** A whole number written plainly (no signs, decimals or exponents), or undefined when absent/empty. */
  const int = (name: string, max: number): number | undefined => {
    const v = p.get(name);
    if (v === null || v === '') return undefined;
    if (!/^\d{1,16}$/.test(v)) return bad(name);
    const n = Number(v);
    return Number.isSafeInteger(n) && n <= max ? n : bad(name);
  };
  const sort = p.get('sort') ?? 'joined';
  if (!(SESSION_SORTS as readonly string[]).includes(sort)) bad('sort');
  const dir = p.get('dir') ?? 'desc';
  if (dir !== 'asc' && dir !== 'desc') bad('dir');
  const page = int('page', 1e7) ?? 1;
  if (page < 1) bad('page');
  const size = int('size', 1000) ?? SESSION_PAGE_SIZES[0];
  if (!(SESSION_PAGE_SIZES as readonly number[]).includes(size)) bad('size');
  const q = (p.get('q') ?? '').trim();
  if (q.length > SESSION_SEARCH_MAX) throw new HttpError(400, `คำค้นหายาวเกิน ${SESSION_SEARCH_MAX} ตัวอักษร`);
  const maxTime = Date.now() + 2 * 864e5;
  const from = int('from', maxTime);
  const to = int('to', maxTime);
  if (from !== undefined && to !== undefined && from >= to) throw new HttpError(400, 'วันที่เริ่มต้องอยู่ก่อนวันที่สิ้นสุด');
  const accountId = int('account', 1e12);
  if (accountId === 0) bad('account');
  return { sort: sort as SessionSort, desc: dir === 'desc', page, size, q, from, to, accountId };
}
/** When each admin last sent an announcement (rate limit). */
const lastBroadcast = new Map<number, number>();
/** Letters that can't be mixed up when read aloud or typed from a phone. */
const TEMP_PW_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
const TEMP_PW_LEN = 10;


/** Strips control characters and trims. */
const clean = (v: unknown, max: number): string => str(v).replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, max + 1);

function accountRows(db: Db, world: GameWorld): AdminAccountRow[] {
  const online = new Set(world.onlineAccounts());
  const now = Date.now();
  const google = new Map(db.googleLinks().map((l) => [l.accountId, l.email]));
  const withPassword = db.passwordAccounts();
  return db.adminAccounts().map((a) => {
    const chars = a.chars.map((c) => {
      const live = world.livePlayer(c.id);
      return live ? { ...c, level: live.level, gold: live.gold } : c;
    });
    const stash = world.liveStash(a.id);
    const stashGold = stash ? stash.gold : a.stashGold;
    const banned = a.banUntil !== null && a.banUntil > now;
    return {
      accountId: a.id,
      username: a.guest ? 'Guest' : a.username,
      guest: a.guest,
      role: db.isRole(a.role) ? a.role : null,
      createdAt: a.createdAt,
      lastOnline: a.lastOnline,
      online: online.has(a.id),
      characters: chars.length,
      names: chars.map((c) => c.name),
      maxLevel: chars.reduce((m, c) => Math.max(m, c.level), 0),
      totalGold: chars.reduce((s, c) => s + c.gold, 0) + stashGold,
      stashSize: stash ? stash.size : a.stashSize,
      bannedUntil: banned ? a.banUntil : null,
      google: google.get(a.id) ?? null,
      password: withPassword.has(a.id),
      banReason: banned ? a.banReason : null,
    };
  });
}

function accountRow(db: Db, world: GameWorld, id: number): AdminAccountRow {
  const row = accountRows(db, world).find((r) => r.accountId === id);
  if (!row) throw new HttpError(404, 'ไม่พบบัญชีนี้');
  return row;
}

/** What has to be typed to confirm deleting: the username, or for a guest its character's name. */
const confirmName = (row: AdminAccountRow): string => (row.guest ? (row.names[0] ?? 'Guest') : row.username);

/** Who an account-level action names in the log. */
const who = (row: AdminAccountRow): string => `${row.guest ? `Guest ${row.names[0] ?? ''}`.trim() : row.username} (#${row.accountId})`;

/** Owners can't be banned or reset by anyone but themselves; other staff only with `staffTarget`. */
function guardTarget(db: Db, a: Admin, row: AdminAccountRow, what: string): void {
  if (row.role === OWNER_ROLE && row.accountId !== a.acc.id) throw new HttpError(400, `${what} owner ไม่ได้`);
  if (mayTouch(db, a, row.accountId) !== 'ok') throw new HttpError(403, NO_RIGHTS);
}

/** Handles the owner-tool routes; returns false for any other path. */
export async function ownerToolsApi(
  req: IncomingMessage, res: ServerResponse, path: string, method: string, url: URL, db: Db, world: GameWorld, backups: Backups,
): Promise<boolean> {
  // ---------------------------------------------------------- every account
  if (method === 'GET' && path === '/api/admin/accounts') {
    requireFeature(req, db, 'users');
    const rows = accountRows(db, world);
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const body: AdminAccountsResponse = {
      summary: {
        accounts: rows.filter((r) => !r.guest).length,
        guests: rows.filter((r) => r.guest).length,
        characters: rows.reduce((s, r) => s + r.characters, 0),
        signupsToday: rows.filter((r) => !r.guest && r.createdAt >= midnight.getTime()).length,
      },
      rows,
    };
    send(res, 200, body);
    return true;
  }

  const acc = /^\/api\/admin\/accounts\/(\d{1,12})(?:\/(password|ban|unban|cosmetics|crystals|vip))?$/.exec(path);
  if (acc) {
    const id = Number(acc[1]);
    const action = acc[2];

    if (method === 'GET' && !action) {
      requireFeature(req, db, 'users');
      const row = accountRow(db, world, id);
      const name = db.accountName(id);
      const characters: AdminCharDetail[] = db.characterSaves(id).map((c) => {
        const live = world.livePlayer(c.id);
        const data = live ? live.toData() : c.data;
        const base = charRow({ id: c.id, accountId: id, username: name?.username ?? '', guest: row.guest, name: data.name, data }, live);
        // An offline save not laid out in tabs yet is shown as it will be (nothing is written here).
        const shown = live ? data : structuredClone(data);
        const bagSlots = layOutBag(shown);
        return { ...base, equipment: data.equipment, bag: shown.bag, bagSlots };
      });
      const stash = world.liveStash(id) ?? db.savedStash(id);
      const body: AdminAccountDetail = {
        account: row, characters, stash: row.guest || !stash ? null : stash, cosmetics: row.guest ? null : db.cosmeticsOwned(id), crystals: row.guest ? null : db.crystals(id), crystalsBound: row.guest ? null : db.crystalsBound(id), vipUntil: row.guest ? null : db.vipUntil(id), cosHidden: cosHiddenIds(db.cosShop()), orbItems: db.orbItems().items,
        album: row.guest ? null : (() => {
          const cards = db.loadAlbum(id);
          return { cards, bonus: albumBonus(cards) };
        })(),
      };
      send(res, 200, body);
      return true;
    }

    if (method === 'POST' && action === 'cosmetics') {
      const a = requireFeature(req, db, 'cosmetics');
      const row = accountRow(db, world, id);
      if (row.guest) throw new HttpError(400, 'Guest รับ Cosmetics ไม่ได้');
      const body = await readJson(req);
      const c = cosById(body.id);
      if (!c) throw new HttpError(400, 'ไม่พบ Cosmetics ชิ้นนี้');
      const give = body.give === true;
      const done = give ? db.grantCosmetic(id, c.id, a.acc.username) : db.revokeCosmetic(id, c.id);
      let mailNote = '';
      if (!done) throw new HttpError(400, give ? 'บัญชีนี้มีชิ้นนี้อยู่แล้ว' : 'บัญชีนี้ไม่มีชิ้นนี้');
      world.cosmeticsChanged(id);
      if (give) {
        const r = world.mail.send({ id: a.acc.id, name: a.acc.username }, {
          target: { kind: 'account', username: row.username },
          title: `ได้รับ Cosmetics: ${c.name}`,
          body: `คุณได้รับ ${COS_SLOT_NAME[c.slot]} "${c.name}" แล้ว เปิดกระเป๋า แท็บ แฟชั่น เพื่อสวมใส่ ทุกตัวละครในบัญชีใช้ได้`,
          attach: undefined,
        });
        if (typeof r === 'string') mailNote = ` (ส่งจดหมายแจ้งไม่ได้: ${r})`;
        else world.mailArrived();
      }
      log(db, a, give ? 'cosmetic-give' : 'cosmetic-take', `${row.username} (#${id})`, `${COS_SLOT_NAME[c.slot]}: ${c.name}`);
      send(res, 200, { msg: give ? `ให้ ${c.name} แก่ ${row.username} แล้ว${mailNote}` : `ยึด ${c.name} คืนจาก ${row.username} แล้ว` });
      return true;
    }

    if (method === 'POST' && action === 'vip') {
      // { days: N } adds N days (from now, or from the end if it still runs); { remove: true } ends it now.
      const a = requireFeature(req, db, 'vipGrant');
      const row = accountRow(db, world, id);
      if (row.guest) throw new HttpError(400, 'Guest เป็น VIP ไม่ได้');
      const body = await readJson(req);
      const now = Date.now();
      const before = db.vipUntil(id);
      if (body.remove === true) {
        if (before <= now) throw new HttpError(400, 'บัญชีนี้ไม่ได้เป็น VIP อยู่');
        db.setVipUntil(id, 0);
        world.vipChanged(id);
        log(db, a, 'vip-remove', `${row.username} (#${id})`, `เหลือ ${vipLeftText(before, now)}`);
        send(res, 200, { msg: `ถอด VIP ของ ${row.username} แล้ว` });
        return true;
      }
      const days = body.days;
      if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > VIP_DAYS_MAX) {
        throw new HttpError(400, `จำนวนวันต้องเป็นเลขเต็ม 1–${VIP_DAYS_MAX}`);
      }
      const until = vipExtend(before, days, now);
      db.setVipUntil(id, until);
      world.vipChanged(id);
      log(db, a, 'vip-give', `${row.username} (#${id})`, `+${days} วัน → เหลือ ${vipLeftText(until, now)}`);
      send(res, 200, { msg: `ให้ VIP ${days} วันแก่ ${row.username} (เหลือ ${vipLeftText(until, now)})` });
      return true;
    }

    if (method === 'POST' && action === 'crystals') {
      const a = requireFeature(req, db, 'crystalGrant');
      const row = accountRow(db, world, id);
      if (row.guest) throw new HttpError(400, 'Guest ไม่มีคริสตัลมิติ');
      const body = await readJson(req);
      const delta = body.delta;
      if (typeof delta !== 'number' || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > ADMIN_CRYSTAL_MAX) {
        throw new HttpError(400, `จำนวนคริสตัลต้องเป็นเลขเต็ม ไม่ใช่ 0 และไม่เกิน ${ADMIN_CRYSTAL_MAX.toLocaleString()}`);
      }
      // Which pool (docs/systems/crystal-economy.md): bound unless the staff ask for sellable ones.
      const pool = body.pool ?? 'bound';
      if (pool !== 'bound' && pool !== 'sell') throw new HttpError(400, 'กองคริสตัลไม่ถูกต้อง');
      const poolName = pool === 'sell' ? 'ขายได้' : 'ผูกบัญชี';
      const before = pool === 'sell' ? db.crystals(id) : db.crystalsBound(id);
      const after = pool === 'sell' ? db.crystalsAdd(id, delta) : db.crystalsBoundAdd(id, delta);
      if (after === null) throw new HttpError(400, `คริสตัล${poolName}ไม่พอที่จะลด (มี ${before.toLocaleString()})`);
      world.crystalsChanged(id);
      log(db, a, delta > 0 ? 'crystal-give' : 'crystal-take', `${row.username} (#${id})`, `กอง${poolName} ${before} → ${after} (${delta > 0 ? '+' : ''}${delta})`);
      send(res, 200, { msg: `${delta > 0 ? 'ให้' : 'ลด'}คริสตัลมิติ${poolName} ${Math.abs(delta).toLocaleString()} แก่ ${row.username} (กองนี้เหลือ ${after.toLocaleString()})` });
      return true;
    }

    if (method === 'POST' && action === 'password') {
      const a = requireFeature(req, db, 'resetPassword');
      const row = accountRow(db, world, id);
      if (row.guest) throw new HttpError(400, 'Guest ไม่มีรหัสผ่าน');
      guardTarget(db, a, row, 'ตั้งรหัสผ่านให้');
      let pw = '';
      for (let i = 0; i < TEMP_PW_LEN; i++) pw += TEMP_PW_CHARS[randomInt(TEMP_PW_CHARS.length)];
      db.setPassword(id, await hashPassword(pw));
      world.kickAccount(id, 'รหัสผ่านถูกเปลี่ยนโดยผู้ดูแล — เข้าสู่ระบบใหม่ด้วยรหัสชั่วคราว');
      // The password itself is never logged.
      log(db, a, 'password', who(row), 'ตั้งรหัสผ่านชั่วคราว');
      send(res, 200, { password: pw, msg: `ตั้งรหัสชั่วคราวให้ ${row.username} แล้ว — แสดงครั้งเดียว` });
      return true;
    }

    if (method === 'POST' && action === 'ban') {
      const a = requireFeature(req, db, 'ban');
      const row = accountRow(db, world, id);
      if (id === a.acc.id) throw new HttpError(400, 'แบนตัวเองไม่ได้');
      guardTarget(db, a, row, 'แบน');
      const body = await readJson(req);
      const dur = BAN_DURATIONS.find((d) => d.id === body.duration);
      if (!dur) throw new HttpError(400, 'เลือกระยะเวลาแบน');
      const reason = clean(body.reason, BAN_REASON_MAX);
      if (!reason) throw new HttpError(400, 'ใส่เหตุผลด้วย');
      if (reason.length > BAN_REASON_MAX) throw new HttpError(400, `เหตุผลยาวได้ไม่เกิน ${BAN_REASON_MAX} ตัว`);
      const until = dur.ms === null ? BAN_FOREVER : Date.now() + dur.ms;
      db.setBan(id, until, reason);
      world.kickAccount(id, banMessage(until, reason));
      log(db, a, 'ban', who(row), `${dur.label}: ${reason}`);
      send(res, 200, { msg: `แบน ${row.username} ${dur.label} แล้ว`, account: accountRow(db, world, id) });
      return true;
    }

    if (method === 'POST' && action === 'unban') {
      const a = requireFeature(req, db, 'ban');
      const row = accountRow(db, world, id);
      guardTarget(db, a, row, 'ปลดแบน');
      if (!row.bannedUntil) throw new HttpError(400, 'บัญชีนี้ไม่ได้ถูกแบน');
      db.setBan(id, null, null);
      log(db, a, 'unban', who(row), `ปลดแบน (เดิม: ${row.banReason ?? ''})`);
      send(res, 200, { msg: `ปลดแบน ${row.username} แล้ว`, account: accountRow(db, world, id) });
      return true;
    }

    if (method === 'DELETE' && !action) {
      // Never a GM, whatever FEATURE_ROLES says.
      const a = requireAdmin(req, db, 'owner');
      const row = accountRow(db, world, id);
      if (row.role === 'owner') throw new HttpError(400, 'ลบบัญชี owner ไม่ได้');
      const body = await readJson(req);
      if (str(body.confirm).trim().toLowerCase() !== confirmName(row).toLowerCase()) {
        throw new HttpError(400, `พิมพ์ "${confirmName(row)}" ให้ตรงเพื่อยืนยัน`);
      }
      world.kickAccount(id, 'บัญชีนี้ถูกลบโดยผู้ดูแล');
      const backup = backups.make('before-delete');
      db.deleteAccount(id);
      log(db, a, 'delete-account', who(row), `ตัวละคร ${row.names.join(', ') || '-'} · สำรองไว้ที่ ${backup.name}`);
      send(res, 200, { msg: `ลบบัญชี ${row.username} แล้ว (สำรองไว้ก่อนลบ: ${backup.name})`, backup });
      return true;
    }
  }

  const ch = /^\/api\/admin\/characters\/(\d{1,12})$/.exec(path);
  if (method === 'DELETE' && ch) {
    const a = requireAdmin(req, db, 'owner');
    const c = db.adminCharacter(Number(ch[1]));
    if (!c) throw new HttpError(404, 'ไม่พบตัวละครนี้');
    const body = await readJson(req);
    if (str(body.confirm).trim().toLowerCase() !== c.name.toLowerCase()) throw new HttpError(400, `พิมพ์ "${c.name}" ให้ตรงเพื่อยืนยัน`);
    world.kickCharacter(c.id, 'ตัวละครนี้ถูกลบโดยผู้ดูแล');
    const backup = backups.make('before-delete');
    db.deleteCharacterById(c.id);
    world.tutCharacterGone(c.accountId, c.name);
    log(db, a, 'delete-character', `${c.name} (${c.guest ? 'Guest' : c.username}, #${c.id})`, `Lv.${c.data.level} · สำรองไว้ที่ ${backup.name}`);
    send(res, 200, { msg: `ลบตัวละคร ${c.name} แล้ว (สำรองไว้ก่อนลบ: ${backup.name})`, backup });
    return true;
  }

  // ---------------------------------------------------------- broadcast
  if (method === 'POST' && path === '/api/admin/broadcast') {
    const a = requireFeature(req, db, 'broadcast');
    const body = await readJson(req);
    // Shown with textContent in the game (never as HTML); control characters are stripped here.
    const text = clean(body.text, BROADCAST_MAX);
    if (!text) throw new HttpError(400, 'พิมพ์ข้อความก่อน');
    if (text.length > BROADCAST_MAX) throw new HttpError(400, `ข้อความยาวได้ไม่เกิน ${BROADCAST_MAX} ตัว`);
    let to: { charId: number; name: string } | undefined;
    if (body.to !== undefined && body.to !== null) {
      const charId = Number(body.to);
      const live = Number.isSafeInteger(charId) ? world.livePlayer(charId) : undefined;
      if (!live) throw new HttpError(400, 'ผู้เล่นคนนี้ไม่ได้ออนไลน์แล้ว');
      to = { charId, name: live.name };
    }
    const now = Date.now();
    const last = lastBroadcast.get(a.acc.id) ?? 0;
    if (now - last < BROADCAST_EVERY_MS) {
      throw new HttpError(429, `ส่งได้ทุก ${BROADCAST_EVERY_MS / 1000} วินาที — รออีก ${Math.ceil((BROADCAST_EVERY_MS - (now - last)) / 1000)} วินาที`);
    }
    lastBroadcast.set(a.acc.id, now);
    const from = `${db.roleName(a.role)} ${a.acc.username}`;
    const n = world.broadcast(text, from, to?.charId);
    log(db, a, 'broadcast', to ? `${to.name} (#${to.charId})` : 'ทุกคน', text);
    send(res, 200, { msg: to ? `ส่งข้อความถึง ${to.name} แล้ว` : `ส่งประกาศถึงผู้เล่น ${n} คนแล้ว` });
    return true;
  }

  // ---------------------------------------------------------- enhancement orb look (server-wide)
  if (method === 'GET' && path === '/api/admin/orb-look') {
    const a = requireFeature(req, db, 'orbPreview');
    send(res, 200, orbLookState(db, a.features.includes('orbLook')));
    return true;
  }

  if (method === 'POST' && path === '/api/admin/orb-look') {
    const a = requireFeature(req, db, 'orbLook');
    const body = await readJson(req);
    // `reset: true` = back to the default look; otherwise `look` is the whole new look.
    const c = body.reset === true ? { look: { ...DEFAULT_ORB_LOOK } } : checkOrbLook(body.look);
    if (!c.look) throw new HttpError(400, c.error);
    const before = db.orbLook();
    if (!sameOrbLook(before, c.look)) {
      db.setOrbLook(c.look);
      log(db, a, 'orb-look', 'ลูกแก้วตีบวก ค่าเริ่มต้นทั้งเซิร์ฟ', (body.reset === true ? 'คืนค่าเริ่มต้น: ' : '') + orbLookChanges(before, c.look));
      world.orbLookChanged(c.look);
    }
    send(res, 200, orbLookState(db, true));
    return true;
  }

  // ---------------------------------------------------------- cosmetic tuning (server-wide)
  if (method === 'GET' && path === '/api/admin/cos-look') {
    const a = requireFeature(req, db, 'cosPreview');
    send(res, 200, cosLookState(db, a.features.includes('cosLook')));
    return true;
  }

  if (method === 'POST' && path === '/api/admin/cos-look') {
    const a = requireFeature(req, db, 'cosLook');
    const body = await readJson(req);
    const before = db.cosTuning();
    // `reset: true` = every cosmetic back to the code defaults; `paste` = text copied from the bench put on top
    // of what is saved (only the pieces it names, or those of them in `only`; the "จัดการของแต่งตัว" tab);
    // otherwise `tuning` is the whole new set of changes.
    let c: { tuning?: typeof before; error?: string };
    let what = '';
    if (body.reset === true) {
      c = { tuning: {} };
      what = 'คืนค่าเริ่มต้น: ';
    } else if (body.paste !== undefined) {
      // The preview was worked out on `base`; if someone saved in between, its before → after is wrong.
      if (body.base !== undefined && !sameCosTuning(checkCosTuning(body.base, false).tuning ?? {}, before)) {
        throw new HttpError(409, 'ค่าของเซิร์ฟเปลี่ยนไปแล้วหลังโหลดหน้านี้ กดดูตัวอย่างใหม่อีกครั้ง');
      }
      const only = Array.isArray(body.only) ? body.only.filter((x: unknown): x is string => typeof x === 'string') : undefined;
      c = pasteCosTuning(before, body.paste, only);
      what = 'วางค่า: ';
    } else {
      c = checkCosTuning(body.tuning, true);
    }
    if (!c.tuning) throw new HttpError(400, c.error ?? 'ค่าของแต่งตัวไม่ถูกต้อง');
    if (!sameCosTuning(before, c.tuning)) {
      db.setCosTuning(c.tuning);
      const changes = cosTuningChanges(before, c.tuning);
      log(db, a, 'cos-look', 'ของแต่งตัว ค่าเริ่มต้นทั้งเซิร์ฟ', what + (changes.length > 1500 ? changes.slice(0, 1500) + '…' : changes));
      world.cosTuningChanged(c.tuning);
    }
    send(res, 200, cosLookState(db, true));
    return true;
  }

  // ---------------------------------------------------------- per-facing animation fixes (server-wide, animTuning.ts)
  if (method === 'GET' && path === '/api/admin/anim-look') {
    const a = requireFeature(req, db, 'animPreview');
    send(res, 200, { tuning: db.animTuning(), canEdit: a.features.includes('animTune') } satisfies AdminAnimLook);
    return true;
  }

  if (method === 'POST' && path === '/api/admin/anim-look') {
    const a = requireFeature(req, db, 'animTune');
    const body = await readJson(req);
    const before = db.animTuning();
    const c = body.reset === true ? { tuning: {} } : checkAnimTuning(body.tuning, true);
    if (!c.tuning) throw new HttpError(400, c.error ?? 'ค่าท่าตัวละครไม่ถูกต้อง');
    if (!sameAnimTuning(before, c.tuning)) {
      db.setAnimTuning(c.tuning);
      const changes = (body.reset === true ? 'คืนค่าเริ่มต้น: ' : '') + animTuningChanges(before, c.tuning);
      log(db, a, 'anim-look', 'ท่าตัวละคร ค่าทั้งเซิร์ฟ', changes.length > 1500 ? changes.slice(0, 1500) + '…' : changes);
      world.animTuningChanged(c.tuning);
    }
    send(res, 200, { tuning: db.animTuning(), canEdit: true } satisfies AdminAnimLook);
    return true;
  }

  // ---------------------------------------------------------- cosmetic shop settings: hidden / diamond price
  if (method === 'GET' && path === '/api/admin/cos-shop') {
    const a = requireFeature(req, db, 'cosManage');
    send(res, 200, cosShopState(db, a));
    return true;
  }

  if (method === 'POST' && path === '/api/admin/cos-shop') {
    const a = requireFeature(req, db, 'cosManageEdit');
    const body = await readJson(req);
    // `shop` is the whole new set (only what differs from the code: shown, no price).
    const c = checkCosShop(body.shop, true);
    if (!c.shop) throw new HttpError(400, c.error);
    const before = db.cosShop();
    // `base` = the set the tab was showing. If it changed since (someone saved, or an orb look was added
    // hidden), saving the whole set would undo that.
    if (body.base !== undefined && !sameCosShop(checkCosShop(body.base, false).shop ?? {}, before)) {
      throw new HttpError(409, 'ค่าของเซิร์ฟเปลี่ยนไปแล้วหลังโหลดหน้านี้ กดโหลดค่าของเซิร์ฟใหม่ก่อน');
    }
    if (!sameCosShop(before, c.shop)) {
      db.setCosShop(c.shop);
      const changes = cosShopChanges(before, c.shop);
      log(db, a, 'cos-shop', 'ของแต่งตัว ซ่อน/ราคา', changes.length > 1500 ? changes.slice(0, 1500) + '…' : changes);
      const hidden = cosHiddenIds(c.shop);
      if (hidden.join() !== cosHiddenIds(before).join()) world.cosHiddenChanged(hidden);
      // Prices and hiding decide what the cash shop sells.
      world.cashShopChanged();
    }
    send(res, 200, cosShopState(db, a));
    return true;
  }

  // ---------------------------------------------------------- orb looks in the shop (src/shared/orbItems.ts)
  if (method === 'GET' && path === '/api/admin/orb-items') {
    const a = requireFeature(req, db, 'orbPreview');
    send(res, 200, orbItemsState(db, a));
    return true;
  }

  if (method === 'POST' && path === '/api/admin/orb-items') {
    const body = await readJson(req);
    const before = db.orbItems();
    // Saves (which also puts them in the cosmetic list), then `then` (before players hear of it), then tells everyone.
    const saveOrbs = (a: Admin, after: OrbItems, then?: () => void): void => {
      const c = checkOrbItems(after, true);
      if (!c.items) throw new HttpError(400, c.error);
      db.setOrbItems(c.items);
      then?.();
      const changes = orbItemsChanges(before, c.items);
      log(db, a, 'orb-items', 'ลูกแก้วตีบวกในร้านค้า', changes.length > 1500 ? changes.slice(0, 1500) + '…' : changes);
      world.orbItemsChanged();
      world.cashShopChanged();
    };
    // Changes the hidden / price entry of one piece (the shop settings are a separate setting).
    const setShop = (id: string, entry: { hidden?: true } | null): void => {
      const shop = db.cosShop();
      const next = { ...shop };
      if (entry) next[id] = entry;
      else delete next[id];
      const c = checkCosShop(next, false).shop ?? {};
      if (sameCosShop(shop, c)) return;
      db.setCosShop(c);
      const hidden = cosHiddenIds(c);
      if (hidden.join() !== cosHiddenIds(shop).join()) world.cosHiddenChanged(hidden);
      world.cashShopChanged();
    };

    if (body.add !== undefined) {
      // "เพิ่มในร้านค้า": a new piece with the look on the bench, hidden and with no price until set in the shop tab.
      const a = requireFeature(req, db, 'orbShopAdd');
      const add = body.add as { name?: unknown; look?: unknown };
      const name = checkOrbName(add?.name);
      if (!name.name) throw new HttpError(400, name.error ?? 'ชื่อไม่ถูกต้อง');
      const look = checkOrbLook(add?.look);
      if (!look.look) throw new HttpError(400, look.error);
      if (before.items.length >= ORB_ITEM_MAX) throw new HttpError(400, `ลูกแก้วในร้านค้ามีได้ไม่เกิน ${ORB_ITEM_MAX} ชิ้น`);
      const id = orbItemId(before.next);
      // Hidden before players get the new list, so it is never shown for a moment.
      saveOrbs(a, { next: before.next + 1, items: [...before.items, { id, n: before.next, name: name.name, look: look.look }] }, () => setShop(id, { hidden: true }));
      send(res, 200, orbItemsState(db, a, id));
      return true;
    }

    const a = requireFeature(req, db, 'cosManageEdit');
    if (typeof body.remove === 'string') {
      const it = before.items.find((i) => i.id === body.remove);
      if (!it) throw new HttpError(404, 'ไม่มีลูกแก้วชิ้นนี้แล้ว');
      const owners = db.cosmeticOwners(it.id);
      if (owners > 0) throw new HttpError(409, `ลบไม่ได้: มี ${owners} บัญชีที่มีชิ้นนี้ (เอาออกจากบัญชีก่อน หรือซ่อนไว้แทน)`);
      saveOrbs(a, { next: before.next, items: before.items.filter((i) => i.id !== it.id) }, () => setShop(it.id, null));
      send(res, 200, orbItemsState(db, a));
      return true;
    }

    // `edit` = id → { name?, look? } for some pieces; `base` = the list the page was showing.
    if (!body.edit || typeof body.edit !== 'object' || Array.isArray(body.edit)) throw new HttpError(400, 'ไม่มีอะไรให้บันทึก');
    if (body.base !== undefined && JSON.stringify(checkOrbItems(body.base, false).items) !== JSON.stringify(before)) {
      throw new HttpError(409, 'ลูกแก้วในร้านค้าเปลี่ยนไปแล้วหลังโหลดหน้านี้ กดโหลดค่าของเซิร์ฟใหม่ก่อน');
    }
    const items = before.items.map((i) => ({ ...i }));
    for (const [id, ch] of Object.entries(body.edit as Record<string, unknown>)) {
      const it = items.find((i) => i.id === id);
      if (!it) throw new HttpError(404, `ไม่มีลูกแก้ว "${id.slice(0, 20)}"`);
      if (!ch || typeof ch !== 'object') throw new HttpError(400, `ค่าของ ${id} ไม่ถูกต้อง`);
      const { name, look, ...extra } = ch as { name?: unknown; look?: unknown };
      if (Object.keys(extra).length) throw new HttpError(400, `ไม่รู้จักค่า "${Object.keys(extra)[0].slice(0, 20)}"`);
      if (name !== undefined) {
        const n = checkOrbName(name);
        if (!n.name) throw new HttpError(400, `${id}: ${n.error}`);
        it.name = n.name;
      }
      if (look !== undefined) {
        const l = checkOrbLook(look);
        if (!l.look) throw new HttpError(400, `${id}: ${l.error}`);
        it.look = l.look;
      }
    }
    const after = { next: before.next, items };
    if (JSON.stringify(after) !== JSON.stringify(before)) saveOrbs(a, after);
    send(res, 200, orbItemsState(db, a));
    return true;
  }

  // ---------------------------------------------------------- card tuning (server-wide)
  if (method === 'GET' && path === '/api/admin/card-tune') {
    const a = requireFeature(req, db, 'cardView');
    send(res, 200, cardTuneState(db, a.features.includes('cardTune')));
    return true;
  }

  if (method === 'POST' && path === '/api/admin/card-tune') {
    const a = requireFeature(req, db, 'cardTune');
    const body = await readJson(req);
    // `reset: true` = everything back to the code defaults; otherwise `tuning` is the whole new set of values.
    const c = body.reset === true ? { tuning: {} } : checkCardTuning(body.tuning, true);
    if (!c.tuning) throw new HttpError(400, c.error);
    const before = db.cardTuning();
    if (!sameCardTuning(before, c.tuning)) {
      db.setCardTuning(c.tuning);
      applyCardTuning(c.tuning);
      world.cardTuningChanged(c.tuning);
      const changes = cardTuningChanges(before, c.tuning, cardName);
      log(db, a, 'card-tune', 'ค่าการ์ดทั้งเซิร์ฟ', (body.reset === true ? 'คืนค่าเริ่มต้น: ' : '') + (changes.length > 1500 ? changes.slice(0, 1500) + '…' : changes));
    }
    send(res, 200, cardTuneState(db, true));
    return true;
  }

  // ---------------------------------------------------------- daily login rewards (server/daily.ts)
  if (method === 'GET' && path === '/api/admin/daily') {
    requireFeature(req, db, 'daily');
    send(res, 200, { defaults: DAILY_DEFAULT, overrides: world.daily.overrides(), bonus: world.daily.bonusConfig(), bonusDefault: BONUS_DEFAULT });
    return true;
  }

  if (method === 'POST' && path === '/api/admin/daily-bonus') {
    const a = requireFeature(req, db, 'daily');
    const body = await readJson(req);
    const before = world.daily.bonusConfig();
    const c = world.daily.setBonus(body.bonus);
    if (typeof c === 'string') throw new HttpError(400, c);
    if (JSON.stringify(before) !== JSON.stringify(c)) {
      const tiers = c.tiers.map((t, i) => `${DAILY_BONUS_DAYS[i]} วัน: ${bonusItems(t).map((r) => `${STONE_NAME[r.stone]} ×${r.count}`).join(' + ') || 'ปิด'}`);
      log(db, a, 'daily', 'โบนัสล็อกอินสะสม', `${c.on ? 'เปิด' : 'ปิดทั้งหมด'} · ${tiers.join(', ')}`);
    }
    send(res, 200, { bonus: c });
    return true;
  }

  if (method === 'POST' && path === '/api/admin/daily') {
    const a = requireFeature(req, db, 'daily');
    const body = await readJson(req);
    const before = world.daily.overrides();
    const o = world.daily.setOverrides(body.overrides);
    if (typeof o === 'string') throw new HttpError(400, o);
    const changed = Array.from({ length: 31 }, (_, i) => i + 1).filter((d) => JSON.stringify(before[d]) !== JSON.stringify(o[d]));
    if (changed.length) {
      log(db, a, 'daily', 'ล็อกอินรายวัน', changed.map((d) => { const r = o[d] ?? DAILY_DEFAULT[d - 1]; return `วันที่ ${d}: ${STONE_NAME[r.stone]} ×${r.count}`; }).join(', '));
    }
    send(res, 200, { defaults: DAILY_DEFAULT, overrides: o, bonus: world.daily.bonusConfig(), bonusDefault: BONUS_DEFAULT });
    return true;
  }

  // ---------------------------------------------------------- mystery box (src/shared/mysteryBox.ts)
  if (method === 'GET' && path === '/api/admin/mystery-box') {
    requireFeature(req, db, 'mysteryBox');
    send(res, 200, boxState(db));
    return true;
  }

  if (method === 'POST' && path === '/api/admin/mystery-box') {
    const a = requireFeature(req, db, 'mysteryBoxEdit');
    const body = await readJson(req);
    const before = db.boxOverrides();
    // Saved over what the page loaded: someone else's save in between = reload first.
    if (JSON.stringify(body.base ?? null) !== JSON.stringify(before)) throw new HttpError(409, 'มีคนบันทึกค่ากล่องปริศนาไปแล้ว โหลดหน้าใหม่ก่อน');
    const o = cleanBoxOverrides(body.overrides);
    if (typeof o === 'string') throw new HttpError(400, o);
    db.setBoxOverrides(o);
    const changes = boxChanges(before, o);
    if (changes) log(db, a, 'mystery-box', 'กล่องปริศนา', changes.length > 1500 ? changes.slice(0, 1500) + '…' : changes);
    // Selling orbs in the cash shop may have changed.
    if (boxConfig(before).orbsInShop !== boxConfig(o).orbsInShop) world.cashShopChanged();
    send(res, 200, boxState(db));
    return true;
  }

  // ---------------------------------------------------------- game balance (server-wide, src/shared/balance.ts)
  if (method === 'GET' && path === '/api/admin/balance') {
    requireFeature(req, db, 'balance');
    send(res, 200, { tuning: currentBalanceTuning() } satisfies AdminBalance);
    return true;
  }

  if (method === 'POST' && path === '/api/admin/balance') {
    const a = requireFeature(req, db, 'balance');
    const body = await readJson(req);
    // `reset: true` = everything back to the code; otherwise `tuning` is the whole new set of changes.
    // `part` (owner 2026-11-19, the skills tab is its own page): 'skills' = only the skills come from the body (or the
    // code on a reset) and the rest stays as saved. 'mob' (owner 2026-12-01, the "ปรับ มอน-บอส" menu) = the same for its
    // keys (mobPart.ts). 'rest' (the balance tab) = everything but those two. No part = the whole tuning, as before.
    const part = body.part;
    if (part !== undefined && part !== 'skills' && part !== 'rest' && part !== 'mob') throw new HttpError(400, 'part ไม่ถูกต้อง');
    const c = body.reset === true ? { tuning: {} as BalanceTuning } : checkBalance(body.tuning, true);
    if (!c.tuning) throw new HttpError(400, c.error);
    const before = currentBalanceTuning();
    const { skills: bodySkills, ...bodyRest } = c.tuning;
    const { skills: savedSkills, ...savedRest } = before;
    const merged: BalanceTuning = part === 'skills' ? { ...savedRest, ...(bodySkills ? { skills: bodySkills } : {}) }
      : part === 'rest' ? takeMobPart({ ...bodyRest, ...(savedSkills ? { skills: savedSkills } : {}) }, before)
      : part === 'mob' ? takeMobPart(before, c.tuning)
      : c.tuning;
    // The item stat multipliers are never changed here (not even by the reset): only the owner's confirm below does.
    // The menu layout and the HUD layout have their own saves below (their own switches), so this one never changes them either.
    // Nor the T1 table (owner 2026-11-30): its own save below backs up and rewrites every saved item.
    const next = withStatT1(withHudLayout(withMenuLayout(withItemStatMult(merged, before.itemStatMult), before.menuLayout), before.hudLayout), before.statT1);
    if (!sameBalance(before, next)) {
      db.setBalance(next);
      const changes = balanceChanges(before, next);
      const [title, resetNote] = part === 'skills' ? ['ระบบสกิล ทั้งเซิร์ฟ', 'คืนค่าในโค้ด (ระบบสกิล): ']
        : part === 'mob' ? ['ปรับ มอน-บอส ทั้งเซิร์ฟ', 'คืนค่าในโค้ด (ปรับ มอน-บอส): ']
        : ['ปรับสมดุล ทั้งเซิร์ฟ', part === 'rest' ? 'คืนค่าในโค้ด (ยกเว้นระบบสกิลและปรับ มอน-บอส): ' : 'คืนค่าในโค้ด: '];
      log(db, a, 'balance', title, (body.reset === true ? resetNote : '') + (changes.length > 1500 ? changes.slice(0, 1500) + '…' : changes));
      world.balanceChanged(next);
    }
    send(res, 200, { tuning: currentBalanceTuning() } satisfies AdminBalance);
    return true;
  }

  // Menu window / top icon row layout: saved inside the balance tuning, but with its own switches.
  if (method === 'GET' && path === '/api/admin/menu-layout') {
    const a = requireFeature(req, db, 'menuLayout');
    send(res, 200, { layout: currentBalance().menuLayout, canEdit: a.features.includes('menuLayoutEdit') } satisfies AdminMenuLayout);
    return true;
  }

  if (method === 'POST' && path === '/api/admin/menu-layout') {
    const a = requireFeature(req, db, 'menuLayoutEdit');
    const body = await readJson(req);
    // `reset: true` = back to the code; otherwise `layout` is { menu, top } (both whole lists).
    const c = body.reset === true ? { tuning: undefined } : checkMenuLayoutTuning(body.layout, true);
    if ('error' in c) throw new HttpError(400, c.error);
    const before = currentBalanceTuning();
    let next = withMenuLayout(before, c.tuning); // keeps every other key (the HUD layout too)
    // A floating shortcut deleted (or no longer floating) loses its place on the screen, published and in the draft, so a
    // new button that gets the same id later never shows up at once at the old spot (owner: only once its place is published).
    const free = new Set((c.tuning?.custom ?? []).filter((b) => b.free).map((b) => freeBtnDomId(b.id)));
    const dropGone = (t: HudLayoutTuning | undefined): HudLayoutTuning | undefined => {
      if (!t) return t;
      const out: HudLayoutTuning = {};
      for (const d of HUD_DEVICES) {
        const dev = t[d];
        if (!dev) continue;
        const kept = Object.fromEntries(Object.entries(dev).filter(([id]) => !isFreeBtnPart(id) || free.has(id)));
        if (Object.keys(kept).length) out[d] = kept;
      }
      return Object.keys(out).length ? out : undefined;
    };
    next = withHudLayout(next, dropGone(next.hudLayout));
    const draft = readHudDraft(db);
    if (draft && JSON.stringify(dropGone(draft.layout) ?? {}) !== JSON.stringify(draft.layout)) {
      db.setSetting(HUD_DRAFT_KEY, JSON.stringify({ ...draft, layout: dropGone(draft.layout) ?? {} } satisfies HudDraft));
    }
    if (!sameBalance(before, next)) {
      db.setBalance(next);
      const changes = balanceChanges(before, next);
      log(db, a, 'menu-layout', 'จัดเมนูเกม ทั้งเซิร์ฟ', clip((body.reset === true ? 'คืนค่าในโค้ด: ' : '') + changes));
      world.balanceChanged(next);
    }
    send(res, 200, { layout: currentBalance().menuLayout, canEdit: true } satisfies AdminMenuLayout);
    return true;
  }

  // HUD / window layout ("จัดหน้าจอเกม", src/shared/hudLayout.ts): one draft in the settings table, publishing puts it into
  // the balance tuning (live for everyone online through the usual `balance` message). The game's ?previewHud=1 reads the draft here too.
  if (method === 'GET' && path === '/api/admin/hud-layout') {
    const a = requireFeature(req, db, 'hudLayout');
    send(res, 200, hudLayoutState(db, a.features.includes('hudLayoutEdit')));
    return true;
  }

  if (method === 'POST' && path === '/api/admin/hud-layout') {
    const a = requireFeature(req, db, 'hudLayoutEdit');
    const body = await readJson(req);
    const before = currentBalanceTuning();
    if (body.draft !== undefined) {
      // Save the draft (the whole layout: only the changed parts).
      const c = checkHudLayoutTuning(body.draft, true);
      if ('error' in c) throw new HttpError(400, c.error);
      const old = readHudDraft(db);
      const was = old ? old.layout : before.hudLayout;
      db.setSetting(HUD_DRAFT_KEY, JSON.stringify({ layout: c.tuning ?? {}, by: a.acc.username, at: Date.now() } satisfies HudDraft));
      const changes = hudLayoutChanges(was, c.tuning);
      if (changes.length) log(db, a, 'hud-draft', 'จัดหน้าจอเกม (ร่าง)', clip(changes.join(', ')));
    } else if (body.publish === true) {
      const d = readHudDraft(db);
      if (!d) throw new HttpError(400, 'ยังไม่มีร่างให้เผยแพร่');
      const next = withHudLayout(before, d.layout && Object.keys(d.layout).length ? d.layout : undefined);
      db.setSetting(HUD_DRAFT_KEY, null);
      const changes = balanceChanges(before, next);
      if (!sameBalance(before, next)) {
        db.setBalance(next);
        world.balanceChanged(next);
        pushHudHistory(db, before.hudLayout, next.hudLayout, a.acc.username, 'publish');
      }
      log(db, a, 'hud-publish', 'จัดหน้าจอเกม ทั้งเซิร์ฟ', clip(changes || 'ไม่มีอะไรต่างจากที่ใช้อยู่'));
    } else if (body.hoshi !== undefined) {
      // The /admin tab "โฮชิ": Hoshi's frames alone, live at once; the other parts and a draft someone is working on keep
      // theirs (the draft gets her new frames too, so publishing it later doesn't bring the old ones back).
      const h = checkHudLayoutTuning(body.hoshi, true);
      if ('error' in h) throw new HttpError(400, h.error);
      const frames = h.tuning ?? {};
      const bad = HUD_DEVICES.flatMap((d) => Object.keys(frames[d] ?? {})).find((id) => !HOSHI_FRAME_PARTS.includes(id));
      if (bad) throw new HttpError(400, `จัดหน้าจอเกม: "${bad.slice(0, 30)}" ไม่ใช่กรอบโฮชิ`);
      const next = withHudLayout(before, withHoshiFrames(before.hudLayout, frames));
      const d = readHudDraft(db);
      if (d) db.setSetting(HUD_DRAFT_KEY, JSON.stringify({ ...d, layout: withHoshiFrames(d.layout, frames) ?? {} } satisfies HudDraft));
      if (!sameBalance(before, next)) {
        const changes = hudLayoutChanges(before.hudLayout, next.hudLayout);
        db.setBalance(next);
        world.balanceChanged(next);
        pushHudHistory(db, before.hudLayout, next.hudLayout, a.acc.username, 'publish');
        log(db, a, 'hud-publish', 'จัดหน้าจอเกม ทั้งเซิร์ฟ (กรอบโฮชิ จากแท็บโฮชิ)', clip(changes.join(', ')));
      }
    } else if (body.discard === true) {
      if (readHudDraft(db)) {
        db.setSetting(HUD_DRAFT_KEY, null);
        log(db, a, 'hud-draft', 'จัดหน้าจอเกม (ร่าง)', 'ทิ้งร่าง');
      }
    } else if (body.reset === true) {
      // Everything back to the code, for everyone, and the draft goes too.
      const next = withHudLayout(before, undefined);
      db.setSetting(HUD_DRAFT_KEY, null);
      if (!sameBalance(before, next)) {
        const changes = balanceChanges(before, next);
        db.setBalance(next);
        world.balanceChanged(next);
        pushHudHistory(db, before.hudLayout, next.hudLayout, a.acc.username, 'reset');
        log(db, a, 'hud-reset', 'จัดหน้าจอเกม ทั้งเซิร์ฟ', clip('คืนค่าในโค้ด: ' + changes));
      }
    } else if (typeof body.restore === 'number') {
      // Back to an older published version: it becomes the draft, to look at in the game and then publish.
      const h = readHudHistory(db).find((e) => e.at === body.restore);
      if (!h) throw new HttpError(400, 'ไม่พบฉบับนี้ในประวัติ (อาจเก่าเกิน 20 ฉบับ)');
      const old = readHudDraft(db);
      db.setSetting(HUD_DRAFT_KEY, JSON.stringify({ layout: h.layout, by: a.acc.username, at: Date.now() } satisfies HudDraft));
      const changes = hudLayoutChanges(old ? old.layout : before.hudLayout, h.layout);
      const when = new Date(h.at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' });
      log(db, a, 'hud-rollback', 'จัดหน้าจอเกม (ร่าง)', clip(`ย้อนเป็นฉบับ ${when}${h.by ? ` (${h.by})` : ''} ไว้ในร่าง${changes.length ? ': ' + changes.join(', ') : ' (เหมือนร่าง/ที่ใช้อยู่)'}`));
    } else throw new HttpError(400, 'ไม่รู้ว่าจะทำอะไร');
    send(res, 200, hudLayoutState(db, true));
    return true;
  }

  // Item stat multipliers (owner only): backs the database up, then scales every item at once, in play and saved.
  // All of it runs without yielding, so no trade, market sale or save lands halfway; `mulK` on each item keeps
  // anything from being scaled twice.
  if (method === 'POST' && path === '/api/admin/balance/item-mult') {
    const a = requireFeature(req, db, 'itemStatMult');
    const body = await readJson(req);
    const c = checkBalance({ itemStatMult: body.mult ?? {} }, true);
    if (!c.tuning) throw new HttpError(400, c.error);
    const before = currentBalanceTuning();
    const next = withItemStatMult(before, c.tuning.itemStatMult);
    if (sameBalance(before, next)) {
      send(res, 200, { tuning: before } satisfies AdminBalance);
      return true;
    }
    const t0 = Date.now();
    const backup = backups.make('before-item-mult');
    db.setBalance(next);
    world.balanceChanged(next);
    const n = upgradeSavedItems(db);
    const ms = Date.now() - t0;
    log(db, a, 'balance', 'ตัวคูณสเตตัสบนไอเทม ทั้งเซิร์ฟ',
      `${balanceChanges(before, next)} · คูณของที่บันทึกไว้: ตัวละคร ${n.characters} คลัง ${n.stashes} ตลาด ${n.listings} · ใช้เวลา ${ms} ms · สำรองไว้ที่ ${backup.name}`);
    send(res, 200, { tuning: currentBalanceTuning(), scaled: n, backup: backup.name, ms } satisfies AdminBalance);
    return true;
  }

  // The T1 table of item stats (owner 2026-11-30, anyone with "ปรับสมดุล"): like the multipliers above, backs the database
  // up, then brings every item to it at once, in play and saved (each line keeps its tier and its place in it; `t1K`
  // keeps anything from being moved twice). `reset: true` = the code's table.
  if (method === 'POST' && path === '/api/admin/balance/stat-t1') {
    const a = requireFeature(req, db, 'balance');
    const body = await readJson(req);
    const c = body.reset === true ? { tuning: {} as BalanceTuning } : checkBalance({ statT1: body.t1 ?? {} }, true);
    if (!c.tuning) throw new HttpError(400, c.error);
    const before = currentBalanceTuning();
    const next = withStatT1(before, c.tuning.statT1);
    if (sameBalance(before, next)) {
      send(res, 200, { tuning: before } satisfies AdminBalance);
      return true;
    }
    const t0 = Date.now();
    const backup = backups.make('before-stat-table');
    db.setBalance(next);
    world.balanceChanged(next);
    const n = upgradeSavedItems(db);
    db.setSetting(STAT_T1_SETTING, statT1Key());
    const ms = Date.now() - t0;
    log(db, a, 'balance', 'ตาราง T1 สเตตัสไอเทม ทั้งเซิร์ฟ',
      clip(`${body.reset === true ? 'คืนค่าในโค้ด: ' : ''}${balanceChanges(before, next)} · ปรับของที่บันทึกไว้: ตัวละคร ${n.characters} คลัง ${n.stashes} ตลาด ${n.listings} · ใช้เวลา ${ms} ms · สำรองไว้ที่ ${backup.name}`));
    send(res, 200, { tuning: currentBalanceTuning(), scaled: n, backup: backup.name, ms } satisfies AdminBalance);
    return true;
  }

  // ---------------------------------------------------------- snapshot delta (Server tab)
  if (method === 'GET' && path === '/api/admin/snap-delta') {
    requireFeature(req, db, 'netDelta');
    send(res, 200, world.snapDeltaState());
    return true;
  }

  if (method === 'POST' && path === '/api/admin/snap-delta') {
    const a = requireFeature(req, db, 'netDelta');
    const body = await readJson(req);
    if (typeof body.on !== 'boolean') throw new HttpError(400, 'ค่าเปิด/ปิดไม่ถูกต้อง');
    if (body.on !== world.snapDeltaState().on) {
      world.setSnapDelta(body.on);
      log(db, a, 'snap-delta', 'ลดขนาด snapshot', body.on ? 'เปิด' : 'ปิด (ส่ง snapshot เต็มทุกครั้ง)');
    }
    send(res, 200, world.snapDeltaState());
    return true;
  }

  // ---------------------------------------------------------- direct connection (Server tab, server/direct.ts)
  if (method === 'GET' && path === '/api/admin/direct-ws') {
    const a = requireFeature(req, db, 'directWs');
    send(res, 200, world.directState(a.role === 'owner'));
    return true;
  }

  if (method === 'POST' && path === '/api/admin/direct-ws') {
    const a = requireFeature(req, db, 'directWs');
    const owner = a.role === 'owner';
    const body = await readJson(req);
    const before = world.directState(owner);
    if (typeof body.on !== 'boolean') throw new HttpError(400, 'ค่าเปิด/ปิดไม่ถูกต้อง');
    const ipMax = body.ipMax;
    if (typeof ipMax !== 'number' || !Number.isInteger(ipMax) || ipMax < DIRECT_WS_IP_MAX_RANGE[0] || ipMax > DIRECT_WS_IP_MAX_RANGE[1]) {
      throw new HttpError(400, `เพดานต่อ IP ต้องเป็น ${DIRECT_WS_IP_MAX_RANGE[0]}–${DIRECT_WS_IP_MAX_RANGE[1]}`);
    }
    let host = before.host;
    if (body.host !== undefined && body.host !== before.host) {
      // The login token goes to this hostname: only the owner may point it elsewhere.
      if (!owner) throw new HttpError(403, 'แก้ชื่อ hostname ได้เฉพาะ owner');
      if (typeof body.host !== 'string') throw new HttpError(400, 'ชื่อ hostname ไม่ถูกต้อง');
      host = body.host.trim().toLowerCase();
      const bad = checkDirectHost(host);
      if (bad) throw new HttpError(400, `ชื่อ hostname ไม่ถูกต้อง: ${bad}`);
    }
    const changes: string[] = [];
    if (body.on !== before.on) changes.push(body.on ? 'เปิด' : 'ปิด');
    if (host !== before.host) changes.push(`hostname ${before.host} → ${host}`);
    if (ipMax !== before.ipMax) changes.push(`เพดานต่อ IP ${before.ipMax} → ${ipMax}`);
    if (changes.length) {
      const cut = world.setDirect({ on: body.on, host, ipMax });
      log(db, a, 'direct-ws', 'ต่อตรง (ลดปิง)', `${changes.join(' · ')}${cut ? ` · ตัดคนที่ต่อตรงอยู่ ${cut} คน (ต่อใหม่เอง)` : ''}`);
    }
    send(res, 200, world.directState(owner));
    return true;
  }

  // ---------------------------------------------------------- countdown texts (every way of stopping uses them)
  if (method === 'GET' && path === '/api/admin/shutdown-text') {
    requireFeature(req, db, 'shutdownText');
    send(res, 200, shutdownTextState(db));
    return true;
  }

  if (method === 'POST' && path === '/api/admin/shutdown-text') {
    const a = requireFeature(req, db, 'shutdownText');
    const body = await readJson(req);
    const modes = (['restart', 'shutdown'] as const).filter((m) => body[m] !== undefined);
    if (!modes.length) throw new HttpError(400, 'ไม่มีข้อความให้บันทึก');
    // Check both first so a bad one saves neither. null or the default text = back to the default.
    const next = modes.map((mode) => {
      if (body[mode] === null) return { mode, text: null };
      const c = checkShutdownText(body[mode]);
      if (c.error) throw new HttpError(400, `${MODE_NAME[mode]}: ${c.error}`);
      return { mode, text: c.text === DEFAULT_SHUTDOWN_TEXT[mode] ? null : c.text };
    });
    const before = db.shutdownTexts();
    for (const { mode, text } of next) {
      db.setSetting(SHUTDOWN_TEXT_KEY[mode], text);
      const now = text ?? DEFAULT_SHUTDOWN_TEXT[mode];
      if (now !== before[mode]) log(db, a, 'shutdown-text', MODE_NAME[mode], text === null ? `คืนค่าเริ่มต้น: ${now}` : now);
    }
    send(res, 200, shutdownTextState(db));
    return true;
  }

  // ---------------------------------------------------------- history: play sessions, chat log, graphs
  if (method === 'GET' && path === '/api/admin/sessions') {
    requireFeature(req, db, 'sessions');
    const q = sessionQuery(url.searchParams);
    const open = world.openPlayRows();
    const found = db.playSessions(q, [...open.keys()]);
    const rows = found.rows.map((r) => {
      const live = open.get(r.id);
      return live ? { ...r, ...live, online: true } : r;
    });
    send(res, 200, { rows, total: found.total, page: found.page, size: q.size } satisfies SessionPage);
    return true;
  }

  if (method === 'GET' && path === '/api/admin/chat') {
    requireFeature(req, db, 'chatLog');
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 50);
    const before = Number(url.searchParams.get('before'));
    send(res, 200, db.chatLog(HISTORY_PAGE, q, Number.isSafeInteger(before) && before > 0 ? before : undefined));
    return true;
  }

  const chat = /^\/api\/admin\/chat\/(\d{1,12})$/.exec(path);
  if (method === 'DELETE' && chat) {
    const a = requireFeature(req, db, 'chatDelete');
    const m = db.chatMessage(Number(chat[1]));
    if (!m) throw new HttpError(404, 'ไม่พบข้อความนี้');
    db.deleteChat(m.id);
    log(db, a, 'chat-delete', `${m.charName} (${m.username})`, `${new Date(m.at).toISOString()}: ${m.text}`);
    send(res, 200, { msg: 'ลบข้อความแล้ว' });
    return true;
  }

  if (method === 'GET' && path === '/api/admin/stats') {
    requireFeature(req, db, 'stats');
    const r = url.searchParams.get('range');
    const range: StatsRange = r === '7d' || r === '30d' ? r : '24h';
    send(res, 200, stats(db, world, range));
    return true;
  }

  // ---------------------------------------------------------- backups
  if (path === '/api/admin/backups' && method === 'GET') {
    requireFeature(req, db, 'backup');
    send(res, 200, backups.list());
    return true;
  }
  if (path === '/api/admin/backups' && method === 'POST') {
    const a = requireFeature(req, db, 'backup');
    const b = backups.make('manual');
    log(db, a, 'backup', 'ฐานข้อมูล', `${b.name} (${(b.size / 1024).toFixed(0)} KB)`);
    send(res, 200, { msg: `สำรองแล้ว: ${b.name}`, rows: backups.list() });
    return true;
  }

  return false;
}

// ------------------------------------------------------------ graphs

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Range → its length and the bucket the online graph uses. */
const RANGES: Record<StatsRange, { ms: number; bucket: number }> = {
  '24h': { ms: DAY, bucket: 10 * 60 * 1000 },
  '7d': { ms: 7 * DAY, bucket: HOUR },
  '30d': { ms: 30 * DAY, bucket: 4 * HOUR },
};

/** Local midnight of the day `t` is in. */
function dayStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function stats(db: Db, world: GameWorld, range: StatsRange): AdminStats {
  const now = Date.now();
  const { ms, bucket } = RANGES[range];
  const from = now - ms;
  const samples = db.samples(from);

  // Most players online per bucket (buckets without samples are left out: the server was off).
  const online = new Map<number, number>();
  for (const s of samples) {
    const b = Math.floor(s.at / bucket) * bucket;
    online.set(b, Math.max(online.get(b) ?? 0, s.total));
  }

  // Average level / ping of the players online: per hour over 24 h, per day otherwise.
  const step = range === '24h' ? HOUR : DAY;
  const keyOf = (t: number) => (step === DAY ? dayStart(t) : Math.floor(t / HOUR) * HOUR);
  const lv = new Map<number, { sum: number; n: number }>();
  const ping = new Map<number, { sum: number; n: number }>();
  for (const s of samples) {
    if (!s.total) continue;
    const k = keyOf(s.at);
    if (s.avgLevel !== null) {
      const e = lv.get(k) ?? { sum: 0, n: 0 };
      e.sum += s.avgLevel;
      e.n++;
      lv.set(k, e);
    }
    if (s.avgRtt !== null) {
      const e = ping.get(k) ?? { sum: 0, n: 0 };
      e.sum += s.avgRtt;
      e.n++;
      ping.set(k, e);
    }
  }
  const avg = (m: Map<number, { sum: number; n: number }>): StatsPoint[] =>
    [...m].sort((a, b) => a[0] - b[0]).map(([at, e]) => ({ at, v: Math.round((e.sum / e.n) * 10) / 10 }));

  // Sign-ups per local day for the last 30 days, zeros included.
  const first = dayStart(now - 29 * DAY);
  const days: StatsPoint[] = [];
  for (let d = first; d <= now; d = dayStart(d + DAY + HOUR)) days.push({ at: d, v: 0 });
  for (const t of db.signupTimes(first)) {
    const k = dayStart(t);
    const p = days.find((x) => x.at === k);
    if (p) p.v++;
  }

  return {
    range,
    online: [...online].sort((a, b) => a[0] - b[0]).map(([at, v]) => ({ at, v })),
    signups: days,
    avgLevel: avg(lv),
    avgPing: avg(ping),
    now: { online: world.onlineCount, avgLevelAll: db.averageLevel() },
    since: db.samples(0)[0]?.at ?? null,
  };
}

/** The settings key of the "จัดหน้าจอเกม" draft (one for the whole server). */
const HUD_DRAFT_KEY = 'hud_layout_draft';
interface HudDraft { layout: HudLayoutTuning; by: string; at: number }

function readHudDraft(db: Db): HudDraft | null {
  const v = db.getSetting(HUD_DRAFT_KEY);
  if (!v) return null;
  try {
    const o = JSON.parse(v) as Partial<HudDraft>;
    const c = checkHudLayoutTuning(o.layout, false);
    return { layout: 'tuning' in c ? (c.tuning ?? {}) : {}, by: typeof o.by === 'string' ? o.by : '', at: typeof o.at === 'number' ? o.at : 0 };
  } catch {
    return null;
  }
}

/** The settings key of the published "จัดหน้าจอเกม" versions, newest first (rolled back from /admin). */
const HUD_HISTORY_KEY = 'hud_layout_history';
const HUD_HISTORY_MAX = 20;
interface HudVersion { layout: HudLayoutTuning; by: string; at: number; what: 'publish' | 'reset' | 'before' }

function readHudHistory(db: Db): HudVersion[] {
  const v = db.getSetting(HUD_HISTORY_KEY);
  if (!v) return [];
  try {
    const arr = JSON.parse(v) as unknown;
    if (!Array.isArray(arr)) return [];
    const out: HudVersion[] = [];
    for (const x of arr.slice(0, HUD_HISTORY_MAX)) {
      if (!x || typeof x !== 'object') continue;
      const o = x as Partial<HudVersion>;
      if (typeof o.at !== 'number') continue;
      // Parts (or shortcut buttons) the code no longer knows are dropped, never refused.
      const c = checkHudLayoutTuning(o.layout, false);
      const what = o.what === 'reset' || o.what === 'before' ? o.what : 'publish';
      out.push({ layout: 'tuning' in c ? (c.tuning ?? {}) : {}, by: typeof o.by === 'string' ? o.by : '', at: o.at, what });
    }
    return out;
  } catch {
    return [];
  }
}

/** Keeps the layout just made live (newest first, at most HUD_HISTORY_MAX). The first time, what was live before goes in too. */
function pushHudHistory(db: Db, was: HudLayoutTuning | undefined, now: HudLayoutTuning | undefined, by: string, what: 'publish' | 'reset'): void {
  const list = readHudHistory(db);
  const at = Math.max(Date.now(), (list[0]?.at ?? 0) + 2);
  if (!list.length) list.unshift({ layout: was ?? {}, by: '', at: at - 1, what: 'before' });
  list.unshift({ layout: now ?? {}, by, at, what });
  db.setSetting(HUD_HISTORY_KEY, JSON.stringify(list.slice(0, HUD_HISTORY_MAX)));
}

function hudLayoutState(db: Db, canEdit: boolean): AdminHudLayout {
  const d = readHudDraft(db);
  return {
    published: currentBalance().hudLayout,
    draft: d ? mergeHudLayout(d.layout) : null,
    ...(d ? { draftBy: d.by, draftAt: d.at } : {}),
    history: readHudHistory(db).map((h) => ({ at: h.at, by: h.by, what: h.what, layout: mergeHudLayout(h.layout) })),
    freeButtons: currentBalance().menuLayout.custom.filter((b) => b.free).map((b) => ({ id: b.id, label: b.label, icon: b.icon })),
    canEdit,
  };
}

const clip = (t: string): string => (t.length > 1500 ? t.slice(0, 1500) + '…' : t);
