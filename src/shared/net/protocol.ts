// WebSocket messages between the browser and the game server (JSON). The server runs the
// simulation; clients send their input and get snapshots of what is near them plus SimEvents.
import type { AdminModeState, AdminOp } from '../adminMode';
import type { CharLook } from '../data/charLook';
import type { MeterSnap } from '../sim/dmgMeter';
import type { SellPick } from '../sim/Sim';
import type { AutoTally, GearPick } from '../sim/autoTally';
import type { SkillSlot, WearSlot } from '../data/classes';
import type { WaveSnap } from '../waveGame';
import type { ShrineSnap } from '../treasure';
import type { SkillBook } from '../skillBook';
import type { BagEntry, BuffScroll, ClassId, EquipSlot, Item, PotionKind, PotionSize, Rarity, Stats, Vec2 } from '../types';
import type { BagPay, BagSlots, BagTab } from '../bagTabs';
import type { LootKind } from '../sim/Loot';
import type { ShotArt } from '../data/monsters';
import type { SimEvent } from '../sim/types';
import type { AutoSettings, Buffs, BuybackEntry, LootFilter, PetLootFilter, PotionSelect, SortKey } from '../sim/Player';
import type { EnhanceResult } from '../data/enhance';
import type { RerollKind } from '../data/reroll';
import type { OrbLook } from '../orbLook';
import type { OrbItem } from '../orbItems';
import type { CosTuning } from '../cosTuning';
import type { AnimTuning } from '../animTuning';
import type { CardTuning } from '../cardTuning';
import type { BalanceTuning } from '../balance';
import type { DailyView } from '../daily';
import type { QuestView } from '../dailyQuests';
import type { Got } from '../claimGot';
import type { LbPublic, LbQuery, LbView } from '../leaderboard';
import type { NewsView } from '../news';
import type { StashData } from '../sim/stash';
import type { Hazard } from '../sim/volcanoHeart';
import type { ChatLink, ChatLinkRef } from '../chatLinks';
import type { MarketCall, MarketReply } from '../sim/market';
import type { CrystalCall, CrystalReply } from '../crystalMarket';
import type { MailCall, MailReply } from '../mail';
import type { ReportCall, ReportReply } from '../reports';
import type { PartyFound, PartySnap } from '../party';
import type { TradeView } from '../trade';
import type { FriendsView } from '../friends';
import type { TutorialData, TutStep } from '../tutorial';
import type { RoomLobbyView, RoomSnap } from '../bossRoom';
import type { ChannelsView } from '../channels';
import type { CosSlot } from '../data/cosmetics';
import type { CashCatalog, CashState } from '../cashShop';
import type { TopupView } from '../topup';

export const WS_PATH = '/ws';
/** Server simulation rate and how often it sends snapshots. */
export const TICK_HZ = 30;
export const SNAPSHOT_HZ = 15;
/** Clients send their input this often. */
export const INPUT_HZ = 30;
/** Only things this close to a player are sent to them. */
export const INTEREST_RADIUS = 34;
export const CHAT_MAX = 120;
/** Clients measure their round trip with a ping this often; the server ignores pings arriving faster than a quarter of it. */
export const PING_MS = 2000;
/** Longest GPU name a client may report (longer ones are cut). */
export const GPU_NAME_MAX = 200;

/** True for WebGL renderers that draw on the CPU: hardware acceleration is off or the GPU is blocklisted. */
export function isSoftwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|microsoft basic render|software/i.test(name);
}

// ------------------------------------------------------------ client → server

export interface InputMsg {
  t: 'input';
  /** Where the client walked its character. Left out while the client follows the server (dash, knockback). */
  pos?: Vec2;
  /** Counts up with every input message, so the server can say which one its position answers (PrivateSnap.ack). */
  seq?: number;
  /**
   * The last PrivateSnap.epoch the client saw: a `pos` from before the server moved the character at once (respawn,
   * warp circle, the mage's Warp) is refused. Older clients never send it (their positions are checked as before).
   */
  epoch?: number;
  move: Vec2 | null;
  aim: Vec2;
  basic: boolean;
  skills: SkillSlot[];
  /**
   * `skills` are asks for a cast (OnlineBackend.askCasts), each sent once and maybe a moment before the cooldown is up:
   * the server keeps each until it casts or AttackRootConfig.castEarly + 0.1 s passes. Left out = held keys (as before).
   */
  ask?: boolean;
  /** With `ask`: the asked slots the browser stood still for right away (the server's stop starts with this message). */
  stop?: SkillSlot[];
  /** One-shot actions pressed since the last input message. */
  dash: boolean;
  potion: 'hp' | 'mp' | null;
  /** Start casting a return scroll. */
  recall?: boolean;
  /**
   * The clicked spot the client is walking to (left out = none). If the inputs stop (hidden tab) the
   * server walks the rest of the way itself (Balance.walkHidden). Older clients never send it.
   */
  to?: Vec2;
}

