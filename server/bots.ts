// Player bots in the game (docs/systems/bots.md, plan docs/plans/BOT_PLAYERS_PLAN.md §3, §4.5, §6, §6.1): which roster bots
// are online, which map and CH each is in, what each is doing (town, farm, rest), and their bodies (server/botPuppet.ts) in
// the CHs that have real players.
//
// - Off screen (plan §6): a bot in a CH with no real player is just a map id, a CH number and a few times (when it moves
//   on, rests, leaves). No body, no Sim (a free CH stays without one: bots never open or keep a channel), nothing ticked.
// - On screen: once a CH has a real player, each of its bots gets a Puppet in that Sim (never in sim.players). The last
//   real player leaving drops them again.
// - Real players are placed exactly as before (Channels counts sim.players only); bots fill CHs that have real players
//   first, never past real + bots = CH_SOLO_CAP.
// - Bots join and leave one at a time, spaced at random, aiming at (per map target, total cap) × the hour graph (Thai time).
//   Every bot comes into the game in its floor's town (like a real login) and heads out to the farm map it is meant for;
//   it farms 10–40 min (resting now and then), then moves to another farm map through town or goes back to town.
//   Changing map is walking to the gate (on screen) or just moving (off screen); it comes out by the portal it took.
//
// - Switching off (PR 7): they leave one by one at random times over BotConfig.drainMin minutes (0 = at once); "ปิดบอท
//   ทั้งหมดทันที" (clear) never waits. Many real players online (BotConfig.reduceAt) cut the targets, so they leave one by one.
// - Thai midnight: the world raises the levels of the bots that played that day (deps.newDay → botNewDay, owner 2026-12-06).
//
// Knows nothing of sockets or sessions (server/world.ts asks it), so tests drive it with plain Channels and Sims.
import type { Sim } from '../src/shared/sim/Sim';
import type { Player } from '../src/shared/sim/Player';
import { CH_RESERVED, CH_SOLO_CAP, hasChannels } from '../src/shared/channels';
import { currentBalance } from '../src/shared/balance';
import { INTEREST_RADIUS } from '../src/shared/net/protocol';
import { FLOOR_HUBS, floorOf, isHub, ZONES, type ZoneDef } from '../src/shared/data/zones';
import { botMaps, BOTS_SETTING, busyShare, dailyLevel, mapTargets, readBotConfig, type BotConfig, type BotLive, type BotRow, type BotState } from '../src/shared/bots';
import type { Channels } from './channels';
import { anyFarmSpot, anyTownSpot, arrivalSpot, botCharacterData, Puppet, type BotLookPool } from './botPuppet';

/** How often the director decides who joins / leaves / moves (ms). Tests set BOT_STEP_MS to go faster. */
export const BOT_STEP_MS = Math.max(50, Number(process.env.BOT_STEP_MS) || 5000);
/** Bots that were online when the server stopped come back within this window after it starts (plan §3.3: 1–3 minutes). */
export const BOT_RETURN_MS: [number, number] = process.env.BOT_STEP_MS ? [0, 1] : [60_000, 180_000];
/** Chance per step that one more bot joins while under target (spaces joins out at random). */
const JOIN_CHANCE = 0.6;
/** The load guard looks at this long a window, and gives the bots back after this long under a third of the limit. */
const GUARD_WINDOW_MS = 60_000;
const GUARD_RECOVER_MS = 10 * 60_000;
/** A bot meant for a farm map spends this long in town first (seconds): joining, or passing through between two maps. */
const TOWN_STOP_S: [number, number] = process.env.BOT_STEP_MS ? [0, 0.3] : [20, 90];
/** A bot whose session ended while farming mostly goes back to town first (plan §3.3), and logs out there after this (s). */
const BACK_TO_TOWN = 0.7;
const LOGOUT_STOP_S: [number, number] = [10, 60];
/** After a farm stint: chance it moves on to another farm map rather than staying in town. */
const NEXT_MAP = 0.5;
/** Walking to a gate on screen: past this it may just change map when nobody real can see it; past the second, anyway (ms). */
const TRAVEL_SLOW_MS = 90_000;
const TRAVEL_MAX_MS = 300_000;
/** A farm map suits a bot of its level range, this far either side (a Lv 12 never stands in a floor-2 map). */
const LEVEL_SLACK: [number, number] = [2, 3];

/** The hour of the day in Thailand (UTC+7, no daylight saving), whatever the server's clock zone is. */
export const thaiHour = (now: number): number => new Date(now + 7 * 3_600_000).getUTCHours();
/** The day number in Thailand (days since 1970, a day starting at 00:00 Thai time), and when a day starts (ms). */
export const thaiDay = (now: number): number => Math.floor((now + 7 * 3_600_000) / 86_400_000);
export const thaiDayStart = (day: number): number => day * 86_400_000 - 7 * 3_600_000;

