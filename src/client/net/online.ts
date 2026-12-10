// Multiplayer: a mirror of the server's world. The server simulates everything; this keeps local
// copies of nearby players, monsters, projectiles and loot (real shared classes, so the views, HUD
// and Auto Play work unchanged), smooths their movement between snapshots, and walks your own
// character immediately so controls feel instant. The server checks every reported position.
import { meterWanted, setMeterSnap, setMeterStaff } from '../dmgMeterState';
import { adminState, setAdminState, useAdminWelcome } from '../adminModeState';
import type { AdminOp } from '../../shared/adminMode';
import { suctionStep } from '../../shared/sim/kraken';
import { Terrain } from '../../shared/sim/terrain';
import { cleanAlbum } from '../../shared/cardAlbum';
import type { CardId } from '../../shared/data/cards';
import { Player, type AutoSettings, type CharacterData, type LootFilter, type PetLootFilter, type SortKey } from '../../shared/sim/Player';
import { Monster } from '../../shared/sim/Monster';
import { Loot } from '../../shared/sim/Loot';
import type { Sim, SellPick } from '../../shared/sim/Sim';
import { IDLE_INTENT, type Intent, type SimEvent } from '../../shared/sim/types';
import { MONSTERS } from '../../shared/data/monsters';
import { validOrbCode } from '../../shared/data/enhance';
import { checkOrbLook } from '../../shared/orbLook';
import { checkOrbItems, registerOrbItems } from '../../shared/orbItems';
import { applyOrbLook } from '../orbs';
import { checkCosTuning } from '../../shared/cosTuning';
import { checkAnimTuning } from '../../shared/animTuning';
import { applyCardTuning, checkCardTuning } from '../../shared/cardTuning';
import { applyAnimTuning } from '../animTune';
import { applyBalance, checkBalance, currentBalance } from '../../shared/balance';
import { applySlotVars } from '../img';
import { attackRootTime } from '../../shared/attackRootTuning';
import { skipsAttackRoot } from '../../shared/skillTuning';
import { applyCosHidden, applyCosTuning } from '../cosTune';
import { useCash, useCashState, useRedeem, useTopup } from '../cashData';
import { EQUIP_SLOTS } from '../../shared/types';
import { cleanCosOwned, cosCodes, cosFromCodes, type CosSlot } from '../../shared/data/cosmetics';
import { inSafeArea, zoneById, type SpawnArea, type ZoneDef } from '../../shared/data/zones';
import type { NpcId } from '../../shared/data/npcs';
import type { DailyView } from '../../shared/daily';
import type { QuestView } from '../../shared/dailyQuests';
import type { LbPublic, LbQuery, LbView } from '../../shared/leaderboard';
import type { NewsView } from '../../shared/news';
import type { BuffScroll, EquipSlot, Item, PotionKind, PotionSize, Rarity, Vec2 } from '../../shared/types';
import type { SkillSlot, WearSlot } from '../../shared/data/classes';
import { cleanSkillBook } from '../../shared/skillBook';
import { DIRECT_OPEN_MS, directBroke, openGameSocket, SocketAttempt } from './route';
import { INPUT_HZ, PING_MS, WS_CLOSE_PAGE_GONE, WS_CLOSE_QUIT, WS_CLOSE_STALE, type ClientMsg, type RejoinInfo, type ServerMsg, type ShutdownMode, type SnapshotMsg } from '../../shared/net/protocol';
import type { PartyFound, PartySnap } from '../../shared/party';
import type { TradeView } from '../../shared/trade';
import type { FriendsView } from '../../shared/friends';
import type { ChannelsView } from '../../shared/channels';
import type { Backend, EnhanceOutcome, ProjectileLike } from '../backend';
import type { RerollKind } from '../../shared/data/reroll';
import type { Hazard } from '../../shared/sim/volcanoHeart';
import type { MarketCall, MarketReply } from '../../shared/sim/market';
import type { CrystalCall, CrystalReply } from '../../shared/crystalMarket';
import type { RoomLobbyView, RoomSnap } from '../../shared/bossRoom';
import type { WaveSnap } from '../../shared/waveGame';
import { defaultBagSlots, type BagPay, type BagTab } from '../../shared/bagTabs';
import type { MailCall, MailReply } from '../../shared/mail';
import { WalkTarget } from '../walkTo';
import type { ReportReply } from '../../shared/reports';
import type { TutStep } from '../../shared/tutorial';
import { ensureMap, mapIsCurrent } from '../mapSync';
import { playSound } from '../audio/sfx';
import { activePreview, loadPreviewDraft, previewParam, settlePreview } from '../mapPreview';
import { hudPreviewParam, loadHudPreview } from '../hudLayout';
import { validLinks, type ChatLink, type ChatLinkRef } from '../../shared/chatLinks';

/** Mirrors never run game logic, so they don't need a simulation behind them. */
const NO_SIM = null as unknown as Sim;
const NO_AREA: SpawnArea = { monster: '', x: 0, z: 0, radius: 1, count: 1, respawn: [0, 0] };
/** Remote things jump instead of gliding when they are this far off (teleports, respawns). */
const SNAP_DIST = 5;
/**
 * Our own character is moved onto the server's position when they disagree by this much. Compared with
 * where we were when we sent the input the server answered (PrivateSnap.ack), not where we are now,
 * so lag alone never triggers it. A little slack: the server may walk on for a few ticks between inputs.
 */
const CORRECT_DIST = 2.5;
/** Without an ack (older server), the gap to our current position also includes a round trip of walking. */
const CORRECT_DIST_NO_ACK = 3;
/** Positions we sent and the server hasn't answered yet; older ones are dropped (about 3 s). */
const SENT_KEEP = 90;
/** A skill asked for (OnlineBackend.askCasts) with no snapshot answering it this long (a stalled link) may be asked again. */
const CAST_ASK_WAIT_MS = 1000;
/** The server keeps an ask waiting AttackRootConfig.castEarly + this (server/world.ts ASK_MARGIN_S). */
const ASK_MARGIN_S = 0.1;
/** Asked this much earlier than our ping alone says (one input message apart + a little jitter), within castEarly. */
const ASK_SLACK_S = 0.05;
/** After the server stops moving us, we glide onto its position until this close, or for at most SETTLE_MAX seconds. */
const SETTLE_DIST = 0.15;
const SETTLE_MAX = 0.5;
/** A ping with no pong after this long no longer holds back the next one (its pong still counts if it comes). */
const PING_GIVE_UP_MS = 10_000;
/** Unanswered pings remembered at most (the oldest is dropped). */
const PING_KEEP = 8;
/**
 * Events still applied while the tab is hidden (the server keeps playing Auto). Everything else is a
 * notification nobody saw — dropped so it doesn't all pop at once when the player comes back.
 */
const HIDDEN_KEEP = new Set<SimEvent['t']>(['inventory', 'stash', 'died', 'revived', 'save', 'travel', 'autoOff', 'got']);

/** Smooth shots: most a snapshot's spot is pushed ahead (s), a gap that snaps at once (m), share of a smaller gap closed per snapshot. */
const SHOT_LEAD_MAX = 0.25;
const SHOT_SNAP = 3;
const SHOT_NUDGE = 0.25;

interface MirrorProjectile extends ProjectileLike {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/**
 * Waits before each try to reconnect on its own after the connection dropped (owner 2026-11-17):
 * about a minute in all, the time the server keeps the map, channel and spot. Then the
 * "disconnected" screen with its button. A kick (logged in elsewhere, banned, server stopping) never retries.
 */
const RECONNECT_WAIT_MS = [1000, 2000, 4000, 8000, 15_000, 15_000, 15_000];
/** One try gives up after this long without its first snapshot. */
const RECONNECT_TRY_MS = 8000;
/**
 * A ping unanswered this long while the tab is visible = the connection is dead even if the browser
 * still calls it open (a phone waking up often has such a socket): close it and reconnect.
 */
const PING_DEAD_MS = 15_000;

type WelcomeMsg = Extract<ServerMsg, { t: 'welcome' }>;

/** What the welcome message sets up for the whole game (on joining and on every reconnect). */
function useWelcome(m: WelcomeMsg): void {
  useOrbLook(m.orbLook);
  useCosTuning(m.cosTuning);
  useAnimTuning(m.animTuning);
  useCardTuning(m.cardTuning);
  applyCosHidden(m.cosHidden);
  useOrbItems(m.orbItems);
  useBalance(m.balance);
  useCash(m.cash);
  useCashState(m.cashState);
  useTopup(m.topup);
  useRedeem(m.redeem);
  setMeterStaff(m.dmStaff);
  useAdminWelcome(m.adm);
}

/** Opens the connection (direct or through the tunnel: route.ts), joins with the chosen character and resolves once the first snapshot arrives. */
export function connectOnline(token: string, characterId: number): Promise<OnlineBackend> {
  return new Promise((resolve, reject) => {
    const att = new SocketAttempt();
    let you = -1;
    let zone = '';
    let ch = 1;
    let guest = false;
    let auto = false;
    let settled = false;
    // The layout revision of the map we start in must be here before the Terrain is built (OnlineBackend's constructor).
    let mapReady: Promise<void> = Promise.resolve();
    const fail = (msg: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(msg));
      att.cancel();
    };
    // The direct try may take DIRECT_OPEN_MS before the tunnel is tried.
    const timer = setTimeout(() => fail('server ไม่ตอบกลับ ลองใหม่อีกครั้ง'), 10_000 + DIRECT_OPEN_MS);
    // ?previewMap=<zone>: the owner's draft of that map goes in first (a refusal or a failure = the normal game).
    const wanted = previewParam();
    const draftReady = wanted ? loadPreviewDraft(wanted, token) : Promise.resolve(null);
    // ?previewHud=1: the "จัดหน้าจอเกม" draft, in this tab only (the join does not wait for it).
    if (hudPreviewParam()) void loadHudPreview(token);
    let previewId: string | null = null;
    // Messages that come while the map layout of our first zone is fetched wait here and go to the backend once it exists.
    let waiting: ServerMsg[] | null = null;
    const start = (ws: WebSocket) => {
      void draftReady.then((id) => {
        if (settled) return;
        previewId = id;
        ws.send(JSON.stringify({ t: 'join', token, characterId, delta: 1, ...(id ? { previewMap: id } : {}) } satisfies ClientMsg));
      });
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data as string) as ServerMsg;
        if (waiting) {
          waiting.push(m);
          return;
        }
        if (m.t === 'kick') return fail(m.msg);
        if (m.t === 'welcome') {
          you = m.you;
          zone = m.zone;
          ch = m.ch ?? 1;
          guest = m.guest === true;
          auto = m.auto === true;
          useWelcome(m);
          settlePreview(previewId, m.preview === true);
          mapReady = m.preview ? Promise.resolve() : ensureMap(m.zone, m.map);
        }
        if (m.t === 'snap' && you >= 0 && !settled) {
          settled = true;
          clearTimeout(timer);
          const queue: ServerMsg[] = (waiting = []);
          void mapReady.then(() => {
            const backend = new OnlineBackend(ws, you, zone, m, guest, ch, { token, characterId }, auto);
            for (const x of queue) backend.receive(x);
            resolve(backend);
          });
        }
      };
      // Only while joining: once in the game, a drop is a drop (attach() takes these over).
      ws.onerror = () => (!settled && directBroke(), fail('เชื่อมต่อ server ไม่ได้'));
      ws.onclose = () => (!settled && directBroke(), fail('การเชื่อมต่อถูกปิด'));
    };
    openGameSocket(att).then(start, () => fail('เชื่อมต่อ server ไม่ได้'));
  });
}