export type ActionMsg =
  | { t: 'act'; a: 'respawn' }
  // Admin mode (src/shared/adminMode.ts): owner / GM only, the server checks the role on every call.
  | ({ t: 'act'; a: 'admin' } & AdminOp)
  | { t: 'act'; a: 'rest' }
  // Step through the warp circle you stand at (Sim.useWarp checks alive + range).
  | { t: 'act'; a: 'warp' }
  // Treasure chests and shrines (docs/systems/chests-shrines.md): open chest `id` / touch shrine `id` of this map (Sim checks all).
  | { t: 'act'; a: 'chest'; id: string }
  | { t: 'act'; a: 'shrine'; id: string }
  | { t: 'act'; a: 'pickup'; id: number }
  | { t: 'act'; a: 'equip'; i: number; slot?: EquipSlot }
  | { t: 'act'; a: 'unequip'; slot: EquipSlot }
  | { t: 'act'; a: 'drop'; i: number }
  | { t: 'act'; a: 'buy'; kind: PotionKind; size: PotionSize; n: number }
  /** Buy `n` return scrolls from the merchant. */
  | { t: 'act'; a: 'buyScroll'; n: number }
  /** Uses one EXP or drop scroll from the bag (Sim.useBuffScroll). */
  | { t: 'act'; a: 'useBuff'; stone: BuffScroll }
  /** Opens the mystery box in bag slot `slot`: one, or the whole stack with `all` (Sim.openBox; the server rolls). */
  | { t: 'act'; a: 'openBox'; slot: number; all: boolean }
  /** Gives the orb of the orb item in bag slot `slot` to the account (Sim.useOrbItem). */
  | { t: 'act'; a: 'useOrbItem'; slot: number }
  /** Announces `text` to the whole server with a megaphone from the bag (server checks length, Guest and the cooldown). */
  | { t: 'act'; a: 'megaphone'; text: string; /** Item links, as in `chat`. */ links?: ChatLinkRef[] }
  /** Cash shop: buy `qty` of item `id` at `price` crystals each, the price the buyer saw (src/shared/cashShop.ts; the server checks everything). Answered with `cashBuy`. */
  | { t: 'act'; a: 'cashBuy'; req: number; id: string; qty: number; price: number }
  /** Top-up by PromptPay: ask for a cash shop package as the player saw it (src/shared/topup.ts; the server checks it is on sale now). Answered with `topupRes`. */
  | { t: 'act'; a: 'topupNew'; req: number; crystals: number; bonus: number; baht: number }
  /** Cancel this account's open top-up request `id`. Answered with `topupRes`. */
  | { t: 'act'; a: 'topupCancel'; req: number; id: number }
  /** Redeem code (src/shared/redeem.ts): the code as typed (the server cleans and checks it). Answered with `redeemRes`. */
  | { t: 'act'; a: 'redeem'; req: number; code: string }
  /** Daily login: show this month's calendar / make up an earlier missed day of this month (the server checks). */
  | { t: 'act'; a: 'daily' }
  | { t: 'act'; a: 'dailyMakeup'; day: number }
  | { t: 'act'; a: 'leaderboard'; q: LbQuery }
  | { t: 'act'; a: 'sort'; key: SortKey; desc: boolean }
  /** The damage meter window opened / closed, or its numbers reset (docs/systems/dmg-meter.md); the server checks who may. */
  | { t: 'act'; a: 'dmeter'; op: 'open' | 'close' | 'reset' }
  | { t: 'act'; a: 'move'; from: number; to: number }
  /** Auto Play on/off. The server plays it, so it keeps farming while the browser tab is hidden. */
  | { t: 'act'; a: 'auto'; on: boolean }
  | { t: 'act'; a: 'lootFilter'; filter: LootFilter }
  /** The pet's own pickup ticks (owner 2026-11-29) and the player's "Auto สัตว์เลี้ยงเก็บของ" switch. */
  | { t: 'act'; a: 'petLootFilter'; filter: PetLootFilter; on: boolean }
  | { t: 'act'; a: 'autoSettings'; settings: AutoSettings }
  /** Skill window (owner 2026-11-14): learn / rank up a skill for one point, take one point back, or wear a learned skill (null = take off). */
  | { t: 'act'; a: 'skillLearn'; id: string }
  | { t: 'act'; a: 'skillRefund'; id: string; all?: boolean }
  | { t: 'act'; a: 'skillReset' }
  | { t: 'act'; a: 'skillWear'; slot: WearSlot; id: string | null }
  /** `n` = sell only that many from a potion/stone stack (omitted = the whole slot). */
  | { t: 'act'; a: 'sell'; i: number; n?: number }
  /** Shift+drag in the bag: move `n` of the stack in `from` onto slot `to` (empty or the same stack). */
  | { t: 'act'; a: 'split'; from: number; to: number; n: number }
  /** Shift+drag touching the stash: `from`/`to` name the list ('bag' or 'stash'), `i`/`j` the slots. */
  | { t: 'act'; a: 'stashSplit'; from: 'bag' | 'stash'; i: number; to: 'bag' | 'stash'; j: number; n: number }
  | { t: 'act'; a: 'buyBack'; i: number; uid: string }
  | { t: 'act'; a: 'sellRarity'; rarity: Rarity }
  | { t: 'act'; a: 'sellMany'; picks: SellPick[] }
  /** `protect` = use a protection stone if a fail would drop the level. */
  | { t: 'act'; a: 'enhance'; uid: string; protect?: boolean; req: number }
  /** Blacksmith reroll (see Sim.reroll); answered with `rerolled`. */
  | { t: 'act'; a: 'reroll'; uid: string; kind: RerollKind; req: number; /** Lines kept by stat lock stones (missing = none). */ locks?: number[] }
  /** Blacksmith drilling (see Sim.drill); answered with `drilled`. */
  | { t: 'act'; a: 'drill'; uid: string; req: number }
  /**
   * A card from the bag into the first empty socket of worn or bag gear (Sim.socketCard), from anywhere; with `i` into
   * socket `i`, breaking a card already there.
   */
  | { t: 'act'; a: 'socketCard'; uid: string; card: string; i?: number }
  /** Takes the card out of socket `i`: the card breaks (Sim.unsocketCard). */
  | { t: 'act'; a: 'unsocketCard'; uid: string; i: number }
  /** Blacksmith card fusion: 3 cards of one rarity and floor (Sim.fuseCards); answered with `fused`. */
  | { t: 'act'; a: 'fuseCards'; cards: string[]; req: number }
  /** Stash (warehouse keeper). `to` = target slot, or -1 for wherever it fits. */
  | { t: 'act'; a: 'stashPut'; i: number; to: number }
  | { t: 'act'; a: 'stashTake'; i: number; to: number }
  | { t: 'act'; a: 'stashMove'; from: number; to: number }
  | { t: 'act'; a: 'stashSort'; key: SortKey; desc: boolean }
  | { t: 'act'; a: 'stashBuy' }
  /** Buys the next slots of a bag tab (hidden until /admin opens it): `price` is the price the player saw, in `pay`. */
  | { t: 'act'; a: 'bagExpand'; tab: BagTab; pay: BagPay; price: number }
  /** amount > 0 deposits gold, < 0 withdraws it. */
  | { t: 'act'; a: 'stashGold'; amount: number }
  /** Market broker (consignment market). The server answers each with a `market` message of the same `req`. */
  | ({ t: 'act'; req: number } & MarketCall)
  /** Crystal market at the crystal merchant (server/crystal-market.ts). Answered with a `cmk` message of the same `req`. */
  | { t: 'act'; a: 'cmk'; req: number; call: CrystalCall }
  /** Mailbox (server/mail.ts). Answered with a `mail` message of the same `req`. */
  | ({ t: 'act'; req: number } & MailCall)
  /** Bug report / feedback (server/reports.ts). Answered with a `report` message of the same `req`. */
  | ({ t: 'act'; req: number } & ReportCall)
  // Party (server/party.ts). Members are named by character id, the target of an invite by character name.
  | { t: 'act'; a: 'partyCreate' }
  | { t: 'act'; a: 'partyInvite'; name: string }
  | { t: 'act'; a: 'partyAnswer'; party: number; yes: boolean }
  | { t: 'act'; a: 'partyLeave' }
  | { t: 'act'; a: 'partyKick'; charId: number }
  /** Online, non-guest characters whose name holds `q`; answered with `partyFound` of the same `req`. */
  | { t: 'act'; a: 'partySearch'; q: string; req: number }
  /** The "don't accept party invites" setting (kept by the browser, sent on joining and when changed). */
  | { t: 'act'; a: 'partyBlock'; on: boolean }
  // Trade (server/trade.ts). A request names the target by character name, an answer the asker by character id.
  | { t: 'act'; a: 'tradeRequest'; name: string }
  | { t: 'act'; a: 'tradeAnswer'; from: number; yes: boolean }
  /** Offers bag slot `slot`; `n` = only that many of a potion/stone stack (omitted = all of it). */
  | { t: 'act'; a: 'tradeAdd'; slot: number; n?: number }
  | { t: 'act'; a: 'tradeRemove'; slot: number }
  | { t: 'act'; a: 'tradeGold'; amount: number }
  /** `ver` = the `ver` of the TradeView the player was looking at. */
  | { t: 'act'; a: 'tradeConfirm'; ver: number }
  | { t: 'act'; a: 'tradeCancel' }
  /** The "don't accept trade requests" setting (kept by the browser, sent on joining and when changed). */
  | { t: 'act'; a: 'tradeBlock'; on: boolean }
  // Friends (server/friends.ts), saved per account. A request or a block names a character, everything else the account id.
  | { t: 'act'; a: 'friendRequest'; name: string }
  | { t: 'act'; a: 'friendAnswer'; acc: number; yes: boolean }
  | { t: 'act'; a: 'friendCancel'; acc: number }
  | { t: 'act'; a: 'friendRemove'; acc: number }
  | { t: 'act'; a: 'friendBlock'; name: string }
  | { t: 'act'; a: 'friendUnblock'; acc: number }
  /** Asks for a fresh `friends` view (opening the window). */
  | { t: 'act'; a: 'friendList' }
  // Channels (server/channels.ts): ask for the channel window's list, switch to channel `ch` of this map,
  // or go to the channel of the friend / party member named `name` (same map only).
  | { t: 'act'; a: 'chList' }
  | { t: 'act'; a: 'chSwitch'; ch: number }
  | { t: 'act'; a: 'chJoin'; name: string }
  // Boss rooms (server/bossRooms.ts): put `keys` keys into the summoner you stand next to, answer an invite, start or call off.
  /** `quest`: use the bound quest key instead (×1, not used up; `keys` is ignored). */
  | { t: 'act'; a: 'roomOpen'; keys: number; quest?: boolean }
  // The Seeker's key quests (Sim.questAccept / questTurnIn): `boss` is the boss's monster id.
  | { t: 'act'; a: 'questAccept'; boss: string }
  | { t: 'act'; a: 'questTurnIn'; boss: string }
  // The Seeker's gear quests (Sim.gearAccept / gearTurnIn): `id` is a gear quest id (src/shared/gearQuests.ts).
  | { t: 'act'; a: 'gearAccept'; id: string }
  | { t: 'act'; a: 'gearTurnIn'; id: string }
  // Tutorial quests (Sim.tutAccept / tutTurnIn, src/shared/tutorial.ts): `step` is a tutorial step id.
  | { t: 'act'; a: 'tutAccept'; step: TutStep }
  // Card album (src/shared/cardAlbum.ts): register one card from the bag (it is used up). Not for a guest.
  | { t: 'act'; a: 'albumRegister'; card: string }
  | { t: 'act'; a: 'tutTurnIn'; step: TutStep }
  // The navigator in nexus_city (Sim.floorTurnIn / floorTravel, src/shared/floorGate.ts): hand in the quest that
  // opens floor 2, and be taken up to the harbour.
  | { t: 'act'; a: 'floorTurnIn' }
  | { t: 'act'; a: 'floorTravel' }
  // The warp gate in a floor's town (Sim.warpTravel, src/shared/warpGate.ts): go to that floor's town.
  | { t: 'act'; a: 'warpTravel'; floor: number }
  /** Buy `n` phoenix feathers from the merchant. */
  | { t: 'act'; a: 'buyPhoenix'; n: number }
  /** Dead in a boss room: get up where you fell, for one phoenix feather. */
  | { t: 'act'; a: 'roomRevive' }
  | { t: 'act'; a: 'roomLeave' }
  /** The map is up after a zone change (the loading screen is gone): a boss room / wave run may start its countdown sooner. */
  | { t: 'act'; a: 'zoneReady' }
  | { t: 'act'; a: 'roomAnswer'; id: number; yes: boolean }
  | { t: 'act'; a: 'roomStart' }
  | { t: 'act'; a: 'roomCancel' }
  /** Cosmetics (src/shared/data/cosmetics.ts): wear an owned one in its slot, or take it off (`id` null). */
  | { t: 'act'; a: 'cosWear'; slot: CosSlot; id: string | null }
  /** Get on the worn mount, or off it. */
  | { t: 'act'; a: 'mount' };

