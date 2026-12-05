// The shared online world: one Sim per zone, driven by the input of the players in it. Walking
// through a portal moves a player's session to the other zone's Sim. The server decides all combat,
// loot and EXP; clients only move their own character, and the server checks those moves are possible.
import { DmgMeter } from '../src/shared/sim/dmgMeter';
import { meterAllowed } from '../src/shared/dmgMeterTuning';
import { markCode } from '../src/shared/sim/elements';
import type { AutoTally } from '../src/shared/sim/autoTally';
import { suctionSpeed } from '../src/shared/sim/kraken';
import { buffMask, debuffMask, runningSkillBuffs } from '../src/shared/sim/debuffs';
import { WebSocketServer, WebSocket } from 'ws';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { cfEdge, clientIp } from './clientIp';
import { directIp, directOriginOk, directSettings, saveDirectSettings, type DirectSettings } from './direct';
import type { Db } from './db';
import { Sim, type SellPick } from '../src/shared/sim/Sim';
import type { MapData, ShrineBuff } from '../src/shared/mapSchema';
import type { ShrineSnap } from '../src/shared/treasure';
import { BOSS_ROOMS, HUB_ID, hubOf, lairExitSpot, ZONES, zoneWithLayout, type ZoneDef } from '../src/shared/data/zones';
import { recommendedFor, withKeys } from '../src/shared/power';
import { powerBand, type FightMember } from '../src/shared/powerStats';
import { loginHub } from '../src/shared/floors';
import { applyMaps, previewLayout } from './maps-live';
import { WaveRooms, type WaveExit } from './waveRooms';
import { PORTAL_RANGE } from '../src/shared/sim/terrain';
import { cleanAutoSettings, roundBuffs, SORT_KEYS, type LootFilter, type Player } from '../src/shared/sim/Player';
import { applyBalance, currentBalance, currentBalanceTuning, type BalanceTuning } from '../src/shared/balance';
import { BAG_TABS, nextExpand, TAB_NAME, type BagTab } from '../src/shared/bagTabs';
import { upgradeItem } from '../src/shared/data/items';
import { POTION_SIZES } from '../src/shared/data/potions';
import { REROLL_KINDS } from '../src/shared/data/reroll';
import { IDLE_INTENT, type Intent, type SimEvent } from '../src/shared/sim/types';
import type { Monster } from '../src/shared/sim/Monster';
import { AUTO_HINT_COLOR, autoBlocked, AutoPlay, type AutoWorld } from '../src/shared/sim/autoplay';
import {
  CHAT_MAX, GPU_NAME_MAX, shutdownKick, type ShutdownMode, INTEREST_RADIUS, PING_MS, isSoftwareRenderer, SNAPSHOT_HZ, TICK_HZ, WS_PATH, r2,
  type ClientMsg, type InputMsg, type ActionMsg, type PrivateSnap, type PlayerSnap, type MonsterSnap, type ServerMsg, type SnapshotMsg, WS_CLOSE_PAGE_GONE, WS_CLOSE_QUIT,
} from '../src/shared/net/protocol';
import { EQUIP_SLOTS, RARITIES, type Vec2 } from '../src/shared/types';
import type { SkillSlot } from '../src/shared/data/classes';
import { cleanStash, type StashData } from '../src/shared/sim/stash';
import type { AdminDirectWs, AdminFeature, AdminOnline, AdminOnlineRow, AdminSnapDelta, SnapDeltaStats } from '../src/shared/admin';
import { ADMIN_ITEMS_MAX, DIRECT_WS_HOST_DEFAULT, DIRECT_WS_IP_MAX_DEFAULT } from '../src/shared/admin';
import type { OrbLook } from '../src/shared/orbLook';
import type { CosTuning } from '../src/shared/cosTuning';
import type { AnimTuning } from '../src/shared/animTuning';
import { currentCardTuning, type CardTuning } from '../src/shared/cardTuning';
import { banMessage } from '../src/shared/api';
import { Market, type MarketNote } from './market';
import { BotMarket } from './bot-market';
import { CrystalMarket } from './crystal-market';
import { Daily } from './daily';
import type { QuestKind } from '../src/shared/dailyQuests';
import { DailyQuests } from './dailyQuests';
import { Leaderboard } from './leaderboard';
import { cleanLbQuery, type LbQuery } from '../src/shared/leaderboard';
import { DAILY_GUEST_MSG, thaiDate } from '../src/shared/daily';
import { GUEST_MAIL_MSG, Mail } from './mail';
import type { MailCall } from '../src/shared/mail';
import { hasAttach, MAIL_MS, describeAttach } from '../src/shared/mail';
import { TUT_STEPS, TUT_STEP_NAME, type TutorialData, type TutStep } from '../src/shared/tutorial';
import { botNamesIn, Reports } from './reports';
import { BotDirector, botNewDay, type BotOnline } from './bots';
import type { BotLookPool } from './botPuppet';
import { BOTS_SETTING, readBotConfig } from '../src/shared/bots';
import { cleanReportText, REPORT_TOPIC_LABEL, type ReportCall } from '../src/shared/reports';
import type { MarketCall } from '../src/shared/sim/market';
import { CMK_FAST_MSG } from '../src/shared/crystalMarket';
import { Parties, type PartyChar } from './party';
import { Trades, type TradeActor } from './trade';
import { Friends, type FriendActor } from './friends';
import { FRIEND_NAME_MAX, type FriendChar } from '../src/shared/friends';
import { PARTY_SEARCH_LIMIT, PARTY_SEARCH_MAX, type PartyFound, type PartySnap } from '../src/shared/party';
import { BossRooms } from './bossRooms';
import { Channels, FightClock, type Channel } from './channels';
import { Perf, PERF_LOG_MS } from './perf';
import { CH_RECONNECT_MS, CH_RESERVED, hasChannels, type ChannelsView } from '../src/shared/channels';
import { MEGAPHONE_EVERY_MS, megaphoneText, STONE_NAME, useStack } from '../src/shared/data/stones';
import { cardName, isCardId, type CardId } from '../src/shared/data/cards';
import { buildChatLinks, type ChatLink } from '../src/shared/chatLinks';
import { COS_SLOTS, cosById, cosCodes } from '../src/shared/data/cosmetics';
import { cosHiddenIds, cosPrice, mayPutOnCos } from '../src/shared/cosShop';
import { setBoxHiddenCos } from '../src/shared/mysteryBox';
import { CashShop } from './cashShop';
import { Topup } from './topup';
import { Redeem } from './redeem';
import type { NewsView } from '../src/shared/news';
import { orbItemsRegistered } from '../src/shared/orbItems';
import { ADMIN_KILL_RADIUS, ADMIN_MODE_OFF, ADMIN_SPEEDS, adminModeOn, cleanAdminMode, isAdminModeRole, type AdminModeState, type AdminOp } from '../src/shared/adminMode';

/** How often the world looks for the Thai calendar day turning over. */
/** Stands in for the Sim and body of a bot off screen (a trade target that is in a CH no real player is in). Never used for anything but comparing. */
const OFF_SCREEN: unknown = Object.freeze({});
const DAILY_CHECK_MS = 30_000;
/** How often Auto time is counted for the daily quests and changed quest windows are sent. */
const QUEST_TICK_MS = 1000;
/** How often changed quest counts are written (also on leaving and with every autosave). */
const QUEST_FLUSH_MS = 10_000;
const AUTOSAVE_MS = 30_000;
/** How often a finished week's leaderboard rewards are looked for, and the fastest a player may ask for boards. */
const LB_CHECK_MS = 60_000;
const LB_ASK_MS = 250;
const GUEST_STASH_MSG = 'Guest ใช้คลังเก็บของไม่ได้ — สมัครสมาชิกเพื่อใช้คลัง (ตัวละครนี้จะย้ายไปอยู่ในบัญชีใหม่)';
const JOIN_TIMEOUT_MS = 10_000;
/** How often listings whose time is up are ended (their sellers are told if online). */
const MARKET_EXPIRE_MS = 60_000;
/** Fastest a session may send anything to the market (searches also face a per-account bucket, server/market-throttle.ts). */
const MARKET_ACT_MS = 100;
/** One cash shop purchase per this many ms per player. */
const CASH_BUY_MS = 300;
/** One top-up request / cancel per this many ms per player (each new request takes up an amount). */
const TOPUP_ACT_MS = 2000;
/** One redeem code try per this long per player (wrong codes are limited per minute on top, server/redeem.ts). */
const REDEEM_ACT_MS = 1000;
/** Delay before telling a player who just joined what sold or expired while away. */
const MARKET_JOIN_NOTE_MS = 3000;
const SKILL_KEYS: SkillSlot[] = ['q', 'e', 'r'];
/** Fastest a client may search for players to invite. */
const PARTY_SEARCH_MS = 250;
/** Fastest a client may send a friend request, block or list read (each looks things up in the database). */
const FRIEND_ACTION_MS = 250;
/** Fastest a client may use the channel window (list, switch, go to a friend's channel). */
const CH_ACTION_MS = 250;
/** Back this soon after a dropped connection (or a login elsewhere): friends aren't told "online" again. */
const FRIEND_QUIET_MS = 60_000;
/**
 * Actions that move bag items, gold or gear: refused while the player has a trade window open, so what
 * was offered stays put (the swap checks it all again anyway). Picking things up, resting, Auto, chat and
 * party actions are fine.
 */
const TRADE_LOCKED = new Set([
  'equip', 'unequip', 'drop', 'buy', 'move', 'sort', 'bagExpand', 'buyBack', 'sell', 'split', 'sellRarity', 'sellMany', 'enhance', 'reroll',
  'drill', 'socketCard', 'unsocketCard', 'fuseCards',
  'stashPut', 'stashTake', 'stashMove', 'stashSort', 'stashBuy', 'stashGold', 'stashSplit',
  'mktSearch', 'mktMine', 'mktPrice', 'mktList', 'mktCancel', 'mktBuy', 'mktClaim', 'cmk',
  'mailList', 'mailRead', 'mailReadAll', 'mailClaim', 'mailDelete', 'mailDeleteRead', 'roomOpen', 'buyPhoenix', 'tutAccept', 'albumRegister',
]);
const TRADE_LOCKED_MSG = 'กำลังเทรดอยู่ — ปิดหน้าต่างเทรดก่อนถึงจะจัดการของได้';
const PARTY_GUEST_MSG = 'Guest ใช้ระบบปาร์ตี้ไม่ได้ — สมัครสมาชิกเพื่อใช้งาน';
/**
 * How a session ends: `quit` (left on purpose, kicked, server stopping) leaves the party at once,
 * `drop` (connection lost) keeps the place for OFFLINE_GRACE, `takeover` (logged in again elsewhere) keeps it as is.
 */
type LeaveHow = 'quit' | 'drop' | 'takeover';

interface Session {
  ws: WebSocket;
  accountId: number;
  username: string;
  /** A guest character: no stash, and the account is deleted after a day offline. */
  guest: boolean;
  charId: number;
  /** The zone this session is playing in. */
  sim: Sim;
  player: Player;
  // Latest input; dash/potion are one-shot until the next tick uses them.
  move: Vec2 | null;
  aim: Vec2;
  basic: boolean;
  skills: SkillSlot[];
  /**
   * Casts the browser asked for (InputMsg.ask, OnlineBackend.askCasts), each kept until the Player casts it or `until`
   * (performance.now ms) passes: an ask may come a moment before the cooldown is up. `stop` = the browser stood still as
   * it asked (the stop started then, not again at the cast).
   */
  asks: Map<SkillSlot, { until: number; stop: boolean }>;
  /** Asked slots whose stop starts in the next tick (Intent.stops). */
  stopsNew: SkillSlot[];
  /** The stops handed to the last tick: an ask whose stop the Player didn't start there (dash, stun...) is dropped. */
  stopsLast: SkillSlot[];
  dash: boolean;
  potion: 'hp' | 'mp' | null;
  /** One-shot: start a return-scroll cast on the next tick. */
  recall: boolean;
  /** Server-side Auto Play, when the player turned it on. */
  auto: AutoPlay | null;
  /** When the last input message arrived (a hidden browser tab stops sending them). */
  lastInputAt: number;
  /**
   * The clicked spot the browser is walking to (InputMsg.to, checked), with the epoch it was given in: once the
   * inputs stop (hidden tab) the server walks there itself (Balance.walkHidden, intentOf). Null = none.
   */
  walkTo: Vec2 | null;
  walkEpoch: number;
  /** The server is walking the character to its clicked spot (the browser follows, as during Auto). */
  serverWalk: boolean;
  /** Where the server walk last made progress, and when (given up after WALK_STUCK_MS without). */
  walkAnchor: Vec2;
  walkAnchorAt: number;
  /** Position the client reported and the server accepted, applied on the next tick. */
  pendingPos: Vec2 | null;
  lastPosAt: number;
  /** `seq` of the latest input message, echoed back in snapshots. */
  lastSeq: number;
  epoch: number;
  lastInv: string;
  /** The treasure chests the last snapshot sent (as text). */
  lastChests: string;
  lastStash: string;
  /** The tutorial state the last snapshot sent (JSON). */
  lastTut: string;
  /** The quests last sent (JSON); null until the browser is ready for them. */
  questSig: string | null;
  /** The card album the last snapshot sent (ids joined). */
  lastAlbum: string;
  /** The away summary's gear list the last snapshot sent ("<run id>:<gearN>", see PrivateSnap.ag). */
  lastAg: string;
  /** Cosmetic ids the account owns (guests: none), and what the last snapshot sent of it. */
  cosOwned: string[];
  lastCosOwned: string;
  /** The browser understands snapshots that leave out what it already has (join `delta: 1`). */
  delta: boolean;
  /** Snapshot delta (SNAP_DELTA_KEY): the JSON of each STATIC_ME field the last sent snapshot carried. */
  lastMe: Map<string, string>;
  /** The last Auto run's tally (the away summary): kept after Auto stops, and across leaving and coming back (lastTally). */
  tally: AutoTally | null;
  /** Players / monsters in the last sent snapshot (id → the JSON of their look bundle). */
  seenP: Map<number, string>;
  seenM: Map<number, string>;
  outbox: SimEvent[];
  lastChatAt: number;
  /** When this session last used the market (performance.now()), to keep searches from flooding the server. */
  lastMarketAt: number;
  /** The same for the crystal market: looking at its board, asking for a quote, and orders. */
  crystalAt: { view: number; quote: number; act: number };
  /** The same for the mailbox. */
  lastMailAt: number;
  /** performance.now() of the last cash shop purchase (one per CASH_BUY_MS). */
  lastCashAt: number;
  /** performance.now() of the last top-up request / cancel (one per TOPUP_ACT_MS). */
  lastTopupAt: number;
  /** performance.now() of the last redeem code try (one per REDEEM_ACT_MS). */
  lastRedeemAt: number;
  saveDue: number | null;
  /** Where the connection came from, for the owner's log only (never sent to anyone). */
  ip: string;
  /** Cloudflare data center the connection came in through (cfEdge), 'direct' = past Cloudflare (server/direct.ts), null = neither (home network). */
  edge: string | null;
  /** What the client reported with its pings since the last per-minute log line (see onPing). */
  lastPingAt: number;
  rttSum: number;
  rttCount: number;
  fpsSum: number;
  fpsCount: number;
  maxFrame: number;
  maxWait: number;
  /** Snapshots skipped because the connection had not taken the earlier ones yet (see sendSnapshot). */
  skipped: number;
  /** Owner or GM when joining: their snapshots carry the whole server's player count. */
  staff: boolean;
  /** The account's staff role has the damage meter tool (`dmgMeter`, /admin → สิทธิ์). */
  dmStaff: boolean;
  /** The account's staff role has the `bots` tool: its snapshots carry the staff lines on bots (docs/systems/bots.md). */
  botTool: boolean;
  /** Admin mode's switches (src/shared/adminMode.ts): all off unless an owner / GM turned them on; checked against the DB role on every admin call. */
  adm: AdminModeState;
  /**
   * Our damage meter (src/shared/sim/dmgMeter.ts, docs/systems/dmg-meter.md): made when the window is first opened, then
   * counts for the rest of this connection (null = never opened, nothing counted). Sent only while `dmOpen`.
   */
  dm: DmgMeter | null;
  dmOpen: boolean;
  /** The meter's rev last sent and when (ms), so it goes out only when it changed, at most every sendSec. */
  dmRev: number;
  dmAt: number;
  /** The connection negotiated compression (WS_DEFLATE); logged at join and in the per-minute line when off. */
  deflate: boolean;
  /** When the last pong went out (null before the first ping). The client's next ping says it got it. */
  pongAt: number | null;
  /** When the last snapshot went out while the client was behind (sent at most once per SLOW_SNAP_MS). */
  slowSnapAt: number;
  hidden: boolean;
  /** Last immediate lag/stall warning, for its throttle. */
  warnAt: number;
  gpuLogged: boolean;
  /** The latest report, for the admin page (the sums above reset every minute). */
  lastRtt: number | null;
  lastFps: number | null;
  /** The client's GPU name once it sent it. */
  gpu: string | null;
  /** When this connection joined (Date.now()); zone changes keep it, only a new join resets it. */
  joinedAt: number;
  /** Whole-session ping/FPS sums (the ones above reset every minute), and its play_sessions row. */
  totRtt: number;
  totRttN: number;
  totFps: number;
  totFpsN: number;
  playRow: number;
  /** The player turned party invites off (a browser setting, sent after joining). */
  blockInvites: boolean;
  /** When this session last searched for players to invite (performance.now()). */
  lastPartySearchAt: number;
  /** The player turned trade requests off (a browser setting, sent after joining). */
  blockTrades: boolean;
  /** When this session last used a friend action (performance.now()), to keep name lookups from flooding the database. */
  lastFriendAt: number;
  /** Level and zone its friends last saw (see friendsTick); a change updates their lists. */
  friendKey: string;
  /** The channel number it was last in on a map with channels (the hub too, when split): entering another such map tries it first. */
  lastCh: number;
  /** When the player last fought: a channel switch needs CH_SWITCH_CALM seconds since. Kept across maps. */
  fight: FightClock;
  /** When this session last asked for the channel list, and last tried a switch (performance.now()), throttled apart. */
  lastChListAt: number;
  lastChAt: number;
  /** Whether the latest ping said the tab was hidden (`hidden` above is reset every minute), for the drop log. */
  pingHidden: boolean;
  /**
   * Date.now() when the connection dropped while Auto kept farming (owner 2026-11-17): the character
   * stays in the world until Auto stops, it dies, the time is up or it logs in again (sweepAway). null = connected.
   */
  awayAt: number | null;
  /** When the account's VIP ends (ms, src/shared/vip.ts); Player.vip follows it every tick. */
  vipUntil: number;
  /**
   * A map-editor preview (docs/plans/map-editor.md 2.3): this session plays a copy of the character in its own private Sim built from
   * the draft layout. Nothing of it is saved, it has no stash, trades, chat or shop, it meets no other player, and it never leaves the Sim.
   */
  preview: boolean;
}

/** Test-only: how long Auto farms on after a drop, in ms, instead of the minutes from /admin (tests/auto-away-server.test.ts). */
const AWAY_TEST_MS = Number(process.env.AUTO_AWAY_TEST_MS) || 0;

