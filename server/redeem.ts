// Redeem codes on the server (rules: docs/systems/redeem-codes.md, data and checks: src/shared/redeem.ts).
// The server alone decides. One use is one transaction: the use row (unique per code + account or
// character), the guarded count (`UPDATE … WHERE enabled AND used < max_uses`), the crystals and the mail
// with gold / items; any failure rolls all of it back, so two clicks or two characters of one account at
// once give it once. Wrong codes are counted per account and per IP (in memory, per minute) and checked
// before the code is looked up, so a guesser that hit the limit learns nothing more.
import type { Db } from './db';
import { MAIL_MS, type MailAttach } from '../src/shared/mail';
import {
  checkRedeemCfg, defaultRedeem, normCode, REDEEM_FAIL_WINDOW_MS, REDEEM_SETTING, thaiTime, CODE_RULE_TEXT,
  type RedeemCfg, type RedeemCodeRow,
} from '../src/shared/redeem';

/** Who the reward mail says it is from. */
export const REDEEM_SENDER = 'โค้ดแจกของ';
export const REDEEM_GUEST_MSG = 'Guest ใช้โค้ดไม่ได้ — บันทึกตัวละครก่อน';

class Refused extends Error {}

export type RedeemResult = { ok: true; msg: string; crystals: number; mailed: boolean } | { ok: false; msg: string };

export interface RedeemWho {
  accountId: number;
  guest: boolean;
  charId: number;
  charName: string;
  username: string;
  level: number;
  ip: string;
}

export class Redeem {
  /** Times of wrong codes in the last minute, per `a:<account>` / `ip:<address>`. */
  private readonly fails = new Map<string, number[]>();

  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  cfg(): RedeemCfg {
    const v = this.db.getSetting(REDEEM_SETTING);
    if (!v) return defaultRedeem();
    try {
      return checkRedeemCfg(JSON.parse(v), false).value ?? defaultRedeem();
    } catch {
      return defaultRedeem();
    }
  }

  /** Saves settings already checked strictly (only what differs from the defaults; none = no row). */
  setCfg(cfg: RedeemCfg): void {
    const d = defaultRedeem();
    const diff = Object.fromEntries(Object.entries(cfg).filter(([k, v]) => d[k as keyof RedeemCfg] !== v));
    this.db.setSetting(REDEEM_SETTING, Object.keys(diff).length ? JSON.stringify(diff) : null);
  }

  /** Wrong codes in the last minute for this key (old ones dropped). */
  private recent(key: string, at: number): number[] {
    const list = (this.fails.get(key) ?? []).filter((t) => at - t < REDEEM_FAIL_WINDOW_MS);
    if (list.length) this.fails.set(key, list);
    else this.fails.delete(key);
    return list;
  }

  /** Seconds to wait if this account or address used up its wrong codes (0 = may try). */
  private blocked(w: RedeemWho, cfg: RedeemCfg, at: number): number {
    let wait = 0;
    for (const [key, max] of [[`a:${w.accountId}`, cfg.failsPerAccount], [`ip:${w.ip}`, cfg.failsPerIp]] as const) {
      const list = this.recent(key, at);
      if (list.length >= max) wait = Math.max(wait, Math.ceil((list[list.length - max] + REDEEM_FAIL_WINDOW_MS - at) / 1000));
    }
    return wait;
  }

  private miss(w: RedeemWho, at: number): void {
    for (const key of [`a:${w.accountId}`, `ip:${w.ip}`]) this.fails.set(key, [...this.recent(key, at), at]);
  }