/** Close code the browser uses when the player leaves on purpose (leaves the party at once, no grace time). */
export const WS_CLOSE_QUIT = 4000;
/**
 * Close code the browser uses when the page itself goes away (tab or browser closed, reload, another
 * site): like a dropped connection (party place and spot kept a while) but Auto does not farm on —
 * the character leaves the world at once (owner 2026-11-17).
 */
export const WS_CLOSE_PAGE_GONE = 4001;
/** Close code for "the browser closed it itself: no answer for too long". Only reported back in RejoinInfo, never sent. */
export const WS_CLOSE_STALE = 4002;

/**
 * Sent with `join` by a browser reconnecting on its own after its connection dropped: only for the
 * server log (why do connections drop?). `code` = the close code the browser saw, `downMs` = how long
 * it was cut off, `tries` = attempts so far, `hiddenMs` = how long the tab had been hidden when it
 * dropped (absent = visible), `stale` = the browser closed it itself (no pong for too long).
 */
export interface RejoinInfo { code?: number; downMs?: number; tries?: number; hiddenMs?: number; stale?: boolean }

export type ClientMsg =
  /**
   * `delta: 1` = this browser understands snapshots that leave out what it already has (see
   * PlayerSnap / MonsterSnap / PrivateSnap). Without it (a tab opened before the update) every snapshot is whole.
   */
  | { t: 'join'; token: string; characterId: number; delta?: 1; back?: RejoinInfo; previewMap?: string }
  | InputMsg
  | ActionMsg
  /**
   * `ch: 'party'` = to the party only; `ch: 'whisper'` = only to the online character named `to`.
   * `links`: where the items whose "[name]" is in the text are (src/shared/chatLinks.ts; the server looks them up itself).
   */
  | { t: 'chat'; text: string; ch?: 'party' | 'whisper'; to?: string; links?: ChatLinkRef[] }
  /**
   * Answered at once with a pong of the same id. The rest is for the server's lag log, about the time
   * since the previous ping: `rtt` the round trip measured then (ms, each one reported once),
   * `wait` how long the oldest still unanswered ping has waited (ms), `fps` frames drawn per second,
   * `maxFrame` the longest frame (ms) and `hidden` whether the tab was in the background (no frames).
   */
  | { t: 'ping'; id: number; rtt?: number; wait?: number; fps?: number; maxFrame?: number; hidden?: boolean }
  /** Sent once after joining: the WebGL renderer (GPU) name, for the server log. */
  | { t: 'client'; gpu: string };

