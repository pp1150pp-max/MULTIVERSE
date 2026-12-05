// Friends, friend requests and blocks. Unlike parties and trades they are saved (server/db.ts: friends,
// friend_requests, blocks) and belong to the ACCOUNT: adding a character befriends its whole account, and
// the list shows the character that account plays now, or played last.
//
// A request needs the other side to accept; it waits in the database, so an offline player can be asked.
// A block ends any friendship or request between the two and stops the blocked account sending friend
// requests, whispers, party invites and trade requests (world.ts asks blocks() for the last three).
// Guests can't use any of this. The world passes the messages on; this class only decides and stores.
//
// Player bots (docs/systems/bots.md, plan §5) answer to their names here like anyone else, and never reply: a request
// to one stays "waiting" (kept in memory, not in friend_requests) and goes once the bot has come online and left again,
// or after 24 hours; a block on one is saved (bot_blocks). Their rows carry an account id no account has (Db.botAlias),
// so nothing in the window tells them apart from people.
import type { Db } from './db';
import {
  BLOCK_MAX, FRIEND_MAX, FRIEND_NAME_MAX, FRIEND_PENDING_MAX, FRIEND_REREQUEST_GAP,
  type BlockEntry, type FriendChar, type FriendEntry, type FriendsView,
} from '../src/shared/friends';

/** What the world does for the friends system. */
export interface FriendsHost {
  /** The character this account plays right now (the newest login when it has several on), or null when offline. */
  playing(accountId: number): FriendChar | null;
  /** A system line in the chat of every character this account has online. */
  tell(accountId: number, text: string): void;
  /** Something on this account's friends window changed: send it the new view (if online). */
  changed(accountId: number): void;
  /** A bot's character while it is online (null = offline). Without it there are no bots. */
  botPlaying?(botId: number): FriendChar | null;
  /** The map a bot was last in (an offline bot's row). */
  botLastZone?(botId: number): string;
}

/** Who acts: the account and whether it is a guest. */
export interface FriendActor {
  accountId: number;
  guest: boolean;
}

/** A request to a bot: kept in memory only. `seen` = the bot has been online since it went out. */
interface BotRequest {
  botId: number;
  at: number;
  seen: boolean;
}

/** A request to a bot that never came online goes after this long (plan §5). */
export const BOT_REQUEST_MS = 24 * 3_600_000;

type Found = { accountId: number; name: string; guest: boolean };
type FoundBot = { botId: number; name: string };

export const FRIEND_GUEST_MSG = 'Guest ใช้ระบบเพื่อนไม่ได้ — สมัครสมาชิกเพื่อใช้งาน';

export class Friends {
  /** `${from}:${to}` → when (ms) the last request between them went out. */
  private readonly lastRequest = new Map<string, number>();
  /** account → its requests to bots. */
  private readonly botReqs = new Map<number, BotRequest[]>();
  /** bot → the accounts that blocked it (the bot keeps away from them). Loaded once; kept in step with bot_blocks. */
  private readonly botBlocked = new Map<number, Set<number>>();

  constructor(private readonly db: Db, private readonly host: FriendsHost, private readonly now: () => number = () => Date.now()) {
    for (const b of db.allBotBlocks()) this.blockedSet(b.botId).add(b.accountId);
  }

  /** Whether `blocker` blocked `other` (then `other` can't whisper, invite or ask to trade them). */
  blocks(blocker: number, other: number): boolean {
    return this.db.isBlocked(blocker, other);
  }

  /** The accounts on this one's friends list. */
  friendsOf(accountId: number): number[] {
    return this.db.friendIds(accountId);
  }

  /** How many friend requests wait for this account's answer. */
  incomingCount(accountId: number): number {
    return this.db.incomingRequests(accountId).length;
  }

  /** The accounts that blocked this bot (none = undefined). */
  botBlockers(botId: number): ReadonlySet<number> | undefined {
    const set = this.botBlocked.get(botId);
    return set?.size ? set : undefined;
  }

