// Leaderboards (rules: docs/systems/leaderboard.md, shared rules: src/shared/leaderboard.ts). A board is computed
// only when someone opens it and the kept copy is older than the owner's refresh time, so nothing runs while nobody
// looks. The level, card and gold boards come from one read of all characters; a boss board from its own records
// (a new record drops the kept copy, so it shows at once). Once a week the finished week's boss boards mail their
// top places the owner's rewards, in one transaction with the week's "dealt with" row. The admin page cleans the
// boards here too: records go to a trash for LB_TRASH_DAYS, and test accounts are left off everything.
import type { Db, LbBossFind, LbBossRow, LbCharRow, LbTestRow } from './db';
import {
  cleanLbOverrides, lbBosses, lbConfig, lbDayStart, lbTime, lbWeek, lbWeekEnd, LB_ADMIN_ROWS, LB_BOSS_KEYS, LB_MODE_NAME, LB_MODES,
  LB_SENDER, LB_SETTING, LB_TOP_MAX, LB_TRASH_DAYS,
  type LbConfig, type LbMode, type LbOverrides, type LbPublic, type LbQuery, type LbRecordFilter, type LbRow, type LbTier, type LbView,
} from '../src/shared/leaderboard';
import { describeAttach, hasAttach, MAIL_MS } from '../src/shared/mail';
import { expToNext, MAX_LEVEL } from '../src/shared/formulas';
import { MONSTERS } from '../src/shared/data/monsters';
import { bossShortName } from '../src/shared/bossRoom';

/** A ranked entry before it is cut to the places shown: who it is, for "your rank". */
interface Entry {
  row: Omit<LbRow, 'rank' | 'mine'>;
  accountId?: number;
  charIds?: number[];
}

interface Kept { at: number; entries: Entry[] }

/** A record's members as stored. */
export interface LbStored { c: number; a: number; n: string }

/** A record's member as the admin page shows it: `name` as it is now, `username` empty when the account is gone. */
export interface LbAdminMember { c: number; a: number; name: string; username: string; test: boolean }

/** A record as the admin page lists it; `hidden` = players don't see it. */
export interface LbAdminRow { id: number; boss: string; mode: string; week: string; ms: number; at: number; members: LbAdminMember[]; hidden: boolean }

/** A deleted record on the admin page. */
export interface LbAdminTrashRow extends LbAdminRow { deletedAt: number; deletedBy: string; expiresAt: number }

/** One place of the level, card or gold board, with the account behind it. */
export interface LbAdminPerson { rank: number; accountId: number; username: string; name: string; value: number }

const TRASH_MS = LB_TRASH_DAYS * 86_400_000;

/** A record in words, for the audit. */
const recordText = (r: LbBossRow): string =>
  `${r.boss} ${r.mode} สัปดาห์ ${r.week} ${lbTime(r.ms)} — ${(JSON.parse(r.members) as LbStored[]).map((m) => m.n).join(', ')}`;

const findOf = ({ from, to, ...f }: LbRecordFilter): LbBossFind => ({
  ...f,
  ...(from ? { from: lbDayStart(from)! } : {}),
  ...(to ? { to: lbDayStart(to)! + 86_400_000 } : {}),
});

export class Leaderboard {
  /** Level, cards and gold, computed together. */
  private people: { at: number; level: Entry[]; cards: Entry[]; gold: Entry[] } | null = null;
  private readonly bosses = new Map<string, Kept>();
  private conf: LbConfig | null = null;

  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  // ------------------------------------------------------------ settings

  overrides(): LbOverrides {
    const v = this.db.getSetting(LB_SETTING);
    if (!v) return {};
    try {
      const o = cleanLbOverrides(JSON.parse(v));
      return typeof o === 'string' ? {} : o;
    } catch {
      return {};
    }
  }

  config(): LbConfig {
    return this.conf ??= lbConfig(this.overrides());
  }

