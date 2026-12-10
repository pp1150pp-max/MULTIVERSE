// SQLite storage for accounts, login sessions and online characters. One file on disk:
// back it up by copying server/data/multiverse.db while the server is stopped.
import { DatabaseSync } from 'node:sqlite';
import { cleanLook, type CharLook } from '../src/shared/data/charLook';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { upgradeCharacter, type CharacterData } from '../src/shared/sim/Player';
import { GUEST_TTL_HOURS, type CharacterSummary } from '../src/shared/api';
import { loginHub } from '../src/shared/floors';
import { floorOf } from '../src/shared/data/zones';
import type { ClassId } from '../src/shared/types';
import { checkShutdownText, DEFAULT_SHUTDOWN_TEXT, type ShutdownMode } from '../src/shared/net/protocol';
import { cleanStash, type StashData } from '../src/shared/sim/stash';
import { cleanTutorial, type TutorialData } from '../src/shared/tutorial';
import { cleanQuestData, type QuestData } from '../src/shared/dailyQuests';
import { cleanCosOwned } from '../src/shared/data/cosmetics';
import { checkCosTuning, COS_TUNING_SETTING, levelUpFromOldBalance, OLD_LEVELUP_KEYS, OLD_LEVELUP_PIECE, type CosTuning } from '../src/shared/cosTuning';
import { ANIM_TUNING_SETTING, checkAnimTuning, type AnimTuning } from '../src/shared/animTuning';
import { checkCosShop, COS_SHOP_SETTING, type CosShop } from '../src/shared/cosShop';
import type { CashPurchaseRow } from '../src/shared/cashShop';
import type { TopupRow, TopupStatus } from '../src/shared/topup';
import type { RedeemCodeRow, RedeemReward, RedeemSettings, RedeemUseRow } from '../src/shared/redeem';
import { checkOrbItems, ORB_ITEMS_SETTING, registerOrbItems, type OrbItems } from '../src/shared/orbItems';
import { cleanBoxOverrides, MYSTERY_BOX_SETTING, setBoxConfig, type BoxOverrides } from '../src/shared/mysteryBox';
import { CARD_TUNING_SETTING, checkCardTuning, type CardTuning } from '../src/shared/cardTuning';
import { BALANCE_SETTING, checkBalance, type BalanceTuning } from '../src/shared/balance';
import { checkOrbLook, DEFAULT_ORB_LOOK, ORB_LOOK_SETTING, sameOrbLook, type OrbLook } from '../src/shared/orbLook';
import { MARKET_HISTORY_DAYS, marketCardIds, type MarketQuery } from '../src/shared/sim/market';
import { MAIL_HISTORY_DAYS } from '../src/shared/mail';
import { NEWS_ADMIN_LIST, NEWS_SHOW, NEWS_SWITCHES_DEFAULT, type AdminNewsNote, type NewsNote, type NewsSwitches } from '../src/shared/news';
import { LANDING_DEFAULT, type LandingConfig } from '../src/shared/landing';
import type { TradeLogRow } from '../src/shared/trade';
import type { AdminReportRow } from '../src/shared/reports';
import type { FriendChar } from '../src/shared/friends';
import type { ChestSave } from './channels';
import { cleanAlbum } from '../src/shared/cardAlbum';
import type { CardId } from '../src/shared/data/cards';
import { BOT_RETIRE_DAYS, type BotDraft, type BotHabit, type BotLook, type BotRow } from '../src/shared/bots';
import { ADMIN_FEATURES, BUILTIN_ROLE_NAME, BUILTIN_ROLES, isAdminFeature, OWNER_ROLE, roleFeatures, type AdminFeature, type AdminRole, type AuditRow, type FeatureOverrides, type RoleDef, type ChatLogRow, type PlaySessionRow, type RoleRow, type SessionQuery, type SessionSort } from '../src/shared/admin';

/** The per-class ride scale fields of a mount (src/shared/cosTuning.ts) and the mark that they were reset once (resetRiderScale). */
const RIDER_KEYS = ['riderSword', 'riderMage', 'riderGunslinger'] as const;
export const RIDER_RESET_SETTING = 'rider_scale_reset';

/** A play session's username as the admin page shows it. */
const GUEST_AS_GUEST = "(CASE WHEN guest = 1 THEN 'Guest' ELSE username END)";

/**
 * The SQL each play-session sort key orders by. Only these fixed strings (plus server-made integers) ever
 * reach the query; nothing typed by the client does. A session still playing counts up to `now`.
 */
function sessionSortSql(sort: SessionSort, openIds: number[], now: number): string {
  const open = openIds.filter(Number.isSafeInteger).join(',');
  switch (sort) {
    case 'joined': return 'joined_at';
    case 'username': return `${GUEST_AS_GUEST} COLLATE NOCASE`;
    case 'char': return 'char_name COLLATE NOCASE';
    case 'duration':
      return `CASE WHEN left_at IS NOT NULL THEN left_at - joined_at${open ? ` WHEN id IN (${open}) THEN ${Math.floor(now)} - joined_at` : ''} END`;
    case 'ip': return 'ip';
    case 'gpu': return 'gpu COLLATE NOCASE';
    case 'ping': return 'avg_rtt';
    case 'fps': return 'avg_fps';
  }
}

/** Settings rows holding the countdown texts. */
export const SHUTDOWN_TEXT_KEY: Record<ShutdownMode, string> = { restart: 'shutdown_text_restart', shutdown: 'shutdown_text_shutdown' };

/** One side of a finished trade, as the log stores it. */
export interface TradeLogSide { charId: number; accountId: number; name: string; items: string[]; gold: number; tax: number }

export interface AccountRow { id: number; username: string; pass_hash: string }

const MAIL_SELECT = `SELECT b.id, b.send_id, b.read_at, b.claimed_at, s.sender_name, s.title, s.body, s.attach, s.has_attach, s.created_at, s.expires_at
  FROM mail_box b JOIN mail_sends s ON s.id = b.send_id`;

/** One mail as a character sees it (a box row joined to its send). */
export interface MailDbRow {
  id: number; send_id: number; read_at: number | null; claimed_at: number | null; sender_name: string; title: string; body: string;
  attach: string; has_attach: number; created_at: number; expires_at: number;
}

/** A mail_sends row with its copy counts. */
export interface MailSendDbRow {
  id: number; created_at: number; sender_name: string; target: string; title: string; body: string; attach: string;
  recipients: number; read: number; claimed: number; recalled: number;
}

/** A market_listings row as stored. */
export interface MarketDbRow {
  id: number; seller_account: number; seller_char: number; seller_name: string; entry: string; uid: string | null;
  name: string; kind: string; rarity: string | null; level: number; plus: number; cls: string | null; count: number;
  price: number; fee: number; created_at: number; expires_at: number; status: 'active' | 'sold' | 'expired' | 'cancelled';
  buyer_account: number | null; buyer_name: string | null; sold_at: number | null; tax: number | null;
  claimed_at: number | null; notified_at: number | null;
  /** Per-piece listings: gold per unit (price = unit × count left). NULL = a whole lot. */
  unit_price: number | null;
  /** 1 = listed by the bots (plan §12; never sent to players). */
  bot: number;
  /** Bot listings: when the bots take it down. */
  bot_pull: number | null;
}

/** A new listing for Db.marketInsert. */
export interface MarketInsert {
  sellerAccount: number; sellerChar: number; sellerName: string;
  /** The bag entry as JSON. */
  entry: string; uid: string | null; name: string; kind: string; rarity: string | null; level: number; plus: number;
  cls: string | null; count: number; price: number; fee: number; createdAt: number; expiresAt: number;
  stats: Partial<Record<string, number>>;
  /** Per-piece: gold per unit (price must be unit × count). Omitted / null = a whole lot. */
  unit?: number | null;
}
/** The account behind a login token. Guests are temporary accounts that can't log in with a password. */
export interface SessionAccount { id: number; username: string; guest: boolean }
/** One row of map_layouts. */
export interface MapLayoutRow { id: number; zoneId: string; rev: number; json: string; status: 'draft' | 'published'; author: string; note: string; updatedAt: number; bytes?: number }
/** One row of rig_layouts (the /admin bone editor, server/admin-rigs.ts). `json` = {views, anims?} (anims = only the edited ones). */
export interface RigLayoutRow { id: number; rigId: string; rev: number; json: string; status: 'draft' | 'published'; author: string; note: string; updatedAt: number; bytes?: number }
/** One row of custom_zones: a map made in the editor. */
export interface CustomZoneRow { id: string; def: string; status: 'live' | 'hidden'; author: string; createdAt: number; updatedAt: number }
/** One character as the leaderboards read it (guests left out). */
export interface LbCharRow {
  charId: number; accountId: number; name: string; classId: ClassId; level: number; exp: number; gold: number;
  /** When it reached this level, if seen since the leaderboards started. */
  reachedAt: number | null; role: string | null; banUntil: number | null;
}
/** A lb_boss row. */
export interface LbBossRow { id: number; boss: string; mode: string; week: string; team: string; ms: number; members: string; at: number }
/** A lb_trash row. */
export interface LbTrashRow extends LbBossRow { deletedAt: number; deletedBy: string }
/** An account marked as a test account. */
export interface LbTestRow { accountId: number; username: string; at: number; by: string }
/** Which lb_boss rows (server/leaderboard.ts turns the admin page's filter into this): `from` <= at < `to`. */
export interface LbBossFind { boss?: string; mode?: string; q?: string; account?: number; char?: number; from?: number; to?: number }
/** How many published revisions of one map are kept (older ones are deleted when a new one is published). */
export const MAP_KEEP_REVS = 20;
/** How many published revisions of one rig are kept. */
export const RIG_KEEP_REVS = 20;

/** Guests nobody has played for this long are deleted, character and all. */
export const GUEST_TTL_MS = GUEST_TTL_HOURS * 60 * 60 * 1000;
/** A character found by the admin search, with its account. */
export interface AdminCharacterRow { id: number; accountId: number; username: string; guest: boolean; name: string; data: CharacterData }
interface CharacterRow { id: number; account_id: number; name: string; class_id: string; data: string }

/** A crystal market order as stored. */
export interface CrystalOrderDbRow {
  id: number; account_id: number; side: 'buy' | 'sell'; price: number; qty: number; qty_left: number;
  created_at: number; expires_at: number; status: string;
}

/** One crystal market match as stored. */
export interface CrystalTradeDbRow {
  id: number; buy_account: number; sell_account: number; price: number; qty: number; tax: number; taker: 'buy' | 'sell';
  at: number; maker_told_at: number | null;
}

/** Gold waiting in a crystal market claim box (until claimed_at). */
export interface CrystalPayoutDbRow {
  id: number; account_id: number; kind: 'sale' | 'refund'; qty: number; price: number; gold: number; tax: number;
  at: number; claimed_at: number | null;
}