// ------------------------------------------------------------ server → client

/**
 * Another player (or yourself) as everyone sees them.
 * The look bundle (name, cls, lv, maxHp, aura, orbs, cos, mnt, toad, psv, wpn, arm, lk) comes all together, and with
 * snapshot delta only when this browser does not have it yet (new in view) or some of it changed.
 * `name` missing = no bundle this time: keep the one you have. Inside a bundle, missing aura/orbs/… = none.
 */
export interface PlayerSnap {
  id: number; name?: string; cls?: ClassId; lv?: number;
  x: number; z: number; fx: number; fz: number; mv: boolean;
  alive: boolean; hp: number; maxHp?: number;
  /** Dashing: 'dash' | 'charge', or 0 when not. */
  dash: 'dash' | 'charge' | 0;
  /** Skill buffs running, as bits (sim/debuffs.ts BUFF_BIT), left out when none. */
  bf?: number;
  /** With `bf`: the skill whose buff it got last (its magic circle). */
  bs?: string;
  /** Untouchable after a phoenix-feather revive: drawn blinking (missing = not). */
  gd?: 1;
  /** The worn pet is away fetching a drop: where it walks to or stands (sim/petLoot.ts). Missing = with the player. */
  pg?: [number, number];
  /** Enhancement aura tier 1–4 (missing = none). */
  aura?: number;
  /** Enhancement orbs, one per worn item at +7 or higher: `slot index * 16 + plus` (see orbCodes). Missing = none. */
  orbs?: number[];
  /** Cosmetics worn, as codes (see cosCodes). Missing = none. */
  cos?: number[];
  /** 1 while riding the worn mount. Missing = on foot. */
  mnt?: 1;
  /** Cursed into a toad by the Bog Witch (missing = not). */
  toad?: 1;
  /** The passive skill worn (its id), drawn as an aura under the feet that everyone sees (missing = none). */
  psv?: string;
  /** The worn weapon's and armour's item kinds (baseId), for the papercraft sword rig's look (missing = none). */
  wpn?: string;
  arm?: string;
  /** The modular character's look (data/charLook.ts); missing = drawn with the class's old pictures. */
  lk?: CharLook;
  /** A short line the server writes under the name, for staff viewers only (missing = none). */
  sn?: string;
}