  /** Saves the owner's changes; returns the clean copy or a Thai error. */
  setOverrides(raw: unknown): LbOverrides | string {
    const o = cleanLbOverrides(raw);
    if (typeof o === 'string') return o;
    this.db.setSetting(LB_SETTING, Object.keys(o).length ? JSON.stringify(o) : null);
    this.conf = null;
    this.forget();
    return o;
  }

  publicConfig(): LbPublic {
    const c = this.config();
    return { on: c.on, boards: c.boards };
  }

  private forget(): void {
    this.people = null;
    this.bosses.clear();
  }

  // ------------------------------------------------------------ the boards

  /** A board as this character sees it; null = the system or that board is switched off. */
  view(accountId: number, charId: number, q: LbQuery): LbView | null {
    const c = this.config();
    if (!c.on || !c.boards[q.board]) return null;
    const kept = q.board === 'boss' ? this.bossBoard(q.boss, q.mode, q.period === 'week' ? lbWeek(this.now()) : null) : this.peopleBoards();
    const entries = 'entries' in kept ? kept.entries : kept[q.board as 'level' | 'cards' | 'gold'];
    const isMine = (e: Entry): boolean => (e.charIds ? e.charIds.includes(charId) : e.accountId === accountId);
    const asRow = (e: Entry, i: number): LbRow => ({ ...e.row, rank: i + 1, ...(isMine(e) ? { mine: true as const } : {}) });
    const at = entries.findIndex(isMine);
    const view: LbView = { q, rows: entries.slice(0, c.top).map(asRow), mine: at < 0 ? null : asRow(entries[at], at), at: kept.at };
    if (q.board === 'boss' && q.period === 'week') {
      view.weekEnds = lbWeekEnd(this.now());
      view.rewards = c.weekly ? c.rewards[q.mode] : [];
    }
    return view;
  }

  private fresh(at: number): boolean {
    return this.now() - at < this.config().minutes * 60_000;
  }

  /** Whether an account is listed (and rewarded). Guests never get here (the queries leave them out). */
  private eligible(accountId: number, role: string | null, banUntil: number | null): boolean {
    if (banUntil !== null && banUntil > this.now()) return false;
    if (this.config().hideAdmins && role !== null && this.db.isRole(role)) return false;
    return !this.db.lbIsTest(accountId);
  }

  private peopleBoards(): NonNullable<Leaderboard['people']> {
    if (this.people && this.fresh(this.people.at)) return this.people;
    const never = Number.MAX_SAFE_INTEGER;
    // Higher level first, then more EXP, then whoever got to that level first. At the cap the EXP left over from the
    // last level up does not count: whoever got there first stays above.
    const expOf = (c: LbCharRow): number => (c.level >= MAX_LEVEL ? 0 : c.exp);
    const better = (a: LbCharRow, b: LbCharRow): number =>
      b.level - a.level || expOf(b) - expOf(a) || (a.reachedAt ?? never) - (b.reachedAt ?? never) || a.charId - b.charId;
    const best = new Map<number, LbCharRow>();
    const gold = new Map<number, number>();
    for (const ch of this.db.lbCharacters()) {
      if (!this.eligible(ch.accountId, ch.role, ch.banUntil)) continue;
      gold.set(ch.accountId, (gold.get(ch.accountId) ?? 0) + ch.gold);
      const cur = best.get(ch.accountId);
      if (!cur || better(ch, cur) < 0) best.set(ch.accountId, ch);
    }
    for (const [acc, g] of this.db.lbStashGold()) if (gold.has(acc)) gold.set(acc, gold.get(acc)! + g);
    const ranked = [...best.values()].sort(better);
    const entry = (ch: LbCharRow, value: number): Entry => ({ accountId: ch.accountId, row: { names: [ch.name], value, cls: ch.classId } });
    const level = ranked.map((ch) => {
      const e = entry(ch, ch.level);
      e.row.exp = ch.level >= MAX_LEVEL ? 100 : Math.max(0, Math.min(99, Math.floor((ch.exp / expToNext(ch.level)) * 100)));
      return e;
    });
    const cards = [...this.db.lbCards()]
      .filter(([acc]) => best.has(acc))
      .sort(([a, x], [b, y]) => y.n - x.n || x.at - y.at || a - b)
      .map(([acc, x]) => entry(best.get(acc)!, x.n));
    const rich = [...gold].filter(([, g]) => g > 0)
      .sort(([a, x], [b, y]) => y - x || a - b)
      .map(([acc, g]) => entry(best.get(acc)!, g));
    return (this.people = { at: this.now(), level, cards, gold: rich });
  }