export class Db {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        pass_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS characters (
        id INTEGER PRIMARY KEY,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        class_id TEXT NOT NULL,
        data TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS characters_by_account ON characters(account_id);
      CREATE TABLE IF NOT EXISTS stashes (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      -- Tutorial quests (src/shared/tutorial.ts): one row per account, shared by its characters.
      CREATE TABLE IF NOT EXISTS tutorials (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      -- Daily and weekly quests (server/dailyQuests.ts): an account's counts for the running day and week,
      -- and every task or chest paid (period = 'd:<day>' / 'w:<week>'), so nothing is paid twice.
      CREATE TABLE IF NOT EXISTS quest_progress (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS quest_claims (
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        period TEXT NOT NULL,
        quest TEXT NOT NULL,
        week TEXT NOT NULL,
        points INTEGER NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (account_id, period, quest)
      );
      -- Card album (src/shared/cardAlbum.ts): the cards an account registered. Kept through a wipe (owner 2026-11-25).
      CREATE TABLE IF NOT EXISTS card_album (
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        card_id TEXT NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (account_id, card_id)
      );
      -- One row per play session (join → leave), for the admin page. Kept PLAY_SESSION_DAYS.
      CREATE TABLE IF NOT EXISTS play_sessions (
        id INTEGER PRIMARY KEY,
        account_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        guest INTEGER NOT NULL DEFAULT 0,
        char_id INTEGER NOT NULL,
        char_name TEXT NOT NULL,
        joined_at INTEGER NOT NULL,
        left_at INTEGER,
        ip TEXT NOT NULL,
        gpu TEXT,
        avg_rtt REAL,
        avg_fps REAL
      );
      CREATE INDEX IF NOT EXISTS play_sessions_by_account ON play_sessions(account_id, joined_at);
      CREATE INDEX IF NOT EXISTS play_sessions_by_time ON play_sessions(joined_at);
      -- Chat messages, searchable on the admin page. Kept CHAT_LOG_DAYS.
      CREATE TABLE IF NOT EXISTS chat_log (
        id INTEGER PRIMARY KEY,
        at INTEGER NOT NULL,
        account_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        char_name TEXT NOT NULL,
        zone TEXT NOT NULL,
        text TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS chat_log_by_time ON chat_log(at);
      -- Who was online, once a minute, for the admin page's graphs. Kept SAMPLE_DAYS.
      CREATE TABLE IF NOT EXISTS online_samples (
        at INTEGER PRIMARY KEY,
        total INTEGER NOT NULL,
        zones TEXT NOT NULL,
        avg_level REAL,
        avg_rtt REAL
      );
      -- Server-wide settings the owner changes on the admin page (key → value). No row = the default.
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      -- Treasure chests per channel (key '<zone>:<ch>', state = ChestSave JSON, server/channels.ts): a restart keeps where they
      -- stand and how long the opened ones still wait (docs/systems/chests-shrines.md).
      CREATE TABLE IF NOT EXISTS chest_state (
        key TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      -- "มีอะไรใหม่" (docs/systems/news.md): update notes the players read. lines is a JSON array of strings; key makes a
      -- note added from the command line (tools/add-news.ts) safe to repeat. Every change bumps settings.news_rev.
      CREATE TABLE IF NOT EXISTS news (
        id INTEGER PRIMARY KEY,
        key TEXT UNIQUE,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        title TEXT NOT NULL,
        lines TEXT NOT NULL,
        hidden INTEGER NOT NULL DEFAULT 0,
        author TEXT NOT NULL
      );
      -- Map layouts the owner edits in /admin (docs/plans/map-editor.md): at most one 'draft' row per map (saved over and over),
      -- and a new 'published' row for every publish (rev 1, 2, …; the newest MAP_KEEP_REVS are kept). No published row = the JSON that ships with the game.
      CREATE TABLE IF NOT EXISTS map_layouts (
        id INTEGER PRIMARY KEY,
        zone_id TEXT NOT NULL,
        rev INTEGER NOT NULL,
        json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'published')),
        author TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS map_layouts_draft ON map_layouts(zone_id) WHERE status = 'draft';
      CREATE UNIQUE INDEX IF NOT EXISTS map_layouts_rev ON map_layouts(zone_id, rev) WHERE status = 'published';
      -- Bone layouts of the papercraft rigs the owner edits in /admin (docs/systems/rig-editor.md), like map_layouts: one 'draft'
      -- row per rig, a new 'published' row per publish (newest RIG_KEEP_REVS kept). json = {views, anims?}: anims holds only the
      -- animations edited in /admin; the others and pxPerUnit come from rig.json in the repo. No published row = rig.json as it ships.
      CREATE TABLE IF NOT EXISTS rig_layouts (
        id INTEGER PRIMARY KEY,
        rig_id TEXT NOT NULL,
        rev INTEGER NOT NULL,
        json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'published')),
        author TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS rig_layouts_draft ON rig_layouts(rig_id) WHERE status = 'draft';
      CREATE UNIQUE INDEX IF NOT EXISTS rig_layouts_rev ON rig_layouts(rig_id, rev) WHERE status = 'published';
      -- Maps made in the map editor with "＋ แมพใหม่" (src/shared/customZones.ts): their settings (CustomZoneDef JSON). Their layouts
      -- are in map_layouts under the same id. 'hidden' = kept but out of the game. Deleting one deletes its map_layouts rows too.
      CREATE TABLE IF NOT EXISTS custom_zones (
        id TEXT PRIMARY KEY,
        def TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('live', 'hidden')),
        author TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      -- Consignment market (market broker), see server/market.ts: one row per listing, kept as history
      -- after it is collected. status: 'active' | 'sold' | 'expired' | 'cancelled'. A finished listing
      -- whose claimed_at is NULL waits in the seller's claim box (the gold if sold, else the item).
      CREATE TABLE IF NOT EXISTS market_listings (
        id INTEGER PRIMARY KEY,
        seller_account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        seller_char INTEGER NOT NULL,
        seller_name TEXT NOT NULL,
        entry TEXT NOT NULL,
        uid TEXT,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        rarity TEXT,
        level INTEGER NOT NULL DEFAULT 0,
        plus INTEGER NOT NULL DEFAULT 0,
        cls TEXT,
        count INTEGER NOT NULL DEFAULT 1,
        price INTEGER NOT NULL,
        fee INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        status TEXT NOT NULL,
        buyer_account INTEGER,
        buyer_name TEXT,
        sold_at INTEGER,
        tax INTEGER,
        claimed_at INTEGER,
        notified_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS market_active ON market_listings(status, kind, price);
      CREATE INDEX IF NOT EXISTS market_expiry ON market_listings(status, expires_at);
      CREATE INDEX IF NOT EXISTS market_seller ON market_listings(seller_account, status);
      -- The same item can't be up twice.
      CREATE UNIQUE INDEX IF NOT EXISTS market_uid_active ON market_listings(uid) WHERE status = 'active';
      -- Each listed item's stat totals (enhancement included), for searching by stat.
      CREATE TABLE IF NOT EXISTS market_listing_stats (
        listing_id INTEGER NOT NULL REFERENCES market_listings(id) ON DELETE CASCADE,
        stat TEXT NOT NULL,
        value REAL NOT NULL,
        PRIMARY KEY (listing_id, stat)
      );
      CREATE INDEX IF NOT EXISTS market_stat_value ON market_listing_stats(stat, value);
      -- Mailbox (see server/mail.ts): one row per send, and one box row per recipient copy.
      -- char_id NULL = the copy belongs to the account (any of its characters may read it; claimed once).
      CREATE TABLE IF NOT EXISTS mail_sends (
        id INTEGER PRIMARY KEY,
        sender_id INTEGER,
        sender_name TEXT NOT NULL,
        target TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        attach TEXT NOT NULL,
        has_attach INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS mail_box (
        id INTEGER PRIMARY KEY,
        send_id INTEGER NOT NULL REFERENCES mail_sends(id) ON DELETE CASCADE,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        char_id INTEGER REFERENCES characters(id) ON DELETE CASCADE,
        read_at INTEGER,
        claimed_at INTEGER,
        claimed_char INTEGER,
        deleted_at INTEGER,
        recalled_at INTEGER,
        notified_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS mail_box_account ON mail_box(account_id, deleted_at);
      CREATE INDEX IF NOT EXISTS mail_box_send ON mail_box(send_id);
      -- Daily login (see server/daily.ts): one row per account and Thai calendar day it got (makeup 1 = a make-up),
      -- and the mail send each delivery day / reward reuses, so the admin mail history gets a few rows a day, not one per account.
      CREATE TABLE IF NOT EXISTS daily_claims (
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        makeup INTEGER NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (account_id, day)
      );
      CREATE TABLE IF NOT EXISTS daily_mail (
        key TEXT PRIMARY KEY,
        send_id INTEGER NOT NULL
      );
      -- Milestone bonuses: one row per account, Thai calendar month and tier (7, 15, 30) it got.
      CREATE TABLE IF NOT EXISTS daily_bonus_claims (
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        month TEXT NOT NULL,
        tier INTEGER NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (account_id, month, tier)
      );
      CREATE TABLE IF NOT EXISTS trade_log (
        id INTEGER PRIMARY KEY,
        at INTEGER NOT NULL,
        zone TEXT NOT NULL,
        a_char INTEGER NOT NULL,
        a_account INTEGER NOT NULL,
        a_name TEXT NOT NULL,
        b_char INTEGER NOT NULL,
        b_account INTEGER NOT NULL,
        b_name TEXT NOT NULL,
        a_items TEXT NOT NULL,
        b_items TEXT NOT NULL,
        a_gold INTEGER NOT NULL,
        b_gold INTEGER NOT NULL,
        a_tax INTEGER NOT NULL,
        b_tax INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS trade_log_at ON trade_log(at);
      CREATE TABLE IF NOT EXISTS admin_audit (
        id INTEGER PRIMARY KEY,
        at INTEGER NOT NULL,
        admin_id INTEGER,
        admin_name TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT NOT NULL,
        details TEXT NOT NULL
      );
      -- Friends (server/friends.ts) belong to accounts. One row per pair, the smaller id first.
      CREATE TABLE IF NOT EXISTS friends (
        acc_lo INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        acc_hi INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        since INTEGER NOT NULL,
        PRIMARY KEY (acc_lo, acc_hi),
        CHECK (acc_lo < acc_hi)
      );
      CREATE INDEX IF NOT EXISTS friends_hi ON friends(acc_hi);
      CREATE TABLE IF NOT EXISTS friend_requests (
        from_acc INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        to_acc INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        at INTEGER NOT NULL,
        PRIMARY KEY (from_acc, to_acc)
      );
      CREATE INDEX IF NOT EXISTS friend_requests_to ON friend_requests(to_acc);
      CREATE TABLE IF NOT EXISTS blocks (
        blocker INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        blocked INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        at INTEGER NOT NULL,
        PRIMARY KEY (blocker, blocked)
      );
      CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked);
      -- Bug reports / feedback (server/reports.ts). Only accepted reports are stored, so the anti-spam counts read this table.
      CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY,
        at INTEGER NOT NULL,
        account_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        char_name TEXT NOT NULL,
        topic TEXT NOT NULL,
        text TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new',
        zone TEXT NOT NULL,
        channel INTEGER,
        x REAL NOT NULL,
        z REAL NOT NULL,
        level INTEGER NOT NULL,
        rtt INTEGER,
        fps INTEGER,
        ip TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS reports_account ON reports(account_id, at);
      CREATE INDEX IF NOT EXISTS reports_ip ON reports(ip, at);
      CREATE INDEX IF NOT EXISTS reports_at ON reports(at);
      CREATE TABLE IF NOT EXISTS report_bans (
        account_id INTEGER PRIMARY KEY,
        at INTEGER NOT NULL,
        by_name TEXT NOT NULL
      );
      -- Cosmetics an account owns (src/shared/data/cosmetics.ts), given by an admin. What each character
      -- wears is in its CharacterData.cosmetics.
      CREATE TABLE IF NOT EXISTS account_cosmetics (
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        cosmetic_id TEXT NOT NULL,
        granted_at INTEGER NOT NULL,
        granted_by TEXT NOT NULL,
        PRIMARY KEY (account_id, cosmetic_id)
      );
      -- Leaderboards (server/leaderboard.ts, docs/systems/leaderboard.md). When each character reached the level it
      -- is now (ties on the level board: first there is higher).
      CREATE TABLE IF NOT EXISTS lb_level (
        char_id INTEGER PRIMARY KEY,
        level INTEGER NOT NULL,
        at INTEGER NOT NULL
      );
      -- Boss kill times: each team's best per boss, mode and Thai week. team = sorted character ids; members is the
      -- JSON [{c, a, n}] (character, account, name then).
      CREATE TABLE IF NOT EXISTS lb_boss (
        id INTEGER PRIMARY KEY,
        boss TEXT NOT NULL,
        mode TEXT NOT NULL,
        week TEXT NOT NULL,
        team TEXT NOT NULL,
        ms INTEGER NOT NULL,
        members TEXT NOT NULL,
        at INTEGER NOT NULL,
        UNIQUE (boss, mode, week, team)
      );
      CREATE INDEX IF NOT EXISTS lb_boss_time ON lb_boss(boss, mode, ms);
      -- Weeks whose rewards have been dealt with (once each).
      CREATE TABLE IF NOT EXISTS lb_paid (
        week TEXT PRIMARY KEY,
        at INTEGER NOT NULL,
        mails INTEGER NOT NULL
      );
      -- Boss records removed on the admin page: lb_boss rows that can be put back for LB_TRASH_DAYS.
      CREATE TABLE IF NOT EXISTS lb_trash (
        id INTEGER PRIMARY KEY,
        boss TEXT NOT NULL,
        mode TEXT NOT NULL,
        week TEXT NOT NULL,
        team TEXT NOT NULL,
        ms INTEGER NOT NULL,
        members TEXT NOT NULL,
        at INTEGER NOT NULL,
        deleted_at INTEGER NOT NULL,
        deleted_by TEXT NOT NULL
      );
      -- Accounts the staff marked as test accounts: on no leaderboard and paid no leaderboard reward.
      CREATE TABLE IF NOT EXISTS lb_test (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        at INTEGER NOT NULL,
        by_name TEXT NOT NULL
      );
    `);
    // Columns added after the first release: add them to databases made before that.
    const cols = (this.db.prepare('PRAGMA table_info(accounts)').all() as { name: string }[]).map((c) => c.name);
    if (!cols.includes('is_guest')) this.db.exec('ALTER TABLE accounts ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0');
    if (!cols.includes('last_online')) this.db.exec('ALTER TABLE accounts ADD COLUMN last_online INTEGER');
    // NULL = a normal player; 'owner' / 'gm' / a role in admin_roles may use the admin page (see server/admin.ts).
    if (!cols.includes('admin_role')) this.db.exec('ALTER TABLE accounts ADD COLUMN admin_role TEXT');
    // Ban end time (BAN_FOREVER = permanent) and why; NULL = not banned.
    if (!cols.includes('ban_until')) this.db.exec('ALTER TABLE accounts ADD COLUMN ban_until INTEGER');
    if (!cols.includes('ban_reason')) this.db.exec('ALTER TABLE accounts ADD COLUMN ban_reason TEXT');
    // Cash shop currency (คริสตัลมิติ, src/shared/cashShop.ts), per account. Old accounts start with 0.
    if (!cols.includes('crystals')) this.db.exec('ALTER TABLE accounts ADD COLUMN crystals INTEGER NOT NULL DEFAULT 0');
    // Two pools (owner 2026-12-01, docs/systems/crystal-economy.md): `crystals` = sellable (paid for; may go to the crystal
    // market), `crystals_bound` = free ones (codes, activities, admin default): cash shop only. Old balances stay sellable.
    if (!cols.includes('crystals_bound')) this.db.exec('ALTER TABLE accounts ADD COLUMN crystals_bound INTEGER NOT NULL DEFAULT 0');
    // VIP end time (ms, src/shared/vip.ts; 0 = never had it) and the trades finished on Thai day `trade_day` (src/shared/trade.ts tradeDay).
    if (!cols.includes('vip_until')) this.db.exec('ALTER TABLE accounts ADD COLUMN vip_until INTEGER NOT NULL DEFAULT 0');
    if (!cols.includes('trade_day')) this.db.exec('ALTER TABLE accounts ADD COLUMN trade_day INTEGER NOT NULL DEFAULT 0');
    if (!cols.includes('trade_n')) this.db.exec('ALTER TABLE accounts ADD COLUMN trade_n INTEGER NOT NULL DEFAULT 0');
    // When the username was last changed by its owner (server/account-api.ts, once per N days); NULL = never.
    if (!cols.includes('username_changed_at')) this.db.exec('ALTER TABLE accounts ADD COLUMN username_changed_at INTEGER');
    // When a login token came from a Google login (ms); NULL = a password login. Lets a fresh Google login set a new password.
    if (!(this.db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).some((c) => c.name === 'google_at')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN google_at INTEGER');
    }
    // Cards listed before the market's "การ์ด" category (owner 2026-11-25) were filed under blacksmith stones: move them over.
    this.db.exec("UPDATE market_listings SET kind = 'card' WHERE kind = 'stone' AND json_extract(entry, '$.stone') LIKE 'card\\_%' ESCAPE '\\'");
    // Per-piece listings (owner 2026-11-29): gold per unit; NULL = a whole lot. Listings made before stay whole lots.
    if (!(this.db.prepare('PRAGMA table_info(market_listings)').all() as { name: string }[]).some((c) => c.name === 'unit_price')) {
      this.db.exec('ALTER TABLE market_listings ADD COLUMN unit_price INTEGER');
    }
    // The crystal market (server/crystal-market.ts): buy and sell orders (a sell order holds its crystals, a buy order
    // price × qty_left gold), every match (the chart is made from these), and gold waiting in claim boxes.
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS crystal_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        side TEXT NOT NULL,
        price INTEGER NOT NULL,
        qty INTEGER NOT NULL,
        qty_left INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        status TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS crystal_orders_book ON crystal_orders(status, side, price, id);
      CREATE INDEX IF NOT EXISTS crystal_orders_account ON crystal_orders(account_id, status);
      CREATE TABLE IF NOT EXISTS crystal_trades (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        buy_account INTEGER NOT NULL,
        sell_account INTEGER NOT NULL,
        price INTEGER NOT NULL,
        qty INTEGER NOT NULL,
        tax INTEGER NOT NULL,
        taker TEXT NOT NULL,
        at INTEGER NOT NULL,
        maker_told_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS crystal_trades_at ON crystal_trades(at, id);
      CREATE INDEX IF NOT EXISTS crystal_trades_untold ON crystal_trades(maker_told_at) WHERE maker_told_at IS NULL;
      CREATE TABLE IF NOT EXISTS crystal_payouts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        qty INTEGER NOT NULL,
        price INTEGER NOT NULL,
        gold INTEGER NOT NULL,
        tax INTEGER NOT NULL,
        at INTEGER NOT NULL,
        claimed_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS crystal_payouts_account ON crystal_payouts(account_id, claimed_at);
    `);
    // Every cash shop purchase (also what the per-account limits count).
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS cash_purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        char_id INTEGER,
        char_name TEXT NOT NULL,
        item TEXT NOT NULL,
        qty INTEGER NOT NULL,
        price INTEGER NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS cash_purchases_account ON cash_purchases(account_id, item);
    `);
    // Top-up requests by PromptPay (server/topup.ts, docs/systems/topup.md). This is also the book of every
    // top-up: it is NOT cleared when game data is wiped (docs/systems/server-ops.md) and has no foreign key,
    // so the close beta refund can be paid from it later. Amounts in satang. One open request per amount.
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS topups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        char_name TEXT NOT NULL,
        crystals INTEGER NOT NULL,
        bonus INTEGER NOT NULL,
        baht INTEGER NOT NULL,
        amount INTEGER NOT NULL,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        decided_at INTEGER,
        decided_by TEXT,
        confirmed_at INTEGER,
        confirmed_by TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS topups_open_amount ON topups(amount) WHERE status = 'pending';
      CREATE INDEX IF NOT EXISTS topups_account ON topups(account_id, status);
      -- Close beta refunds paid (once per account), also kept through a wipe.
      CREATE TABLE IF NOT EXISTS topup_refunds (
        account_id INTEGER PRIMARY KEY,
        crystals INTEGER NOT NULL,
        at INTEGER NOT NULL
      );
      -- Redeem codes (docs/systems/redeem-codes.md). code: upper case, unique. batch: codes made together.
      CREATE TABLE IF NOT EXISTS redeem_codes (
        id INTEGER PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        note TEXT NOT NULL DEFAULT '',
        batch TEXT,
        reward TEXT NOT NULL,
        start_at INTEGER,
        end_at INTEGER,
        per_account INTEGER NOT NULL,
        max_uses INTEGER,
        min_level INTEGER NOT NULL DEFAULT 0,
        created_before INTEGER,
        enabled INTEGER NOT NULL DEFAULT 1,
        used INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS redeem_codes_batch ON redeem_codes(batch);
      -- Who used a code. who = 'a:<account id>' (once per account) or 'c:<character id>' (once per character).
      CREATE TABLE IF NOT EXISTS redeem_uses (
        id INTEGER PRIMARY KEY,
        code_id INTEGER NOT NULL,
        who TEXT NOT NULL,
        account_id INTEGER NOT NULL,
        char_id INTEGER,
        username TEXT NOT NULL,
        char_name TEXT NOT NULL,
        at INTEGER NOT NULL,
        UNIQUE (code_id, who)
      );
      CREATE INDEX IF NOT EXISTS redeem_uses_account ON redeem_uses(code_id, account_id);
    `);
    // First-purchase bonus of the package (offered when asked; set to 0 at confirm if the account already had that package).
    if (!(this.db.prepare('PRAGMA table_info(topups)').all() as { name: string }[]).some((c) => c.name === 'first_bonus')) {
      this.db.exec('ALTER TABLE topups ADD COLUMN first_bonus INTEGER NOT NULL DEFAULT 0');
    }
    // Player bots (docs/systems/bots.md): the names the bots play under, kept every day like regulars. Not a character:
    // no account, no gold, no items, read by no leaderboard / market / mail / stats. Their names are reserved: no
    // real character may take one (characterNameTaken). 'retired' rows still hold the name until retired_at + 30 days.
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS bot_roster (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        class_id TEXT NOT NULL,
        level INTEGER NOT NULL,
        look TEXT NOT NULL DEFAULT '{}',
        habit TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        retired_at INTEGER,
        last_played INTEGER,
        was_online INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      -- Players who blocked a bot (PR 4, owner 2026-12-05: saved like real blocks, so one never vanishes on a restart).
      CREATE TABLE IF NOT EXISTS bot_blocks (
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        bot_id INTEGER NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (account_id, bot_id)
      );
      CREATE INDEX IF NOT EXISTS bot_blocks_bot ON bot_blocks(bot_id);
    `);
    // `alias` = the account id a bot's row in a friends window carries (PR 4, owner 2026-12-05): an id no account has,
    // below the highest one (a deleted Guest's), so it looks like any account's and new accounts never take it.
    if (!(this.db.prepare('PRAGMA table_info(bot_roster)').all() as { name: string }[]).some((c) => c.name === 'alias')) {
      this.db.exec('ALTER TABLE bot_roster ADD COLUMN alias INTEGER');
    }
    // Bot market (plan §12, server/bot-market.ts): `bot` = 1 on a listing the bots put up (never shown to players);
    // `bot_pull` = when the bots take it down (before its shown 48 h end). The seller is one system account
    // (`is_system`): no login, no character, left out of every account list and count.
    {
      const ml = (this.db.prepare('PRAGMA table_info(market_listings)').all() as { name: string }[]).map((c) => c.name);
      if (!ml.includes('bot')) this.db.exec('ALTER TABLE market_listings ADD COLUMN bot INTEGER NOT NULL DEFAULT 0');
      if (!ml.includes('bot_pull')) this.db.exec('ALTER TABLE market_listings ADD COLUMN bot_pull INTEGER');
      this.db.exec('CREATE INDEX IF NOT EXISTS market_bot ON market_listings(bot, status)');
      const ac = (this.db.prepare('PRAGMA table_info(accounts)').all() as { name: string }[]).map((c) => c.name);
      if (!ac.includes('is_system')) this.db.exec('ALTER TABLE accounts ADD COLUMN is_system INTEGER NOT NULL DEFAULT 0');
    }
    // Bots online at each sample, apart from `total` (which stays real players only).
    if (!(this.db.prepare('PRAGMA table_info(online_samples)').all() as { name: string }[]).some((c) => c.name === 'bots')) {
      this.db.exec('ALTER TABLE online_samples ADD COLUMN bots INTEGER NOT NULL DEFAULT 0');
    }
    // Admin roles the owner changed or added on the Permissions tab. 'gm' gets a row only once changed;
    // 'owner' never has one. `features` = JSON of only what differs from FEATURE_ROLES (feature → on/off).
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS admin_roles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        features TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL
      );
      -- Google accounts linked to game accounts (server/google.ts): one each way. Only what logging in
      -- needs is kept (privacy.html says so): Google's account id, the email and the display name.
      CREATE TABLE IF NOT EXISTS account_google (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        sub TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        linked_at INTEGER NOT NULL
      );
      -- Power data from real play (owner 2026-11-30, docs/systems/power.md): every boss-room end, and farm-map minutes and
      -- deaths by Power band, to set the recommended Power from. Owner can clear both in /admin.
      CREATE TABLE IF NOT EXISTS power_fights (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        boss TEXT NOT NULL,
        keys INTEGER NOT NULL,
        result TEXT NOT NULL,
        sec REAL NOT NULL,
        members TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS power_farm (
        zone TEXT NOT NULL,
        cls TEXT NOT NULL,
        band INTEGER NOT NULL,
        minutes INTEGER NOT NULL DEFAULT 0,
        deaths INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (zone, cls, band)
      );
    `);
    // The orb looks made in /admin are cosmetics too: put them in the list before anything reads owned or
    // worn cosmetics, hidden pieces or prices (those drop ids they don't know).
    registerOrbItems(this.orbItems().items);
    this.migrateLevelUpLook();
    this.resetRiderScale();
    // The owner's mystery box table (src/shared/mysteryBox.ts): in use from the start.
    setBoxConfig(this.boxOverrides());
  }

  /** The owner's mystery box changes (only what differs from the code; a bad stored value = none). */
  boxOverrides(): BoxOverrides {
    const v = this.getSetting(MYSTERY_BOX_SETTING);
    if (!v) return {};
    try {
      const o = cleanBoxOverrides(JSON.parse(v));
      return typeof o === 'string' ? {} : o;
    } catch {
      return {};
    }
  }

  /** Saves the owner's mystery box changes and puts them in use. */
  setBoxOverrides(o: BoxOverrides): void {
    this.setSetting(MYSTERY_BOX_SETTING, Object.keys(o).length ? JSON.stringify(o) : null);
    setBoxConfig(o);
  }

  close(): void {
    this.db.close();
  }

  // ------------------------------------------------------------ settings

  getSetting(key: string): string | null {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return r ? r.value : null;
  }

  /** null deletes the row (back to the default). */
  setSetting(key: string, value: string | null): void {
    if (value === null) this.db.prepare('DELETE FROM settings WHERE key = ?').run(key);
    else this.db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(key, value, Date.now());
  }

  // ------------------------------------------------------------ treasure chests (server/channels.ts)

  /** One channel's saved chests (undefined: none, or a row that can't be read; bad entries are dropped). */
  chestState(key: string): ChestSave | undefined {
    const r = this.db.prepare('SELECT state FROM chest_state WHERE key = ?').get(key) as { state: string } | undefined;
    if (!r) return undefined;
    try {
      const o = JSON.parse(r.state) as ChestSave;
      return {
        gone: o.gone.filter(([id, at]) => typeof id === 'string' && Number.isFinite(at)),
        spots: o.spots.filter(([id, s]) => typeof id === 'string' && Number.isFinite(s?.x) && Number.isFinite(s.z) && typeof s.opened === 'boolean'),
      };
    } catch {
      return undefined;
    }
  }

  setChestState(key: string, state: ChestSave): void {
    this.db.prepare('INSERT INTO chest_state (key, state, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at')
      .run(key, JSON.stringify(state), Date.now());
  }

  // ------------------------------------------------------------ news (server/news.ts, tools/add-news.ts)

  /** Changes whenever a note or a news switch changes; the server polls it to tell players online (it also works for a write from another process). */
  newsRev(): string {
    return this.getSetting('news_rev') ?? '0';
  }

  private newsBump(): void {
    this.setSetting('news_rev', String(Number(this.newsRev()) + 1));
  }

  newsSwitches(): NewsSwitches {
    const out = { ...NEWS_SWITCHES_DEFAULT };
    try {
      const o = JSON.parse(this.getSetting('news_switches') ?? '{}') as Partial<NewsSwitches>;
      if (typeof o.button === 'boolean') out.button = o.button;
      if (typeof o.autopop === 'boolean') out.autopop = o.autopop;
    } catch {
      // damaged value: the code's switches
    }
    return out;
  }

  /** The landing page's close beta window + news switch (src/shared/landing.ts); settings key `landing` holds only what differs from the code. */
  landingConfig(): LandingConfig {
    const out = { ...LANDING_DEFAULT };
    try {
      const o = JSON.parse(this.getSetting('landing') ?? '{}') as Partial<LandingConfig>;
      if (typeof o.start === 'number' && Number.isFinite(o.start)) out.start = o.start;
      if (typeof o.end === 'number' && Number.isFinite(o.end)) out.end = o.end;
      if (typeof o.news === 'boolean') out.news = o.news;
      if (typeof o.apex === 'boolean') out.apex = o.apex;
      if (typeof o.gallery === 'boolean') out.gallery = o.gallery;
    } catch {
      // damaged value: the code's window
    }
    return out;
  }

  setLandingConfig(c: LandingConfig): void {
    const diff: Partial<LandingConfig> = {};
    for (const k of ['start', 'end', 'news', 'apex', 'gallery'] as const) if (c[k] !== LANDING_DEFAULT[k]) (diff as Record<string, unknown>)[k] = c[k];
    this.setSetting('landing', Object.keys(diff).length ? JSON.stringify(diff) : null);
  }

  /** Stores only what differs from the code. */
  setNewsSwitches(sw: NewsSwitches): void {
    this.transaction(() => {
      const diff: Partial<NewsSwitches> = {};
      if (sw.button !== NEWS_SWITCHES_DEFAULT.button) diff.button = sw.button;
      if (sw.autopop !== NEWS_SWITCHES_DEFAULT.autopop) diff.autopop = sw.autopop;
      this.setSetting('news_switches', Object.keys(diff).length ? JSON.stringify(diff) : null);
      this.newsBump();
    });
  }

  /** The newest visible notes (what the players see). */
  newsVisible(limit = NEWS_SHOW): NewsNote[] {
    const rows = this.db.prepare('SELECT id, created_at, title, lines FROM news WHERE hidden = 0 ORDER BY created_at DESC, id DESC LIMIT ?').all(limit) as
      { id: number; created_at: number; title: string; lines: string }[];
    return rows.map((r) => ({ id: r.id, at: r.created_at, title: r.title, lines: JSON.parse(r.lines) as string[] }));
  }

  newsAll(): AdminNewsNote[] {
    const rows = this.db.prepare('SELECT id, created_at, updated_at, title, lines, hidden, author FROM news ORDER BY created_at DESC, id DESC LIMIT ?').all(NEWS_ADMIN_LIST) as
      { id: number; created_at: number; updated_at: number; title: string; lines: string; hidden: number; author: string }[];
    return rows.map((r) => ({ id: r.id, at: r.created_at, updatedAt: r.updated_at, title: r.title, lines: JSON.parse(r.lines) as string[], hidden: r.hidden === 1, author: r.author }));
  }

  newsGet(id: number): AdminNewsNote | undefined {
    return this.newsAll().find((n) => n.id === id);
  }

  /** Adds a note (already cleaned). With a `key` that exists, nothing is added and null is returned. */
  newsAdd(title: string, lines: string[], author: string, key: string | null = null, at = Date.now()): number | null {
    return this.transaction(() => {
      if (key !== null && this.db.prepare('SELECT 1 FROM news WHERE key = ?').get(key)) return null;
      const r = this.db.prepare('INSERT INTO news (key, created_at, updated_at, title, lines, hidden, author) VALUES (?, ?, ?, ?, ?, 0, ?)')
        .run(key, at, at, title, JSON.stringify(lines), author);
      this.newsBump();
      return Number(r.lastInsertRowid);
    });
  }

  /** Changes a note's text and/or whether it is hidden; false when it does not exist. */
  newsEdit(id: number, patch: { title?: string; lines?: string[]; hidden?: boolean }): boolean {
    return this.transaction(() => {
      const cur = this.db.prepare('SELECT title, lines, hidden FROM news WHERE id = ?').get(id) as { title: string; lines: string; hidden: number } | undefined;
      if (!cur) return false;
      this.db.prepare('UPDATE news SET title = ?, lines = ?, hidden = ?, updated_at = ? WHERE id = ?')
        .run(patch.title ?? cur.title, patch.lines ? JSON.stringify(patch.lines) : cur.lines, patch.hidden === undefined ? cur.hidden : patch.hidden ? 1 : 0, Date.now(), id);
      this.newsBump();
      return true;
    });
  }

  newsDelete(id: number): boolean {
    return this.transaction(() => {
      const n = Number(this.db.prepare('DELETE FROM news WHERE id = ?').run(id).changes);
      if (n) this.newsBump();
      return n === 1;
    });
  }

  // ------------------------------------------------------------ map layouts (server/admin-maps.ts)

  /** A zone's draft: `rev` is the published revision it was started from. */
  mapDraft(zoneId: string): MapLayoutRow | undefined {
    return this.mapRow(this.db.prepare("SELECT * FROM map_layouts WHERE zone_id = ? AND status = 'draft'").get(zoneId));
  }

  /** The newest published layout of a zone, or the one with this revision. */
  mapPublished(zoneId: string, rev?: number): MapLayoutRow | undefined {
    return this.mapRow(rev === undefined
      ? this.db.prepare("SELECT * FROM map_layouts WHERE zone_id = ? AND status = 'published' ORDER BY rev DESC LIMIT 1").get(zoneId)
      : this.db.prepare("SELECT * FROM map_layouts WHERE zone_id = ? AND status = 'published' AND rev = ?").get(zoneId, rev));
  }

  /** The newest published layout of every zone that has one. */
  publishedMaps(): MapLayoutRow[] {
    const rows = this.db.prepare(`SELECT m.* FROM map_layouts m
      WHERE m.status = 'published' AND m.rev = (SELECT MAX(rev) FROM map_layouts WHERE zone_id = m.zone_id AND status = 'published')`).all();
    return rows.map((r) => this.mapRow(r)!);
  }

  /** The published revisions of a zone, newest first (without their JSON). */
  mapRevisions(zoneId: string): Omit<MapLayoutRow, 'json'>[] {
    const rows = this.db.prepare("SELECT id, zone_id, rev, status, author, note, updated_at, length(json) AS bytes FROM map_layouts WHERE zone_id = ? AND status = 'published' ORDER BY rev DESC").all(zoneId) as
      { id: number; zone_id: string; rev: number; status: 'published'; author: string; note: string; updated_at: number; bytes: number }[];
    return rows.map((r) => ({ id: r.id, zoneId: r.zone_id, rev: r.rev, status: r.status, author: r.author, note: r.note, updatedAt: r.updated_at, bytes: r.bytes }));
  }

  /** Saves a zone's draft over the old one. `baseRev` = the published revision it was edited from. */
  saveMapDraft(zoneId: string, baseRev: number, json: string, author: string, note: string): void {
    this.db.prepare(`INSERT INTO map_layouts (zone_id, rev, json, status, author, note, updated_at) VALUES (?, ?, ?, 'draft', ?, ?, ?)
      ON CONFLICT(zone_id) WHERE status = 'draft' DO UPDATE SET rev = excluded.rev, json = excluded.json, author = excluded.author, note = excluded.note, updated_at = excluded.updated_at`)
      .run(zoneId, baseRev, json, author, note, Date.now());
  }

  /**
   * Adds the next published revision of a zone (the JSON must already carry that number, see nextMapRev) and drops the
   * oldest ones beyond MAP_KEEP_REVS. Returns the new revision.
   */
  publishMap(zoneId: string, mapOf: (rev: number) => string, author: string, note: string, bundledRev = 0): number {
    return this.transaction(() => {
      const rev = this.nextMapRev(zoneId, bundledRev);
      this.db.prepare("INSERT INTO map_layouts (zone_id, rev, json, status, author, note, updated_at) VALUES (?, ?, ?, 'published', ?, ?, ?)")
        .run(zoneId, rev, mapOf(rev), author, note, Date.now());
      this.db.prepare(`DELETE FROM map_layouts WHERE zone_id = ? AND status = 'published'
        AND rev NOT IN (SELECT rev FROM map_layouts WHERE zone_id = ? AND status = 'published' ORDER BY rev DESC LIMIT ?)`).run(zoneId, zoneId, MAP_KEEP_REVS);
      return rev;
    });
  }

  /** The revision the next publish of a zone gets: above every published one and above the rev inside the JSON that ships with the game (`atLeast`), so a rev names one layout only. */
  nextMapRev(zoneId: string, atLeast = 0): number {
    const r = this.db.prepare("SELECT MAX(rev) AS m FROM map_layouts WHERE zone_id = ? AND status = 'published'").get(zoneId) as { m: number | null };
    return Math.max(r.m ?? 0, atLeast) + 1;
  }

  // ------------------------------------------------------------ maps made in the editor (custom_zones)

  customZones(): CustomZoneRow[] {
    return (this.db.prepare('SELECT * FROM custom_zones ORDER BY created_at').all() as { id: string; def: string; status: 'live' | 'hidden'; author: string; created_at: number; updated_at: number }[])
      .map((r) => ({ id: r.id, def: r.def, status: r.status, author: r.author, createdAt: r.created_at, updatedAt: r.updated_at }));
  }

  customZone(id: string): CustomZoneRow | undefined {
    return this.customZones().find((r) => r.id === id);
  }

  /** A new editor-made map: its settings and its first draft, in one go. */
  createCustomZone(id: string, def: string, draftJson: string, author: string): void {
    this.transaction(() => {
      const t = Date.now();
      this.db.prepare("INSERT INTO custom_zones (id, def, status, author, created_at, updated_at) VALUES (?, ?, 'live', ?, ?, ?)").run(id, def, author, t, t);
      this.saveMapDraft(id, 0, draftJson, author, 'สร้างแมพใหม่');
    });
  }

  updateCustomZone(id: string, fields: { def?: string; status?: 'live' | 'hidden' }): void {
    const row = this.customZone(id);
    if (!row) return;
    this.db.prepare('UPDATE custom_zones SET def = ?, status = ?, updated_at = ? WHERE id = ?').run(fields.def ?? row.def, fields.status ?? row.status, Date.now(), id);
  }

  /** Deletes an editor-made map for good: its settings, draft and every published revision. */
  deleteCustomZone(id: string): void {
    this.transaction(() => {
      this.db.prepare('DELETE FROM map_layouts WHERE zone_id = ?').run(id);
      this.db.prepare('DELETE FROM custom_zones WHERE id = ?').run(id);
    });
  }

  // ------------------------------------------------------------ rig layouts (server/admin-rigs.ts)

  rigDraft(rigId: string): RigLayoutRow | undefined {
    return this.rigRow(this.db.prepare("SELECT * FROM rig_layouts WHERE rig_id = ? AND status = 'draft'").get(rigId));
  }

  /** The newest published layout of a rig, or the one with this revision. */
  rigPublished(rigId: string, rev?: number): RigLayoutRow | undefined {
    return this.rigRow(rev === undefined
      ? this.db.prepare("SELECT * FROM rig_layouts WHERE rig_id = ? AND status = 'published' ORDER BY rev DESC LIMIT 1").get(rigId)
      : this.db.prepare("SELECT * FROM rig_layouts WHERE rig_id = ? AND status = 'published' AND rev = ?").get(rigId, rev));
  }

  /** The published revisions of a rig, newest first (without their JSON). */
  rigRevisions(rigId: string): Omit<RigLayoutRow, 'json'>[] {
    const rows = this.db.prepare("SELECT id, rig_id, rev, status, author, note, updated_at, length(json) AS bytes FROM rig_layouts WHERE rig_id = ? AND status = 'published' ORDER BY rev DESC").all(rigId) as
      { id: number; rig_id: string; rev: number; status: 'published'; author: string; note: string; updated_at: number; bytes: number }[];
    return rows.map((r) => ({ id: r.id, rigId: r.rig_id, rev: r.rev, status: r.status, author: r.author, note: r.note, updatedAt: r.updated_at, bytes: r.bytes }));
  }

  /** Saves a rig's draft over the old one. `baseRev` = the published revision it was edited from (0 = the file). */
  saveRigDraft(rigId: string, baseRev: number, json: string, author: string, note: string): void {
    this.db.prepare(`INSERT INTO rig_layouts (rig_id, rev, json, status, author, note, updated_at) VALUES (?, ?, ?, 'draft', ?, ?, ?)
      ON CONFLICT(rig_id) WHERE status = 'draft' DO UPDATE SET rev = excluded.rev, json = excluded.json, author = excluded.author, note = excluded.note, updated_at = excluded.updated_at`)
      .run(rigId, baseRev, json, author, note, Date.now());
  }

  /** Throws away a rig's draft (the editor then starts from the newest published layout). */
  deleteRigDraft(rigId: string): void {
    this.db.prepare("DELETE FROM rig_layouts WHERE rig_id = ? AND status = 'draft'").run(rigId);
  }

  /** Adds the next published revision of a rig and drops the oldest beyond RIG_KEEP_REVS. Returns the new revision. */
  publishRig(rigId: string, json: string, author: string, note: string): number {
    return this.transaction(() => {
      const r = this.db.prepare("SELECT MAX(rev) AS m FROM rig_layouts WHERE rig_id = ? AND status = 'published'").get(rigId) as { m: number | null };
      const rev = (r.m ?? 0) + 1;
      this.db.prepare("INSERT INTO rig_layouts (rig_id, rev, json, status, author, note, updated_at) VALUES (?, ?, ?, 'published', ?, ?, ?)")
        .run(rigId, rev, json, author, note, Date.now());
      this.db.prepare(`DELETE FROM rig_layouts WHERE rig_id = ? AND status = 'published'
        AND rev NOT IN (SELECT rev FROM rig_layouts WHERE rig_id = ? AND status = 'published' ORDER BY rev DESC LIMIT ?)`).run(rigId, rigId, RIG_KEEP_REVS);
      return rev;
    });
  }

  private rigRow(r: unknown): RigLayoutRow | undefined {
    const x = r as { id: number; rig_id: string; rev: number; json: string; status: 'draft' | 'published'; author: string; note: string; updated_at: number } | undefined;
    return x && { id: x.id, rigId: x.rig_id, rev: x.rev, json: x.json, status: x.status, author: x.author, note: x.note, updatedAt: x.updated_at };
  }

  private mapRow(r: unknown): MapLayoutRow | undefined {
    const x = r as { id: number; zone_id: string; rev: number; json: string; status: 'draft' | 'published'; author: string; note: string; updated_at: number } | undefined;
    return x && { id: x.id, zoneId: x.zone_id, rev: x.rev, json: x.json, status: x.status, author: x.author, note: x.note, updatedAt: x.updated_at };
  }

  /** The countdown texts players see before a restart / shutdown (owner's wording, else the default). */
  /** The server-wide enhancement orb look (DEFAULT_ORB_LOOK until the owner saves one). */
  orbLook(): OrbLook {
    const v = this.getSetting(ORB_LOOK_SETTING);
    if (v === null) return { ...DEFAULT_ORB_LOOK };
    try {
      // Checked again so a hand-edited row can never send a broken look.
      return checkOrbLook(JSON.parse(v)).look ?? { ...DEFAULT_ORB_LOOK };
    } catch {
      return { ...DEFAULT_ORB_LOOK };
    }
  }

  /** Saves the server-wide orb look (the default itself is stored as no row). */
  setOrbLook(look: OrbLook): void {
    this.setSetting(ORB_LOOK_SETTING, sameOrbLook(look, DEFAULT_ORB_LOOK) ? null : JSON.stringify(look));
  }

  /** The server-wide cosmetic tuning: only the changes from the code defaults ({} until the owner saves some). */
  cosTuning(): CosTuning {
    const v = this.getSetting(COS_TUNING_SETTING);
    if (v === null) return {};
    try {
      // Checked again, leniently: a cosmetic or field the code no longer knows is dropped, the rest kept.
      return checkCosTuning(JSON.parse(v), false).tuning ?? {};
    } catch {
      return {};
    }
  }

  /**
   * Owner 2026-11-25: the level-up look moved from the balance tab (fxLayer.lu*) to the cyan level-up cosmetic.
   * Whatever was saved there becomes that piece's values, and the old keys are taken out of the saved balance in
   * the same transaction, so this runs once (a later reset of the piece is never undone by it). True if it moved anything.
   */
  migrateLevelUpLook(): boolean {
    const raw = this.getSetting(BALANCE_SETTING);
    if (!raw) return false;
    let o: Record<string, unknown>;
    try {
      o = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return false;
    }
    const fx = o && typeof o === 'object' ? (o.fxLayer as Record<string, unknown> | undefined) : undefined;
    if (!fx || typeof fx !== 'object' || Array.isArray(fx)) return false;
    const old = Object.keys(OLD_LEVELUP_KEYS).filter((k) => k in fx);
    if (!old.length) return false;
    const moved = levelUpFromOldBalance(fx);
    this.transaction(() => {
      if (Object.keys(moved).length) {
        const t = this.cosTuning();
        this.setCosTuning(checkCosTuning({ ...t, [OLD_LEVELUP_PIECE]: { ...t[OLD_LEVELUP_PIECE], ...moved } }, false).tuning ?? t);
      }
      for (const k of old) delete fx[k];
      if (!Object.keys(fx).length) delete o.fxLayer;
      this.setSetting(BALANCE_SETTING, Object.keys(o).length ? JSON.stringify(o) : null);
    });
    console.log(`[db] level-up look moved from the balance tab to ${OLD_LEVELUP_PIECE}: ${JSON.stringify(moved)}`);
    return true;
  }

  /**
   * Owner 2026-11-29: riding drew the character bigger than on foot (the per-class ride scale was tuned for the
   * old, smaller sitting pictures; the code default is now 1). Clears every mount's saved riderSword / riderMage /
   * riderGunslinger once, marked by RIDER_RESET_SETTING, so a value the owner sets afterwards is kept. True if it cleared any.
   */
  resetRiderScale(): boolean {
    if (this.getSetting(RIDER_RESET_SETTING) !== null) return false;
    const t = this.cosTuning();
    let cleared = 0;
    for (const id of Object.keys(t)) {
      const v = { ...t[id] };
      for (const k of RIDER_KEYS) if (k in v) { delete v[k]; cleared++; }
      if (Object.keys(v).length) t[id] = v;
      else delete t[id];
    }
    this.transaction(() => {
      if (cleared) this.setCosTuning(t);
      this.setSetting(RIDER_RESET_SETTING, '1');
    });
    if (cleared) console.log(`[db] ride scale reset to the code default (${cleared} saved values cleared)`);
    return cleared > 0;
  }

  /** Saves the server-wide cosmetic tuning (already clean; nothing changed is stored as no row). */
  setCosTuning(t: CosTuning): void {
    this.setSetting(COS_TUNING_SETTING, Object.keys(t).length ? JSON.stringify(t) : null);
  }

  /** The server-wide per-facing animation fixes (src/shared/animTuning.ts): only changes ({} until the owner saves some). */
  animTuning(): AnimTuning {
    const v = this.getSetting(ANIM_TUNING_SETTING);
    if (v === null) return {};
    try {
      return checkAnimTuning(JSON.parse(v), false).tuning ?? {};
    } catch {
      return {};
    }
  }

  /** Saves them (already clean; none = no row). */
  setAnimTuning(t: AnimTuning): void {
    this.setSetting(ANIM_TUNING_SETTING, Object.keys(t).length ? JSON.stringify(t) : null);
  }

  /** Per-cosmetic shop settings (hidden, diamond price): only what differs from the code ({} = all shown, no prices). */
  cosShop(): CosShop {
    const v = this.getSetting(COS_SHOP_SETTING);
    if (v === null) return {};
    try {
      // Checked again, leniently: a cosmetic the code no longer knows is dropped, the rest kept.
      return checkCosShop(JSON.parse(v), false).shop ?? {};
    } catch {
      return {};
    }
  }

  /** Saves the shop settings (already clean; nothing set is stored as no row). */
  setCosShop(shop: CosShop): void {
    this.setSetting(COS_SHOP_SETTING, Object.keys(shop).length ? JSON.stringify(shop) : null);
  }

  /** The orb looks made in /admin (src/shared/orbItems.ts); none until someone adds one. */
  orbItems(): OrbItems {
    const v = this.getSetting(ORB_ITEMS_SETTING);
    if (v === null) return { next: 1, items: [] };
    try {
      // Checked again, leniently: a broken piece is dropped, the rest kept.
      return checkOrbItems(JSON.parse(v), false).items ?? { next: 1, items: [] };
    } catch {
      return { next: 1, items: [] };
    }
  }

  /** Saves the orb looks (already clean) and puts them into the cosmetic list. */
  setOrbItems(items: OrbItems): void {
    this.setSetting(ORB_ITEMS_SETTING, items.items.length || items.next > 1 ? JSON.stringify(items) : null);
    registerOrbItems(items.items);
  }

  /** The server-wide card tuning: only the changes from the code defaults ({} until the owner saves some). */
  cardTuning(): CardTuning {
    const v = this.getSetting(CARD_TUNING_SETTING);
    if (v === null) return {};
    try {
      // Checked again, leniently: a card or number the code no longer knows is dropped, the rest kept.
      return checkCardTuning(JSON.parse(v), false).tuning ?? {};
    } catch {
      return {};
    }
  }

  /** The server-wide game balance: only the changes from the code ({} until someone saves some). */
  balance(): BalanceTuning {
    const v = this.getSetting(BALANCE_SETTING);
    if (v === null) return {};
    try {
      // Checked again, leniently: anything the code no longer accepts is dropped, the rest kept.
      return checkBalance(JSON.parse(v), false).tuning ?? {};
    } catch {
      return {};
    }
  }

  /** Saves the server-wide card tuning (already clean; nothing changed is stored as no row). */
  setCardTuning(t: CardTuning): void {
    this.setSetting(CARD_TUNING_SETTING, t.cards || t.nums ? JSON.stringify(t) : null);
  }

  /** Saves the server-wide game balance (already clean; no changes is stored as no row). */
  setBalance(t: BalanceTuning): void {
    this.setSetting(BALANCE_SETTING, Object.keys(t).length ? JSON.stringify(t) : null);
  }

  /**
   * Rewrites every saved item, in one transaction (the item stat multipliers): characters, stashes and market
   * listings of every status (the claim box too), whose searchable stats are redone. `fix` gets a row's JSON
   * and returns the new JSON, or null when nothing changed; `stats` gives a listing entry's searchable stats.
   * Returns how many rows changed.
   */
  /** Whether any character, stash or market listing is saved (the T1 start-up pass skips its backup on an empty database). */
  hasSavedItems(): boolean {
    return !!(this.db.prepare('SELECT 1 FROM characters LIMIT 1').get() ?? this.db.prepare('SELECT 1 FROM stashes LIMIT 1').get() ?? this.db.prepare('SELECT 1 FROM market_listings LIMIT 1').get());
  }

  rewriteSavedItems(fix: (json: string) => string | null, stats: (entry: string) => Record<string, number>): { characters: number; stashes: number; listings: number } {
    return this.transaction(() => {
      const out = { characters: 0, stashes: 0, listings: 0 };
      const setChar = this.db.prepare('UPDATE characters SET data = ? WHERE id = ?');
      for (const r of this.db.prepare('SELECT id, data FROM characters').all() as { id: number; data: string }[]) {
        const n = fix(r.data);
        if (n !== null) { setChar.run(n, r.id); out.characters++; }
      }
      const setStash = this.db.prepare('UPDATE stashes SET data = ? WHERE account_id = ?');
      for (const r of this.db.prepare('SELECT account_id, data FROM stashes').all() as { account_id: number; data: string }[]) {
        const n = fix(r.data);
        if (n !== null) { setStash.run(n, r.account_id); out.stashes++; }
      }
      const setEntry = this.db.prepare('UPDATE market_listings SET entry = ? WHERE id = ?');
      const clearStats = this.db.prepare('DELETE FROM market_listing_stats WHERE listing_id = ?');
      const putStat = this.db.prepare('INSERT INTO market_listing_stats (listing_id, stat, value) VALUES (?, ?, ?)');
      for (const r of this.db.prepare('SELECT id, entry FROM market_listings').all() as { id: number; entry: string }[]) {
        const n = fix(r.entry);
        if (n === null) continue;
        setEntry.run(n, r.id);
        clearStats.run(r.id);
        for (const [stat, value] of Object.entries(stats(n))) if (value) putStat.run(r.id, stat, value);
        out.listings++;
      }
      return out;
    });
  }

  shutdownTexts(): Record<ShutdownMode, string> {
    const get = (mode: ShutdownMode): string => {
      const v = this.getSetting(SHUTDOWN_TEXT_KEY[mode]);
      // Checked again so a hand-edited row can never break the countdown.
      return v !== null && !checkShutdownText(v).error ? v : DEFAULT_SHUTDOWN_TEXT[mode];
    };
    return { restart: get('restart'), shutdown: get('shutdown') };
  }

  // ------------------------------------------------------------ accounts

  /** A real (non-guest) account by name. */
  findAccount(username: string): AccountRow | undefined {
    return this.db.prepare('SELECT id, username, pass_hash FROM accounts WHERE username = ? AND is_guest = 0 AND is_system = 0').get(username) as AccountRow | undefined;
  }

  private usernameTaken(username: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username);
  }

  /** Returns the new account id, or null if the username is taken. */
  createAccount(username: string, passHash: string): number | null {
    if (this.usernameTaken(username)) return null;
    const r = this.db.prepare('INSERT INTO accounts (username, pass_hash, created_at) VALUES (?, ?, ?)').run(username, passHash, Date.now());
    return Number(r.lastInsertRowid);
  }

  // ------------------------------------------------------------ Google login (server/google.ts)

  /** The game account a Google account is linked to. */
  accountByGoogle(sub: string): { id: number; username: string; guest: boolean } | undefined {
    const r = this.db.prepare('SELECT a.id, a.username, a.is_guest FROM account_google g JOIN accounts a ON a.id = g.account_id WHERE g.sub = ?')
      .get(sub) as { id: number; username: string; is_guest: number } | undefined;
    return r && { id: r.id, username: r.username, guest: r.is_guest === 1 };
  }

  /** The Google account linked to a game account (email and name), if any. */
  googleOf(accountId: number): { email: string; name: string; linkedAt: number } | undefined {
    const r = this.db.prepare('SELECT email, name, linked_at FROM account_google WHERE account_id = ?').get(accountId) as
      { email: string; name: string; linked_at: number } | undefined;
    return r && { email: r.email, name: r.name, linkedAt: r.linked_at };
  }

  /** Every linked account, for the admin page. */
  googleLinks(): { accountId: number; username: string; email: string; name: string; linkedAt: number }[] {
    return (this.db.prepare(`SELECT g.account_id, a.username, g.email, g.name, g.linked_at FROM account_google g
      JOIN accounts a ON a.id = g.account_id ORDER BY g.linked_at DESC`).all() as
      { account_id: number; username: string; email: string; name: string; linked_at: number }[])
      .map((r) => ({ accountId: r.account_id, username: r.username, email: r.email, name: r.name, linkedAt: r.linked_at }));
  }

  /** Links Google to a real account. False when either side is already linked. */
  linkGoogle(accountId: number, g: { sub: string; email: string; name: string }): boolean {
    const r = this.db.prepare(`INSERT OR IGNORE INTO account_google (account_id, sub, email, name, linked_at)
      SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM accounts WHERE id = ? AND is_guest = 0 AND is_system = 0)`)
      .run(accountId, g.sub, g.email, g.name, Date.now(), accountId);
    return r.changes > 0;
  }

  /** Refreshes the email / name Google gave on a later login. */
  touchGoogle(sub: string, email: string, name: string): void {
    this.db.prepare('UPDATE account_google SET email = ?, name = ? WHERE sub = ?').run(email, name, sub);
  }

  unlinkGoogle(accountId: number): boolean {
    return this.db.prepare('DELETE FROM account_google WHERE account_id = ?').run(accountId).changes > 0;
  }

  /** Ids of every account that can log in with a password (the admin accounts table's 🔑). */
  passwordAccounts(): Set<number> {
    return new Set((this.db.prepare("SELECT id FROM accounts WHERE is_guest = 0 AND is_system = 0 AND pass_hash LIKE 'scrypt$%'").all() as { id: number }[]).map((r) => r.id));
  }

  /** True when the account can log in with a password (Google-only accounts and guests have none). */
  hasPassword(accountId: number): boolean {
    const r = this.db.prepare('SELECT pass_hash FROM accounts WHERE id = ?').get(accountId) as { pass_hash: string } | undefined;
    return !!r?.pass_hash.startsWith('scrypt$');
  }

  /**
   * A new account that logs in with Google only (no password), or — `guestId` set — that guest
   * becoming it, character and all (its login tokens end). In one transaction. Returns the account id,
   * or null when the username is taken, the Google account got linked meanwhile, or the guest is gone.
   */
  createGoogleAccount(username: string, g: { sub: string; email: string; name: string }, guestId: number | null = null): number | null {
    if (this.usernameTaken(username)) return null;
    return this.transaction(() => {
      if (this.db.prepare('SELECT 1 FROM account_google WHERE sub = ?').get(g.sub)) return null;
      let id: number;
      if (guestId !== null) {
        const n = this.db.prepare("UPDATE accounts SET username = ?, pass_hash = '', is_guest = 0, last_online = NULL WHERE id = ? AND is_guest = 1")
          .run(username, guestId).changes;
        if (!n) return null;
        this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(guestId);
        id = guestId;
      } else {
        id = Number(this.db.prepare("INSERT INTO accounts (username, pass_hash, created_at) VALUES (?, '', ?)").run(username, Date.now()).lastInsertRowid);
      }
      this.db.prepare('INSERT INTO account_google (account_id, sub, email, name, linked_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, g.sub, g.email, g.name, Date.now());
      return id;
    });
  }

  // ------------------------------------------------------------ guests

  /**
   * Makes a guest: a temporary account (with a name nobody can type at the login form, and no
   * password) holding one new character.
   */
  createGuest(guestKey: string, data: CharacterData): { accountId: number; character: CharacterSummary } {
    this.db.exec('BEGIN');
    try {
      const now = Date.now();
      const r = this.db.prepare('INSERT INTO accounts (username, pass_hash, created_at, is_guest, last_online) VALUES (?, ?, ?, 1, ?)')
        .run(`guest:${guestKey}`, '', now, now);
      const accountId = Number(r.lastInsertRowid);
      const character = this.createCharacter(accountId, data);
      this.db.exec('COMMIT');
      return { accountId, character };
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /**
   * Turns a guest into a real account — same account id, so its character comes along — and ends
   * the guest's login tokens. Returns false if it isn't a guest (any more) or the username is taken.
   */
  upgradeGuest(accountId: number, username: string, passHash: string): boolean {
    if (this.usernameTaken(username)) return false;
    this.db.exec('BEGIN');
    try {
      const n = this.db.prepare('UPDATE accounts SET username = ?, pass_hash = ?, is_guest = 0, last_online = NULL WHERE id = ? AND is_guest = 1')
        .run(username, passHash, accountId).changes;
      if (n) this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
      this.db.exec('COMMIT');
      return n > 0;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  isGuestAccount(accountId: number): boolean {
    return !!this.db.prepare('SELECT 1 FROM accounts WHERE id = ? AND is_guest = 1').get(accountId);
  }

  /** Deletes a guest with its character and login tokens (does nothing to a real account). */
  deleteGuest(accountId: number): void {
    this.db.prepare('DELETE FROM accounts WHERE id = ? AND is_guest = 1').run(accountId);
  }

  /**
   * Remembers that the account is playing right now: a guest's expiry counts from the last time this
   * was set, and the admin page shows it as "last online".
   */
  touchOnline(accountId: number, now = Date.now()): void {
    this.db.prepare('UPDATE accounts SET last_online = ? WHERE id = ?').run(now, accountId);
  }

  /** Deletes guests not online for GUEST_TTL_MS, never one listed in `online`. Returns how many went. */
  deleteStaleGuests(online: Iterable<number>, now = Date.now()): number {
    const keep = new Set(online);
    const rows = this.db.prepare('SELECT id FROM accounts WHERE is_guest = 1 AND COALESCE(last_online, created_at) < ?')
      .all(now - GUEST_TTL_MS) as { id: number }[];
    let n = 0;
    for (const r of rows) {
      if (keep.has(r.id)) continue;
      this.deleteGuest(r.id);
      n++;
    }
    return n;
  }

  // ------------------------------------------------------------ sessions

  /** `googleAt`: the token came from a Google login at that time (a fresh one may set a new password without the old). */
  createSession(token: string, accountId: number, expiresAt: number, googleAt: number | null = null): void {
    this.db.prepare('INSERT INTO sessions (token, account_id, expires_at, google_at) VALUES (?, ?, ?, ?)').run(token, accountId, expiresAt, googleAt);
  }

  /** When this token's Google login happened (null = not a Google login, or already used for a password reset). */
  sessionGoogleAt(token: string): number | null {
    const r = this.db.prepare('SELECT google_at FROM sessions WHERE token = ?').get(token) as { google_at: number | null } | undefined;
    return r?.google_at ?? null;
  }

  // ------------------------------------------------------------ account settings by the player (server/account-api.ts)

  /** The stored password hash ('' = none), or undefined for no such real account. */
  passHash(accountId: number): string | undefined {
    const r = this.db.prepare('SELECT pass_hash FROM accounts WHERE id = ? AND is_guest = 0').get(accountId) as { pass_hash: string } | undefined;
    return r?.pass_hash;
  }

  /**
   * A new password for a real account. `expect`: 'none' = only while it has none (a Google-only account's
   * first one), else the hash it must still have (so two changes at once can't both win). Every other login
   * token of the account ends; `keepToken` (the one asking) stays, no longer counting as a fresh Google login.
   */
  replacePassword(accountId: number, passHash: string, expect: 'none' | string, keepToken: string): boolean {
    return this.transaction(() => {
      const n = expect === 'none'
        ? this.db.prepare("UPDATE accounts SET pass_hash = ? WHERE id = ? AND is_guest = 0 AND pass_hash NOT LIKE 'scrypt$%'").run(passHash, accountId).changes
        : this.db.prepare('UPDATE accounts SET pass_hash = ? WHERE id = ? AND is_guest = 0 AND pass_hash = ?').run(passHash, accountId, expect).changes;
      if (!n) return false;
      this.db.prepare('DELETE FROM sessions WHERE account_id = ? AND token != ?').run(accountId, keepToken);
      this.db.prepare('UPDATE sessions SET google_at = NULL WHERE token = ?').run(keepToken);
      return true;
    });
  }

  usernameChangedAt(accountId: number): number | null {
    const r = this.db.prepare('SELECT username_changed_at FROM accounts WHERE id = ?').get(accountId) as { username_changed_at: number | null } | undefined;
    return r?.username_changed_at ?? null;
  }

  /**
   * The owner of a real account renames it (in one transaction: the name is checked again there; the
   * account's own name in other letter case counts as free). 'taken' = someone has it.
   */
  renameAccount(accountId: number, username: string, now = Date.now()): 'ok' | 'taken' | 'gone' {
    return this.transaction(() => {
      if (this.db.prepare('SELECT 1 FROM accounts WHERE username = ? AND id != ?').get(username, accountId)) return 'taken';
      try {
        const n = this.db.prepare('UPDATE accounts SET username = ?, username_changed_at = ? WHERE id = ? AND is_guest = 0').run(username, now, accountId).changes;
        return n ? 'ok' : 'gone';
      } catch (e) {
        if (/UNIQUE/i.test((e as Error).message)) return 'taken';
        throw e;
      }
    });
  }

  /** The account behind a login token, if the token exists and hasn't expired. */
  sessionAccount(token: string): SessionAccount | undefined {
    const r = this.db.prepare(`
      SELECT a.id, a.username, a.is_guest FROM sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.token = ? AND s.expires_at > ?`).get(token, Date.now()) as { id: number; username: string; is_guest: number } | undefined;
    return r && { id: r.id, username: r.username, guest: r.is_guest === 1 };
  }

  deleteSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }

  deleteExpiredSessions(): void {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  }

  // ------------------------------------------------------------ characters

  private summary(r: CharacterRow): CharacterSummary {
    const d = JSON.parse(r.data) as CharacterData;
    const look = cleanLook(d.look);
    return { id: r.id, name: r.name, classId: r.class_id as ClassId, level: d.level, floor: floorOf(loginHub(d)), ...(look ? { look } : {}) };
  }

  /**
   * Gives a character made before the modular look its look (the dressing page, docs/systems/modular-char.md). Once only:
   * false when it is not this account's, or already has one.
   */
  setCharacterLook(accountId: number, id: number, look: CharLook): CharacterSummary | null {
    const r = this.db.prepare('SELECT * FROM characters WHERE id = ? AND account_id = ?').get(id, accountId) as unknown as CharacterRow | undefined;
    if (!r) return null;
    const d = JSON.parse(r.data) as CharacterData;
    if (cleanLook(d.look)) return null;
    d.look = look;
    const data = JSON.stringify(d);
    this.db.prepare('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?').run(data, Date.now(), id);
    return this.summary({ ...r, data });
  }

  listCharacters(accountId: number): CharacterSummary[] {
    const rows = this.db.prepare('SELECT * FROM characters WHERE account_id = ? ORDER BY id').all(accountId) as unknown as CharacterRow[];
    return rows.map((r) => this.summary(r));
  }

  countCharacters(accountId: number): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM characters WHERE account_id = ?').get(accountId) as { n: number }).n;
  }

  /** A real character (not of `exceptAccount`) or a bot (bot_roster, retired ones too) has this name, any letter case. */
  characterNameTaken(name: string, exceptAccount = -1): boolean {
    return !!this.db.prepare('SELECT 1 FROM characters WHERE name = ? AND account_id != ?').get(name, exceptAccount)
      || this.botNameTaken(name);
  }

  // ------------------------------------------------------------ player bots (docs/systems/bots.md)

  /** A bot already has this name (active or retired), any letter case. */
  botNameTaken(name: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM bot_roster WHERE name = ?').get(name);
  }

  botRoster(): BotRow[] {
    const rows = this.db.prepare('SELECT * FROM bot_roster ORDER BY status, id').all() as {
      id: number; name: string; class_id: string; level: number; look: string; habit: string; status: string; retired_at: number | null; last_played: number | null; created_at: number;
    }[];
    return rows.map((r) => {
      let look: BotLook = { seed: 1 };
      try {
        const o = JSON.parse(r.look) as Partial<BotLook>;
        if (typeof o.seed === 'number') look = { seed: o.seed };
      } catch { /* keep the default */ }
      return {
        id: r.id, name: r.name, classId: r.class_id as ClassId, level: r.level, habit: r.habit as BotHabit, look,
        status: r.status === 'retired' ? 'retired' : 'active', retiredAt: r.retired_at, lastPlayed: r.last_played, createdAt: r.created_at,
      };
    });
  }

  /** Adds a bot; 'taken' when a real character or another bot has the name (checked again inside the transaction). */
  addBot(d: BotDraft, now = Date.now()): number | 'taken' {
    return this.transaction(() => {
      // Every real character (guests too) and every bot, any letter case.
      if (this.characterNameTaken(d.name)) return 'taken';
      const r = this.db.prepare('INSERT INTO bot_roster (name, class_id, level, look, habit, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(d.name, d.classId, d.level, JSON.stringify(d.look), d.habit, now);
      return Number(r.lastInsertRowid);
    });
  }

  /**
   * Removes a bot from the page. One that never appeared anywhere is deleted (its name is free again); one that did
   * (played, or sold on the market later) is retired and keeps its name reserved BOT_RETIRE_DAYS.
   */
  removeBot(id: number, now = Date.now()): 'deleted' | 'retired' | 'gone' {
    return this.transaction(() => {
      const r = this.db.prepare('SELECT name, last_played, status FROM bot_roster WHERE id = ?').get(id) as { name: string; last_played: number | null; status: string } | undefined;
      if (!r || r.status === 'retired') return 'gone';
      // Its market listings come down first; a name that ever sold there stays reserved (plan §12.3).
      this.marketBotPullAll(now, r.name);
      if (r.last_played === null && !this.marketBotNameUsed(r.name)) {
        this.db.prepare('DELETE FROM bot_roster WHERE id = ?').run(id);
        this.db.prepare('DELETE FROM bot_blocks WHERE bot_id = ?').run(id);
        return 'deleted';
      }
      this.db.prepare("UPDATE bot_roster SET status = 'retired', retired_at = ?, was_online = 0 WHERE id = ?").run(now, id);
      return 'retired';
    });
  }

  /** Frees the names of bots retired more than BOT_RETIRE_DAYS ago. */
  purgeRetiredBots(now = Date.now()): number {
    return this.transaction(() => {
      const n = Number(this.db.prepare("DELETE FROM bot_roster WHERE status = 'retired' AND retired_at < ?").run(now - BOT_RETIRE_DAYS * 86_400_000).changes);
      if (n) this.db.prepare('DELETE FROM bot_blocks WHERE bot_id NOT IN (SELECT id FROM bot_roster)').run();
      return n;
    });
  }

  // ---- what players do to bots (PR 4, docs/systems/bots.md "เมื่อผู้เล่นทำอะไรกับบอท")

  /** An active bot by name, any letter case (a retired one reads like a deleted character: not found). */
  activeBotByName(name: string): { id: number; name: string } | undefined {
    return this.db.prepare("SELECT id, name FROM bot_roster WHERE name = ? AND status = 'active'").get(name) as { id: number; name: string } | undefined;
  }

  /** A bot's name, class and level (retired ones too: a block on one still shows it). */
  botBasic(id: number): { name: string; classId: ClassId; level: number } | undefined {
    const r = this.db.prepare('SELECT name, class_id, level FROM bot_roster WHERE id = ?').get(id) as { name: string; class_id: string; level: number } | undefined;
    return r && { name: r.name, classId: r.class_id as ClassId, level: r.level };
  }

  /**
   * The account id this bot's row in a friends window carries (see the `alias` column). Picked once and kept; picked
   * again only if a real account has since taken that id (possible on a tiny database whose newest accounts were deleted).
   */
  botAlias(id: number, rand: () => number = Math.random): number {
    const r = this.db.prepare('SELECT alias FROM bot_roster WHERE id = ?').get(id) as { alias: number | null } | undefined;
    if (!r) return -1;
    if (r.alias !== null && !this.db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(r.alias)) return r.alias;
    const max = (this.db.prepare('SELECT MAX(id) AS m FROM accounts').get() as { m: number | null }).m ?? 0;
    const free = (n: number) => !this.db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(n) && !this.db.prepare('SELECT 1 FROM bot_roster WHERE alias = ?').get(n);
    let alias = -1;
    // A gap below the newest account (a deleted Guest's id): random tries, then the gaps from the top down.
    for (let i = 0; i < 64 && alias < 0 && max > 1; i++) {
      const n = 1 + Math.floor(rand() * (max - 1));
      if (free(n)) alias = n;
    }
    for (let n = max - 1; alias < 0 && n >= 1; n--) if (free(n)) alias = n;
    // No gap at all (a brand-new database): the next ids up; a real account taking one later gets it back (above).
    if (alias < 0) {
      const top = (this.db.prepare('SELECT MAX(alias) AS m FROM bot_roster').get() as { m: number | null }).m ?? 0;
      alias = Math.max(max, top) + 1;
    }
    this.db.prepare('UPDATE bot_roster SET alias = ? WHERE id = ?').run(alias, id);
    return alias;
  }

  /** The bot whose alias this is, if no real account has the id. */
  botByAlias(alias: number): number | undefined {
    if (this.db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(alias)) return undefined;
    return (this.db.prepare('SELECT id FROM bot_roster WHERE alias = ?').get(alias) as { id: number } | undefined)?.id;
  }

  /** The bots this account blocked, with when (oldest first). */
  botBlocksOf(accountId: number): { botId: number; at: number }[] {
    return (this.db.prepare('SELECT bot_id AS botId, at FROM bot_blocks WHERE account_id = ? ORDER BY at, bot_id').all(accountId) as { botId: number; at: number }[]);
  }

  /** Every block on a bot (loaded once at start; Friends keeps them in memory after that). */
  allBotBlocks(): { accountId: number; botId: number }[] {
    return this.db.prepare('SELECT account_id AS accountId, bot_id AS botId FROM bot_blocks').all() as { accountId: number; botId: number }[];
  }

  addBotBlock(accountId: number, botId: number, now = Date.now()): void {
    this.db.prepare('INSERT OR IGNORE INTO bot_blocks (account_id, bot_id, at) VALUES (?, ?, ?)').run(accountId, botId, now);
  }

  removeBotBlock(accountId: number, botId: number): boolean {
    return this.db.prepare('DELETE FROM bot_blocks WHERE account_id = ? AND bot_id = ?').run(accountId, botId).changes > 0;
  }

  /** A bot came online (server/bots.ts): from now on removing it on the page only retires it (its name stays reserved). */
  botPlayed(id: number, now = Date.now()): void {
    this.db.prepare('UPDATE bot_roster SET last_played = ? WHERE id = ?').run(now, id);
  }

  /** The bots online as the server starts stopping (plan §3.3): they come back over the first minutes after it starts. */
  markBotsOnline(ids: readonly number[]): void {
    this.transaction(() => {
      this.db.prepare('UPDATE bot_roster SET was_online = 0 WHERE was_online != 0').run();
      const one = this.db.prepare("UPDATE bot_roster SET was_online = 1 WHERE id = ? AND status = 'active'");
      for (const id of ids) one.run(id);
    });
  }

  /** The bots that were online when the server last stopped, and forgets them (read once at start). */
  takeBotsWereOnline(): number[] {
    const ids = (this.db.prepare("SELECT id FROM bot_roster WHERE was_online != 0 AND status = 'active'").all() as { id: number }[]).map((r) => r.id);
    this.db.prepare('UPDATE bot_roster SET was_online = 0 WHERE was_online != 0').run();
    return ids;
  }

  /** Active bots that came online at or after `since` (bot_roster.last_played), with their level. */
  botsPlayedSince(since: number): { id: number; level: number }[] {
    return this.db.prepare("SELECT id, level FROM bot_roster WHERE status = 'active' AND last_played >= ?").all(since) as { id: number; level: number }[];
  }

  /** Sets these bots' levels (the daily level-up, docs/systems/bots.md). */
  setBotLevels(rows: readonly { id: number; level: number }[]): void {
    this.transaction(() => {
      const one = this.db.prepare('UPDATE bot_roster SET level = ? WHERE id = ?');
      for (const r of rows) one.run(r.level, r.id);
    });
  }

  /**
   * Cosmetic ids real players have bought in the cash shop (no guests, no staff, no test accounts): the only cash-shop
   * pieces a bot may wear (plan §4.4).
   */
  cosBoughtByReal(): string[] {
    const rows = this.db.prepare(`SELECT DISTINCT substr(p.item, 5) AS id FROM cash_purchases p JOIN accounts a ON a.id = p.account_id
      WHERE p.item LIKE 'cos:%' AND a.is_guest = 0 AND a.admin_role IS NULL AND NOT EXISTS (SELECT 1 FROM lb_test t WHERE t.account_id = a.id)`).all() as { id: string }[];
    return rows.map((r) => r.id);
  }

  /** Levels and classes of real characters played in the last `days` (no guests, no staff, no test accounts), for new bots. */
  recentRealPlayers(days = 7, now = Date.now()): { levels: number[]; classes: Partial<Record<ClassId, number>> } {
    const rows = this.db.prepare(`SELECT c.class_id, json_extract(c.data, '$.level') AS lv FROM characters c JOIN accounts a ON a.id = c.account_id
      WHERE c.updated_at >= ? AND a.is_guest = 0 AND a.admin_role IS NULL AND NOT EXISTS (SELECT 1 FROM lb_test t WHERE t.account_id = a.id)`)
      .all(now - days * 86_400_000) as { class_id: string; lv: number | null }[];
    const classes: Partial<Record<ClassId, number>> = {};
    const levels: number[] = [];
    for (const r of rows) {
      if (typeof r.lv === 'number' && r.lv >= 1) levels.push(r.lv);
      classes[r.class_id as ClassId] = (classes[r.class_id as ClassId] ?? 0) + 1;
    }
    return { levels, classes };
  }

  createCharacter(accountId: number, data: CharacterData): CharacterSummary {
    const now = Date.now();
    const r = this.db.prepare('INSERT INTO characters (account_id, name, class_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(accountId, data.name, data.classId, JSON.stringify(data), now, now);
    return { id: Number(r.lastInsertRowid), name: data.name, classId: data.classId, level: data.level, ...(data.look ? { look: data.look } : {}) };
  }

  /** Full saved state of a character, only if it belongs to this account. */
  loadCharacter(accountId: number, id: number): CharacterData | undefined {
    const r = this.db.prepare('SELECT data FROM characters WHERE id = ? AND account_id = ?').get(id, accountId) as { data: string } | undefined;
    return r ? upgradeCharacter(JSON.parse(r.data) as CharacterData) : undefined;
  }

  // ------------------------------------------------------------ cosmetics (owned per account)

  /** Cosmetic ids the account owns (known ones only, catalogue order). */
  cosmeticsOwned(accountId: number): string[] {
    const rows = this.db.prepare('SELECT cosmetic_id FROM account_cosmetics WHERE account_id = ?').all(accountId) as { cosmetic_id: string }[];
    return cleanCosOwned(rows.map((r) => r.cosmetic_id));
  }

  /** Gives a cosmetic; false when the account already has it. */
  grantCosmetic(accountId: number, cosmeticId: string, by: string): boolean {
    const r = this.db.prepare('INSERT OR IGNORE INTO account_cosmetics (account_id, cosmetic_id, granted_at, granted_by) VALUES (?, ?, ?, ?)')
      .run(accountId, cosmeticId, Date.now(), by);
    return Number(r.changes) > 0;
  }

  /** How many accounts own a cosmetic. */
  cosmeticOwners(cosmeticId: string): number {
    const r = this.db.prepare('SELECT COUNT(*) AS n FROM account_cosmetics WHERE cosmetic_id = ?').get(cosmeticId) as { n: number };
    return Number(r.n);
  }

  /** Takes a cosmetic back; false when the account didn't have it. */
  revokeCosmetic(accountId: number, cosmeticId: string): boolean {
    const r = this.db.prepare('DELETE FROM account_cosmetics WHERE account_id = ? AND cosmetic_id = ?').run(accountId, cosmeticId);
    return Number(r.changes) > 0;
  }

  // ------------------------------------------------------------ cash shop (server/cashShop.ts)

  /** The account's sellable crystals (0 for an unknown account). */
  crystals(accountId: number): number {
    const r = this.db.prepare('SELECT crystals FROM accounts WHERE id = ?').get(accountId) as { crystals: number } | undefined;
    return r ? Number(r.crystals) : 0;
  }

  /** The account's bound crystals (cash shop only, never sold on the crystal market). */
  crystalsBound(accountId: number): number {
    const r = this.db.prepare('SELECT crystals_bound FROM accounts WHERE id = ?').get(accountId) as { crystals_bound: number } | undefined;
    return r ? Number(r.crystals_bound) : 0;
  }

  /**
   * Spends `n` crystals in the cash shop, bound ones first, if the two pools together have that many (one statement,
   * so two buyers can't both spend them); false = not enough. Every right-hand side reads the row as it was before.
   */
  crystalsSpend(accountId: number, n: number): boolean {
    const r = this.db.prepare(`UPDATE accounts SET crystals_bound = crystals_bound - MIN(crystals_bound, ?),
      crystals = crystals - MAX(0, ? - crystals_bound) WHERE id = ? AND crystals + crystals_bound >= ?`).run(n, n, accountId, n);
    return Number(r.changes) > 0;
  }

  /** Takes `n` sellable crystals (a crystal market listing) if the account has that many; false = not enough. */
  crystalsTakeSellable(accountId: number, n: number): boolean {
    const r = this.db.prepare('UPDATE accounts SET crystals = crystals - ? WHERE id = ? AND crystals >= ?').run(n, accountId, n);
    return Number(r.changes) > 0;
  }

  /** Adds `delta` (negative = take) to the bound crystals, never below 0; returns the new bound total, or null. */
  crystalsBoundAdd(accountId: number, delta: number): number | null {
    const r = this.db.prepare('UPDATE accounts SET crystals_bound = crystals_bound + ? WHERE id = ? AND crystals_bound + ? >= 0').run(delta, accountId, delta);
    return Number(r.changes) > 0 ? this.crystalsBound(accountId) : null;
  }

  // ------------------------------------------------------------ VIP and the daily trade count (src/shared/vip.ts, server/trade.ts)

  /** When the account's VIP ends (ms; 0 = never had it, unknown account = 0). */
  vipUntil(accountId: number): number {
    const r = this.db.prepare('SELECT vip_until FROM accounts WHERE id = ?').get(accountId) as { vip_until: number } | undefined;
    return r ? Number(r.vip_until) : 0;
  }

  setVipUntil(accountId: number, until: number): void {
    this.db.prepare('UPDATE accounts SET vip_until = ? WHERE id = ?').run(until, accountId);
  }

  /** Trades the account finished on Thai day `day` (0 if its count is from another day). */
  tradesOn(accountId: number, day: number): number {
    const r = this.db.prepare('SELECT trade_day, trade_n FROM accounts WHERE id = ?').get(accountId) as { trade_day: number; trade_n: number } | undefined;
    return r && Number(r.trade_day) === day ? Number(r.trade_n) : 0;
  }

  /** Counts one more finished trade on day `day` (a new day starts again from 1). */
  tradeCountAdd(accountId: number, day: number): void {
    this.db.prepare('UPDATE accounts SET trade_n = CASE WHEN trade_day = ? THEN trade_n + 1 ELSE 1 END, trade_day = ? WHERE id = ?').run(day, day, accountId);
  }

  /** Sets an account's crystals (tests only: there is no way to get crystals yet). */
  setCrystals(accountId: number, n: number): void {
    this.db.prepare('UPDATE accounts SET crystals = ? WHERE id = ?').run(n, accountId);
  }

  /** Adds `delta` (negative = take) to an account's sellable crystals, never below 0; returns the new total, or null if the account is unknown or has too few to take. */
  crystalsAdd(accountId: number, delta: number): number | null {
    const r = this.db.prepare('UPDATE accounts SET crystals = crystals + ? WHERE id = ? AND crystals + ? >= 0').run(delta, accountId, delta);
    return Number(r.changes) > 0 ? this.crystals(accountId) : null;
  }

  /** How many of each item the account ever bought. */
  cashBought(accountId: number): Record<string, number> {
    const rows = this.db.prepare('SELECT item, SUM(qty) AS n FROM cash_purchases WHERE account_id = ? GROUP BY item').all(accountId) as { item: string; n: number }[];
    return Object.fromEntries(rows.map((r) => [r.item, Number(r.n)]));
  }

  cashPurchaseAdd(p: { accountId: number; charId: number; charName: string; item: string; qty: number; price: number; at: number }): void {
    this.db.prepare('INSERT INTO cash_purchases (account_id, char_id, char_name, item, qty, price, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(p.accountId, p.charId, p.charName, p.item, p.qty, p.price, p.at);
  }

  /** The newest purchases, for /admin. `price` = per piece. */
  cashRecent(limit: number): CashPurchaseRow[] {
    const rows = this.db.prepare(`SELECT p.id, p.account_id, COALESCE(a.username, '?') AS username, p.char_name, p.item, p.qty, p.price, p.at
      FROM cash_purchases p LEFT JOIN accounts a ON a.id = p.account_id ORDER BY p.id DESC LIMIT ?`).all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id), accountId: Number(r.account_id), username: String(r.username), charName: String(r.char_name),
      item: String(r.item), qty: Number(r.qty), price: Number(r.price), at: Number(r.at),
    }));
  }

  // ------------------------------------------------------------ top-up requests (server/topup.ts)

  /** Open requests whose time ran out become 'expired' (their amount is free again). */
  topupExpire(now: number): void {
    this.db.prepare("UPDATE topups SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?").run(now);
  }

  /** The amounts (satang) of every open request. */
  topupOpenAmounts(): Set<number> {
    const rows = this.db.prepare("SELECT amount FROM topups WHERE status = 'pending'").all() as { amount: number }[];
    return new Set(rows.map((r) => Number(r.amount)));
  }

  /** Requests the account made since `since` (any status). */
  topupCountSince(accountId: number, since: number): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS n FROM topups WHERE account_id = ? AND created_at >= ?').get(accountId, since) as { n: number }).n);
  }

  topupInsert(r: { accountId: number; username: string; charName: string; crystals: number; bonus: number; first: number; baht: number; amount: number; at: number; expiresAt: number }): number {
    const x = this.db.prepare(`INSERT INTO topups (account_id, username, char_name, crystals, bonus, first_bonus, baht, amount, status, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`).run(r.accountId, r.username, r.charName, r.crystals, r.bonus, r.first, r.baht, r.amount, r.at, r.expiresAt);
    return Number(x.lastInsertRowid);
  }

  private topupRow(r: Record<string, unknown>): TopupRow {
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return {
      id: Number(r.id), accountId: Number(r.account_id), username: String(r.username), charName: String(r.char_name),
      crystals: Number(r.crystals), bonus: Number(r.bonus), first: Number(r.first_bonus ?? 0), baht: Number(r.baht), amount: Number(r.amount), status: String(r.status) as TopupStatus,
      createdAt: Number(r.created_at), expiresAt: Number(r.expires_at), decidedAt: n(r.decided_at), decidedBy: r.decided_by === null ? null : String(r.decided_by),
      confirmedAt: n(r.confirmed_at),
    };
  }

  topupGet(id: number): TopupRow | undefined {
    const r = this.db.prepare('SELECT * FROM topups WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.topupRow(r) : undefined;
  }

  /** The account's open requests, oldest first. */
  topupPending(accountId: number): TopupRow[] {
    return (this.db.prepare("SELECT * FROM topups WHERE account_id = ? AND status = 'pending' ORDER BY id").all(accountId) as Record<string, unknown>[]).map((r) => this.topupRow(r));
  }

  /** The newest requests, for /admin. */
  topupList(limit: number): TopupRow[] {
    return (this.db.prepare('SELECT * FROM topups ORDER BY id DESC LIMIT ?').all(limit) as Record<string, unknown>[]).map((r) => this.topupRow(r));
  }

  /**
   * Moves a request to `to` only if it is now one of `from` (one statement: two clicks can't both do it).
   * `confirm` also stamps confirmed_at / confirmed_by. False = it was not in `from` any more.
   */
  topupSetStatus(id: number, from: readonly TopupStatus[], to: TopupStatus, by: string, now: number, confirm = false): boolean {
    const r = this.db.prepare(`UPDATE topups SET status = ?, decided_at = ?, decided_by = ?${confirm ? ', confirmed_at = ?, confirmed_by = ?' : ''}
      WHERE id = ? AND status IN (${from.map(() => '?').join(', ')})`).run(to, now, by, ...(confirm ? [now, by] : []), id, ...from);
    return Number(r.changes) === 1;
  }

  /** The packages (`packageKey`) the account has a confirmed top-up of, other than request `except`. */
  topupUsedKeys(accountId: number, except = -1): Set<string> {
    const rows = this.db.prepare("SELECT DISTINCT baht, crystals FROM topups WHERE account_id = ? AND status = 'confirmed' AND id != ?").all(accountId, except) as { baht: number; crystals: number }[];
    return new Set(rows.map((r) => `${Number(r.baht)}:${Number(r.crystals)}`));
  }

  /** A confirm found the first-purchase bonus already used: the request gives none. */
  topupNoFirst(id: number): void {
    this.db.prepare('UPDATE topups SET first_bonus = 0 WHERE id = ?').run(id);
  }

  /** Every confirmed top-up: how many, money in satang, crystals with bonus. */
  topupTotals(): { count: number; amount: number; crystals: number } {
    const r = this.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS b, COALESCE(SUM(crystals + bonus + first_bonus), 0) AS c FROM topups WHERE status = 'confirmed'").get() as Record<string, number>;
    return { count: Number(r.n), amount: Number(r.b), crystals: Number(r.c) };
  }

  /** Crystals with bonus the account got from top-ups confirmed up to `until` and not reversed. */
  topupRefundDue(accountId: number, until: number): number {
    const r = this.db.prepare("SELECT COALESCE(SUM(crystals + bonus + first_bonus), 0) AS c FROM topups WHERE account_id = ? AND status = 'confirmed' AND confirmed_at <= ?").get(accountId, until) as { c: number };
    return Number(r.c);
  }

  /** Records the account's refund; false if it already had one. */
  topupRefundAdd(accountId: number, crystals: number, at: number): boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO topup_refunds (account_id, crystals, at) VALUES (?, ?, ?)').run(accountId, crystals, at).changes) === 1;
  }

  topupRefundStats(): { accounts: number; crystals: number } {
    const r = this.db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(crystals), 0) AS c FROM topup_refunds').get() as Record<string, number>;
    return { accounts: Number(r.n), crystals: Number(r.c) };
  }

  // ------------------------------------------------------------ redeem codes (server/redeem.ts)

  redeemCodes(): RedeemCodeRow[] {
    return (this.db.prepare('SELECT * FROM redeem_codes ORDER BY id DESC').all() as Record<string, unknown>[]).map(redeemRow);
  }

  redeemByCode(code: string): RedeemCodeRow | undefined {
    const r = this.db.prepare('SELECT * FROM redeem_codes WHERE code = ?').get(code) as Record<string, unknown> | undefined;
    return r ? redeemRow(r) : undefined;
  }

  redeemById(id: number): RedeemCodeRow | undefined {
    const r = this.db.prepare('SELECT * FROM redeem_codes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? redeemRow(r) : undefined;
  }

  redeemBatch(batch: string): RedeemCodeRow[] {
    return (this.db.prepare('SELECT * FROM redeem_codes WHERE batch = ? ORDER BY id').all(batch) as Record<string, unknown>[]).map(redeemRow);
  }

  /** Adds a code; false if that code already exists. */
  redeemInsert(code: string, s: RedeemSettings, batch: string | null, by: string, at: number): boolean {
    const r = this.db.prepare(`INSERT OR IGNORE INTO redeem_codes (code, note, batch, reward, start_at, end_at, per_account, max_uses, min_level, created_before, enabled, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(code, s.note, batch, JSON.stringify(s.reward), s.startAt, s.endAt, s.perAccount ? 1 : 0, s.maxUses, s.minLevel, s.createdBefore, s.enabled ? 1 : 0, by, at);
    return Number(r.changes) === 1;
  }

  /** Changes the settings of one code (`id`) or every code of a batch; `code` renames a single one. Returns rows changed (0 = none / name taken). */
  redeemUpdate(where: { id: number } | { batch: string }, s: RedeemSettings, code?: string): number {
    const set = `note = ?, reward = ?, start_at = ?, end_at = ?, per_account = ?, max_uses = ?, min_level = ?, created_before = ?, enabled = ?${code ? ', code = ?' : ''}`;
    const vals = [s.note, JSON.stringify(s.reward), s.startAt, s.endAt, s.perAccount ? 1 : 0, s.maxUses, s.minLevel, s.createdBefore, s.enabled ? 1 : 0, ...(code ? [code] : [])];
    const r = 'id' in where
      ? this.db.prepare(`UPDATE OR IGNORE redeem_codes SET ${set} WHERE id = ?`).run(...vals, where.id)
      : this.db.prepare(`UPDATE redeem_codes SET ${set} WHERE batch = ?`).run(...vals, where.batch);
    return Number(r.changes);
  }

  /** Deletes one code or a whole batch, with who used them. Returns how many codes went. */
  redeemDelete(where: { id: number } | { batch: string }): number {
    return this.transaction(() => {
      const ids = 'id' in where ? [where.id] : (this.db.prepare('SELECT id FROM redeem_codes WHERE batch = ?').all(where.batch) as { id: number }[]).map((r) => Number(r.id));
      let n = 0;
      for (const id of ids) {
        this.db.prepare('DELETE FROM redeem_uses WHERE code_id = ?').run(id);
        n += Number(this.db.prepare('DELETE FROM redeem_codes WHERE id = ?').run(id).changes);
      }
      return n;
    });
  }

  /** Whether this account (perAccount) or character already used the code. */
  redeemUsedBy(codeId: number, perAccount: boolean, accountId: number, charId: number): boolean {
    const r = perAccount
      ? this.db.prepare('SELECT 1 FROM redeem_uses WHERE code_id = ? AND account_id = ? LIMIT 1').get(codeId, accountId)
      : this.db.prepare('SELECT 1 FROM redeem_uses WHERE code_id = ? AND char_id = ? LIMIT 1').get(codeId, charId);
    return !!r;
  }

  /** Records one use; false if this account / character already has (the unique index). Call inside the transaction that gives the reward. */
  redeemUseAdd(u: { codeId: number; who: string; accountId: number; charId: number; username: string; charName: string; at: number }): boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO redeem_uses (code_id, who, account_id, char_id, username, char_name, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(u.codeId, u.who, u.accountId, u.charId, u.username, u.charName, u.at).changes) === 1;
  }

  /** Counts one use if the code is still on and not full; false = it is not (inside the same transaction). */
  redeemCount(codeId: number): boolean {
    return Number(this.db.prepare('UPDATE redeem_codes SET used = used + 1 WHERE id = ? AND enabled = 1 AND (max_uses IS NULL OR used < max_uses)').run(codeId).changes) === 1;
  }

  /** Who used these codes, newest first. */
  redeemUses(codeIds: number[], limit: number): RedeemUseRow[] {
    if (!codeIds.length) return [];
    const rows = this.db.prepare(`SELECT c.code, u.username, u.char_name, u.at FROM redeem_uses u JOIN redeem_codes c ON c.id = u.code_id
      WHERE u.code_id IN (${codeIds.map(() => '?').join(',')}) ORDER BY u.at DESC LIMIT ?`).all(...codeIds, limit) as Record<string, unknown>[];
    return rows.map((r) => ({ code: String(r.code), username: String(r.username), charName: String(r.char_name), at: Number(r.at) }));
  }

  /** When the account was made (ms), or null if unknown. */
  accountCreatedAt(accountId: number): number | null {
    const r = this.db.prepare('SELECT created_at FROM accounts WHERE id = ?').get(accountId) as { created_at: number } | undefined;
    return r ? Number(r.created_at) : null;
  }

  // ------------------------------------------------------------ stash (one per account)

  /** The account's stash; accounts without one yet get a new empty stash. */
  loadStash(accountId: number): StashData {
    const r = this.db.prepare('SELECT data FROM stashes WHERE account_id = ?').get(accountId) as { data: string } | undefined;
    return cleanStash(r ? JSON.parse(r.data) : null);
  }

  /**
   * Saves a character and its account's stash together, in one transaction, so an item moved between
   * the two can never end up in both (or neither) after a crash.
   */
  saveCharacterAndStash(charId: number, data: CharacterData, accountId: number, stash: StashData): void {
    this.transaction(() => this.writeCharacterAndStash(charId, data, accountId, stash));
  }

  /** Saves only the stash (an admin edit while nobody on the account is online). */
  saveStash(accountId: number, stash: StashData): void {
    this.db.prepare(`INSERT INTO stashes (account_id, data, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
      .run(accountId, JSON.stringify(stash), Date.now());
  }

  // ------------------------------------------------------------ card album (src/shared/cardAlbum.ts)

  /** The account's registered cards (unknown ids dropped), in card order. */
  loadAlbum(accountId: number): CardId[] {
    const rows = this.db.prepare('SELECT card_id FROM card_album WHERE account_id = ?').all(accountId) as { card_id: string }[];
    return cleanAlbum(rows.map((r) => r.card_id));
  }

  /** Registers one card (inside the caller's transaction); a card already there throws (never twice). */
  addAlbumCard(accountId: number, card: CardId): void {
    this.db.prepare('INSERT INTO card_album (account_id, card_id, at) VALUES (?, ?, ?)').run(accountId, card, Date.now());
  }

  // ------------------------------------------------------------ tutorial quests (one row per account)

  /**
   * The account's tutorial quests (none yet = nothing done). A step under way taken by a character the
   * account no longer has is dropped, so a deleted character never blocks the chain.
   */
  loadTutorial(accountId: number): TutorialData {
    const r = this.db.prepare('SELECT data FROM tutorials WHERE account_id = ?').get(accountId) as { data: string } | undefined;
    let raw: unknown = null;
    try {
      raw = r ? JSON.parse(r.data) : null;
    } catch {
      raw = null;
    }
    const t = cleanTutorial(raw);
    if (t.cur && !this.listCharacters(accountId).some((c) => c.name === t.cur!.by)) delete t.cur;
    return t;
  }

  /** Saves the account's tutorial quests (inside the caller's transaction when there is one). */
  saveTutorial(accountId: number, t: TutorialData): void {
    this.db.prepare(`INSERT INTO tutorials (account_id, data, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
      .run(accountId, JSON.stringify(t), Date.now());
  }

  // ------------------------------------------------------------ daily and weekly quests (server/dailyQuests.ts)

  loadQuests(accountId: number): QuestData {
    const r = this.db.prepare('SELECT data FROM quest_progress WHERE account_id = ?').get(accountId) as { data: string } | undefined;
    try {
      return cleanQuestData(r ? JSON.parse(r.data) : null);
    } catch {
      return cleanQuestData(null);
    }
  }

  saveQuests(accountId: number, data: QuestData): void {
    this.db.prepare(`INSERT INTO quest_progress (account_id, data, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
      .run(accountId, JSON.stringify(data), Date.now());
  }

  /** Marks a task or chest paid; false = it was already. Call inside the transaction that mails the reward. */
  questClaim(accountId: number, period: string, quest: string, week: string, points: number, at: number): boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO quest_claims (account_id, period, quest, week, points, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(accountId, period, quest, week, points, at).changes) > 0;
  }

  questClaims(accountId: number, periods: string[]): { period: string; quest: string }[] {
    return this.db.prepare(`SELECT period, quest FROM quest_claims WHERE account_id = ? AND period IN (${periods.map(() => '?').join(', ')})`)
      .all(accountId, ...periods) as { period: string; quest: string }[];
  }

  /** The account's quest points of one week. */
  questPoints(accountId: number, week: string): number {
    const r = this.db.prepare('SELECT COALESCE(SUM(points), 0) AS n FROM quest_claims WHERE account_id = ? AND week = ?').get(accountId, week) as { n: number };
    return Number(r.n);
  }

  /** The two writes of saveCharacterAndStash, for a transaction that does more (the market). */
  writeCharacterAndStash(charId: number, data: CharacterData, accountId: number, stash: StashData): void {
    this.saveCharacter(charId, data);
    this.db.prepare(`INSERT INTO stashes (account_id, data, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
      .run(accountId, JSON.stringify(stash), Date.now());
  }

  // ------------------------------------------------------------ friends and blocks (server/friends.ts holds the rules)

  /** The account's most recently saved character (the one played last), or null when it has none. */
  lastCharacter(accountId: number): FriendChar | null {
    const r = this.db.prepare(`SELECT name, class_id, json_extract(data, '$.level') AS lv, json_extract(data, '$.zone') AS zone
      FROM characters WHERE account_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`).get(accountId) as
      { name: string; class_id: string; lv: number | null; zone: string | null } | undefined;
    return r ? { name: r.name, cls: r.class_id as ClassId, lv: Number(r.lv) || 1, zone: r.zone ?? '' } : null;
  }

  friendIds(accountId: number): number[] {
    return (this.db.prepare('SELECT acc_hi AS id FROM friends WHERE acc_lo = ? UNION SELECT acc_lo FROM friends WHERE acc_hi = ?')
      .all(accountId, accountId) as { id: number }[]).map((r) => r.id);
  }

  areFriends(a: number, b: number): boolean {
    return !!this.db.prepare('SELECT 1 FROM friends WHERE acc_lo = ? AND acc_hi = ?').get(Math.min(a, b), Math.max(a, b));
  }

  addFriend(a: number, b: number): void {
    this.db.prepare('INSERT OR IGNORE INTO friends (acc_lo, acc_hi, since) VALUES (?, ?, ?)').run(Math.min(a, b), Math.max(a, b), Date.now());
  }

  /** Returns false when they weren't friends. */
  removeFriend(a: number, b: number): boolean {
    return this.db.prepare('DELETE FROM friends WHERE acc_lo = ? AND acc_hi = ?').run(Math.min(a, b), Math.max(a, b)).changes > 0;
  }

  hasFriendRequest(from: number, to: number): boolean {
    return !!this.db.prepare('SELECT 1 FROM friend_requests WHERE from_acc = ? AND to_acc = ?').get(from, to);
  }

  addFriendRequest(from: number, to: number): void {
    this.db.prepare('INSERT OR IGNORE INTO friend_requests (from_acc, to_acc, at) VALUES (?, ?, ?)').run(from, to, Date.now());
  }

  /** Returns false when there was no such request. */
  removeFriendRequest(from: number, to: number): boolean {
    return this.db.prepare('DELETE FROM friend_requests WHERE from_acc = ? AND to_acc = ?').run(from, to).changes > 0;
  }

  /** Accounts that asked this one (oldest first). */
  incomingRequests(accountId: number): number[] {
    return (this.db.prepare('SELECT from_acc AS id FROM friend_requests WHERE to_acc = ? ORDER BY at, from_acc').all(accountId) as { id: number }[]).map((r) => r.id);
  }

  /** Accounts this one asked (oldest first). */
  outgoingRequests(accountId: number): number[] {
    return (this.db.prepare('SELECT to_acc AS id FROM friend_requests WHERE from_acc = ? ORDER BY at, to_acc').all(accountId) as { id: number }[]).map((r) => r.id);
  }

  /** outgoingRequests with when each went out (to merge requests to bots in, in the same order). */
  outgoingRequestsAt(accountId: number): { id: number; at: number }[] {
    return this.db.prepare('SELECT to_acc AS id, at FROM friend_requests WHERE from_acc = ? ORDER BY at, to_acc').all(accountId) as { id: number; at: number }[];
  }

  /** blockedIds with when each block was made. */
  blockedIdsAt(accountId: number): { id: number; at: number }[] {
    return this.db.prepare('SELECT blocked AS id, at FROM blocks WHERE blocker = ? ORDER BY at, blocked').all(accountId) as { id: number; at: number }[];
  }

  /** Whether `blocker` blocked `blocked`. */
  isBlocked(blocker: number, blocked: number): boolean {
    return !!this.db.prepare('SELECT 1 FROM blocks WHERE blocker = ? AND blocked = ?').get(blocker, blocked);
  }

  /** Accounts this one blocked (oldest first). */
  blockedIds(accountId: number): number[] {
    return (this.db.prepare('SELECT blocked AS id FROM blocks WHERE blocker = ? ORDER BY at, blocked').all(accountId) as { id: number }[]).map((r) => r.id);
  }

  /** Blocks `blocked`, ending a friendship and any request between the two, in one transaction. */
  addBlock(blocker: number, blocked: number): void {
    this.transaction(() => {
      this.removeFriend(blocker, blocked);
      this.removeFriendRequest(blocker, blocked);
      this.removeFriendRequest(blocked, blocker);
      this.db.prepare('INSERT OR IGNORE INTO blocks (blocker, blocked, at) VALUES (?, ?, ?)').run(blocker, blocked, Date.now());
    });
  }

  /** Returns false when it wasn't blocked. */
  removeBlock(blocker: number, blocked: number): boolean {
    return this.db.prepare('DELETE FROM blocks WHERE blocker = ? AND blocked = ?').run(blocker, blocked).changes > 0;
  }

  /** How many transaction() calls are running (inner ones are savepoints). */
  private txDepth = 0;

  /**
   * Runs `fn` in one transaction: everything it wrote is kept, or (if it throws) none of it. Called
   * inside another transaction it is a savepoint: a throw undoes only this part, and nothing is on
   * disk until the outermost one commits (World.saveAll saves everyone with one commit).
   */
  transaction<T>(fn: () => T): T {
    const sp = this.txDepth ? `sp${this.txDepth}` : null;
    this.db.exec(sp ? `SAVEPOINT ${sp}` : 'BEGIN');
    this.txDepth++;
    try {
      const out = fn();
      this.db.exec(sp ? `RELEASE ${sp}` : 'COMMIT');
      return out;
    } catch (e) {
      if (sp) {
        this.db.exec(`ROLLBACK TO ${sp}`);
        this.db.exec(`RELEASE ${sp}`);
      } else this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this.txDepth--;
    }
  }

  saveCharacter(id: number, data: CharacterData): void {
    this.db.prepare('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), Date.now(), id);
    this.lbNoteLevel(id, data.level);
  }

  /** The level each character was last seen saved at, so the level board's table is written only when it changes. */
  private readonly lbLevels = new Map<number, number>();

  private lbNoteLevel(charId: number, level: number): void {
    if (this.lbLevels.get(charId) === level) return;
    this.db.prepare(`INSERT INTO lb_level (char_id, level, at) VALUES (?, ?, ?)
      ON CONFLICT(char_id) DO UPDATE SET level = excluded.level, at = excluded.at WHERE lb_level.level != excluded.level`).run(charId, level, Date.now());
    this.lbLevels.set(charId, level);
  }

  // ------------------------------------------------------------ leaderboards (server/leaderboard.ts)

  /** Every registered character with what the level, card and gold boards need (each save is parsed once). */
  lbCharacters(): LbCharRow[] {
    const rows = this.db.prepare(`SELECT c.id, c.account_id, c.name, c.class_id, a.admin_role, a.ban_until, l.level AS seen_level, l.at AS seen_at,
        json_extract(c.data, '$.level', '$.exp', '$.gold') AS v
      FROM characters c JOIN accounts a ON a.id = c.account_id LEFT JOIN lb_level l ON l.char_id = c.id
      WHERE a.is_guest = 0`).all() as {
      id: number; account_id: number; name: string; class_id: string; admin_role: string | null; ban_until: number | null;
      seen_level: number | null; seen_at: number | null; v: string;
    }[];
    return rows.map((r) => {
      const [level, exp, gold] = (JSON.parse(r.v) as (number | null)[]).map((n) => Number(n) || 0);
      return {
        charId: r.id, accountId: r.account_id, name: r.name, classId: r.class_id as ClassId, level, exp, gold,
        reachedAt: r.seen_level === level ? r.seen_at : null, role: r.admin_role, banUntil: r.ban_until,
      };
    });
  }

  /** Gold in each account's stash. */
  lbStashGold(): Map<number, number> {
    const rows = this.db.prepare("SELECT account_id, json_extract(data, '$.gold') AS gold FROM stashes").all() as { account_id: number; gold: number | null }[];
    return new Map(rows.map((r) => [r.account_id, Number(r.gold) || 0]));
  }

  /** Cards registered per account, with when the last one went in. */
  lbCards(): Map<number, { n: number; at: number }> {
    const rows = this.db.prepare('SELECT account_id, COUNT(*) AS n, MAX(at) AS at FROM card_album GROUP BY account_id').all() as { account_id: number; n: number; at: number }[];
    return new Map(rows.map((r) => [r.account_id, { n: Number(r.n), at: Number(r.at) }]));
  }

  /** A character with its account's standing (undefined: no such character, or a guest's). */
  lbMember(charId: number): { accountId: number; name: string; createdAt: number; role: string | null; banUntil: number | null } | undefined {
    const r = this.db.prepare(`SELECT c.account_id, c.name, c.created_at, a.admin_role, a.ban_until FROM characters c
      JOIN accounts a ON a.id = c.account_id WHERE c.id = ? AND a.is_guest = 0`).get(charId) as
      { account_id: number; name: string; created_at: number; admin_role: string | null; ban_until: number | null } | undefined;
    return r && { accountId: r.account_id, name: r.name, createdAt: r.created_at, role: r.admin_role, banUntil: r.ban_until };
  }

  /** Keeps the faster of this run and the team's best that week. */
  lbBossPut(row: Omit<LbBossRow, 'id'>): void {
    this.db.prepare(`INSERT INTO lb_boss (boss, mode, week, team, ms, members, at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(boss, mode, week, team) DO UPDATE SET ms = excluded.ms, members = excluded.members, at = excluded.at
      WHERE excluded.ms < lb_boss.ms`).run(row.boss, row.mode, row.week, row.team, row.ms, row.members, row.at);
  }

  /** A board's records, fastest first (earlier wins a tie); `week` null = all time. */
  lbBossRows(boss: string, mode: string, week: string | null): LbBossRow[] {
    const sql = `SELECT * FROM lb_boss WHERE boss = ? AND mode = ?${week === null ? '' : ' AND week = ?'} ORDER BY ms, at, id`;
    return this.db.prepare(sql).all(...(week === null ? [boss, mode] : [boss, mode, week])) as unknown as LbBossRow[];
  }

  lbBossGet(id: number): LbBossRow | undefined {
    return this.db.prepare('SELECT * FROM lb_boss WHERE id = ?').get(id) as unknown as LbBossRow | undefined;
  }

  /** The records matching every part of `f`, newest first (at most `limit`; -1 = all), and how many match in all. */
  lbBossFind(f: LbBossFind, limit: number): { rows: LbBossRow[]; total: number } {
    const where: string[] = [];
    const args: (string | number)[] = [];
    const add = (sql: string, ...v: (string | number)[]): void => {
      where.push(sql);
      args.push(...v);
    };
    if (f.boss !== undefined) add('r.boss = ?', f.boss);
    if (f.mode !== undefined) add('r.mode = ?', f.mode);
    if (f.from !== undefined) add('r.at >= ?', f.from);
    if (f.to !== undefined) add('r.at < ?', f.to);
    const member = (sql: string): string => `EXISTS (SELECT 1 FROM json_each(r.members) m WHERE ${sql})`;
    if (f.account !== undefined) add(member("json_extract(m.value, '$.a') = ?"), f.account);
    if (f.char !== undefined) add(member("json_extract(m.value, '$.c') = ?"), f.char);
    if (f.q !== undefined) {
      // The name stored with the run, the character's name now (not a younger one that got its id), or the account.
      // `!` escapes LIKE's wildcards, so a typed % or _ matches itself.
      const like = `%${f.q.replace(/[!%_]/g, (c) => '!' + c)}%`;
      add(member(`json_extract(m.value, '$.n') LIKE ? ESCAPE '!'
        OR EXISTS (SELECT 1 FROM accounts a WHERE a.id = json_extract(m.value, '$.a') AND a.username LIKE ? ESCAPE '!')
        OR EXISTS (SELECT 1 FROM characters c WHERE c.id = json_extract(m.value, '$.c')
          AND c.account_id = json_extract(m.value, '$.a') AND c.created_at <= r.at AND c.name LIKE ? ESCAPE '!')`), like, like, like);
    }
    const from = `FROM lb_boss r${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`;
    const total = Number((this.db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...args) as { n: number }).n);
    const rows = this.db.prepare(`SELECT r.* ${from} ORDER BY r.at DESC, r.id DESC LIMIT ?`).all(...args, limit) as unknown as LbBossRow[];
    return { rows, total };
  }

  /** Moves a record to the trash. */
  lbBossTrash(id: number, at: number, by: string): void {
    this.db.prepare(`INSERT INTO lb_trash (boss, mode, week, team, ms, members, at, deleted_at, deleted_by)
      SELECT boss, mode, week, team, ms, members, at, ?, ? FROM lb_boss WHERE id = ?`).run(at, by, id);
    this.db.prepare('DELETE FROM lb_boss WHERE id = ?').run(id);
  }

  /** A team's record of one week on one board. */
  lbBossSlot(r: Pick<LbBossRow, 'boss' | 'mode' | 'week' | 'team'>): LbBossRow | undefined {
    return this.db.prepare('SELECT * FROM lb_boss WHERE boss = ? AND mode = ? AND week = ? AND team = ?')
      .get(r.boss, r.mode, r.week, r.team) as unknown as LbBossRow | undefined;
  }

  /** The trash, last deleted first. */
  lbTrashRows(limit: number): LbTrashRow[] {
    return this.db.prepare(`SELECT id, boss, mode, week, team, ms, members, at, deleted_at AS deletedAt, deleted_by AS deletedBy
      FROM lb_trash ORDER BY deleted_at DESC, id DESC LIMIT ?`).all(limit) as unknown as LbTrashRow[];
  }

  lbTrashCount(): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS n FROM lb_trash').get() as { n: number }).n);
  }

  lbTrashGet(id: number): LbTrashRow | undefined {
    return this.db.prepare(`SELECT id, boss, mode, week, team, ms, members, at, deleted_at AS deletedAt, deleted_by AS deletedBy
      FROM lb_trash WHERE id = ?`).get(id) as unknown as LbTrashRow | undefined;
  }

  lbTrashDelete(id: number): void {
    this.db.prepare('DELETE FROM lb_trash WHERE id = ?').run(id);
  }

  /** Drops what was deleted at or before `upTo`, for good. */
  lbTrashPurge(upTo: number): void {
    this.db.prepare('DELETE FROM lb_trash WHERE deleted_at <= ?').run(upTo);
  }

  lbIsTest(accountId: number): boolean {
    return !!this.db.prepare('SELECT 1 FROM lb_test WHERE account_id = ?').get(accountId);
  }

  /** Marks or unmarks a test account; false when it already was that way. */
  lbSetTest(accountId: number, on: boolean, at: number, by: string): boolean {
    const r = on
      ? this.db.prepare('INSERT OR IGNORE INTO lb_test (account_id, at, by_name) VALUES (?, ?, ?)').run(accountId, at, by)
      : this.db.prepare('DELETE FROM lb_test WHERE account_id = ?').run(accountId);
    return Number(r.changes) > 0;
  }

  lbTestAccounts(): LbTestRow[] {
    return this.db.prepare(`SELECT t.account_id AS accountId, a.username, t.at, t.by_name AS "by"
      FROM lb_test t JOIN accounts a ON a.id = t.account_id ORDER BY t.at DESC, t.account_id`).all() as unknown as LbTestRow[];
  }

  /** Registered accounts whose name, or a character's name, contains `q`. */
  lbAccountSearch(q: string, limit: number): { accountId: number; username: string; characters: string[] }[] {
    const like = `%${q.replace(/[!%_]/g, (c) => '!' + c)}%`;
    const rows = this.db.prepare(`SELECT a.id, a.username,
        (SELECT json_group_array(c.name) FROM characters c WHERE c.account_id = a.id) AS names
      FROM accounts a WHERE a.is_guest = 0 AND a.is_system = 0 AND (a.username LIKE ? ESCAPE '!'
        OR EXISTS (SELECT 1 FROM characters c WHERE c.account_id = a.id AND c.name LIKE ? ESCAPE '!'))
      ORDER BY a.username LIMIT ?`).all(like, like, limit) as { id: number; username: string; names: string }[];
    return rows.map((r) => ({ accountId: r.id, username: r.username, characters: JSON.parse(r.names) as string[] }));
  }

  /**
   * Finished weeks (before `current`) with records whose rewards are still to be dealt with, oldest first. A week
   * whose records are all in the trash counts too, so putting one back later never pays that week.
   */
  lbPendingWeeks(current: string): string[] {
    return (this.db.prepare(`SELECT week FROM (SELECT week FROM lb_boss UNION SELECT week FROM lb_trash)
      WHERE week < ? AND week NOT IN (SELECT week FROM lb_paid) ORDER BY week`).all(current) as { week: string }[]).map((r) => r.week);
  }

  /** Marks a week dealt with; false when it already was (so it can't be paid twice). */
  lbMarkPaid(week: string, at: number): boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO lb_paid (week, at, mails) VALUES (?, ?, 0)').run(week, at).changes) === 1;
  }

  lbPaidMails(week: string, mails: number): void {
    this.db.prepare('UPDATE lb_paid SET mails = ? WHERE week = ?').run(mails, week);
  }

  /** Returns false when there is no such character on this account. */
  deleteCharacter(accountId: number, id: number): boolean {
    return this.db.prepare('DELETE FROM characters WHERE id = ? AND account_id = ?').run(id, accountId).changes > 0;
  }

  // ------------------------------------------------------------ admin

  /** Whether this role exists: owner, gm, or one the owner added on the Permissions tab. */
  isRole(role: unknown): role is AdminRole {
    if (typeof role !== 'string' || !role) return false;
    if (BUILTIN_ROLES.includes(role)) return true;
    return !!this.db.prepare('SELECT 1 FROM admin_roles WHERE id = ?').get(role);
  }

  /** The account's admin role, or null for normal players (and guests, who never get one). */
  adminRole(accountId: number): AdminRole | null {
    const r = this.db.prepare('SELECT admin_role FROM accounts WHERE id = ? AND is_guest = 0').get(accountId) as { admin_role: string | null } | undefined;
    return r && this.isRole(r.admin_role) ? r.admin_role : null;
  }

  private roleRow(role: AdminRole): { name: string; features: string; created_at: number } | undefined {
    if (role === OWNER_ROLE) return undefined;
    return this.db.prepare('SELECT name, features, created_at FROM admin_roles WHERE id = ?').get(role) as { name: string; features: string; created_at: number } | undefined;
  }

  /** What the owner changed from the defaults for this role (unknown or broken entries are skipped). */
  roleOverrides(role: AdminRole): FeatureOverrides {
    const row = this.roleRow(role);
    if (!row) return {};
    let raw: unknown;
    try {
      raw = JSON.parse(row.features);
    } catch {
      return {};
    }
    const out: FeatureOverrides = {};
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) if (isAdminFeature(k) && typeof v === 'boolean') out[k] = v;
    }
    return out;
  }

  /** The tools this role may use right now (read on every admin call, so changes apply at once). */
  roleFeatures(role: AdminRole): AdminFeature[] {
    return roleFeatures(role, this.roleOverrides(role));
  }

  /** A role's display name ("Owner", "GM", or what the owner named it). */
  roleName(role: AdminRole): string {
    return this.roleRow(role)?.name ?? BUILTIN_ROLE_NAME[role] ?? role;
  }

  /** How many real accounts hold this role. */
  roleMembers(role: AdminRole): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE admin_role = ? AND is_guest = 0').get(role) as { n: number }).n;
  }

  /** Every role: owner, gm, then the added ones in the order they were made. */
  roleDefs(): RoleDef[] {
    const custom = (this.db.prepare('SELECT id FROM admin_roles ORDER BY created_at, id').all() as { id: string }[])
      .map((r) => r.id).filter((id) => !BUILTIN_ROLES.includes(id));
    return [...BUILTIN_ROLES, ...custom].map((id) => ({
      id,
      name: this.roleName(id),
      features: id === OWNER_ROLE ? [...ADMIN_FEATURES] : this.roleFeatures(id),
      builtin: BUILTIN_ROLES.includes(id),
      members: this.roleMembers(id),
    }));
  }

  /** Adds a role or changes its name / tools (never 'owner'; the caller checks every value). */
  saveRole(role: AdminRole, name: string, overrides: FeatureOverrides): void {
    if (role === OWNER_ROLE) throw new Error('owner role is not stored');
    this.db.prepare(`INSERT INTO admin_roles (id, name, features, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, features = excluded.features`).run(role, name, JSON.stringify(overrides), Date.now());
  }

  /** Removes an added role (the caller makes sure no account holds it). */
  deleteRole(role: AdminRole): boolean {
    if (BUILTIN_ROLES.includes(role)) return false;
    return this.db.prepare('DELETE FROM admin_roles WHERE id = ?').run(role).changes > 0;
  }

  /** Sets (or with null, removes) a real account's admin role. Returns false when there is no such account. */
  setAdminRole(accountId: number, role: AdminRole | null): boolean {
    return this.db.prepare('UPDATE accounts SET admin_role = ? WHERE id = ? AND is_guest = 0').run(role, accountId).changes > 0;
  }

  /** Every account with an admin role. */
  listAdmins(): RoleRow[] {
    const rows = this.db.prepare("SELECT id, username, admin_role FROM accounts WHERE admin_role IS NOT NULL AND is_guest = 0 ORDER BY CASE admin_role WHEN 'owner' THEN 0 WHEN 'gm' THEN 1 ELSE 2 END, admin_role, username")
      .all() as { id: number; username: string; admin_role: string }[];
    const known = new Set(this.roleDefs().map((r) => r.id));
    return rows.filter((r) => known.has(r.admin_role)).map((r) => ({ accountId: r.id, username: r.username, role: r.admin_role }));
  }

  /** Real accounts or guests by id, for showing names. */
  accountName(accountId: number): { username: string; guest: boolean } | undefined {
    const r = this.db.prepare('SELECT username, is_guest FROM accounts WHERE id = ?').get(accountId) as { username: string; is_guest: number } | undefined;
    return r && { username: r.username, guest: r.is_guest === 1 };
  }

  /** Characters whose name contains `q` (case-insensitive), with their account. */
  searchCharacters(q: string, limit: number): AdminCharacterRow[] {
    // `!` escapes LIKE's wildcards, so a typed % or _ matches itself.
    const like = `%${q.replace(/[!%_]/g, (c) => '!' + c)}%`;
    const rows = this.db.prepare(`
      SELECT c.id, c.account_id, c.name, c.data, a.username, a.is_guest FROM characters c JOIN accounts a ON a.id = c.account_id
      WHERE c.name LIKE ? ESCAPE '!' ORDER BY c.name LIMIT ?`).all(like, limit) as {
      id: number; account_id: number; name: string; data: string; username: string; is_guest: number;
    }[];
    return rows.map((r) => this.adminRow(r));
  }

  /** One character by id, with its account. */
  adminCharacter(id: number): AdminCharacterRow | undefined {
    const r = this.db.prepare(`
      SELECT c.id, c.account_id, c.name, c.data, a.username, a.is_guest FROM characters c JOIN accounts a ON a.id = c.account_id
      WHERE c.id = ?`).get(id) as { id: number; account_id: number; name: string; data: string; username: string; is_guest: number } | undefined;
    return r && this.adminRow(r);
  }

  private adminRow(r: { id: number; account_id: number; name: string; data: string; username: string; is_guest: number }): AdminCharacterRow {
    return { id: r.id, accountId: r.account_id, username: r.username, guest: r.is_guest === 1, name: r.name, data: upgradeCharacter(JSON.parse(r.data) as CharacterData) };
  }

  /** Every account with what the "ผู้ใช้ทั้งหมด" table needs (gold and levels read from the saves). */
  adminAccounts(): {
    id: number; username: string; guest: boolean; role: string | null; createdAt: number; lastOnline: number | null;
    banUntil: number | null; banReason: string | null; stashSize: number | null; stashGold: number;
    chars: { id: number; name: string; level: number; gold: number }[];
  }[] {
    const accs = this.db.prepare(`SELECT a.id, a.username, a.is_guest, a.admin_role, a.created_at, a.last_online, a.ban_until, a.ban_reason,
        json_extract(s.data, '$.size') AS stash_size, json_extract(s.data, '$.gold') AS stash_gold
      FROM accounts a LEFT JOIN stashes s ON s.account_id = a.id WHERE a.is_system = 0 ORDER BY a.id`).all() as {
      id: number; username: string; is_guest: number; admin_role: string | null; created_at: number; last_online: number | null;
      ban_until: number | null; ban_reason: string | null; stash_size: number | null; stash_gold: number | null;
    }[];
    const chars = this.db.prepare(`SELECT id, account_id, name, json_extract(data, '$.level') AS level, json_extract(data, '$.gold') AS gold
      FROM characters ORDER BY id`).all() as { id: number; account_id: number; name: string; level: number; gold: number }[];
    const by = new Map<number, { id: number; name: string; level: number; gold: number }[]>();
    for (const c of chars) {
      const list = by.get(c.account_id) ?? [];
      list.push({ id: c.id, name: c.name, level: Number(c.level) || 1, gold: Number(c.gold) || 0 });
      by.set(c.account_id, list);
    }
    return accs.map((a) => ({
      id: a.id, username: a.username, guest: a.is_guest === 1, role: a.admin_role, createdAt: a.created_at, lastOnline: a.last_online,
      banUntil: a.ban_until, banReason: a.ban_reason, stashSize: a.stash_size, stashGold: Number(a.stash_gold) || 0,
      chars: by.get(a.id) ?? [],
    }));
  }

  /** The account's characters with their full saves. */
  characterSaves(accountId: number): { id: number; data: CharacterData }[] {
    const rows = this.db.prepare('SELECT id, data FROM characters WHERE account_id = ? ORDER BY id').all(accountId) as { id: number; data: string }[];
    return rows.map((r) => ({ id: r.id, data: upgradeCharacter(JSON.parse(r.data) as CharacterData) }));
  }

  /** The account's stash if it has one saved (null for guests and accounts that never opened it). */
  savedStash(accountId: number): StashData | null {
    const r = this.db.prepare('SELECT data FROM stashes WHERE account_id = ?').get(accountId) as { data: string } | undefined;
    return r ? cleanStash(JSON.parse(r.data)) : null;
  }

  /** An active ban (end time in the future), or undefined. */
  activeBan(accountId: number, now = Date.now()): { until: number; reason: string } | undefined {
    const r = this.db.prepare('SELECT ban_until, ban_reason FROM accounts WHERE id = ? AND ban_until > ?').get(accountId, now) as
      { ban_until: number; ban_reason: string | null } | undefined;
    return r && { until: r.ban_until, reason: r.ban_reason ?? '' };
  }

  /** Bans (or with until = null, unbans) an account; a ban also ends its logins. */
  setBan(accountId: number, until: number | null, reason: string | null): void {
    this.db.prepare('UPDATE accounts SET ban_until = ?, ban_reason = ? WHERE id = ?').run(until, reason, accountId);
    if (until !== null) this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
  }

  /** New password hash for a real account; its logins end (everyone must log in again). */
  setPassword(accountId: number, passHash: string): boolean {
    const n = this.db.prepare('UPDATE accounts SET pass_hash = ? WHERE id = ? AND is_guest = 0').run(passHash, accountId).changes;
    if (n) this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
    return n > 0;
  }

  /** Deletes an account with its characters, stash and logins. */
  deleteAccount(accountId: number): boolean {
    return this.db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId).changes > 0;
  }

  /** Deletes one character by id (admin). */
  deleteCharacterById(id: number): boolean {
    return this.db.prepare('DELETE FROM characters WHERE id = ?').run(id).changes > 0;
  }

  // ------------------------------------------------------------ consignment market (see server/market.ts)

  /** Adds a listing (and its searchable stats); returns its id. Call inside the transaction that also saves the seller. */
  marketInsert(l: MarketInsert): number {
    const id = Number(this.db.prepare(`INSERT INTO market_listings (seller_account, seller_char, seller_name, entry, uid, name, kind,
      rarity, level, plus, cls, count, price, fee, created_at, expires_at, status, unit_price)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`).run(
      l.sellerAccount, l.sellerChar, l.sellerName, l.entry, l.uid, l.name, l.kind,
      l.rarity, l.level, l.plus, l.cls, l.count, l.price, l.fee, l.createdAt, l.expiresAt, l.unit ?? null,
    ).lastInsertRowid);
    const put = this.db.prepare('INSERT INTO market_listing_stats (listing_id, stat, value) VALUES (?, ?, ?)');
    for (const [stat, value] of Object.entries(l.stats)) if (value) put.run(id, stat, value);
    return id;
  }

  /** Listings this account has up right now (they count against its slots until sold, cancelled or expired). */
  marketActiveCount(accountId: number): number {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM market_listings WHERE seller_account = ? AND status = 'active'").get(accountId) as { n: number };
    return Number(r.n);
  }

  /** Whether this item (uid) is up for sale already. */
  marketUidListed(uid: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM market_listings WHERE uid = ? AND status = 'active'").get(uid);
  }

  marketGet(id: number): MarketDbRow | undefined {
    return this.db.prepare('SELECT * FROM market_listings WHERE id = ?').get(id) as MarketDbRow | undefined;
  }

  /** One page of listings for sale that match the search (cleaned by cleanQuery first). */
  marketSearch(q: MarketQuery, now: number, pageSize: number): { rows: MarketDbRow[]; total: number } {
    const where = ["l.status = 'active'", 'l.expires_at > ?'];
    const args: (string | number)[] = [now];
    if (q.kind) where.push('l.kind = ?'), args.push(q.kind);
    if (q.cls) where.push('(l.cls IS NULL OR l.cls = ?)'), args.push(q.cls);
    // Cards keep no rarity column: their rarity and group come from cardDef now (the owner may retune them).
    const cardIn = (ids: string[]) => (ids.length ? `(l.kind = 'card' AND json_extract(l.entry, '$.stone') IN (${ids.map(() => '?').join(', ')}))` : '0');
    if (q.rarities?.length) {
      const ids = marketCardIds(q.rarities, q.cardGroups);
      where.push(`(l.rarity IN (${q.rarities.map(() => '?').join(', ')}) OR ${cardIn(ids)})`), args.push(...q.rarities, ...ids);
    }
    if (q.cardGroups?.length) {
      const ids = marketCardIds(undefined, q.cardGroups);
      where.push(cardIn(ids)), args.push(...ids);
    }
    if (q.name) where.push("l.name LIKE ? ESCAPE '\\'"), args.push(`%${q.name.replace(/[\\%_]/g, (c) => '\\' + c)}%`);
    // Stones have no level: the level range only narrows gear.
    if (q.lvMin) where.push("(l.kind IN ('stone', 'consumable', 'card') OR l.level >= ?)"), args.push(q.lvMin);
    if (q.lvMax) where.push("(l.kind IN ('stone', 'consumable', 'card') OR l.level <= ?)"), args.push(q.lvMax);
    if (q.plusMin) where.push('l.plus >= ?'), args.push(q.plusMin);
    if (q.priceMax) where.push('l.price <= ?'), args.push(q.priceMax);
    for (const f of q.stats ?? []) {
      where.push('EXISTS (SELECT 1 FROM market_listing_stats s WHERE s.listing_id = l.id AND s.stat = ? AND s.value >= ?)');
      args.push(f.stat, f.min);
    }
    const sql = where.join(' AND ');
    const total = Number((this.db.prepare(`SELECT COUNT(*) AS n FROM market_listings l WHERE ${sql}`).get(...args) as { n: number }).n);
    const orderArgs: string[] = [];
    let order: string;
    switch (q.sort) {
      case 'priceDesc': order = 'l.price DESC, l.id DESC'; break;
      case 'newest': order = 'l.created_at DESC, l.id DESC'; break;
      case 'level': order = 'l.level DESC, l.price ASC, l.id ASC'; break;
      case 'ending': order = 'l.expires_at ASC, l.id ASC'; break;
      case 'stat':
        order = '(SELECT s.value FROM market_listing_stats s WHERE s.listing_id = l.id AND s.stat = ?) DESC, l.price ASC, l.id ASC';
        orderArgs.push(q.stats![0].stat);
        break;
      default: order = 'l.price ASC, l.id ASC';
    }
    const rows = this.db.prepare(`SELECT l.* FROM market_listings l WHERE ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...args, ...orderArgs, pageSize, (q.page ?? 0) * pageSize) as unknown as MarketDbRow[];
    return { rows, total };
  }

  /**
   * Price hints for listing something: the cheapest unit price now for sale, and the average unit price of
   * the last (up to 5) sales, for listings with this name and kind. A null = none. Unit = price / count (stones).
   */
  marketPriceRef(name: string, kind: string, now: number): { lowest: number | null; sold: number | null; soldN: number } {
    const low = this.db.prepare(`SELECT MIN(CAST(price AS REAL) / count) AS u FROM market_listings
      WHERE name = ? AND kind = ? AND status = 'active' AND expires_at > ? AND bot = 0`).get(name, kind, now) as { u: number | null };
    const sold = this.db.prepare(`SELECT price, count FROM market_listings WHERE name = ? AND kind = ? AND status = 'sold' AND bot = 0
      ORDER BY sold_at DESC LIMIT 5`).all(name, kind) as unknown as { price: number; count: number }[];
    const avg = sold.length ? sold.reduce((n, r) => n + r.price / Math.max(1, r.count), 0) / sold.length : null;
    return { lowest: low.u === null ? null : Math.ceil(low.u), sold: avg === null ? null : Math.round(avg), soldN: sold.length };
  }

  /**
   * Marks a listing sold, only if it is still for sale (not sold to someone a moment ago, cancelled or
   * expired). False = it wasn't, and nothing changed.
   */
  marketMarkSold(id: number, buyerAccount: number, buyerName: string, now: number, tax: number): boolean {
    // A bot listing's gold leaves the game (plan §12.3): its row counts as collected and told at once, so it never
    // waits in a claim box and the history prune removes it like any other.
    return this.db.prepare(`UPDATE market_listings SET status = 'sold', buyer_account = ?, buyer_name = ?, sold_at = ?, tax = ?,
      claimed_at = CASE WHEN bot = 1 THEN ? ELSE claimed_at END, notified_at = CASE WHEN bot = 1 THEN ? ELSE notified_at END
      WHERE id = ? AND status = 'active' AND expires_at > ?`).run(buyerAccount, buyerName, now, tax, now, now, id, now).changes === 1;
  }

  /**
   * Sells `n` pieces of a per-piece listing that has more than `n` left: takes them off the listing (count, total and
   * the stored stack) and adds a separate 'sold' row for them (its gold waits in the seller's claim box like any sale).
   * Only if the listing is still up, still at `unit` each and still has more than `n`; returns the sold row's id, or
   * null when it wasn't (and nothing changed). Call inside the transaction that also saves the buyer.
   */
  marketSellPart(id: number, n: number, unit: number, buyerAccount: number, buyerName: string, now: number, tax: number): number | null {
    const cut = this.db.prepare(`UPDATE market_listings SET count = count - ?, price = price - ?, entry = json_set(entry, '$.count', count - ?)
      WHERE id = ? AND status = 'active' AND expires_at > ? AND unit_price = ? AND count > ?`).run(n, n * unit, n, id, now, unit, n);
    if (cut.changes !== 1) return null;
    return Number(this.db.prepare(`INSERT INTO market_listings (seller_account, seller_char, seller_name, entry, uid, name, kind,
      rarity, level, plus, cls, count, price, fee, created_at, expires_at, status, buyer_account, buyer_name, sold_at, tax, unit_price)
      SELECT seller_account, seller_char, seller_name, json_set(entry, '$.count', ?), NULL, name, kind,
      rarity, level, plus, cls, ?, ?, 0, created_at, expires_at, 'sold', ?, ?, ?, ?, unit_price
      FROM market_listings WHERE id = ?`).run(n, n, n * unit, buyerAccount, buyerName, now, tax, id).lastInsertRowid);
  }

  /** Takes the account's own listing off sale (it goes to the claim box). False = not its listing, or no longer up. */
  marketCancel(id: number, accountId: number): boolean {
    return this.db.prepare("UPDATE market_listings SET status = 'cancelled' WHERE id = ? AND seller_account = ? AND status = 'active'")
      .run(id, accountId).changes === 1;
  }

  /** Ends every listing whose time is up; returns them (to tell their sellers). */
  marketExpire(now: number): MarketDbRow[] {
    return this.transaction(() => {
      const rows = this.db.prepare("SELECT * FROM market_listings WHERE status = 'active' AND expires_at <= ?").all(now) as unknown as MarketDbRow[];
      if (rows.length) {
        this.db.prepare("UPDATE market_listings SET status = 'expired' WHERE status = 'active' AND expires_at <= ?").run(now);
        // Bot listings (plan §12.3): nothing goes back to anyone, settled at once.
        this.db.prepare("UPDATE market_listings SET claimed_at = ?, notified_at = ? WHERE bot = 1 AND status = 'expired' AND claimed_at IS NULL").run(now, now);
      }
      return rows.map((r) => ({ ...r, status: 'expired' }));
    });
  }

  /** The account's listings still up, and the finished ones waiting in its claim box (oldest first). */
  marketMine(accountId: number): { active: MarketDbRow[]; box: MarketDbRow[] } {
    const active = this.db.prepare("SELECT * FROM market_listings WHERE seller_account = ? AND status = 'active' ORDER BY created_at")
      .all(accountId) as unknown as MarketDbRow[];
    return { active, box: this.marketBox(accountId) };
  }

  marketBox(accountId: number): MarketDbRow[] {
    return this.db.prepare(`SELECT * FROM market_listings WHERE seller_account = ? AND status <> 'active' AND claimed_at IS NULL
      ORDER BY COALESCE(sold_at, expires_at), id`).all(accountId) as unknown as MarketDbRow[];
  }

  marketBoxCount(accountId: number): number {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM market_listings WHERE seller_account = ? AND status <> 'active' AND claimed_at IS NULL")
      .get(accountId) as { n: number };
    return Number(r.n);
  }

  /** Marks a claim box row collected, only once. False = already collected (or not this account's). */
  marketMarkClaimed(id: number, accountId: number, now: number): boolean {
    return this.db.prepare(`UPDATE market_listings SET claimed_at = ?
      WHERE id = ? AND seller_account = ? AND status <> 'active' AND claimed_at IS NULL`).run(now, id, accountId).changes === 1;
  }

  /** Sold or expired listings the seller hasn't been told about yet. */
  marketUnnotified(accountId: number): MarketDbRow[] {
    return this.db.prepare(`SELECT * FROM market_listings WHERE seller_account = ? AND status IN ('sold', 'expired') AND notified_at IS NULL`)
      .all(accountId) as unknown as MarketDbRow[];
  }

  marketSetNotified(ids: readonly number[], now: number): void {
    const upd = this.db.prepare('UPDATE market_listings SET notified_at = ? WHERE id = ?');
    for (const id of ids) upd.run(now, id);
  }

  // ------------------------------------------------------------ bot market (server/bot-market.ts, plan §12)

  /**
   * The one system account every bot listing is sold under (made on first use, so it comes back after a wipe). It can't
   * log in (no scrypt hash, a username registration never allows), has no character, and every account list skips it.
   */
  systemAccountId(username: string): number {
    const r = this.db.prepare('SELECT id FROM accounts WHERE is_system = 1 LIMIT 1').get() as { id: number } | undefined;
    if (r) return Number(r.id);
    return Number(this.db.prepare("INSERT INTO accounts (username, pass_hash, created_at, is_system) VALUES (?, '!', ?, 1)")
      .run(username, Date.now()).lastInsertRowid);
  }

  /** Adds a bot listing (fee stored as a real one would show; nothing is charged). */
  marketBotInsert(l: MarketInsert, pullAt: number): number {
    return this.transaction(() => {
      const id = this.marketInsert(l);
      this.db.prepare('UPDATE market_listings SET bot = 1, bot_pull = ? WHERE id = ?').run(pullAt, id);
      return id;
    });
  }

  /** Bot listings up now (with their item kind), oldest first. */
  marketBotActive(): (MarketDbRow & { base_id: string | null })[] {
    return this.db.prepare(`SELECT *, json_extract(entry, '$.baseId') AS base_id FROM market_listings
      WHERE bot = 1 AND status = 'active' ORDER BY id`).all() as unknown as (MarketDbRow & { base_id: string | null })[];
  }

  /** Takes a bot listing down (looks like an owner's cancel to players; settled at once). False = no longer up. */
  marketBotPull(id: number, now: number): boolean {
    return this.db.prepare(`UPDATE market_listings SET status = 'cancelled', claimed_at = ?, notified_at = ?
      WHERE id = ? AND bot = 1 AND status = 'active'`).run(now, now, id).changes === 1;
  }

  /** Takes every bot listing down (all of them, or one seller name's); returns how many. */
  marketBotPullAll(now: number, sellerName?: string): number {
    const by = sellerName === undefined ? '' : ' AND seller_name = ? COLLATE NOCASE';
    return Number(this.db.prepare(`UPDATE market_listings SET status = 'cancelled', claimed_at = ?, notified_at = ?
      WHERE bot = 1 AND status = 'active'${by}`).run(now, now, ...(sellerName === undefined ? [] : [sellerName])).changes);
  }

  /**
   * Real players' prices for the same gear (plan §12.2, owner 2026-12-05): same kind (baseId) and grade, plus within
   * ±`plusNear`. `high` = their highest price up now, `median` = the middle of their last (up to 9) sales. Null = none.
   */
  marketRealPrices(baseId: string, rarity: string, plus: number, plusNear: number, now: number): { high: number | null; median: number | null } {
    const where = `bot = 0 AND json_extract(entry, '$.baseId') = ? AND rarity = ? AND plus BETWEEN ? AND ?`;
    const args = [baseId, rarity, plus - plusNear, plus + plusNear];
    const hi = this.db.prepare(`SELECT MAX(price) AS p FROM market_listings WHERE ${where} AND status = 'active' AND expires_at > ?`)
      .get(...args, now) as { p: number | null };
    const sold = (this.db.prepare(`SELECT price FROM market_listings WHERE ${where} AND status = 'sold' ORDER BY sold_at DESC LIMIT 9`)
      .all(...args) as { price: number }[]).map((r) => Number(r.price)).sort((a, b) => a - b);
    const median = sold.length ? (sold.length % 2 ? sold[(sold.length - 1) / 2] : Math.round((sold[sold.length / 2 - 1] + sold[sold.length / 2]) / 2)) : null;
    return { high: hi.p === null ? null : Number(hi.p), median };
  }

  /** Bot listings sold since `from`: when, and what the buyer paid (gold that left the game). */
  marketBotSales(from: number): { at: number; price: number }[] {
    return (this.db.prepare("SELECT sold_at, price FROM market_listings WHERE bot = 1 AND status = 'sold' AND sold_at >= ? ORDER BY sold_at")
      .all(from) as { sold_at: number; price: number }[]).map((r) => ({ at: Number(r.sold_at), price: Number(r.price) }));
  }

  /** Whether a bot name ever had a listing (its name must then stay reserved when removed, plan §12.3). */
  marketBotNameUsed(name: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM market_listings WHERE bot = 1 AND seller_name = ? COLLATE NOCASE LIMIT 1').get(name);
  }

  // ------------------------------------------------------------ crystal market (server/crystal-market.ts)

  crystalOrderInsert(o: { accountId: number; side: string; price: number; qty: number; left: number; at: number; expiresAt: number }): number {
    return Number(this.db.prepare(`INSERT INTO crystal_orders (account_id, side, price, qty, qty_left, created_at, expires_at, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`).run(o.accountId, o.side, o.price, o.qty, o.left, o.at, o.expiresAt).lastInsertRowid);
  }

  crystalOrderGet(id: number): CrystalOrderDbRow | undefined {
    return this.db.prepare('SELECT * FROM crystal_orders WHERE id = ?').get(id) as unknown as CrystalOrderDbRow | undefined;
  }

  /** The account's open orders, oldest first. */
  crystalOrdersOf(accountId: number): CrystalOrderDbRow[] {
    return this.db.prepare("SELECT * FROM crystal_orders WHERE account_id = ? AND status = 'open' ORDER BY id")
      .all(accountId) as unknown as CrystalOrderDbRow[];
  }

  /**
   * Orders on `side` that can be matched now, in matching order: best price first (highest buy, lowest sell), then
   * the older first. `limit` = the worst price accepted (null = any).
   */
  crystalMatchable(side: 'buy' | 'sell', limit: number | null, now: number): CrystalOrderDbRow[] {
    const buy = side === 'buy';
    const sql = `SELECT * FROM crystal_orders WHERE status = 'open' AND side = ? AND expires_at > ?
      ${limit === null ? '' : `AND price ${buy ? '>=' : '<='} ?`} ORDER BY price ${buy ? 'DESC' : 'ASC'}, id`;
    const args = limit === null ? [side, now] : [side, now, limit];
    return this.db.prepare(sql).all(...args) as unknown as CrystalOrderDbRow[];
  }

  /** The board's best `depth` prices on one side, each with every open order there added up. */
  crystalLevels(side: 'buy' | 'sell', now: number, depth: number): { price: number; qty: number }[] {
    const rows = this.db.prepare(`SELECT price, SUM(qty_left) AS qty FROM crystal_orders WHERE status = 'open' AND side = ? AND expires_at > ?
      GROUP BY price ORDER BY price ${side === 'buy' ? 'DESC' : 'ASC'} LIMIT ?`).all(side, now, depth) as { price: number; qty: number }[];
    return rows.map((r) => ({ price: Number(r.price), qty: Number(r.qty) }));
  }

  /** Takes `n` off an open order that still has that many (none left = 'filled'). False = it hadn't, nothing changed. */
  crystalOrderTake(id: number, n: number, now: number): boolean {
    return this.db.prepare(`UPDATE crystal_orders SET qty_left = qty_left - ?, status = CASE WHEN qty_left = ? THEN 'filled' ELSE status END
      WHERE id = ? AND status = 'open' AND expires_at > ? AND qty_left >= ?`).run(n, n, id, now, n).changes === 1;
  }

  /** Ends the account's own open order (cancelled or out of time). False = not its order, or no longer open. */
  crystalOrderEnd(id: number, accountId: number): boolean {
    return this.db.prepare("UPDATE crystal_orders SET status = 'ended' WHERE id = ? AND account_id = ? AND status = 'open'")
      .run(id, accountId).changes === 1;
  }

  /** Orders whose time is up (still 'open'); the caller ends each and gives back what it held. */
  crystalOrdersDue(now: number): CrystalOrderDbRow[] {
    return this.db.prepare("SELECT * FROM crystal_orders WHERE status = 'open' AND expires_at <= ?").all(now) as unknown as CrystalOrderDbRow[];
  }

  crystalTradeInsert(t: { buyAccount: number; sellAccount: number; price: number; qty: number; tax: number; taker: 'buy' | 'sell'; at: number }): number {
    return Number(this.db.prepare(`INSERT INTO crystal_trades (buy_account, sell_account, price, qty, tax, taker, at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(t.buyAccount, t.sellAccount, t.price, t.qty, t.tax, t.taker, t.at).lastInsertRowid);
  }

  /** Matches from `since` on, oldest first. */
  crystalPrints(since: number): { price: number; qty: number; at: number }[] {
    const rows = this.db.prepare('SELECT price, qty, at FROM crystal_trades WHERE at >= ? ORDER BY at, id').all(since) as { price: number; qty: number; at: number }[];
    return rows.map((r) => ({ price: Number(r.price), qty: Number(r.qty), at: Number(r.at) }));
  }

  /** The price of the latest match before `before` (null = of all); null = none. */
  crystalLastPrice(before: number | null = null): number | null {
    const r = (before === null
      ? this.db.prepare('SELECT price FROM crystal_trades ORDER BY at DESC, id DESC LIMIT 1').get()
      : this.db.prepare('SELECT price FROM crystal_trades WHERE at < ? ORDER BY at DESC, id DESC LIMIT 1').get(before)) as { price: number } | undefined;
    return r ? Number(r.price) : null;
  }

  /** High, low and volume of the matches from `since` on. */
  crystalRange(since: number): { high: number | null; low: number | null; vol: number } {
    const r = this.db.prepare('SELECT MAX(price) AS high, MIN(price) AS low, COALESCE(SUM(qty), 0) AS vol FROM crystal_trades WHERE at >= ?')
      .get(since) as { high: number | null; low: number | null; vol: number };
    return { high: r.high === null ? null : Number(r.high), low: r.low === null ? null : Number(r.low), vol: Number(r.vol) };
  }

  /** Matches of the account's resting orders it hasn't been told about. */
  crystalUntold(accountId: number): CrystalTradeDbRow[] {
    return this.db.prepare(`SELECT * FROM crystal_trades WHERE maker_told_at IS NULL
      AND ((taker = 'buy' AND sell_account = ?) OR (taker = 'sell' AND buy_account = ?))`).all(accountId, accountId) as unknown as CrystalTradeDbRow[];
  }

  crystalSetTold(ids: readonly number[], now: number): void {
    const upd = this.db.prepare('UPDATE crystal_trades SET maker_told_at = ? WHERE id = ?');
    for (const id of ids) upd.run(now, id);
  }

  crystalPayoutInsert(r: { accountId: number; kind: 'sale' | 'refund'; qty: number; price: number; gold: number; tax: number; at: number }): void {
    this.db.prepare('INSERT INTO crystal_payouts (account_id, kind, qty, price, gold, tax, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(r.accountId, r.kind, r.qty, r.price, r.gold, r.tax, r.at);
  }

  /** The account's claim box (oldest first). */
  crystalBox(accountId: number): CrystalPayoutDbRow[] {
    return this.db.prepare('SELECT * FROM crystal_payouts WHERE account_id = ? AND claimed_at IS NULL ORDER BY at, id')
      .all(accountId) as unknown as CrystalPayoutDbRow[];
  }

  crystalBoxCount(accountId: number): number {
    const r = this.db.prepare('SELECT COUNT(*) AS n FROM crystal_payouts WHERE account_id = ? AND claimed_at IS NULL').get(accountId) as { n: number };
    return Number(r.n);
  }

  /** Marks a claim box row collected, only once. */
  crystalPayoutClaim(id: number, accountId: number, now: number): boolean {
    return this.db.prepare('UPDATE crystal_payouts SET claimed_at = ? WHERE id = ? AND account_id = ? AND claimed_at IS NULL')
      .run(now, id, accountId).changes === 1;
  }

  // ------------------------------------------------------------ daily login (server/daily.ts)

  /** Marks a day as got; false when this account already has it (so a race can't deliver twice). */
  dailyClaim(accountId: number, day: string, makeup: boolean, at: number): boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO daily_claims (account_id, day, makeup, at) VALUES (?, ?, ?, ?)')
      .run(accountId, day, makeup ? 1 : 0, at).changes) === 1;
  }

  /** The days this account got in one month ('YYYY-MM'): day of the month → was it a make-up. */
  dailyMonth(accountId: number, month: string): Map<number, boolean> {
    const rows = this.db.prepare("SELECT day, makeup FROM daily_claims WHERE account_id = ? AND day LIKE ? || '-%'").all(accountId, month) as { day: string; makeup: number }[];
    return new Map(rows.map((r) => [Number(r.day.slice(8)), r.makeup === 1]));
  }

  /** Marks a bonus tier as got in one month; false when this account already has it. */
  dailyBonusClaim(accountId: number, month: string, tier: number, at: number): boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO daily_bonus_claims (account_id, month, tier, at) VALUES (?, ?, ?, ?)')
      .run(accountId, month, tier, at).changes) === 1;
  }

  /** The bonus tiers this account got in one month ('YYYY-MM'). */
  dailyBonusGot(accountId: number, month: string): Set<number> {
    const rows = this.db.prepare('SELECT tier FROM daily_bonus_claims WHERE account_id = ? AND month = ?').all(accountId, month) as { tier: number }[];
    return new Set(rows.map((r) => r.tier));
  }

  /** The mail send kept for this key, if it still exists. */
  dailyMailSend(key: string): number | undefined {
    const r = this.db.prepare('SELECT d.send_id AS id FROM daily_mail d JOIN mail_sends s ON s.id = d.send_id WHERE d.key = ?').get(key) as { id: number } | undefined;
    return r?.id;
  }

  dailyMailKeep(key: string, sendId: number): void {
    this.db.prepare('INSERT OR REPLACE INTO daily_mail (key, send_id) VALUES (?, ?)').run(key, sendId);
  }

  // ------------------------------------------------------------ mailbox (server/mail.ts)

  /** Adds a send (its box rows come from mailBoxAdd / mailBoxFanout in the same transaction); returns its id. */
  mailSendInsert(s: { senderId: number | null; senderName: string; target: string; title: string; body: string; attach: string; hasAttach: boolean; at: number; expiresAt: number }): number {
    const r = this.db.prepare(`INSERT INTO mail_sends (sender_id, sender_name, target, title, body, attach, has_attach, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(s.senderId, s.senderName, s.target, s.title, s.body, s.attach, s.hasAttach ? 1 : 0, s.at, s.expiresAt);
    return Number(r.lastInsertRowid);
  }

  mailBoxAdd(sendId: number, accountId: number, charId: number | null): void {
    this.db.prepare('INSERT INTO mail_box (send_id, account_id, char_id) VALUES (?, ?, ?)').run(sendId, accountId, charId);
  }

  /** One copy per existing character ('chars') or per existing account ('accounts'), guests never; returns the count. */
  mailBoxFanout(sendId: number, kind: 'chars' | 'accounts'): number {
    const r = kind === 'chars'
      ? this.db.prepare(`INSERT INTO mail_box (send_id, account_id, char_id) SELECT ?, c.account_id, c.id FROM characters c
          JOIN accounts a ON a.id = c.account_id WHERE a.is_guest = 0`).run(sendId)
      : this.db.prepare('INSERT INTO mail_box (send_id, account_id, char_id) SELECT ?, id, NULL FROM accounts WHERE is_guest = 0 AND is_system = 0').run(sendId);
    return Number(r.changes);
  }

  /** A character by exact name (any case), with its account. */
  characterByName(name: string): { id: number; accountId: number; name: string; guest: boolean } | undefined {
    const r = this.db.prepare(`SELECT c.id, c.account_id, c.name, a.is_guest FROM characters c JOIN accounts a ON a.id = c.account_id
      WHERE c.name = ? COLLATE NOCASE LIMIT 1`).get(name) as { id: number; account_id: number; name: string; is_guest: number } | undefined;
    return r && { id: r.id, accountId: r.account_id, name: r.name, guest: r.is_guest === 1 };
  }

  /** Mail one character can see: its own copies and its account's, not deleted, recalled or expired. Newest first. */
  mailInbox(accountId: number, charId: number, now: number): MailDbRow[] {
    return this.db.prepare(`${MAIL_SELECT} WHERE b.account_id = ? AND (b.char_id IS NULL OR b.char_id = ?) AND b.deleted_at IS NULL
      AND b.recalled_at IS NULL AND s.expires_at > ? ORDER BY s.created_at DESC, b.id DESC`).all(accountId, charId, now) as unknown as MailDbRow[];
  }

  mailGet(id: number, accountId: number, charId: number, now: number): MailDbRow | undefined {
    return this.db.prepare(`${MAIL_SELECT} WHERE b.id = ? AND b.account_id = ? AND (b.char_id IS NULL OR b.char_id = ?) AND b.deleted_at IS NULL
      AND b.recalled_at IS NULL AND s.expires_at > ?`).get(id, accountId, charId, now) as unknown as MailDbRow | undefined;
  }

  mailMarkRead(id: number, now: number): void {
    this.db.prepare('UPDATE mail_box SET read_at = ? WHERE id = ? AND read_at IS NULL').run(now, id);
  }

  /**
   * Marks the copy claimed, only if it still can be (not claimed, deleted, recalled or expired).
   * False = it can't: the caller must not give anything. Call inside the transaction that saves the character.
   */
  mailMarkClaimed(id: number, charId: number, now: number): boolean {
    return Number(this.db.prepare(`UPDATE mail_box SET claimed_at = ?, claimed_char = ?, read_at = COALESCE(read_at, ?)
      WHERE id = ? AND claimed_at IS NULL AND deleted_at IS NULL AND recalled_at IS NULL
      AND (SELECT expires_at FROM mail_sends WHERE id = send_id) > ?`).run(now, charId, now, id, now).changes) === 1;
  }

  /** Deletes a copy once it is read, unless it still has unclaimed attachments. */
  mailDelete(id: number, accountId: number, charId: number, now: number): boolean {
    return Number(this.db.prepare(`UPDATE mail_box SET deleted_at = ? WHERE id = ? AND account_id = ? AND (char_id IS NULL OR char_id = ?)
      AND deleted_at IS NULL AND read_at IS NOT NULL AND (claimed_at IS NOT NULL OR (SELECT has_attach FROM mail_sends WHERE id = send_id) = 0)`)
      .run(now, id, accountId, charId).changes) === 1;
  }

  /** Deletes every read copy with nothing left to claim; returns how many. */
  mailDeleteRead(accountId: number, charId: number, now: number): number {
    return Number(this.db.prepare(`UPDATE mail_box SET deleted_at = ? WHERE account_id = ? AND (char_id IS NULL OR char_id = ?)
      AND deleted_at IS NULL AND recalled_at IS NULL AND read_at IS NOT NULL
      AND (claimed_at IS NOT NULL OR (SELECT has_attach FROM mail_sends WHERE id = send_id) = 0)`).run(now, accountId, charId).changes);
  }

  mailUnread(accountId: number, charId: number, now: number): number {
    return (this.db.prepare(`SELECT COUNT(*) AS n FROM mail_box b JOIN mail_sends s ON s.id = b.send_id WHERE b.account_id = ?
      AND (b.char_id IS NULL OR b.char_id = ?) AND b.deleted_at IS NULL AND b.recalled_at IS NULL AND b.read_at IS NULL AND s.expires_at > ?`)
      .get(accountId, charId, now) as { n: number }).n;
  }

  /** Marks every unread mail of this character / account as read (attachments stay unclaimed); returns how many. */
  mailMarkAllRead(accountId: number, charId: number, now: number): number {
    return Number(this.db.prepare(`UPDATE mail_box SET read_at = ? WHERE account_id = ? AND (char_id IS NULL OR char_id = ?)
      AND deleted_at IS NULL AND recalled_at IS NULL AND read_at IS NULL
      AND (SELECT expires_at FROM mail_sends WHERE id = send_id) > ?`).run(now, accountId, charId, now).changes);
  }

  /** Marks this character's new mail as announced; returns how many were new. */
  mailTakeFresh(accountId: number, charId: number, now: number): number {
    return Number(this.db.prepare(`UPDATE mail_box SET notified_at = ? WHERE account_id = ? AND (char_id IS NULL OR char_id = ?) AND notified_at IS NULL
      AND deleted_at IS NULL AND recalled_at IS NULL AND (SELECT expires_at FROM mail_sends WHERE id = send_id) > ?`).run(now, accountId, charId, now).changes);
  }

  /** Pulls back every copy of a send that nobody has claimed; returns how many. */
  mailRecall(sendId: number, now: number): number {
    return Number(this.db.prepare('UPDATE mail_box SET recalled_at = ? WHERE send_id = ? AND claimed_at IS NULL AND recalled_at IS NULL')
      .run(now, sendId).changes);
  }

  /** Sends, newest first, with how many copies there are and how many were read / claimed / pulled back. */
  mailHistory(limit: number, before?: number): MailSendDbRow[] {
    return this.db.prepare(`SELECT s.id, s.created_at, s.sender_name, s.target, s.title, s.body, s.attach,
        (SELECT COUNT(*) FROM mail_box WHERE send_id = s.id) AS recipients,
        (SELECT COUNT(*) FROM mail_box WHERE send_id = s.id AND read_at IS NOT NULL) AS read,
        (SELECT COUNT(*) FROM mail_box WHERE send_id = s.id AND claimed_at IS NOT NULL) AS claimed,
        (SELECT COUNT(*) FROM mail_box WHERE send_id = s.id AND recalled_at IS NOT NULL) AS recalled
      FROM mail_sends s WHERE s.id < ? ORDER BY s.id DESC LIMIT ?`).all(before ?? Number.MAX_SAFE_INTEGER, limit) as unknown as MailSendDbRow[];
  }

  mailSend(id: number): MailSendDbRow | undefined {
    const r = this.mailHistory(1, id + 1)[0];
    return r?.id === id ? r : undefined;
  }

  /** Who got a send and what they did with it (the first `limit` copies). */
  mailRecipients(sendId: number, limit: number): { account: string; char: string | null; read: boolean; claimed: boolean; recalled: boolean }[] {
    const rows = this.db.prepare(`SELECT a.username, c.name, b.read_at, b.claimed_at, b.recalled_at FROM mail_box b
      JOIN accounts a ON a.id = b.account_id LEFT JOIN characters c ON c.id = b.char_id WHERE b.send_id = ? ORDER BY b.id LIMIT ?`)
      .all(sendId, limit) as { username: string; name: string | null; read_at: number | null; claimed_at: number | null; recalled_at: number | null }[];
    return rows.map((r) => ({ account: r.username, char: r.name, read: r.read_at !== null, claimed: r.claimed_at !== null, recalled: r.recalled_at !== null }));
  }

  /** A consistent copy of the whole database, made while the server runs (SQLite VACUUM INTO). */
  backupTo(file: string): void {
    this.db.prepare('VACUUM INTO ?').run(file);
  }

  // ------------------------------------------------------------ play sessions, chat log, samples

  /** A new play session; returns its row id (closed by endPlaySession). */
  startPlaySession(r: { accountId: number; username: string; guest: boolean; charId: number; charName: string; ip: string }, at = Date.now()): number {
    return Number(this.db.prepare(`INSERT INTO play_sessions (account_id, username, guest, char_id, char_name, joined_at, ip)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(r.accountId, r.username, r.guest ? 1 : 0, r.charId, r.charName, at, r.ip).lastInsertRowid);
  }

  endPlaySession(id: number, r: { gpu: string | null; avgRtt: number | null; avgFps: number | null }, at = Date.now()): void {
    this.db.prepare('UPDATE play_sessions SET left_at = ?, gpu = ?, avg_rtt = ?, avg_fps = ? WHERE id = ?').run(at, r.gpu, r.avgRtt, r.avgFps, id);
  }

  /**
   * One page of play sessions plus how many match. `q` is checked by the caller; `openIds` are the rows
   * still playing (their length counts up to `now`). Sort columns come only from SESSION_SORT_SQL.
   */
  playSessions(q: SessionQuery, openIds: number[], now = Date.now()): { rows: PlaySessionRow[]; total: number; page: number } {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q.accountId !== undefined) where.push('account_id = ?'), args.push(q.accountId);
    if (q.from !== undefined) where.push('joined_at >= ?'), args.push(q.from);
    if (q.to !== undefined) where.push('joined_at < ?'), args.push(q.to);
    if (q.q) {
      const like = `%${q.q.replace(/[!%_]/g, (c) => '!' + c)}%`;
      // Guests are shown (and found) as "Guest", not by their hidden username.
      where.push(`(${GUEST_AS_GUEST} LIKE ? ESCAPE '!' OR char_name LIKE ? ESCAPE '!' OR ip LIKE ? ESCAPE '!')`);
      args.push(like, like, like);
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number((this.db.prepare(`SELECT COUNT(*) AS n FROM play_sessions ${w}`).get(...args) as { n: number }).n);
    const page = Math.max(1, Math.min(q.page, Math.ceil(total / q.size)));
    const key = sessionSortSql(q.sort, openIds, now);
    const dir = q.desc ? 'DESC' : 'ASC';
    // Empty values last in both directions; ties keep the newest first.
    const rows = this.db.prepare(`SELECT *, (${key}) AS sort_key FROM play_sessions ${w}
      ORDER BY sort_key IS NULL, sort_key ${dir}, id DESC LIMIT ? OFFSET ?`)
      .all(...args, q.size, (page - 1) * q.size) as {
      id: number; account_id: number; username: string; guest: number; char_id: number; char_name: string; joined_at: number;
      left_at: number | null; ip: string; gpu: string | null; avg_rtt: number | null; avg_fps: number | null;
    }[];
    return { total, page, rows: rows.map((r) => ({
      id: r.id, accountId: r.account_id, username: r.guest ? 'Guest' : r.username, guest: r.guest === 1, charId: r.char_id, charName: r.char_name,
      joinedAt: r.joined_at, leftAt: r.left_at, ip: r.ip, gpu: r.gpu, avgRtt: r.avg_rtt, avgFps: r.avg_fps, online: false,
    })) };
  }

  logChat(r: { accountId: number; username: string; charName: string; zone: string; text: string }, at = Date.now()): void {
    this.db.prepare('INSERT INTO chat_log (at, account_id, username, char_name, zone, text) VALUES (?, ?, ?, ?, ?, ?)')
      .run(at, r.accountId, r.username, r.charName, r.zone, r.text);
  }

  /** Newest first; `q` matches the text, the username or the character name. */
  chatLog(limit: number, q: string, before?: number): ChatLogRow[] {
    const like = `%${q.replace(/[!%_]/g, (c) => '!' + c)}%`;
    const rows = this.db.prepare(`SELECT * FROM chat_log WHERE id < ?
      AND (? = '' OR text LIKE ? ESCAPE '!' OR username LIKE ? ESCAPE '!' OR char_name LIKE ? ESCAPE '!')
      ORDER BY id DESC LIMIT ?`).all(before ?? Number.MAX_SAFE_INTEGER, q, like, like, like, limit) as {
      id: number; at: number; account_id: number; username: string; char_name: string; zone: string; text: string;
    }[];
    return rows.map((r) => ({ id: r.id, at: r.at, accountId: r.account_id, username: r.username, charName: r.char_name, zone: r.zone, text: r.text }));
  }

  chatMessage(id: number): ChatLogRow | undefined {
    return this.chatLog(1, '', id + 1).find((r) => r.id === id);
  }

  deleteChat(id: number): boolean {
    return this.db.prepare('DELETE FROM chat_log WHERE id = ?').run(id).changes > 0;
  }

  /** `total` = real players only; `bots` = bots online then, kept apart (docs/systems/bots.md). */
  addSample(r: { total: number; zones: Record<string, number>; avgLevel: number | null; avgRtt: number | null; bots?: number }, at = Date.now()): void {
    this.db.prepare('INSERT OR REPLACE INTO online_samples (at, total, zones, avg_level, avg_rtt, bots) VALUES (?, ?, ?, ?, ?, ?)')
      .run(at, r.total, JSON.stringify(r.zones), r.avgLevel, r.avgRtt, r.bots ?? 0);
  }

  samples(from: number): { at: number; total: number; avgLevel: number | null; avgRtt: number | null }[] {
    return (this.db.prepare('SELECT at, total, avg_level, avg_rtt FROM online_samples WHERE at >= ? ORDER BY at').all(from) as {
      at: number; total: number; avg_level: number | null; avg_rtt: number | null;
    }[]).map((r) => ({ at: r.at, total: r.total, avgLevel: r.avg_level, avgRtt: r.avg_rtt }));
  }

  /** Real accounts' sign-up times since `from` (for the sign-ups per day graph). */
  signupTimes(from: number): number[] {
    return (this.db.prepare('SELECT created_at FROM accounts WHERE is_guest = 0 AND is_system = 0 AND created_at >= ?').all(from) as { created_at: number }[])
      .map((r) => r.created_at);
  }

  /** Average level of every saved character right now. */
  averageLevel(): number | null {
    const r = this.db.prepare("SELECT AVG(json_extract(data, '$.level')) AS v FROM characters").get() as { v: number | null };
    return r.v;
  }

  /** Deletes history older than the given ages; returns how many rows went. */
  pruneHistory(now: number, days: { sessions: number; chat: number; samples: number }): number {
    const day = 24 * 60 * 60 * 1000;
    return Number(this.db.prepare('DELETE FROM play_sessions WHERE joined_at < ?').run(now - days.sessions * day).changes)
      + Number(this.db.prepare('DELETE FROM chat_log WHERE at < ?').run(now - days.chat * day).changes)
      + Number(this.db.prepare('DELETE FROM online_samples WHERE at < ?').run(now - days.samples * day).changes)
      // Market history: listings collected long enough ago (never one still up or waiting in a claim box).
      + Number(this.db.prepare('DELETE FROM market_listings WHERE claimed_at IS NOT NULL AND claimed_at < ?')
        .run(now - MARKET_HISTORY_DAYS * day).changes)
      // Mail sent long ago (it expired 30 days after sending); the history keeps 60 days, copies go with it.
      + Number(this.db.prepare('DELETE FROM mail_sends WHERE created_at < ?').run(now - MAIL_HISTORY_DAYS * day).changes);
  }

  /**
   * Records one finished trade (call inside the transaction that saves both characters). `*_items` are JSON
   * lists of text lines; `a_gold` is what A sent (B got it minus `a_tax`), and the same the other way.
   */
  tradeLogInsert(r: { at: number; zone: string; a: TradeLogSide; b: TradeLogSide }): number {
    return Number(this.db.prepare(`INSERT INTO trade_log (at, zone, a_char, a_account, a_name, b_char, b_account, b_name,
      a_items, b_items, a_gold, b_gold, a_tax, b_tax) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      r.at, r.zone, r.a.charId, r.a.accountId, r.a.name, r.b.charId, r.b.accountId, r.b.name,
      JSON.stringify(r.a.items), JSON.stringify(r.b.items), r.a.gold, r.b.gold, r.a.tax, r.b.tax,
    ).lastInsertRowid);
  }

  /** The newest trades first; `q` = part of either player's name. */
  tradeLog(limit: number, before?: number, q?: string): TradeLogRow[] {
    const like = q ? `%${q.replace(/[!%_]/g, (c) => `!${c}`)}%` : null;
    const rows = this.db.prepare(`SELECT * FROM trade_log WHERE id < ?
      ${like ? "AND (a_name LIKE ? ESCAPE '!' OR b_name LIKE ? ESCAPE '!')" : ''} ORDER BY id DESC LIMIT ?`)
      .all(...(like ? [before ?? Number.MAX_SAFE_INTEGER, like, like, limit] : [before ?? Number.MAX_SAFE_INTEGER, limit])) as {
      id: number; at: number; zone: string; a_char: number; a_name: string; b_char: number; b_name: string;
      a_items: string; b_items: string; a_gold: number; b_gold: number; a_tax: number; b_tax: number;
    }[];
    const lines = (json: string): string[] => {
      try {
        const v = JSON.parse(json);
        return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
      } catch {
        return [];
      }
    };
    return rows.map((r) => ({
      id: r.id, at: r.at, zone: r.zone,
      a: { charId: r.a_char, name: r.a_name, items: lines(r.a_items), gold: r.a_gold, tax: r.a_tax },
      b: { charId: r.b_char, name: r.b_name, items: lines(r.b_items), gold: r.b_gold, tax: r.b_tax },
    }));
  }

  // ------------------------------------------------------------ Power data from real play (src/shared/powerStats.ts)

  powerFightAdd(f: { at: number; boss: string; keys: number; result: string; sec: number; members: string }): void {
    this.db.prepare('INSERT INTO power_fights (at, boss, keys, result, sec, members) VALUES (?, ?, ?, ?, ?, ?)')
      .run(f.at, f.boss, f.keys, f.result, f.sec, f.members);
  }
  /** The newest `limit` boss-room ends. */
  powerFights(limit: number): { at: number; boss: string; keys: number; result: string; sec: number; members: string }[] {
    return this.db.prepare('SELECT at, boss, keys, result, sec, members FROM power_fights ORDER BY id DESC LIMIT ?').all(limit) as
      { at: number; boss: string; keys: number; result: string; sec: number; members: string }[];
  }
  /** Adds minutes and deaths to a farm map's Power band. */
  powerFarmAdd(zone: string, cls: string, band: number, minutes: number, deaths: number): void {
    this.db.prepare(`INSERT INTO power_farm (zone, cls, band, minutes, deaths) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(zone, cls, band) DO UPDATE SET minutes = minutes + excluded.minutes, deaths = deaths + excluded.deaths`)
      .run(zone, cls, band, minutes, deaths);
  }
  powerFarm(): { zone: string; cls: string; band: number; minutes: number; deaths: number }[] {
    return this.db.prepare('SELECT zone, cls, band, minutes, deaths FROM power_farm').all() as
      { zone: string; cls: string; band: number; minutes: number; deaths: number }[];
  }
  /** Clears both tables (owner, /admin). */
  powerReset(): void {
    this.db.exec('DELETE FROM power_fights; DELETE FROM power_farm;');
  }

  // ------------------------------------------------------------ bug reports (server/reports.ts)

  insertReport(r: Omit<AdminReportRow, 'id' | 'status' | 'banned'>): number {
    const res = this.db.prepare(`INSERT INTO reports (at, account_id, username, char_name, topic, text, zone, channel, x, z, level, rtt, fps, ip)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(r.at, r.accountId, r.username, r.charName, r.topic, r.text, r.zone, r.channel, r.x, r.z, r.level, r.rtt, r.fps, r.ip);
    return Number(res.lastInsertRowid);
  }

  /** The account's reports since `since` (newest first): time and text, for the cooldown, daily cap and duplicate checks. */
  reportsOfAccountSince(accountId: number, since: number): { at: number; text: string }[] {
    return this.db.prepare('SELECT at, text FROM reports WHERE account_id = ? AND at > ? ORDER BY at DESC').all(accountId, since) as { at: number; text: string }[];
  }

  reportCountByIpSince(ip: string, since: number): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS n FROM reports WHERE ip = ? AND at > ?').get(ip, since) as { n: number }).n);
  }

  reportCountSince(since: number): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS n FROM reports WHERE at > ?').get(since) as { n: number }).n);
  }

  isReportBanned(accountId: number): boolean {
    return !!this.db.prepare('SELECT 1 FROM report_bans WHERE account_id = ?').get(accountId);
  }

  setReportBan(accountId: number, banned: boolean, byName: string, at = Date.now()): void {
    if (banned) this.db.prepare('INSERT OR REPLACE INTO report_bans (account_id, at, by_name) VALUES (?, ?, ?)').run(accountId, at, byName);
    else this.db.prepare('DELETE FROM report_bans WHERE account_id = ?').run(accountId);
  }

  /** Reports newest first, optionally of one topic / status, starting below id `before`. */
  listReports(limit: number, before: number | undefined, topic: string | undefined, status: string | undefined): AdminReportRow[] {
    const rows = this.db.prepare(`SELECT r.*, EXISTS (SELECT 1 FROM report_bans b WHERE b.account_id = r.account_id) AS banned FROM reports r
      WHERE r.id < ? AND (? IS NULL OR r.topic = ?) AND (? IS NULL OR r.status = ?) ORDER BY r.id DESC LIMIT ?`)
      .all(before ?? Number.MAX_SAFE_INTEGER, topic ?? null, topic ?? null, status ?? null, status ?? null, limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id), at: Number(r.at), accountId: Number(r.account_id), username: String(r.username), charName: String(r.char_name),
      topic: r.topic as AdminReportRow['topic'], text: String(r.text), status: r.status as AdminReportRow['status'], zone: String(r.zone),
      channel: r.channel === null ? null : Number(r.channel), x: Number(r.x), z: Number(r.z), level: Number(r.level),
      rtt: r.rtt === null ? null : Number(r.rtt), fps: r.fps === null ? null : Number(r.fps), ip: String(r.ip), banned: !!r.banned,
    }));
  }

  /** Returns the report's account id and old status, or undefined if there is no such report. */
  setReportStatus(id: number, status: string): { accountId: number; old: string } | undefined {
    const r = this.db.prepare('SELECT account_id, status FROM reports WHERE id = ?').get(id) as { account_id: number; status: string } | undefined;
    if (!r) return undefined;
    this.db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(status, id);
    return { accountId: r.account_id, old: r.status };
  }

  /** Records one admin action. */
  audit(adminId: number | null, adminName: string, action: string, target: string, details: string, at = Date.now()): void {
    this.db.prepare('INSERT INTO admin_audit (at, admin_id, admin_name, action, target, details) VALUES (?, ?, ?, ?, ?, ?)')
      .run(at, adminId, adminName, action, target, details);
  }

  /** The newest audit rows first. */
  auditLog(limit: number, before?: number): AuditRow[] {
    const rows = this.db.prepare(`SELECT id, at, admin_name, action, target, details FROM admin_audit
      WHERE id < ? ORDER BY id DESC LIMIT ?`).all(before ?? Number.MAX_SAFE_INTEGER, limit) as {
      id: number; at: number; admin_name: string; action: string; target: string; details: string;
    }[];
    return rows.map((r) => ({ id: r.id, at: r.at, admin: r.admin_name, action: r.action, target: r.target, details: r.details }));
  }
}

/** A redeem_codes row as the shared shape (a stored reward is not re-checked against today's caps). */
function redeemRow(r: Record<string, unknown>): RedeemCodeRow {
  let reward: RedeemReward = { crystals: 0, gold: 0, items: [] };
  try {
    const x = JSON.parse(String(r.reward)) as Partial<RedeemReward>;
    reward = { crystals: Number(x.crystals) || 0, gold: Number(x.gold) || 0, items: Array.isArray(x.items) ? x.items : [] };
  } catch { /* a broken row gives nothing */ }
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    id: Number(r.id), code: String(r.code), note: String(r.note ?? ''), batch: r.batch === null || r.batch === undefined ? null : String(r.batch), reward,
    startAt: n(r.start_at), endAt: n(r.end_at), perAccount: Number(r.per_account) === 1, maxUses: n(r.max_uses), minLevel: Number(r.min_level) || 0,
    createdBefore: n(r.created_before), enabled: Number(r.enabled) === 1, used: Number(r.used), createdBy: String(r.created_by), createdAt: Number(r.created_at),
  };
}
