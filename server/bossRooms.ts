// Boss rooms: summoning, the party lobby, and the rooms themselves. Bosses no longer stand on the maps;
// each map has a summoner where they stood. A player puts 1–10 of that boss's keys in (they are gone at
// once); on their own they go straight in, a party leader's members are invited first (30 s to answer)
// and the leader starts or calls it off (the keys come back then). Everyone who accepted goes into a
// fresh copy of the boss's room (a channel: one Sim per group), with the boss's HP, attack and rewards
// times the keys; the boss appears after a countdown (/admin roomBossDelay) that starts once everyone sent in has loaded the
// map, or the longest wait (/admin roomLoadWait) is up (server/loadGate.ts, owner 2026-11-24). After the kill there are 90 s to pick things up
// (the portal opens, clicked to leave), then everyone is sent out next to the summoner; a group that all
// lie dead at once has lost and goes out there too (owner 2026-11-12: win or lose, by the summoner).
//
// Everything is in memory (a restart sends everyone to town anyway and gives open lobbies' keys back).
// Keyed on character ids, because a player's id inside a Sim changes whenever they change zone.
import { Sim } from '../src/shared/sim/Sim';
import { LoadGate } from './loadGate';
import { currentBalance } from '../src/shared/balance';
import type { Player } from '../src/shared/sim/Player';
import { BOSS_ROOMS, ZONES } from '../src/shared/data/zones';
import { MONSTERS } from '../src/shared/data/monsters';
import { BOSS_KEY, BOSS_QUEST_KEY, STONE_NAME } from '../src/shared/data/stones';
import { SUMMONER_RANGE } from '../src/shared/sim/terrain';
import type { BossKey, StoneKind } from '../src/shared/types';
import {
  bossShortName, ROOM_END_SECONDS, ROOM_INVITE_SECONDS, ROOM_KEYS_MAX, ROOM_LOBBY_SECONDS, ROOM_WIPE_SECONDS,
  type RoomAnswer, type RoomLobbyView, type RoomSnap,
} from '../src/shared/bossRoom';

/** A character in the world, as far as boss rooms care. `player` / `sim` are the live ones. */
export interface RoomActor {
  charId: number;
  name: string;
  player: Player;
  sim: Sim;
}

/** What the world does for the boss rooms. */
export interface RoomHost {
  actor(charId: number): RoomActor | undefined;
  /** This character's party: its leader and every member (online or not). */
  party(charId: number): { leader: number; members: { charId: number; name: string }[] } | undefined;
  tell(charId: number, text: string): void;
  invite(charId: number, id: number, from: string, boss: string, keys: number, seconds: number): void;
  inviteGone(charId: number, id: number): void;
  lobby(charId: number, view: RoomLobbyView | null): void;
  /** Moves these characters into the room's Sim (all of them at its entrance). */
  enter(charIds: number[], sim: Sim): void;
  /** Sends this player out of its room, next to the summoner of its map: the living walk out, the dead get up there. */
  toLair(sim: Sim, player: Player): void;
  /** Gives keys back: into the bag if there is room (and the character is online), else by mail. */
  refund(charId: number, key: StoneKind, n: number): void;
  save(charId: number): void;
  /** A room's boss died: a run for the boss leaderboard, `ms` from the boss appearing to its death. */
  cleared?(run: { boss: string; keys: number; ms: number; entrants: number; players: Player[] }): void;
  /** A run ended with the boss out (Power data, src/shared/powerStats.ts): won or lost, seconds since the boss came, who fought and how often each went down. */
  fightEnd?(f: { boss: string; keys: number; result: 'win' | 'lose'; sec: number; fighters: { player: Player; deaths: number }[] }): void;
}