  private bossBoard(boss: string, mode: LbMode, week: string | null): Kept {
    const key = `${boss}|${mode}|${week ?? 'all'}`;
    const kept = this.bosses.get(key);
    if (kept && this.fresh(kept.at)) return kept;
    const seen = new Set<string>();
    const entries: Entry[] = [];
    for (const r of this.db.lbBossRows(boss, mode, week)) {
      // All time: rows come fastest first, so a team's first listed week is its best.
      if (seen.has(r.team)) continue;
      const m = this.members(r.members, r.at);
      if (!m) continue;
      seen.add(r.team);
      entries.push({ charIds: m.map((x) => x.c), row: { names: m.map((x) => x.n), value: r.ms } });
    }
    const out = { at: this.now(), entries };
    this.bosses.set(key, out);
    return out;
  }

  /**
   * A record's members under their names now, or null when the record isn't shown: any member's account is hidden,
   * or none of its characters is left. `here` = the character still exists (SQLite may hand a deleted character's
   * id to a new one, which is younger than the record).
   */
  private members(json: string, at: number): (LbStored & { here: boolean })[] | null {
    const stored = JSON.parse(json) as LbStored[];
    const out: (LbStored & { here: boolean })[] = [];
    for (const m of stored) {
      const found = this.db.lbMember(m.c);
      const here = !!found && found.accountId === m.a && found.createdAt <= at;
      if (here) {
        if (!this.eligible(m.a, found.role, found.banUntil)) return null;
      } else {
        // The character is gone: judge the account it belonged to.
        const acc = this.db.accountName(m.a);
        if (!acc || acc.guest) return null;
        if (!this.eligible(m.a, this.db.adminRole(m.a), this.db.activeBan(m.a, this.now())?.until ?? null)) return null;
      }
      out.push({ c: m.c, a: m.a, n: here ? found.name : m.n, here });
    }
    return out.some((m) => m.here) ? out : null;
  }

  // ------------------------------------------------------------ records

  /**
   * A boss room's boss died. Only runs with LB_BOSS_KEYS keys count. One entrant = a solo run; more = a party
   * run for those still in the room. Guests are stored like anyone (their record shows once they sign up). With
   * `skipStaffRuns`, a run with an admin or a test account among them is not stored for anyone.
   */
  record(run: { boss: string; keys: number; ms: number; entrants: number; members: LbStored[] }): void {
    if (run.keys !== LB_BOSS_KEYS || !run.members.length || !(run.ms > 0) || !lbBosses().includes(run.boss)) return;
    if (this.config().skipStaffRuns && run.members.some((m) => this.isStaffOrTest(m.a))) return;
    const mode: LbMode = run.entrants > 1 ? 'party' : 'solo';
    const members = [...run.members].sort((a, b) => a.c - b.c);
    const now = this.now();
    this.db.lbBossPut({ boss: run.boss, mode, week: lbWeek(now), team: members.map((m) => m.c).join(','), ms: run.ms, members: JSON.stringify(members), at: now });
    for (const key of this.bosses.keys()) if (key.startsWith(`${run.boss}|`)) this.bosses.delete(key);
  }