export class OnlineBackend implements Backend {
  readonly online = true;
  readonly guest: boolean;
  get characterId(): number | null {
    return this.login?.characterId ?? null;
  }
  zone: ZoneDef;
  channel: number;
  zoneSeq = 0;
  /** Cosmetic ids the account owns (PrivateSnap.cosOwned). */
  cosOwned: string[] = [];
  /** The channel window's list came (answer to chList). */
  onChannels: ((view: ChannelsView) => void) | null = null;
  terrain: Terrain;
  me: Player;
  players: Player[] = [];
  monsters: Monster[] = [];
  projectiles: MirrorProjectile[] = [];
  loots: Loot[] = [];
  hereCount = 1;
  onlineCount: number | null = null;
  onlineNote = '';
  /**
   * Hooks for the game screen. `ch: 'party'` = party chat or a party notice; `ch: 'whisper'` = a whisper
   * from `name`, or (with `to`) your own whisper to `to`.
   */
  onChat: ((name: string, text: string, ch?: 'party' | 'whisper', to?: string, links?: ChatLink[]) => void) | null = null;
  /** The friends window's state changed (sent on joining and on every change). */
  onFriends: ((view: FriendsView) => void) | null = null;
  friends: FriendsView | null = null;
  /** Someone invites you to their party (answer within `seconds`), and an invite that went away. */
  onPartyInvite: ((party: number, from: string, seconds: number) => void) | null = null;
  onPartyInviteGone: ((party: number) => void) | null = null;
  /** Trade: a request for you (answer within `seconds`), one that went away, the open trade's state, and its end. */
  onTradeRequest: ((from: number, name: string, seconds: number) => void) | null = null;
  onTradeRequestGone: ((from: number) => void) | null = null;
  onTrade: ((view: TradeView) => void) | null = null;
  onTradeEnd: ((ok: boolean, msg: string) => void) | null = null;
  /** Boss rooms: an invite from your leader (answer within `seconds`), one that went away, and your lobby (leader). */
  onRoomInvite: ((id: number, from: string, boss: string, keys: number, seconds: number) => void) | null = null;
  onRoomInviteGone: ((id: number) => void) | null = null;
  onRoomLobby: ((view: RoomLobbyView | null) => void) | null = null;
  party: PartySnap | null = null;
  private partyReq = 0;
  private readonly partyWait = new Map<number, (list: PartyFound[]) => void>();
  onDisconnect: ((msg: string) => void) | null = null;
  /** Reconnecting on its own: try `attempt` (1, 2, …) is coming; null = connected again. */
  onReconnecting: ((attempt: number | null) => void) | null = null;
  /** Auto was on when the server welcomed us (a character still farming, or back at its spot); see takeAutoResume. */
  private autoResume: boolean;
  /** An announcement from the server's owner. */
  onAnnounce: ((text: string, from: string, direct: boolean, megaphone: boolean, box: boolean, head?: string, links?: ChatLink[]) => void) | null = null;
  /**
   * The server stops or restarts in `seconds` (sent once a second); null = cancelled. `text` is the
   * line to show, with the time filled in by the server (the owner's wording); absent = the default.
   */
  onShutdown: ((mode: ShutdownMode, seconds: number | null, text?: string) => void) | null = null;

  private readonly playerMap = new Map<number, Player>();
  private readonly monsterMap = new Map<number, Monster>();
  private readonly projMap = new Map<number, MirrorProjectile>();
  private readonly lootMap = new Map<number, Loot>();
  /** Latest server position of each remote entity; mirrors glide toward it. */
  private readonly targets = new Map<object, Vec2>();
  private events: SimEvent[] = [];
  hazards: readonly Hazard[] = [];
  /** From the last snapshot; `leaveIn` is counted down locally in between (see room). */
  private roomSnap: RoomSnap | null = null;
  private roomAt = 0;
  private waveSnap: WaveSnap | null = null;
  chests: readonly { id: string; x: number; z: number }[] = [];

  get waves(): WaveSnap | null {
    const w = this.waveSnap;
    if (!w) return w;
    const gone = (performance.now() - this.roomAt) / 1000;
    const less = (v: number | undefined): number | undefined => (v === undefined ? undefined : Math.max(0, v - gone));
    return { ...w, nextIn: less(w.nextIn), wonIn: less(w.wonIn), wipeIn: less(w.wipeIn) };
  }

  get room(): RoomSnap | null {
    const r = this.roomSnap;
    if (!r) return r;
    const gone = (performance.now() - this.roomAt) / 1000;
    return {
      ...r,
      ...(r.leaveIn !== undefined ? { leaveIn: Math.max(0, r.leaveIn - gone) } : {}),
      ...(r.wipeIn !== undefined ? { wipeIn: Math.max(0, r.wipeIn - gone) } : {}),
    };
  }
  private serverTime = 0;
  private serverTimeAt = performance.now();
  private serverMoves = false;
  /**
   * The server just stopped moving us (end of a dash, knockback, Auto): we glide the rest of the way
   * to where it put us before walking again, so we start from exactly its position.
   */
  private settling = false;
  private settleT = 0;
  private epoch = 0;
  private faceLockT = 0;
  /**
   * Our guess of the server's stop on an attack (Player.atkRootT, attackRootTuning.ts), so we stand still with it
   * instead of walking on and being pulled back. `atkT` mirrors the server's basic attack timer.
   */
  private atkRootT = 0;
  private atkT = 0;
  /**
   * The input that asked the server to cast each skill (askCasts), until a snapshot answers it (`ackSeq` reaches its
   * seq): till then our copy of the cooldown is from before the cast, so the key isn't asked again.
   */
  private readonly castAsk = new Map<string, { seq: number; at: number }>();
  /** With AttackRootConfig.castAsk off (the held keys go as before): when each skill may count again (performance.now ms). */
  private readonly castLock = new Map<string, number>();
  /** The last input the server had read when it sent the latest snapshot (SnapshotMsg.me.ack). */
  private ackSeq = 0;
  private readonly walkTarget = new WalkTarget();
  private sendT = 0;
  private seq = 0;
  /** The aim of the last input message (the flush when the tab hides repeats it). */
  private lastAim: Vec2 = { x: 0, z: 0 };
  /** Where we said we were in each input message still waiting for its snapshot. */
  private sent: { seq: number; x: number; z: number }[] = [];
  private pendingDash = false;
  private filterPending = false;
  /** Our stats and buff bonus as last drawn (applyMine), to redraw the bag only when they change. */
  private statsJson = '';
  private autoSetPending = false;
  /** The server's lootFilter / autoSettings that came while our own change was pending. */
  private heldFilter: LootFilter | null = null;
  private heldAutoSettings: AutoSettings | null = null;
  private pendingPotion: 'hp' | 'mp' | null = null;
  private pendingRecall = false;
  private enhanceReq = 0;
  private marketReq = 0;
  private readonly marketWait = new Map<number, (r: MarketReply) => void>();
  marketBox = 0;
  private crystalReq = 0;
  private readonly crystalWait = new Map<number, (r: CrystalReply) => void>();
  crystalBox = 0;
  /** Something of yours sold or expired at the market. */
  onMarketNote: ((text: string, sub?: string) => void) | null = null;
  private mailReq = 0;
  private cashReq = 0;
  private readonly cashWait = new Map<number, (r: { ok: boolean; msg: string }) => void>();
  private readonly mailWait = new Map<number, (r: MailReply) => void>();
  private reportReq = 0;
  private readonly reportWait = new Map<number, (r: ReportReply) => void>();
  mailUnread = 0;
  /** New mail arrived (or you joined with some): `fresh` is how many you haven't been told about. */
  onMailNote: ((unread: number, fresh: number) => void) | null = null;
  onNews: ((v: NewsView) => void) | null = null;
  /** What of the leaderboards is open, and a board that was asked for. */
  onLbConf: ((v: LbPublic) => void) | null = null;
  onLeaderboard: ((q: LbQuery, v: LbView | null) => void) | null = null;
  /** This month's daily login calendar (with `popup` after today's reward was just mailed). */
  onDaily: ((view: DailyView) => void) | null = null;
  /** The account's daily and weekly quests changed (null = the system is off). */
  onDailyQuests: ((view: QuestView | null) => void) | null = null;
  /** The latest of them (undefined = none yet): one that came before the game screen was up is drawn from here. */
  dailyQuests: QuestView | null | undefined;
  private readonly enhanceWait = new Map<number, (o: EnhanceOutcome) => void>();
  private readonly rerollWait = new Map<number, (item: Item | null) => void>();
  private kickMsg = '';
  /** Last measured round trip (ms), shown on the HUD. */
  private rtt: number | null = null;
  /** The worst round trip measured since the last ping, reported with the next one (each only once). */
  private freshRtt: number | null = null;
  /** Pings still waiting for their pong: id → when it was sent. */
  private readonly pingsOut = new Map<number, number>();
  private pingId = 0;
  private lastPingAt = -Infinity;
  private pingTimer: ReturnType<typeof setInterval>;
  /** close() was called: leaving on purpose, never reconnect. */
  private quitting = false;
  /** While reconnecting: tries so far, when the connection dropped and how, the next try's timer, the socket being tried. */
  private tries = 0;
  private downAt = 0;
  private downInfo: RejoinInfo = {};
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private trying: SocketAttempt | null = null;
  /** performance.now() when the tab was last hidden (null = visible), for the reconnect log. */
  private hiddenAt: number | null = document.hidden ? performance.now() : null;
  /** Frames drawn since the last ping, the longest one (ms), and whether the tab was hidden meanwhile. */
  private frames = 0;
  private maxFrame = 0;
  private lastFrameAt = 0;
  private statsFrom = performance.now();
  private wasHidden = document.hidden;
  private readonly onVisibility = () => {
    // The game loop stops in a background tab; that gap isn't a frame.
    this.lastFrameAt = 0;
    if (document.hidden) {
      this.wasHidden = true;
      this.hiddenAt ??= performance.now();
      // The frame loop stops now: tell the server where we are and where a click was taking us,
      // so it walks the rest of the way (Balance.walkHidden).
      if (this.me && this.ws?.readyState === WebSocket.OPEN) this.sendInput(null, { ...IDLE_INTENT, aim: this.lastAim }, false);
      return;
    }
    this.hiddenAt = null;
    this.visibleAt = performance.now();
    // Back on screen (a phone was asleep): try now with a fresh set of tries.
    if (this.retryTimer !== null) {
      this.tries = 0;
      this.retryNow();
    }
  };
  /** When the tab last came back on screen, and when the last message came in (the dead-connection check in sendPing). */
  private visibleAt = performance.now();
  private lastMsgAt = performance.now();
  /**
   * The page goes away for good (tab / browser closed, reload, another site; not a page kept to come
   * back to, `persisted`): tell the server, so Auto doesn't farm on (owner 2026-11-17: closing the tab = leave at once).
   */
  private readonly onPageHide = (e: PageTransitionEvent) => {
    if (e.persisted || this.quitting) return;
    this.quitting = true;
    clearInterval(this.pingTimer);
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.trying?.cancel();
    const ws = this.ws;
    ws.onclose = ws.onmessage = null;
    try {
      ws.close(WS_CLOSE_PAGE_GONE, 'page closed');
    } catch {
      // Already closing.
    }
  };
  /** The network came back (Wi-Fi ↔ 4G): try now rather than at the next step of the wait. */
  private readonly onNetOnline = () => {
    if (this.retryTimer !== null) this.retryNow();
  };