interface Live {
  bot: BotRow;
  zone: string;
  ch: number;
  state: BotState;
  since: number;
  until: number;
  puppet: Puppet | null;
  /** This session it "plays in a party" (rolled on joining, BotConfig.partyPct): party search shows it, invites are refused. */
  inParty: boolean;
  /** The map it is meant to be on (its floor's town, or a farm map it is heading to / farming). Targets count by this. */
  goal: string;
  /** When it moves on: town → its farm map, farm → the next map / town, town while logging out → gone. 0 = stays. */
  next: number;
  /** Farm: when it rests next, and when this rest ends. */
  restAt: number;
  restUntil: number;
  /** Its session is over: it walks back to town and logs out there. */
  ending: boolean;
  /** Walking to the gate to this map (on screen), since when. */
  travelTo: string | null;
  travelSince: number;
  /** Where its body appears next (by the portal it came through), once its CH has real players. */
  arrive: { x: number; z: number } | null;
}

/** An online bot as the world's name lookups see it (party invite, trade, whisper, party search, friends). */
export interface BotOnline {
  id: number;
  name: string;
  classId: BotRow['classId'];
  level: number;
  zone: string;
  ch: number;
  inParty: boolean;
  /** Its body, when its CH has real players (null = off screen). */
  body: Player | null;
  sim: Sim | null;
}

export interface BotDeps {
  /** The /admin settings (read every step, not every tick). */
  config(): BotConfig;
  /** The active roster (status 'active'). */
  roster(): BotRow[];
  /** Real players online now (sessions). */
  realOnline(): number;
  /** A bot came online (bot_roster.last_played). */
  played?(id: number): void;
  log?(line: string): void;
  /** A bot left the game (any way: its time was up, the switch, a CH full of real players…). The world does what a real logout does. */
  left?(id: number, name: string): void;
  /** Where in this Sim the accounts that blocked this bot stand (it keeps BotConfig.blockKeep away from them). */
  keepAway?(id: number, sim: Sim): { x: number; z: number }[];
  /** A new Thai day began (and once at the first step): `played` = bots online at some point of the day before. */
  newDay?(day: number, played: number[]): void;
  /** Cosmetics a bot may wear: only pieces real players bought in the cash shop (plan §4.4, owner 2026-12-06). */
  looks?(): BotLookPool;
}

export class BotDirector {
  private readonly online = new Map<number, Live>();
  /** Bots that were online at the last stop, with when each comes back. */
  private readonly returning = new Map<number, number>();
  /** The map each bot was last in (an offline bot's row in a friends window shows it). Memory only. */
  private readonly lastZone = new Map<number, string>();
  private cfg: BotConfig;
  private lastStep = -Infinity;
  /** The load guard: share of the bots shown in a CH with real players (1, 0.5, 0.25, 0.125). */
  private scale = 1;
  private msSum = 0;
  private msTicks = 0;
  private windowAt: number;
  private calmSince: number;
  private lastMs = 0;
  /** Switched off: when the last bot is gone, and when each one leaves (null = not draining). */
  private drainEnd: number | null = null;
  private readonly drainAt = new Map<number, number>();
  /** The Thai day the levels were last looked at (-1 = not yet), and the bots online at some point of today. */
  private day = -1;
  private readonly playedToday = new Set<number>();

  constructor(
    private readonly channels: Channels,
    private readonly deps: BotDeps,
    private readonly now: () => number = Date.now,
    private readonly rand: () => number = Math.random,
    wereOnline: readonly number[] = [],
  ) {
    this.cfg = deps.config();
    const t = now();
    this.windowAt = t;
    this.calmSince = t;
    for (const id of wereOnline) this.returning.set(id, t + BOT_RETURN_MS[0] + rand() * (BOT_RETURN_MS[1] - BOT_RETURN_MS[0]));
  }

  // ------------------------------------------------------------ what the world asks

  /** Bots online now. */
  get count(): number {
    return this.online.size;
  }

  /** Ids of the bots online (the server notes them when it stops, so they come back after the restart). */
  onlineIds(): number[] {
    return [...this.online.keys()];
  }

  /** One bot leaves the game: every way out goes through here, so the world hears of each. */
  private drop(id: number): void {
    const b = this.online.get(id);
    if (!b) return;
    b.puppet?.remove();
    this.online.delete(id);
    this.lastZone.set(id, b.zone);
    this.deps.left?.(id, b.bot.name);
  }

  private view(b: Live): BotOnline {
    return {
      id: b.bot.id, name: b.bot.name, classId: b.bot.classId, level: b.bot.level, zone: b.zone, ch: b.ch, inParty: b.inParty,
      body: b.puppet?.body ?? null, sim: b.puppet?.sim ?? null,
    };
  }