/** The look bundle (def, lv, mhp) works like PlayerSnap's: `def` missing = keep what you have. */
export interface MonsterSnap {
  id: number; def?: string; lv?: number;
  x: number; z: number; fx: number; fz: number; mv: boolean;
  alive: boolean; deadT: number; hp: number;
  /** Max HP as the server has it (zone boosts, the hub's visitors from other maps, boss HP per player). */
  mhp?: number;
  st: 'idle' | 'chase' | 'return' | 'charge' | 'leap'; wind: boolean; enr: boolean;
  /** Height above the ground while jumping. */
  y: number;
  /** Faded out (a ghost sailor, the Ghost Captain's warp): drawn see-through, can't be hit. Left out when not. */
  inv?: 1;
  /** A ship prisoner that threw its iron ball and broke its chain (sim/coveMoves.ts): drawn running free. Left out when not. */
  fr?: 1;
  /** Its debuffs as bits (sim/debuffs.ts), left out when none. */
  db?: number;
  /** With `db`: the skill whose debuff it got last (its magic circle). */
  ds?: string;
  /** Its element mark (sim/elements.ts markCode: index in ELEMENTS + 1), left out when none. */
  el?: number;
}

export interface ProjectileSnap { id: number; x: number; z: number; vx: number; vz: number; color: string; size: number; art?: ShotArt;
  /** A player's shot: who fired it (left out for monsters' shots). */
  by?: number }

export interface LootSnap {
  id: number; x: number; z: number; fromX: number; fromZ: number; t: number;
  kind: LootKind; dropped: boolean; owner: number | null; ownerUntil: number;
  /** The owner's party, whose members share the first pick (left out when none). */
  party?: number;
  /** A boss room's drop: stays until the room closes, so it never blinks out. */
  forever?: boolean;
}

/**
 * Only sent to the player it belongs to. potSel, lootFilter, autoSettings, stats, skills, bossKills,
 * quests, gearQuests and gearDone: with snapshot delta only when they changed (missing = keep yours);
 * the first snapshot after joining or a zone / channel change always has them all.
 */