  constructor(
    private ws: WebSocket, private myId: number, zoneId: string, first: SnapshotMsg, guest: boolean, ch = 1,
    private readonly login: { token: string; characterId: number } | null = null, auto = false,
  ) {
    this.guest = guest;
    this.autoResume = auto;
    this.channel = ch;
    this.zone = zoneById(zoneId);
    this.terrain = new Terrain(this.zone);
    const mine = first.players.find((p) => p.id === myId)!;
    const data: CharacterData = {
      // The first snapshot after joining always carries everything (look bundle included).
      name: mine.name!, classId: mine.cls!, level: first.me.level, exp: first.me.exp, gold: first.me.gold,
      potSel: first.me.potSel, lootFilter: first.me.lootFilter, autoSettings: first.me.autoSettings, bossKills: first.me.bossKills, unlocks: first.me.unlocks,
      equipment: first.me.inv?.equipment ?? {}, bag: first.me.inv?.bag ?? [], bagSlots: first.me.inv?.bagSlots, zone: this.zone.id,
      buyback: first.me.inv?.buyback, buybackLeft: first.me.buybackLeft, skills: first.me.skills,
    };
    this.me = new Player(myId, NO_SIM, data);
    // The away summary's numbers (also the last Auto run's after coming back, src/client/ui/autoSummary.ts).
    if (first.me.at) this.me.autoTally = first.me.at;
    if (first.me.ag) this.me.autoGear = first.me.ag;
    this.me.x = mine.x;
    this.me.z = mine.z;
    this.playerMap.set(myId, this.me);
    this.epoch = first.me.epoch;
    this.applySnapshot(first);
    this.attach(ws);
    // A timer rather than the frame loop, so it keeps measuring (for the server's lag log) in a hidden tab.
    // The first one waits PING_MS: right now the game is still being built, which would delay the pong.
    this.pingTimer = setInterval(() => this.sendPing(), PING_MS);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('online', this.onNetOnline);
    window.addEventListener('pagehide', this.onPageHide);
  }

  /** Makes `ws` the game's connection. */
  private attach(ws: WebSocket): void {
    this.ws = ws;
    this.lastMsgAt = performance.now();
    ws.onmessage = (e) => {
      this.lastMsgAt = performance.now();
      this.receive(JSON.parse(e.data as string) as ServerMsg);
    };
    ws.onclose = (e) => {
      if (this.ws === ws) this.dropped(e.code, false);
    };
    // The joining code's handler would count a later network drop as a failed direct road.
    ws.onerror = null;
  }

  /** Messages held back while the layout of the zone we are moving to loads (see receive). */
  private held: ServerMsg[] | null = null;

  /** Hands a server message to onMessage, but a move to a zone whose map revision we do not have waits for it, and everything after it waits too. */
  receive(m: ServerMsg): void {
    if (this.held) {
      this.held.push(m);
      return;
    }
    if (m.t === 'zone' && !mapIsCurrent(m.zone, m.map)) {
      const held: ServerMsg[] = (this.held = [m]);
      void ensureMap(m.zone, m.map).then(() => {
        this.held = null;
        for (const x of held) this.receive(x);
      });
      return;
    }
    this.onMessage(m);
  }

  /** Closes a socket without hearing from it again (an old one closing later must not count as a drop). */
  private static forget(ws: WebSocket): void {
    ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    try {
      ws.close();
    } catch {
      // Already closing.
    }
  }

  /** The connection is gone (`stale` = we closed it ourselves: no pong for PING_DEAD_MS). Reconnect unless pointless. */
  private dropped(code: number, stale: boolean): void {
    clearInterval(this.pingTimer);
    this.pingsOut.clear();
    this.rtt = null;
    if (this.quitting) return;
    // Every end the server means (logged in elsewhere, banned, kicked, server stopping) comes with a kick
    // message first. Close codes alone say nothing: a proxy (the tunnel) may close with 1001 too.
    if (this.kickMsg || !this.login) return this.giveUp(this.kickMsg || 'หลุดการเชื่อมต่อจาก server');
    this.tries = 0;
    this.downAt = performance.now();
    this.downInfo = {
      code, ...(stale ? { stale: true } : {}),
      ...(this.hiddenAt !== null ? { hiddenMs: Math.round(performance.now() - this.hiddenAt) } : {}),
    };
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    let wait = RECONNECT_WAIT_MS[this.tries];
    // A phone with its screen off: never give up while hidden (the server may still be farming for us);
    // keep trying slowly, and coming back on screen starts afresh (onVisibility).
    if (wait === undefined && document.hidden) wait = RECONNECT_WAIT_MS[RECONNECT_WAIT_MS.length - 1];
    if (wait === undefined) return this.giveUp('หลุดการเชื่อมต่อจาก server — ลองเชื่อมต่อใหม่หลายครั้งแล้วไม่สำเร็จ');
    this.onReconnecting?.(this.tries + 1);
    this.retryTimer = setTimeout(() => this.retryNow(), wait);
  }

