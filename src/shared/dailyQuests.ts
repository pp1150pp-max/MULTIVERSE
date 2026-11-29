// Daily and weekly quests (owner 2026-11-29, rules: docs/systems/daily-quests.md). A fixed set of tasks, the
// same every day and every week (the owner picks which on /admin), per account and with nothing to accept: the
// server counts what really happened. A finished task mails its reward to the account at once; the points of a
// week open chests, mailed the same way. Guests have none. Server side: server/dailyQuests.ts.
// Pure rules, no DOM, no balance import (balance.ts imports this).
import { DAILY_TZ_OFFSET_MS, dayKey, thaiDate } from './daily';
import type { MailAttach } from './mail';
import { checkReward, tutRewardText } from './tutorial';

export type QuestKind = 'kill' | 'auto' | 'chest' | 'forge' | 'boss' | 'shrine';
export const QUEST_KINDS: readonly QuestKind[] = ['kill', 'auto', 'chest', 'forge', 'boss', 'shrine'];
export type QuestPeriod = 'daily' | 'weekly';
export const QUEST_PERIODS: readonly QuestPeriod[] = ['daily', 'weekly'];
export const PERIOD_NAME: Record<QuestPeriod, string> = { daily: 'รายวัน', weekly: 'รายสัปดาห์' };
export const QUEST_KIND_NAME: Record<QuestKind, string> = {
  kill: 'ล่ามอนสเตอร์', auto: 'เปิด Auto Play', chest: 'เปิดหีบสมบัติ', forge: 'ตีบวก / สุ่มค่า', boss: 'ปราบบอส', shrine: 'รับพรศาลเจ้า',
};
export const QUEST_UNIT: Record<QuestKind, string> = { kill: 'ตัว', auto: 'นาที', chest: 'ใบ', forge: 'ครั้ง', boss: 'ครั้ง', shrine: 'ครั้ง' };
/** Saved counts per shown unit: Auto is counted in seconds and shown in minutes. */
export const QUEST_STEP: Record<QuestKind, number> = { kill: 1, auto: 60, chest: 1, forge: 1, boss: 1, shrine: 1 };
export const questName = (kind: QuestKind, target: number): string => `${QUEST_KIND_NAME[kind]} ${target.toLocaleString()} ${QUEST_UNIT[kind]}`;

// ------------------------------------------------------------ settings (/admin, "เควสรายวัน / รายสัปดาห์")

export interface QuestTask { on: boolean; target: number }
export interface QuestPeriodConfig {
  /** Mailed for each finished task of the period. */
  reward: MailAttach;
  /** Weekly points each finished task of the period gives. */
  points: number;
  tasks: Record<QuestKind, QuestTask>;
}
export interface QuestChest { points: number; reward: MailAttach }
export interface DailyQuestConfig {
  /** Off = nothing counted, paid or shown; saved progress is kept. */
  on: boolean;
  /** Thai hour the day turns at. */
  resetHour: number;
  /** Weekday the week starts on (0 = Sunday), at resetHour. */
  weekStart: number;
  daily: QuestPeriodConfig;
  weekly: QuestPeriodConfig;
  /** Weekly point chests, always CHEST_COUNT of them. */
  chests: QuestChest[];
}
export interface QuestPeriodTuning { reward?: MailAttach; points?: number; tasks?: Partial<Record<QuestKind, Partial<QuestTask>>> }
/** What is saved: only what differs from the code (the chest list whole). */
export interface DailyQuestTuning {
  on?: boolean;
  resetHour?: number;
  weekStart?: number;
  daily?: QuestPeriodTuning;
  weekly?: QuestPeriodTuning;
  chests?: QuestChest[];
}

export const QUEST_TARGET_MAX = 100_000;
export const QUEST_POINTS_MAX = 10_000;
export const CHEST_POINTS_MAX = 100_000;
export const CHEST_COUNT = 3;
export const WEEKDAY_NAME = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

const task = (on: boolean, target: number): QuestTask => ({ on, target });
const stones = (...list: [string, number][]): MailAttach['items'] => list.map(([stone, count]) => ({ kind: 'stone', stone, count }));