interface Lobby {
  id: number;
  leader: number;
  leaderName: string;
  /** The map whose summoner was used. */
  field: string;
  boss: string;
  key: StoneKind;
  keys: number;
  /** Opened with the quest key (taken like a dropped key, given back the same way: owner 2026-11-24). */
  quest: boolean;
  answers: Map<number, { name: string; answer: RoomAnswer }>;
  /** When (ms) unanswered invites count as "no", and when the lobby is called off. */
  inviteUntil: number;
  until: number;
}

export interface Run {
  sim: Sim;
  boss: string;
  keys: number;
  channel: number;
  /** When (ms) everyone is sent to town, once the boss is dead. */
  endAt: number | null;
  /** Everyone is down: when (ms) the group has lost unless someone gets up. */
  wipeAt: number | null;
  /** Waiting for everyone to load before the boss countdown starts (null once it has). */
  gate: LoadGate | null;
  /** How many were sent in: one = a solo run, more = a party run, whoever is left at the end. */
  entrants: number;
  /** Power data: everyone seen in the room once the boss came, how often each went down, who was up last tick. */
  fighters: Map<Player, number>;
  up: Set<Player>;
  /** The fight's end was recorded. */
  logged: boolean;
}

export class BossRooms {
  private readonly lobbies = new Map<number, Lobby>();
  private readonly runs = new Map<Sim, Run>();
  private nextId = 1;

  constructor(private readonly host: RoomHost, private readonly now: () => number = () => Date.now()) {}

  /** Every room's Sim, for the world to step. */
  sims(): Sim[] {
    return [...this.runs.keys()];
  }

  run(sim: Sim): Run | undefined {
    return this.runs.get(sim);
  }

  /** What this player in this Sim sees of its room (undefined outside rooms). */
  snap(sim: Sim, p: Player): RoomSnap | undefined {
    const r = this.runs.get(sim);
    if (!r) return undefined;
    const snap: RoomSnap = { boss: r.boss, keys: r.keys, channel: r.channel, revives: sim.revivesLeft(p) };
    if (r.endAt !== null) snap.leaveIn = Math.max(0, Math.ceil((r.endAt - this.now()) / 1000));
    if (sim.bossAt !== null) snap.bossIn = Math.max(0, sim.bossAt - sim.time);
    if (r.gate && sim.waiting) snap.bossWait = r.gate.view();
    if (r.wipeAt !== null) snap.wipeIn = Math.max(0, (r.wipeAt - this.now()) / 1000);
    return snap;
  }

  /** How many groups are in each room right now (for the admin page). */
  counts(): Map<string, number> {
    const out = new Map<string, number>();
    for (const r of this.runs.values()) out.set(r.sim.zone.id, (out.get(r.sim.zone.id) ?? 0) + 1);
    return out;
  }

  private lobbyOf(charId: number): Lobby | undefined {
    for (const l of this.lobbies.values()) if (l.leader === charId) return l;
    return undefined;
  }

  private inRoom(charId: number): boolean {
    const a = this.host.actor(charId);
    return !!a && this.runs.has(a.sim);
  }

  // ------------------------------------------------------------ actions (checked here; the world checks the types)