  /** The online bot with this name, any letter case (the world tries it only after no real player matched). */
  byName(name: string): BotOnline | undefined {
    const n = name.toLowerCase();
    for (const b of this.online.values()) if (b.bot.name.toLowerCase() === n) return this.view(b);
    return undefined;
  }

  /** This bot, if it is online. */
  get(id: number): BotOnline | undefined {
    const b = this.online.get(id);
    return b && this.view(b);
  }

  /** Every bot online (party search). */
  all(): BotOnline[] {
    return [...this.online.values()].map((b) => this.view(b));
  }

  /** The map this bot is in or was last in ('' = not seen since the server started). */
  zoneOf(id: number): string {
    return this.online.get(id)?.zone ?? this.lastZone.get(id) ?? '';
  }

  /** Bots in this CH of this map, with a body or not (the CH window and "ในแมพนี้"). */
  countIn(zoneId: string, ch: number): number {
    let n = 0;
    for (const b of this.online.values()) if (b.zone === zoneId && b.ch === ch) n++;
    return n;
  }

  /** Bots in this Sim's CH (0 for anything that is not a channel, like a boss room). */
  countInSim(sim: Sim): number {
    const c = this.channels.of(sim);
    return c ? this.countIn(c.zone.id, c.ch) : 0;
  }

  /** The bodies standing in this Sim (for snapshots). */
  bodiesIn(sim: Sim): Player[] {
    const out: Player[] = [];
    for (const b of this.online.values()) if (b.puppet?.sim === sim) out.push(b.puppet.body);
    return out;
  }

  /** Whether this body is a bot's (the snapshot adds the staff line to it). */
  isBody(p: Player): boolean {
    for (const b of this.online.values()) if (b.puppet?.body === p) return true;
    return false;
  }

  /**
   * A real player is about to be put into this Sim. If it had none, its bots get their bodies now, anywhere in town or
   * among the monsters of a farm map (the newcomer hasn't seen anything yet, plan §3.3), and before the newcomer, so their
   * ids are older like people already there. A bot that was walking to a gate just changes map now.
   */
  entering(sim: Sim): void {
    if (sim.players.length) return;
    const c = this.channels.of(sim);
    if (!c) return;
    const town = isHub(c.zone);
    for (const b of [...this.online.values()]) {
      if (b.zone !== c.zone.id || b.ch !== c.ch || b.puppet) continue;
      if (b.travelTo) {
        this.transfer(b, b.travelTo);
        continue;
      }
      b.arrive = null;
      this.body(b, sim, town ? anyTownSpot(sim, this.rand) : anyFarmSpot(sim, this.rand));
    }
  }

  /**
   * Every game tick: bodies follow which CHs have real players (made by the portal a bot came through, or at the login
   * spot, dropped when the last real player left or the Sim closed), bodies that reached their gate change map, then
   * every body walks. Returns the ms it took (the [perf] line).
   */
  frame(dt: number): number {
    const t0 = performance.now();
    if (this.now() - this.lastStep >= BOT_STEP_MS) this.step();
    const live = new Set(this.channels.sims());
    for (const b of [...this.online.values()]) {
      const c = this.channels.get(b.zone, b.ch);
      const shown = c && live.has(c.sim) && c.sim.players.length > 0 ? c.sim : null;
      if (b.puppet && b.puppet.sim !== shown) {
        b.puppet.remove();
        b.puppet = null;
      }
      if (shown && !b.puppet) {
        const at = b.arrive ?? shown.spawnPoint();
        b.arrive = null;
        this.body(b, shown, at);
      }
      if (b.travelTo && b.puppet && this.travelDone(b)) {
        this.transfer(b, b.travelTo);
        continue;
      }
      b.puppet?.step(dt);
    }
    const ms = performance.now() - t0;
    this.guard(ms);
    return ms;
  }

  /** Every bot leaves at once (the switch went off, or "ปิดบอททั้งหมดทันที"). */
  clear(): void {
    for (const id of [...this.online.keys()]) this.drop(id);
    this.drainAt.clear();
  }

  /** The "ตอนนี้" block of the /admin card. */
  live(): BotLive {
    const rows = new Map<string, BotLive['maps'][number]>();
    for (const zone of this.maps()) {
      for (const ch of this.slots(zone)) {
        const real = this.real(zone.id, ch);
        const bots = this.countIn(zone.id, ch);
        if (real || bots) rows.set(`${zone.id}|${ch}`, { id: zone.id, name: zone.nameTh, ch, real, bots, shown: real ? bots : 0 });
      }
    }
    return {
      online: this.online.size,
      real: this.deps.realOnline(),
      target: this.wanted(),
      maps: [...rows.values()],
      bots: [...this.online.values()].map((b) => ({
        id: b.bot.id, name: b.bot.name, classId: b.bot.classId, level: b.bot.level, zone: b.zone, ch: b.ch, state: b.state, shown: !!b.puppet, since: b.since,
      })),
      ms: Math.round(this.lastMs * 100) / 100,
      scale: this.scale,
      busy: Math.round(this.busy() * 100) / 100,
      drainEnd: this.drainAt.size ? this.drainEnd : null,
    };
  }

