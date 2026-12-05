// Redeem codes ("ใส่โค้ดรับของ", owner 2026-11-29, docs/systems/redeem-codes.md): the owner makes codes on
// /admin (typed or random, one or many at once); a player types one in the cash shop or the settings and
// gets its reward: crystals straight into the account, gold + items by mail. Pure data and checks, used by
// the browser, the admin page and the server (which checks everything again).
import { cleanAttach, type MailAttachItem } from './mail';
import { ADMIN_GOLD_MAX } from './adminStack';
import { MAX_LEVEL } from './formulas';

export const REDEEM_SETTING = 'redeem';

/** Codes are A–Z and 0–9 only (spaces and dashes typed by the player are dropped), case does not matter. */
export const REDEEM_CODE_MIN = 4;
export const REDEEM_CODE_MAX = 24;
/** Random codes: no 0/O, 1/I/L (hard to tell apart when typed from a picture). */
export const REDEEM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const REDEEM_RANDOM_LEN = 10;
/** Codes made at once by "สร้างหลายโค้ด". */
export const REDEEM_BATCH_MAX = 500;
export const REDEEM_CRYSTALS_MAX = 100_000;
export const REDEEM_NOTE_MAX = 60;
/** Wrong-code limits (per minute) the owner may set. */
export const REDEEM_FAILS_RANGE: readonly [number, number] = [1, 1000];
/** The window the wrong codes are counted in. */
export const REDEEM_FAIL_WINDOW_MS = 60_000;

/** System-wide settings (DB `settings` row `redeem`, only what differs from these). */
export interface RedeemCfg {
  /** Players may use codes (off = the button and the settings row are hidden, the server refuses). */
  on: boolean;
  /** Codes that don't exist, per minute, per account / per IP address; more = wait. */
  failsPerAccount: number;
  failsPerIp: number;
}
export const defaultRedeem = (): RedeemCfg => ({ on: true, failsPerAccount: 5, failsPerIp: 20 });

const intIn = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** Checks settings from the admin page (strict: a bad field is an error) or the DB (lenient: a bad field = default). */
export function checkRedeemCfg(raw: unknown, strict: boolean): { value?: RedeemCfg; error?: string } {
  const d = defaultRedeem();
  if (!raw || typeof raw !== 'object') return strict ? { error: 'ค่าไม่ถูกต้อง' } : { value: d };
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(r)) if (!(k in d) && strict) return { error: `ไม่รู้จักค่า ${k}` };
  const out = { ...d };
  if (r.on !== undefined) {
    if (typeof r.on === 'boolean') out.on = r.on;
    else if (strict) return { error: 'สวิตช์ต้องเป็น เปิด/ปิด' };
  }
  for (const k of ['failsPerAccount', 'failsPerIp'] as const) {
    if (r[k] === undefined) continue;
    if (intIn(r[k], REDEEM_FAILS_RANGE[0], REDEEM_FAILS_RANGE[1])) out[k] = r[k];
    else if (strict) return { error: `จำนวนครั้งที่ลองผิดได้ต้องเป็น ${REDEEM_FAILS_RANGE[0]}–${REDEEM_FAILS_RANGE[1]}` };
  }
  return { value: out };
}

/** What changed, as Thai text for the audit ('' = nothing). */
export function redeemCfgChanges(a: RedeemCfg, b: RedeemCfg): string {
  const out: string[] = [];
  if (a.on !== b.on) out.push(b.on ? 'เปิดระบบ' : 'ปิดระบบ');
  if (a.failsPerAccount !== b.failsPerAccount) out.push(`ลองผิด/นาที/บัญชี ${a.failsPerAccount} → ${b.failsPerAccount}`);
  if (a.failsPerIp !== b.failsPerIp) out.push(`ลองผิด/นาที/IP ${a.failsPerIp} → ${b.failsPerIp}`);
  return out.join(' · ');
}

/**
 * What a typed code becomes: spaces and dashes dropped, upper case. Null if it can't be a code (wrong
 * length or characters); a very long string is refused before anything else is done with it.
 */
export function normCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 64) return null;
  const c = raw.replace(/[\s-]+/g, '').toUpperCase();
  return c.length >= REDEEM_CODE_MIN && c.length <= REDEEM_CODE_MAX && /^[A-Z0-9]+$/.test(c) ? c : null;
}
export const CODE_RULE_TEXT = `โค้ดต้องเป็นตัวอักษรอังกฤษหรือตัวเลข ${REDEEM_CODE_MIN}–${REDEEM_CODE_MAX} ตัว`;

/** A random code of REDEEM_ALPHABET (crypto random, both in the browser and in Node). */
export function randomCode(len = REDEEM_RANDOM_LEN): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  // 256 % 31 leaves a small bias; redraw the bytes that fall in the uneven tail.
  let out = '';
  for (let i = 0; i < len; i++) {
    let b = bytes[i];
    while (b >= 248) b = crypto.getRandomValues(new Uint8Array(1))[0];
    out += REDEEM_ALPHABET[b % REDEEM_ALPHABET.length];
  }
  return out;
}