  private retryNow(): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.trying || this.quitting || !this.login) return;
    this.tries++;
    this.onReconnecting?.(this.tries);
    const att = new SocketAttempt();
    this.trying = att;
    const fail = (kick?: string) => {
      if (this.trying !== att) return;
      clearTimeout(timer);
      this.trying = null;
      att.cancel();
      if (kick) this.giveUp(kick);
      else this.scheduleRetry();
    };
    // The direct try (route.ts) may take DIRECT_OPEN_MS before the tunnel is tried.
    const timer = setTimeout(() => fail(), RECONNECT_TRY_MS + DIRECT_OPEN_MS);
    openGameSocket(att).then((ws) => this.trying === att && this.retryOpen(att, ws, fail, () => clearTimeout(timer)), () => fail());
  }

  /** A reconnect try's socket is open: join again, and take over once the first snapshot is in. */
  private retryOpen(att: SocketAttempt, ws: WebSocket, fail: (kick?: string) => void, stopTimer: () => void): void {
    const login = this.login;
    if (!login) return fail();
    let welcome: WelcomeMsg | null = null;
    let mapReady: Promise<void> = Promise.resolve();
    const back: RejoinInfo = { ...this.downInfo, downMs: Math.round(performance.now() - this.downAt), tries: this.tries };
    ws.send(JSON.stringify({ t: 'join', token: login.token, characterId: login.characterId, delta: 1, back, ...(activePreview() ? { previewMap: activePreview() as string } : {}) } satisfies ClientMsg));
    let waiting: ServerMsg[] | null = null;
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as ServerMsg;
      if (waiting) {
        waiting.push(m);
        return;
      }
      // Refused (banned, server stopping, signed out…): trying again won't help.
      if (m.t === 'kick') return fail(m.msg);
      if (m.t === 'welcome') {
        welcome = m;
        mapReady = ensureMap(m.zone, m.map);
      }
      if (m.t === 'snap' && welcome && this.trying === att) {
        stopTimer();
        const w = welcome;
        const queue: ServerMsg[] = (waiting = []);
        void mapReady.then(() => {
          if (this.trying !== att) return;
          this.trying = null;
          this.rejoined(ws, w, m);
          // A new connection has no damage meter running: open it again when its window is up.
          if (meterWanted()) this.dmgMeter('open');
          for (const x of queue) this.receive(x);
        });
      }
    };
    ws.onerror = ws.onclose = () => {
      if (this.trying === att) directBroke();
      fail();
    };
  }

  /** Back in: a new session on the server, so everything is mirrored afresh (like a zone change). */
  private rejoined(ws: WebSocket, w: WelcomeMsg, first: SnapshotMsg): void {
    this.attach(ws);
    useWelcome(w);
    this.kickMsg = '';
    const mine = first.players.find((p) => p.id === w.you);
    this.changeZone(w.zone, w.ch ?? 1, w.you, mine?.x ?? this.me.x, mine?.z ?? this.me.z);
    this.epoch = first.me.epoch;
    this.applySnapshot(first);
    this.pingTimer = setInterval(() => this.sendPing(), PING_MS);
    // The old session's trade ended and a summoning lobby it led was called off on the server.
    this.onTradeEnd?.(false, '');
    this.onRoomLobby?.(null);
    // The game screen picks this up with the zone change (changeZone above).
    this.autoResume = w.auto === true;
    this.onReconnecting?.(null);
  }

  takeAutoResume(): boolean {
    const on = this.autoResume;
    this.autoResume = false;
    return on;
  }

  private giveUp(msg: string): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('online', this.onNetOnline);
    this.onDisconnect?.(msg);
  }

  get time(): number {
    return this.serverTime + (performance.now() - this.serverTimeAt) / 1000;
  }

  private send(msg: ClientMsg): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /** Round trip to the server in ms, or null when disconnected or not measured yet. */
  get ping(): number | null {
    if (this.ws.readyState !== WebSocket.OPEN) return null;
    // A pong that is overdue already says the connection is at least this slow.
    return this.rtt === null ? null : Math.round(Math.max(this.rtt, this.pingWaiting()));
  }

  /** How long the oldest unanswered ping has waited (ms), 0 if none. */
  private pingWaiting(): number {
    const oldest = this.pingsOut.values().next();
    return oldest.done ? 0 : performance.now() - oldest.value;
  }

  /** Called by the game loop once per drawn frame, for the frame rate and stalls sent with each ping. */
  drewFrame(now: number): void {
    if (this.lastFrameAt) this.maxFrame = Math.max(this.maxFrame, now - this.lastFrameAt);
    this.lastFrameAt = now;
    this.frames++;
  }

  /** The WebGL renderer name, sent once for the server log. */
  reportGpu(name: string): void {
    this.send({ t: 'client', gpu: name });
  }

  private sendPing(): void {
    // Only one ping in flight, so a stall shows up as one long round trip rather than a pile of pings.
    // After PING_GIVE_UP_MS (e.g. the server dropped it as too fast) another goes out, but the old
    // one stays remembered: its late pong still counts, and the wait is reported meanwhile.
    const wait = this.pingWaiting();
    const now0 = performance.now();
    if (this.ws.readyState !== WebSocket.OPEN) return;
    // Still "open" but nothing at all comes in (snapshots come many times a second) while we've been
    // on screen a moment (what queued up while the tab slept arrives first): a dead connection. Start over.
    if (!document.hidden && now0 - this.visibleAt > 3000 && now0 - this.lastMsgAt > PING_DEAD_MS) {
      OnlineBackend.forget(this.ws);
      return this.dropped(WS_CLOSE_STALE, true);
    }
    if (wait > 0 && wait < PING_GIVE_UP_MS) return;
    const now = performance.now();
    // After the browser froze, timer calls it missed can come in a burst; the server would drop a
    // ping right behind the last one (rate limit) and we'd wait PING_GIVE_UP_MS for nothing.
    if (now - this.lastPingAt < PING_MS / 2) return;
    this.lastPingAt = now;
    const secs = (now - this.statsFrom) / 1000;
    const hidden = this.wasHidden || document.hidden;
    const id = ++this.pingId;
    this.pingsOut.set(id, now);
    if (this.pingsOut.size > PING_KEEP) this.pingsOut.delete(this.pingsOut.keys().next().value!);
    this.send({
      t: 'ping', id,
      rtt: this.freshRtt ?? undefined,
      wait: wait > 0 ? Math.round(wait) : undefined,
      fps: hidden || secs <= 0 ? undefined : Math.round((this.frames / secs) * 10) / 10,
      maxFrame: hidden ? undefined : Math.round(this.maxFrame),
      hidden: hidden || undefined,
    });
    this.freshRtt = null;
    this.frames = 0;
    this.maxFrame = 0;
    this.statsFrom = now;
    this.wasHidden = document.hidden;
  }

  close(): void {
    this.quitting = true;
    clearInterval(this.pingTimer);
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.trying?.cancel();
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('online', this.onNetOnline);
    window.removeEventListener('pagehide', this.onPageHide);
    this.onDisconnect = null;
    // Leaving on purpose: the server takes us out of the party at once (a lost connection keeps the place a while).
    this.ws.close(WS_CLOSE_QUIT, 'quit');
  }

  // ------------------------------------------------------------ incoming

  private onMessage(m: ServerMsg): void {
    switch (m.t) {
      case 'snap':
        this.applySnapshot(m);
        break;
      case 'chat':
        if (m.name !== this.me?.name) playSound(m.ch === 'whisper' || m.ch === 'party' ? 'notify_whisper' : 'notify_chat');
        this.onChat?.(m.name, m.text, m.ch === 'party' || m.ch === 'whisper' ? m.ch : undefined, typeof m.to === 'string' ? m.to : undefined, validLinks(m.text, m.links));
        break;
      case 'friends':
        this.friends = m.view;
        this.onFriends?.(m.view);
        break;
      case 'channels':
        this.onChannels?.(m.view);
        break;
      case 'partyInvite':
        playSound('notify_invite');
        this.onPartyInvite?.(m.party, m.from, m.seconds);
        break;
      case 'partyInviteGone':
        this.onPartyInviteGone?.(m.party);
        break;
      case 'roomInvite':
        playSound('notify_invite');
        this.onRoomInvite?.(m.id, m.from, m.boss, m.keys, m.seconds);
        break;
      case 'roomInviteGone':
        this.onRoomInviteGone?.(m.id);
        break;
      case 'roomLobby':
        this.onRoomLobby?.(m.view);
        break;
      case 'tradeRequest':
        playSound('notify_invite');
        this.onTradeRequest?.(m.from, m.name, m.seconds);
        break;
      case 'tradeRequestGone':
        this.onTradeRequestGone?.(m.from);
        break;
      case 'trade':
        this.onTrade?.(m.view);
        break;
      case 'tradeEnd':
        this.onTradeEnd?.(m.ok, m.msg);
        break;
      case 'partyFound': {
        const done = this.partyWait.get(m.req);
        this.partyWait.delete(m.req);
        done?.(m.list);
        break;
      }
      case 'enhanced': {
        const done = this.enhanceWait.get(m.req);
        this.enhanceWait.delete(m.req);
        done?.(m.result && m.item ? { result: m.result, item: m.item } : null);
        break;
      }
      // Drilling answers like a reroll: the changed item (its req numbers come from the same counter).
      case 'rerolled':
      case 'drilled': {
        const done = this.rerollWait.get(m.req);
        this.rerollWait.delete(m.req);
        done?.(m.item);
        break;
      }
      case 'fused': {
        const done = this.fuseWait.get(m.req);
        this.fuseWait.delete(m.req);
        done?.(m.card);
        break;
      }
      case 'market': {
        const done = this.marketWait.get(m.req);
        this.marketWait.delete(m.req);
        const { t: _t, req: _r, ...reply } = m;
        done?.(reply);
        break;
      }
      case 'marketNote':
        this.onMarketNote?.(m.text, m.sub);
        break;
      case 'marketBox':
        this.marketBox = m.n;
        break;
      case 'cmk': {
        const done = this.crystalWait.get(m.req);
        this.crystalWait.delete(m.req);
        const { t: _t, req: _r, ...reply } = m;
        done?.(reply);
        break;
      }
      case 'cmkBox':
        this.crystalBox = m.n;
        break;
      case 'mail': {
        const done = this.mailWait.get(m.req);
        this.mailWait.delete(m.req);
        const { t: _t, req: _r, ...reply } = m;
        if (reply.unread !== undefined) this.mailUnread = reply.unread;
        done?.(reply);
        break;
      }
      case 'report': {
        const done = this.reportWait.get(m.req);
        this.reportWait.delete(m.req);
        const { t: _t, req: _r, ...reply } = m;
        done?.(reply);
        break;
      }
      case 'daily':
        this.onDaily?.(m.view);
        break;
      case 'dquests':
        this.dailyQuests = m.view;
        this.onDailyQuests?.(m.view);
        break;
      case 'lbConf':
        this.onLbConf?.(m.v);
        break;
      case 'leaderboard':
        this.onLeaderboard?.(m.q, m.v);
        break;
      case 'news':
        this.onNews?.(m.v);
        break;
      case 'chestGot':
        this.events.push({ t: 'got', to: this.me.id, from: 'dquest', got: m.got, points: m.points });
        break;
      case 'mailNote':
        if (m.fresh > 0) playSound('notify_mail');
        this.mailUnread = m.unread;
        this.onMailNote?.(m.unread, m.fresh);
        break;
      case 'kick':
        this.kickMsg = m.msg;
        break;
      case 'admin':
        setAdminState(m.st, m.msg);
        this.me.adminSpeed = m.st.speed;
        if (m.msg) this.onChat?.('', m.msg);
        break;
      case 'shutdown':
        this.onShutdown?.(m.mode, m.seconds, m.text);
        break;
      case 'cosTuning':
        useCosTuning(m.tuning);
        break;
      case 'animTuning':
        useAnimTuning(m.tuning);
        break;
      case 'cardTuning':
        useCardTuning(m.tuning);
        break;
      case 'cosHidden':
        applyCosHidden(m.ids);
        break;
      case 'balance':
        useBalance(m.tuning);
        break;
      case 'orbItems':
        useOrbItems(m.items);
        break;
      case 'cash':
        useCash(m.cat);
        break;
      case 'cashState':
        useCashState(m.state);
        break;
      case 'topup':
        useTopup(m.v);
        break;
      case 'redeemOn':
        useRedeem(m.on);
        break;
      case 'redeemRes':
      case 'topupRes':
      case 'cashBuy': {
        const done = this.cashWait.get(m.req);
        this.cashWait.delete(m.req);
        done?.({ ok: m.ok, msg: m.msg });
        break;
      }
      case 'orbLook':
        useOrbLook(m.look);
        break;
      case 'announce':
        this.onAnnounce?.(m.text, m.from, m.direct, !!m.megaphone, !!m.box, m.head, validLinks(m.text, m.links));
        break;
      case 'shutdownCancel':
        this.onShutdown?.(m.mode, null);
        break;
      case 'pong': {
        const at = this.pingsOut.get(m.id);
        if (at === undefined) break;
        this.rtt = Math.round(performance.now() - at);
        this.freshRtt = Math.max(this.freshRtt ?? 0, this.rtt);
        // Pongs come back in order: any older ping still out was dropped by the server.
        for (const id of [...this.pingsOut.keys()]) if (id <= m.id) this.pingsOut.delete(id);
        break;
      }
      case 'zone':
        this.changeZone(m.zone, m.ch ?? 1, m.you, m.x, m.z);
        break;
    }
  }

  /** The server moved us through a portal. Everything we mirrored belongs to the old zone. */
  private changeZone(zoneId: string, ch: number, you: number, x: number, z: number): void {
    const old = this.me;
    this.zone = zoneById(zoneId);
    this.channel = ch;
    this.zoneSeq++;
    this.terrain = new Terrain(this.zone);
    this.playerMap.clear();
    this.monsterMap.clear();
    this.projMap.clear();
    this.lootMap.clear();
    this.chests = []; // the new map's come with its first snapshot
    this.targets.clear();
    this.players = [];
    this.monsters = [];
    this.projectiles = [];
    this.loots = [];
    // The server gave us a new id in the new zone, so the mirror is a new Player too.
    const me = new Player(you, NO_SIM, { ...old.toData(), zone: this.zone.id });
    me.hp = old.hp;
    me.mp = old.mp;
    me.stats = old.stats;
    me.cd = old.cd;
    me.charges = old.charges;
    me.potCd = old.potCd;
    me.restCd = old.restCd;
    me.x = x;
    me.z = z;
    me.face(-x, -z);
    me.partyId = old.partyId;
    me.album = old.album;
    me.tut = old.tut; // the new mirror starts with nothing done; the server only resends it when it changes
    this.me = me;
    this.myId = you;
    this.sent = [];
    this.settling = false;
    this.playerMap.set(you, me);
    this.players = [me];
    this.faceLockT = 0;
  }

  private glide(o: object, x: number, z: number, cur: { x: number; z: number }): void {
    if (Math.hypot(cur.x - x, cur.z - z) > SNAP_DIST) {
      cur.x = x;
      cur.z = z;
    }
    this.targets.set(o, { x, z });
  }

  private applySnapshot(s: SnapshotMsg): void {
    this.serverTime = s.time;
    this.serverTimeAt = performance.now();
    this.hereCount = s.here;
    // Admin mode's run speed (owner / GM): our own walk must match what the server allows.
    this.me.adminSpeed = adminState().speed;
    this.onlineCount = s.online ?? null;
    this.onlineNote = s.sn ?? '';
    this.hazards = s.hazards ?? [];
    this.roomSnap = s.room ?? null;
    this.waveSnap = s.waves ?? null;
    if (s.chests) this.chests = s.chests;
    this.roomAt = performance.now();
    this.party = s.party ?? null;
    this.me.partyId = this.party?.id ?? null;
    if (!document.hidden) this.events.push(...s.events);
    else {
      for (const ev of s.events) {
        // A new item still has to refresh the bag, just without its pop-up line.
        if (ev.t === 'item') this.events.push({ t: 'inventory', to: ev.to });
        else if (HIDDEN_KEEP.has(ev.t)) this.events.push(ev);
      }
    }

    // ---- players
    // A mage's Warp (class passive): someone else who warped stands at the far end at once, never sliding there.
    const warped = new Set<number>();
    for (const ev of s.events) if (ev.t === 'fx' && ev.name === 'warp') warped.add(ev.args[4]);
    // Where each pet picked a drop up (server side): the drawn pet jumps there (sim/petWalk.ts `snap`).
    const petAt = new Map<number, [number, number]>();
    for (const ev of s.events) {
      if (ev.t === 'fx' && (ev.name === 'petLoot' || ev.name === 'petHome')) petAt.set(ev.args[2], [ev.args[0], ev.args[1]]);
    }
    const seenP = new Set<number>();
    for (const ps of s.players) {
      seenP.add(ps.id);
      // The look bundle (name … toad) comes all together, and with snapshot delta only when it is new
      // to us or changed: `name` missing = keep what we have.
      const look = ps.name !== undefined;
      let p = this.playerMap.get(ps.id);
      if (!p) {
        // The server always sends the bundle for someone new in view; without it there is nothing to draw.
        if (!look || !ps.cls) continue;
        p = new Player(ps.id, NO_SIM, {
          name: ps.name!, classId: ps.cls, level: ps.lv ?? 1, exp: 0, gold: 0, equipment: {}, bag: [],
        });
        p.x = ps.x;
        p.z = ps.z;
        this.playerMap.set(ps.id, p);
      }
      p.alive = ps.alive;
      p.dashT = ps.dash ? 1 : 0;
      p.buffBits = ps.bf ?? 0;
      p.buffSkill = ps.bs ?? '';
      p.guardT = ps.gd ? 1 : 0;
      p.pet.goal = ps.pg ?? null;
      p.plateNote = ps.sn ?? '';
      const at = petAt.get(ps.id);
      if (at) p.pet.snap = at;
      if (look) {
        p.aura = ps.aura ?? 0;
        p.toadT = ps.toad ? 1 : 0;
        // Only for the aura under the feet; your own book also comes whole in the private snapshot.
        if (ps.psv) p.skillBook.worn.passive = ps.psv;
        else delete p.skillBook.worn.passive;
        setOrbs(p, ps.orbs);
        setCos(p, ps.cos);
        p.mounted = ps.mnt === 1;
        p.seenGear = { ...(ps.wpn ? { wpn: ps.wpn } : {}), ...(ps.arm ? { arm: ps.arm } : {}) };
        p.look = ps.lk;
      }
      if (ps.dash) p.dashKind = ps.dash;
      if (p === this.me) {
        this.applyMine(s, ps.x, ps.z, ps.fx, ps.fz, ps.mv);
        continue;
      }
      if (warped.has(ps.id)) {
        p.x = ps.x;
        p.z = ps.z;
      }
      this.glide(p, ps.x, ps.z, p);
      if (ps.lv !== undefined) p.level = ps.lv;
      p.hp = ps.hp;
      if (ps.maxHp !== undefined) p.stats.maxHp = ps.maxHp;
      p.faceX = ps.fx;
      p.faceZ = ps.fz;
      p.moving = ps.mv;
    }
    for (const [id, p] of this.playerMap) {
      if (p !== this.me && !seenP.has(id)) {
        this.playerMap.delete(id);
        this.targets.delete(p);
      }
    }
    this.players = [...this.playerMap.values()];

    // ---- monsters
    const seenM = new Set<number>();
    for (const ms of s.monsters) {
      seenM.add(ms.id);
      let m = this.monsterMap.get(ms.id);
      if (!m) {
        // `def` missing = no look bundle (snapshot delta); the server always sends it for a monster new in view.
        const def = ms.def === undefined ? undefined : MONSTERS[ms.def];
        if (!def) continue;
        // The zone's boost too, so the HP bar's maximum matches the server's.
        m = new Monster(ms.id, def, ms.lv ?? 1, NO_AREA, ms.x, ms.z, this.zone.monsterBoost);
        this.monsterMap.set(ms.id, m);
      }
      this.glide(m, ms.x, ms.z, m);
      m.faceX = ms.fx;
      m.faceZ = ms.fz;
      m.moving = ms.mv;
      m.alive = ms.alive;
      if (!ms.alive && m.isBoss) this.terrain.releaseBossSolid(); // its rock is gone on the server too
      m.deadT = ms.deadT;
      if (ms.mhp) m.syncMaxHp(ms.mhp);
      m.hp = ms.hp;
      m.state = ms.st;
      m.windupT = ms.wind ? 1 : 0;
      m.enraged = ms.enr;
      m.lift = ms.y;
      m.fade = ms.inv === 1;
      m.freed = ms.fr === 1;
      // The Ghost Captain's look-alikes can never be hit (aim and Auto pass over them like the server does).
      m.noHit = m.fade || m.def.move === 'double';
      m.debuffs = ms.db ?? 0;
      m.elemShown = ms.el ?? 0;
      m.debuffSkill = ms.ds ?? '';
    }
    for (const [id, m] of this.monsterMap) {
      if (!seenM.has(id)) {
        this.monsterMap.delete(id);
        this.targets.delete(m);
      }
    }
    this.monsters = [...this.monsterMap.values()];

    // ---- projectiles (they fly straight, so keep them moving between snapshots)
    // Smooth shots (owner 2026-11-18, /admin effects card): a snapshot is already half a round trip old, so the
    // server's spot is pushed ahead by that much; a small gap is nudged, only a big one snaps. Snapping straight to
    // the old spot pulled every bullet back 15×/s (Bullet Storm looked like it stuttered).
    const smooth = currentBalance().fxLayer.smoothShots;
    const lead = smooth ? Math.min(SHOT_LEAD_MAX, (this.rtt ?? 0) / 2000) : 0;
    const seenPr = new Set<number>();
    for (const ps of s.projectiles) {
      seenPr.add(ps.id);
      const pr = this.projMap.get(ps.id);
      const tx = ps.x + ps.vx * lead;
      const tz = ps.z + ps.vz * lead;
      if (pr) {
        pr.vx = ps.vx;
        pr.vz = ps.vz;
        const ex = tx - pr.x;
        const ez = tz - pr.z;
        const k = !smooth || Math.hypot(ex, ez) > SHOT_SNAP ? 1 : SHOT_NUDGE;
        pr.x += ex * k;
        pr.z += ez * k;
      } else {
        this.projMap.set(ps.id, { id: ps.id, x: tx, z: tz, vx: ps.vx, vz: ps.vz, o: { color: ps.color, size: ps.size, art: ps.art }, ...(ps.by !== undefined ? { by: ps.by } : {}) });
      }
    }
    for (const id of this.projMap.keys()) if (!seenPr.has(id)) this.projMap.delete(id);
    this.projectiles = [...this.projMap.values()];

    // ---- loot
    const seenL = new Set<number>();
    for (const ls of s.loots) {
      seenL.add(ls.id);
      let l = this.lootMap.get(ls.id);
      if (!l) {
        l = new Loot(ls.id, ls.x, ls.z, ls.fromX, ls.fromZ, ls.kind, { dropped: ls.dropped, owner: ls.owner ?? undefined, ownerParty: ls.party ?? null, ownerUntil: ls.ownerUntil, forever: ls.forever });
        this.lootMap.set(ls.id, l);
      }
      this.glide(l, ls.x, ls.z, l);
      l.t = ls.t;
      l.owner = ls.owner;
      l.ownerParty = ls.party ?? null;
      l.ownerUntil = ls.ownerUntil;
    }
    for (const [id, l] of this.lootMap) {
      if (!seenL.has(id)) {
        this.lootMap.delete(id);
        this.targets.delete(l);
      }
    }
    this.loots = [...this.lootMap.values()];
  }

  /** Our own character: stats come from the server, position mostly from us. */
  private applyMine(s: SnapshotMsg, x: number, z: number, fx: number, fz: number, mv: boolean): void {
    const me = this.me;
    const pv = s.me;
    me.hp = pv.hp;
    me.mp = pv.mp;
    me.exp = pv.exp;
    me.shownBuffs = (pv.sb ?? []).map(([id, left, total]) => ({ id, left, total }));
    me.shownBuffsAt = performance.now() / 1000;
    if (pv.bossKills) me.bossKills = pv.bossKills;
    if (pv.unlocks) me.unlocks = pv.unlocks;
    if (pv.quests) me.quests = pv.quests;
    if (pv.gearQuests) me.gearQuests = pv.gearQuests;
    if (pv.gearDone) me.gearDone = pv.gearDone;
    if (pv.at) me.autoTally = pv.at;
    if (pv.ag) me.autoGear = pv.ag;
    if (pv.tut) me.tut = pv.tut;
    if (pv.album) {
      me.album = cleanAlbum(pv.album);
      me.recompute();
    }
    me.level = pv.level;
    me.gold = pv.gold;
    // These come only when they changed (snapshot delta): missing = keep ours.
    if (pv.potSel) me.potSel = { ...pv.potSel };
    // Right after our own change, keep the server's answer aside instead of flipping back to an older
    // value; it is put in when the wait ends (it may be the only copy we get, see setLootFilter).
    if (pv.lootFilter) {
      if (this.filterPending) this.heldFilter = pv.lootFilter;
      else me.lootFilter = pv.lootFilter;
    }
    if (pv.autoSettings) {
      if (this.autoSetPending) this.heldAutoSettings = pv.autoSettings;
      else me.autoSettings = pv.autoSettings;
    }
    // The bag redraws its numbers when the stats or the buffs' share change (a buff starting or ending).
    const statsWas = this.statsJson;
    if (pv.stats) me.stats = pv.stats;
    if (pv.buffBonus) me.buffBonus = pv.buffBonus;
    this.statsJson = JSON.stringify(me.stats) + JSON.stringify(me.buffBonus);
    if (statsWas && this.statsJson !== statsWas && !pv.inv) this.events.push({ t: 'inventory', to: me.id });
    me.cd = { ...pv.cd };
    if (typeof pv.ack === 'number') this.ackSeq = pv.ack;
    me.charges = pv.ch ? { ...pv.ch } : {};
    if (pv.skills) me.skillBook = cleanSkillBook(me.cls.id, pv.skills);
    me.potCd = pv.potCd;
    me.restCd = pv.restCd ?? 0;
    me.castT = pv.castT ?? 0;
    me.chestT = pv.chestT?.[0] ?? 0;
    me.chestTotal = pv.chestT?.[1] ?? 0;
    // Shrine buffs (their stats come in `stats` from the server; kept here too so a local recompute keeps them) and cooldowns.
    const shrineWas = JSON.stringify(Object.keys(me.shrineBuffs).sort());
    me.shrineBuffs = Object.fromEntries((pv.shr?.b ?? []).map(([k, left, total, pct]) => [k, { left, total, pct }]));
    if (JSON.stringify(Object.keys(me.shrineBuffs).sort()) !== shrineWas && !pv.stats) me.recompute();
    me.shrineCd = Object.fromEntries(Object.entries(pv.shr?.cd ?? {}).map(([id, left]) => [`${this.zone.id}:${id}`, left]));
    me.buffs = pv.buffs ?? {};
    if (typeof pv.buybackLeft === 'number') me.buybackLeft = pv.buybackLeft;
    if (pv.dm) setMeterSnap(pv.dm);
    if (pv.inv) {
      me.equipment = pv.inv.equipment;
      me.bag = pv.inv.bag;
      me.bagSlots = pv.inv.bagSlots ?? defaultBagSlots();
      me.buyback = pv.inv.buyback ?? [];
      this.events.push({ t: 'inventory', to: me.id });
    }
    if (pv.cosOwned) this.cosOwned = cleanCosOwned(pv.cosOwned);
    if (pv.stash) {
      me.stash = pv.stash;
      this.events.push({ t: 'stash', to: me.id });
    }
    this.serverMoves = pv.serverMoves;
    me.shield = pv.shield ?? 0;
    me.slowAmt = pv.slow ?? 0;
    me.slowT = pv.slow ? 1 : 0;
    if (pv.epoch !== this.epoch) {
      // Respawned (or otherwise teleported) by the server: jump there.
      this.epoch = pv.epoch;
      me.x = x;
      me.z = z;
      me.moveTarget = null;
      this.targets.delete(me);
      this.sent = [];
      this.settling = false;
    } else if (this.serverMoves || this.settling) {
      // The positions we sent meanwhile weren't ours to report, so they can't be compared with.
      this.glide(me, x, z, me);
      me.faceX = fx;
      me.faceZ = fz;
      me.moving = mv;
      this.sent = [];
      if (this.serverMoves) {
        this.settling = true;
        this.settleT = SETTLE_MAX;
      }
    } else {
      this.targets.delete(me);
      this.reconcile(pv.ack, x, z);
    }
  }

  /** Finishes the glide onto the position the server left us at, then hands walking back to us. */
  private settle(dt: number): void {
    const me = this.me;
    const t = this.targets.get(me);
    this.settleT -= dt;
    if (t && Math.hypot(t.x - me.x, t.z - me.z) > SETTLE_DIST && this.settleT > 0) return;
    if (t) {
      me.x = t.x;
      me.z = t.z;
    }
    this.targets.delete(me);
    this.settling = false;
  }

  /**
   * Checks the server's position against where we were when we sent the input it answers. The
   * server is a round trip behind us, so comparing with our current position would pull us back
   * whenever the connection lags (and the reports sent from there were then refused as too far).
   */
  private reconcile(ack: number | undefined, x: number, z: number): void {
    const me = this.me;
    if (ack === undefined) {
      if (Math.hypot(me.x - x, me.z - z) > CORRECT_DIST_NO_ACK) {
        me.x = x;
        me.z = z;
        me.moveTarget = null;
      }
      return;
    }
    while (this.sent.length && this.sent[0].seq < ack) this.sent.shift();
    const at = this.sent[0];
    if (!at || at.seq !== ack) return; // Nothing to compare with (just sent nothing, or it's too old).
    const dx = x - at.x;
    const dz = z - at.z;
    if (Math.hypot(dx, dz) <= CORRECT_DIST) return;
    // The server refused part of our walk: shift us by what it refused, keeping the walking done since.
    me.x += dx;
    me.z += dz;
    this.terrain.resolve(me);
    for (const s of this.sent) {
      s.x += dx;
      s.z += dz;
    }
  }

  // ------------------------------------------------------------ per frame

  frame(dt: number, it: Intent): SimEvent[] {
    // Smooth remote movement toward the latest snapshot.
    const k = 1 - Math.exp(-dt * 14);
    for (const [o, t] of this.targets) {
      const e = o as { x: number; z: number };
      e.x += (t.x - e.x) * k;
      e.z += (t.z - e.z) * k;
    }
    for (const pr of this.projectiles) {
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;
    }
    for (const m of this.monsters) if (!m.alive) m.deadT += dt;
    for (const l of this.loots) l.t += dt;
    const me = this.me;
    for (const key of Object.keys(me.cd)) me.cd[key] = Math.max(0, me.cd[key] - dt);
    me.tickCharges();
    me.potCd -= dt;
    me.restCd -= dt;
    if (me.castT > 0) me.castT = Math.max(0, me.castT - dt);
    if (me.chestT > 0) me.chestT = Math.max(0, me.chestT - dt);
    for (const b of Object.values(me.shrineBuffs)) if (b) b.left = Math.max(0, b.left - dt);
    for (const k of Object.keys(me.shrineCd)) me.shrineCd[k] = Math.max(0, me.shrineCd[k] - dt);

    if (this.settling && !this.serverMoves) this.settle(dt);
    this.atkT -= dt;
    this.atkRootT = Math.max(0, this.atkRootT - dt);
    // A dash ends the stop (Player.startDash) — at once here, the server dashes when the input gets there.
    const dashSk = me.skill('dash');
    if (it.dash && dashSk && (me.warpOn() ? me.skillReady(dashSk) : (me.cd.dash ?? 0) <= 0) && me.snareT <= 0) this.atkRootT = 0;
    const moveDir = this.walk(dt, it);

    if (it.dash) this.pendingDash = true;
    if (it.potion) this.pendingPotion = it.potion;
    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 1 / INPUT_HZ;
      // The server sees the attack keys only in this message, so the stop is guessed from here (after this frame's step,
      // as the server also lets the attack's own tick walk).
      const ask = this.askCasts(it);
      this.sendInput(moveDir, { ...it, skills: ask.skills }, true, ask.stop);
    }

    const out = this.events;
    this.events = [];
    return out;
  }

  /**
   * Sends one input message. `oneShots` false (the flush when the tab hides) leaves a pressed dash / potion /
   * scroll for the next regular message. `to` = the clicked spot we're walking to, so the server can walk on
   * by itself if our inputs stop (hidden tab); it drops any it had when `to` is left out.
   */
  private sendInput(moveDir: Vec2 | null, it: Intent, oneShots: boolean, stop?: SkillSlot[]): void {
    const me = this.me;
    this.lastAim = it.aim;
    const seq = ++this.seq;
    // While the server moves us we only follow it, so there's no position of ours to report.
    const ours = !this.serverMoves && !this.settling;
    if (ours) {
      this.sent.push({ seq, x: me.x, z: me.z });
      if (this.sent.length > SENT_KEEP) this.sent.shift();
    }
    const to = me.alive && me.moveTarget ? { x: me.moveTarget.x, z: me.moveTarget.z } : undefined;
    this.send({
      t: 'input', pos: ours ? { x: me.x, z: me.z } : undefined, seq, epoch: this.epoch, move: moveDir, aim: it.aim, basic: it.basic, skills: it.skills,
      // `stop` given = `skills` are asks for a cast (askCasts), not held keys.
      ...(stop ? { ask: true, ...(stop.length ? { stop } : {}) } : {}),
      dash: oneShots && this.pendingDash, potion: oneShots ? this.pendingPotion : null, recall: (oneShots && this.pendingRecall) || undefined, to,
    });
    if (!oneShots) return;
    this.pendingRecall = false;
    this.pendingDash = false;
    this.pendingPotion = null;
  }

  /**
   * The skill keys this input asks the server to cast, and our stop on an attack (Player.update) for them and for the
   * basic attack. `stop` (the asks we stood still for) is left out when the keys go as held keys instead.
   *
   * Why asks (bug 2026-12-02): with held keys the server cast the moment its cooldown was up, but our copy of the cooldown
   * is a round trip behind, so the server stood the character still where we didn't, refused our walk and pulled us back
   * — the more often the more cooldown cut. Now the server stops when it reads our ask, as we stop when we send it, so
   * both stops start together; the cast itself goes off when the server's cooldown is up. To cast as fast as a held key
   * we ask up to our ping early (at most AttackRootConfig.castEarly): our copy of the cooldown is then at most that long,
   * the server's already about done, and it keeps the ask waiting that long + a margin. A key asked waits for the
   * snapshot answering it and for that wait to end (cast = cooling down there, not cast = ask again). Guessing a stop the
   * server doesn't make only stands us still a moment; missing one would walk us ahead of it.
   */
  private askCasts(it: Intent): { skills: SkillSlot[]; stop?: SkillSlot[] } {
    const me = this.me;
    // The server moves us (dash, stun, mud...): it has our position, so the held keys go as they are.
    if (this.serverMoves) return { skills: it.skills };
    const cfg = currentBalance().attackRoot;
    // Switched off on /admin: the held keys as before, the stop guessed from our (late) cooldowns.
    if (!cfg.castAsk) {
      if (!it.dash && !this.settling) this.predictHeldRoot(it);
      return { skills: it.skills };
    }
    // A dash this message is done first and ends the turn on the server (no cast); never in town.
    if (!me.alive || it.dash || inSafeArea(this.zone, me.x, me.z)) return { skills: [], stop: [] };
    const anim = me.attackAnimDuration();
    const now = performance.now();
    const seq = this.seq + 1; // sendInput numbers this message next
    // Our ping plus the wait for the next message and a little jitter, so the ask is there before the cooldown is up.
    const lead = this.rtt === null ? 0 : Math.min(cfg.castEarly, this.rtt / 1000 + ASK_SLACK_S);
    const waitMs = (cfg.castEarly + ASK_MARGIN_S) * 1000;
    const left = (k: string): number => me.cd[k] ?? 0;
    const out: SkillSlot[] = [];
    const stop: SkillSlot[] = [];
    let t = 0;
    for (const slot of it.skills) {
      const sk = me.skill(slot);
      if (!sk) continue;
      // Ready by the time this reaches the server (a charge skill: a charge in hand or coming, and its gap).
      const soon = me.chargeMax(sk)
        ? (me.chargesOf(sk) > 0 ? 0 : left(sk.id)) <= lead && left(sk.id + ':gap') <= lead
        : left(sk.id) <= lead;
      if (!soon) continue;
      const ask = this.castAsk.get(sk.id);
      if (ask && ((ask.seq > this.ackSeq && now - ask.at < CAST_ASK_WAIT_MS) || now - ask.at < waitMs)) continue;
      this.castAsk.set(sk.id, { seq, at: now });
      out.push(slot);
      // Short of MP the server says so and doesn't cast; the Land Mine and moves/buffs never hold us still.
      if (me.mp < me.skillMp(sk) || skipsAttackRoot(currentBalance().skills, sk.id)) continue;
      stop.push(slot);
      t = Math.max(t, attackRootTime(cfg, me.cls.id, sk.id, anim));
    }
    if (it.basic && this.atkT <= 0) {
      this.atkT = 1 / me.attackRate;
      // Hit and Run (gunslinger class passive): the basic attack walks on, as on the server (Player.startAttackRoot).
      if (!me.hitRunOn()) t = Math.max(t, attackRootTime(cfg, me.cls.id, null, anim));
    }
    this.atkRootT = Math.max(this.atkRootT, t);
    return { skills: out, stop };
  }

  /**
   * The stop as guessed before askCasts (AttackRootConfig.castAsk off): a held skill that is ready and affordable by our
   * copy of the cooldowns, then locked for its cooldown; the basic attack once its timer is up; never in town.
   */
  private predictHeldRoot(it: Intent): void {
    const me = this.me;
    if (!me.alive || inSafeArea(this.zone, me.x, me.z)) return;
    const cfg = currentBalance().attackRoot;
    const anim = me.attackAnimDuration();
    const now = performance.now();
    let t = 0;
    for (const slot of it.skills) {
      const sk = me.skill(slot);
      if (!sk || !me.skillReady(sk) || (this.castLock.get(sk.id) ?? 0) > now || me.mp < me.skillMp(sk)) continue;
      // A charge skill is locked for the gap only (the next charge may be ready by then); the Land Mine never holds us still.
      this.castLock.set(sk.id, now + Math.max(0.3, me.chargeMax(sk) ? currentBalance().skills.mineGap : me.skillCooldown(sk)) * 1000);
      if (skipsAttackRoot(currentBalance().skills, sk.id)) continue;
      t = Math.max(t, attackRootTime(cfg, me.cls.id, sk.id, anim));
    }
    if (it.basic && this.atkT <= 0) {
      this.atkT = 1 / me.attackRate;
      if (!me.hitRunOn()) t = Math.max(t, attackRootTime(cfg, me.cls.id, null, anim));
    }
    this.atkRootT = Math.max(this.atkRootT, t);
  }

  /** Walks our character right away (the same rules as the simulation). Returns the walk direction. */
  private walk(dt: number, it: Intent): Vec2 | null {
    const me = this.me;
    this.faceLockT -= dt;
    if (!me.alive || this.serverMoves || this.settling) return null;
    if (it.move) me.moveTarget = null;
    this.walkTarget.aim(me, it.moveTo, this.terrain);
    let mx = 0;
    let mz = 0;
    let remaining = Infinity;
    if (it.move) {
      mx = it.move.x;
      mz = it.move.z;
    } else if (me.moveTarget) {
      const dx = me.moveTarget.x - me.x;
      const dz = me.moveTarget.z - me.z;
      remaining = Math.hypot(dx, dz);
      if (remaining < 0.15) me.moveTarget = null;
      else {
        mx = dx / remaining;
        mz = dz / remaining;
      }
    }
    // Stopped on an attack: stand (a clicked spot is kept, walking carries on when the stop ends) facing the aim.
    const paused = this.atkRootT > 0;
    const walking = !paused && (mx !== 0 || mz !== 0);
    let moving = !paused && me.walkStep(mx, mz, remaining, dt, this.terrain);
    // The kraken's whirlpool pulls us as it pulls us on the server (sim/kraken.ts), walking or not.
    if (this.hazards.length && suctionStep(me, this.hazards, this.time, dt, this.terrain)) moving = true;
    if (!paused) this.walkTarget.check(me, dt);
    if (it.basic || it.skills.length) {
      this.faceLockT = 0.25;
    }
    if (this.faceLockT > 0 || paused) me.face(it.aim.x - me.x, it.aim.z - me.z);
    else if (walking) me.face(mx, mz);
    me.moving = moving;
    return walking ? { x: mx, z: mz } : null;
  }

  // ------------------------------------------------------------ actions (the server decides)

  respawn(): void { this.send({ t: 'act', a: 'respawn' }); }
  rest(): void { this.send({ t: 'act', a: 'rest' }); }
  useWarp(): void { this.send({ t: 'act', a: 'warp' }); }
  openChest(id: string): void { this.send({ t: 'act', a: 'chest', id }); }
  useShrine(id: string): void { this.send({ t: 'act', a: 'shrine', id }); }
  pickup(lootId: number): void { this.send({ t: 'act', a: 'pickup', id: lootId }); }
  equip(i: number, slot?: EquipSlot): void { this.send({ t: 'act', a: 'equip', i, slot }); }
  unequip(slot: EquipSlot): void { this.send({ t: 'act', a: 'unequip', slot }); }
  drop(i: number): void { this.send({ t: 'act', a: 'drop', i }); }
  buyPotion(kind: PotionKind, size: PotionSize, n: number): void { this.send({ t: 'act', a: 'buy', kind, size, n }); }
  buyReturnScroll(n: number): void { this.send({ t: 'act', a: 'buyScroll', n }); }
  cosWear(slot: CosSlot, id: string | null): void { this.send({ t: 'act', a: 'cosWear', slot, id }); }
  toggleMount(): void { this.send({ t: 'act', a: 'mount' }); }
  useReturnScroll(): void { this.pendingRecall = true; }
  useBuffScroll(kind: BuffScroll): void { this.send({ t: 'act', a: 'useBuff', stone: kind }); }
  openBox(slot: number, all: boolean): void { this.send({ t: 'act', a: 'openBox', slot, all }); }
  useOrbItem(slot: number): void { this.send({ t: 'act', a: 'useOrbItem', slot }); }
  useMegaphone(text: string, links?: ChatLinkRef[]): void { this.send({ t: 'act', a: 'megaphone', text, ...(links?.length ? { links } : {}) }); }
  dailyOpen(): void { this.send({ t: 'act', a: 'daily' }); }
  dailyMakeup(day: number): void { this.send({ t: 'act', a: 'dailyMakeup', day }); }
  leaderboard(q: LbQuery): void { this.send({ t: 'act', a: 'leaderboard', q }); }
  sortBag(key: SortKey, desc: boolean): void { this.send({ t: 'act', a: 'sort', key, desc }); }
  dmgMeter(op: 'open' | 'close' | 'reset'): void { this.send({ t: 'act', a: 'dmeter', op }); }
  admin(op: AdminOp): void { this.send({ t: 'act', a: 'admin', ...op }); }
  moveInBag(from: number, to: number): void { this.send({ t: 'act', a: 'move', from, to }); }
  setAuto(on: boolean): void { this.send({ t: 'act', a: 'auto', on }); }
  setLootFilter(filter: LootFilter): void {
    // Like Sim.setLootFilter: the pet's own ticks (if any) and its switch stay as they are.
    const cur = this.me.lootFilter;
    this.showFilter({ ...filter, ...(cur.pet ? { pet: cur.pet } : {}), ...(cur.petOff ? { petOff: true } : {}) });
    this.send({ t: 'act', a: 'lootFilter', filter });
  }
  setPetLootFilter(filter: PetLootFilter, on: boolean): void {
    const { petOff: _was, ...rest } = this.me.lootFilter;
    this.showFilter({ ...rest, pet: filter, ...(on ? {} : { petOff: true }) });
    this.send({ t: 'act', a: 'petLootFilter', filter, on });
  }
  /** Show a filter change right away; snapshots sent before the server saw it would otherwise flip it back. */
  private showFilter(filter: LootFilter): void {
    this.me.lootFilter = filter;
    this.filterPending = true;
    this.heldFilter = null;
    setTimeout(() => {
      this.filterPending = false;
      if (this.heldFilter) this.me.lootFilter = this.heldFilter;
      this.heldFilter = null;
    }, 800);
  }
  setAutoSettings(settings: AutoSettings): void {
    this.me.autoSettings = settings;
    this.autoSetPending = true;
    this.heldAutoSettings = null;
    setTimeout(() => {
      this.autoSetPending = false;
      if (this.heldAutoSettings) this.me.autoSettings = this.heldAutoSettings;
      this.heldAutoSettings = null;
    }, 800);
    this.send({ t: 'act', a: 'autoSettings', settings });
  }
  learnSkill(id: string): void { this.send({ t: 'act', a: 'skillLearn', id }); }
  refundSkill(id: string, all = false): void { this.send(all ? { t: 'act', a: 'skillRefund', id, all } : { t: 'act', a: 'skillRefund', id }); }
  resetSkills(): void { this.send({ t: 'act', a: 'skillReset' }); }
  wearSkill(slot: WearSlot, id: string | null): void { this.send({ t: 'act', a: 'skillWear', slot, id }); }
  sell(i: number, n?: number): void { this.send({ t: 'act', a: 'sell', i, n }); }
  splitInBag(from: number, to: number, n: number): void { this.send({ t: 'act', a: 'split', from, to, n }); }
  stashSplit(from: 'bag' | 'stash', i: number, to: 'bag' | 'stash', j: number, n: number): void {
    this.send({ t: 'act', a: 'stashSplit', from, i, to, j, n });
  }
  buyBack(i: number, uid: string): void { this.send({ t: 'act', a: 'buyBack', i, uid }); }
  sellAllOfRarity(rarity: Rarity): void { this.send({ t: 'act', a: 'sellRarity', rarity }); }
  sellMany(picks: SellPick[]): void { this.send({ t: 'act', a: 'sellMany', picks }); }
  stashPut(i: number, to: number): void { this.send({ t: 'act', a: 'stashPut', i, to }); }
  stashTake(i: number, to: number): void { this.send({ t: 'act', a: 'stashTake', i, to }); }
  stashMove(from: number, to: number): void { this.send({ t: 'act', a: 'stashMove', from, to }); }
  stashSort(key: SortKey, desc: boolean): void { this.send({ t: 'act', a: 'stashSort', key, desc }); }
  stashBuyRow(): void { this.send({ t: 'act', a: 'stashBuy' }); }
  bagExpand(tab: BagTab, pay: BagPay, price: number): void { this.send({ t: 'act', a: 'bagExpand', tab, pay, price }); }
  stashGold(amount: number): void { this.send({ t: 'act', a: 'stashGold', amount }); }

  enhance(uid: string, protect: boolean): Promise<EnhanceOutcome> {
    const req = ++this.enhanceReq;
    this.send({ t: 'act', a: 'enhance', uid, protect, req });
    return new Promise((resolve) => {
      this.enhanceWait.set(req, resolve);
      setTimeout(() => {
        if (this.enhanceWait.delete(req)) resolve(null);
      }, 5000);
    });
  }

  reroll(uid: string, kind: RerollKind, locks?: number[]): Promise<Item | null> {
    const req = ++this.enhanceReq;
    this.send({ t: 'act', a: 'reroll', uid, kind, req, ...(locks?.length ? { locks } : {}) });
    return this.waitItem(req);
  }

  drill(uid: string): Promise<Item | null> {
    const req = ++this.enhanceReq;
    this.send({ t: 'act', a: 'drill', uid, req });
    return this.waitItem(req);
  }

  /** The item a blacksmith answer (`rerolled` / `drilled`) with this req carries, or null after 5 s. */
  private waitItem(req: number): Promise<Item | null> {
    return new Promise((resolve) => {
      this.rerollWait.set(req, resolve);
      setTimeout(() => {
        if (this.rerollWait.delete(req)) resolve(null);
      }, 5000);
    });
  }

  socketCard(uid: string, card: string, i?: number): void {
    this.send(i === undefined ? { t: 'act', a: 'socketCard', uid, card } : { t: 'act', a: 'socketCard', uid, card, i });
  }

  unsocketCard(uid: string, i: number): void {
    this.send({ t: 'act', a: 'unsocketCard', uid, i });
  }

  /** Card fusion answers (`fused`) by req. */
  private fuseWait = new Map<number, (card: string | null) => void>();

  fuseCards(cards: string[]): Promise<string | null> {
    const req = ++this.enhanceReq;
    this.send({ t: 'act', a: 'fuseCards', cards, req });
    return new Promise((resolve) => {
      this.fuseWait.set(req, resolve);
      setTimeout(() => {
        if (this.fuseWait.delete(req)) resolve(null);
      }, 5000);
    });
  }

  market(call: MarketCall): Promise<MarketReply> {
    const req = ++this.marketReq;
    this.send({ t: 'act', req, ...call });
    return new Promise((resolve) => {
      this.marketWait.set(req, resolve);
      setTimeout(() => {
        if (this.marketWait.delete(req)) resolve({ ok: false, msg: 'ตลาดไม่ตอบ ลองใหม่อีกครั้ง' });
      }, 8000);
    });
  }

  crystalMarket(call: CrystalCall): Promise<CrystalReply> {
    const req = ++this.crystalReq;
    this.send({ t: 'act', a: 'cmk', req, call });
    return new Promise((resolve) => {
      this.crystalWait.set(req, resolve);
      setTimeout(() => {
        if (this.crystalWait.delete(req)) resolve({ ok: false, msg: 'ตลาดไม่ตอบ ลองใหม่อีกครั้ง' });
      }, 8000);
    });
  }

  cashBuy(id: string, qty: number, price: number): Promise<{ ok: boolean; msg: string }> {
    const req = ++this.cashReq;
    this.send({ t: 'act', a: 'cashBuy', req, id, qty, price });
    return this.cashAnswer(req);
  }

  topupNew(p: { crystals: number; bonus: number; baht: number }): Promise<{ ok: boolean; msg: string }> {
    const req = ++this.cashReq;
    this.send({ t: 'act', a: 'topupNew', req, crystals: p.crystals, bonus: p.bonus, baht: p.baht });
    return this.cashAnswer(req);
  }

  topupCancel(id: number): Promise<{ ok: boolean; msg: string }> {
    const req = ++this.cashReq;
    this.send({ t: 'act', a: 'topupCancel', req, id });
    return this.cashAnswer(req);
  }

  redeem(code: string): Promise<{ ok: boolean; msg: string }> {
    const req = ++this.cashReq;
    this.send({ t: 'act', a: 'redeem', req, code: code.slice(0, 64) });
    return this.cashAnswer(req);
  }

  /** Waits for the answer (`cashBuy` / `topupRes` / `redeemRes`) to request `req`. */
  private cashAnswer(req: number): Promise<{ ok: boolean; msg: string }> {
    return new Promise((resolve) => {
      this.cashWait.set(req, resolve);
      setTimeout(() => {
        if (this.cashWait.delete(req)) resolve({ ok: false, msg: 'แคชช็อปไม่ตอบ ลองใหม่อีกครั้ง' });
      }, 8000);
    });
  }

  mail(call: MailCall): Promise<MailReply> {
    const req = ++this.mailReq;
    this.send({ t: 'act', req, ...call });
    return new Promise((resolve) => {
      this.mailWait.set(req, resolve);
      setTimeout(() => {
        if (this.mailWait.delete(req)) resolve({ ok: false, msg: 'กล่องจดหมายไม่ตอบ ลองใหม่อีกครั้ง' });
      }, 8000);
    });
  }

  report(topic: string, text: string): Promise<ReportReply> {
    const req = ++this.reportReq;
    this.send({ t: 'act', req, a: 'reportSend', topic, text });
    return new Promise((resolve) => {
      this.reportWait.set(req, resolve);
      setTimeout(() => {
        if (this.reportWait.delete(req)) resolve({ ok: false, msg: 'server ไม่ตอบ ลองใหม่อีกครั้ง' });
      }, 8000);
    });
  }

  chat(text: string, party = false, links?: ChatLinkRef[]): void {
    this.send({ t: 'chat', text, ...(party ? { ch: 'party' as const } : {}), ...(links?.length ? { links } : {}) });
  }

  partyCreate(): void { this.send({ t: 'act', a: 'partyCreate' }); }
  partyInvite(name: string): void { this.send({ t: 'act', a: 'partyInvite', name }); }
  partyAnswer(party: number, yes: boolean): void { this.send({ t: 'act', a: 'partyAnswer', party, yes }); }
  partyLeave(): void { this.send({ t: 'act', a: 'partyLeave' }); }
  partyKick(charId: number): void { this.send({ t: 'act', a: 'partyKick', charId }); }
  setPartyBlock(on: boolean): void { this.send({ t: 'act', a: 'partyBlock', on }); }
  tradeRequest(name: string): void { this.send({ t: 'act', a: 'tradeRequest', name }); }
  roomOpen(keys: number, quest = false): void { this.send({ t: 'act', a: 'roomOpen', keys, ...(quest ? { quest } : {}) }); }
  questAccept(boss: string): void { this.send({ t: 'act', a: 'questAccept', boss }); }
  questTurnIn(boss: string): void { this.send({ t: 'act', a: 'questTurnIn', boss }); }
  gearAccept(id: string): void { this.send({ t: 'act', a: 'gearAccept', id }); }
  gearTurnIn(id: string): void { this.send({ t: 'act', a: 'gearTurnIn', id }); }
  tutAccept(step: TutStep): void { this.send({ t: 'act', a: 'tutAccept', step }); }
  albumRegister(card: CardId): void { this.send({ t: 'act', a: 'albumRegister', card }); }
  tutTurnIn(step: TutStep): void { this.send({ t: 'act', a: 'tutTurnIn', step }); }
  floorTurnIn(): void { this.send({ t: 'act', a: 'floorTurnIn' }); }
  floorTravel(): void { this.send({ t: 'act', a: 'floorTravel' }); }
  warpTravel(floor: number): void { this.send({ t: 'act', a: 'warpTravel', floor }); }
  buyPhoenix(n: number): void { this.send({ t: 'act', a: 'buyPhoenix', n }); }
  roomRevive(): void { this.send({ t: 'act', a: 'roomRevive' }); }
  roomLeave(): void { this.send({ t: 'act', a: 'roomLeave' }); }
  zoneReady(): void { this.send({ t: 'act', a: 'zoneReady' }); }
  roomAnswer(id: number, yes: boolean): void { this.send({ t: 'act', a: 'roomAnswer', id, yes }); }
  roomStart(): void { this.send({ t: 'act', a: 'roomStart' }); }
  roomCancel(): void { this.send({ t: 'act', a: 'roomCancel' }); }
  tradeAnswer(from: number, yes: boolean): void { this.send({ t: 'act', a: 'tradeAnswer', from, yes }); }
  tradeAdd(slot: number, n?: number): void { this.send(n === undefined ? { t: 'act', a: 'tradeAdd', slot } : { t: 'act', a: 'tradeAdd', slot, n }); }
  tradeRemove(slot: number): void { this.send({ t: 'act', a: 'tradeRemove', slot }); }
  tradeGold(amount: number): void { this.send({ t: 'act', a: 'tradeGold', amount }); }
  tradeConfirm(ver: number): void { this.send({ t: 'act', a: 'tradeConfirm', ver }); }
  tradeCancel(): void { this.send({ t: 'act', a: 'tradeCancel' }); }
  setTradeBlock(on: boolean): void { this.send({ t: 'act', a: 'tradeBlock', on }); }
  whisper(to: string, text: string, links?: ChatLinkRef[]): void { this.send({ t: 'chat', text, ch: 'whisper', to, ...(links?.length ? { links } : {}) }); }
  friendRequest(name: string): void { this.send({ t: 'act', a: 'friendRequest', name }); }
  friendAnswer(acc: number, yes: boolean): void { this.send({ t: 'act', a: 'friendAnswer', acc, yes }); }
  friendCancel(acc: number): void { this.send({ t: 'act', a: 'friendCancel', acc }); }
  friendRemove(acc: number): void { this.send({ t: 'act', a: 'friendRemove', acc }); }
  friendBlock(name: string): void { this.send({ t: 'act', a: 'friendBlock', name }); }
  friendUnblock(acc: number): void { this.send({ t: 'act', a: 'friendUnblock', acc }); }
  friendList(): void { this.send({ t: 'act', a: 'friendList' }); }
  chList(): void { this.send({ t: 'act', a: 'chList' }); }
  chSwitch(ch: number): void { this.send({ t: 'act', a: 'chSwitch', ch }); }
  chJoin(name: string): void { this.send({ t: 'act', a: 'chJoin', name }); }
  partySearch(q: string): Promise<PartyFound[]> {
    const req = ++this.partyReq;
    this.send({ t: 'act', a: 'partySearch', q, req });
    return new Promise((resolve) => {
      this.partyWait.set(req, resolve);
      setTimeout(() => {
        if (this.partyWait.delete(req)) resolve([]);
      }, 5000);
    });
  }

  npcDistance(id: NpcId): number {
    const n = this.terrain.npcPos[id];
    return n ? Math.hypot(this.me.x - n.x, this.me.z - n.z) : Infinity;
  }
}