  // ------------------------------------------------------------ the step (every BOT_STEP_MS)

  /** Who leaves, who joins, who moves CH or map, who rests. Public for tests. */
  step(): void {
    const t = this.now();
    this.lastStep = t;
    this.cfg = this.deps.config();
    this.newDay(t);
    if (!this.cfg.on) return this.drain(t);
    if (this.drainEnd !== null) {
      // Switched back on while leaving: whoever is still here stays.
      this.drainEnd = null;
      this.drainAt.clear();
    }
    const roster = new Map(this.deps.roster().map((b) => [b.id, b]));
    const maps = this.maps();
    const targets = this.zoneTargets(maps);
    // Gone from the roster (removed on the page): leaves now. Its session is up: one per step ends it (mostly walking back
    // to town first when it was farming).
    let ended = false;
    for (const [id, b] of [...this.online]) {
      const row = roster.get(id);
      if (!row) {
        this.drop(id);
        continue;
      }
      b.bot = row;
      if (ended || b.ending || t < b.until) continue;
      ended = true;
      if (b.state !== 'town' && this.rand() < BACK_TO_TOWN) {
        b.ending = true;
        this.head(b, this.hubFor(b.zone), t);
      } else this.drop(id);
    }
    // More online than wanted (the hour graph went down): one leaves, the one whose session would end first.
    const want = [...targets.values()].reduce((s, n) => s + n, 0);
    if (this.online.size > want) {
      const first = [...this.online.values()].sort((a, b) => a.until - b.until)[0];
      if (first) this.drop(first.bot.id);
    }
    for (const b of [...this.online.values()]) this.stage(b, maps, targets, t);
    this.retarget(maps, targets, t);
    for (const zone of maps) this.rebalance(zone, targets.get(zone.id) ?? 0);
    this.join(roster, maps, targets, t);
  }

  /**
   * The switch is off: every bot online gets a random time to leave within BotConfig.drainMin minutes (0 = now), and goes
   * then, wherever it is (like someone logging out). Nobody joins, nobody comes back after a restart.
   */
  private drain(t: number): void {
    this.returning.clear();
    if (!this.online.size) {
      this.drainEnd = null;
      this.drainAt.clear();
      return;
    }
    if (this.drainEnd === null) {
      this.drainEnd = t + this.cfg.drainMin * 60_000;
      for (const id of this.online.keys()) this.drainAt.set(id, t + this.rand() * (this.drainEnd - t));
      this.deps.log?.(`[bots] switched off: ${this.online.size} leave within ${this.cfg.drainMin} min`);
    }
    const roster = new Set(this.deps.roster().map((b) => b.id));
    for (const id of [...this.online.keys()]) {
      if (!roster.has(id) || t >= (this.drainAt.get(id) ?? 0)) {
        this.drop(id);
        this.drainAt.delete(id);
      }
    }
    // The ones still here go on with what they were doing where they are (no new map, no joins).
    for (const b of this.online.values()) this.stageDraining(b, t);
  }

  /** While draining: keep farming / resting where it is; a walk to a gate whose body is gone just ends on the other side. */
  private stageDraining(b: Live, t: number): void {
    if (b.travelTo && !b.puppet) this.transfer(b, b.travelTo);
    const zone = ZONES[b.zone];
    if (!zone || isHub(zone)) return;
    if (b.state === 'farm' && t >= b.restAt) {
      b.state = 'rest';
      b.restUntil = t + this.span(this.cfg.restSec) * 1000;
    } else if (b.state === 'rest' && t >= b.restUntil) {
      b.state = 'farm';
      b.restAt = t + this.span(this.cfg.restEvery) * 60_000;
    }
    if (b.puppet && !b.travelTo) b.puppet.mode = b.state;
  }

  /** At the first step and when a Thai day turns over, the world raises the levels of the bots that played (deps.newDay). */
  private newDay(t: number): void {
    for (const id of this.online.keys()) this.playedToday.add(id);
    const d = thaiDay(t);
    if (d === this.day) return;
    const played = this.day < 0 ? [] : [...this.playedToday];
    this.day = d;
    this.playedToday.clear();
    for (const id of this.online.keys()) this.playedToday.add(id);
    this.deps.newDay?.(d, played);
  }