  private blockedSet(botId: number): Set<number> {
    let set = this.botBlocked.get(botId);
    if (!set) this.botBlocked.set(botId, (set = new Set()));
    return set;
  }

  /** Requests this account has waiting: to people and to bots (FRIEND_PENDING_MAX counts both). */
  private pending(accountId: number): number {
    return this.db.outgoingRequests(accountId).length + (this.botReqs.get(accountId)?.length ?? 0);
  }

  /** Blocks this account has: on people and on bots (BLOCK_MAX counts both). */
  private blockCount(accountId: number): number {
    return this.db.blockedIds(accountId).length + this.db.botBlocksOf(accountId).length;
  }

  private dropBotRequest(accountId: number, botId: number): boolean {
    const mine = this.botReqs.get(accountId);
    if (!mine?.some((r) => r.botId === botId)) return false;
    const keep = mine.filter((r) => r.botId !== botId);
    if (keep.length) this.botReqs.set(accountId, keep);
    else this.botReqs.delete(accountId);
    return true;
  }

  /** The character to show for an account: the one played now, else the last one. */
  private charOf(accountId: number): FriendEntry {
    const live = this.host.playing(accountId);
    return { acc: accountId, online: !!live, char: live ?? this.db.lastCharacter(accountId) };
  }

  /** A bot's row: like an account's, its character online now or where it was last. */
  private botEntry(botId: number): FriendEntry {
    const acc = this.db.botAlias(botId);
    const live = this.host.botPlaying?.(botId) ?? null;
    if (live) return { acc, online: true, char: live };
    const b = this.db.botBasic(botId);
    return { acc, online: false, char: b ? { name: b.name, cls: b.classId, lv: b.level, zone: this.host.botLastZone?.(botId) ?? '' } : null };
  }

  private nameOf(accountId: number): string {
    return this.charOf(accountId).char?.name ?? 'ผู้เล่น';
  }

  /** Everything this account's friends window shows. Rows for bots go in by time among the others, like anyone's. */
  view(accountId: number): FriendsView {
    const friends = this.db.friendIds(accountId).map((a) => this.charOf(a));
    friends.sort((x, y) => Number(y.online) - Number(x.online) || (x.char?.name ?? '').localeCompare(y.char?.name ?? ''));
    const byTime = <T>(rows: { at: number; v: T }[]): T[] => rows.sort((a, b) => a.at - b.at).map((r) => r.v);
    const blocked: BlockEntry[] = byTime([
      ...this.db.blockedIdsAt(accountId).map((r) => ({ at: r.at, v: { acc: r.id, name: this.db.lastCharacter(r.id)?.name ?? 'ผู้เล่น' } })),
      ...this.db.botBlocksOf(accountId).map((r) => ({ at: r.at, v: { acc: this.db.botAlias(r.botId), name: this.db.botBasic(r.botId)?.name ?? 'ผู้เล่น' } })),
    ]);
    return {
      friends,
      incoming: this.db.incomingRequests(accountId).map((a) => this.charOf(a)),
      outgoing: byTime([
        ...this.db.outgoingRequestsAt(accountId).map((r) => ({ at: r.at, v: this.charOf(r.id) })),
        ...(this.botReqs.get(accountId) ?? []).map((r) => ({ at: r.at, v: this.botEntry(r.botId) })),
      ]),
      blocked,
    };
  }

  /**
   * A character name from the client, checked: null = not a name at all, undefined = nobody. An active bot is found
   * online or not (an offline person is found too, plan §5); a retired one is not (like a deleted character).
   */
  private lookup(name: unknown): Found | FoundBot | null | undefined {
    if (typeof name !== 'string') return null;
    const n = name.trim();
    if (!n || n.length > FRIEND_NAME_MAX) return null;
    const real = this.db.characterByName(n);
    if (real) return real;
    const bot = this.host.botPlaying ? this.db.activeBotByName(n) : undefined;
    return bot && { botId: bot.id, name: bot.name };
  }

