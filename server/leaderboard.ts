// Leaderboards (rules: docs/systems/leaderboard.md, shared rules: src/shared/leaderboard.ts). A board is computed
// only when someone opens it and the kept copy is older than the owner's refresh time, so nothing runs while nobody
// looks. The level, card and gold boards come from one read of all characters; a boss board from its own records
// (a new record drops the kept copy, so it shows at once). Once a week the finished week's boss boards mail their
// top places the owner's rewards, in one transaction with the week's "dealt with" row.
import type { Db, LbCharRow } from './db';
import {
  cleanLbOverrides, lbBosses, lbConfig, lbTime, lbWeek, lbWeekEnd, LB_BOSS_KEYS, LB_MODE_NAME, LB_MODES, LB_SENDER, LB_SETTING,
  type LbConfig, type LbMode, type LbOverrides, type LbPublic, type LbQuery, type LbRow, type LbTier, type LbView,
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

/** A record as the admin page lists it. */
export interface LbAdminRow { id: number; week: string; ms: number; at: number; names: string[]; /** Why players don't see it. */ hidden: boolean }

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
  private eligible(role: string | null, banUntil: number | null): boolean {
    if (banUntil !== null && banUntil > this.now()) return false;
    return !(this.config().hideAdmins && role !== null && this.db.isRole(role));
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
      if (!this.eligible(ch.role, ch.banUntil)) continue;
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
        if (!this.eligible(found.role, found.banUntil)) return null;
      } else {
        // The character is gone: judge the account it belonged to.
        const acc = this.db.accountName(m.a);
        if (!acc || acc.guest) return null;
        if (!this.eligible(this.db.adminRole(m.a), this.db.activeBan(m.a, this.now())?.until ?? null)) return null;
      }
      out.push({ c: m.c, a: m.a, n: here ? found.name : m.n, here });
    }
    return out.some((m) => m.here) ? out : null;
  }

  // ------------------------------------------------------------ records

  /**
   * A boss room's boss died. Only runs with LB_BOSS_KEYS keys count. One entrant = a solo run; more = a party
   * run for those still in the room. Guests are stored like anyone (their record shows once they sign up).
   */
  record(run: { boss: string; keys: number; ms: number; entrants: number; members: LbStored[] }): void {
    if (run.keys !== LB_BOSS_KEYS || !run.members.length || !(run.ms > 0) || !lbBosses().includes(run.boss)) return;
    const mode: LbMode = run.entrants > 1 ? 'party' : 'solo';
    const members = [...run.members].sort((a, b) => a.c - b.c);
    const now = this.now();
    this.db.lbBossPut({ boss: run.boss, mode, week: lbWeek(now), team: members.map((m) => m.c).join(','), ms: run.ms, members: JSON.stringify(members), at: now });
    for (const key of this.bosses.keys()) if (key.startsWith(`${run.boss}|`)) this.bosses.delete(key);
  }

  // ------------------------------------------------------------ weekly rewards

  /**
   * Deals with every finished week not yet dealt with: the reward mail to the top places of each boss board, to each
   * member of a party. A week finished while the rewards (or the system, or the boss board) are off pays nothing,
   * also after they are switched on again. Returns the mails sent.
   */
  payWeeks(): number {
    const now = this.now();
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

  /** Every record of one board (all weeks), fastest first, hidden ones marked. */
  adminRows(boss: string, mode: LbMode, limit = 200): LbAdminRow[] {
    return this.db.lbBossRows(boss, mode, null).slice(0, limit).map((r) => ({
      id: r.id, week: r.week, ms: r.ms, at: r.at, names: (JSON.parse(r.members) as LbStored[]).map((m) => m.n),
      hidden: !this.members(r.members, r.at),
    }));
  }

  /** Removes one record; returns what it was (for the audit), or null. */
  adminDelete(id: number): string | null {
    const r = this.db.lbBossGet(id);
    if (!r) return null;
    this.db.lbBossDelete(id);
    this.bosses.clear();
    const names = (JSON.parse(r.members) as LbStored[]).map((m) => m.n).join(', ');
    return `${r.boss} ${r.mode} สัปดาห์ ${r.week} ${lbTime(r.ms)} — ${names}`;
  }
}