/** The owner's numbers (2026-11-29), a fresh copy. */
export function codeDailyQuests(): DailyQuestConfig {
  return {
    on: true,
    resetHour: 0,
    weekStart: 1,
    daily: {
      reward: { gold: 5000, items: [] },
      points: 10,
      tasks: { kill: task(true, 100), auto: task(true, 30), chest: task(true, 2), forge: task(true, 3), boss: task(true, 1), shrine: task(false, 2) },
    },
    weekly: {
      reward: { gold: 25000, items: stones(['enhance', 4]) },
      points: 30,
      tasks: { kill: task(true, 700), auto: task(true, 180), chest: task(false, 10), forge: task(false, 15), boss: task(true, 3), shrine: task(false, 10) },
    },
    chests: [
      { points: 100, reward: { gold: 0, items: stones(['exp_scroll', 1], ['reroll_values', 2]) } },
      { points: 200, reward: { gold: 0, items: stones(['drop_scroll', 1], ['enhance', 3]) } },
      { points: 300, reward: { gold: 0, items: stones(['mystery_box', 3], ['protect', 2]) } },
    ],
  };
}
const CODE = codeDailyQuests();

export function mergeDailyQuests(t: DailyQuestTuning | undefined): DailyQuestConfig {
  const c = codeDailyQuests();
  if (!t) return c;
  if (t.on !== undefined) c.on = t.on;
  if (t.resetHour !== undefined) c.resetHour = t.resetHour;
  if (t.weekStart !== undefined) c.weekStart = t.weekStart;
  for (const p of QUEST_PERIODS) {
    const x = t[p];
    if (!x) continue;
    if (x.reward) c[p].reward = structuredClone(x.reward);
    if (x.points !== undefined) c[p].points = x.points;
    for (const k of QUEST_KINDS) Object.assign(c[p].tasks[k], x.tasks?.[k]);
  }
  if (t.chests) c.chests = structuredClone(t.chests);
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const intIn = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Checks the `dailyQuests` part of a balance tuning: strict = errors for anything wrong, else wrong parts are
 * dropped. Parts equal to the code are left out. Returns the clean tuning (undefined = nothing differs) or a Thai error.
 */
export function checkDailyQuestTuning(x: unknown, strict: boolean): { tuning: DailyQuestTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  const errors: string[] = [];
  const bad = (why: string): void => void errors.push(`เควสรายวัน: ${why}`);
  const unknownKey = (o: Record<string, unknown>, known: readonly string[], where: string): void => {
    const extra = Object.keys(o).find((k) => !known.includes(k));
    if (extra) bad(`${where}ไม่รู้จัก "${extra.slice(0, 20)}"`);
  };
  const out: DailyQuestTuning = {};
  if (!isObj(x)) bad('ค่าไม่ถูกต้อง');
  else {
    unknownKey(x, ['on', 'resetHour', 'weekStart', 'daily', 'weekly', 'chests'], '');
    if (x.on !== undefined) {
      if (typeof x.on !== 'boolean') bad('สวิตช์ไม่ถูกต้อง');
      else if (x.on !== CODE.on) out.on = x.on;
    }
    if (x.resetHour !== undefined) {
      if (!intIn(x.resetHour, 0, 23)) bad('ชั่วโมงรีเซ็ตต้องเป็น 0–23');
      else if (x.resetHour !== CODE.resetHour) out.resetHour = x.resetHour;
    }
    if (x.weekStart !== undefined) {
      if (!intIn(x.weekStart, 0, 6)) bad('วันเริ่มสัปดาห์ไม่ถูกต้อง');
      else if (x.weekStart !== CODE.weekStart) out.weekStart = x.weekStart;
    }
    for (const p of QUEST_PERIODS) {
      const v = x[p];
      if (v === undefined) continue;
      const name = PERIOD_NAME[p];
      if (!isObj(v)) {
        bad(`ค่า${name}ไม่ถูกต้อง`);
        continue;
      }
      unknownKey(v, ['reward', 'points', 'tasks'], `${name} `);
      const one: QuestPeriodTuning = {};
      if (v.reward !== undefined) {
        const r = checkReward(v.reward, `เควส${name}`);
        if (typeof r === 'string') bad(r);
        else if (!same(r, CODE[p].reward)) one.reward = r;
      }
      if (v.points !== undefined) {
        if (!intIn(v.points, 0, QUEST_POINTS_MAX)) bad(`คะแนน${name}ต้องเป็น 0–${QUEST_POINTS_MAX}`);
        else if (v.points !== CODE[p].points) one.points = v.points;
      }
      if (v.tasks !== undefined) {
        if (!isObj(v.tasks)) bad(`รายการเควส${name}ไม่ถูกต้อง`);
        else {
          unknownKey(v.tasks, QUEST_KINDS, `${name} `);
          const tasks: Partial<Record<QuestKind, Partial<QuestTask>>> = {};
          for (const k of QUEST_KINDS) {
            const t = v.tasks[k];
            if (t === undefined) continue;
            const what = `${name} ${QUEST_KIND_NAME[k]}`;
            if (!isObj(t)) {
              bad(`${what}ไม่ถูกต้อง`);
              continue;
            }
            unknownKey(t, ['on', 'target'], `${what} `);
            const diff: Partial<QuestTask> = {};
            if (t.on !== undefined) {
              if (typeof t.on !== 'boolean') bad(`${what}: สวิตช์ไม่ถูกต้อง`);
              else if (t.on !== CODE[p].tasks[k].on) diff.on = t.on;
            }
            if (t.target !== undefined) {
              if (!intIn(t.target, 1, QUEST_TARGET_MAX)) bad(`${what}: เป้าต้องเป็น 1–${QUEST_TARGET_MAX.toLocaleString()}`);
              else if (t.target !== CODE[p].tasks[k].target) diff.target = t.target;
            }
            if (Object.keys(diff).length) tasks[k] = diff;
          }
          if (Object.keys(tasks).length) one.tasks = tasks;
        }
      }
      if (Object.keys(one).length) out[p] = one;
    }
    if (x.chests !== undefined) {
      if (!Array.isArray(x.chests) || x.chests.length !== CHEST_COUNT) bad(`ต้องมีหีบคะแนน ${CHEST_COUNT} ใบ`);
      else {
        const chests = x.chests.flatMap((c, i): QuestChest[] => {
          if (!isObj(c) || !intIn(c.points, 1, CHEST_POINTS_MAX)) {
            bad(`หีบ ${i + 1}: คะแนนต้องเป็น 1–${CHEST_POINTS_MAX.toLocaleString()}`);
            return [];
          }
          const r = checkReward(c.reward, `หีบคะแนน ${i + 1}`);
          if (typeof r === 'string') {
            bad(r);
            return [];
          }
          return [{ points: c.points, reward: r }];
        });
        if (chests.length === CHEST_COUNT && !same(chests, CODE.chests)) out.chests = chests;
      }
    }
  }
  if (strict && errors.length) return { error: errors[0] };
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** Audit lines of what differs between two configs. */
export function dailyQuestChanges(a: DailyQuestConfig, b: DailyQuestConfig): string[] {
  const out: string[] = [];
  const sw = (v: boolean) => (v ? 'เปิด' : 'ปิด');
  if (a.on !== b.on) out.push(`เควสรายวัน/รายสัปดาห์ ${sw(a.on)} → ${sw(b.on)}`);
  if (a.resetHour !== b.resetHour) out.push(`เควสรายวันรีเซ็ต ${a.resetHour}:00 → ${b.resetHour}:00`);
  if (a.weekStart !== b.weekStart) out.push(`เควสรายสัปดาห์เริ่มวัน${WEEKDAY_NAME[a.weekStart]} → วัน${WEEKDAY_NAME[b.weekStart]}`);
  for (const p of QUEST_PERIODS) {
    const name = PERIOD_NAME[p];
    if (!same(a[p].reward, b[p].reward)) out.push(`รางวัลเควส${name} ${tutRewardText(a[p].reward)} → ${tutRewardText(b[p].reward)}`);
    if (a[p].points !== b[p].points) out.push(`คะแนนเควส${name} ${a[p].points} → ${b[p].points}`);
    for (const k of QUEST_KINDS) {
      const x = a[p].tasks[k];
      const y = b[p].tasks[k];
      if (x.on !== y.on) out.push(`เควส${name} ${QUEST_KIND_NAME[k]} ${sw(x.on)} → ${sw(y.on)}`);
      if (x.target !== y.target) out.push(`เควส${name} ${QUEST_KIND_NAME[k]} เป้า ${x.target} → ${y.target}`);
    }
  }
  b.chests.forEach((c, i) => {
    const o = a.chests[i];
    if (o.points !== c.points) out.push(`หีบคะแนน ${i + 1}: ${o.points} → ${c.points} คะแนน`);
    if (!same(o.reward, c.reward)) out.push(`หีบคะแนน ${i + 1}: ${tutRewardText(o.reward)} → ${tutRewardText(c.reward)}`);
  });
  return out;
}

// ------------------------------------------------------------ days, weeks and an account's progress

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The day and week running at `now`, and how long each still has (ms). A week is named after its first day. */
export interface QuestKeys { day: string; week: string; dayLeft: number; weekLeft: number }

export function questKeys(now: number, resetHour: number, weekStart: number): QuestKeys {
  const shift = resetHour * HOUR_MS;
  const t = thaiDate(now - shift);
  const midnight = Date.UTC(t.year, t.month - 1, t.day);
  const back = (new Date(midnight).getUTCDay() - weekStart + 7) % 7;
  const w = new Date(midnight - back * DAY_MS);
  const dayLeft = midnight + DAY_MS - DAILY_TZ_OFFSET_MS + shift - now;
  return {
    day: t.key,
    week: dayKey(w.getUTCFullYear(), w.getUTCMonth() + 1, w.getUTCDate()),
    dayLeft,
    weekLeft: dayLeft + (6 - back) * DAY_MS,
  };
}

/** Counts of one day or week (Auto in seconds). */
export interface QuestCounts { key: string; n: Partial<Record<QuestKind, number>> }
/** One account's counts (saved in `quest_progress`; what was paid is in `quest_claims`). */
export interface QuestData { daily: QuestCounts; weekly: QuestCounts }

/** Read from storage: known kinds and sane counts only, so a broken or old row never breaks a login. */
export function cleanQuestData(raw: unknown): QuestData {
  const one = (v: unknown): QuestCounts => {
    const o = isObj(v) ? v : {};
    const n: QuestCounts['n'] = {};
    if (isObj(o.n)) {
      for (const k of QUEST_KINDS) {
        const c = o.n[k];
        if (typeof c === 'number' && Number.isFinite(c) && c > 0) n[k] = c;
      }
    }
    return { key: typeof o.key === 'string' ? o.key : '', n };
  };
  const r = isObj(raw) ? raw : {};
  return { daily: one(r.daily), weekly: one(r.weekly) };
}

/** Starts the counts over where the day or week moved on. True = something was cleared. */
export function rollQuestData(d: QuestData, k: QuestKeys): boolean {
  let rolled = false;
  const keys: Record<QuestPeriod, string> = { daily: k.day, weekly: k.week };
  for (const p of QUEST_PERIODS) {
    if (d[p].key === keys[p]) continue;
    d[p] = { key: keys[p], n: {} };
    rolled = true;
  }
  return rolled;
}

// ------------------------------------------------------------ what the browser draws

export interface QuestRowView { kind: QuestKind; n: number; target: number; done: boolean }
export interface QuestPeriodView {
  /** The day's / week's name, and ms left when this was sent. */
  key: string;
  left: number;
  reward: MailAttach;
  points: number;
  rows: QuestRowView[];
}
export interface QuestView {
  daily: QuestPeriodView;
  weekly: QuestPeriodView;
  /** This week's points. */
  points: number;
  chests: (QuestChest & { got: boolean })[];
}

/** What `quest_claims` calls a paid task or chest, and the set key made from it. */
export const claimPeriod = (p: QuestPeriod, key: string): string => `${p === 'daily' ? 'd' : 'w'}:${key}`;
export const chestId = (i: number): string => `chest:${i}`;
export const claimKey = (period: string, quest: string): string => `${period}|${quest}`;

export function questView(cfg: DailyQuestConfig, d: QuestData, k: QuestKeys, claimed: ReadonlySet<string>, points: number): QuestView {
  const period = (p: QuestPeriod): QuestPeriodView => {
    const key = p === 'daily' ? k.day : k.week;
    return {
      key,
      left: p === 'daily' ? k.dayLeft : k.weekLeft,
      reward: cfg[p].reward,
      points: cfg[p].points,
      rows: QUEST_KINDS.filter((kind) => cfg[p].tasks[kind].on).map((kind) => {
        const target = cfg[p].tasks[kind].target;
        const done = claimed.has(claimKey(claimPeriod(p, key), kind));
        return { kind, target, done, n: done ? target : Math.min(target, Math.floor((d[p].n[kind] ?? 0) / QUEST_STEP[kind])) };
      }),
    };
  };
  return {
    daily: period('daily'),
    weekly: period('weekly'),
    points,
    chests: cfg.chests.map((c, i) => ({ ...c, got: claimed.has(claimKey(claimPeriod('weekly', k.week), chestId(i))) })),
  };
}