  /** `me` asks the account playing character `name` to be friends. Returns an error line, or null. */
  request(me: FriendActor, name: unknown): string | null {
    if (me.guest) return FRIEND_GUEST_MSG;
    const to = this.lookup(name);
    if (to === null) return null;
    if (!to) return 'ไม่พบตัวละครชื่อนี้';
    if ('botId' in to) return this.requestBot(me, to);
    if (to.guest) return 'เพิ่ม Guest เป็นเพื่อนไม่ได้';
    if (to.accountId === me.accountId) return 'เพิ่มตัวละครในบัญชีตัวเองเป็นเพื่อนไม่ได้';
    if (this.db.isBlocked(me.accountId, to.accountId)) return `คุณบล็อก ${to.name} ไว้ — ปลดบล็อกก่อนถึงจะเพิ่มเพื่อนได้`;
    // Neutral on purpose: a blocked player isn't told they are blocked.
    if (this.db.isBlocked(to.accountId, me.accountId)) return `ส่งคำขอเป็นเพื่อนถึง ${to.name} ไม่ได้`;
    if (this.db.areFriends(me.accountId, to.accountId)) return `${to.name} เป็นเพื่อนกับคุณอยู่แล้ว`;
    // They asked first: asking back accepts.
    if (this.db.hasFriendRequest(to.accountId, me.accountId)) return this.answer(me, to.accountId, true);
    if (this.db.hasFriendRequest(me.accountId, to.accountId)) return `ส่งคำขอถึง ${to.name} ไว้แล้ว รอคำตอบอยู่`;
    const full = this.fullBlock(me.accountId, to.accountId, to.name);
    if (full) return full;
    const gate = this.pendingGate(me.accountId, `${me.accountId}:${to.accountId}`, to.name);
    if (gate) return gate;
    this.db.addFriendRequest(me.accountId, to.accountId);
    this.host.tell(me.accountId, `ส่งคำขอเป็นเพื่อนถึง ${to.name} แล้ว`);
    this.host.tell(to.accountId, `${this.nameOf(me.accountId)} ขอเป็นเพื่อนกับคุณ — เปิดหน้าต่างเพื่อนเพื่อตอบ`);
    this.host.changed(me.accountId);
    this.host.changed(to.accountId);
    return null;
  }

  /** The pending cap and the re-request gap (both kinds of target, same words). Null = go ahead (and the gap starts). */
  private pendingGate(me: number, key: string, toName: string): string | null {
    if (this.pending(me) >= FRIEND_PENDING_MAX) {
      return `มีคำขอที่รอคำตอบอยู่ ${FRIEND_PENDING_MAX} คำขอแล้ว — ยกเลิกบางคำขอก่อน`;
    }
    const t = this.now();
    const last = this.lastRequest.get(key);
    if (last !== undefined && t - last < FRIEND_REREQUEST_GAP * 1000) {
      return `ส่งคำขอถึง ${toName} ซ้ำได้อีกใน ${Math.ceil((last + FRIEND_REREQUEST_GAP * 1000 - t) / 1000)} วินาที`;
    }
    this.lastRequest.set(key, t);
    for (const [k, at] of this.lastRequest) if (t - at >= FRIEND_REREQUEST_GAP * 1000) this.lastRequest.delete(k);
    return null;
  }