  /** "ลดบอทเมื่อคนจริงถึง N": share of the targets kept now. */
  private busy(): number {
    return busyShare(this.deps.realOnline(), this.cfg.reduceAt);
  }

  /** One bot's plan for this step: off to its farm map, on from a farm map, resting, logging out in town. */
  private stage(b: Live, maps: ZoneDef[], targets: Map<string, number>, t: number): void {
    if (b.travelTo) {
      // Its body went away (no real player left there): nobody sees it walk, it just changes map.
      if (!b.puppet) this.transfer(b, b.travelTo);
      return;
    }
    const zone = ZONES[b.zone];
    if (!zone) return this.drop(b.bot.id);
    if (isHub(zone)) {
      if (!b.next || t < b.next) return;
      if (b.ending) return this.drop(b.bot.id);
      if (b.goal !== b.zone) this.head(b, b.goal, t);
      else b.next = 0;
      return;
    }
    // A farm map: rest now and then, then (its stint over) another farm map or town.
    if (b.state === 'farm' && t >= b.restAt) {
      b.state = 'rest';
      b.restUntil = t + this.span(this.cfg.restSec) * 1000;
    } else if (b.state === 'rest' && t >= b.restUntil) {
      b.state = 'farm';
      b.restAt = t + this.span(this.cfg.restEvery) * 60_000;
    }
    if (b.puppet) b.puppet.mode = b.state;
    if (b.ending || t < b.next) return;
    const other = this.rand() < NEXT_MAP
      ? maps.filter((z) => !isHub(z) && z.id !== b.zone && this.countGoal(z.id) < (targets.get(z.id) ?? 0) && this.levelFits(z, b.bot.level))
      : [];
    const hub = this.hubFor(b.zone);
    b.goal = other.length ? other[Math.floor(this.rand() * other.length)]!.id : hub;
    this.head(b, hub, t);
  }

  /**
   * A farm map short of bots takes one that is only in town (its goal its town), one per step: it heads out after a short
   * stop, like a real player who was shopping.
   */
  private retarget(maps: ZoneDef[], targets: Map<string, number>, t: number): void {
    for (const z of maps) {
      if (isHub(z) || this.countGoal(z.id) >= (targets.get(z.id) ?? 0)) continue;
      const hub = this.hubFor(z.id);
      const idle = [...this.online.values()].filter((b) => b.zone === hub && b.goal === hub && !b.ending && !b.travelTo && this.levelFits(z, b.bot.level));
      if (!idle.length) continue;
      const b = idle[Math.floor(this.rand() * idle.length)]!;
      b.goal = z.id;
      b.next = t + this.span(TOWN_STOP_S) * 1000;
      return;
    }
  }

  /** Starts it toward a map: on screen it walks to that map's gate, off screen it is there now. */
  private head(b: Live, to: string, t: number): void {
    if (to === b.zone) return;
    b.next = 0;
    const gate = ZONES[b.zone]?.portals.find((p) => p.to === to);
    if (b.puppet && gate) {
      b.travelTo = to;
      b.travelSince = t;
      b.puppet.mode = 'town';
      b.puppet.travel(gate);
      return;
    }
    this.transfer(b, to);
  }

  /** Its walk to the gate is over: there, or stuck too long (then only when no real player can see it, or after the cap). */
  private travelDone(b: Live): boolean {
    const p = b.puppet!;
    if (p.arrived) return true;
    const took = this.now() - b.travelSince;
    if (took < TRAVEL_SLOW_MS) return false;
    if (took >= TRAVEL_MAX_MS) return true;
    const body = p.body;
    return !p.sim.players.some((o) => Math.hypot(o.x - body.x, o.z - body.z) <= INTEREST_RADIUS);
  }

  /**
   * It goes through the portal into `to`: the same CH number when that has room (players keep their CH from map to map),
   * else the CH with real players that wants one most, else the lowest with room; no room anywhere = it leaves the game.
   * Its body (if that CH has real players) appears by the portal back.
   */
  private transfer(b: Live, to: string): void {
    const t = this.now();
    const zone = ZONES[to];
    const from = b.zone;
    b.travelTo = null;
    b.puppet?.remove();
    b.puppet = null;
    if (!zone) return this.drop(b.bot.id);
    const room = (ch: number) => this.countIn(to, ch) < this.capOf(to, ch);
    const slots = this.slots(zone);
    const real = slots.filter((ch) => this.real(to, ch) > 0 && room(ch)).sort((x, y) => this.countIn(to, x) - this.countIn(to, y));
    const ch = slots.includes(b.ch) && room(b.ch) ? b.ch : real[0] ?? slots.find(room);
    if (ch === undefined) return this.drop(b.bot.id);
    b.zone = to;
    b.ch = ch;
    b.arrive = arrivalSpot(zone, from);
    if (isHub(zone)) {
      b.state = 'town';
      b.next = b.ending ? t + this.span(LOGOUT_STOP_S) * 1000 : b.goal !== to ? t + this.span(TOWN_STOP_S) * 1000 : 0;
    } else {
      b.state = 'farm';
      b.goal = to;
      b.next = t + this.span(this.cfg.farmMin) * 60_000;
      b.restAt = t + this.span(this.cfg.restEvery) * 60_000;
    }
  }