/** "12 s" / "3.5 min" for the connection log. */
function fmtAgo(ms: number): string {
  return ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 6000) / 10} min`;
}

/** What a close code means, for the connection log (1006 = cut off without a goodbye: the network, a sleeping phone…). */
function closeCodeText(code: number): string {
  const name: Record<number, string> = { 1000: 'normal', 1001: 'going away', 1005: 'no code', 1006: 'abnormal (no close frame)', 1011: 'error', 1012: 'restart' };
  return `close ${code}${name[code] ? ` ${name[code]}` : ''}`;
}

/** The browser's own account of a reconnect (RejoinInfo), checked and shortened for one log line. */
function rejoinText(b: unknown): string | null {
  if (!b || typeof b !== 'object') return null;
  const o = b as Record<string, unknown>;
  const n = (v: unknown, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= hi ? Math.round(v) : null);
  const bits: string[] = [];
  const code = n(o.code, 9999);
  if (code !== null) bits.push(`browser saw close ${code}`);
  const down = n(o.downMs, 86_400_000);
  if (down !== null) bits.push(`cut off ${fmtAgo(down)}`);
  const tries = n(o.tries, 1000);
  if (tries !== null) bits.push(`try ${tries}`);
  const hid = n(o.hiddenMs, 86_400_000);
  bits.push(hid !== null ? `tab hidden ${fmtAgo(hid)} before the drop` : 'tab visible');
  if (o.stale === true) bits.push('browser closed it (no pong)');
  return bits.join(', ');
}

const num =(v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const vec = (v: unknown): Vec2 | null => {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.x !== 'number' || typeof o.z !== 'number' || !Number.isFinite(o.x) || !Number.isFinite(o.z)) return null;
  return { x: o.x, z: o.z };
};

/** Where an event happens, so far-away effects aren't sent to everyone. */
/** The player (or monster) an event is about or comes from, for leaving out an invisible admin's (src/shared/adminMode.ts). */
function eventActor(ev: SimEvent): number | undefined {
  if ('by' in ev && typeof ev.by === 'number') return ev.by;
  if ('id' in ev && typeof ev.id === 'number') return ev.id;
  return undefined;
}

function eventPos(ev: SimEvent, sim: Sim): Vec2 | null {
  if (ev.t === 'text' || ev.t === 'banner' || ev.t === 'sfx') return { x: ev.x, z: ev.z };
  if (ev.t === 'shake' && ev.x !== undefined && ev.z !== undefined) return { x: ev.x, z: ev.z };
  if (ev.t === 'fx') {
    const a = ev.args as unknown[];
    // puff/burst take (x, y, z), effect and zone take (name, x, z), the rest start with (x, z).
    if (ev.name === 'puff' || ev.name === 'burst') return { x: a[0] as number, z: a[2] as number };
    if (ev.name === 'effect' || ev.name === 'zone') return { x: a[1] as number, z: a[2] as number };
    // drone(by, …): where its owner is (the drone flies after them)
    if (ev.name === 'drone') {
      const o = sim.players.find((q) => q.id === a[0]);
      return o ? { x: o.x, z: o.z } : null;
    }
    return { x: a[0] as number, z: a[1] as number };
  }
  return null;
}

/** While the server itself is moving (or holding) a character, the client's reported position is ignored. */
function serverMoves(p: Player): boolean {
  // charmT: a ghost siren's song walks them (sim/graveMoves.ts); the browser glides along instead of fighting it.
  return !p.alive || p.isDashing || p.stunT > 0 || p.rootT > 0 || p.snareT > 0 || p.charmT > 0 || Math.abs(p.kbx) + Math.abs(p.kbz) > 0.05;
}

/** An ask for a cast (InputMsg.ask) waits this much longer than the browser may ask early (AttackRootConfig.castEarly). */
const ASK_MARGIN_S = 0.1;
/** Input older than this is treated as "let go of everything" so a stalled client doesn't keep walking. */
const INPUT_STALE_MS = 500;
/** A server walk to a clicked spot (hidden tab) gives up when the character moved less than WALK_STUCK_DIST in this long (as src/client/walkTo.ts). */
const WALK_STUCK_MS = 800;
const WALK_STUCK_DIST = 0.1;
/** The server log lists every online player's average ping this often. */
const PING_LOG_MS = 60_000;
/** A reported ping above this is logged right away, at most once per PING_WARN_EVERY_MS per player. */
const PING_WARN_MS = 300;
const PING_WARN_EVERY_MS = 30_000;
/**
 * Data still waiting to go out to a player beyond which their next snapshot is skipped: a few
 * snapshots' worth, so a slow connection lags a moment instead of falling ever further behind.
 * Compressed snapshots are a tenth the size or less, so about a second of them fits in far fewer
 * bytes; ws also counts a message still waiting for compression at its full size (up to ~14 KB in a
 * crowded map), so the limit stays above one uncompressed snapshot.
 */
const SNAP_BACKLOG_BYTES = 64 * 1024;
const SNAP_BACKLOG_DEFLATE_BYTES = 16 * 1024;
/**
 * WebSocket compression (permessage-deflate, negotiated by every browser on its own). Snapshots a
 * fifteenth of a second apart are nearly the same text, so keeping the compression context between
 * messages (the default, not turned off here) shrinks them to about a tenth or less: a farm map with
 * 8 players went from ~510 to ~20 kbps in a headless test. Messages under 256 bytes (pongs) go as they are.
 * A client (or a proxy on the way) that does not offer it gets plain JSON as before.
 */
const WS_DEFLATE = { threshold: 256 } as const;
/**
 * A client answers each pong with its next ping about PING_MS later. No ping this long after a pong
 * means it has not got the pong yet: the data we send is piling up on the way, so slow down.
 */
const PONG_LATE_MS = PING_MS + 1500;
/** While a client is behind, it gets one snapshot this often instead of SNAPSHOT_HZ a second. */
const SLOW_SNAP_MS = 1000;
/** Reported round trips outside 0..this are junk and ignored. */
const PING_MAX_MS = 60_000;
/** A frame longer than this (the browser froze) is logged right away, throttled with the ping warning. */
const FRAME_STALL_MS = 1000;
/** Reported frame times and pong waits are cut to this; frame rates to FPS_MAX. */
const STALL_MAX_MS = 10 * 60_000;
const FPS_MAX = 1000;
/** "12.5 s" for long waits, "450 ms" for short ones. */
const fmtMs = (ms: number): string => (ms >= 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);
/** A number the client sent, or undefined when it's missing or junk; cut to 0..max. */
const clamp = (v: unknown, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(v, 0), max) : undefined;

export class GameWorld {
  /** Every open map's Sims, one per channel (server/channels.ts). */
  /** Characters of admins with "invisible" on (src/shared/adminMode.ts): other players get nothing of them. */
  private readonly invis = new WeakSet<Player>();
  readonly channels = new Channels(Object.values(ZONES), Date.now, undefined, (z) => ZONES[z.id] ?? z, (id) => ZONES[id], {
    load: (key) => this.db.chestState(key),
    // A failed write only costs the chests their places after a restart: it must not break the tick that opened one.
    save: (key, state) => {
      try {
        this.db.setChestState(key, state);
      } catch (e) {
        console.warn(`[chests] ${key} not saved: ${e instanceof Error ? e.message : e}`);
      }
    },
  });
  private readonly sessions = new Set<Session>();
  /** The private Sims of map-editor previews (one per preview session), ticked with the others. */
  private readonly previews = new Set<Sim>();
  private readonly byPlayer = new Map<Player, Session>();
  /** Account → when (Date.now()) its connection dropped or was taken over, for FRIEND_QUIET_MS. */
  private readonly friendDroppedAt = new Map<number, number>();
  /** Auto that was on when a character dropped (or was taken over): it carries on if the character is back at the same spot (join). */
  private readonly autoBack = new Map<number, { auto: AutoPlay; at: number }>();
  /** Character → its shrine cooldowns and buffs when it left (Date.now()), so a new login carries on with them (docs/systems/chests-shrines.md). */
  private readonly shrineMemo = new Map<number, ShrineMemo>();
  /**
   * The last Auto run's tally of characters that left the world (owner 2026-11-27, the away summary): Auto that kept
   * farming after a dropped connection may stop and leave long before the player comes back; the browser still has
   * the numbers from when the game was last touched, so it can show what that run earned. Kept TALLY_KEEP_MS.
   */
  private readonly lastTally = new Map<number, { t: AutoTally; at: number }>();

  private keptTally(charId: number): AutoTally | null {
    const k = this.lastTally.get(charId);
    return k && Date.now() - k.at <= TALLY_KEEP_MS ? k.t : null;
  }
  /**
   * One live stash per account with a character online, shared by all of them (the same object),
   * so nothing can be copied by having two characters open it.
   */
  private readonly stashes = new Map<number, StashData>();
  /** One live tutorial state per account with a character online, shared like the stash (src/shared/tutorial.ts). */
  private readonly tuts = new Map<number, TutorialData>();
  /** One live card album per account with a character online (src/shared/cardAlbum.ts). */
  private readonly albums = new Map<number, CardId[]>();
  private readonly market: Market;
  private readonly crystalMarket: CrystalMarket;
  readonly mail: Mail;
  readonly daily: Daily;
  /** Daily and weekly quests, per account (server/dailyQuests.ts). */
  private readonly quests: DailyQuests;
  private questAt = Date.now();
  private questFlushAt = Date.now();
  /** Leaderboards (server/leaderboard.ts). */
  readonly leaderboard: Leaderboard;
  /** When each session was last answered a board, and the board it is waiting for (only its newest request). */
  private readonly lbAnsweredAt = new WeakMap<Session, number>();
  private readonly lbWaiting = new WeakMap<Session, LbQuery>();
  /** The cash shop (server/cashShop.ts). */
  readonly cash: CashShop;
  /** Top-up by PromptPay (server/topup.ts). */
  readonly topup: Topup;
  readonly redeem: Redeem;
  /** The Thai calendar day last checked, to hand out the new day's reward to everyone online at midnight. */
  private dailyDay = thaiDate(Date.now()).key;
  /** Parties, keyed on character ids (in memory only: a restart ends them). */
  readonly parties: Parties;
  /** Player-to-player trades (in memory only). */
  readonly trades: Trades;
  /** Friends, friend requests and blocks (saved, per account). */
  readonly friends: Friends;
  /** Boss summoning lobbies and the boss rooms' Sims (in memory only). */
  readonly rooms: BossRooms;
  /** Minigame "รอดมอนเป็นระลอก": a run per group (server/waveRooms.ts). */
  readonly waveRooms = new WaveRooms((sim, p, exit) => {
    const s = this.byPlayer.get(p);
    if (!s || s.sim !== sim) return;
    // The dead get up by the door (Sim.respawn, whose exit is that door); the living walk out there.
    if (!p.alive) return sim.respawn(p);
    this.travel(s, exit.field, false, { x: exit.x, z: exit.z });
  }, undefined, (charId) => {
    // Away (disconnected, Auto farming on) counts as gone: the countdown does not wait for them.
    const s = this.sessionOfChar(charId);
    return s && s.awayAt === null ? s.sim : undefined;
  });
  private readonly reports: Reports;
  /** Set while the server counts down to stopping: no new players may join. */
  private closing: ShutdownMode | null = null;
  private last = performance.now();
  private tickN = 0;
  /** Load numbers for the `[perf]` log line (server/perf.ts). */
  readonly perf = new Perf();
  /** Player bots (server/bots.ts, docs/systems/bots.md): never sessions, never in sim.players. */
  readonly bots: BotDirector;
  /** The cash-shop pieces bots may wear, worked out at most once a minute (botLooks). */
  private botLookCache: { at: number; cos: string[] } | null = null;

  /**
   * Cosmetics a bot may wear (plan §4.4, owner 2026-12-06): pieces real players have bought that the cash shop still sells
   * (priced, not off) with no per-account limit and no sale window, and not hidden. Skins are not for sale, so they stay
   * off bots until one is sold and bought.
   */
  private botLooks(): BotLookPool {
    const now = Date.now();
    if (!this.botLookCache || now - this.botLookCache.at > 60_000) {
      const shop = this.cash.cfg();
      const prices = this.db.cosShop();
      const cos = this.db.cosBoughtByReal().filter((id) => {
        const it = shop.items[`cos:${id}`];
        return cosPrice(prices, id) !== undefined && !this.cosHidden.has(id) && !it?.off && it?.limit === undefined && it?.start === undefined && it?.end === undefined;
      });
      this.botLookCache = { at: now, cos };
    }
    const cfg = readBotConfig(this.db.getSetting(BOTS_SETTING));
    return { cos: this.botLookCache.cos, cashPct: cfg.cashPct, skinPct: cfg.skinPct };
  }
  /** Socket bytesWritten at the last perf report, per connection; and bytes of connections closed since. */
  private readonly wireAt = new WeakMap<WebSocket, number>();
  private wireGone = 0;
  /** Snapshots leave out what the browser already has (admin switch, settings key SNAP_DELTA_KEY; on unless set to '0'). */
  private snapDelta: boolean;
  private deltaStats: SnapDeltaStats = freshDeltaStats();
  /** Cosmetics hidden from the in-game window (src/shared/cosShop.ts): can't be put on again, the worn ones stay. */
  private cosHidden: Set<string>;

  /** Direct connections (server/direct.ts): settings, the local port Caddy passes to (0 = none), open ones per address, refusals. */
  private direct: DirectSettings;
  private directPort = 0;
  private readonly directPerIp = new Map<string, number>();
  private directRefused = { off: 0, origin: 0, perIp: 0 };

  constructor(private readonly db: Db, http: HttpServer) {
    this.snapDelta = db.getSetting(SNAP_DELTA_KEY) !== '0';
    this.direct = directSettings(db);
    this.cosHidden = new Set(cosHiddenIds(db.cosShop()));
    setBoxHiddenCos(this.cosHidden);
    const wss = new WebSocketServer({ server: http, path: WS_PATH, maxPayload: 16 * 1024, perMessageDeflate: WS_DEFLATE });
    wss.on('connection', (ws, req) => this.onConnection(ws, req));
    this.bots = new BotDirector(this.channels, {
      config: () => readBotConfig(db.getSetting(BOTS_SETTING)),
      roster: () => db.botRoster().filter((b) => b.status === 'active'),
      realOnline: () => this.sessions.size,
      played: (id) => db.botPlayed(id),
      log: (line) => console.log(line),
      // Like a real logout: a trade request to it is called off in the same words (a party invite just runs out).
      left: (id, name) => this.trades?.cancelChar(-id, `${name} ออกจากเกม`),
      keepAway: (id, sim) => {
        const who = this.friends?.botBlockers(id);
        if (!who) return [];
        const out: { x: number; z: number }[] = [];
        for (const s of this.sessions) if (s.sim === sim && who.has(s.accountId)) out.push({ x: s.player.x, z: s.player.z });
        return out;
      },
      newDay: (day, played) => {
        const n = botNewDay(db, day, played);
        if (n) console.log(`[bots] new day: ${n} bots levelled up`);
      },
      looks: () => this.botLooks(),
    }, Date.now, Math.random, db.takeBotsWereOnline());
    this.startTicking();
    setInterval(() => this.saveAll(), AUTOSAVE_MS);
    setInterval(() => this.logPings(), PING_LOG_MS);
    setInterval(() => this.logPerf(), PERF_LOG_MS);
    this.market = new Market(db);
    this.crystalMarket = new CrystalMarket(db);
    this.mail = new Mail(db);
    this.daily = new Daily(db);
    this.quests = new DailyQuests(db);
    setInterval(() => this.questTick(), QUEST_TICK_MS);
    this.cash = new CashShop(db);
    this.topup = new Topup(db);
    this.redeem = new Redeem(db);
    setInterval(() => this.dailyRollover(), DAILY_CHECK_MS);
    this.leaderboard = new Leaderboard(db);
    setInterval(() => this.leaderboardRollover(), LB_CHECK_MS);
    this.reports = new Reports(db);
    this.parties = new Parties({
      notice: (ids, text) => {
        for (const id of ids) this.partyLine(id, text);
      },
      moved: (charId, partyId) => {
        const s = this.sessionOfChar(charId);
        if (s) s.player.partyId = partyId;
        // Left (or was kicked from) the party: a summoning it led is called off, an invite to it is a "no".
        if (partyId === null) this.rooms?.gone(charId);
      },
      invited: (to, party, from, seconds) => {
        const s = this.sessionOfChar(to);
        if (s) this.send(s.ws, { t: 'partyInvite', party, from, seconds });
      },
      inviteGone: (to, party) => {
        const s = this.sessionOfChar(to);
        if (s) this.send(s.ws, { t: 'partyInviteGone', party });
      },
      tell: (charId, text) => this.partyLine(charId, text),
    });
    setInterval(() => this.parties.tick(), 1000);
    this.trades = new Trades(db, {
      actor: (charId) => {
        const s = this.sessionOfChar(charId);
        return s ? this.tradeActor(s) : undefined;
      },
      requested: (to, from, name, seconds) => {
        const s = this.sessionOfChar(to);
        if (s) this.send(s.ws, { t: 'tradeRequest', from, name, seconds });
      },
      requestGone: (to, from) => {
        const s = this.sessionOfChar(to);
        if (s) this.send(s.ws, { t: 'tradeRequestGone', from });
      },
      tell: (charId, text) => {
        const s = this.sessionOfChar(charId);
        if (s) this.send(s.ws, { t: 'chat', name: '', text });
      },
      view: (charId, view) => {
        const s = this.sessionOfChar(charId);
        if (s) this.send(s.ws, { t: 'trade', view });
      },
      ended: (charId, ok, msg) => {
        const s = this.sessionOfChar(charId);
        if (s) this.send(s.ws, { t: 'tradeEnd', ok, msg });
      },
    });
    setInterval(() => this.trades.tick(), 250);
    this.channels.hidden = (p) => this.invis.has(p);
    this.friends = new Friends(db, {
      playing: (accountId) => {
        const s = this.playingSession(accountId);
        // An invisible admin shows as offline (src/shared/adminMode.ts).
        return s && !s.adm.invis ? this.friendChar(s) : null;
      },
      tell: (accountId, text) => {
        for (const s of this.sessions) if (s.accountId === accountId) this.send(s.ws, { t: 'chat', name: '', text });
      },
      changed: (accountId) => this.sendFriends(accountId),
      botPlaying: (id) => {
        const b = this.bots.get(id);
        return b ? { name: b.name, cls: b.classId, lv: b.level, zone: b.zone, ch: b.ch } : null;
      },
      // Not seen since the server started: the first town, where a real player who left long ago most likely was too.
      botLastZone: (id) => this.bots.zoneOf(id) || 'nexus_city',
    });
    setInterval(() => this.friendsTick(), 1000);
    setInterval(() => this.sweepAway(), 1000);
    // Power data (src/shared/powerStats.ts): a minute on a farm map for everyone on one, by Power band.
    setInterval(() => {
      for (const s of this.sessions) if (!s.preview) this.powerFarm(s, 1, 0);
    }, 60_000);
    this.rooms = new BossRooms({
      actor: (charId) => {
        const s = this.sessionOfChar(charId);
        // Away (disconnected, Auto farming on): not invited to a summoning, never pulled into a boss room.
        return s && s.awayAt === null ? { charId, name: s.player.name, player: s.player, sim: s.sim } : undefined;
      },
      party: (charId) => {
        const party = this.parties.of(charId);
        return party && { leader: party.members[0].charId, members: party.members.map((m) => ({ charId: m.charId, name: m.name })) };
      },
      tell: (charId, text) => {
        const s = this.sessionOfChar(charId);
        if (s) this.send(s.ws, { t: 'chat', name: '', text });
      },
      invite: (charId, id, from, boss, keys, seconds) => {
        const s = this.sessionOfChar(charId);
        if (s) this.send(s.ws, { t: 'roomInvite', id, from, boss, keys, seconds });
      },
      inviteGone: (charId, id) => {
        const s = this.sessionOfChar(charId);
        if (s) this.send(s.ws, { t: 'roomInviteGone', id });
      },
      lobby: (charId, view) => {
        const s = this.sessionOfChar(charId);
        if (s) this.send(s.ws, { t: 'roomLobby', view });
      },
      enter: (charIds, sim) => {
        for (const id of charIds) {
          const s = this.sessionOfChar(id);
          if (s && s.awayAt === null) this.travel(s, sim, true);
        }
      },
      toLair: (sim, p) => {
        const s = this.byPlayer.get(p);
        if (!s || s.sim !== sim) return;
        // The dead get up by the summoner (Sim.respawn: full HP, the usual EXP loss, the death screen
        // closes); the living just walk out there. Win or lose (owner 2026-11-12).
        if (!p.alive) return sim.respawn(p);
        const spot = lairExitSpot(sim.zone);
        if (spot) this.travel(s, spot.field, false, spot);
        else this.travel(s, hubOf(sim.zone).id, true);
      },
      refund: (charId, key, n) => this.refundKeys(charId, key, n),
      save: (charId) => {
        const s = this.sessionOfChar(charId);
        if (s) this.save(s);
      },
      cleared: ({ players, ...run }) => {
        const members = players.flatMap((p) => {
          const s = this.byPlayer.get(p);
          return s && !s.preview ? [{ c: s.charId, a: s.accountId, n: p.name }] : [];
        });
        try {
          this.leaderboard.record({ ...run, members });
        } catch (e) {
          console.error('[leaderboard] recording a boss run failed', e);
        }
      },
      fightEnd: (f) => this.powerFight(f),
    });
    // A week that ended while the server was off.
    this.leaderboardRollover();
    setInterval(() => this.rooms.tick(), 250);
    setInterval(() => this.waveRooms.tick(), 250);
    this.expireMarket();
    setInterval(() => this.expireMarket(), MARKET_EXPIRE_MS);
    // Gear the bots list on the market (plan §12, server/bot-market.ts): a round every 40–80 s (uneven, so listing
    // times don't all share one offset within the minute), nothing new while switched off.
    const botMarket = new BotMarket(this.db, () => this.market.clearCache());
    const botRound = (): void => {
      try {
        botMarket.tick();
      } catch (e) {
        console.error('[market] bot round failed', e);
      }
      setTimeout(botRound, 40_000 + Math.random() * 40_000);
    };
    setTimeout(botRound, 40_000 + Math.random() * 40_000);
    this.expireCrystals();
    setInterval(() => this.expireCrystals(), MARKET_EXPIRE_MS);
  }

  /**
   * Runs tick() TICK_HZ times a second on average. A plain setInterval(1000 / TICK_HZ) only managed
   * ~21 a second on Windows, whose timers fire on a ~15.6 ms grid (33.3 ms became 46.8 ms), so
   * snapshots went out ~11 times a second instead of SNAPSHOT_HZ. Instead a short timer checks the
   * clock and runs a tick whenever one is due: ticks land on the timer grid (31 or 47 ms apart on
   * Windows) but keep the average. One tick per wake-up, and after a long stall (the event loop was
   * blocked) the schedule restarts from now rather than running the missed ticks in a burst.
   */
  private startTicking(): void {
    const step = 1000 / TICK_HZ;
    let due = performance.now() + step;
    setInterval(() => {
      const now = performance.now();
      if (now < due) return;
      due += step;
      if (now - due > step * 3) due = now + step;
      this.tick();
    }, step / 4);
  }

  get onlineCount(): number {
    return this.sessions.size;
  }

  // ------------------------------------------------------------ connections

  private send(ws: WebSocket, msg: ServerMsg): void {
    this.sendLen(ws, msg);
  }

  /** send(), returning how many characters of JSON went out (0 when the connection is not open). */
  private sendLen(ws: WebSocket, msg: ServerMsg): number {
    if (ws.readyState !== WebSocket.OPEN) return 0;
    const text = JSON.stringify(msg);
    this.perf.sent(text.length);
    ws.send(text);
    return text.length;
  }

  /** Bytes written to a connection's socket since the last perf report (after compression, with frame headers). */
  private wireDelta(ws: WebSocket): number {
    const sock = (ws as unknown as { _socket?: { bytesWritten?: number } })._socket;
    const now = sock?.bytesWritten ?? 0;
    const d = now - (this.wireAt.get(ws) ?? 0);
    this.wireAt.set(ws, now);
    return Math.max(0, d);
  }

  /** The `[perf]` line: only while someone is online (an idle server stays quiet). */
  private logPerf(): void {
    let wire = this.wireGone;
    this.wireGone = 0;
    for (const s of this.sessions) wire += this.wireDelta(s.ws);
    const sims = this.allSims();
    const r = this.perf.report(this.sessions.size, sims.length, sims.reduce((n, sim) => n + sim.monsters.length, 0), wire, this.awayCount());
    if (this.sessions.size) Perf.log(r);
  }

  /**
   * The direct road (server/direct.ts): `http` listens on 127.0.0.1:`port`, which only Caddy reaches. Refused
   * before the upgrade (so the browser falls back to the tunnel at once) when the switch is off, the page is
   * not on our domain, or one address already has ipMax direct connections.
   */
  attachDirect(http: HttpServer, port: number): void {
    this.directPort = port;
    const wss = new WebSocketServer({
      server: http, path: WS_PATH, maxPayload: 16 * 1024, perMessageDeflate: WS_DEFLATE,
      verifyClient: (info: { req: IncomingMessage }, done: (ok: boolean, code?: number) => void) => {
        const d = this.direct;
        if (!d.on) return this.directRefused.off++, done(false, 403);
        if (!directOriginOk(info.req.headers.origin, d.host)) return this.directRefused.origin++, done(false, 403);
        if ((this.directPerIp.get(directIp(info.req)) ?? 0) >= d.ipMax) return this.directRefused.perIp++, done(false, 429);
        done(true);
      },
    });
    wss.on('connection', (ws, req) => {
      const ip = directIp(req);
      this.directPerIp.set(ip, (this.directPerIp.get(ip) ?? 0) + 1);
      ws.on('close', () => {
        const n = (this.directPerIp.get(ip) ?? 1) - 1;
        if (n > 0) this.directPerIp.set(ip, n);
        else this.directPerIp.delete(ip);
      });
      this.onConnection(ws, req, true);
    });
  }

  /** The direct connection card (admin Server tab). */
  directState(canEditHost: boolean): AdminDirectWs {
    let direct = 0;
    for (const s of this.sessions) if (s.edge === 'direct') direct++;
    return {
      ...this.direct, defaults: { host: DIRECT_WS_HOST_DEFAULT, ipMax: DIRECT_WS_IP_MAX_DEFAULT },
      available: this.directPort > 0, port: this.directPort, canEditHost,
      clients: { direct, tunnel: this.sessions.size - direct }, refused: { ...this.directRefused },
    };
  }

  /** Where a browser may connect directly (GET /api/net-route); null = only through the tunnel. */
  directUrl(): string | null {
    return this.direct.on && this.directPort > 0 ? `wss://${this.direct.host}${WS_PATH}` : null;
  }

  /**
   * New direct settings. Switched off (or moved to another hostname): everyone connected directly is
   * dropped (not kicked), so their browser reconnects at once — through the tunnel, or to the new name.
   */
  setDirect(next: DirectSettings): number {
    const cut = this.direct.on && (!next.on || next.host !== this.direct.host);
    this.direct = next;
    saveDirectSettings(this.db, next);
    let n = 0;
    if (cut) for (const s of this.sessions) if (s.edge === 'direct') {
      s.ws.close(WS_CLOSE_DIRECT_OFF, 'direct off');
      n++;
    }
    return n;
  }

  private onConnection(ws: WebSocket, req: IncomingMessage, direct = false): void {
    // Direct: never the CF-* headers (anyone may write them on that road), only what Caddy added.
    const ip = direct ? directIp(req) : clientIp(req);
    const edge = direct ? 'direct' : cfEdge(req);
    let session: Session | null = null;
    const timeout = setTimeout(() => {
      if (!session) ws.close();
    }, JOIN_TIMEOUT_MS);

    ws.on('message', (raw) => {
      let msg: ClientMsg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (!session) {
        if (msg.t !== 'join') return;
        session = this.join(ws, msg.token, msg.characterId, ip, msg.delta === 1, rejoinText(msg.back), edge, msg.previewMap);
        clearTimeout(timeout);
        return;
      }
      try {
        if (msg.t === 'input') this.onInput(session, msg);
        // A preview only walks and fights (warp circles are walking: the Kraken Maelstrom's island is tried out through them).
        else if (session.preview && (msg.t === 'chat' || (msg.t === 'act' && msg.a !== 'respawn' && msg.a !== 'warp'))) return;
        else if (msg.t === 'act') this.onAction(session, msg);
        else if (msg.t === 'chat') this.onChat(session, msg.text, msg.ch, msg.to, msg.links);
        else if (msg.t === 'ping') this.onPing(session, msg);
        else if (msg.t === 'client') this.onClientInfo(session, msg);
      } catch (e) {
        console.error('[world] bad message from', session.username, e);
      }
    });
    ws.on('close', (code, reason) => {
      clearTimeout(timeout);
      // Gone already (kicked, logged in elsewhere, server stopping): leave() ran and logged why.
      if (!session || !this.sessions.has(session)) return;
      if (code === WS_CLOSE_QUIT) return this.leave(session, 'quit', 'quit (left the game)');
      // The page went away (tab / browser closed, reload): a drop as before (party place and spot kept
      // a while), but Auto doesn't farm on: closing the tab = leave at once (owner 2026-11-17).
      if (code === WS_CLOSE_PAGE_GONE) return this.leave(session, 'drop', `page closed (tab closed / reload)${session.auto ? ', Auto was on' : ''}`);
      // A dropped connection: why, as far as the server can tell (the browser says more when it comes back).
      const s = session;
      const now = performance.now();
      const why = [closeCodeText(code)];
      const text = reason.toString('utf8').replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 60);
      if (text) why.push(`"${text}"`);
      why.push(s.lastPingAt > -Infinity ? `last ping ${fmtAgo(now - s.lastPingAt)} ago` : 'no ping yet');
      if (s.pingHidden) why.push('tab hidden');
      if (this.canAway(s)) this.goAway(s, why.join(', '));
      else this.leave(s, 'drop', `drop (${why.join(', ')})`);
    });
    ws.on('error', () => ws.close());
  }

  private join(ws: WebSocket, token: unknown, characterId: unknown, ip: string, delta = false, rejoin: string | null = null, edge: string | null = null, previewMap?: unknown): Session | null {
    const acc = typeof token === 'string' ? this.db.sessionAccount(token) : undefined;
    const charId = num(characterId, -1);
    let data = acc ? this.db.loadCharacter(acc.id, charId) : undefined;
    if (this.closing) {
      this.send(ws, { t: 'kick', msg: `Server กำลัง${this.closing === 'restart' ? 'รีสตาร์ท' : 'ปิด'} — รอสักครู่แล้วเข้าใหม่` });
      ws.close();
      return null;
    }
    const ban = acc && this.db.activeBan(acc.id);
    if (ban) {
      this.send(ws, { t: 'kick', msg: banMessage(ban.until, ban.reason) });
      ws.close();
      return null;
    }
    if (!acc || !data) {
      this.send(ws, { t: 'kick', msg: acc ? 'ไม่พบตัวละครนี้' : 'กรุณาเข้าสู่ระบบใหม่' });
      ws.close();
      return null;
    }
    // A map-editor preview (anyone with the mapEdit tool; everyone else just joins normally): a copy of the character in its own Sim.
    const pv = this.previewOf(acc, previewMap);
    // An account may play several of its characters at once (they share one live stash), but each
    // character only once: a new login with it takes over from the old one.
    // That includes one still farming with Auto after its connection dropped (awayAt): it comes back
    // here, at the same spot with Auto on (autoBack), without ever being in the world twice.
    for (const s of pv ? [] : [...this.sessions]) {
      if (s.accountId === acc.id && s.charId === charId) {
        this.send(s.ws, { t: 'kick', msg: 'ตัวละครนี้เข้าเกมจากที่อื่น' });
        this.leave(s, 'takeover', s.awayAt !== null ? `taken back after farming ${fmtAgo(Date.now() - s.awayAt)} offline with Auto` : 'takeover (logged in again)');
        s.ws.close();
        // leave() saved it just now: load that, not what was read above (up to 30 s older).
        data = this.db.loadCharacter(acc.id, charId) ?? data;
      }
    }
    // Everyone comes into the game in the town of the floor they logged out on (owner 2026-11-19, floor
    // 1's when the way up is shut for them now: loginHub), except a dropped connection (or a login
    // elsewhere) back within CH_RECONNECT_MS: that goes back where it was.
    const back = pv ? undefined : this.channels.returning(charId);
    const sim = pv ? new Sim(pv.zone, { map: pv.map }) : (back?.channel ?? this.channels.place(loginHub(data).id)!).sim;
    if (pv) this.previews.add(sim);
    this.bots.entering(sim);
    const player = sim.addPlayer(data);
    if (back) {
      player.x = back.x;
      player.z = back.z;
    }
    if (!pv) this.db.touchOnline(acc.id);
    if (pv) {
      player.stash = cleanStash(null); // never the live stash: nothing done here may reach the account
    } else if (acc.guest) {
      // Guests can't use the stash (onAction refuses it); this empty one is never saved.
      player.stash = cleanStash(null);
    } else {
      let stash = this.stashes.get(acc.id);
      if (!stash) {
        stash = this.db.loadStash(acc.id);
        this.stashes.set(acc.id, stash);
      }
      player.stash = stash;
    }
    // Guests too: a guest who signs up keeps the account, and with it what it has done.
    let tut = pv ? this.db.loadTutorial(acc.id) : this.tuts.get(acc.id);
    if (!tut) {
      tut = this.db.loadTutorial(acc.id);
      this.tuts.set(acc.id, tut);
    }
    player.tut = tut;
    // The account's card album (src/shared/cardAlbum.ts), shared by its characters online like the tutorial.
    let album = pv ? this.db.loadAlbum(acc.id) : this.albums.get(acc.id);
    if (!album) {
      album = this.db.loadAlbum(acc.id);
      this.albums.set(acc.id, album);
    }
    const fullHp = player.hp >= player.stats.maxHp;
    const fullMp = player.mp >= player.stats.maxMp;
    player.album = album;
    player.recompute();
    if (fullHp) player.hp = player.stats.maxHp;
    if (fullMp) player.mp = player.stats.maxMp;
    const s: Session = {
      ws, accountId: acc.id, username: acc.username, guest: acc.guest, charId: pv ? -(charId + 1) : charId, sim, player,
      preview: !!pv, move: null, aim: { x: player.x, z: player.z }, basic: false, skills: [], asks: new Map(), stopsNew: [], stopsLast: [], dash: false, potion: null, recall: false,
      auto: null, lastInputAt: 0, walkTo: null, walkEpoch: 0, serverWalk: false, walkAnchor: { x: 0, z: 0 }, walkAnchorAt: 0, pendingPos: null, lastPosAt: performance.now(), lastSeq: 0, epoch: 0, lastInv: '', lastChests: '', lastStash: '', lastTut: '', questSig: null, lastAlbum: '-', lastAg: '-', cosOwned: acc.guest ? [] : this.db.cosmeticsOwned(acc.id), lastCosOwned: '-', delta, lastMe: new Map(), tally: this.keptTally(charId), seenP: new Map(), seenM: new Map(), outbox: [], lastChatAt: 0, lastMarketAt: -Infinity, lastMailAt: -Infinity, lastCashAt: -Infinity, crystalAt: { view: -Infinity, quote: -Infinity, act: -Infinity }, lastTopupAt: -Infinity, lastRedeemAt: -Infinity, saveDue: null,
      ip, edge, lastPingAt: -Infinity, rttSum: 0, rttCount: 0, fpsSum: 0, fpsCount: 0, maxFrame: 0, maxWait: 0, skipped: 0, deflate: ws.extensions.includes('permessage-deflate'), staff: !acc.guest && ['owner', 'gm'].includes(this.db.adminRole(acc.id) ?? ''), dmStaff: this.hasMeterTool(acc), botTool: this.hasTool(acc, 'bots'), adm: { ...ADMIN_MODE_OFF }, dm: null, dmOpen: false, dmRev: -1, dmAt: -Infinity, pongAt: null, slowSnapAt: -Infinity,
      hidden: false, warnAt: -Infinity, gpuLogged: false, lastRtt: null, lastFps: null, gpu: null, joinedAt: Date.now(),
      totRtt: 0, totRttN: 0, totFps: 0, totFpsN: 0, playRow: -1, blockInvites: false, lastPartySearchAt: -Infinity, blockTrades: false,
      lastFriendAt: -Infinity, friendKey: '', lastCh: back?.channel.ch ?? this.lastChOf(sim), fight: new FightClock(Math.max(player.lastHurt, player.lastAttack)), lastChListAt: -Infinity, lastChAt: -Infinity,
      pingHidden: false, awayAt: null, vipUntil: acc.guest || pv ? 0 : this.db.vipUntil(acc.id),
    };
    player.vip = s.vipUntil > Date.now();
    // Back at the same spot after a drop (or a login elsewhere) with Auto on: Auto carries on, from the
    // same AutoPlay (its farm spot), and the welcome tells the browser so.
    const autoBack = pv ? undefined : this.autoBack.get(charId);
    this.autoBack.delete(charId);
    // Shrines used before logging out: their cooldowns (and buffs) go on, minus the time away.
    const memo = pv ? undefined : this.shrineMemo.get(charId);
    if (memo) {
      this.shrineMemo.delete(charId);
      restoreShrines(player, memo, (Date.now() - memo.at) / 1000);
    }
    if (back && autoBack && sim.zone.allowAutoPlay) s.auto = autoBack.auto;
    // Taken back (or never owned) while offline: off.
    this.keepToOwned(s);
    if (!pv) try {
      s.playRow = this.db.startPlaySession({ accountId: acc.id, username: acc.username, guest: acc.guest, charId, charName: player.name, ip });
    } catch (e) {
      console.error('[world] recording the play session failed', e);
    }
    // Admin mode remembered for this account (owner / GM only): on before the join line and the friends' note.
    const admOk = !acc.guest && !pv && isAdminModeRole(this.db.adminRole(acc.id));
    if (admOk) {
      s.adm = this.savedAdminMode(acc.id);
      this.applyAdminMode(s);
    }
    const accountWasOnline = [...this.sessions].some((o) => o.accountId === acc.id);
    this.sessions.add(s);
    this.byPlayer.set(player, s);
    s.friendKey = this.friendKeyOf(s);
    if (!acc.guest && !pv) this.friendsJoined(s, accountWasOnline);
    // Back within the grace time (or a takeover): still in the party.
    player.partyId = pv ? null : this.parties.online(charId);
    // The close beta refund (once per account, after the owner switched it on), before the welcome carries the crystals.
    const refunded = !acc.guest && !pv ? this.topup.refundOnJoin(acc.id, acc.username) : 0;
    if (refunded) this.crystalsChanged(acc.id);
    this.send(ws, { t: 'welcome', you: player.id, time: sim.time, zone: sim.zone.id, ch: this.chOf(s), map: sim.terrain.mapRev, guest: acc.guest, ...(s.auto ? { auto: true } : {}), ...(pv ? { preview: true } : {}), orbLook: this.db.orbLook(), cosTuning: this.db.cosTuning(), animTuning: this.db.animTuning(), cardTuning: currentCardTuning(), cosHidden: [...this.cosHidden], orbItems: [...orbItemsRegistered()], balance: currentBalanceTuning(), cash: this.cash.catalog(), cashState: this.cash.state(acc.id, acc.guest), topup: this.topup.view(acc.id, acc.guest), redeem: this.redeem.cfg().on, ...(s.dmStaff ? { dmStaff: true } : {}), ...(admOk ? { adm: s.adm } : {}) });
    if (!pv && !s.adm.invis) this.broadcastSystem(`${player.name} เข้าสู่โลก`);
    // A moment later, once the browser has its game screen up (messages before the first snapshot are dropped).
    // The update notes (everyone, guests too), after the same moment as the notices below.
    if (!pv) setTimeout(() => this.sessions.has(s) && this.send(s.ws, { t: 'news', v: this.newsView() }), MARKET_JOIN_NOTE_MS);
    if (!pv) setTimeout(() => this.sessions.has(s) && this.send(s.ws, { t: 'lbConf', v: this.leaderboard.publicConfig() }), MARKET_JOIN_NOTE_MS);
    if (!acc.guest && !pv) setTimeout(() => this.sessions.has(s) && (this.marketOnJoin(s), this.crystalOnJoin(s), this.dailyCheck(s), this.questJoin(s), this.mailNote(s, true), refunded && this.send(s.ws, { t: 'chat', name: '', text: `ได้รับคริสตัลมิติคืนจากช่วง Close Beta ${refunded.toLocaleString('en-US')} (รวมโบนัส)` })), MARKET_JOIN_NOTE_MS);
    const extra = [rejoin && `reconnected: ${rejoin}`, back && 'back at the same spot', s.auto && 'Auto on'].filter(Boolean).join(' · ');
    console.log(`[world] ${acc.username} joined as ${player.name}${acc.guest ? ' (guest)' : ''} from ${ip}${edge === 'direct' ? ' direct (past Cloudflare)' : edge ? ` via Cloudflare ${edge}` : ''}${s.deflate ? '' : ' (no compression)'}${extra ? ` — ${extra}` : ''} (${this.onlineText()})`);
    return s;
  }

  /** This account's staff role has the damage meter tool (docs/systems/dmg-meter.md). */
  private hasMeterTool(acc: { id: number; guest: boolean }): boolean {
    return this.hasTool(acc, 'dmgMeter');
  }

  /** This account's staff role has this /admin tool (checked once when it joins). */
  private hasTool(acc: { id: number; guest: boolean }, tool: AdminFeature): boolean {
    if (acc.guest) return false;
    const role = this.db.adminRole(acc.id);
    return !!role && this.db.roleFeatures(role).includes(tool);
  }

  /** The damage meter window opened / closed / reset: only for who may (the /admin switches or the role's tool). */
  private onMeter(s: Session, op: unknown): void {
    if (op === 'close') {
      s.dmOpen = false;
      return;
    }
    if (op !== 'open' && op !== 'reset') return;
    if (!meterAllowed(currentBalance().dmgMeter, s.dmStaff)) {
      s.dmOpen = false;
      return;
    }
    s.dm ??= new DmgMeter();
    if (op === 'reset') s.dm.reset();
    else s.dmOpen = true;
    s.dmRev = -1;
    s.dmAt = -Infinity;
  }

  /** The room for a map-editor preview, when this account may open one (a staff role with the mapEdit tool) and the zone's layout passes the check. */
  private previewOf(acc: { id: number; guest: boolean }, id: unknown): { zone: ZoneDef; map: MapData } | null {
    if (typeof id !== 'string' || acc.guest) return null;
    const role = this.db.adminRole(acc.id);
    if (!role || !this.db.roleFeatures(role).includes('mapEdit')) return null;
    const map = previewLayout(this.db, id);
    const layout = map && zoneWithLayout(id, map);
    // A boss room is walked without its boss (owner 2026-11-21): a preview is no BossRooms run, nothing would end it or call a wipe.
    const zone = layout?.roomOf ? { ...layout, boss: undefined } : layout;
    return map && zone ? { zone, map } : null;
  }

  /** "5 online" or "5 online, 2 of them away with Auto" for the log. */
  private onlineText(): string {
    const away = this.awayCount();
    return `${this.sessions.size} online${away ? `, ${away} of them away with Auto` : ''}`;
  }

  /** Characters in the world whose connection dropped while Auto farms on. */
  awayCount(): number {
    let n = 0;
    for (const s of this.sessions) if (s.awayAt !== null) n++;
    return n;
  }

  /**
   * May this dropped connection keep farming (owner 2026-11-17)? Auto on, not a guest (no bot farms on
   * throwaway accounts), alive, out of boss rooms, the /admin switch on and the server not stopping.
   */
  private canAway(s: Session): boolean {
    return !!s.auto && !s.guest && currentBalance().auto.offline && !this.closing && s.player.alive
      && s.sim.zone.allowAutoPlay && !this.rooms.sims().includes(s.sim) && !this.waveRooms.has(s.sim);
  }

  /**
   * The connection dropped with Auto on: the character stays in the world and Auto farms on, as if the
   * player were there (EXP, drops and party shares as usual). Like a drop, the trade ends and a
   * summoning it led gives its keys back; it is saved now and by the autosave. sweepAway ends it.
   */
  private goAway(s: Session, why: string): void {
    this.trades.cancelChar(s.charId, `${s.player.name} หลุดการเชื่อมต่อ`);
    this.rooms.gone(s.charId);
    this.save(s);
    this.wireGone += this.wireDelta(s.ws);
    s.awayAt = Date.now();
    this.endWalk(s);
    s.outbox = [];
    s.move = null;
    s.basic = false;
    s.skills = [];
    s.asks.clear();
    s.stopsNew = [];
    s.stopsLast = [];
    console.log(`[world] ${s.username} (${s.player.name}) dropped (${why}) — Auto keeps farming up to ${fmtAgo(this.awayMs())} (${this.onlineText()})`);
  }

  /** How long a dropped connection may farm on (ms). */
  private awayMs(): number {
    return AWAY_TEST_MS || currentBalance().auto.offlineMin * 60_000;
  }

  /**
   * Once a second: a character farming after its connection dropped leaves the world (saved, like a
   * drop: the party place and the spot are kept CH_RECONNECT_MS more) once Auto stopped (an Auto option,
   * walking into town, a scroll: after its cast), it died, the time is up or the /admin switch went off.
   */
  // ------------------------------------------------------------ Power data from real play (owner 2026-11-30)

  /** Adds minutes / deaths to the player's Power band on the farm map they are on (nothing elsewhere). */
  private powerFarm(s: Session, minutes: number, deaths: number): void {
    const zone = s.sim.zone;
    const rec = recommendedFor(zone.id);
    if (!rec || rec.kind !== 'farm') return;
    try {
      this.db.powerFarmAdd(zone.id, s.player.cls.id, powerBand(s.player.power.total, rec.power), minutes, deaths);
    } catch (e) {
      console.error('[power] farm data', e);
    }
  }

  /** A boss-room end: each fighter's class, level, Power, band (against the boss's recommended Power × √keys) and deaths. */
  private powerFight(f: { boss: string; keys: number; result: 'win' | 'lose'; sec: number; fighters: { player: Player; deaths: number }[] }): void {
    const room = Object.values(BOSS_ROOMS).find((r) => r.boss?.monster === f.boss);
    const rec = room ? recommendedFor(room.id) : null;
    if (!rec) return;
    const need = withKeys(rec.power, f.keys);
    const members: FightMember[] = f.fighters.map(({ player: p, deaths }) =>
      ({ cls: p.cls.id, lv: p.level, pw: p.power.total, band: powerBand(p.power.total, need), deaths }));
    try {
      this.db.powerFightAdd({ at: Date.now(), boss: f.boss, keys: f.keys, result: f.result, sec: Math.round(f.sec * 10) / 10, members: JSON.stringify(members) });
    } catch (e) {
      console.error('[power] fight data', e);
    }
  }

  private sweepAway(): void {
    const now = Date.now();
    const cfg = currentBalance().auto;
    for (const s of [...this.sessions]) {
      if (s.awayAt === null) continue;
      const p = s.player;
      let why: string | null = null;
      if (!p.alive) why = 'died';
      else if (now - s.awayAt >= this.awayMs()) why = 'time up';
      else if (!cfg.offline) why = 'switched off in /admin';
      else if (this.rooms.sims().includes(s.sim)) why = 'in a boss room';
      else if (this.waveRooms.has(s.sim)) why = 'in a minigame';
      // Reading a return scroll (Auto's "scroll" option): wait for it, so it ends in town.
      else if (!s.auto && p.castT <= 0) why = 'Auto stopped';
      if (why) this.leave(s, 'drop', `Auto away ended: ${why}, after ${fmtAgo(now - s.awayAt)}`);
    }
    for (const [id, a] of this.autoBack) if (now - a.at > CH_RECONNECT_MS) this.autoBack.delete(id);
    for (const [id, m] of this.shrineMemo) if (now - m.at > SHRINE_MEMO_MS) this.shrineMemo.delete(id);
    for (const [id, k] of this.lastTally) if (Date.now() - k.at > TALLY_KEEP_MS) this.lastTally.delete(id);
  }

  /** Every running Sim: the channels, the boss rooms and the map-editor previews. */
  private allSims(): Sim[] {
    return [...this.channels.sims(), ...this.rooms.sims(), ...this.waveRooms.sims(), ...this.previews];
  }

  private leave(s: Session, how: LeaveHow = 'quit', note?: string): void {
    if (!this.sessions.has(s)) return;
    if (s.preview) {
      // A preview copy: nothing to save, no party, play row or friends, and no way back (the owner opens the preview again).
      this.sessions.delete(s);
      this.byPlayer.delete(s.player);
      s.sim.removePlayer(s.player);
      this.previews.delete(s.sim);
      this.wireGone += this.wireDelta(s.ws);
      console.log(`[world] ${s.username} left the map preview of ${s.sim.zone.id}: ${note ?? how} (${this.onlineText()})`);
      return;
    }
    // Auto was on and the character can come back to the same spot: it carries on then (join).
    if (s.tally) this.lastTally.set(s.charId, { t: s.tally, at: Date.now() });
    if (how !== 'quit' && s.auto && s.player.alive && !this.rooms.sims().includes(s.sim) && !this.waveRooms.has(s.sim)) this.autoBack.set(s.charId, { auto: s.auto, at: Date.now() });
    else this.autoBack.delete(s.charId);
    // Shrine cooldowns and buffs are not saved: kept here so logging out and in again does not reset a shrine.
    if (Object.keys(s.player.shrineCd).length || Object.keys(s.player.shrineBuffs).length) {
      this.shrineMemo.set(s.charId, { cd: { ...s.player.shrineCd }, buffs: structuredClone(s.player.shrineBuffs), at: Date.now() });
    }
    // Whatever the reason (quit, lost connection, a login from elsewhere): the trade ends, nothing moves.
    this.trades.cancelChar(s.charId, `${s.player.name} ออกจากเกม`);
    // Before saving: a summoning this character led gives its keys back now.
    this.rooms.gone(s.charId);
    this.save(s);
    this.wireGone += this.wireDelta(s.ws);
    if (how === 'quit') this.parties.leave(s.charId);
    else if (how === 'drop') {
      const p = s.player;
      this.parties.offline(s.charId, { level: p.level, maxHp: p.maxHp, maxMp: p.stats.maxMp, zone: s.sim.zone.id, ch: this.chOf(s) });
    }
    // Lost connection or a login elsewhere: back within CH_RECONNECT_MS = the same map, channel and spot
    // (the dead and those in a boss room start in the hub as usual). Leaving on purpose forgets it.
    if (how !== 'quit' && s.player.alive) this.channels.dropped(s.charId, s.sim, s.player.x, s.player.z);
    else this.channels.forget(s.charId);
    if (s.playRow >= 0) {
      try {
        this.db.endPlaySession(s.playRow, {
          gpu: s.gpu,
          avgRtt: s.totRttN ? Math.round(s.totRtt / s.totRttN) : null,
          avgFps: s.totFpsN ? Math.round(s.totFps / s.totFpsN) : null,
        });
      } catch (e) {
        console.error('[world] closing the play session failed', e);
      }
    }
    this.sessions.delete(s);
    this.byPlayer.delete(s.player);
    s.sim.removePlayer(s.player);
    // Saved above; drop it from memory once nobody on the account is online.
    if (![...this.sessions].some((o) => o.accountId === s.accountId)) {
      this.stashes.delete(s.accountId);
      this.tuts.delete(s.accountId);
      this.albums.delete(s.accountId);
      this.quests.forget(s.accountId);
    }
    // Offline now (or shown as another character of the account).
    if (!s.guest) this.friendsMoved(s.accountId);
    // A lost connection or a login elsewhere comes straight back: don't tell the friends "online" again then.
    if (how === 'quit') this.friendDroppedAt.delete(s.accountId);
    else this.friendDroppedAt.set(s.accountId, Date.now());
    if (!s.adm.invis) this.broadcastSystem(`${s.player.name} ออกจากเกม`);
    console.log(`[world] ${s.username} (${s.player.name}) left: ${note ?? how} (${this.onlineText()})`);
  }

  /** The account's username changed (renamed, or a guest saved itself): the chat log, reports and admin lists use the new one. */
  renameAccount(accountId: number, username: string): void {
    for (const s of this.sessions) if (s.accountId === accountId) s.username = username;
  }

  /** Ends the game of whoever plays on this account (saving it first), e.g. before the account changes. */
  kickAccount(accountId: number, msg: string): void {
    for (const s of [...this.sessions]) {
      if (s.accountId !== accountId) continue;
      this.send(s.ws, { t: 'kick', msg });
      this.leave(s, 'quit', `kicked (${msg})`);
      s.ws.close();
    }
  }

  /** The live stash of an account with someone online (the saved one may be up to 30 s old). */
  /** performance.now() of the last megaphone announcement (one per MEGAPHONE_EVERY_MS server-wide). */
  private megaphoneAt = -Infinity;

  liveStash(accountId: number): StashData | undefined {
    return this.stashes.get(accountId);
  }

  /**
   * A character was deleted (character names are unique): a tutorial step it held opens again for its
   * account's characters online now (Db.loadTutorial does the same for a row read later). Taking it again pays nothing (`paid`).
   */
  tutCharacterGone(accountId: number, name: string): void {
    const t = this.tuts.get(accountId);
    if (!t || t.cur?.by !== name) return;
    delete t.cur;
    try {
      this.db.saveTutorial(accountId, t);
    } catch (e) {
      console.error('[tutorial] saving after a character delete failed', e);
    }
  }

  /**
   * An announcement from the admin page (a banner and a chat line): to everyone in the world, or with
   * `toCharId` to that one character. Returns how many got it (0 = that character isn't online).
   */
  /** A mystery box prize the owner marked "announce": a banner to everyone, like the admin's (no megaphone queue). */
  private boxAnnounce(name: string, got: string): void {
    const text = `🎁 ${name} เปิดกล่องปริศนาได้ ${got}!`;
    for (const o of this.sessions) this.send(o.ws, { t: 'announce', text, from: '', direct: false, box: true });
  }

  broadcast(text: string, from: string, toCharId?: number): number {
    const to = toCharId === undefined ? [...this.sessions] : [...this.sessions].filter((s) => s.charId === toCharId);
    for (const s of to) this.send(s.ws, { t: 'announce', text, from, direct: toCharId !== undefined });
    return to.length;
  }

  /** Today's daily login reward (and any bonus reached) for this account, mailed once; then the calendar pops up. */
  private dailyCheck(s: Session): void {
    if (s.guest) return;
    try {
      const sent = this.daily.deliver(s.accountId);
      const won = this.daily.bonus(s.accountId);
      if (!sent && !won.length) return;
      this.sendDaily(s, sent, won);
      for (const o of this.sessions) if (o.accountId === s.accountId) this.mailNote(o);
    } catch (e) {
      console.error('[daily] delivery failed', e);
    }
  }

  private sendDaily(s: Session, popup: boolean, won: number[] = []): void {
    try {
      this.send(s.ws, { t: 'daily', view: { ...this.daily.view(s.accountId), ...(popup ? { popup: true } : {}), ...(won.length ? { won } : {}) } });
    } catch (e) {
      console.error('[daily] view failed', e);
    }
  }

  private dailyMakeup(s: Session, day: unknown): void {
    if (s.guest) return this.send(s.ws, { t: 'chat', name: '', text: DAILY_GUEST_MSG });
    let err: string | null;
    let won: number[] = [];
    try {
      err = this.daily.makeup(s.accountId, day);
      if (!err) won = this.daily.bonus(s.accountId);
    } catch (e) {
      console.error('[daily] make-up failed', e);
      err = 'ชดเชยไม่สำเร็จ ลองใหม่อีกครั้ง';
    }
    if (err) this.send(s.ws, { t: 'chat', name: '', text: err });
    else for (const o of this.sessions) if (o.accountId === s.accountId) this.mailNote(o);
    this.sendDaily(s, false, won);
  }

  /** Midnight (Thai time) with players online: each account online gets the new day's reward. */
  private dailyRollover(): void {
    const day = thaiDate(Date.now()).key;
    if (day === this.dailyDay) return;
    this.dailyDay = day;
    for (const s of [...this.sessions]) this.dailyCheck(s);
  }

  /**
   * Answers a board request, at most one every LB_ASK_MS per player. A request that comes sooner is not dropped (two
   * can arrive together on a slow link, and the window would wait for ever): the newest one is answered when due.
   */
  private sendLeaderboard(s: Session, q: LbQuery): void {
    if (s.preview) return;
    const due = this.lbWaiting.has(s);
    this.lbWaiting.set(s, q);
    if (due) return;
    const wait = (this.lbAnsweredAt.get(s) ?? -Infinity) + LB_ASK_MS - performance.now();
    if (wait > 0) setTimeout(() => this.answerLeaderboard(s), wait);
    else this.answerLeaderboard(s);
  }

  private answerLeaderboard(s: Session): void {
    const q = this.lbWaiting.get(s);
    this.lbWaiting.delete(s);
    if (!q || !this.sessions.has(s)) return;
    this.lbAnsweredAt.set(s, performance.now());
    try {
      this.send(s.ws, { t: 'leaderboard', q, v: this.leaderboard.view(s.accountId, s.charId, q) });
    } catch (e) {
      console.error('[leaderboard] view failed', e);
    }
  }

  /** The finished week's boss rewards, by mail (also checked at start-up). */
  private leaderboardRollover(): void {
    try {
      const mails = this.leaderboard.payWeeks();
      if (!mails) return;
      console.log(`[leaderboard] weekly rewards: ${mails} mail(s) sent`);
      this.mailArrived();
    } catch (e) {
      console.error('[leaderboard] weekly rewards failed', e);
    }
  }

  /** The owner changed the leaderboard settings: everyone online learns what is open now. */
  leaderboardChanged(): void {
    const v = this.leaderboard.publicConfig();
    for (const s of this.sessions) if (!s.preview) this.send(s.ws, { t: 'lbConf', v });
  }

  /**
   * A player's megaphone: one announcement for the whole server (every map, channel and boss room) at most
   * every MEGAPHONE_EVERY_MS. Everything is checked before the megaphone is used, so a refusal keeps it.
   */
  private megaphone(s: Session, raw: unknown, rawLinks?: unknown): void {
    const tell = (text: string) => this.send(s.ws, { t: 'chat', name: '', text });
    if (s.guest) return tell('Guest ใช้โทรโข่งไม่ได้ — สมัครสมาชิกก่อน');
    const msg = megaphoneText(raw);
    if ('error' in msg) return tell(msg.error);
    if (s.player.stoneCount('megaphone') < 1) return tell(`ไม่มี${STONE_NAME.megaphone}`);
    const now = performance.now();
    const wait = this.megaphoneAt + MEGAPHONE_EVERY_MS - now;
    if (wait > 0) return tell(`มีคนเพิ่งใช้โทรโข่ง — รออีก ${Math.ceil(wait / 1000)} วินาทีแล้วลองใหม่ (โทรโข่งยังอยู่)`);
    if (!s.sim.useMegaphone(s.player)) return;
    this.megaphoneAt = now;
    const links = this.chatLinks(s, msg.text, rawLinks);
    for (const o of this.sessions) this.send(o.ws, { t: 'announce', text: msg.text, from: s.player.name, direct: false, megaphone: true, links });
    try {
      this.db.logChat({ accountId: s.accountId, username: s.username, charName: s.player.name, zone: s.sim.zone.id, text: `[โทรโข่ง] ${msg.text}` });
    } catch (e) {
      console.error('[world] logging chat failed', e);
    }
  }

  /** play_sessions rows of everyone in the world now, with their GPU and averages so far. */
  openPlayRows(): Map<number, { gpu: string | null; avgRtt: number | null; avgFps: number | null }> {
    return new Map([...this.sessions].map((s) => [s.playRow, {
      gpu: s.gpu,
      avgRtt: s.totRttN ? Math.round(s.totRtt / s.totRttN) : null,
      avgFps: s.totFpsN ? Math.round(s.totFps / s.totFpsN) : null,
    }]));
  }

  /** Who is online right now, for the minute samples behind the admin graphs. */
  sample(): { total: number; zones: Record<string, number>; avgLevel: number | null; avgRtt: number | null; bots: number } {
    const zones: Record<string, number> = {};
    let lv = 0;
    let rtt = 0;
    let rttN = 0;
    for (const s of this.sessions) {
      zones[s.sim.zone.id] = (zones[s.sim.zone.id] ?? 0) + 1;
      lv += s.player.level;
      if (s.lastRtt !== null) {
        rtt += s.lastRtt;
        rttN++;
      }
    }
    const n = this.sessions.size;
    return { total: n, zones, avgLevel: n ? lv / n : null, avgRtt: rttN ? rtt / rttN : null, bots: this.bots.count };
  }

  /** Accounts with a character in the world right now (each once, however many characters play). */
  onlineAccounts(): number[] {
    return [...new Set([...this.sessions].map((s) => s.accountId))];
  }

  /** Whether this character is in the world right now. */
  isCharacterOnline(charId: number): boolean {
    return [...this.sessions].some((s) => s.charId === charId);
  }

  // ------------------------------------------------------------ messages

  private onInput(s: Session, m: InputMsg): void {
    const p = s.player;
    s.lastInputAt = performance.now();
    s.move = vec(m.move);
    s.aim = vec(m.aim) ?? s.aim;
    s.basic = m.basic === true;
    const keys = Array.isArray(m.skills) ? SKILL_KEYS.filter((k) => m.skills.includes(k)) : [];
    if (m.ask === true) {
      // Asks for a cast (OnlineBackend.askCasts), each sent once: kept until cast, or for the browser's lead + a margin.
      const until = performance.now() + (currentBalance().attackRoot.castEarly + ASK_MARGIN_S) * 1000;
      const stops = Array.isArray(m.stop) ? m.stop : [];
      for (const k of keys) {
        const stop = stops.includes(k);
        s.asks.set(k, { until, stop });
        if (stop && !s.stopsNew.includes(k)) s.stopsNew.push(k);
      }
    } else {
      // Held keys add up until the next tick uses them (intentOf clears them), as the dash does: a second message landing
      // before the tick mustn't wipe a key the first one had.
      for (const k of keys) if (!s.skills.includes(k)) s.skills.push(k);
    }
    if (m.dash === true) s.dash = true;
    if (m.potion === 'hp' || m.potion === 'mp') s.potion = m.potion;
    if (m.recall === true) s.recall = true;

    if (typeof m.seq === 'number' && Number.isSafeInteger(m.seq)) s.lastSeq = m.seq;

    const pos = vec(m.pos);
    // Back from a hidden tab: an input without a position means the browser saw the server walking and now
    // follows it (glides onto our position), so the walk ends here and the browser walks the rest itself.
    // Until then its positions are from before (ignored below), so it isn't pulled back by them.
    if (s.serverWalk && !pos) this.endWalk(s);
    if (!s.serverWalk) this.takeWalkTo(s, m.to);

    const now = performance.now();
    // Sent before the server moved us at once (Warp, respawn, warp circle): from where we no longer are.
    const stale = typeof m.epoch === 'number' && m.epoch !== s.epoch;
    if (!pos || stale || serverMoves(p) || s.auto || s.serverWalk) {
      s.lastPosAt = now;
      return;
    }
    // Accept the move only if the character could have walked that far since the last one.
    const from = s.pendingPos ?? p;
    // The kraken's whirlpool pulls the browser's character too (sim/kraken.ts): that much further is fine.
    const maxStep = (p.moveSpeed * 1.4 + suctionSpeed(s.sim.hazards, s.sim.time, p.id)) * Math.min((now - s.lastPosAt) / 1000, 0.5) + 0.3;
    if (Math.hypot(pos.x - from.x, pos.z - from.z) <= maxStep && !s.sim.terrain.isBlocked(pos.x, pos.z, 0)) {
      s.pendingPos = pos;
      s.lastPosAt = now;
    }
  }

  /**
   * Keeps the clicked spot the browser is walking to (InputMsg.to): finite numbers inside the map, moved
   * out of anything solid the way the browser does it (Terrain.standSpot); anything else drops it.
   */
  private takeWalkTo(s: Session, to: unknown): void {
    s.walkTo = null;
    const v = vec(to);
    if (!v) return;
    const terrain = s.sim.terrain;
    if (Math.abs(v.x) > terrain.bound || Math.abs(v.z) > terrain.bound) return;
    const p = s.player;
    const spot = terrain.standSpot(v.x, v.z, p.radius, p);
    if (!spot) return;
    s.walkTo = spot;
    s.walkEpoch = s.epoch;
  }

  /** Ends a server walk to a clicked spot (hidden tab), and forgets the spot. */
  private endWalk(s: Session): void {
    s.walkTo = null;
    if (!s.serverWalk) return;
    s.serverWalk = false;
    s.player.moveTarget = null;
  }

  /**
   * Hidden tab (owner 2026-11-18): the inputs stopped while the player was walking to a clicked spot, so the
   * server walks the rest of the way (Player.moveTarget, as Auto does: straight on, sliding round a single
   * round obstacle). Only with a clicked spot: a stalled connection without one still stops the character.
   * Ends on arriving, being stuck WALK_STUCK_MS, dying, a new map / warp / respawn (epoch), a trade,
   * Auto, a dropped connection or the /admin switch. Returns the spot to start walking to on this tick.
   */
  private serverWalkTo(s: Session, fresh: boolean): Vec2 | null {
    const p = s.player;
    const can = currentBalance().walkHidden && p.alive && !s.auto && s.awayAt === null && s.walkEpoch === s.epoch && !this.trades.busy(s.charId);
    const now = performance.now();
    if (s.serverWalk) {
      if (!can || !p.moveTarget) {
        this.endWalk(s);
        return null;
      }
      if (Math.hypot(p.x - s.walkAnchor.x, p.z - s.walkAnchor.z) > WALK_STUCK_DIST || p.atkRootT > 0) {
        s.walkAnchor = { x: p.x, z: p.z };
        s.walkAnchorAt = now;
      } else if (now - s.walkAnchorAt > WALK_STUCK_MS) this.endWalk(s);
      return null;
    }
    if (fresh || !s.walkTo) return null;
    const to = s.walkTo;
    s.walkTo = null;
    if (!can) return null;
    s.serverWalk = true;
    s.walkAnchor = { x: p.x, z: p.z };
    s.walkAnchorAt = now;
    return to;
  }

  /**
   * Answers a ping so the client can time the round trip, and keeps what it reports for the log:
   * the round trip, how long a pong has been overdue, the frame rate and the longest frame. A slow
   * network shows a long round trip with smooth frames; a frozen browser shows long frames too.
   */
  private onPing(
    s: Session,
    m: { id?: unknown; rtt?: unknown; wait?: unknown; fps?: unknown; maxFrame?: unknown; hidden?: unknown },
  ): void {
    if (!this.sessions.has(s)) return; // A connection already taken over by a new login.
    const now = performance.now();
    const id = m.id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0) return;
    if (now - s.lastPingAt < PING_MS / 4) return; // Faster than any real client pings.
    s.lastPingAt = now;
    this.send(s.ws, { t: 'pong', id });
    s.pongAt = now;

    const rtt = typeof m.rtt === 'number' && m.rtt >= 0 && m.rtt <= PING_MAX_MS ? m.rtt : undefined;
    const wait = clamp(m.wait, STALL_MAX_MS);
    const hidden = m.hidden === true;
    const fps = hidden ? undefined : clamp(m.fps, FPS_MAX);
    const maxFrame = hidden ? undefined : clamp(m.maxFrame, STALL_MAX_MS);
    s.lastRtt = rtt ?? s.lastRtt;
    s.lastFps = hidden ? null : (fps ?? s.lastFps);
    if (rtt !== undefined) {
      s.totRtt += rtt;
      s.totRttN++;
    }
    if (fps !== undefined) {
      s.totFps += fps;
      s.totFpsN++;
    }
    if (rtt !== undefined) {
      s.rttSum += rtt;
      s.rttCount++;
    }
    if (fps !== undefined) {
      s.fpsSum += fps;
      s.fpsCount++;
    }
    s.maxFrame = Math.max(s.maxFrame, maxFrame ?? 0);
    s.maxWait = Math.max(s.maxWait, wait ?? 0);
    s.pingHidden = hidden;
    if (hidden) s.hidden = true;

    const lagging = rtt !== undefined && rtt > PING_WARN_MS;
    const stalled = (wait ?? 0) > PING_WARN_MS;
    const froze = (maxFrame ?? 0) >= FRAME_STALL_MS;
    if (!(lagging || stalled || froze) || now - s.warnAt < PING_WARN_EVERY_MS) return;
    s.warnAt = now;
    const parts = [rtt !== undefined ? `ping ${fmtMs(rtt)}` : 'ping —'];
    if (wait) parts.push(`no pong for ${fmtMs(wait)}`);
    if (hidden) parts.push('tab hidden');
    else parts.push(`${fps !== undefined ? Math.round(fps) : '—'} fps`, `max frame ${fmtMs(maxFrame ?? 0)}`);
    const why = froze
      ? 'browser froze (device, not network)'
      : hidden
        ? 'lagging (tab hidden, no frame info)'
        : stalled
          ? 'connection stalled (frames OK: network)'
          : 'lagging (frames OK: network)';
    console.log(`[ping] ${s.username} (${s.player.name}): ${parts.join(' · ')} — ${why}`);
  }

  /** The client's GPU name, logged once per session; a software renderer makes the game stutter. */
  private onClientInfo(s: Session, m: { gpu?: unknown }): void {
    if (s.gpuLogged || typeof m.gpu !== 'string') return;
    s.gpuLogged = true;
    const gpu = m.gpu.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, GPU_NAME_MAX) || 'unknown';
    s.gpu = gpu;
    const note = isSoftwareRenderer(gpu) ? ' ⚠ SOFTWARE RENDERING: hardware acceleration is off, expect stutter' : '';
    console.log(`[client] ${s.username} (${s.player.name}) GPU: ${gpu}${note}`);
  }

  /** One log line a minute with each online player's average ping, frame rate and worst stall since the last one. */
  private logPings(): void {
    if (!this.sessions.size) return;
    const parts = [...this.sessions].filter((s) => s.awayAt === null).map((s) => {
      const bits = [s.rttCount ? fmtMs(s.rttSum / s.rttCount) : '—'];
      if (s.edge) bits.push(`via ${s.edge}`);
      if (s.fpsCount) bits.push(`${Math.round(s.fpsSum / s.fpsCount)} fps`, `max frame ${fmtMs(s.maxFrame)}`);
      if (s.maxWait) bits.push(`no pong up to ${fmtMs(s.maxWait)}`);
      if (s.skipped) bits.push(`${s.skipped} snapshots skipped (slow download)`);
      if (!s.deflate) bits.push('no compression');
      if (s.hidden) bits.push(s.fpsCount ? 'tab hidden part of the time' : 'tab hidden');
      s.rttSum = s.rttCount = s.fpsSum = s.fpsCount = s.maxFrame = s.maxWait = s.skipped = 0;
      s.hidden = false;
      return `${s.username} (${s.player.name}) ${bits.join(' · ')}`;
    });
    console.log(`[ping] average over the last minute: ${parts.join(', ')}`);
  }

  private onAction(s: Session, m: ActionMsg): void {
    // Snapshot delta: the browser may have changed its own copy already (loot filter, Auto settings…).
    // If we refuse or clamp that back to what we had, nothing "changed" here and it would stay wrong;
    // so every action gets the next snapshot's PrivateSnap fields once, whatever happened.
    s.lastMe.clear();
    const p = s.player;
    const sim = s.sim;
    const i = num((m as { i?: unknown }).i, -1);
    if (s.guest && typeof m.a === 'string' && m.a.startsWith('stash')) {
      this.send(s.ws, { t: 'chat', name: '', text: GUEST_STASH_MSG });
      return;
    }
    if (typeof m.a === 'string' && m.a.startsWith('party')) return this.onParty(s, m);
    if (typeof m.a === 'string' && m.a.startsWith('trade')) return this.onTrade(s, m);
    if (typeof m.a === 'string' && m.a.startsWith('friend')) return this.onFriend(s, m);
    if (m.a === 'chList' || m.a === 'chSwitch' || m.a === 'chJoin') return this.onChannel(s, m);
    if (m.a === 'admin') return this.onAdmin(s, m);
    if (m.a === 'roomOpen' || m.a === 'roomAnswer' || m.a === 'roomStart' || m.a === 'roomCancel') {
      if (m.a !== 'roomOpen' || !this.trades.busy(s.charId)) return this.onRoom(s, m);
    }
    // Looking at the crystal market's board moves nothing (the open tab asks every few seconds).
    const looks = m.a === 'cmk' && (m.call as { op?: unknown } | undefined)?.op === 'view';
    if (TRADE_LOCKED.has(m.a) && !looks && this.trades.busy(s.charId)) {
      this.send(s.ws, { t: 'chat', name: '', text: TRADE_LOCKED_MSG });
      // The market and the mailbox wait for an answer: tell them "no" so their windows don't hang.
      const req = num((m as { req?: unknown }).req, -1);
      if (req >= 0 && m.a.startsWith('mkt')) this.send(s.ws, { t: 'market', req, ok: false, msg: TRADE_LOCKED_MSG });
      else if (req >= 0 && m.a === 'cmk') this.send(s.ws, { t: 'cmk', req, ok: false, msg: TRADE_LOCKED_MSG });
      else if (req >= 0 && m.a.startsWith('mail')) this.send(s.ws, { t: 'mail', req, ok: false, msg: TRADE_LOCKED_MSG });
      else if (m.a === 'enhance') this.send(s.ws, { t: 'enhanced', req: num((m as { req?: unknown }).req), result: null, item: null });
      else if (m.a === 'reroll') this.send(s.ws, { t: 'rerolled', req: num((m as { req?: unknown }).req), item: null });
      else if (m.a === 'drill') this.send(s.ws, { t: 'drilled', req: num((m as { req?: unknown }).req), item: null });
      else if (m.a === 'fuseCards') this.send(s.ws, { t: 'fused', req: num((m as { req?: unknown }).req), card: null });
      return;
    }
    switch (m.a) {
      case 'respawn':
        // Death turns Auto off (the browser does too), so the player doesn't run back to the farm spot.
        // Done here because dead players get no input, and the tab may have been hidden when they died.
        if (!p.alive) s.auto = null;
        sim.respawn(p);
        break;
      case 'pickup':
        // Sim.pickupLoot checks the drop exists, the player may take it, is next to it and has room.
        if (Number.isInteger(m.id)) sim.pickupLoot(p, m.id);
        break;
      case 'cosWear':
        this.wearCosmetic(s, m.slot, m.id);
        break;
      case 'mount':
        sim.toggleMount(p);
        break;
      case 'rest':
        // Sim.rest checks the distance, that the player is alive and the cooldown.
        if (sim.rest(p)) this.save(s);
        break;
      case 'chest':
        // Sim.startChest checks the switch, alive, no Auto, the range and that the chest is there (guests may open chests too).
        if (typeof m.id === 'string' && m.id.length <= 40) sim.startChest(p, m.id);
        break;
      case 'shrine':
        if (typeof m.id === 'string' && m.id.length <= 40) sim.useShrine(p, m.id);
        break;
      case 'warp':
        // Sim.useWarp checks the player is alive and standing at one of this map's warp circles; the 'warped' event bumps the epoch.
        sim.useWarp(p);
        break;
      case 'equip':
        if (i >= 0 && i < p.bag.length) p.equipFromBag(i, m.slot);
        break;
      case 'unequip':
        if (EQUIP_SLOTS.includes(m.slot)) p.unequip(m.slot);
        break;
      case 'drop':
        // Destroyed for good (owner 2026-11-23); there is no item log, so it goes to the server log.
        if (i >= 0 && i < p.bag.length) {
          const gone = sim.dropFromBag(p, i);
          if (gone) console.log(`[drop] ${s.username} (${p.name}, char ${s.charId}) destroyed ${JSON.stringify(gone)}`);
        }
        break;
      case 'buy':
        if ((m.kind === 'hp' || m.kind === 'mp') && POTION_SIZES.includes(m.size)) {
          sim.buyPotion(p, m.kind, m.size, Math.max(0, Math.min(Math.max(99, useStack()), Math.floor(num(m.n)))));
        }
        break;
      case 'daily':
        if (s.guest) this.send(s.ws, { t: 'chat', name: '', text: DAILY_GUEST_MSG });
        else this.sendDaily(s, false);
        break;
      case 'dailyMakeup':
        this.dailyMakeup(s, m.day);
        break;
      case 'leaderboard': {
        const q = cleanLbQuery(m.q);
        if (q) this.sendLeaderboard(s, q);
        break;
      }
      case 'megaphone':
        this.megaphone(s, m.text, m.links);
        break;
      case 'cashBuy':
        this.cashBuy(s, m);
        break;
      case 'topupNew':
      case 'topupCancel':
        this.topupAct(s, m);
        break;
      case 'redeem':
        this.redeemAct(s, m);
        break;
      case 'useBuff':
        // Sim.useBuffScroll ignores anything that isn't a buff scroll kind.
        if (typeof m.stone === 'string') sim.useBuffScroll(p, m.stone);
        break;
      case 'openBox': {
        const slot = num(m.slot);
        if (!Number.isInteger(slot) || slot < 0 || slot >= p.bag.length) break;
        for (const got of sim.openBox(p, slot, m.all === true)) this.boxAnnounce(p.name, got);
        break;
      }
      case 'useOrbItem': {
        const slot = num(m.slot);
        if (!Number.isInteger(slot) || slot < 0 || slot >= p.bag.length) break;
        if (s.guest) {
          this.send(s.ws, { t: 'chat', name: '', text: 'Guest มีของแต่งตัวไม่ได้ — สมัครสมาชิกก่อนแล้วค่อยใช้ลูกแก้ว' });
          break;
        }
        let given = false;
        sim.useOrbItem(p, slot, (id) => s.cosOwned.includes(id), (id) => (given = this.db.grantCosmetic(s.accountId, id, 'mystery_box')));
        if (given) {
          this.cosmeticsChanged(s.accountId);
          this.save(s);
        }
        break;
      }
      case 'buyScroll':
        sim.buyReturnScroll(p, Math.max(0, Math.min(Math.max(99, useStack()), Math.floor(num(m.n)))));
        break;
      case 'auto':
        const blocked = m.on === true ? autoBlocked(s.sim.zone, s.sim.monsters, p) : null;
        if (blocked) {
          s.auto = null;
          s.outbox.push({ t: 'autoOff', to: p.id, msg: blocked });
          break;
        }
        s.auto = m.on === true && s.sim.zone.allowAutoPlay ? (s.auto ?? new AutoPlay()) : null;
        s.auto?.start(p.x, p.z);
        s.pendingPos = null;
        break;
      case 'skillLearn':
        // Sim checks the id belongs to the class, the level, the points and the max rank.
        sim.learnSkill(p, m.id);
        break;
      case 'skillRefund':
        // Sim checks the skill, combat and gold; `all` counts only when it is exactly true.
        sim.refundSkill(p, m.id, m.all === true);
        break;
      case 'skillReset':
        sim.resetSkills(p);
        break;
      case 'skillWear':
        // Sim checks the slot, that the skill is learned and of the slot's kind, and that the player is out of combat.
        sim.wearSkill(p, m.slot, m.id);
        break;
      case 'autoSettings':
        // cleanAutoSettings clamps every field, so whatever the client sent is safe.
        sim.setAutoSettings(p, m.settings);
        break;
      case 'lootFilter': {
        const f = m.filter as Partial<LootFilter> | undefined;
        if (!f || !Array.isArray(f.rarities)) break;
        // Sim.setLootFilter runs `pots` through lootPots, which keeps only real sizes.
        sim.setLootFilter(p, { rarities: RARITIES.filter((r) => f.rarities!.includes(r)), potions: f.potions !== false, pots: f.pots, pick: f.pick });
        break;
      }
      case 'petLootFilter':
        // Sim.setPetLootFilter cleans the ticks itself (cleanPetFilter); anything that isn't a filter keeps the old ones.
        if (typeof m.on === 'boolean') sim.setPetLootFilter(p, m.filter, m.on);
        break;
      case 'move': {
        const from = num(m.from, -1);
        const to = num(m.to, -1);
        if (Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to >= 0 && from < p.bag.length && to < p.bag.length) {
          sim.moveInBag(p, from, to);
        }
        break;
      }
      case 'sort':
        if (SORT_KEYS.includes(m.key)) sim.sortBag(p, m.key, m.desc === true);
        break;
      case 'dmeter':
        this.onMeter(s, (m as { op?: unknown }).op);
        break;
      case 'buyBack':
        if (Number.isInteger(i) && i >= 0 && i < p.buyback.length && typeof m.uid === 'string') sim.buyBack(p, i, m.uid);
        break;
      case 'sell': {
        // n (a part of a stack) is optional; Sim.sellItem refuses a bad one, so it is not clamped here.
        const n = m.n === undefined ? undefined : num(m.n, 0);
        if (Number.isInteger(i) && i >= 0 && i < p.bag.length) sim.sellItem(p, i, n);
        break;
      }
      case 'split':
        // splitInto checks both slots, that the source is a stack and 1 <= n < count.
        sim.splitInBag(p, num(m.from, -1), num(m.to, -1), num(m.n, 0));
        break;
      case 'stashSplit': {
        const lists = ['bag', 'stash'];
        if (lists.includes(m.from) && lists.includes(m.to) && sim.stashSplit(p, m.from, num(m.i, -1), m.to, num(m.j, -1), num(m.n, 0))) {
          this.save(s);
        }
        break;
      }
      case 'sellRarity':
        if (RARITIES.includes(m.rarity)) sim.sellAllOfRarity(p, m.rarity);
        break;
      case 'sellMany': {
        // The sell basket: at most one pick per bag slot, each a plain { i, uid? | k? }. Sim.sellMany checks every slot again.
        if (!Array.isArray(m.picks) || m.picks.length > p.bag.length) break;
        const picks: SellPick[] = [];
        for (const pk of m.picks as unknown[]) {
          if (!pk || typeof pk !== 'object') continue;
          const o = pk as Record<string, unknown>;
          if (!Number.isInteger(o.i)) continue;
          picks.push({ i: o.i as number, uid: typeof o.uid === 'string' ? o.uid : undefined, k: typeof o.k === 'string' ? o.k : undefined });
        }
        if (picks.length) sim.sellMany(p, picks);
        break;
      }
      // Stash: the Sim also checks the player stands by the keeper and is alive, and each slot and amount.
      case 'stashPut':
      case 'stashTake': {
        const to = num(m.to, -2);
        const max = m.a === 'stashPut' ? p.bag.length : p.stash.size;
        const toMax = m.a === 'stashPut' ? p.stash.size : p.bag.length;
        if (!Number.isInteger(i) || i < 0 || i >= max || !Number.isInteger(to) || to < -1 || to >= toMax) break;
        const ok = m.a === 'stashPut' ? sim.stashPut(p, i, to) : sim.stashTake(p, i, to);
        if (ok) this.save(s);
        break;
      }
      case 'stashMove': {
        const from = num(m.from, -1);
        const to = num(m.to, -1);
        const n = p.stash.size;
        if (Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to >= 0 && from < n && to < n && sim.stashMove(p, from, to)) {
          this.save(s);
        }
        break;
      }
      case 'stashSort':
        if (SORT_KEYS.includes(m.key) && sim.stashSort(p, m.key, m.desc === true)) this.save(s);
        break;
      case 'stashBuy':
        if (sim.stashBuyRow(p)) this.save(s);
        break;
      case 'bagExpand': {
        // Trade-locked (TRADE_LOCKED): growing the gear tab moves the usable slots an offer points at.
        const tab = BAG_TABS.find((x) => x === m.tab);
        const price = num(m.price, -1);
        if (!tab || !Number.isInteger(price) || price < 0) break;
        if (m.pay === 'gold') {
          if (sim.bagExpandGold(p, tab, price)) this.save(s);
        } else if (m.pay === 'crystal') this.bagExpandCrystal(s, tab, price);
        break;
      }
      case 'stashGold': {
        const amount = num(m.amount);
        if (Number.isInteger(amount) && amount !== 0 && Math.abs(amount) <= 1e9 && sim.stashGold(p, amount)) this.save(s);
        break;
      }
      case 'mktSearch':
      case 'mktMine':
      case 'mktPrice':
      case 'mktList':
      case 'mktCancel':
      case 'mktBuy':
      case 'mktClaim':
        this.onMarket(s, m);
        break;
      case 'cmk':
        this.onCrystalMarket(s, m);
        return;
      case 'mailList':
      case 'mailRead':
      case 'mailReadAll':
      case 'mailClaim':
      case 'mailDelete':
      case 'mailDeleteRead':
        this.onMail(s, m);
        return;
      case 'reportSend':
        this.onReport(s, m);
        return;
      case 'enhance': {
        // Sim.enhance checks the NPC distance, ownership, level cap, gold and stones itself.
        const out = typeof m.uid === 'string' ? sim.enhance(p, m.uid, m.protect === true) : null;
        this.send(s.ws, { t: 'enhanced', req: num(m.req), result: out?.result ?? null, item: out?.item ?? null });
        break;
      }
      case 'buyPhoenix':
        sim.buyPhoenix(p, Math.max(0, Math.min(Math.max(99, useStack()), Math.floor(num(m.n)))));
        break;
      case 'roomRevive':
        sim.reviveHere(p);
        break;
      case 'roomLeave':
        // Sim.leaveRoom checks the room, the kill and the distance to the portal.
        sim.leaveRoom(p);
        break;
      case 'zoneReady':
        // Only speeds up a boss room's / wave run's wait for everyone to load; the longest wait is still the server's.
        this.rooms.loaded(s.charId);
        this.waveRooms.loaded(s.charId);
        break;
      case 'questAccept':
        if (typeof m.boss === 'string') sim.questAccept(p, m.boss);
        break;
      case 'questTurnIn':
        if (typeof m.boss === 'string' && sim.questTurnIn(p, m.boss)) this.save(s);
        break;
      case 'gearAccept':
        // Sim.gearAccept checks the id, the quest's state and the distance to The Seeker.
        if (typeof m.id === 'string') sim.gearAccept(p, m.id);
        break;
      case 'gearTurnIn':
        if (typeof m.id === 'string' && sim.gearTurnIn(p, m.id)) this.save(s);
        break;
      case 'tutAccept':
        // Sim.tutAccept checks the step, its state for this character and the distance to its NPC.
        // Saved now: the gold given and the step taken must never come apart.
        if (TUT_STEPS.includes(m.step) && sim.tutAccept(p, m.step)) this.save(s);
        break;
      case 'albumRegister':
        if (isCardId(m.card)) this.albumRegister(s, m.card);
        break;
      case 'tutTurnIn':
        if (TUT_STEPS.includes(m.step)) this.tutTurnIn(s, m.step);
        break;
      case 'floorTurnIn':
        this.floorTurnIn(s);
        break;
      case 'floorTravel':
        // Sim.floorTravel checks the distance to the navigator and that the way is open for this character.
        sim.floorTravel(p);
        break;
      case 'warpTravel':
        // Sim.warpTravel checks the gate, the distance, the floor listed and that this character may go there.
        if (typeof m.floor === 'number') sim.warpTravel(p, m.floor);
        break;
      case 'reroll': {
        // Sim.reroll checks the NPC distance, ownership, the item's lines, the locks (checkLocks), stones and gold itself.
        const kind = REROLL_KINDS.includes(m.kind) ? m.kind : null;
        const item = typeof m.uid === 'string' && kind ? sim.reroll(p, m.uid, kind, (m as { locks?: unknown }).locks) : null;
        this.send(s.ws, { t: 'rerolled', req: num(m.req), item });
        break;
      }
      case 'drill': {
        // Sim.drill checks the NPC distance, ownership, that it isn't drilled yet, the gold and the drill stone.
        const item = typeof m.uid === 'string' ? sim.drill(p, m.uid) : null;
        this.send(s.ws, { t: 'drilled', req: num(m.req), item });
        if (item) this.save(s);
        break;
      }
      case 'socketCard':
        // Sim.socketCard checks the card id, ownership, the group, an empty socket (or the socket `i` to overwrite: the
        // card there breaks), the card in the bag and the gold.
        if (typeof m.uid === 'string' && sim.socketCard(p, m.uid, m.card, m.i)) this.save(s);
        break;
      case 'fuseCards': {
        // Sim.fuseCards checks the NPC distance, the cooldown, 3 known cards of one rarity and floor, the switches,
        // the cards in the bag, the gold and room for the new card.
        const card = sim.fuseCards(p, m.cards);
        this.send(s.ws, { t: 'fused', req: num(m.req), card });
        if (card) this.save(s);
        break;
      }
      case 'unsocketCard':
        // Sim.unsocketCard checks ownership, the socket index and that a card is in it.
        if (typeof m.uid === 'string' && sim.unsocketCard(p, m.uid, m.i)) this.save(s);
        break;
    }
    s.saveDue ??= performance.now() + 2000;
  }

  // ------------------------------------------------------------ party (server/party.ts)

  private partyChar(s: Session): PartyChar {
    const p = s.player;
    return { charId: s.charId, accountId: s.accountId, name: p.name, cls: p.cls.id, level: p.level, guest: s.guest };
  }

  /** A party line in this character's chat (system style, also shown in the party tab). */
  private partyLine(charId: number, text: string): void {
    const s = this.sessionOfChar(charId);
    if (s) this.send(s.ws, { t: 'chat', name: '', text, ch: 'party' });
  }

  /** Party actions. Every value from the client is checked here; the rules themselves are in Parties. */
  private onParty(s: Session, m: ActionMsg): void {
    if (m.a === 'partyBlock') {
      s.blockInvites = m.on === true;
      return;
    }
    if (s.guest) {
      if (m.a === 'partySearch') this.send(s.ws, { t: 'partyFound', req: num(m.req), list: [] });
      return this.partyLine(s.charId, PARTY_GUEST_MSG);
    }
    let err: string | null = null;
    switch (m.a) {
      case 'partyCreate':
        err = this.parties.create(this.partyChar(s));
        break;
      case 'partyInvite': {
        if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 40) return;
        const name = m.name.trim().toLowerCase();
        const to = [...this.sessions].find((o) => o.player.name.toLowerCase() === name);
        // Someone who blocked the inviter reads like one who turned invites off (they aren't told why).
        const refuses = !!to && (to.blockInvites || this.friends.blocks(to.accountId, s.accountId));
        // No real player by that name: an online bot takes the invite like someone who never answers (it runs out),
        // or is refused like a member of another party when it "plays in one" (docs/systems/bots.md).
        const bot = to ? undefined : this.bots.byName(name);
        const target = to ? this.partyChar(to) : bot && this.botPartyChar(bot);
        err = this.parties.invite(this.partyChar(s), target, refuses);
        break;
      }
      case 'partyAnswer': {
        if (!Number.isSafeInteger(m.party) || typeof m.yes !== 'boolean') return;
        const p = s.player;
        err = this.parties.answer(this.partyChar(s), m.party, m.yes, { maxHp: p.maxHp, maxMp: p.stats.maxMp, zone: s.sim.zone.id });
        break;
      }
      case 'partyLeave':
        if (!this.parties.of(s.charId)) err = 'คุณไม่ได้อยู่ในปาร์ตี้';
        else this.parties.leave(s.charId);
        break;
      case 'partyKick':
        if (!Number.isSafeInteger(m.charId)) return;
        err = this.parties.kick(this.partyChar(s), m.charId);
        break;
      case 'partySearch': {
        const req = num(m.req);
        const now = performance.now();
        if (typeof m.q !== 'string' || now - s.lastPartySearchAt < PARTY_SEARCH_MS) return;
        s.lastPartySearchAt = now;
        const q = m.q.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, PARTY_SEARCH_MAX).toLowerCase();
        // Real players and online bots in one list, sorted together (docs/systems/bots.md).
        const list: PartyFound[] = [
          ...[...this.sessions]
            .filter((o) => o !== s && !o.guest && o.player.name.toLowerCase().includes(q))
            .map((o) => ({ name: o.player.name, lv: o.player.level, cls: o.player.cls.id, inParty: !!this.parties.of(o.charId) })),
          ...this.bots.all()
            .filter((b) => b.name.toLowerCase().includes(q))
            .map((b) => ({ name: b.name, lv: b.level, cls: b.classId, inParty: b.inParty })),
        ]
          .sort((a, b) => a.name.localeCompare(b.name))
          .slice(0, PARTY_SEARCH_LIMIT);
        this.send(s.ws, { t: 'partyFound', req, list });
        return;
      }
    }
    if (err) this.partyLine(s.charId, err);
  }

  /** An online bot as a party target: its own char id space (negative, never sent anywhere), no account. */
  private botPartyChar(b: BotOnline): PartyChar {
    return { charId: -b.id, accountId: -b.id, name: b.name, cls: b.classId, level: b.level, guest: false, otherParty: b.inParty };
  }

  // ------------------------------------------------------------ trade (server/trade.ts)

  private tradeActor(s: Session): TradeActor {
    return {
      charId: s.charId, accountId: s.accountId, name: s.player.name, guest: s.guest,
      zone: s.sim.zone.id, alive: s.player.alive, player: s.player, sim: s.sim,
    };
  }

  /** Trade actions. Every value from the client is checked here or in Trades; the rules themselves are in Trades. */
  private onTrade(s: Session, m: ActionMsg): void {
    if (m.a === 'tradeBlock') {
      s.blockTrades = m.on === true;
      return;
    }
    const me = this.tradeActor(s);
    let err: string | null = null;
    switch (m.a) {
      case 'tradeRequest': {
        if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 40) return;
        const name = m.name.trim().toLowerCase();
        const to = [...this.sessions].find((o) => o.player.name.toLowerCase() === name);
        // Away (disconnected, Auto farming on) = treated as refusing: nobody is there to answer.
        const refuses = !!to && (to.blockTrades || to.awayAt !== null || this.friends.blocks(to.accountId, s.accountId));
        // An online bot: asked like someone who never answers (the request runs out), docs/systems/bots.md.
        const bot = to ? undefined : this.bots.byName(name);
        err = this.trades.request(me, to ? this.tradeActor(to) : bot && this.botTradeActor(bot), refuses);
        break;
      }
      case 'tradeAnswer':
        if (!Number.isSafeInteger(m.from) || typeof m.yes !== 'boolean') return;
        err = this.trades.answer(me, m.from, m.yes);
        break;
      case 'tradeAdd':
        err = this.trades.add(me, m.slot, m.n);
        break;
      case 'tradeRemove':
        err = this.trades.remove(me, m.slot);
        break;
      case 'tradeGold':
        err = this.trades.setGold(me, m.amount);
        break;
      case 'tradeConfirm':
        err = this.trades.confirm(me, m.ver);
        break;
      case 'tradeCancel':
        err = this.trades.cancel(me);
        break;
    }
    if (err) this.send(s.ws, { t: 'chat', name: '', text: err });
  }

  /**
   * An online bot as a trade target. With a body it stands in its CH's Sim; off screen it is in a CH no real player is
   * in, so its "Sim" is one nobody else has and the asker gets the usual "another map or CH" line.
   */
  private botTradeActor(b: BotOnline): TradeActor {
    const sim = b.sim ?? (OFF_SCREEN as Sim);
    return { charId: -b.id, accountId: -b.id, name: b.name, guest: false, zone: b.zone, alive: true, player: b.body ?? (OFF_SCREEN as Player), sim };
  }

  /** Your party for your snapshot: every member, with live numbers for those online. */
  private partySnap(s: Session): PartySnap | undefined {
    const party = this.parties.of(s.charId);
    if (!party) return undefined;
    return {
      id: party.id,
      members: party.members.map((m, i) => {
        const o = m.online ? this.sessionOfChar(m.charId) : undefined;
        const p = o?.player;
        return {
          charId: m.charId, name: m.name, cls: m.cls, lv: p?.level ?? m.level,
          hp: p ? Math.round(Math.max(0, p.hp)) : 0, maxHp: Math.round(p?.maxHp ?? m.maxHp),
          mp: p ? Math.round(Math.max(0, p.mp)) : 0, maxMp: Math.round(p?.stats.maxMp ?? m.maxMp), ...(p ? { pw: p.power.total } : {}),
          leader: i === 0, online: !!o, ...(o?.awayAt != null ? { away: true } : {}), zone: o?.sim.zone.id ?? m.zone, ch: o ? this.chOf(o) : (m.ch ?? 1), pid: p?.id ?? -1,
          x: p ? r2(p.x) : 0, z: p ? r2(p.z) : 0,
        };
      }),
    };
  }

  // ------------------------------------------------------------ friends (server/friends.ts)

  /** The session that stands for this account in its friends' lists: the newest login (several characters may be on). */
  private playingSession(accountId: number): Session | undefined {
    let best: Session | undefined;
    for (const s of this.sessions) if (s.accountId === accountId && (!best || s.joinedAt >= best.joinedAt)) best = s;
    return best;
  }

  private friendChar(s: Session): FriendChar {
    return { name: s.player.name, cls: s.player.cls.id, lv: s.player.level, zone: s.sim.zone.id, ch: this.chOf(s) };
  }

  private friendKeyOf(s: Session): string {
    return `${s.player.level}|${s.sim.zone.id}|${this.chOf(s)}`;
  }

  /** Sends this account's friends window to each of its online characters. */
  private sendFriends(accountId: number): void {
    const to = [...this.sessions].filter((s) => s.accountId === accountId && !s.guest);
    if (!to.length) return;
    const view = this.friends.view(accountId);
    for (const s of to) this.send(s.ws, { t: 'friends', view });
  }

  /** This account came online, went offline, or what it shows changed: update its friends' lists. */
  private friendsMoved(accountId: number): void {
    for (const f of this.friends.friendsOf(accountId)) this.sendFriends(f);
  }

  /** A member's character entered the world. */
  private friendsJoined(s: Session, accountWasOnline: boolean): void {
    const dropped = this.friendDroppedAt.get(s.accountId);
    this.friendDroppedAt.delete(s.accountId);
    const t = Date.now();
    for (const [acc, at] of this.friendDroppedAt) if (t - at >= FRIEND_QUIET_MS) this.friendDroppedAt.delete(acc);
    if (!accountWasOnline && !s.adm.invis && (dropped === undefined || t - dropped >= FRIEND_QUIET_MS)) {
      for (const f of this.friends.friendsOf(s.accountId)) {
        for (const o of this.sessions) if (o.accountId === f) this.send(o.ws, { t: 'chat', name: '', text: `เพื่อนของคุณ ${s.player.name} เข้าเกมแล้ว` });
      }
    }
    this.friendsMoved(s.accountId);
    // Its own list and waiting requests a moment later (messages before the first snapshot are dropped).
    setTimeout(() => {
      if (!this.sessions.has(s)) return;
      this.send(s.ws, { t: 'friends', view: this.friends.view(s.accountId) });
      const n = this.friends.incomingCount(s.accountId);
      if (n) this.send(s.ws, { t: 'chat', name: '', text: `มีคำขอเป็นเพื่อนรอคำตอบอยู่ ${n} คำขอ — เปิดหน้าต่างเพื่อนเพื่อตอบ` });
    }, MARKET_JOIN_NOTE_MS);
  }

  /** About once a second: a level-up or a map change updates the lists of that account's friends. */
  private friendsTick(): void {
    this.friends.botTick();
    const moved = new Set<number>();
    for (const s of this.sessions) {
      const key = this.friendKeyOf(s);
      if (key === s.friendKey) continue;
      s.friendKey = key;
      if (!s.guest && this.playingSession(s.accountId) === s) moved.add(s.accountId);
    }
    for (const acc of moved) this.friendsMoved(acc);
  }

  /** Friend actions. Values from the client are checked in Friends; name lookups are throttled here. */
  private onFriend(s: Session, m: ActionMsg): void {
    const me: FriendActor = { accountId: s.accountId, guest: s.guest };
    // Lookups by name and whole-list reads are throttled; answering a row is not (a fast player may click several).
    if (m.a === 'friendRequest' || m.a === 'friendBlock' || m.a === 'friendList') {
      const now = performance.now();
      if (now - s.lastFriendAt < FRIEND_ACTION_MS) return;
      s.lastFriendAt = now;
    }
    let err: string | null = null;
    switch (m.a) {
      case 'friendList':
        if (!s.guest) this.send(s.ws, { t: 'friends', view: this.friends.view(s.accountId) });
        return;
      case 'friendRequest':
        err = this.friends.request(me, m.name);
        break;
      case 'friendAnswer':
        err = this.friends.answer(me, m.acc, m.yes);
        break;
      case 'friendCancel':
        err = this.friends.cancel(me, m.acc);
        break;
      case 'friendRemove':
        err = this.friends.remove(me, m.acc);
        break;
      case 'friendBlock':
        err = this.friends.block(me, m.name);
        break;
      case 'friendUnblock':
        err = this.friends.unblock(me, m.acc);
        break;
    }
    if (err) this.send(s.ws, { t: 'chat', name: '', text: err });
  }

  /** A whisper: only the online character named `to` (and the sender, as an echo) sees it. */
  private whisper(s: Session, to: unknown, text: string, links?: ChatLink[]): void {
    if (typeof to !== 'string' || !to.trim() || to.length > FRIEND_NAME_MAX) return;
    const name = to.trim().toLowerCase();
    // An invisible admin can't be found (src/shared/adminMode.ts), except by its own account.
    const o = [...this.sessions].find((x) => x.player.name.toLowerCase() === name && (!x.adm.invis || x.accountId === s.accountId));
    const tell = (t: string) => this.send(s.ws, { t: 'chat', name: '', text: t });
    // An online bot: the sender sees their line as always; nobody answers (docs/systems/bots.md).
    const bot = o ? undefined : this.bots.byName(name);
    if (bot) {
      this.send(s.ws, { t: 'chat', name: s.player.name, text, ch: 'whisper', to: bot.name, links });
      this.logWhisper(s, bot.name, text);
      return;
    }
    if (!o) return tell(`ไม่พบผู้เล่น ${to.trim()} (ต้องออนไลน์อยู่)`);
    if (o === s) return tell('กระซิบหาตัวเองไม่ได้');
    // Neutral on purpose: a blocked player isn't told they are blocked.
    if (this.friends.blocks(o.accountId, s.accountId)) return tell(`ส่งกระซิบถึง ${o.player.name} ไม่ได้`);
    this.send(o.ws, { t: 'chat', name: s.player.name, text, ch: 'whisper', links });
    this.send(s.ws, { t: 'chat', name: s.player.name, text, ch: 'whisper', to: o.player.name, links });
    this.logWhisper(s, o.player.name, text);
  }

  private logWhisper(s: Session, toName: string, text: string): void {
    try {
      this.db.logChat({
        accountId: s.accountId, username: s.guest ? 'Guest' : s.username, charName: s.player.name, zone: s.sim.zone.id,
        text: `[กระซิบ→${toName}] ${text}`,
      });
    } catch (e) {
      console.error('[world] logging chat failed', e);
    }
  }

  // ------------------------------------------------------------ market broker (server/market.ts)

  private onMarket(s: Session, m: { req: number } & MarketCall): void {
    const req = num(m.req);
    const now = performance.now();
    // Searches are limited per account inside Market (token bucket + cache, with a message); this only stops floods.
    if (now - s.lastMarketAt < MARKET_ACT_MS) {
      this.send(s.ws, { t: 'market', req, ok: false });
      return;
    }
    s.lastMarketAt = now;
    let out;
    try {
      out = this.market.handle(s, m);
    } catch (e) {
      console.error('[market]', m.a, 'failed for', s.username, e);
      this.send(s.ws, { t: 'market', req, ok: false, msg: 'ตลาดขัดข้อง ลองใหม่อีกครั้ง' });
      return;
    }
    this.send(s.ws, { t: 'market', req, ...out.reply, now: Date.now() });
    // The market step of the tutorial: a listing that went up (Market.list already saved the character).
    if (m.a === 'mktList' && out.reply.ok && s.sim.tutTask(s.player, 'marketList')) this.save(s);
    if (out.sold) this.tellSeller(out.sold.seller_account, [out.sold]);
    for (const acc of out.boxChanged ?? []) this.sendMarketBox(acc);
  }

  // ------------------------------------------------------------ crystal market (server/crystal-market.ts)

  private onCrystalMarket(s: Session, m: { req?: unknown; call?: unknown }): void {
    const req = num(m.req);
    const now = performance.now();
    const c = (m.call ?? {}) as { op?: unknown; side?: unknown; id?: unknown; qty?: unknown; price?: unknown; gold?: unknown };
    // The open tab asks for the board every few seconds, and a quote is followed by its order as fast as the player
    // confirms: each has its own limit, so neither ever holds an order up.
    const look = c.op === 'view';
    const clock = look ? 'view' : c.op === 'quote' ? 'quote' : 'act';
    if (now - s.crystalAt[clock] < CASH_BUY_MS) return this.send(s.ws, { t: 'cmk', req, ok: false, msg: CMK_FAST_MSG });
    s.crystalAt[clock] = now;
    if (s.preview) return this.send(s.ws, { t: 'cmk', req, ok: false, msg: 'ใช้ตลาดคริสตัลในโหมดพรีวิวไม่ได้' });
    let out;
    try {
      out = this.crystalMarket.handle(s, m.call);
    } catch (e) {
      console.error('[crystal-market] failed for', s.username, e);
      return this.send(s.ws, { t: 'cmk', req, ok: false, msg: 'ตลาดคริสตัลขัดข้อง ลองใหม่อีกครั้ง' });
    }
    this.send(s.ws, { t: 'cmk', req, ...out.reply });
    // A request that went through carries checked values; only those are logged.
    if (out.reply.ok && !look && c.op !== 'quote') {
      console.log(`[crystal-market] ${s.username} (${s.player.name}) ${String(c.op)} ${String(c.side ?? '-')} id=${String(c.id ?? '-')} qty=${String(c.qty ?? '-')} price=${String(c.price ?? '-')} gold=${String(c.gold ?? '-')}`);
    }
    for (const acc of out.crystalsChanged ?? []) this.crystalsChanged(acc);
    for (const acc of out.filled ?? []) this.tellCrystal(acc);
    for (const acc of out.boxChanged ?? []) this.sendCrystalBox(acc);
  }

  /** Tells the account's characters online what matched of its resting orders; offline ones hear on joining. */
  private tellCrystal(accountId: number): void {
    const online = [...this.sessions].filter((o) => o.accountId === accountId && !o.guest);
    if (!online.length) return;
    for (const note of this.crystalMarket.tell(accountId)) for (const o of online) this.send(o.ws, { t: 'marketNote', ...note });
  }

  private crystalOnJoin(s: Session): void {
    try {
      for (const note of this.crystalMarket.tell(s.accountId, true)) this.send(s.ws, { t: 'marketNote', ...note });
      const n = this.crystalMarket.boxCount(s.accountId);
      if (n) this.send(s.ws, { t: 'cmkBox', n });
    } catch (e) {
      console.error('[crystal-market] join notes failed', e);
    }
  }

  private sendCrystalBox(accountId: number): void {
    const online = [...this.sessions].filter((o) => o.accountId === accountId);
    if (!online.length) return;
    const n = this.crystalMarket.boxCount(accountId);
    for (const o of online) this.send(o.ws, { t: 'cmkBox', n });
  }

  /** Orders whose time is up: crystals go back to the account, gold to the claim box; its characters online are told. */
  private expireCrystals(): void {
    try {
      const ended = this.crystalMarket.expire();
      for (const e of ended) {
        if (e.side === 'sell') this.crystalsChanged(e.account);
        else this.sendCrystalBox(e.account);
        const text = e.side === 'sell'
          ? `⌛ คำสั่งขายในตลาดคริสตัลหมดเวลา — คืน ${e.qty.toLocaleString('en-US')} เม็ดเข้าบัญชี`
          : `⌛ คำสั่งซื้อในตลาดคริสตัลหมดเวลา — ทอง ${(e.qty * e.price).toLocaleString('en-US')} G อยู่ในกล่องรับเงิน`;
        for (const o of this.sessions) if (o.accountId === e.account) this.send(o.ws, { t: 'chat', name: '', text });
      }
      if (ended.length) console.log(`[crystal-market] ${ended.length} order(s) expired`);
    } catch (e) {
      console.error('[crystal-market] expiring orders failed', e);
    }
  }

  /** On joining: what sold or expired while away, and how much waits in the claim box. */
  /** Sends the new server-wide cosmetic tuning to everyone online (already saved by the admin API). */
  cosTuningChanged(tuning: CosTuning): void {
    for (const s of this.sessions) this.send(s.ws, { t: 'cosTuning', tuning });
  }

  /** Sends the new server-wide per-facing animation fixes to everyone online (already saved by the admin API). */
  /** Sends the new server-wide card tuning to everyone online (already saved and applied by the admin API). */
  cardTuningChanged(tuning: CardTuning): void {
    // Socketed cards follow the new effects and caps at once (items keep only which card sits where).
    for (const sim of this.allSims()) for (const p of sim.players) p.recompute();
    for (const s of this.sessions) this.send(s.ws, { t: 'cardTuning', tuning });
  }

  animTuningChanged(tuning: AnimTuning): void {
    for (const s of this.sessions) this.send(s.ws, { t: 'animTuning', tuning });
  }

  /** The owner hid / showed cosmetics (already saved by the admin API): used for wearing from now on and sent to everyone online. Nobody's worn piece comes off. */
  cosHiddenChanged(ids: string[]): void {
    this.cosHidden = new Set(ids);
    setBoxHiddenCos(this.cosHidden);
    for (const s of this.sessions) this.send(s.ws, { t: 'cosHidden', ids });
  }

  /** The orb looks changed (already saved and registered by the admin API): everyone online gets the new list. */
  /** The cash shop catalogue may have changed (its settings, or a cosmetic's price / hiding / an orb look): everyone gets it again. */
  cashShopChanged(): void {
    const cat = this.cash.catalog();
    for (const s of this.sessions) this.send(s.ws, { t: 'cash', cat });
  }

  /**
   * A cash shop purchase (server/cashShop.ts checks and does it). Afterwards every character of the account
   * gets the new crystals and counts, and the new cosmetic or the mail notice.
   */
  private cashBuy(s: Session, m: { req?: unknown; id?: unknown; qty?: unknown; price?: unknown }): void {
    const req = num(m.req, -1);
    const now = performance.now();
    if (now - s.lastCashAt < CASH_BUY_MS) return this.send(s.ws, { t: 'cashBuy', req, ok: false, msg: 'กดเร็วเกินไป ลองอีกครั้ง' });
    s.lastCashAt = now;
    // A VIP package comes as item id `vip:<days>` (src/shared/cashShop.ts vipItemId).
    const vip = typeof m.id === 'string' ? /^vip:([0-9]{1,4})$/.exec(m.id) : null;
    const who = { accountId: s.accountId, guest: s.guest, charId: s.charId, charName: s.player.name };
    const r = vip
      ? this.cash.buyVip({ ...who, days: Number(vip[1]), price: m.price })
      : this.cash.buy({ ...who, id: m.id, qty: m.qty, price: m.price });
    this.send(s.ws, { t: 'cashBuy', req, ok: r.ok, msg: r.msg });
    if (!r.ok) return;
    console.log(`[cash] ${s.username} (${s.player.name}) bought ${String(m.id)} ×${String(m.qty)} at ${String(m.price)}`);
    if (r.kind === 'cos') this.cosmeticsChanged(s.accountId);
    if (r.kind === 'vip') this.vipChanged(s.accountId);
    const state = this.cash.state(s.accountId, false);
    for (const o of this.sessions) {
      if (o.accountId !== s.accountId) continue;
      this.send(o.ws, { t: 'cashState', state });
      if (r.kind === 'stone') this.mailNote(o);
    }
  }

  orbItemsChanged(): void {
    const items = [...orbItemsRegistered()];
    for (const s of this.sessions) this.send(s.ws, { t: 'orbItems', items });
  }

  /**
   * Uses the new server-wide game balance (already saved by the admin API) right away: every character in
   * play gets its stats worked out again and its items' tier labels redone (values never change; the
   * snapshot sends the new labels), loot on the ground too, and every browser gets the new numbers.
   * Offline characters, stashes and market listings get their labels when they are next read (upgradeItem).
   * Monsters out on every map, channel and boss room take the new monster multipliers.
   */
  balanceChanged(tuning: BalanceTuning): void {
    applyBalance(tuning);
    applyMaps(this.db); // the "ใช้แมพจาก DB" switch: rooms made from now on follow it

    for (const sim of this.allSims()) {
      for (const p of sim.players) {
        for (const it of Object.values(p.equipment)) upgradeItem(it);
        for (const e of p.bag) upgradeItem(e);
        for (const b of p.buyback) upgradeItem(b?.item);
        for (const e of p.stash.items) upgradeItem(e);
        p.recompute();
        // Auto options the player never picked follow the new defaults at once.
        p.autoSettings = cleanAutoSettings(p.autoSettings);
      }
      for (const l of sim.loots) if (l.kind.type === 'item') upgradeItem(l.kind.item);
      // Monsters already out take the new multipliers at once (same share of HP left).
      for (const m of sim.monsters) m.retune();
    }
    for (const s of this.sessions) this.send(s.ws, { t: 'balance', tuning });
  }

  /** Sends the new server-wide orb look to everyone online (already saved by the admin API). */
  orbLookChanged(look: OrbLook): void {
    for (const s of this.sessions) this.send(s.ws, { t: 'orbLook', look });
  }

  private marketOnJoin(s: Session): void {
    try {
      const note = this.market.awayNote(s.accountId);
      if (note) this.send(s.ws, { t: 'marketNote', ...note });
      const n = this.market.boxCount(s.accountId);
      if (n) this.send(s.ws, { t: 'marketBox', n });
    } catch (e) {
      console.error('[market] join notes failed', e);
    }
  }

  /** Tells every online character of the seller's account about these listings (marked as told); offline sellers hear on joining. */
  private tellSeller(accountId: number, list: Parameters<Market['note']>[0][]): void {
    const online = [...this.sessions].filter((o) => o.accountId === accountId);
    if (!online.length) return;
    for (const r of list) {
      const note: MarketNote = this.market.note(r);
      for (const o of online) this.send(o.ws, { t: 'marketNote', ...note });
    }
    this.market.markNotified(list.map((r) => r.id));
  }

  private sendMarketBox(accountId: number): void {
    const online = [...this.sessions].filter((o) => o.accountId === accountId);
    if (!online.length) return;
    const n = this.market.boxCount(accountId);
    for (const o of online) this.send(o.ws, { t: 'marketBox', n });
  }

  private expireMarket(): void {
    try {
      const ended = this.market.expire();
      const byAccount = new Map<number, typeof ended>();
      for (const r of ended) byAccount.set(r.seller_account, [...(byAccount.get(r.seller_account) ?? []), r]);
      for (const [acc, list] of byAccount) {
        this.tellSeller(acc, list);
        this.sendMarketBox(acc);
      }
      if (ended.length) console.log(`[market] ${ended.length} listing(s) expired`);
    } catch (e) {
      console.error('[market] expiring listings failed', e);
    }
  }

  // ------------------------------------------------------------ bug reports (server/reports.ts)

  private onReport(s: Session, m: { req: number } & ReportCall): void {
    const req = num(m.req);
    let out;
    try {
      out = this.reports.submit({
        accountId: s.accountId, guest: s.guest, username: s.username, charName: s.player.name, ip: s.ip, zone: s.sim.zone.id,
        channel: this.rooms.run(s.sim)?.channel ?? null, x: s.player.x, z: s.player.z, level: s.player.level, rtt: s.lastRtt, fps: s.lastFps,
      }, m.topic, m.text);
    } catch (e) {
      console.error('[reports] failed for', s.username, e);
      this.send(s.ws, { t: 'report', req, ok: false, msg: 'ระบบรายงานขัดข้อง ลองใหม่อีกครั้ง' });
      return;
    }
    const { stored, ...reply } = out;
    this.send(s.ws, { t: 'report', req, ...reply });
    // Only "report a player" ones reach online owners / GMs at once; the rest wait in the admin page.
    if (stored?.topic === 'player') {
      const text = `⚠ ${REPORT_TOPIC_LABEL.player} #${stored.id} จาก ${s.player.name} — ดูที่หน้า /admin แท็บ "รายงาน"`;
      // Staff with the `bots` tool also see which bot names the text mentions (docs/systems/bots.md).
      let bots: string[] | null = null;
      for (const o of this.sessions) {
        const role = o.guest ? null : this.db.adminRole(o.accountId);
        if (!role) continue;
        const tools = this.db.roleFeatures(role);
        if (!tools.includes('reports')) continue;
        if (tools.includes('bots')) bots ??= botNamesIn(cleanReportText(m.text), this.db.botRoster().filter((b) => b.status === 'active').map((b) => b.name));
        this.send(o.ws, { t: 'chat', name: '', text: tools.includes('bots') && bots?.length ? `${text} · บอท: ${bots.join(', ')}` : text });
      }
    }
  }

  // ------------------------------------------------------------ mailbox (server/mail.ts)

  private onMail(s: Session, m: { req: number } & MailCall): void {
    const req = num(m.req);
    const now = performance.now();
    if (now - s.lastMailAt < MARKET_ACT_MS) {
      this.send(s.ws, { t: 'mail', req, ok: false });
      return;
    }
    s.lastMailAt = now;
    try {
      this.send(s.ws, { t: 'mail', req, ...this.mail.handle(s, m) });
    } catch (e) {
      console.error('[mail]', m.a, 'failed for', s.username, e);
      this.send(s.ws, { t: 'mail', req, ok: false, msg: 'กล่องจดหมายขัดข้อง ลองใหม่อีกครั้ง' });
    }
  }

  /** Tells one character its unread count, and how much of it is new (a chat line and a sound). Guests have no mail. */
  private mailNote(s: Session, always = false): void {
    if (s.guest) return;
    try {
      const fresh = this.mail.takeFresh(s);
      if (always || fresh > 0) this.send(s.ws, { t: 'mailNote', unread: this.mail.unread(s), fresh });
    } catch (e) {
      console.error('[mail] notice failed', e);
    }
  }

  /** Whose quests count: a real account in the game (not a guest, not a map preview). */
  private questSession(s: Session): boolean {
    return !s.guest && !s.preview;
  }

  /** From now on this browser gets its account's quests (the game screen is up). */
  private questJoin(s: Session): void {
    if (!this.questSession(s)) return;
    s.questSig = '';
    try {
      this.questSend(s.accountId);
    } catch (e) {
      console.error('[quests] sending failed', e);
    }
  }

  /** Counts something for the account and tells its characters what that finished (rewards are in the mailbox). */
  private questCount(accountId: number, kind: QuestKind, n = 1): void {
    try {
      this.questPaid(accountId, this.quests.count(accountId, kind, n));
    } catch (e) {
      console.error('[quests] counting failed', e);
    }
  }

  private questPaid(accountId: number, notes: string[]): void {
    if (!notes.length) return;
    for (const s of this.sessions) {
      if (s.accountId !== accountId || !this.questSession(s)) continue;
      for (const n of notes) this.send(s.ws, { t: 'chat', name: '', text: `${n} — รางวัลส่งเข้ากล่องจดหมายแล้ว` });
      this.mailNote(s);
    }
  }

  /**
   * Point chests paid and not yet shown (the "what you got" window): sent once a connected character of the account has
   * its game screen up (a message that early in the join would be lost), else kept for the next time.
   */
  private questChests(accountId: number): void {
    const ready = [...this.sessions].filter((s) => s.accountId === accountId && this.questSession(s) && s.questSig !== null && s.awayAt === null);
    if (!ready.length) return;
    const chests = this.quests.takeChests(accountId);
    if (chests) for (const s of ready) this.send(s.ws, { t: 'chestGot', ...chests });
  }

  /** Sends the account's quests to its characters whose copy is out of date. */
  private questSend(accountId: number): void {
    const view = this.quests.view(accountId);
    // The time left runs by itself in the browser: it alone is no reason to send again.
    const sig = JSON.stringify(view, (k, v) => (k === 'left' ? undefined : v));
    for (const s of this.sessions) {
      if (s.accountId !== accountId || s.questSig === null || s.questSig === sig) continue;
      s.questSig = sig;
      this.send(s.ws, { t: 'dquests', view });
    }
  }

  /**
   * Once a second: a second of Auto for each account farming with it while connected (once however many of its
   * characters do; not while away after a drop), payments the owner's changes made due, the day turning, and
   * fresh windows for the browsers.
   */
  private questTick(): void {
    const now = Date.now();
    // Real time since the last run, so a late timer counts fully (but never a long stall).
    const secs = Math.min(5, (now - this.questAt) / 1000);
    this.questAt = now;
    const online = new Set<number>();
    const auto = new Set<number>();
    for (const s of this.sessions) {
      if (!this.questSession(s)) continue;
      online.add(s.accountId);
      if (s.auto && s.awayAt === null && s.player.alive) auto.add(s.accountId);
    }
    for (const id of auto) this.questCount(id, 'auto', secs);
    for (const id of online) {
      try {
        this.questPaid(id, this.quests.settle(id));
        this.questSend(id);
        this.questChests(id);
      } catch (e) {
        console.error('[quests] update failed', e);
      }
    }
    if (now - this.questFlushAt >= QUEST_FLUSH_MS) {
      this.questFlushAt = now;
      try {
        this.db.transaction(() => this.quests.flush());
      } catch (e) {
        // Nothing lost: the counts stay in memory and are written again with their next change.
        console.error('[quests] saving failed', e);
      }
    }
  }

  /**
   * Hands a tutorial step in (src/shared/tutorial.ts): Sim marks it done, then its reward is mailed to this
   * character (bound items) in the same transaction as the save, so it is given exactly once. Guests have
   * no mailbox, so they can't hand a step in (owner 2026-11-14) until they sign up.
   */
  private tutTurnIn(s: Session, step: TutStep): void {
    if (s.guest) {
      this.send(s.ws, { t: 'chat', name: '', text: `${GUEST_MAIL_MSG} — รางวัลภารกิจสอนระบบส่งทางจดหมาย` });
      return;
    }
    const got = s.sim.tutTurnIn(s.player, step);
    if (!got) return;
    const now = Date.now();
    try {
      this.db.transaction(() => {
        if (hasAttach(got.reward)) {
          const last = step === TUT_STEPS[TUT_STEPS.length - 1];
          const id = this.db.mailSendInsert({
            senderId: null, senderName: 'ภารกิจสอนระบบ', target: `${s.player.name} (เควสสอนระบบ ${TUT_STEP_NAME[step]})`,
            title: last ? 'รางวัลจบภารกิจสอนระบบ' : `รางวัลภารกิจสอนระบบ: ${TUT_STEP_NAME[step]}`,
            body: `${describeAttach(got.reward).join('\n')}\nของทุกชิ้นผูกกับตัวละครนี้ (ขาย ฝากคลัง เทรด หรือลงตลาดไม่ได้)`,
            attach: JSON.stringify(got.reward), hasAttach: true, at: now, expiresAt: now + MAIL_MS,
          });
          this.db.mailBoxAdd(id, s.accountId, s.charId);
        }
        this.db.writeCharacterAndStash(s.charId, s.player.toData(), s.accountId, s.player.stash);
        this.db.saveTutorial(s.accountId, s.player.tut);
      });
    } catch (e) {
      got.undo();
      console.error(`[tutorial] handing in ${step} failed for`, s.player.name, e);
      this.send(s.ws, { t: 'chat', name: '', text: 'ส่งภารกิจไม่สำเร็จ ลองใหม่อีกครั้ง' });
      return;
    }
    this.mailNote(s);
  }

  /**
   * Hands in the navigator's quest (src/shared/floorGate.ts): Sim opens the way up, then its reward is mailed to
   * this character (bound) in the same transaction as the save, so it is given exactly once. Guests have no
   * mailbox, so they can't hand it in (owner 2026-11-19) until they sign up.
   */
  private floorTurnIn(s: Session): void {
    if (s.guest) {
      this.send(s.ws, { t: 'chat', name: '', text: `${GUEST_MAIL_MSG} — เควสเปิดทางขึ้นชั้น 2 ส่งรางวัลทางจดหมาย` });
      return;
    }
    const got = s.sim.floorTurnIn(s.player);
    if (!got) return;
    const now = Date.now();
    try {
      this.db.transaction(() => {
        if (hasAttach(got.reward)) {
          const id = this.db.mailSendInsert({
            senderId: null, senderName: 'The Seeker', target: `${s.player.name} (เควสเปิดทางชั้น 2)`,
            title: 'รางวัลเควสเปิดทางขึ้นชั้น 2',
            body: `${describeAttach(got.reward).join('\n')}\nของทุกชิ้นผูกกับตัวละครนี้ (ขาย ฝากคลัง เทรด หรือลงตลาดไม่ได้)`,
            attach: JSON.stringify(got.reward), hasAttach: true, at: now, expiresAt: now + MAIL_MS,
          });
          this.db.mailBoxAdd(id, s.accountId, s.charId);
        }
        this.db.writeCharacterAndStash(s.charId, s.player.toData(), s.accountId, s.player.stash);
      });
    } catch (e) {
      got.undo();
      console.error('[floor2] handing in the quest failed for', s.player.name, e);
      this.send(s.ws, { t: 'chat', name: '', text: 'ส่งภารกิจไม่สำเร็จ ลองใหม่อีกครั้ง' });
      return;
    }
    this.mailNote(s);
    // The first trip is the quest (owner 2026-11-30): once the way is open and the reward mailed, straight up to the harbour.
    s.sim.floorTravel(s.player);
  }

  /** Mail was sent or pulled back: every character online hears about new mail, and with `always` gets its badge refreshed. */
  mailArrived(always = false): void {
    for (const s of this.sessions) this.mailNote(s, always);
  }

  /** The item links of a final message text, looked up in the sender's own things (none when the owner turned links off). */
  private chatLinks(s: Session, text: string, raw: unknown): ChatLink[] | undefined {
    if (raw === undefined || !currentBalance().chatLinks) return undefined;
    const p = s.player;
    const links = buildChatLinks(text, raw, { bag: p.bag, stash: p.stash.items, equipment: p.equipment });
    return links.length ? links : undefined;
  }

  private onChat(s: Session, text: unknown, ch?: unknown, to?: unknown, rawLinks?: unknown): void {
    if (typeof text !== 'string') return;
    const now = performance.now();
    if (now - s.lastChatAt < 600) return;
    const clean = text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, CHAT_MAX);
    if (!clean) return;
    const links = this.chatLinks(s, clean, rawLinks);
    if (ch === 'whisper') {
      s.lastChatAt = now;
      return this.whisper(s, to, clean, links);
    }
    const party = ch === 'party' ? this.parties.of(s.charId) : undefined;
    if (ch === 'party' && !party) return this.partyLine(s.charId, 'คุณไม่ได้อยู่ในปาร์ตี้ — แชทปาร์ตี้ไม่ได้');
    s.lastChatAt = now;
    if (party) {
      for (const m of party.members) {
        const o = m.online ? this.sessionOfChar(m.charId) : undefined;
        if (o) this.send(o.ws, { t: 'chat', name: s.player.name, text: clean, ch: 'party', links });
      }
    } else for (const o of this.sessions) this.send(o.ws, { t: 'chat', name: s.player.name, text: clean, links });
    try {
      this.db.logChat({
        accountId: s.accountId, username: s.guest ? 'Guest' : s.username, charName: s.player.name, zone: s.sim.zone.id,
        text: party ? `[ปาร์ตี้] ${clean}` : clean,
      });
    } catch (e) {
      console.error('[world] logging chat failed', e);
    }
  }

  private broadcastSystem(text: string): void {
    for (const s of this.sessions) this.send(s.ws, { t: 'chat', name: '', text });
  }

  // ------------------------------------------------------------ simulation

  private intentOf = (p: Player): Intent => {
    const s = this.byPlayer.get(p);
    if (!s) return IDLE_INTENT;
    const now = performance.now();
    const fresh = now - s.lastInputAt < INPUT_STALE_MS;
    // The browser's asks: what was cast last tick (or waited too long) is done; the rest are tried again.
    for (const k of p.castSlots) s.asks.delete(k);
    // A stop that didn't start (a dash or a stun that tick) must not let the cast go off later with no stop at all.
    for (const k of s.stopsLast) if (!p.stopSlots.includes(k)) s.asks.delete(k);
    s.stopsLast = s.stopsNew;
    for (const [k, a] of s.asks) if (a.until < now) s.asks.delete(k);
    const asked = [...s.asks.keys()];
    let it: Intent = {
      // Walking to a clicked spot for a hidden tab: the browser's walk keys from before it saw that don't stop it.
      move: fresh && !s.serverWalk ? s.move : null, moveTo: null, aim: s.aim,
      basic: fresh && s.basic, skills: fresh ? [...new Set([...s.skills, ...asked])] : [],
      dash: s.dash, potion: s.potion, pos: s.pendingPos, recall: s.recall,
      ...(s.stopsNew.length ? { stops: s.stopsNew } : {}),
      ...(asked.length ? { stopped: asked.filter((k) => s.asks.get(k)!.stop) } : {}),
    };
    const walkTo = this.serverWalkTo(s, fresh);
    if (walkTo) it.moveTo = walkTo;
    // Auto Play would walk and attack, which cancels the cast at once: using a scroll turns it off (owner).
    if (s.recall && s.auto) {
      s.auto = null;
      s.outbox.push({ t: 'autoOff', to: p.id, msg: 'ปิด Auto Play — กำลังร่ายม้วนคัมภีร์กลับเมือง' });
    }
    const blocked = s.auto ? autoBlocked(s.sim.zone, s.sim.monsters, p) : null;
    if (blocked) {
      s.auto = null;
      s.outbox.push({ t: 'autoOff', to: p.id, msg: blocked });
    }
    p.autoOn = !!s.auto;
    // The pet loots inside the Auto circle while Auto runs (src/shared/sim/petLoot.ts).
    p.autoAnchor = s.auto?.anchorPoint ?? null;
    p.autoTally = s.auto?.tally ?? null;
    // The damage meter lives on the connection (the character is made anew on every map change); off in /admin = not counting.
    p.dmgMeter = s.dm && meterAllowed(currentBalance().dmgMeter, s.dmStaff) ? s.dm : null;
    if (s.auto) s.tally = s.auto.tally;
    // VIP bonuses (src/shared/vip.ts) stop the moment it runs out.
    p.vip = s.vipUntil > Date.now();
    if (s.auto) {
      const sim = s.sim;
      const world: AutoWorld = { player: p, monsters: sim.monsters, loots: sim.loots, time: sim.time, zone: sim.zone };
      it = s.auto.intent(world, { ...it, move: null, pos: null });
      const hint = s.auto.takeHint();
      if (hint) s.outbox.push({ t: 'log', msg: hint, color: AUTO_HINT_COLOR, to: p.id });
      // Out of potions / full bag with the player's option "stop" or "return scroll" (the intent then reads it).
      const stop = s.auto.takeStop();
      if (stop) {
        s.auto = null;
        s.outbox.push({ t: 'autoOff', to: p.id, msg: stop });
      }
    }
    s.dash = false;
    s.skills = [];
    s.stopsNew = [];
    s.potion = null;
    s.recall = false;
    s.pendingPos = null;
    return it;
  };

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const travels: { s: Session; zone: string; atCamp?: boolean; spot?: Vec2 }[] = [];
    let simMs = 0;
    const ownNumsOnly = currentBalance().fxLayer.ownNumsOnly;
    for (const sim of this.allSims()) {
      const t0 = performance.now();
      sim.step(dt, this.intentOf);
      simMs += performance.now() - t0;
      // A kill counts once per account, even with two of its characters hitting the monster.
      const counted = new Set<string>();
      // Invisible admins here: what they do (their hits, animations, damage numbers) goes to themselves only.
      const hidIds = this.invisIds(sim);
      for (const ev of sim.drainEvents()) {
        if (ev.t === 'save') {
          const s = this.sessionById(sim, ev.to);
          if (s) s.saveDue ??= now + 2000;
          continue;
        }
        if (ev.t === 'quest') {
          const s = this.sessionById(sim, ev.to);
          if (!s || !this.questSession(s)) continue;
          if (ev.of !== undefined) {
            const key = `${s.accountId}:${ev.kind}:${ev.of}`;
            if (counted.has(key)) continue;
            counted.add(key);
          }
          this.questCount(s.accountId, ev.kind);
          continue;
        }
        if (ev.t === 'cardMail') {
          const s = this.sessionById(sim, ev.to);
          if (s) this.mailCard(s, ev.card);
          continue;
        }
        if (ev.t === 'announce') {
          // A banner (an enhancement at forge bannerFrom or higher) also writes its own chat line on each screen.
          if (ev.banner) for (const o of this.sessions) this.send(o.ws, { t: 'announce', text: ev.text, from: '', direct: false, box: true, head: ev.banner });
          else this.broadcastSystem(ev.text);
          continue;
        }
        if (ev.t === 'stash') continue; // saved by onAction; the snapshot carries the new stash
        if (ev.t === 'travel') {
          const s = this.sessionById(sim, ev.to);
          if (s) travels.push({ s, zone: ev.zone, atCamp: ev.atCamp, spot: ev.spot });
          continue;
        }
        if (ev.t === 'revived' || ev.t === 'warped') {
          const s = this.sessionById(sim, ev.id);
          if (s) s.epoch++;
        }
        // Power data (src/shared/powerStats.ts): a death on a farm map, by the player's Power band there. Still sent on below.
        if (ev.t === 'died') {
          const s = this.sessionById(sim, ev.id);
          if (s && !s.preview) this.powerFarm(s, 0, 1);
        }
        const at = eventPos(ev, sim);
        const to = 'to' in ev ? ev.to : undefined;
        // "Only your own damage numbers" (/admin, effects card): others' hits aren't sent at all.
        const own = ev.t === 'text' && ev.by !== undefined && ownNumsOnly ? ev.by : undefined;
        const actor = hidIds.size ? eventActor(ev) : undefined;
        const only = actor !== undefined && hidIds.has(actor) ? actor : undefined;
        for (const s of this.sessions) {
          if (s.sim !== sim) continue;
          if (to !== undefined && to !== s.player.id) continue;
          if (only !== undefined && only !== s.player.id) continue;
          if (own !== undefined && own !== s.player.id) continue;
          if (at && Math.hypot(at.x - s.player.x, at.z - s.player.z) > INTEREST_RADIUS + 6) continue;
          s.outbox.push(ev);
        }
      }
    }
    const tEvents = performance.now();
    this.perf.part('sim', simMs);
    this.perf.part('events', tEvents - now - simMs);
    for (const t of travels) this.travel(t.s, t.zone, t.atCamp, t.spot);
    // Fighting (a hit taken, an attack or a skill) holds off a channel switch for CH_SWITCH_CALM seconds.
    const t = Date.now();
    for (const s of this.sessions) s.fight.seen(Math.max(s.player.lastHurt, s.player.lastAttack), t);
    if (this.tickN % TICK_HZ === 0) {
      for (const c of this.channels.sweep()) console.log(`[channels] ${c.zone.name} CH ${c.ch} closed (empty)`);
    }

    this.perf.part('bots', this.bots.frame(dt));

    const tSnap = performance.now();
    if (++this.tickN % Math.round(TICK_HZ / SNAPSHOT_HZ) === 0) {
      // Each player's / monster's look bundle is worked out once per round, not once per viewer.
      const looks: Looks = new Map();
      for (const s of this.sessions) {
        // Away (connection dropped, Auto farming on): nobody to send to; what it would be told is dropped.
        if (s.awayAt !== null) s.outbox = [];
        else this.sendSnapshot(s, looks);
      }
    }
    const tSave = performance.now();
    for (const s of this.sessions) {
      if (s.saveDue !== null && now >= s.saveDue) this.save(s);
    }
    const end = performance.now();
    this.perf.part('snap', tSave - tSnap);
    this.perf.part('save', end - tSave);
    this.perf.tick(end - now);
  }

  /** Player ids are per zone, so look them up within one Sim. */
  private sessionById(sim: Sim, id: number): Session | undefined {
    for (const s of this.sessions) if (s.sim === sim && s.player.id === id) return s;
    return undefined;
  }

  /**
   * Moves a session's character into another Sim, keeping HP/MP. A zone id picks the channel
   * (Channels.place: the leader's, the last number, the lowest with room, or a new one); a Sim is that
   * exact channel or boss room. `spot` puts the character there (a channel switch keeps where it stood).
   */
  private travel(s: Session, to: string | Sim, atCamp = false, spot?: Vec2): void {
    if (s.preview) return; // a map preview stays in its own room (the portals do nothing)
    // A minigame map: not a channel of it, a run of its own for the group.
    const wz = typeof to === 'string' ? ZONES[to] : undefined;
    if (wz?.waves) return this.enterWaves(s, wz);
    const dest = typeof to === 'string' ? this.channels.place(to, { leader: this.leaderSim(s), prefer: s.lastCh })?.sim : to;
    if (!dest || dest === s.sim || !this.sessions.has(s)) return;
    this.trades.cancelChar(s.charId, `${s.player.name} เปลี่ยนแมพ`);
    const old = s.player;
    const from = s.sim;
    // A hit taken this very tick still counts after the move.
    s.fight.seen(Math.max(old.lastHurt, old.lastAttack), Date.now());
    from.removePlayer(old);
    this.byPlayer.delete(old);
    this.bots.entering(dest);
    const p = dest.addPlayer(old.toData(), atCamp ? undefined : from.zone.id);
    if (spot) {
      p.x = spot.x;
      p.z = spot.z;
      p.face(old.faceX, old.faceZ);
    }
    // The account's card album first: its bonus is part of the max HP / MP the old values are clamped to.
    p.album = old.album;
    p.recompute();
    p.hp = Math.min(old.hp, p.maxHp);
    p.mp = Math.min(old.mp, p.stats.maxMp);
    p.cd = { ...old.cd };
    p.charges = { ...old.charges };
    p.potCd = old.potCd;
    p.restCd = old.restCd;
    // Shrine buffs and cooldowns are countdowns: they go along (a portal or a channel switch does not reset a shrine).
    carryShrines(old, p);
    p.stash = old.stash;
    // The account's tutorial (shared object, like the stash). Left out before 2026-11-18: every map change
    // reset it to nothing done and the save below wrote that, so the steps (and their gold) could be taken again.
    p.tut = old.tut;
    p.partyId = old.partyId;
    // Still riding after a portal or a channel switch; Sim.tickMount throws them off in a boss room.
    if (old.mounted) {
      p.mounted = true;
      p.mountedAt = dest.time;
    }
    s.sim = dest;
    s.player = p;
    this.byPlayer.set(p, s);
    // Admin mode lives on the Player, which is new here.
    this.applyAdminMode(s);
    const chan = this.channels.of(dest);
    if (chan && hasChannels(chan.zone)) s.lastCh = chan.ch;
    // The new Player starts with no fighting on record; the wall-clock fightAt carries over.
    s.fight.moved(Math.max(p.lastHurt, p.lastAttack));
    s.move = null;
    s.basic = false;
    s.skills = [];
    s.asks.clear();
    s.stopsNew = [];
    s.stopsLast = [];
    // The browser turns Auto off when the zone changes; match it.
    s.auto = null;
    s.pendingPos = null;
    s.lastPosAt = performance.now();
    s.epoch++;
    s.lastInv = '';
    s.lastChests = '';
    s.lastStash = '';
    s.lastTut = '';
    // The browser starts the new zone with empty lists: everything goes again.
    forgetSent(s);
    // Waking up in town after dying in a zone: the old zone's `revived` and its EXP-loss line must
    // still reach the browser (it closes the death screen), so they move along under the new id.
    s.outbox = s.outbox.flatMap((ev): SimEvent[] => {
      if (ev.t === 'revived' && ev.id === old.id) return [{ ...ev, id: p.id }];
      if (ev.t === 'log' && ev.to === old.id) return [{ ...ev, to: p.id }];
      return [];
    });
    this.send(s.ws, { t: 'zone', zone: dest.zone.id, ch: this.chOf(s), map: dest.terrain.mapRev, you: p.id, x: r2(p.x), z: r2(p.z) });
    this.save(s);
    console.log(`[world] ${s.username} → ${dest.zone.name}${chan && hasChannels(chan.zone) ? ` CH ${chan.ch}` : ''}`);
  }

  private sendSnapshot(s: Session, looks: Looks): void {
    // A player whose download is slower than our snapshots would otherwise get an ever longer queue:
    // everything (pongs, chat) waits behind old positions and the delay only grows. Skip snapshots
    // instead; nothing is lost, since the next one carries the full state and keeps the events,
    // inventory and stash changes that were not sent (they are only marked sent below).
    // Behind = our own send buffer is full, or (through the tunnel, which buffers on its own) the
    // client has not answered our last pong in time; then send one snapshot a second until it does.
    const now = performance.now();
    const late = s.pongAt !== null && now - s.pongAt > PONG_LATE_MS;
    if (s.ws.bufferedAmount > (s.deflate ? SNAP_BACKLOG_DEFLATE_BYTES : SNAP_BACKLOG_BYTES) || (late && now - s.slowSnapAt < SLOW_SNAP_MS)) {
      s.skipped++;
      this.perf.skipped++;
      return;
    }
    if (late) s.slowSnapAt = now;
    const p = s.player;
    const near = (o: { x: number; z: number }) => Math.hypot(o.x - p.x, o.z - p.z) <= INTEREST_RADIUS;
    const inv = JSON.stringify([p.equipment, p.bag, p.buyback, p.bagSlots]);
    const me: PrivateSnap = {
      hp: r2(p.hp), mp: r2(p.mp), exp: p.exp, level: p.level, gold: p.gold,
      cd: p.cd, ...(Object.keys(p.charges).length ? { ch: p.charges } : {}), potCd: r2(p.potCd), restCd: r2(Math.max(0, p.restCd)), castT: p.castT > 0 ? r2(p.castT) : undefined,
      ...(p.chestT > 0 ? { chestT: [r2(p.chestT), r2(p.chestTotal)] as [number, number] } : {}),
      ...shrineField(p, s.sim.zone.id),
      ...(Object.keys(p.buffs).length ? { buffs: roundBuffs(p.buffs) } : {}),
      ...skillBuffField(p, s.sim.time),
      // Slowed (the Bog Witch's poison): the browser walks slower too, or its moves would be refused.
      ...(p.shield > 0 && s.sim.time < p.shieldUntil ? { shield: Math.ceil(p.shield) } : {}),
      ...(p.slowT > 0 && p.slowAmt > 0 ? { slow: p.slowAmt } : {}),
      serverMoves: serverMoves(p) || !!s.auto || s.serverWalk, epoch: s.epoch, ack: s.lastSeq, buybackLeft: Math.round(p.buybackLeft),
    };
    // Fields that hardly ever change: with delta on, only when they differ from what this browser last got.
    const delta = this.snapDelta && s.delta;
    if (!delta) forgetSent(s);
    const st = this.deltaStats;
    const summaryTally = currentBalance().auto.summary ? s.auto?.tally ?? s.tally ?? null : null;
    const statics: Pick<PrivateSnap, StaticMeKey> = {
      potSel: p.potSel, lootFilter: p.lootFilter, autoSettings: p.autoSettings, stats: p.stats, buffBonus: p.buffBonus, skills: p.skillBook,
      bossKills: p.bossKills, unlocks: p.unlocks, quests: p.quests, gearQuests: p.gearQuests, gearDone: p.gearDone,
      // The "while you were away" summary's numbers (owner 2026-11-27): only while Auto runs and the switch is on.
      // The gear list is left out (it goes apart as `ag` below, only when it changes), so a gold pickup stays small.
      at: summaryTally ? { ...summaryTally, gear: undefined } : undefined,
    };
    for (const k of STATIC_ME) {
      if (!delta) {
        (me as unknown as Record<string, unknown>)[k] = statics[k];
        continue;
      }
      const json = JSON.stringify(statics[k]) ?? '';
      if (s.lastMe.get(k) === json) st.savedBytes += k.length + 4 + json.length;
      else {
        s.lastMe.set(k, json);
        (me as unknown as Record<string, unknown>)[k] = statics[k];
        st.meResends++;
      }
    }
    const nextP = new Map<number, string>();
    const nextM = new Map<number, string>();
    /** The look bundle when this browser needs it (new in view, or changed), nothing otherwise. */
    const withLook = <T extends object>(seen: Map<number, string>, next: Map<number, string>, id: number, look: Look): Partial<T> => {
      if (!delta) return look.look as T;
      next.set(id, look.json);
      if (seen.get(id) === look.json) {
        st.savedBytes += look.json.length;
        return {};
      }
      st.lookResends++;
      return look.look as T;
    };
    if (inv !== s.lastInv) {
      s.lastInv = inv;
      me.inv = { equipment: p.equipment, bag: p.bag, buyback: p.buyback, bagSlots: p.bagSlots };
    }
    const stash = JSON.stringify(p.stash);
    const owned = s.cosOwned.join(',');
    if (owned !== s.lastCosOwned) {
      s.lastCosOwned = owned;
      me.cosOwned = s.cosOwned;
    }
    if (stash !== s.lastStash) {
      s.lastStash = stash;
      me.stash = p.stash;
    }
    // The damage meter (docs/systems/dmg-meter.md): only to its owner, only while the window is open and it changed.
    const dmCfg = currentBalance().dmgMeter;
    if (s.dm && s.dmOpen && s.dm.rev !== s.dmRev && now - s.dmAt >= dmCfg.sendSec * 1000) {
      if (meterAllowed(dmCfg, s.dmStaff)) {
        me.dm = s.dm.snap();
        s.dmRev = s.dm.rev;
        s.dmAt = now;
      } else s.dmOpen = false;
    }
    // The away summary's gear pictures (owner 2026-11-28): only when a piece was picked up or a new Auto run began.
    const ag = summaryTally ? `${summaryTally.id}:${summaryTally.gearN ?? 0}` : '';
    if (ag !== s.lastAg) {
      s.lastAg = ag;
      if (summaryTally) me.ag = summaryTally.gear ?? [];
    }
    const album = p.album.join(',');
    if (album !== s.lastAlbum) {
      s.lastAlbum = album;
      me.album = [...p.album];
    }
    const tut = JSON.stringify(p.tut);
    if (tut !== s.lastTut) {
      s.lastTut = tut;
      me.tut = p.tut;
    }
    const sim = s.sim;
    // Invisible admins (src/shared/adminMode.ts): not drawn, not counted, their shots not sent; an admin still sees itself.
    const hid = this.invisIds(sim, p);
    // Treasure chests near this player that are here now, only when that list changes.
    const shown = sim.chestsShown().filter(near);
    const shownKey = JSON.stringify(shown);
    const bodies = this.bots.bodiesIn(sim);
    const bodySet = new Set(bodies);
    const chests = shownKey === s.lastChests ? undefined : shown;
    s.lastChests = shownKey;
    const msg: SnapshotMsg = {
      t: 'snap',
      time: r2(sim.time),
      // Bots count where they are (docs/systems/bots.md); the staff line on the count only for the `bots` tool.
      here: sim.players.length - hid.size + this.bots.countInSim(sim),
      ...(s.staff ? { online: this.sessions.size } : {}),
      ...(s.staff && s.botTool && this.bots.count ? { sn: `บอท ${this.bots.count}` } : {}),
      me,
      // Bots' bodies go in with the real players, in id order like everyone (nothing in the list tells them apart).
      players: [...sim.players.filter((o) => near(o) && !hid.has(o.id)), ...bodies.filter(near)].sort((a, b) => a.id - b.id).map((o): PlayerSnap => ({
        id: o.id,
        x: r2(o.x), z: r2(o.z), fx: r2(o.faceX), fz: r2(o.faceZ), mv: o.moving,
        alive: o.alive, hp: Math.round(o.hp), dash: o.isDashing ? o.dashKind : 0,
        ...buffField(o, sim.time),
        ...(o.alive && o.guardT > 0 ? { gd: 1 as const } : {}),
        // The pet away fetching a drop: its goal only, the browser walks it there (owner 2026-11-29).
        ...(o.pet.goal ? { pg: [r2(o.pet.goal[0]), r2(o.pet.goal[1])] as [number, number] } : {}),
        ...withLook<PlayerLook>(s.seenP, nextP, o.id, playerLook(o, looks)),
        ...(s.botTool && bodySet.has(o) ? { sn: 'BOT' } : {}),
      })),
      monsters: sim.monsters.filter(near).map((m): MonsterSnap => ({
        id: m.id,
        x: r2(m.x), z: r2(m.z), fx: r2(m.faceX), fz: r2(m.faceZ), mv: m.moving,
        alive: m.alive, deadT: r2(m.deadT), hp: Math.round(m.hp),
        st: m.state, wind: m.windupT > 0, enr: m.enraged, y: r2(m.lift),
        ...(m.fade ? { inv: 1 as const } : {}),
        ...(m.freed ? { fr: 1 as const } : {}),
        ...debuffField(m, sim.time, s.player.id),
        ...(markCode(m, sim.time) ? { el: markCode(m, sim.time) } : {}),
        ...withLook<MonsterLook>(s.seenM, nextM, m.id, monsterLook(m, looks)),
      })),
      projectiles: sim.projectiles.filter((pr) => near(pr) && !('by' in pr && hid.has(pr.by))).map((pr) => ({
        id: pr.id, x: r2(pr.x), z: r2(pr.z),
        vx: r2(Math.cos(pr.o.angle) * pr.o.speed), vz: r2(Math.sin(pr.o.angle) * pr.o.speed),
        color: pr.o.color, size: pr.o.size, art: pr.o.art,
        ...('by' in pr ? { by: pr.by } : {}),
      })),
      ...(!sim.hazards.length ? {} : sim.zone.boss ? (near(sim.zone.boss) ? { hazards: sim.hazards } : {})
        // Field maps: the ground hazards near this player (the Ghost Ship Graveyard's curse rings).
        : { hazards: sim.hazards.filter(near) }),
      room: this.rooms.snap(sim, p),
      waves: this.waveRooms.snap(sim, p),
      ...(chests !== undefined ? { chests } : {}),
      loots: sim.loots.filter(near).map((l) => ({
        id: l.id, x: r2(l.x), z: r2(l.z), fromX: r2(l.fromX), fromZ: r2(l.fromZ), t: r2(l.t),
        kind: l.kind, dropped: l.dropped, owner: l.owner, ownerUntil: r2(l.ownerUntil),
        ...(l.ownerParty !== null ? { party: l.ownerParty } : {}),
        ...(l.forever ? { forever: true } : {}),
      })),
      party: this.partySnap(s),
      events: s.outbox,
    };
    s.outbox = [];
    // Only now, once it really goes out: a skipped snapshot (above) leaves the caches as they were.
    if (delta) {
      s.seenP = nextP;
      s.seenM = nextM;
      st.deltaSnaps++;
    }
    st.snaps++;
    st.sentBytes += this.sendLen(s.ws, msg);
  }

  // ------------------------------------------------------------ snapshot delta (admin page, Server tab)

  /** The switch and its counters since the server started (or since the switch last changed). */
  snapDeltaState(): AdminSnapDelta {
    let delta = 0;
    for (const s of this.sessions) if (s.delta) delta++;
    return { on: this.snapDelta, stats: { ...this.deltaStats }, clients: { delta, full: this.sessions.size - delta } };
  }

  /** Turns snapshot delta on / off for everyone; every browser gets everything again on its next snapshot. */
  setSnapDelta(on: boolean): void {
    this.snapDelta = on;
    this.db.setSetting(SNAP_DELTA_KEY, on ? null : '0');
    for (const s of this.sessions) forgetSent(s);
    this.deltaStats = freshDeltaStats();
  }

  // ------------------------------------------------------------ stopping the server (server/main.ts)

  get closingMode(): ShutdownMode | null {
    return this.closing;
  }

  /** From now on joins are refused; tells everyone the server stops in `seconds`, with the line to show. */
  announceShutdown(mode: ShutdownMode, seconds: number, text: string): void {
    this.closing = mode;
    this.db.markBotsOnline(this.bots.onlineIds());
    for (const s of this.sessions) this.send(s.ws, { t: 'shutdown', mode, seconds, text });
  }

  /** The countdown was cancelled: joins are allowed again and everyone is told. */
  cancelShutdown(mode: ShutdownMode): void {
    this.closing = null;
    this.db.markBotsOnline([]);
    for (const s of this.sessions) this.send(s.ws, { t: 'shutdownCancel', mode });
  }

  /**
   * Saves every character (with its stash, like a normal logout) and closes every connection with a
   * message saying why. Returns how many were online.
   */
  closeAll(mode: ShutdownMode): number {
    this.closing = mode;
    if (this.bots.count) this.db.markBotsOnline(this.bots.onlineIds());
    this.rooms.closeAll();
    const all = [...this.sessions];
    for (const s of all) {
      this.send(s.ws, { t: 'kick', msg: shutdownKick(mode) });
      this.leave(s, 'quit', `server ${mode}${s.awayAt !== null ? ' (was away with Auto)' : ''}`);
      // 1012 = service restart, 1001 = going away.
      s.ws.close(mode === 'restart' ? 1012 : 1001, mode);
    }
    return all.length;
  }

  // ------------------------------------------------------------ admin page (server/admin.ts)

  /** Everyone in the world, with the connection numbers the admin page shows (IP included). */
  adminOnline(): AdminOnline {
    // One line per channel of a map with channels (only those running; free reserved ones have no Sim), one per map otherwise.
    const zones: AdminOnline['zones'] = Object.values(ZONES).flatMap((z) => this.channels.channels(z.id).map((c) => ({
      id: z.id, nameTh: z.nameTh, ...(hasChannels(z) ? { ch: c.ch } : {}), count: this.channels.count(c),
    })));
    // Boss rooms: one line per room (all its channels together), only while someone is in one.
    for (const room of new Set(this.rooms.sims().map((sim) => sim.zone))) {
      zones.push({ id: room.id, nameTh: room.nameTh, count: [...this.sessions].filter((s) => s.sim.zone === room).length });
    }
    const players: AdminOnlineRow[] = [...this.sessions].map((s) => ({
      charId: s.charId, accountId: s.accountId, username: s.guest ? 'Guest' : s.username, guest: s.guest,
      name: s.player.name, classId: s.player.cls.id, level: s.player.level, zone: s.sim.zone.id, ch: this.chOf(s),
      rtt: s.lastRtt === null ? null : Math.round(s.lastRtt),
      fps: s.lastFps === null ? null : Math.round(s.lastFps),
      maxFrame: s.fpsCount ? Math.round(s.maxFrame) : null,
      hidden: s.hidden, ...(s.awayAt !== null ? { away: true } : {}), gpu: s.gpu, ip: s.ip, edge: s.edge, playedMs: Date.now() - s.joinedAt,
    }));
    return { zones, players };
  }

  // ------------------------------------------------------------ boss rooms (server/bossRooms.ts)

  private onRoom(s: Session, m: ActionMsg): void {
    if (!this.sessions.has(s)) return;
    let err: string | null = null;
    if (m.a === 'roomOpen') err = this.rooms.open(s.charId, m.keys, m.quest === true);
    else if (m.a === 'roomAnswer') err = this.rooms.answer(s.charId, m.id, m.yes);
    else if (m.a === 'roomStart') err = this.rooms.start(s.charId);
    else if (m.a === 'roomCancel') err = this.rooms.cancel(s.charId);
    if (err) this.send(s.ws, { t: 'chat', name: '', text: err });
  }

  /** Keys of a summoning that was called off go back: into the bag (online, with room), else by mail. */
  private refundKeys(charId: number, key: Parameters<Player['addStones']>[0], n: number): void {
    const s = this.sessionOfChar(charId);
    if (s && s.player.addStones(key, n)) {
      this.save(s);
      return;
    }
    const name = s?.player.name ?? this.db.adminCharacter(charId)?.name;
    const sent = name && this.mail.send({ id: null, name: 'ระบบ' }, {
      target: { kind: 'char', name },
      title: 'คืนกุญแจห้องบอส',
      body: `การตีบอสถูกยกเลิก กระเป๋าเต็มจึงส่ง${STONE_NAME[key]} ×${n} คืนทางจดหมาย`,
      attach: { gold: 0, items: Array.from({ length: Math.ceil(n / ADMIN_ITEMS_MAX) }, (_, i) => ({ kind: 'stone', stone: key, count: Math.min(ADMIN_ITEMS_MAX, n - i * ADMIN_ITEMS_MAX) })) },
    });
    if (!name || typeof sent === 'string') console.error(`[rooms] could not give back ${n} ${key} to character ${charId}: ${sent ?? 'no such character'}`);
    else {
      if (s) this.send(s.ws, { t: 'chat', name: '', text: `กระเป๋าเต็ม — ส่ง${STONE_NAME[key]} ×${n} คืนทางจดหมาย` });
      this.mailArrived();
    }
  }

  /** A dropped card for a character whose bag was full (Sim.grantCard): sent by system mail. */
  private mailCard(s: Session, card: CardId): void {
    const sent = this.mail.send({ id: null, name: 'ระบบ' }, {
      target: { kind: 'char', name: s.player.name },
      title: 'การ์ดที่ได้จากมอน',
      body: `ช่องประเภทใช้งานเต็มตอนได้${cardName(card)} จึงส่งมาทางจดหมาย`,
      attach: { gold: 0, items: [{ kind: 'stone', stone: card, count: 1 }] },
    });
    if (typeof sent === 'string') {
      // A Guest has no mailbox: the card is lost (it was told its bag was full).
      console.error(`[cards] could not mail ${card} to ${s.player.name}: ${sent}`);
      this.send(s.ws, { t: 'chat', name: '', text: `ส่ง${cardName(card)}ทางจดหมายไม่ได้ (${sent})` });
    } else this.mailArrived();
  }

  /**
   * Card album (src/shared/cardAlbum.ts): Sim takes the card from the bag and adds it to the account's album, then
   * the character and the album row are written in one transaction (a failed write puts it all back). Every
   * character of the account online gets the new bonus. Guests have no album (the account is deleted).
   */
  private albumRegister(s: Session, card: CardId): void {
    if (s.guest) return this.send(s.ws, { t: 'chat', name: '', text: 'Guest ใช้อัลบั้มการ์ดไม่ได้ — สมัครสมาชิกก่อน' });
    if (s.preview) return;
    const p = s.player;
    if (!s.sim.albumRegister(p, card)) return;
    try {
      this.db.transaction(() => {
        this.db.addAlbumCard(s.accountId, card);
        this.db.writeCharacterAndStash(s.charId, p.toData(), s.accountId, p.stash);
      });
    } catch (e) {
      console.error(`[album] registering ${card} failed for`, p.name, e);
      p.album.splice(p.album.indexOf(card), 1);
      p.addStones(card, 1);
      p.recompute();
      this.send(s.ws, { t: 'chat', name: '', text: 'ลงทะเบียนการ์ดไม่สำเร็จ ลองใหม่อีกครั้ง' });
      return;
    }
    for (const o of this.sessions) if (o.accountId === s.accountId && o !== s) o.player.recompute();
  }

  private sessionOfChar(charId: number): Session | undefined {
    for (const s of this.sessions) if (s.charId === charId) return s;
    return undefined;
  }

  /** The live character, if it is in the world: edit this one (the next save would undo a DB edit). */
  livePlayer(charId: number): Player | undefined {
    return this.sessionOfChar(charId)?.player;
  }

  /** Saves an online character right away (after an admin edit) and tells its player in chat. */
  adminChanged(charId: number, msg: string): void {
    const s = this.sessionOfChar(charId);
    if (!s) return;
    this.save(s);
    this.send(s.ws, { t: 'chat', name: '', text: msg });
  }

  /** Saves an online character right away after an admin edit, without telling its player (item edits). */
  adminSaved(charId: number): void {
    const s = this.sessionOfChar(charId);
    if (s) this.save(s);
  }

  /**
   * Saves an account's live stash right away (after an admin edit), through one of its online
   * characters (the stash is saved together with a character). False when nobody on it is online.
   */
  adminStashSaved(accountId: number): boolean {
    const s = [...this.sessions].find((o) => o.accountId === accountId && !o.guest);
    if (!s) return false;
    this.save(s);
    return true;
  }

  /** Ends one character's game (saving it first). Returns false when it isn't online. */
  kickCharacter(charId: number, msg: string): boolean {
    const s = this.sessionOfChar(charId);
    if (!s) return false;
    this.send(s.ws, { t: 'kick', msg });
    this.leave(s, 'quit', `kicked (${msg})`);
    s.ws.close();
    return true;
  }

  // ------------------------------------------------------------ admin mode (src/shared/adminMode.ts, docs/systems/accounts-and-admin.md)

  /** Ids of the invisible admins' characters in `sim`, `viewer` left out (an admin sees itself). */
  private invisIds(sim: Sim, viewer?: Player): Set<number> {
    const ids = new Set<number>();
    for (const o of sim.players) if (o !== viewer && this.invis.has(o)) ids.add(o.id);
    return ids;
  }

  /** Puts the session's admin switches on its character (on joining, after a change and after every map change). */
  private applyAdminMode(s: Session): void {
    const p = s.player;
    p.adminGod = s.adm.god;
    p.adminSpeed = s.adm.speed;
    if (s.adm.invis) this.invis.add(p);
    else this.invis.delete(p);
    if (s.adm.god) for (const m of s.sim.monsters) if (m.target === p) m.dropTarget();
  }

  private savedAdminMode(accountId: number): AdminModeState {
    try {
      return cleanAdminMode(JSON.parse(this.db.getSetting(`adminMode:${accountId}`) ?? 'null'));
    } catch {
      return { ...ADMIN_MODE_OFF };
    }
  }

  /**
   * The admin panel (F10). Owner / GM only: the role is read from the database on every call (a role taken away
   * mid-session turns everything off), and every value from the browser is checked. Each call goes into admin_audit.
   */
  private onAdmin(s: Session, m: { t: 'act'; a: 'admin' } & AdminOp): void {
    const role = s.guest || s.preview ? null : this.db.adminRole(s.accountId);
    if (!isAdminModeRole(role)) {
      if (adminModeOn(s.adm)) {
        s.adm = { ...ADMIN_MODE_OFF };
        this.applyAdminMode(s);
        this.friendsMoved(s.accountId);
      }
      // Nothing remembered for an account without the role (it comes back all off if the role is given again).
      if (!s.guest) this.db.setSetting(`adminMode:${s.accountId}`, null);
      this.send(s.ws, { t: 'admin', st: s.adm, msg: 'ไม่มีสิทธิ์ใช้โหมด admin' });
      console.warn(`[admin] ${s.username} (${s.player.name}) tried admin mode "${String((m as { op?: unknown }).op)}" without the role`);
      return;
    }
    const p = s.player;
    const sim = s.sim;
    const audit = (action: string, details: string) => this.db.audit(s.accountId, s.username, action, p.name, details);
    const reply = (msg?: string) => this.send(s.ws, { t: 'admin', st: s.adm, ...(msg ? { msg } : {}) });
    switch (m.op) {
      case 'set': {
        const before = s.adm;
        const speed = ADMIN_SPEEDS.find((v) => v === m.speed);
        s.adm = {
          god: typeof m.god === 'boolean' ? m.god : before.god,
          invis: typeof m.invis === 'boolean' ? m.invis : before.invis,
          speed: speed ?? before.speed,
        };
        this.applyAdminMode(s);
        this.db.setSetting(`adminMode:${s.accountId}`, adminModeOn(s.adm) ? JSON.stringify(s.adm) : null);
        // Friends see an invisible admin as offline (and back online when it shows again).
        if (before.invis !== s.adm.invis && !s.guest) this.friendsMoved(s.accountId);
        audit('adminMode', `มอนไม่ตี ${s.adm.god ? 'เปิด' : 'ปิด'} · ล่องหน ${s.adm.invis ? 'เปิด' : 'ปิด'} · วิ่ง ×${s.adm.speed}`);
        return reply();
      }
      case 'warp': {
        const zone = typeof m.zone === 'string' ? ZONES[m.zone] : undefined;
        if (!zone || zone.roomOf || zone.waves) return reply('วาร์ปไปแมพนี้ไม่ได้');
        const ch = m.ch === undefined ? undefined : num(m.ch, -1);
        if (ch !== undefined && (!Number.isInteger(ch) || ch < 1 || ch > 99)) return reply('เลข CH ไม่ถูกต้อง');
        const err = this.teleportCharacter(s.charId, zone.id, ch);
        if (err) return reply(err);
        audit('adminWarp', `${zone.id}${ch ? ` CH ${ch}` : ''}`);
        return reply();
      }
      case 'warpPt': {
        const x = num(m.x, NaN);
        const z = num(m.z, NaN);
        if (!p.alive || !sim.adminTeleport(p, x, z)) return reply('วาร์ปไปจุดนั้นไม่ได้');
        s.pendingPos = null;
        s.walkTo = null;
        audit('adminWarp', `${sim.zone.id} (${Math.round(p.x)}, ${Math.round(p.z)})`);
        return reply();
      }
      case 'warpTo': {
        if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > FRIEND_NAME_MAX) return reply('ใส่ชื่อตัวละคร');
        const name = m.name.trim().toLowerCase();
        const o = [...this.sessions].find((x) => x !== s && !x.preview && x.player.name.toLowerCase() === name);
        if (!o) return reply(`ไม่พบ ${m.name.trim()} (ต้องออนไลน์อยู่)`);
        if (o.sim.zone.roomOf || o.sim.zone.waves) return reply(`${o.player.name} อยู่ในห้องบอส/มินิเกม วาร์ปไปไม่ได้`);
        const q = o.player;
        if (o.sim === sim) {
          if (!p.alive || !sim.adminTeleport(p, q.x + 1, q.z)) return reply('วาร์ปไปจุดนั้นไม่ได้');
          s.pendingPos = null;
          s.walkTo = null;
        } else {
          const spot = o.sim.terrain.standSpot(q.x + 1, q.z, p.radius, q) ?? { x: q.x, z: q.z };
          this.travel(s, o.sim, false, spot);
        }
        audit('adminWarp', `ไปหา ${q.name} (${o.sim.zone.id} CH ${this.chOf(o)})`);
        return reply();
      }
      case 'heal':
        sim.adminHeal(p);
        audit('adminHeal', sim.zone.id);
        return reply('ฟื้น HP/MP และคูลดาวน์แล้ว');
      case 'kill': {
        const n = sim.adminKill(p, ADMIN_KILL_RADIUS);
        audit('adminKill', `${sim.zone.id} CH ${this.chOf(s)}: ${n} ตัว`);
        return reply(`ฆ่ามอนรอบตัว ${n} ตัว (ไม่ดรอป ไม่ได้ EXP)`);
      }
      case 'respawn': {
        const n = sim.adminRespawn();
        audit('adminRespawn', `${sim.zone.id} CH ${this.chOf(s)}: ${n} ตัว`);
        return reply(`มอนเกิดใหม่ ${n} ตัว`);
      }
      default:
        return reply();
    }
  }

  /**
   * Moves an online character to a zone's camp: into channel `ch` when given (a GM warp: however full
   * it is), else wherever Channels.place puts it. Returns an error message, or null when it moved.
   */
  teleportCharacter(charId: number, zoneId: string, ch?: number): string | null {
    const s = this.sessionOfChar(charId);
    if (!s) return 'ตัวละครนี้ไม่ได้ออนไลน์';
    if (!this.channels.has(zoneId)) return 'ไม่มีโซนนี้';
    if (ch === undefined) {
      if (s.sim.zone.id === zoneId) return 'อยู่ที่โซนนี้อยู่แล้ว';
      this.travel(s, zoneId, true);
      return null;
    }
    const c = this.channels.ensure(zoneId, ch);
    if (!c) return `โซนนี้ไม่มี CH ${ch} (เลือกได้ CH 1–${CH_RESERVED} หรือห้องที่เปิดอยู่: ${this.channels.channels(zoneId).map((x) => x.ch).join(', ')})`;
    if (c.sim === s.sim) return `อยู่ที่ CH ${ch} อยู่แล้ว`;
    this.travel(s, c.sim, true);
    return null;
  }

  /**
   * A map taken out of the game (hidden or deleted in the map editor): everyone in it goes to the hub's camp at once, then its
   * channels close. Returns how many players were moved. Map previews are private rooms and are left alone.
   */
  closeZone(zoneId: string, why: string): number {
    let n = 0;
    for (const s of [...this.sessions]) {
      if (s.preview || s.sim.zone.id !== zoneId) continue;
      this.travel(s, HUB_ID, true);
      this.send(s.ws, { t: 'chat', name: '', text: why });
      n++;
    }
    this.channels.dropZone(zoneId);
    return n;
  }

  /**
   * Walking into a "รอดมอนเป็นระลอก" map: a party member whose party is already playing it joins that run; otherwise a new run opens
   * for this player and the party members standing on the same map (alive, not away, runs left today). Everyone comes back out by the door.
   */
  private enterWaves(s: Session, zone: ZoneDef): void {
    const tell = (x: Session, text: string): void => this.send(x.ws, { t: 'chat', name: '', text });
    const cfg = currentBalance().waves;
    if (!cfg.on) return tell(s, `มินิเกม "${zone.nameTh}" ปิดอยู่ตอนนี้`);
    if (this.waveRooms.has(s.sim) || this.rooms.sims().includes(s.sim)) return;
    if (this.waveRooms.runsLeft(s.charId) <= 0) return tell(s, `วันนี้เล่น "${zone.nameTh}" ครบ ${cfg.dailyLimit} รอบแล้ว`);
    const party = this.parties.of(s.charId);
    const partyId = party ? party.id : null;
    const join = this.waveRooms.partyRun(zone.id, partyId);
    if (join) {
      this.waveRooms.joined(s.charId, join);
      this.travel(s, join, true);
      tell(s, `เข้าร่วมมินิเกม "${zone.nameTh}" กับปาร์ตี้`);
      return;
    }
    // Server load (owner 2026-11-29): only so many runs at once over the whole server.
    if (this.waveRooms.full()) return tell(s, `ห้องมินิเกมเต็มอยู่ (${cfg.maxRooms} ห้อง) รอสักครู่แล้วเดินเข้าใหม่`);
    const group = [s];
    for (const m of party?.members ?? []) {
      if (m.charId === s.charId) continue;
      const o = this.sessionOfChar(m.charId);
      if (o && o.awayAt === null && o.sim === s.sim && o.player.alive && this.waveRooms.runsLeft(o.charId) > 0) group.push(o);
    }
    const { sim, channel } = this.waveRooms.open(zone, group.map((g) => g.charId), this.waveExit(s, zone.id), partyId);
    for (const g of group) {
      this.travel(g, sim, true);
      tell(g, `เข้าสู่มินิเกม "${zone.nameTh}" (ห้อง ${channel}) — รอดให้ครบ ${cfg.waves} ระลอก!`);
    }
  }

  /** Where a wave run sends its players back: just outside the door they took (off its trigger ring, toward the map's start). */
  private waveExit(s: Session, zoneId: string): WaveExit {
    const zone = s.sim.zone;
    const { x, z } = s.player;
    const door = zone.portals.filter((p) => p.to === zoneId).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    if (!door) return { field: zone.id, x, z };
    const dx = zone.start.x - door.x, dz = zone.start.z - door.z;
    const d = Math.hypot(dx, dz) || 1;
    const k = PORTAL_RANGE + 2.5;
    return { field: zone.id, x: door.x + (dx / d) * k, z: door.z + (dz / d) * k };
  }

  /** The zone and channel an online character is in (for the admin page), or undefined. */
  placeOf(charId: number): { zone: string; ch: number } | undefined {
    const s = this.sessionOfChar(charId);
    return s && { zone: s.sim.zone.id, ch: this.chOf(s) };
  }

  // ------------------------------------------------------------ channels (server/channels.ts)

  /** The channel number a session is in (1 on a map without channels or in a boss room). */
  /** The CH number to remember for the next map (one number for every map, owner 2026-11-22): this Sim's, if its map has channels; else 1. */
  private lastChOf(sim: Sim): number {
    const c = this.channels.of(sim);
    return c && hasChannels(c.zone) ? c.ch : 1;
  }

  private chOf(s: Session): number {
    return this.channels.of(s.sim)?.ch ?? 1;
  }

  /** The party leader's Sim, for a member (not the leader) whose leader is online; else undefined. */
  private leaderSim(s: Session): Sim | undefined {
    const lead = this.parties.of(s.charId)?.members[0];
    if (!lead || lead.charId === s.charId) return undefined;
    return this.sessionOfChar(lead.charId)?.sim;
  }

  /** Seconds this session must still stay out of combat before it may switch channel (0 = now). */
  private calmLeft(s: Session): number {
    return s.fight.calmLeft(Date.now());
  }

  private channelsView(s: Session): ChannelsView {
    return { zone: s.sim.zone.id, ch: this.chOf(s), list: this.channels.list(s.sim.zone.id, (ch) => this.bots.countIn(s.sim.zone.id, ch)), wait: Math.ceil(this.calmLeft(s)) };
  }

  /**
   * The channel window: its list, a switch to channel `ch` of this map, or going to the channel of a
   * friend / party member (`name`, online, on this map). Every value from the client is checked here;
   * the rules (cap, out of combat, alive) are in Channels.switchError.
   */
  private onChannel(s: Session, m: ActionMsg): void {
    // The list (refreshed every 2 s while the window is open) and a switch are throttled apart, so a
    // click right after a refresh isn't dropped.
    const now = performance.now();
    const list = m.a === 'chList';
    if (now - (list ? s.lastChListAt : s.lastChAt) < CH_ACTION_MS) return;
    if (list) s.lastChListAt = now;
    else s.lastChAt = now;
    const here = this.channels.of(s.sim);
    if (list) {
      this.send(s.ws, { t: 'channels', view: this.channelsView(s) });
      return;
    }
    const tell = (text: string) => this.send(s.ws, { t: 'chat', name: '', text });
    let target: Channel | undefined;
    if (m.a === 'chSwitch') {
      if (!Number.isSafeInteger(m.ch)) return;
      target = this.channels.ensure(s.sim.zone.id, m.ch);
    } else if (m.a === 'chJoin') {
      if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > FRIEND_NAME_MAX) return;
      const name = m.name.trim().toLowerCase();
      const o = [...this.sessions].find((x) => x.player.name.toLowerCase() === name);
      const party = this.parties.of(s.charId);
      const mate = !!o && o !== s && (
        (!!party && party.members.some((x) => x.charId === o.charId)) ||
        (!s.guest && !o.guest && this.db.areFriends(s.accountId, o.accountId))
      );
      if (!o || !mate) return tell('ไปห้องเดียวกันได้เฉพาะเพื่อนหรือคนในปาร์ตี้ที่ออนไลน์อยู่');
      if (o.sim.zone.id !== s.sim.zone.id) return tell(`${o.player.name} อยู่คนละแมพกับคุณ`);
      target = this.channels.of(o.sim);
    } else return;
    const cap = target ? this.channels.capFor(target, this.leaderSim(s)) : 0;
    const err = this.channels.switchError(s.player.alive, here, target, cap, this.calmLeft(s));
    if (err || !target) {
      if (target) this.channels.release(target); // a reserved channel opened just to check, nobody went in
      return tell(err ?? 'ไม่มีแชนแนลนี้ในแมพนี้');
    }
    // The browser logs "เดินทางสู่ … · CH n" on the zone message, like any map change.
    this.travel(s, target.sim, false, { x: s.player.x, z: s.player.z });
  }

  // ------------------------------------------------------------ saving

  // ------------------------------------------------------------ cosmetics

  /** Wears an owned cosmetic in its slot, or takes the slot off (`id` null). Everything checked here. */
  private wearCosmetic(s: Session, slot: unknown, id: unknown): void {
    if (!COS_SLOTS.includes(slot as never)) return;
    const p = s.player;
    const key = slot as (typeof COS_SLOTS)[number];
    if (id === null) {
      if (!p.cosmetics[key]) return;
      delete p.cosmetics[key];
    } else {
      const c = cosById(id);
      if (!c || c.slot !== key) return;
      // A skin is for one class only: the character's own class decides, never the client.
      if (c.cls && c.cls !== p.cls.id) {
        this.send(s.ws, { t: 'chat', name: '', text: 'สกินนี้ใช้กับอาชีพอื่น สวมกับตัวละครนี้ไม่ได้' });
        return;
      }
      if (!s.cosOwned.includes(c.id)) {
        this.send(s.ws, { t: 'chat', name: '', text: s.guest ? 'Guest ใช้ Cosmetics ไม่ได้ สมัครสมาชิกเพื่อรับของ' : 'ยังไม่มี Cosmetics ชิ้นนี้' });
        return;
      }
      if (p.cosmetics[key] === c.id) return;
      if (!mayPutOnCos(c.id, p.cosmetics[key], this.cosHidden)) {
        this.send(s.ws, { t: 'chat', name: '', text: 'ชิ้นนี้ปิดไว้ชั่วคราว ยังสวมไม่ได้' });
        return;
      }
      p.cosmetics[key] = c.id;
    }
    // A new mount (or none) means getting on again.
    if (key === 'mount') p.mounted = false;
    this.save(s);
  }

  /** Takes off whatever the session's character wears but the account doesn't own. True if anything came off. */
  private keepToOwned(s: Session): boolean {
    let changed = false;
    for (const slot of COS_SLOTS) {
      const id = s.player.cosmetics[slot];
      if (id && !s.cosOwned.includes(id)) {
        delete s.player.cosmetics[slot];
        if (slot === 'mount') s.player.mounted = false;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * A player asks for a top-up package or cancels their open request (server/topup.ts checks everything).
   * Every character of the account then gets the new state.
   */
  private topupAct(s: Session, m: { a: 'topupNew' | 'topupCancel'; req?: unknown; id?: unknown; crystals?: unknown; bonus?: unknown; baht?: unknown }): void {
    const req = num(m.req, -1);
    const now = performance.now();
    if (now - s.lastTopupAt < TOPUP_ACT_MS) return this.send(s.ws, { t: 'topupRes', req, ok: false, msg: 'กดเร็วเกินไป รอสักครู่' });
    s.lastTopupAt = now;
    const r = m.a === 'topupNew'
      ? this.topup.create({ accountId: s.accountId, guest: s.guest, username: s.username, charName: s.player.name, packages: this.cash.cfg().packages, crystals: m.crystals, bonus: m.bonus, baht: m.baht })
      : s.guest ? { ok: false, msg: 'ไม่พบคำขอนี้' } : this.topup.cancel(s.accountId, m.id, s.username);
    this.send(s.ws, { t: 'topupRes', req, ok: r.ok, msg: r.msg });
    if (!r.ok) return;
    console.log(`[topup] ${s.username} (${s.player.name}) ${m.a === 'topupNew' ? `asked for ${String(m.baht)} baht` : `cancelled #${String(m.id)}`}`);
    this.topupChanged(s.accountId);
  }

  /**
   * A player types a redeem code (server/redeem.ts checks and gives everything). Afterwards every character
   * of the account gets the new crystals and the mail notice.
   */
  private redeemAct(s: Session, m: { req?: unknown; code?: unknown }): void {
    const req = num(m.req, -1);
    const now = performance.now();
    if (now - s.lastRedeemAt < REDEEM_ACT_MS) return this.send(s.ws, { t: 'redeemRes', req, ok: false, msg: 'กดเร็วเกินไป รอสักครู่' });
    s.lastRedeemAt = now;
    const r = this.redeem.use({ accountId: s.accountId, guest: s.guest, charId: s.charId, charName: s.player.name, username: s.username, level: s.player.level, ip: s.ip }, m.code);
    this.send(s.ws, { t: 'redeemRes', req, ok: r.ok, msg: r.msg });
    if (!r.ok) return;
    console.log(`[redeem] ${s.username} (${s.player.name}) used a code: +${r.crystals} crystals${r.mailed ? ' + mail' : ''}`);
    if (r.crystals) this.crystalsChanged(s.accountId);
    if (r.mailed) this.mailArrived();
  }

  /** The owner switched redeem codes on / off: everyone's button and settings row follow. */
  redeemSwitched(): void {
    const on = this.redeem.cfg().on;
    for (const s of this.sessions) this.send(s.ws, { t: 'redeemOn', on });
  }

  /** The account's top-up requests changed: its characters get the new state (and `note`, if any, in chat). */
  topupChanged(accountId: number, note?: string): void {
    const v = this.topup.view(accountId, false);
    for (const s of this.sessions) {
      if (s.accountId !== accountId || s.guest) continue;
      this.send(s.ws, { t: 'topup', v });
      if (note) this.send(s.ws, { t: 'chat', name: '', text: note });
    }
  }

  /** What the "มีอะไรใหม่" window shows (src/shared/news.ts): the switches and the newest visible notes. */
  newsView(): NewsView {
    return { ...this.db.newsSwitches(), notes: this.db.newsVisible() };
  }

  private newsSeenRev: string | null = null;

  /**
   * Tells everyone online when the notes or their switches changed since the last look (also when another process wrote the DB:
   * tools/add-news.ts at /ship). Called every few seconds by main.ts and straight after an /admin change.
   */
  newsPoll(): void {
    const rev = this.db.newsRev();
    // First look: take the current value (players joining get the notes with their own message).
    if (this.newsSeenRev === null) this.newsSeenRev = rev;
    if (rev === this.newsSeenRev) return;
    this.newsSeenRev = rev;
    const v = this.newsView();
    for (const s of this.sessions) if (!s.preview) this.send(s.ws, { t: 'news', v });
  }

  /** The top-up settings changed in /admin: everyone gets their state again. */
  /**
   * Buys the next slots of a bag tab with the account's crystals (bagTabs.ts nextExpand, off until /admin opens it):
   * the crystals and the bigger bag are written in one transaction (UPDATE … WHERE crystals >= cost, like cashBuy).
   */
  private bagExpandCrystal(s: Session, tab: BagTab, price: number): void {
    const p = s.player;
    const say = (text: string) => this.send(s.ws, { t: 'chat', name: '', text });
    const now = performance.now();
    if (now - s.lastCashAt < CASH_BUY_MS) return say('กดเร็วเกินไป ลองอีกครั้ง');
    s.lastCashAt = now;
    if (s.guest || s.preview) return say('Guest ใช้คริสตัลมิติไม่ได้');
    const cfg = currentBalance().bagExpand;
    const next = nextExpand(cfg, p.bagSlots, tab);
    if (typeof next === 'string') return say(next);
    if (!cfg.crystal) return say('ขยายช่องด้วยคริสตัลมิติไม่ได้ตอนนี้');
    if (next.crystal !== price) return say('ราคาเปลี่ยนแล้ว ลองอีกครั้ง');
    let paid = false;
    try {
      this.db.transaction(() => {
        if (!this.db.crystalsSpend(s.accountId, next.crystal)) return;
        p.growTab(tab, next.add);
        paid = true;
        this.db.writeCharacterAndStash(s.charId, p.toData(), s.accountId, p.stash);
      });
    } catch (e) {
      // Nothing was written: take the new (still empty) slots away again.
      if (paid) {
        if (tab === 'gear') p.bag.splice(p.bagSlots.gear - next.add, next.add);
        else p.bag.splice(p.bag.length - next.add, next.add);
        p.bagSlots[tab] -= next.add;
      }
      console.error('[bag] crystal expand failed', e);
      return say('ขยายช่องไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
    if (!paid) return say(`คริสตัลมิติไม่พอ — ต้องใช้ ${next.crystal.toLocaleString()}`);
    console.log(`[bag] ${s.username} (${p.name}) ${tab} +${next.add} for ${next.crystal} crystals`);
    say(`ขยาย${TAB_NAME[tab]}เป็น ${p.bagSlots[tab]} ช่อง (${next.crystal.toLocaleString()} คริสตัลมิติ)`);
    s.sim.inventoryChanged(p);
    this.crystalsChanged(s.accountId);
  }

  topupAll(): void {
    for (const s of this.sessions) this.send(s.ws, { t: 'topup', v: this.topup.view(s.accountId, s.guest) });
  }

  /** An admin gave or took crystals: every online character of the account gets the new total. */
  /** The account's VIP was bought, granted or removed: every online character of it gets the new end time (the bonuses follow it each tick). */
  vipChanged(accountId: number): void {
    const until = this.db.vipUntil(accountId);
    for (const s of this.sessions) if (s.accountId === accountId && !s.guest) s.vipUntil = until;
    this.crystalsChanged(accountId);
  }

  crystalsChanged(accountId: number): void {
    const state = this.cash.state(accountId, false);
    for (const s of this.sessions) if (s.accountId === accountId && !s.guest) this.send(s.ws, { t: 'cashState', state });
  }

  /** An admin gave or took back a cosmetic: every online character of the account gets the new list (and loses what was taken). */
  cosmeticsChanged(accountId: number): void {
    for (const s of this.sessions) {
      if (s.accountId !== accountId || s.guest) continue;
      s.cosOwned = this.db.cosmeticsOwned(accountId);
      if (this.keepToOwned(s)) this.save(s);
    }
  }

  private save(s: Session): void {
    s.saveDue = null;
    if (s.preview) return; // a copy of the character: never written back
    try {
      // The account's tutorial goes with the character, so a step's gold and the step taken never come apart.
      this.db.transaction(() => {
        if (s.guest) {
          this.db.saveCharacter(s.charId, s.player.toData());
        } else {
          // Together with the stash, so an item never ends up in both or neither.
          this.db.writeCharacterAndStash(s.charId, s.player.toData(), s.accountId, s.player.stash);
        }
        this.db.saveTutorial(s.accountId, s.player.tut);
      });
      this.db.touchOnline(s.accountId);
    } catch (e) {
      console.error(`[world] saving ${s.player.name} failed`, e);
    }
  }

  /**
   * Saves everyone in one database transaction: one commit (one wait for the disk) instead of one
   * per character, which froze the game for ~0.8 ms per player every AUTOSAVE_MS. Each character is
   * still its own savepoint inside (Db.transaction), so one failing save does not undo the others.
   */
  saveAll(): void {
    const t0 = performance.now();
    try {
      this.db.transaction(() => {
        for (const s of this.sessions) this.save(s);
        this.quests.flush();
      });
    } catch (e) {
      // The commit itself failed: nothing was written; the next autosave (or a logout) tries again.
      console.error('[world] autosave failed', e);
    }
    this.perf.autosave(performance.now() - t0);
  }
}

/** A player's cosmetics for the snapshot (left out when none). */
/** The settings row of the snapshot delta switch: '0' = off, missing = on (the default). */
const SNAP_DELTA_KEY = 'snap_delta';
/** Close code for direct connections when the direct switch goes off: a plain drop, the browser reconnects (through the tunnel). */
const WS_CLOSE_DIRECT_OFF = 4100;
/** How long the last Auto tally of a character that left the world is kept for the away summary. */
const TALLY_KEEP_MS = 6 * 3600_000;
/** PrivateSnap fields that hardly ever change: sent only when they did (snapshot delta). */
type StaticMeKey = 'potSel' | 'lootFilter' | 'autoSettings' | 'stats' | 'buffBonus' | 'skills' | 'bossKills' | 'unlocks' | 'quests' | 'gearQuests' | 'gearDone' | 'at';
const STATIC_ME: readonly StaticMeKey[] = ['potSel', 'lootFilter', 'autoSettings', 'stats', 'buffBonus', 'skills', 'bossKills', 'unlocks', 'quests', 'gearQuests', 'gearDone', 'at'];
type PlayerLook = Pick<PlayerSnap, 'name' | 'cls' | 'lv' | 'maxHp' | 'aura' | 'orbs' | 'cos' | 'mnt' | 'toad' | 'psv' | 'wpn' | 'arm'>;
type MonsterLook = Pick<MonsterSnap, 'def' | 'lv' | 'mhp'>;

/** A monster's debuffs for the snapshot, as this viewer sees them (nothing when it has none). */
function debuffField(m: Monster, now: number, viewer: number): { db?: number; ds?: string } {
  const db = debuffMask(m, now, viewer);
  return db ? (m.debuffSkill ? { db, ds: m.debuffSkill } : { db }) : {};
}
/** A player's running skill buffs for the snapshot (nothing when none). */
function buffField(p: Player, now: number): { bf?: number; bs?: string } {
  const bf = p.alive ? buffMask(p, now) : 0;
  return bf ? (p.buffSkill ? { bf, bs: p.buffSkill } : { bf }) : {};
}
/** How long a logged-out character's shrine cooldowns are remembered (the longest cooldown /admin allows). */
const SHRINE_MEMO_MS = 86_400_000;
type ShrineMemo = { cd: Player['shrineCd']; buffs: Player['shrineBuffs']; at: number };
/** Copies the shrine countdowns to the character's next Player (a map or channel change). */
function carryShrines(from: Player, to: Player): void {
  to.shrineCd = { ...from.shrineCd };
  to.shrineBuffs = structuredClone(from.shrineBuffs);
  if (Object.keys(to.shrineBuffs).length) to.recompute();
}
/** Puts remembered shrine countdowns back, `gone` seconds shorter. */
function restoreShrines(p: Player, m: ShrineMemo, gone: number): void {
  for (const [k, v] of Object.entries(m.cd)) if (v - gone > 0) p.shrineCd[k] = v - gone;
  for (const [k, b] of Object.entries(m.buffs) as [keyof Player['shrineBuffs'], { left: number; total: number; pct: number }][]) {
    if (b.left - gone > 0) p.shrineBuffs[k] = { ...b, left: b.left - gone };
  }
  if (Object.keys(p.shrineBuffs).length) p.recompute();
}
/** Our shrine buffs and this map's shrine cooldowns, for the private part of the snapshot (nothing when none). */
function shrineField(p: Player, zoneId: string): { shr?: ShrineSnap } {
  const b = (Object.entries(p.shrineBuffs) as [ShrineBuff, { left: number; total: number; pct: number }][]).map(([k, v]): [ShrineBuff, number, number, number] => [k, r2(v.left), r2(v.total), v.pct]);
  const pre = `${zoneId}:`;
  const cd: Record<string, number> = {};
  for (const [k, v] of Object.entries(p.shrineCd)) if (k.startsWith(pre)) cd[k.slice(pre.length)] = Math.ceil(v);
  const has = Object.keys(cd).length > 0;
  return b.length || has ? { shr: { ...(b.length ? { b } : {}), ...(has ? { cd } : {}) } } : {};
}
/** Our own skill buffs running, for the private part of the snapshot (nothing when none). */
function skillBuffField(p: Player, now: number): { sb?: [string, number, number][] } {
  const sb = p.alive ? runningSkillBuffs(p, now) : [];
  return sb.length ? { sb } : {};
}
/** A look bundle and its JSON (what the per-browser caches compare). */
interface Look { look: PlayerLook | MonsterLook; json: string }
type Looks = Map<Player | Monster, Look>;

const freshDeltaStats = (): SnapDeltaStats => ({ since: Date.now(), snaps: 0, deltaSnaps: 0, sentBytes: 0, savedBytes: 0, meResends: 0, lookResends: 0 });

/** Forgets what a browser was sent, so its next snapshot carries everything. */
function forgetSent(s: Session): void {
  s.lastMe.clear();
  s.seenP.clear();
  s.seenM.clear();
}

/** A player's look bundle: name, class, level, max HP, aura, orbs, cosmetics, riding, toad, worn passive, weapon and armour kinds. */
function playerLook(o: Player, looks: Looks): Look {
  let l = looks.get(o);
  if (!l) {
    const look: PlayerLook = {
      name: o.name, cls: o.cls.id, lv: o.level, maxHp: Math.round(o.maxHp),
      ...(o.aura ? { aura: o.aura } : {}),
      ...(o.toadT > 0 ? { toad: 1 as const } : {}),
      // The worn passive: everyone sees its aura (owner 2026-11-15).
      ...(o.skillBook.worn.passive ? { psv: o.skillBook.worn.passive } : {}),
      // Worked out by Player.recompute from the server's own copy of the gear (orbCodes clamps the levels).
      ...(o.orbs.length ? { orbs: o.orbs as number[] } : {}),
      ...cosSnap(o),
      // The worn weapon and armour kinds: the papercraft sword rig draws the matching pieces (owner 2026-11-16).
      ...(o.equipment.weapon ? { wpn: o.equipment.weapon.baseId } : {}),
      ...(o.equipment.armor ? { arm: o.equipment.armor.baseId } : {}),
    };
    l = { look, json: JSON.stringify(look) };
    looks.set(o, l);
  }
  return l;
}

/** A monster's look bundle: kind, level, max HP. */
function monsterLook(m: Monster, looks: Looks): Look {
  let l = looks.get(m);
  if (!l) {
    const look: MonsterLook = { def: m.def.id, lv: m.level, mhp: m.maxHp };
    l = { look, json: JSON.stringify(look) };
    looks.set(m, l);
  }
  return l;
}

function cosSnap(o: Player): { cos?: number[]; mnt?: 1 } {
  const codes = cosCodes(o.cosmetics);
  if (!codes.length) return {};
  return o.mounted ? { cos: codes, mnt: 1 } : { cos: codes };
}