  private isStaffOrTest(accountId: number): boolean {
    const role = this.db.adminRole(accountId);
    return (role !== null && this.db.isRole(role)) || this.db.lbIsTest(accountId);
  }

  // ------------------------------------------------------------ weekly rewards

  /**
   * Deals with every finished week not yet dealt with: the reward mail to the top places of each boss board, to each
   * member of a party. A week finished while the rewards (or the system, or the boss board) are off pays nothing,
   * also after they are switched on again. Returns the mails sent.
   */
  payWeeks(): number {
    const now = this.now();
    // Runs every minute, so the trash is emptied of its old records here too.
    this.purgeTrash();
    let total = 0;
    for (const week of this.db.lbPendingWeeks(lbWeek(now))) {
      total += this.db.transaction(() => {
        if (!this.db.lbMarkPaid(week, now)) return 0;
        const c = this.config();
        if (!c.on || !c.weekly || !c.boards.boss) return 0;
        let mails = 0;
        for (const boss of lbBosses()) for (const mode of LB_MODES) mails += this.payBoard(week, boss, mode, c.rewards[mode], now);
        this.db.lbPaidMails(week, mails);
        return mails;
      });
    }
    return total;
  }

  private payBoard(week: string, boss: string, mode: LbMode, tiers: LbTier[], now: number): number {
    let rank = 0;
    let mails = 0;
    const last = tiers.at(-1)?.to ?? 0;
    for (const r of this.db.lbBossRows(boss, mode, week)) {
      if (rank >= last) break;
      const members = this.members(r.members, r.at);
      if (!members) continue;
      rank++;
      const tier = tiers.find((t) => rank <= t.to)!;
      const attach = { gold: tier.gold, items: tier.items };
      if (!hasAttach(attach)) continue;
      const name = bossShortName(MONSTERS[boss].nameTh);
      const date = week.split('-').reverse().join('/');
      const sendId = this.db.mailSendInsert({
        senderId: null, senderName: LB_SENDER, target: `อันดับ ${rank} ${name} (${LB_MODE_NAME[mode]}) สัปดาห์ ${date}`,
        title: `รางวัลอันดับ ${rank} — ${name}`,
        body: `สัปดาห์เริ่ม ${date} คุณได้อันดับ ${rank} กระดาน${LB_MODE_NAME[mode]} เวลา ${lbTime(r.ms)}\n${describeAttach(attach).join('\n')}\nกดรับของแนบได้เลย`,
        attach: JSON.stringify(attach), hasAttach: true, at: now, expiresAt: now + MAIL_MS,
      });
      for (const m of members) {
        if (!m.here) continue;
        this.db.mailBoxAdd(sendId, m.a, m.c);
        mails++;
      }
    }
    return mails;
  }

  // ------------------------------------------------------------ /admin

  private adminRow(r: LbBossRow): LbAdminRow {
    const members = (JSON.parse(r.members) as LbStored[]).map((m): LbAdminMember => {
      const found = this.db.lbMember(m.c);
      const here = !!found && found.accountId === m.a && found.createdAt <= r.at;
      return { c: m.c, a: m.a, name: here ? found.name : m.n, username: this.db.accountName(m.a)?.username ?? '', test: this.db.lbIsTest(m.a) };
    });
    return { id: r.id, boss: r.boss, mode: r.mode, week: r.week, ms: r.ms, at: r.at, members, hidden: !this.members(r.members, r.at) };
  }

  /** The records matching the filter, newest first (the first LB_ADMIN_ROWS), and how many match in all. */
  adminFind(filter: LbRecordFilter): { rows: LbAdminRow[]; total: number } {
    const { rows, total } = this.db.lbBossFind(findOf(filter), LB_ADMIN_ROWS);
    return { rows: rows.map((r) => this.adminRow(r)), total };
  }