  /**
   * Puts `keys` keys into the summoner the player stands next to. With `quest`, the quest key instead: always ×1, and
   * used up like a dropped key (owner 2026-11-24, it trades now). Returns a Thai error, or null.
   */
  open(charId: number, keys: unknown, quest = false): string | null {
    const a = this.host.actor(charId);
    if (!a) return null;
    const p = a.player;
    const lair = a.sim.zone.lair;
    if (!p.alive) return 'ตายอยู่ ใส่กุญแจไม่ได้';
    if (!lair || Math.hypot(p.x - lair.x, p.z - lair.z) > SUMMONER_RANGE + 0.5) return 'ต้องยืนข้างแท่นเรียกบอสก่อน';
    if (quest) keys = 1;
    if (typeof keys !== 'number' || !Number.isInteger(keys) || keys < 1 || keys > ROOM_KEYS_MAX) return `ใส่กุญแจได้ครั้งละ 1–${ROOM_KEYS_MAX} อัน`;
    if (this.lobbyOf(charId)) return 'คุณเปิดประตูห้องบอสค้างอยู่แล้ว — เริ่มหรือยกเลิกก่อน';
    const party = this.host.party(charId);
    if (party && party.leader !== charId) return 'ในปาร์ตี้ เฉพาะหัวตี้เท่านั้นที่ใส่กุญแจได้';
    const key = quest ? BOSS_QUEST_KEY[lair.boss] : BOSS_KEY[lair.boss];
    const bossName = bossShortName(MONSTERS[lair.boss].nameTh);
    if (!key) return null;
    if (p.stoneCount(key) < keys) return quest ? `ไม่มี${STONE_NAME[key]}` : `${STONE_NAME[key]}ไม่พอ (มี ${p.stoneCount(key)} อัน)`;
    // Gone at once (owner); given back only if the summoning is called off. The quest key too.
    p.takeStones(key, keys);
    this.host.save(charId);
    const field = a.sim.zone.id;
    const others = (party?.members ?? []).filter((m) => m.charId !== charId && this.host.actor(m.charId) && !this.inRoom(m.charId));
    if (!others.length) {
      this.startRun(field, lair.boss, keys, [charId]);
      return null;
    }
    const t = this.now();
    const lobby: Lobby = {
      id: this.nextId++, leader: charId, leaderName: a.name, field, boss: lair.boss, key, keys, quest,
      answers: new Map(others.map((m) => [m.charId, { name: m.name, answer: 'wait' as RoomAnswer }])),
      inviteUntil: t + ROOM_INVITE_SECONDS * 1000, until: t + ROOM_LOBBY_SECONDS * 1000,
    };
    this.lobbies.set(lobby.id, lobby);
    for (const m of others) this.host.invite(m.charId, lobby.id, a.name, bossName, keys, ROOM_INVITE_SECONDS);
    this.host.tell(charId, `${quest ? 'ใช้' : 'ใส่'}${STONE_NAME[key]} ×${keys} แล้ว — รอสมาชิกตอบรับ แล้วกดเริ่ม`);
    this.sendLobby(lobby);
    return null;
  }

  answer(charId: number, id: unknown, yes: unknown): string | null {
    const l = typeof id === 'number' ? this.lobbies.get(id) : undefined;
    const me = l?.answers.get(charId);
    if (!l || !me || typeof yes !== 'boolean') return null;
    this.host.inviteGone(charId, l.id);
    if (me.answer !== 'wait') return null;
    me.answer = yes ? 'yes' : 'no';
    this.host.tell(l.leader, `${me.name} ${yes ? 'ตอบรับ' : 'ปฏิเสธ'}การตีบอส`);
    this.sendLobby(l);
    return null;
  }

  start(charId: number): string | null {
    const l = this.lobbyOf(charId);
    if (!l) return null;
    // Members answer first (owner): start opens once everyone has said yes or no, or the 30 s are up.
    const waiting = [...l.answers.values()].some((m) => m.answer === 'wait') && this.now() < l.inviteUntil;
    if (waiting) return `รอสมาชิกตอบก่อน (อีก ${Math.ceil((l.inviteUntil - this.now()) / 1000)} วิ)`;
    const leader = this.host.actor(charId);
    if (!leader?.player.alive) return 'ตายอยู่ เริ่มไม่ได้';
    const party = this.host.party(charId);
    const going = [charId];
    for (const [id, m] of l.answers) {
      const a = this.host.actor(id);
      const still = party?.members.some((x) => x.charId === id);
      if (m.answer === 'yes' && a && a.player.alive && still && !this.inRoom(id)) going.push(id);
    }
    this.close(l, null);
    this.startRun(l.field, l.boss, l.keys, going);
    return null;
  }

  /** The leader called it off: the keys go back. */
  cancel(charId: number): string | null {
    const l = this.lobbyOf(charId);
    if (l) this.close(l, 'ยกเลิกการตีบอสแล้ว — คืนกุญแจให้หัวตี้');
    return null;
  }