  /**
   * A request to a bot: the same checks in the same order as to a person who never answers (a bot blocks nobody, has
   * no friends, never asks first). It waits in the sender's window until it goes (botTick).
   */
  private requestBot(me: FriendActor, to: FoundBot): string | null {
    if (this.botBlocked.get(to.botId)?.has(me.accountId)) return `คุณบล็อก ${to.name} ไว้ — ปลดบล็อกก่อนถึงจะเพิ่มเพื่อนได้`;
    const mine = this.botReqs.get(me.accountId) ?? [];
    if (mine.some((r) => r.botId === to.botId)) return `ส่งคำขอถึง ${to.name} ไว้แล้ว รอคำตอบอยู่`;
    if (this.db.friendIds(me.accountId).length >= FRIEND_MAX) return `รายชื่อเพื่อนเต็มแล้ว (สูงสุด ${FRIEND_MAX} คน)`;
    const gate = this.pendingGate(me.accountId, `${me.accountId}:b${to.botId}`, to.name);
    if (gate) return gate;
    mine.push({ botId: to.botId, at: this.now(), seen: !!this.host.botPlaying?.(to.botId) });
    this.botReqs.set(me.accountId, mine);
    this.host.tell(me.accountId, `ส่งคำขอเป็นเพื่อนถึง ${to.name} แล้ว`);
    this.host.changed(me.accountId);
    return null;
  }

  /**
   * About once a second: a request to a bot goes once that bot has been online since and is gone again, or after
   * BOT_REQUEST_MS when it never came (plan §5). The sender's window just loses the row.
   */
  botTick(): void {
    const t = this.now();
    for (const [acc, list] of this.botReqs) {
      const keep = list.filter((r) => {
        if (this.host.botPlaying?.(r.botId)) {
          r.seen = true;
          return true;
        }
        return !r.seen && t - r.at < BOT_REQUEST_MS;
      });
      if (keep.length === list.length) continue;
      if (keep.length) this.botReqs.set(acc, keep);
      else this.botReqs.delete(acc);
      this.host.changed(acc);
    }
  }

  /** Why these two can't become friends because a list is full, or null. */
  private fullBlock(me: number, other: number, otherName: string): string | null {
    if (this.db.friendIds(me).length >= FRIEND_MAX) return `รายชื่อเพื่อนเต็มแล้ว (สูงสุด ${FRIEND_MAX} คน)`;
    if (this.db.friendIds(other).length >= FRIEND_MAX) return `รายชื่อเพื่อนของ ${otherName} เต็มแล้ว`;
    return null;
  }

  /** `me` accepts or declines the request from account `from`. Returns an error line, or null. */
  answer(me: FriendActor, from: unknown, yes: unknown): string | null {
    if (me.guest) return FRIEND_GUEST_MSG;
    if (!Number.isSafeInteger(from) || typeof yes !== 'boolean') return null;
    const fromAcc = from as number;
    if (!this.db.hasFriendRequest(fromAcc, me.accountId)) return yes ? 'คำขอนี้ไม่มีแล้ว' : null;
    const name = this.nameOf(fromAcc);
    if (yes) {
      const full = this.fullBlock(me.accountId, fromAcc, name);
      if (full) return full;
    }
    this.db.transaction(() => {
      this.db.removeFriendRequest(fromAcc, me.accountId);
      if (yes) {
        // A request the other way too would be left over: it's answered by this.
        this.db.removeFriendRequest(me.accountId, fromAcc);
        this.db.addFriend(me.accountId, fromAcc);
      }
    });
    if (yes) {
      this.host.tell(me.accountId, `คุณกับ ${name} เป็นเพื่อนกันแล้ว`);
      this.host.tell(fromAcc, `${this.nameOf(me.accountId)} ตอบรับคำขอเป็นเพื่อนแล้ว`);
    }
    this.host.changed(me.accountId);
    this.host.changed(fromAcc);
    return null;
  }

  /** `me` takes back its request to account `to` (or to the bot whose row carries that id). */
  cancel(me: FriendActor, to: unknown): string | null {
    if (me.guest) return FRIEND_GUEST_MSG;
    if (!Number.isSafeInteger(to)) return null;
    if (!this.db.removeFriendRequest(me.accountId, to as number)) {
      const botId = this.db.botByAlias(to as number);
      if (botId !== undefined && this.dropBotRequest(me.accountId, botId)) this.host.changed(me.accountId);
      return null;
    }
    this.host.changed(me.accountId);
    this.host.changed(to as number);
    return null;
  }