/** Draws every orb with the server-wide look (ignored if it doesn't check out, keeping the current one). */
/** The server-wide cosmetic tuning (missing from an older server = the code defaults). */
function useCosTuning(v: unknown): void {
  applyCosTuning(v === undefined ? {} : checkCosTuning(v, false).tuning ?? {});
}

/** The server's per-facing animation fixes (src/shared/animTuning.ts), used by every character drawn from now on. */
function useAnimTuning(v: unknown): void {
  applyAnimTuning(checkAnimTuning(v, false).tuning ?? {});
}

/** The server's card tuning (src/shared/cardTuning.ts), so card tooltips (effects, sell price) match /admin. */
function useCardTuning(v: unknown): void {
  applyCardTuning(v === undefined ? {} : checkCardTuning(v, false).tuning ?? {});
}

/** The server's game balance (class stats, tier tables), so tooltips and the blacksmith's odds match it. */
function useBalance(v: unknown): void {
  applyBalance(v === undefined ? {} : checkBalance(v, false).tuning ?? {});
  applySlotVars();
}

function useOrbLook(v: unknown): void {
  const look = v === undefined ? undefined : checkOrbLook(v).look;
  if (look) applyOrbLook(look);
}

/** The orb looks in the shop (src/shared/orbItems.ts), checked again; they become cosmetics of slot 'orb'. */
function useOrbItems(v: unknown): void {
  if (!Array.isArray(v)) return;
  registerOrbItems(checkOrbItems({ next: 1, items: v }, false).items?.items ?? []);
}

const NO_ORBS: readonly number[] = [];

/**
 * Takes a player's enhancement orbs from the snapshot. Keeps the old array while nothing changed, so
 * the orb view (which rebuilds when the array changes) only rebuilds when the gear really changed.
 */
function setOrbs(p: Player, codes: unknown): void {
  if (!Array.isArray(codes) || !codes.length) {
    if (p.orbs.length) p.orbs = NO_ORBS;
    return;
  }
  const cur = p.orbs;
  if (cur.length === codes.length && codes.every((c, i) => c === cur[i])) return;
  p.orbs = codes.filter(validOrbCode).slice(0, EQUIP_SLOTS.length);
}

/** Takes a player's cosmetics from the snapshot, keeping the old object while nothing changed. */
function setCos(p: Player, codes: unknown): void {
  const now = cosFromCodes(codes);
  const was = cosCodes(p.cosmetics);
  const next = cosCodes(now);
  if (was.length !== next.length || was.some((c, i) => c !== next[i])) p.cosmetics = now;
}