export interface PrivateSnap {
  hp: number; mp: number; exp: number; level: number; gold: number;
  /** What is left of a skill's damage-soaking shield (missing = none). */
  shield?: number;
  potSel?: PotionSelect; lootFilter?: LootFilter; autoSettings?: AutoSettings; stats?: Stats;
  /** What buffs add to `stats` (Player.buffBonus); sent like stats. */
  buffBonus?: Partial<Stats>;
  /** Gate bosses this character has killed (BOSS_GATES). */
  bossKills?: string[];
  /** Ways opened by quests (Player.unlocks, e.g. 'floor2'). */
  unlocks?: string[];
  /** The Seeker's key quests taken: boss id → kills so far. */
  quests?: Record<string, number>;
  /** The Seeker's gear quests taken (quest id → kills so far) and handed in. */
  gearQuests?: Record<string, number>;
  gearDone?: string[];
  /** What the running Auto Play has earned (src/shared/sim/autoTally.ts), for the away summary; missing = keep yours. */
  at?: AutoTally;
  /** The away summary's gear pictures of that Auto run (AutoTally.gear): sent only when it changes; missing = keep yours. */
  ag?: GearPick[];
  /** The account's tutorial quests (sent when they change). */
  tut?: TutorialData;
  /** The account's card album: registered card ids (sent when it changes). */
  album?: string[];
  /** Cooldown left by skill id ('dash' for the dash). */
  cd: Record<string, number>; potCd: number; restCd: number;
  /** Charges held by skills that keep stacks (Land Mine); left out when all are full. */
  ch?: Record<string, number>;
  /** Skills learned and worn. */
  skills?: SkillBook;
  /** Seconds left on a return-scroll cast (left out when not casting). */
  castT?: number;
  /** Opening a treasure chest: [seconds left, seconds it takes] (left out when not opening). */
  chestT?: [number, number];
  /** Our shrine buffs and this map's shrines still cooling down for us (left out when none). */
  shr?: ShrineSnap;
  /** Buff scrolls running: seconds of play left on each (left out when none). */
  buffs?: Buffs;
  /** Skill buffs running on us: [skill id, seconds left, seconds given] (left out when none). */
  sb?: [string, number, number][];
  /** Share of move speed taken away by a slow right now (missing = none). */
  slow?: number;
  /** True while the server moves the character (dash, knockback, stun, dead, Auto Play) — follow its position. */
  serverMoves: boolean;
  /** Changes when the server teleports the character (respawn) — jump straight there. */
  epoch: number;
  /** The `seq` of the last input the server had applied when it took this snapshot. */
  ack?: number;
  /** Bag and equipment, only when they changed since the last snapshot. */
  inv?: { equipment: Partial<Record<EquipSlot, Item>>; bag: (BagEntry | null)[]; buyback?: BuybackEntry[]; /** Bag tabs (src/shared/bagTabs.ts): `bag` is the gear tab then the usable tab. Missing = 30 + 30. */ bagSlots?: BagSlots };
  /** Seconds of play until the buyback list clears. */
  buybackLeft?: number;
  /** Cosmetic ids the account owns, only when it changed since the last snapshot (guests: always none). */
  cosOwned?: string[];
  /** The account's stash, only when it changed since the last snapshot. */
  stash?: StashData;
  /** Our damage meter (sim/dmgMeter.ts): only while its window is open, about once a second and only when it changed. */
  dm?: MeterSnap;
}

export interface SnapshotMsg {
  t: 'snap';
  time: number;
  /** Players in your map and channel (or boss room), you included. */
  here: number;
  /** Players in the whole server: only sent to owner and GM (owner 2026-11-12). */
  online?: number;
  /** A short line the server adds after that count, for staff viewers only (missing = none). */
  sn?: string;
  me: PrivateSnap;
  players: PlayerSnap[];
  monsters: MonsterSnap[];
  projectiles: ProjectileSnap[];
  loots: LootSnap[];
  /** Boss ground attacks in progress (left out when there are none). */
  hazards?: Hazard[];
  /** The boss room you are in (left out elsewhere). */
  room?: RoomSnap;
  /** In a "รอดมอนเป็นระลอก" run (src/shared/waveGame.ts). */
  waves?: WaveSnap;
  /** Treasure chests near this player that are here now, where they stand; sent only when that list changes (left out = the same). */
  chests?: { id: string; x: number; z: number }[];
  /** Your party, every member wherever they are (left out when you are in none). */
  party?: PartySnap;
  events: SimEvent[];
}