  /** `me` removes account `other` from its friends (both lists). */
  remove(me: FriendActor, other: unknown): string | null {
    if (me.guest) return FRIEND_GUEST_MSG;
    if (!Number.isSafeInteger(other)) return null;
    const o = other as number;
    if (!this.db.removeFriend(me.accountId, o)) return 'ไม่ได้เป็นเพื่อนกันอยู่';
    this.host.tell(me.accountId, `ลบ ${this.nameOf(o)} ออกจากรายชื่อเพื่อนแล้ว`);
    this.host.changed(me.accountId);
    this.host.changed(o);
    return null;
  }

  /** `me` blocks the account playing character `name` (or that bot). */
  block(me: FriendActor, name: unknown): string | null {
    if (me.guest) return FRIEND_GUEST_MSG;
    const to = this.lookup(name);
    if (to === null) return null;
    if (!to) return 'ไม่พบตัวละครชื่อนี้';
    if ('botId' in to) return this.blockBot(me, to);
    if (to.accountId === me.accountId) return 'บล็อกตัวละครในบัญชีตัวเองไม่ได้';
    if (this.db.isBlocked(me.accountId, to.accountId)) return `บล็อก ${to.name} ไว้อยู่แล้ว`;
    if (this.blockCount(me.accountId) >= BLOCK_MAX) return `บล็อกได้สูงสุด ${BLOCK_MAX} คน — ปลดบล็อกบางคนก่อน`;
    this.db.addBlock(me.accountId, to.accountId);
    this.host.tell(me.accountId, `บล็อก ${to.name} แล้ว — เขาจะส่งคำขอเพื่อน กระซิบ ชวนปาร์ตี้ หรือขอเทรดหาคุณไม่ได้`);
    this.host.changed(me.accountId);
    this.host.changed(to.accountId);
    return null;
  }

  /** A block on a bot: saved (bot_blocks), ends a waiting request to it, same words as for a person. */
  private blockBot(me: FriendActor, to: FoundBot): string | null {
    if (this.botBlocked.get(to.botId)?.has(me.accountId)) return `บล็อก ${to.name} ไว้อยู่แล้ว`;
    if (this.blockCount(me.accountId) >= BLOCK_MAX) return `บล็อกได้สูงสุด ${BLOCK_MAX} คน — ปลดบล็อกบางคนก่อน`;
    this.db.addBotBlock(me.accountId, to.botId, this.now());
    this.blockedSet(to.botId).add(me.accountId);
    this.dropBotRequest(me.accountId, to.botId);
    this.host.tell(me.accountId, `บล็อก ${to.name} แล้ว — เขาจะส่งคำขอเพื่อน กระซิบ ชวนปาร์ตี้ หรือขอเทรดหาคุณไม่ได้`);
    this.host.changed(me.accountId);
    return null;
  }

  /** `me` unblocks account `other` (or the bot whose row carries that id). */
  unblock(me: FriendActor, other: unknown): string | null {
    if (me.guest) return FRIEND_GUEST_MSG;
    if (!Number.isSafeInteger(other)) return null;
    const o = other as number;
    if (!this.db.removeBlock(me.accountId, o)) {
      const botId = this.db.botByAlias(o);
      if (botId === undefined || !this.db.removeBotBlock(me.accountId, botId)) return null;
      this.botBlocked.get(botId)?.delete(me.accountId);
      this.host.tell(me.accountId, `ปลดบล็อก ${this.db.botBasic(botId)?.name ?? 'ผู้เล่น'} แล้ว`);
      this.host.changed(me.accountId);
      return null;
    }
    this.host.tell(me.accountId, `ปลดบล็อก ${this.db.lastCharacter(o)?.name ?? 'ผู้เล่น'} แล้ว`);
    this.host.changed(me.accountId);
    return null;
  }
}