  /** A random value in [lo, hi]. */
  private span([lo, hi]: readonly [number, number]): number {
    return lo + this.rand() * (hi - lo);
  }

  /** The maps bots may be in now: every floor's town and farm map that is in the game (never a boss room). */
  private maps(): ZoneDef[] {
    const ids = new Set(botMaps().map((m) => m.id));
    const all = Object.values(ZONES).filter((z) => ids.has(z.id) && this.channels.has(z.id));
    // Towns first: they take their share of the total cap before the farm maps.
    return [...all.filter((z) => isHub(z)), ...all.filter((z) => !isHub(z))];
  }

  /** The town of this map's floor (where a bot comes in and goes back to). */
  private hubFor(zoneId: string): string {
    const z = ZONES[zoneId];
    if (!z || isHub(z)) return zoneId;
    return FLOOR_HUBS[floorOf(z)] ?? z.portals[0]?.to ?? zoneId;
  }

  /** How many bots each map wants now: its target × the hour graph, all of them together never past the total cap. */
  private zoneTargets(maps: ZoneDef[]): Map<string, number> {
    const pct = ((this.cfg.hours[thaiHour(this.now())] ?? 100) / 100) * this.busy();
    const per = mapTargets(this.cfg);
    const out = new Map<string, number>();
    let left = Math.round(this.cfg.total * pct);
    for (const z of maps) {
      const n = Math.min(left, Math.round((per[z.id] ?? 0) * pct), this.roomIn(z));
      out.set(z.id, n);
      left -= n;
    }
    return out;
  }

  private wanted(): number {
    return [...this.zoneTargets(this.maps()).values()].reduce((s, n) => s + n, 0);
  }

  /** Bots per CH on this map: towns and farm maps have their own number. */
  private perCh(zone: ZoneDef | string): number {
    const z = typeof zone === 'string' ? ZONES[zone] : zone;
    return z && isHub(z) ? this.cfg.perChTown : this.cfg.perChFarm;
  }

  /** How many bots a map can hold at all: each of its CH slots up to its per-CH number (a map without channels: its one room). */
  private roomIn(zone: ZoneDef): number {
    return this.slots(zone).length * this.perCh(zone);
  }

  /** Real players in a CH (0 when it has no Sim). */
  private real(zoneId: string, ch: number): number {
    const c = this.channels.get(zoneId, ch);
    return c ? this.channels.count(c) : 0;
  }

  /** How many bots a CH takes now: its per-CH number (cut by the load guard where people see them), never past CH_SOLO_CAP with the real ones. */
  private capOf(zoneId: string, ch: number): number {
    const real = this.real(zoneId, ch);
    const base = this.perCh(zoneId);
    const per = real ? Math.floor(base * this.scale) : base;
    return Math.max(0, Math.min(per, CH_SOLO_CAP - real));
  }

  /** The CH numbers bots may be in on this map: CH 1–CH_RESERVED and any open one above (a map without channels: CH 1). */
  private slots(zone: ZoneDef): number[] {
    if (!hasChannels(zone)) return [1];
    const open = this.channels.channels(zone.id).map((c) => c.ch);
    return [...new Set([...Array.from({ length: CH_RESERVED }, (_, i) => i + 1), ...open])].sort((a, b) => a - b);
  }

  /**
   * Keeps one map's bots where they fit: none in a CH number this map no longer has, none past a CH's cap (real players
   * came in), and CHs with real players filled before empty ones (a bot off screen may move; one on screen stays).
   */
  private rebalance(zone: ZoneDef, target: number): void {
    const mine = [...this.online.values()].filter((b) => b.zone === zone.id && !b.travelTo);
    const slots = this.slots(zone);
    const used = new Map<number, Live[]>(slots.map((ch) => [ch, []]));
    const loose: Live[] = [];
    for (const b of mine) {
      const list = used.get(b.ch);
      if (list) list.push(b);
      else loose.push(b);
    }
    // Over a CH's cap: the newest go loose (off screen first, so a body people see stays when it can).
    for (const ch of slots) {
      const list = used.get(ch)!;
      const cap = this.capOf(zone.id, ch);
      list.sort((a, b) => Number(!!b.puppet) - Number(!!a.puppet) || a.since - b.since);
      while (list.length > cap) loose.push(list.pop()!);
    }
    // Bots in CHs nobody real is in may move to a CH with real players that wants more (they "switch channel").
    const withReal = slots.filter((ch) => this.real(zone.id, ch) > 0);
    for (const ch of withReal) {
      const list = used.get(ch)!;
      const cap = this.capOf(zone.id, ch);
      while (list.length < cap) {
        const b = loose.pop() ?? this.offScreenOne(used, withReal);
        if (!b) break;
        this.moveTo(b, ch, used);
      }
    }
    // Still loose: the lowest CH with room, or leave the game.
    for (const b of loose) {
      const ch = slots.find((c) => used.get(c)!.length < this.capOf(zone.id, c));
      if (ch === undefined || this.countGoal(zone.id) > target + 1) this.drop(b.bot.id);
      else this.moveTo(b, ch, used);
    }
  }

