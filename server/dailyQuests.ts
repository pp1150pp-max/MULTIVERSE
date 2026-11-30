// Daily and weekly quests, server side (rules: src/shared/dailyQuests.ts, docs/systems/daily-quests.md). Counts
// live in memory while the account is online and are written every few seconds (World) and when it leaves.
// Paying writes the claim row, the mail and the counts in one transaction, and the claim row's key
// (account, day or week, task) makes a second payment impossible, whatever the clock or /admin does.
import type { Db } from './db';
import { currentBalance } from '../src/shared/balance';
import {
  chestId, claimKey, claimPeriod, PERIOD_NAME, QUEST_KINDS, QUEST_PERIODS, QUEST_STEP, QUEST_TARGET_MAX,
  questKeys, questName, questView, rollQuestData, type QuestData, type QuestKeys, type QuestKind, type QuestView,
} from '../src/shared/dailyQuests';
import { describeAttach, hasAttach, MAIL_MS, type MailAttach } from '../src/shared/mail';
import { attachGot, emptyGot, mergeGot, type Got } from '../src/shared/claimGot';

/** Who the reward mail says it is from. */
export const QUEST_SENDER = 'เควสรายวัน';

interface Entry {
  data: QuestData;
  /** Counts changed since the last write. */
  dirty: boolean;
  /** The day and week `claimed` and `points` were read for. */
  sig: string;
  claimed: Set<string>;
  /** Points of the running week. */
  points: number;
}

export class DailyQuests {
  private readonly cache = new Map<number, Entry>();
  /** Point chests paid and not yet shown to the account's browsers (takeChests); memory only. */
  private readonly opened = new Map<number, { points: number; reward: MailAttach }[]>();

  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  private keys(): QuestKeys {
    const c = currentBalance().dailyQuests;
    return questKeys(this.now(), c.resetHour, c.weekStart);
  }

  /** The account's counts, moved on to the running day and week. */
  private entry(accountId: number, k: QuestKeys): Entry {
    let e = this.cache.get(accountId);
    if (!e) {
      e = { data: this.db.loadQuests(accountId), dirty: false, sig: '', claimed: new Set(), points: 0 };
      this.cache.set(accountId, e);
    }
    if (rollQuestData(e.data, k)) e.dirty = true;
    const sig = `${k.day}|${k.week}`;
    if (e.sig !== sig) {
      e.sig = sig;
      const periods = [claimPeriod('daily', k.day), claimPeriod('weekly', k.week)];
      e.claimed = new Set(this.db.questClaims(accountId, periods).map((r) => claimKey(r.period, r.quest)));
      e.points = this.db.questPoints(accountId, k.week);
    }
    return e;
  }

  /**
   * Counts `n` of something the account really did (Auto: seconds) and pays whatever that finished.
   * Returns a chat line for each payment.
   */
  count(accountId: number, kind: QuestKind, n = 1): string[] {
    const cfg = currentBalance().dailyQuests;
    if (!cfg.on) return [];
    const e = this.entry(accountId, this.keys());
    let counted = false;
    for (const p of QUEST_PERIODS) {
      if (!cfg[p].tasks[kind].on) continue;
      e.data[p].n[kind] = Math.min(QUEST_TARGET_MAX * QUEST_STEP[kind], (e.data[p].n[kind] ?? 0) + n);
      counted = true;
    }
    if (!counted) return [];
    e.dirty = true;
    return this.settle(accountId);
  }

