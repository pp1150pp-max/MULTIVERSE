// Player bots in the game (docs/systems/bots.md, plan docs/plans/BOT_PLAYERS_PLAN.md §3, §6, §6.1): which roster bots are
// online, which town and CH each is in, and their bodies (server/botPuppet.ts) in the CHs that have real players.
//
// - Off screen (plan §6): a bot in a CH with no real player is just a map id, a CH number and when it leaves. No body, no
//   Sim (a free CH stays without one: bots never open or keep a channel), nothing ticked.
// - On screen: once a CH has a real player, each of its bots gets a Puppet in that Sim (never in sim.players). The last
//   real player leaving drops them again.
// - Real players are placed exactly as before (Channels counts sim.players only); bots fill CHs that have real players
//   first, never past real + bots = CH_SOLO_CAP.
// - Bots join and leave one at a time, spaced at random, aiming at (per map target, total cap) × the hour graph (Thai time).
//
// Knows nothing of sockets or sessions (server/world.ts asks it), so tests drive it with plain Channels and Sims.
// PR 3: towns only. Farm maps (PR 5), drain and "fewer when busy" (PR 7) come later.
import type { Sim } from '../src/shared/sim/Sim';
import type { Player } from '../src/shared/sim/Player';
import { CH_RESERVED, CH_SOLO_CAP, hasChannels } from '../src/shared/channels';
import { currentBalance } from '../src/shared/balance';
import { floorOf, isHub, ZONES, type ZoneDef } from '../src/shared/data/zones';
import { mapTargets, type BotConfig, type BotLive, type BotRow, type BotState } from '../src/shared/bots';
import type { Channels } from './channels';
import { anyTownSpot, botCharacterData, Puppet } from './botPuppet';

/** How often the director decides who joins / leaves / moves (ms). Tests set BOT_STEP_MS to go faster. */
export const BOT_STEP_MS = Math.max(50, Number(process.env.BOT_STEP_MS) || 5000);
/** Bots that were online when the server stopped come back within this window after it starts (plan §3.3: 1–3 minutes). */
export const BOT_RETURN_MS: [number, number] = process.env.BOT_STEP_MS ? [0, 1] : [60_000, 180_000];
/** Chance per step that one more bot joins while under target (spaces joins out at random). */
const JOIN_CHANCE = 0.6;
/** The load guard looks at this long a window, and gives the bots back after this long under a third of the limit. */
const GUARD_WINDOW_MS = 60_000;
const GUARD_RECOVER_MS = 10 * 60_000;