/** What one use gives. Items: stacks only (potions, stones, scrolls, keys, boxes…), no gear (owner 2026-11-29). */
export interface RedeemReward { crystals: number; gold: number; items: MailAttachItem[] }

/** A code's settings (all but the code itself and its counts). Times are ms; null = no limit. */
export interface RedeemSettings {
  note: string;
  reward: RedeemReward;
  startAt: number | null;
  endAt: number | null;
  /** true = once per account; false = once per character (owner 2026-11-29). */
  perAccount: boolean;
  /** Uses in all; null = no limit. */
  maxUses: number | null;
  /** The character using it must be at least this level (0 = any). */
  minLevel: number;
  /** The account must have been made before this time (null = any). */
  createdBefore: number | null;
  enabled: boolean;
}

export interface RedeemCodeRow extends RedeemSettings {
  id: number;
  code: string;
  /** Codes made together by "สร้างหลายโค้ด" share this (null = made alone). */
  batch: string | null;
  used: number;
  createdBy: string;
  createdAt: number;
}

export interface RedeemUseRow { code: string; username: string; charName: string; at: number }

/** The admin tab. */
export interface AdminRedeem { cfg: RedeemCfg; canEdit: boolean; codes: RedeemCodeRow[] }

const TIME_MAX = 8_640_000_000_000;
const timeOrNull = (v: unknown): v is number | null => v === null || intIn(v, 0, TIME_MAX);

/** Checks a reward; returns the clean copy or a Thai error. */
export function checkReward(raw: unknown): RedeemReward | string {
  if (!raw || typeof raw !== 'object') return 'รางวัลไม่ถูกต้อง';
  const r = raw as { crystals?: unknown; gold?: unknown; items?: unknown };
  const crystals = r.crystals ?? 0;
  if (!intIn(crystals, 0, REDEEM_CRYSTALS_MAX)) return `คริสตัลมิติต้องเป็นจำนวนเต็ม 0–${REDEEM_CRYSTALS_MAX.toLocaleString('en-US')}`;
  const att = cleanAttach({ gold: r.gold ?? 0, items: r.items ?? [] });
  if (typeof att === 'string') return att;
  if (att.items.some((x) => x.kind === 'equip')) return 'โค้ดให้อุปกรณ์สวมใส่ไม่ได้ (ได้เฉพาะยา หิน และของใช้)';
  if (!crystals && !att.gold && !att.items.length) return 'ใส่รางวัลอย่างน้อย 1 อย่าง';
  return { crystals, gold: att.gold, items: att.items };
}

/** Checks a code's settings from the admin page; returns the clean copy or a Thai error. */
export function checkRedeemSettings(raw: unknown): RedeemSettings | string {
  if (!raw || typeof raw !== 'object') return 'ค่าไม่ถูกต้อง';
  const r = raw as Record<string, unknown>;
  const note = typeof r.note === 'string' ? r.note.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim() : '';
  if (note.length > REDEEM_NOTE_MAX) return `ชื่อกิจกรรมยาวได้ไม่เกิน ${REDEEM_NOTE_MAX} ตัวอักษร`;
  const reward = checkReward(r.reward);
  if (typeof reward === 'string') return reward;
  const startAt = r.startAt ?? null;
  const endAt = r.endAt ?? null;
  const createdBefore = r.createdBefore ?? null;
  if (!timeOrNull(startAt) || !timeOrNull(endAt) || !timeOrNull(createdBefore)) return 'วันเวลาไม่ถูกต้อง';
  if (startAt !== null && endAt !== null && endAt <= startAt) return 'วันหมดอายุต้องหลังวันเริ่มใช้';
  if (typeof r.perAccount !== 'boolean') return 'เลือก บัญชีละ 1 ครั้ง หรือ ตัวละครละ 1 ครั้ง';
  const maxUses = r.maxUses ?? null;
  if (maxUses !== null && !intIn(maxUses, 1, 1_000_000)) return 'จำนวนคนใช้สูงสุดต้องเป็น 1–1,000,000 (เว้นว่าง = ไม่จำกัด)';
  const minLevel = r.minLevel ?? 0;
  if (!intIn(minLevel, 0, MAX_LEVEL)) return `เลเวลขั้นต่ำต้องเป็น 0–${MAX_LEVEL}`;
  const enabled = r.enabled ?? true;
  if (typeof enabled !== 'boolean') return 'สถานะต้องเป็น เปิด/ปิด';
  return { note, reward, startAt, endAt, perAccount: r.perAccount, maxUses, minLevel, createdBefore, enabled };
}

/** Thai date + time (Bangkok) for messages. */
export const thaiTime = (ms: number): string =>
  new Date(ms).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'short', timeStyle: 'short' });

/** The reward as short Thai text, e.g. `คริสตัลมิติ 100 · ทอง 5,000 G · หินตีบวก × 3`. `lines` = describeAttach of the mail part. */
export function rewardText(r: RedeemReward, lines: string[]): string {
  return [...(r.crystals ? [`คริสตัลมิติ ${r.crystals.toLocaleString('en-US')}`] : []), ...lines].join(' · ');
}

export { ADMIN_GOLD_MAX as REDEEM_GOLD_MAX };