  // ------------------------------------------------------------ the world tells us

  /** The browser has the map up after a zone change (`zoneReady`): only counts if this character's room waits for it. */
  loaded(charId: number): void {
    const a = this.host.actor(charId);
    const r = a && this.runs.get(a.sim);
    if (r?.gate) {
      r.gate.loaded(charId);
      if (r.gate.check(this.now())) r.gate = null;
    }
  }

  /** The character left the game or its party: its own lobby is called off, an invite to it counts as "no". */
  gone(charId: number): void {
    const own = this.lobbyOf(charId);
    if (own) this.close(own, `${own.leaderName} ออกจากปาร์ตี้หรือออกจากเกม — ยกเลิกการตีบอส คืนกุญแจแล้ว`);
    for (const l of this.lobbies.values()) {
      const m = l.answers.get(charId);
      if (!m || m.answer === 'no') continue;
      this.host.inviteGone(charId, l.id);
      m.answer = 'no';
      this.sendLobby(l);
    }
  }

  /** The server is stopping: every open lobby's keys go back now (before the characters are saved). */
  closeAll(): void {
    for (const l of [...this.lobbies.values()]) this.close(l, 'เซิร์ฟเวอร์กำลังปิด — คืนกุญแจแล้ว');
  }

  // ------------------------------------------------------------ time

  tick(): void {
    const t = this.now();
    for (const l of [...this.lobbies.values()]) {
      if (t >= l.until) {
        this.close(l, 'หัวตี้ไม่ได้กดเริ่มภายในเวลา — ยกเลิกการตีบอส คืนกุญแจแล้ว');
        continue;
      }
      if (t >= l.inviteUntil) {
        let changed = false;
        for (const [id, m] of l.answers) {
          if (m.answer !== 'wait') continue;
          m.answer = 'no';
          this.host.inviteGone(id, l.id);
          changed = true;
        }
        if (changed) this.sendLobby(l);
      }
    }
    for (const r of [...this.runs.values()]) this.tickRun(r, t);
  }

  private tickRun(r: Run, t: number): void {
    const sim = r.sim;
    if (!sim.players.length) {
      this.runs.delete(sim);
      return;
    }
    if (r.gate?.check(t)) r.gate = null;
    if (sim.bossArrivedAt !== null && !r.logged) this.countFighters(r);
    if (sim.cleared && r.endAt === null) {
      r.endAt = t + ROOM_END_SECONDS * 1000;
      if (sim.bossArrivedAt !== null && sim.clearedAt !== null) {
        const ms = Math.round((sim.clearedAt - sim.bossArrivedAt) * 1000);
        this.host.cleared?.({ boss: r.boss, keys: r.keys, ms, entrants: r.entrants, players: [...sim.players] });
      }
      this.logFight(r, 'win');
      for (const p of sim.players) {
        sim.log(`ปราบบอสสำเร็จ! เก็บของได้ ${ROOM_END_SECONDS} วินาทีก่อนออกไปที่แท่นเรียกบอส — คลิกที่ประตูเพื่อออกก่อนได้`, '#ffcf5a', p.id);
      }
    }
    // Everyone down: ROOM_WIPE_SECONDS to get someone up with a feather, else the group has lost (owner).
    const down = !sim.cleared && sim.players.every((p) => !p.alive);
    if (!down) r.wipeAt = null;
    else if (r.wipeAt === null) {
      const wipeSec = currentBalance().roomWipeSec;
      r.wipeAt = t + wipeSec * 1000;
      for (const p of sim.players) sim.log(`ทุกคนล้มหมด! ใช้ขนนกฟีนิกซ์ภายใน ${wipeSec} วินาที ไม่อย่างนั้นทีมจะแพ้`, '#ff6a5a', p.id);
    }
    const lost = down && r.wipeAt !== null && t >= r.wipeAt;
    if (lost) {
      for (const p of sim.players) sim.log('ทีมพ่ายแพ้ — ออกไปที่แท่นเรียกบอส', '#ff6a5a', p.id);
      this.logFight(r, 'lose');
    }
    if (lost || (r.endAt !== null && t >= r.endAt)) {
      for (const p of [...sim.players]) this.host.toLair(sim, p);
    }
  }