  /** One player's try; every value from the browser is checked here. */
  use(w: RedeemWho, raw: unknown): RedeemResult {
    if (w.guest) return { ok: false, msg: REDEEM_GUEST_MSG };
    const cfg = this.cfg();
    if (!cfg.on) return { ok: false, msg: 'ระบบใส่โค้ดปิดอยู่' };
    const at = this.now();
    const wait = this.blocked(w, cfg, at);
    if (wait > 0) return { ok: false, msg: `ลองโค้ดผิดบ่อยเกินไป รอ ${wait} วินาทีแล้วลองใหม่` };
    const code = normCode(raw);
    if (!code) return { ok: false, msg: CODE_RULE_TEXT };
    const c = this.db.redeemByCode(code);
    if (!c) {
      this.miss(w, at);
      return { ok: false, msg: 'ไม่พบโค้ดนี้' };
    }
    const err = this.why(c, w, at);
    if (err) return { ok: false, msg: err };
    const mailPart: MailAttach = { gold: c.reward.gold, items: c.reward.items };
    const mailed = mailPart.gold > 0 || mailPart.items.length > 0;
    try {
      this.db.transaction(() => {
        if (!this.db.redeemUseAdd({ codeId: c.id, who: c.perAccount ? `a:${w.accountId}` : `c:${w.charId}`, accountId: w.accountId, charId: w.charId, username: w.username, charName: w.charName, at })) {
          throw new Refused(c.perAccount ? 'บัญชีนี้ใช้โค้ดนี้แล้ว' : 'ตัวละครนี้ใช้โค้ดนี้แล้ว');
        }
        if (!this.db.redeemCount(c.id)) throw new Refused('โค้ดนี้มีคนใช้ครบจำนวนแล้ว');
        if (c.reward.crystals && this.db.crystalsBoundAdd(w.accountId, c.reward.crystals) === null) throw new Refused('ไม่พบบัญชีนี้');
        if (mailed) {
          const sendId = this.db.mailSendInsert({
            senderId: null, senderName: REDEEM_SENDER, target: `โค้ด ${c.code}: ${w.charName}`,
            title: `ของจากโค้ด ${c.code}`,
            body: `ใช้โค้ด ${c.code} (ตัวละคร ${w.charName})\nกดรับของแนบได้เลย`,
            attach: JSON.stringify(mailPart), hasAttach: true, at, expiresAt: at + MAIL_MS,
          });
          // Once per account: any character of it may claim; once per character: that character's.
          this.db.mailBoxAdd(sendId, w.accountId, c.perAccount ? null : w.charId);
        }
      });
    } catch (x) {
      if (x instanceof Refused) return { ok: false, msg: x.message };
      throw x;
    }
    // Three fixed shapes, so the English dictionary has one line for each (the mail lists the items).
    const n = c.reward.crystals.toLocaleString('en-US');
    const msg = c.reward.crystals && mailed ? `ใช้โค้ด ${c.code} สำเร็จ · คริสตัลมิติ +${n} · ทองและไอเทมอยู่ในจดหมาย`
      : c.reward.crystals ? `ใช้โค้ด ${c.code} สำเร็จ · คริสตัลมิติ +${n}`
      : `ใช้โค้ด ${c.code} สำเร็จ · ทองและไอเทมอยู่ในจดหมาย`;
    return { ok: true, msg, crystals: c.reward.crystals, mailed };
  }

  /** Why this player can't use this code now ('' = they can; the transaction checks use and count again). */
  private why(c: RedeemCodeRow, w: RedeemWho, at: number): string {
    if (!c.enabled) return 'โค้ดนี้ถูกปิดแล้ว';
    if (c.startAt !== null && at < c.startAt) return `โค้ดนี้ใช้ได้ตั้งแต่ ${thaiTime(c.startAt)}`;
    if (c.endAt !== null && at >= c.endAt) return 'โค้ดนี้หมดอายุแล้ว';
    if (c.maxUses !== null && c.used >= c.maxUses) return 'โค้ดนี้มีคนใช้ครบจำนวนแล้ว';
    if (c.minLevel > 0 && w.level < c.minLevel) return `โค้ดนี้ใช้ได้กับตัวละคร Lv.${c.minLevel} ขึ้นไป`;
    if (c.createdBefore !== null) {
      const made = this.db.accountCreatedAt(w.accountId);
      if (made === null || made >= c.createdBefore) return `โค้ดนี้สำหรับบัญชีที่สร้างก่อน ${thaiTime(c.createdBefore)}`;
    }
    if (this.db.redeemUsedBy(c.id, c.perAccount, w.accountId, w.charId)) return c.perAccount ? 'บัญชีนี้ใช้โค้ดนี้แล้ว' : 'ตัวละครนี้ใช้โค้ดนี้แล้ว';
    return '';
  }
}