  /** A bot in a CH without real players, taken out of its list (to move it where people are). */
  private offScreenOne(used: Map<number, Live[]>, withReal: number[]): Live | undefined {
    for (const [ch, list] of [...used].sort((a, b) => b[0] - a[0])) {
      if (withReal.includes(ch) || !list.length) continue;
      return list.pop();
    }
    return undefined;
  }

  private moveTo(b: Live, ch: number, used: Map<number, Live[]>): void {
    if (b.ch !== ch) {
      b.puppet?.remove();
      b.puppet = null;
      b.arrive = null;
    }
    b.ch = ch;
    used.get(ch)!.push(b);
  }

  /** One bot comes online (sometimes none: joins are spaced at random), plus any due back after a restart. */
  private join(roster: Map<number, BotRow>, maps: ZoneDef[], targets: Map<string, number>, t: number): void {
    const due = [...this.returning].filter(([, at]) => t >= at).map(([id]) => id);
    for (const id of due) {
      this.returning.delete(id);
      const row = roster.get(id);
      if (row && !this.online.has(id)) this.add(row, maps, targets, t);
    }
    if (this.rand() >= JOIN_CHANCE) return;
    const free = [...roster.values()].filter((b) => !this.online.has(b.id) && !this.returning.has(b.id));
    // A few tries: the first bot picked may fit no map that still wants one (its level).
    for (let i = 0; i < 5 && free.length; i++) {
      const k = Math.floor(this.rand() * free.length);
      if (this.add(free[k]!, maps, targets, t)) return;
      free.splice(k, 1);
    }
  }

  /**
   * Puts a bot in the game for a map that still wants bots and suits its level (a farm-loving bot a farm map first, a
   * town-loving one its town first), in its floor's town, in the CH that needs one most. False = nowhere.
   */
  private add(bot: BotRow, maps: ZoneDef[], targets: Map<string, number>, t: number): boolean {
    const fits = maps.filter((z) => this.countGoal(z.id) < (targets.get(z.id) ?? 0) && this.levelFits(z, bot.level));
    if (!fits.length) return false;
    const towns = fits.filter((z) => isHub(z));
    const farms = fits.filter((z) => !isHub(z));
    const first = bot.habit === 'town' ? towns : bot.habit === 'farm' ? farms : this.rand() < 0.5 ? towns : farms;
    const pool = first.length ? first : fits;
    const goal = pool[Math.floor(this.rand() * pool.length)]!;
    const hub = ZONES[this.hubFor(goal.id)];
    if (!hub || !this.levelFits(hub, bot.level)) return false;
    const slots = this.slots(hub);
    const room = (ch: number) => this.countIn(hub.id, ch) < this.capOf(hub.id, ch);
    // Where real players are and bots are fewest first; else the lowest CH with room.
    const real = slots.filter((ch) => this.real(hub.id, ch) > 0 && room(ch)).sort((a, b) => this.countIn(hub.id, a) - this.countIn(hub.id, b));
    const ch = real[0] ?? slots.find(room);
    if (ch === undefined) return false;
    const [lo, hi] = this.cfg.sessionMin;
    const span = bot.habit === 'long' ? [lo + (hi - lo) / 2, hi] : bot.habit === 'town' ? [lo, lo + (hi - lo) * 0.6] : [lo, hi];
    const minutes = span[0]! + this.rand() * (span[1]! - span[0]!);
    const inParty = this.rand() * 100 < this.cfg.partyPct;
    this.online.set(bot.id, {
      bot, zone: hub.id, ch, state: 'town', since: t, until: t + minutes * 60_000, puppet: null, inParty,
      goal: goal.id, next: goal.id === hub.id ? 0 : t + this.span(TOWN_STOP_S) * 1000, restAt: 0, restUntil: 0,
      ending: false, travelTo: null, travelSince: 0, arrive: null,
    });
    this.deps.played?.(bot.id);
    this.playedToday.add(bot.id);
    return true;
  }