/** The hour of the day in Thailand (UTC+7, no daylight saving), whatever the server's clock zone is. */
export const thaiHour = (now: number): number => new Date(now + 7 * 3_600_000).getUTCHours();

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
   * A real player is about to be put into this Sim. If it had none, its bots get their bodies now, anywhere in town (the
   * newcomer hasn't seen anything yet, plan §3.3), and before the newcomer, so their ids are older like people already there.
   */
  entering(sim: Sim): void {
    if (sim.players.length) return;
    const c = this.channels.of(sim);
    if (!c) return;
    for (const b of this.online.values()) {
      if (b.zone === c.zone.id && b.ch === c.ch && !b.puppet) this.body(b, sim, anyTownSpot(sim, this.rand));
    }
  }

  /**
   * Every game tick: bodies follow which CHs have real players (made at the login spot for a bot that just came, dropped
   * when the last real player left or the Sim closed), then every body walks. Returns the ms it took (the [perf] line).
   */
  frame(dt: number): number {
    const t0 = performance.now();
    if (this.now() - this.lastStep >= BOT_STEP_MS) this.step();
    const live = new Set(this.channels.sims());
    for (const b of this.online.values()) {
      const c = this.channels.get(b.zone, b.ch);
      const shown = c && live.has(c.sim) && c.sim.players.length > 0 ? c.sim : null;
      if (b.puppet && b.puppet.sim !== shown) b.puppet = null;
      if (shown && !b.puppet) this.body(b, shown, shown.spawnPoint());
      b.puppet?.step(dt);
    }
    const ms = performance.now() - t0;
    this.guard(ms);
    return ms;
  }

  /** Every bot leaves at once (the switch went off, or "ปิดบอททั้งหมดทันที"). */
  clear(): void {
    for (const id of [...this.online.keys()]) this.drop(id);
  }

  /** The "ตอนนี้" block of the /admin card. */
  live(): BotLive {
    const rows = new Map<string, BotLive['maps'][number]>();
    for (const zone of this.towns()) {
      const chs = hasChannels(zone) ? [...new Set([...this.channels.channels(zone.id).map((c) => c.ch), ...Array.from({ length: CH_RESERVED }, (_, i) => i + 1)])] : [1];
      for (const ch of chs.sort((a, b) => a - b)) {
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
    };
  }

  // ------------------------------------------------------------ the step (every BOT_STEP_MS)

  /** Who leaves, who joins, who moves CH. Public for tests. */
  step(): void {
    const t = this.now();
    this.lastStep = t;
    this.cfg = this.deps.config();
    if (!this.cfg.on) {
      if (this.online.size) this.deps.log?.(`[bots] switched off: ${this.online.size} left`);
      for (const id of [...this.online.keys()]) this.drop(id);
      this.returning.clear();
      return;
    }
    const roster = new Map(this.deps.roster().map((b) => [b.id, b]));
    // Gone from the roster (removed on the page), or its time is up: leaves. Only one ending a session per step.
    let ended = false;
    for (const [id, b] of this.online) {
      const row = roster.get(id);
      if (!row) this.drop(id);
      else if (!ended && t >= b.until) {
        this.drop(id);
        ended = true;
      } else b.bot = row;
    }
    const towns = this.towns();
    const targets = this.zoneTargets(towns);
    // More online than wanted (the hour graph went down): one leaves, the one whose session would end first.
    const want = [...targets.values()].reduce((s, n) => s + n, 0);
    if (this.online.size > want) {
      const first = [...this.online.values()].sort((a, b) => a.until - b.until)[0];
      if (first) this.drop(first.bot.id);
    }
    for (const zone of towns) this.rebalance(zone, targets.get(zone.id) ?? 0);
    this.join(roster, towns, targets, t);
  }

  /** The towns bots may be in now: every floor's town that is in the game (PR 3: no farm maps yet). */
  private towns(): ZoneDef[] {
    return Object.values(ZONES).filter((z) => isHub(z) && !z.roomOf && this.channels.has(z.id));
  }

  /** How many bots each town wants now: its target × the hour graph, all of them together never past the total cap. */
  private zoneTargets(towns: ZoneDef[]): Map<string, number> {
    const pct = (this.cfg.hours[thaiHour(this.now())] ?? 100) / 100;
    const per = mapTargets(this.cfg);
    const out = new Map<string, number>();
    let left = Math.round(this.cfg.total * pct);
    for (const z of towns) {
      const n = Math.min(left, Math.round((per[z.id] ?? 0) * pct), this.roomIn(z));
      out.set(z.id, n);
      left -= n;
    }
    return out;
  }

  private wanted(): number {
    return [...this.zoneTargets(this.towns()).values()].reduce((s, n) => s + n, 0);
  }

  /** How many bots a town can hold at all: each of its CH slots up to perChTown (a town without channels: its one room). */
  private roomIn(zone: ZoneDef): number {
    const slots = hasChannels(zone) ? Math.max(CH_RESERVED, ...this.channels.channels(zone.id).map((c) => c.ch)) : 1;
    return slots * this.cfg.perChTown;
  }

  /** Real players in a CH (0 when it has no Sim). */
  private real(zoneId: string, ch: number): number {
    const c = this.channels.get(zoneId, ch);
    return c ? this.channels.count(c) : 0;
  }

  /** How many bots a CH takes now: perChTown (cut by the load guard where people see them), never past CH_SOLO_CAP with the real ones. */
  private capOf(zoneId: string, ch: number): number {
    const real = this.real(zoneId, ch);
    const per = real ? Math.floor(this.cfg.perChTown * this.scale) : this.cfg.perChTown;
    return Math.max(0, Math.min(per, CH_SOLO_CAP - real));
  }

  /** The CH numbers bots may be in on this map: CH 1–CH_RESERVED and any open one above (a town without channels: CH 1). */
  private slots(zone: ZoneDef): number[] {
    if (!hasChannels(zone)) return [1];
    const open = this.channels.channels(zone.id).map((c) => c.ch);
    return [...new Set([...Array.from({ length: CH_RESERVED }, (_, i) => i + 1), ...open])].sort((a, b) => a - b);
  }

  /**
   * Keeps one town's bots where they fit: none in a CH number this map no longer has, none past a CH's cap (real players
   * came in), and CHs with real players filled before empty ones (a bot off screen may move; one on screen stays).
   */
  private rebalance(zone: ZoneDef, target: number): void {
    const mine = [...this.online.values()].filter((b) => b.zone === zone.id);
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
      if (ch === undefined || mine.length > target + 1) this.drop(b.bot.id);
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
    if (b.ch !== ch) b.puppet = null;
    b.ch = ch;
    used.get(ch)!.push(b);
  }

  /** One bot comes online (sometimes none: joins are spaced at random), plus any due back after a restart. */
  private join(roster: Map<number, BotRow>, towns: ZoneDef[], targets: Map<string, number>, t: number): void {
    const due = [...this.returning].filter(([, at]) => t >= at).map(([id]) => id);
    for (const id of due) {
      this.returning.delete(id);
      const row = roster.get(id);
      if (row && !this.online.has(id)) this.add(row, towns, targets, t);
    }
    if (this.rand() >= JOIN_CHANCE) return;
    const free = [...roster.values()].filter((b) => !this.online.has(b.id) && !this.returning.has(b.id));
    if (!free.length) return;
    this.add(free[Math.floor(this.rand() * free.length)]!, towns, targets, t);
  }

  /** Puts a bot in a town that still wants bots and suits its level, in the CH that needs one most. False = nowhere. */
  private add(bot: BotRow, towns: ZoneDef[], targets: Map<string, number>, t: number): boolean {
    const fits = towns.filter((z) => this.countZone(z.id) < (targets.get(z.id) ?? 0) && this.levelFits(z, bot.level));
    if (!fits.length) return false;
    const zone = fits[Math.floor(this.rand() * fits.length)]!;
    const slots = this.slots(zone);
    const room = (ch: number) => this.countIn(zone.id, ch) < this.capOf(zone.id, ch);
    // Where real players are and bots are fewest first; else the lowest CH with room.
    const real = slots.filter((ch) => this.real(zone.id, ch) > 0 && room(ch)).sort((a, b) => this.countIn(zone.id, a) - this.countIn(zone.id, b));
    const ch = real[0] ?? slots.find(room);
    if (ch === undefined) return false;
    const [lo, hi] = this.cfg.sessionMin;
    const span = bot.habit === 'long' ? [lo + (hi - lo) / 2, hi] : bot.habit === 'town' ? [lo, lo + (hi - lo) * 0.6] : [lo, hi];
    const minutes = span[0]! + this.rand() * (span[1]! - span[0]!);
    const inParty = this.rand() * 100 < this.cfg.partyPct;
    this.online.set(bot.id, { bot, zone: zone.id, ch, state: 'town', since: t, until: t + minutes * 60_000, puppet: null, inParty });
    this.deps.played?.(bot.id);
    return true;
  }

  private countZone(zoneId: string): number {
    let n = 0;
    for (const b of this.online.values()) if (b.zone === zoneId) n++;
    return n;
  }

  /** Floor 1's town: anyone. A higher floor's town: only a level that can be up there (the floor gate's level). */
  private levelFits(zone: ZoneDef, level: number): boolean {
    return floorOf(zone) <= 1 || level >= currentBalance().floorGate.minLevel;
  }

  private body(b: Live, sim: Sim, at: { x: number; z: number }): void {
    const away = this.deps.keepAway;
    const keep = () => (away && this.cfg.blockKeep > 0 ? { r: this.cfg.blockKeep, from: away(b.bot.id, sim) } : null);
    b.puppet = new Puppet(sim, b.bot.id, botCharacterData(b.bot), at, this.rand, keep);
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