  // ------------------------------------------------------------ helpers

  /** Power data: notes everyone fighting and counts each time one goes down. */
  private countFighters(r: Run): void {
    for (const p of r.sim.players) {
      if (!r.fighters.has(p)) r.fighters.set(p, 0);
      if (p.alive) r.up.add(p);
      else if (r.up.delete(p)) r.fighters.set(p, r.fighters.get(p)! + 1);
    }
  }

  /** Power data: the fight's end, once (the boss came; a group that leaves before it ends is not recorded). */
  private logFight(r: Run, result: 'win' | 'lose'): void {
    const sim = r.sim;
    if (r.logged || sim.bossArrivedAt === null) return;
    r.logged = true;
    this.countFighters(r);
    const sec = (result === 'win' && sim.clearedAt !== null ? sim.clearedAt : sim.time) - sim.bossArrivedAt;
    const fighters = [...r.fighters].map(([player, deaths]) => ({ player, deaths }));
    if (fighters.length) this.host.fightEnd?.({ boss: r.boss, keys: r.keys, result, sec, fighters });
  }

  private startRun(field: string, boss: string, keys: number, charIds: number[]): void {
    const room = BOSS_ROOMS[field];
    if (!room) return;
    const used = new Set([...this.runs.values()].filter((r) => r.sim.zone.id === room.id).map((r) => r.channel));
    let channel = 1;
    while (used.has(channel)) channel++;
    const bal = currentBalance();
    const sim = new Sim(room, { keys, bossDelay: bal.roomBossDelay, hold: true });
    const run: Run = { sim, boss, keys, channel, endAt: null, wipeAt: null, gate: null, entrants: charIds.length, fighters: new Map(), up: new Set(), logged: false };
    this.runs.set(sim, run);
    this.host.enter(charIds, sim);
    // The countdown waits for those actually sent in (one away from the keyboard is not moved) to load the map.
    if (sim.waiting) {
      const gate = new LoadGate(sim, this.now() + bal.roomLoadWait * 1000, (id) => this.host.actor(id)?.sim);
      for (const id of charIds) gate.add(id);
      if (!gate.check(this.now())) run.gate = gate;
    }
    const bossName = bossShortName(MONSTERS[boss].nameTh);
    for (const id of charIds) this.host.tell(id, `เข้าสู่${room.nameTh} — ${bossName} ระดับ ×${keys} (ห้อง ${channel})`);
    console.log(`[rooms] ${room.id} #${channel} x${keys}: ${charIds.length} player(s) (${ZONES[field]?.name ?? field})`);
  }

  /** Ends a lobby: `why` set = called off (the keys go back to the leader, everyone is told). */
  private close(l: Lobby, why: string | null): void {
    this.lobbies.delete(l.id);
    for (const [id, m] of l.answers) {
      if (m.answer === 'wait') this.host.inviteGone(id, l.id);
      if (why && m.answer === 'yes') this.host.tell(id, why);
    }
    this.host.lobby(l.leader, null);
    if (why) {
      this.host.refund(l.leader, l.key, l.keys);
      this.host.tell(l.leader, why);
    }
  }

  private sendLobby(l: Lobby): void {
    this.host.lobby(l.leader, {
      id: l.id, boss: l.boss, keys: l.keys, left: Math.max(0, Math.ceil((l.until - this.now()) / 1000)),
      answerLeft: Math.max(0, Math.ceil((l.inviteUntil - this.now()) / 1000)),
      members: [...l.answers.values()].map((m) => ({ name: m.name, answer: m.answer })),
    });
  }
}