  /** Bots meant for this map (there now, or on their way). */
  private countGoal(zoneId: string): number {
    let n = 0;
    for (const b of this.online.values()) if (b.goal === zoneId) n++;
    return n;
  }

  /**
   * A town: floor 1 anyone, a higher floor only a level that can be up there (the floor gate's level). A farm map: its
   * level range give or take a little (LEVEL_SLACK), and its floor's town must fit too.
   */
  private levelFits(zone: ZoneDef, level: number): boolean {
    const floorOk = floorOf(zone) <= 1 || level >= currentBalance().floorGate.minLevel;
    if (isHub(zone)) return floorOk;
    return floorOk && level >= zone.levels[0] - LEVEL_SLACK[0] && level <= zone.levels[1] + LEVEL_SLACK[1];
  }

  private body(b: Live, sim: Sim, at: { x: number; z: number }): void {
    const away = this.deps.keepAway;
    const keep = () => (away && this.cfg.blockKeep > 0 ? { r: this.cfg.blockKeep, from: away(b.bot.id, sim) } : null);
    b.puppet = new Puppet(sim, b.bot.id, botCharacterData(b.bot, this.deps.looks?.()), at, this.rand, keep, () => this.cfg);
    if (!b.travelTo) b.puppet.mode = b.state;
  }

  // ------------------------------------------------------------ the load guard (plan §6, owner 2026-12-05: 2 ms)

  private guard(ms: number): void {
    this.msSum += ms;
    this.msTicks++;
    const t = this.now();
    if (t - this.windowAt < GUARD_WINDOW_MS) return;
    const avg = this.msTicks ? this.msSum / this.msTicks : 0;
    this.lastMs = avg;
    this.msSum = 0;
    this.msTicks = 0;
    this.windowAt = t;
    const limit = this.cfg.perfMs;
    if (limit > 0 && avg > limit && this.scale > 0.125) {
      this.scale /= 2;
      this.calmSince = t;
      this.deps.log?.(`[bots] ${avg.toFixed(2)} ms per tick > ${limit} ms: bots shown per CH cut to ×${this.scale}`);
    } else if (avg > limit / 3 || limit <= 0) this.calmSince = t;
    else if (this.scale < 1 && t - this.calmSince >= GUARD_RECOVER_MS) {
      this.scale = Math.min(1, this.scale * 2);
      this.calmSince = t;
      this.deps.log?.(`[bots] load back down (${avg.toFixed(2)} ms per tick): bots shown per CH ×${this.scale}`);
    }
    if (limit <= 0 && this.scale < 1) this.scale = 1;
  }
}

/** Setting key: the Thai day the bots' levels were last raised (so a restart never raises them twice in one day). */
export const BOT_LEVEL_DAY_SETTING = 'bots_level_day';

/** What the daily level-up needs from the database (server/db.ts Db). */
export interface BotLevelDb {
  getSetting(key: string): string | null;
  setSetting(key: string, value: string | null): void;
  botsPlayedSince(since: number): { id: number; level: number }[];
  botRoster(): BotRow[];
  setBotLevels(rows: readonly { id: number; level: number }[]): void;
  recentRealPlayers(days?: number, now?: number): { levels: number[] };
}

/**
 * A Thai day turned over (BotDirector deps.newDay; owner 2026-12-06): every active bot that played since the last day
 * this ran (came online then, or was online during it) goes up BotConfig.levelDay levels, slower from levelSlow, never
 * above the highest level a real player has reached lately (plan §4.3; no real data = no change). Runs once per day
 * even across restarts; the first run ever only notes the day. Returns how many bots went up.
 */
export function botNewDay(db: BotLevelDb, day: number, played: readonly number[], rand: () => number = Math.random, now = Date.now()): number {
  const stored = Number(db.getSetting(BOT_LEVEL_DAY_SETTING));
  if (Number.isFinite(stored) && stored >= day) return 0;
  db.setSetting(BOT_LEVEL_DAY_SETTING, String(day));
  if (!stored) return 0;
  const cfg = readBotConfig(db.getSetting(BOTS_SETTING));
  const real = db.recentRealPlayers(7, now).levels;
  if (!real.length) return 0;
  const cap = Math.max(...real);
  const levels = new Map(db.botsPlayedSince(thaiDayStart(stored)).map((r) => [r.id, r.level]));
  const ids = new Set(played);
  for (const b of db.botRoster()) if (ids.has(b.id) && b.status === 'active') levels.set(b.id, b.level);
  const up: { id: number; level: number }[] = [];
  for (const [id, lv] of levels) {
    const next = dailyLevel(lv, cfg, cap, rand);
    if (next > lv) up.push({ id, level: next });
  }
  if (up.length) db.setBotLevels(up);
  return up.length;
}