export type ServerMsg =
  /** `guest`: playing a guest character (no stash, deleted after a day offline). */
  /** `ch`: the channel of that zone (1 when it has none). */
  | { t: 'welcome'; you: number; time: number; zone: string; ch?: number; map?: number; guest?: boolean; auto?: boolean; preview?: boolean; orbLook?: OrbLook; cosTuning?: CosTuning; animTuning?: AnimTuning; cardTuning?: CardTuning; cosHidden?: string[]; orbItems?: OrbItem[]; balance?: BalanceTuning; cash?: CashCatalog; cashState?: CashState; topup?: TopupView; redeem?: boolean; /** This account's staff role has the damage meter tool (`dmgMeter`). */ dmStaff?: boolean; /** Owner / GM: may use admin mode (F10), with its switches now. */ adm?: AdminModeState }
  /** The cash shop's catalogue changed (the owner saved /admin, or a cosmetic's price / hiding changed). */
  | { t: 'cash'; cat: CashCatalog }
  /** Your account's crystals and purchase counts changed (a purchase by any of its characters). */
  | { t: 'cashState'; state: CashState }
  /** The answer to `cashBuy`. */
  | { t: 'cashBuy'; req: number; ok: boolean; msg: string }
  /** The "มีอะไรใหม่" notes and switches: sent a moment after joining (guests too) and whenever they change. */
  | { t: 'news'; v: NewsView }
  /** This account's top-up state changed (a request made / cancelled / confirmed / rejected, or the owner changed the settings). */
  | { t: 'topup'; v: TopupView }
  /** The answer to `topupNew` / `topupCancel`. */
  | { t: 'topupRes'; req: number; ok: boolean; msg: string }
  /** The answer to `redeem`. */
  | { t: 'redeemRes'; req: number; ok: boolean; msg: string }
  /** The owner switched redeem codes on / off (the cash shop button and the settings row show / hide). */
  | { t: 'redeemOn'; on: boolean }
  /** The owner changed the server-wide enhancement orb look (src/shared/orbLook.ts). */
  | { t: 'orbLook'; look: OrbLook }
  /** An admin changed the server-wide game balance (src/shared/balance.ts). */
  | { t: 'balance'; tuning: BalanceTuning }
  /** The owner changed the server-wide cosmetic tuning (src/shared/cosTuning.ts). */
  | { t: 'cosTuning'; tuning: CosTuning }
  /** The owner changed the server-wide per-facing animation fixes (src/shared/animTuning.ts). */
  | { t: 'animTuning'; tuning: AnimTuning }
  /** The owner changed the server-wide card tuning (src/shared/cardTuning.ts): card names, effects and sell prices in tooltips. */
  | { t: 'cardTuning'; tuning: CardTuning }
  /** The owner hid / showed cosmetics in the "แต่งตัว" window (src/shared/cosShop.ts): the hidden ids. Never prices. */
  | { t: 'cosHidden'; ids: string[] }
  /** The orb looks made in /admin changed (src/shared/orbItems.ts): the whole list. */
  | { t: 'orbItems'; items: OrbItem[] }
  /**
   * You walked through a portal (or switched channel): you are now `you` in zone `zone`, channel `ch`,
   * standing at x/z. Snapshots from there follow.
   */
  | { t: 'zone'; zone: string; ch?: number; map?: number; you: number; x: number; z: number }
  /** The channel window's list (answer to `chList`). */
  | { t: 'channels'; view: ChannelsView }
  | SnapshotMsg
  /**
   * `ch: 'party'` = party chat, or (empty name) a party notice. `ch: 'whisper'` = a whisper from `name`;
   * with `to`, it is your own whisper to `to`, echoed back.
   */
  | { t: 'chat'; name: string; text: string; ch?: 'party' | 'whisper'; to?: string; /** Item links in the text (server-built copies). */ links?: ChatLink[] }
  /** Your friends window (sent on joining, on `friendList`, and whenever any of it changes). */
  | { t: 'friends'; view: FriendsView }
  /** Someone invites you to their party; answer within `seconds`. */
  | { t: 'partyInvite'; party: number; from: string; seconds: number }
  /** That invite can't be answered any more (answered, expired, or the party ended). */
  | { t: 'partyInviteGone'; party: number }
  | { t: 'partyFound'; req: number; list: PartyFound[] }
  /** Someone asks you to trade; answer within `seconds`. `from` is their character id. */
  | { t: 'tradeRequest'; from: number; name: string; seconds: number }
  | { t: 'tradeRequestGone'; from: number }
  /** Your party leader opened a boss room; answer within `seconds`. */
  | { t: 'roomInvite'; id: number; from: string; boss: string; keys: number; seconds: number }
  /** That invite can't be answered any more (started, called off, or timed out). */
  | { t: 'roomInviteGone'; id: number }
  /** The leader's lobby window: its state, or null when it closes. */
  | { t: 'roomLobby'; view: RoomLobbyView | null }
  /** The trade window's state (sent on every change). */
  | { t: 'trade'; view: TradeView }
  /** The trade ended: `ok` = it went through. Closes the window. */
  | { t: 'tradeEnd'; ok: boolean; msg: string }
  | { t: 'enhanced'; req: number; result: EnhanceResult | null; item: Item | null }
  /** The rerolled item, or null when the server refused. */
  | { t: 'rerolled'; req: number; item: Item | null }
  /** The drilled item (its `sockets` say how many it got), or null when the server refused. */
  | { t: 'drilled'; req: number; item: Item | null }
  /** The card a fusion gave, or null when the server refused. */
  | { t: 'fused'; req: number; card: string | null }
  /** The answer to a market action with this `req`. */
  | ({ t: 'market'; req: number } & MarketReply)
  /** Something of yours sold or expired at the market (a banner and a chat line). */
  | { t: 'marketNote'; text: string; sub?: string }
  /** How many listings wait in your claim box at the market broker (sent on joining and when it changes). */
  | { t: 'marketBox'; n: number }
  /** The answer to a crystal market action with this `req`. */
  | ({ t: 'cmk'; req: number } & CrystalReply)
  /** How many sales wait in your claim box at the crystal merchant (sent on joining and when it changes). */
  | { t: 'cmkBox'; n: number }
  | ({ t: 'mail'; req: number } & MailReply)
  /** Your unread mail count (badge), sent on joining and when mail arrives; `fresh` = mail you haven't been told about (a chat line and a sound). */
  | { t: 'mailNote'; unread: number; fresh: number }
  | ({ t: 'report'; req: number } & ReportReply)
  | { t: 'error'; msg: string }
  | { t: 'pong'; id: number }
  /** The connection is about to close; `msg` explains why. */
  | { t: 'kick'; msg: string }
  /** Admin mode's switches now (after a change, or a refusal: `msg`). Only ever sent to owner / GM, or to clear a revoked role's. */
  | { t: 'admin'; st: AdminModeState; msg?: string }
  /** The server stops (or restarts) in `seconds`; sent once a second during the countdown. */
  | { t: 'shutdown'; mode: ShutdownMode; seconds: number; text?: string }
  /** An announcement from the server's owner (admin page): shown as a banner and a chat line. */
  | { t: 'announce'; text: string; from: string; direct: boolean; megaphone?: boolean; /** A megaphone's item links (server-built copies). */ links?: ChatLink[]; /** A mystery box prize (src/shared/mysteryBox.ts). */ box?: boolean; /** The player-event banner's heading (box only; mystery box when missing). */ head?: string }
  /** This month's daily login calendar (`view.popup`: just got today's reward, open it by itself). */
  | { t: 'daily'; view: DailyView }
  /** The account's daily and weekly quests, whenever they change (null = the system is off). */
  | { t: 'dquests'; view: QuestView | null }
  /** Weekly point chests that just paid themselves (their rewards are in the mailbox), for the "what you got" window. */
  | { t: 'chestGot'; points: number[]; got: Got }
  /** What of the leaderboards is open (on join and whenever the owner changes it). */
  | { t: 'lbConf'; v: LbPublic }
  /** A board the player asked for (`v` null: switched off). */
  | { t: 'leaderboard'; q: LbQuery; v: LbView | null }
  /** The countdown was cancelled: the server stays up. */
  | { t: 'shutdownCancel'; mode: ShutdownMode };