  /** Pays every finished task and reached chest not paid yet (also after the owner lowers a target). */
  settle(accountId: number): string[] {
    const cfg = currentBalance().dailyQuests;
    if (!cfg.on) return [];
    const k = this.keys();
    const e = this.entry(accountId, k);
    const notes: string[] = [];
    for (const p of QUEST_PERIODS) {
      const period = claimPeriod(p, p === 'daily' ? k.day : k.week);
      for (const kind of QUEST_KINDS) {
        const task = cfg[p].tasks[kind];
        if (!task.on || (e.data[p].n[kind] ?? 0) < task.target * QUEST_STEP[kind] || e.claimed.has(claimKey(period, kind))) continue;
        const title = `เควส${PERIOD_NAME[p]}สำเร็จ: ${questName(kind, task.target)}`;
        if (this.pay(accountId, e, period, kind, k.week, cfg[p].points, cfg[p].reward, title)) notes.push(title);
      }
    }
    const week = claimPeriod('weekly', k.week);
    cfg.chests.forEach((chest, i) => {
      if (e.points < chest.points || e.claimed.has(claimKey(week, chestId(i)))) return;
      const title = `หีบคะแนนเควสรายสัปดาห์ ${chest.points} คะแนน`;
      if (!this.pay(accountId, e, week, chestId(i), k.week, 0, chest.reward, title)) return;
      notes.push(title);
      if (hasAttach(chest.reward)) this.opened.set(accountId, [...(this.opened.get(accountId) ?? []), structuredClone(chest)]);
    });
    return notes;
  }

  /** The point chests paid since the last call, all together (null = none): for the "what you got" window. */
  takeChests(accountId: number): { points: number[]; got: Got } | null {
    const list = this.opened.get(accountId);
    if (!list) return null;
    this.opened.delete(accountId);
    const got = emptyGot();
    for (const c of list) mergeGot(got, attachGot(c.reward));
    return { points: list.map((c) => c.points), got };
  }

  /** True = paid just now. A failure leaves it unpaid, to be tried again at the next settle. */
  private pay(accountId: number, e: Entry, period: string, quest: string, week: string, points: number, reward: MailAttach, title: string): boolean {
    const now = this.now();
    const attach = JSON.stringify(reward);
    let fresh: boolean;
    try {
      fresh = this.db.transaction(() => {
        if (!this.db.questClaim(accountId, period, quest, week, points, now)) return false;
        if (hasAttach(reward)) {
          // One send per day or week, task and reward: everyone finishing the same thing shares it.
          const key = `quest|${period}|${quest}|${title}|${attach}`;
          let sendId = this.db.dailyMailSend(key);
          if (sendId === undefined) {
            sendId = this.db.mailSendInsert({
              senderId: null, senderName: QUEST_SENDER, target: `${title} (${period.slice(2)})`,
              title, body: `${describeAttach(reward).join('\n')}\nกดรับของแนบได้เลย (ผูกกับตัวละครที่กดรับ ถ้าเป็นของใช้)`,
              attach, hasAttach: true, at: now, expiresAt: now + MAIL_MS,
            });
            this.db.dailyMailKeep(key, sendId);
          }
          this.db.mailBoxAdd(sendId, accountId, null);
        }
        this.db.saveQuests(accountId, e.data);
        return true;
      });
    } catch (err) {
      console.error(`[quests] paying ${period} ${quest} to account ${accountId} failed`, err);
      return false;
    }
    e.claimed.add(claimKey(period, quest));
    if (!fresh) return false;
    e.points += points;
    return true;
  }

  /** What the account's browser draws, or null while the system is off. */
  view(accountId: number): QuestView | null {
    const cfg = currentBalance().dailyQuests;
    if (!cfg.on) return null;
    const k = this.keys();
    const e = this.entry(accountId, k);
    return questView(cfg, e.data, k, e.claimed, e.points);
  }

  /** Writes the counts that changed (every account, or one). */
  flush(accountId?: number): void {
    const list = accountId === undefined ? [...this.cache] : [...this.cache].filter(([id]) => id === accountId);
    for (const [id, e] of list) {
      if (!e.dirty) continue;
      try {
        this.db.saveQuests(id, e.data);
        e.dirty = false;
      } catch (err) {
        console.error(`[quests] saving account ${id} failed`, err);
      }
    }
  }

  /** Nobody on the account is online any more: write and drop it. */
  forget(accountId: number): void {
    this.flush(accountId);
    this.cache.delete(accountId);
  }
}