  /**
   * Moves the ticked records to the trash. `at` must still match, so a row that a newer run has replaced since the
   * page listed it is left alone. Returns what was removed (for the audit).
   */
  adminDelete(refs: { id: number; at: number }[], by: string): string[] {
    return this.trash(() => refs.flatMap(({ id, at }) => {
      const r = this.db.lbBossGet(id);
      return r && r.at === at ? [r] : [];
    }), by);
  }

  /**
   * Moves every record matching the filter to the trash, if that is still `expect` of them (the number the admin
   * confirmed); otherwise nothing happens and null comes back.
   */
  adminDeleteMatching(filter: LbRecordFilter, expect: number, by: string): string[] | null {
    let changed = false;
    const gone = this.trash(() => {
      const { rows, total } = this.db.lbBossFind(findOf(filter), -1);
      changed = total !== expect;
      return changed ? [] : rows;
    }, by);
    return changed ? null : gone;
  }

  private trash(pick: () => LbBossRow[], by: string): string[] {
    const gone = this.db.transaction(() => {
      const now = this.now();
      // The same row ticked twice is removed (and counted) once.
      const rows = [...new Map(pick().map((r) => [r.id, r])).values()];
      for (const r of rows) this.db.lbBossTrash(r.id, now, by);
      return rows.map(recordText);
    });
    if (gone.length) this.bosses.clear();
    return gone;
  }

  /** Drops what has been in the trash for LB_TRASH_DAYS. */
  private purgeTrash(): void {
    this.db.lbTrashPurge(this.now() - TRASH_MS);
  }

  adminTrash(): { rows: LbAdminTrashRow[]; total: number } {
    this.purgeTrash();
    const rows = this.db.lbTrashRows(LB_ADMIN_ROWS).map((r) => ({
      ...this.adminRow(r), deletedAt: r.deletedAt, deletedBy: r.deletedBy, expiresAt: r.deletedAt + TRASH_MS,
    }));
    return { rows, total: this.db.lbTrashCount() };
  }

  /**
   * Puts trash records back. Where the team has an equal or faster record in that week by now, the deleted one stays
   * in the trash (`blocked`); a slower one is replaced and goes to the trash itself. A week already over is never paid
   * again (lbPendingWeeks counts the trash, so it was dealt with when it ended).
   */
  adminRestore(ids: number[], by: string): { restored: string[]; blocked: string[] } {
    this.purgeTrash();
    const out = this.db.transaction(() => {
      const restored: string[] = [];
      const blocked: string[] = [];
      // Fastest first: of two deleted records of one team's week, the better one comes back.
      const rows = [...new Set(ids)].flatMap((id) => this.db.lbTrashGet(id) ?? []).sort((a, b) => a.ms - b.ms || a.at - b.at);
      for (const r of rows) {
        const cur = this.db.lbBossSlot(r);
        if (cur && cur.ms <= r.ms) {
          blocked.push(recordText(r));
          continue;
        }
        if (cur) this.db.lbBossTrash(cur.id, this.now(), by);
        this.db.lbBossPut(r);
        this.db.lbTrashDelete(r.id);
        restored.push(recordText(r));
      }
      return { restored, blocked };
    });
    if (out.restored.length) this.bosses.clear();
    return out;
  }

  /** The level, card or gold board as it is kept now, with the account behind each place (the first LB_TOP_MAX). */
  adminPeople(board: 'level' | 'cards' | 'gold'): LbAdminPerson[] {
    return this.peopleBoards()[board].slice(0, LB_TOP_MAX).map((e, i) => ({
      rank: i + 1, accountId: e.accountId!, username: this.db.accountName(e.accountId!)?.username ?? '', name: e.row.names[0], value: e.row.value,
    }));
  }

  adminTests(): LbTestRow[] {
    return this.db.lbTestAccounts();
  }

  /** Marks or unmarks a test account; every board changes at once. False when it already was that way. */
  setTest(accountId: number, on: boolean, by: string): boolean {
    if (!this.db.lbSetTest(accountId, on, this.now(), by)) return false;
    this.forget();
    return true;
  }
}