/** How the server is going away: `restart` comes back by itself (under npm run online), `shutdown` doesn't. */
export type ShutdownMode = 'restart' | 'shutdown';
/** Seconds players are warned before the server stops, unless a longer countdown is picked. */
export const SHUTDOWN_SECONDS = 10;
/** Countdown lengths offered (npm run stop-server -- --seconds N, admin page); any whole number in range is accepted. */
export const SHUTDOWN_CHOICES = [10, 60, 120, 300] as const;
export const SHUTDOWN_SECONDS_MAX = 600;

/** A requested countdown length: missing = SHUTDOWN_SECONDS, otherwise whole seconds SHUTDOWN_SECONDS–SHUTDOWN_SECONDS_MAX, or null when invalid. */
export function shutdownSeconds(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return SHUTDOWN_SECONDS;
  const n = Number(v);
  return Number.isInteger(n) && n >= SHUTDOWN_SECONDS && n <= SHUTDOWN_SECONDS_MAX ? n : null;
}
/** Exit code that asks npm run online (server/online-main.ts) to start the server again. */
export const RESTART_EXIT_CODE = 75;

/** Stands for the time left in the countdown text the owner sets on the admin page. */
export const SHUTDOWN_TIME_TOKEN = '{เวลา}';
/** Longest countdown text the owner may set (characters, before the time is filled in). */
export const SHUTDOWN_TEXT_MAX = 100;
/** Countdown texts until the owner sets their own (admin page, Server tab). */
export const DEFAULT_SHUTDOWN_TEXT: Record<ShutdownMode, string> = {
  restart: `มีการอัปเดต server จะ Restart ในอีก ${SHUTDOWN_TIME_TOKEN}`,
  shutdown: `เซิร์ฟเวอร์กำลังจะปิดใน ${SHUTDOWN_TIME_TOKEN}`,
};

/** "10 วินาที", "1 นาที 30 วินาที", "2 นาที". */
export function countdownTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (!m) return `${r} วินาที`;
  return r ? `${m} นาที ${r} วินาที` : `${m} นาที`;
}

/**
 * Checks a countdown text the owner typed: control characters and line breaks become spaces, it is
 * trimmed, and it must hold SHUTDOWN_TIME_TOKEN and be at most SHUTDOWN_TEXT_MAX long. The same check
 * runs on the admin page (preview) and on the server (which decides). Shown with textContent only.
 */
export function checkShutdownText(raw: unknown): { text: string; error: null } | { text: string; error: string } {
  const text = (typeof raw === 'string' ? raw : '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/ {2,}/g, ' ').trim();
  if (!text) return { text, error: 'พิมพ์ข้อความก่อน' };
  if (text.length > SHUTDOWN_TEXT_MAX) return { text, error: `ข้อความยาวได้ไม่เกิน ${SHUTDOWN_TEXT_MAX} ตัว` };
  if (!text.includes(SHUTDOWN_TIME_TOKEN)) return { text, error: `ต้องมี ${SHUTDOWN_TIME_TOKEN} ในข้อความ (เกมจะแทนด้วยเวลาที่เหลือ)` };
  return { text, error: null };
}

/** The countdown line players see: ⚠ + the text (`template`, else the default) with the time filled in. */
export function shutdownWarning(mode: ShutdownMode, seconds: number, template?: string): string {
  return `⚠ ${(template ?? DEFAULT_SHUTDOWN_TEXT[mode]).split(SHUTDOWN_TIME_TOKEN).join(countdownTime(seconds))}`;
}
export function shutdownCancelled(mode: ShutdownMode): string {
  return mode === 'restart' ? 'ยกเลิกการรีสตาร์ท' : 'ยกเลิกการปิด server';
}
/** Shown when the connection closes because of it. */
export function shutdownKick(mode: ShutdownMode): string {
  return mode === 'restart' ? 'Server กำลังรีสตาร์ท — รอสักครู่แล้วรีเฟรชหน้า' : 'Server ปิดแล้ว';
}

/** Rounds coordinates so snapshots stay small. */
export const r2 = (v: number) => Math.round(v * 100) / 100;
