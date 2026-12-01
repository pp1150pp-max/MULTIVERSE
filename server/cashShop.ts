// Cash shop on the server (rules: docs/systems/cash-shop.md, data and checks: src/shared/cashShop.ts).
// The server alone takes crystals and gives things. A purchase is one transaction: the crystals are taken
// with `UPDATE … WHERE crystals >= cost` (two characters of one account buying at once can't both spend
// them), the per-account limit is counted again inside it, a cosmetic must really be new to the account,
// stones are mailed to the account; any failure rolls all of it back.
import type { Db } from './db';
import {
  CASH_SETTING, cashBuyError, cashCatalog, checkCashShop, CURRENCY, emptyCashShop, vipBuyError, vipItemId,
  type CashCatalog, type CashShopCfg, type CashState,
} from '../src/shared/cashShop';
import { cosById } from '../src/shared/data/cosmetics';
import { boxNow } from '../src/shared/mysteryBox';
import { STONE_NAME } from '../src/shared/data/stones';
import { MAIL_MS, type MailAttach } from '../src/shared/mail';
import { vipExtend, vipLeftText } from '../src/shared/vip';

/** Who the purchase mail says it is from. */
export const CASH_SENDER = 'แคชช็อป';

/** Thrown inside the transaction to roll it back with a reason for the buyer. */
class Refused extends Error {}

export type CashBuyResult = { ok: true; msg: string; kind: 'cos' | 'stone' | 'vip' } | { ok: false; msg: string };

export class CashShop {
  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  /** The saved settings (defaults when none: closed, code prices, no packages). */
  cfg(): CashShopCfg {
    const v = this.db.getSetting(CASH_SETTING);
    if (!v) return emptyCashShop();
    try {
      return checkCashShop(JSON.parse(v), false, this.db.cosShop()).value ?? emptyCashShop();
    } catch {
      return emptyCashShop();
    }
  }

  /** Saves settings already checked strictly (all defaults = no row). */
  setCfg(cfg: CashShopCfg): void {
    const empty = !cfg.open && !cfg.oldLayout && !Object.keys(cfg.items).length && !cfg.packages.length && !cfg.vip.length;
    this.db.setSetting(CASH_SETTING, empty ? null : JSON.stringify(cfg));
  }

  /** What players are sent now. */
  catalog(): CashCatalog {
    return cashCatalog(this.cfg(), this.db.cosShop(), this.now(), !boxNow().orbsInShop);
  }

  state(accountId: number, guest: boolean): CashState {
    return guest
      ? { crystals: 0, bound: 0, bought: {}, vipUntil: 0 }
      : this.memberState(accountId);
  }

  private memberState(accountId: number): CashState {
    const bound = this.db.crystalsBound(accountId);
    return { crystals: this.db.crystals(accountId) + bound, bound, bought: this.db.cashBought(accountId), vipUntil: this.db.vipUntil(accountId) };
  }

  /**
   * Buys a VIP package (`days` at `price`, as the buyer saw it): the crystals are taken, the VIP end moves
   * on by the days (from now, or from the old end if it still runs) and the purchase is recorded, in one
   * transaction.
   */
  buyVip(b: { accountId: number; guest: boolean; charId: number; charName: string; days: unknown; price: unknown }): CashBuyResult {
    const now = this.now();
    const err = vipBuyError(this.catalog(), b.days, b.price, this.state(b.accountId, b.guest), b.guest);
    if (err) return { ok: false, msg: err };
    const days = b.days as number;
    const price = b.price as number;
    let until = 0;
    try {
      this.db.transaction(() => {
        if (!this.db.crystalsSpend(b.accountId, price)) throw new Refused(`${CURRENCY}ไม่พอ`);
        until = vipExtend(this.db.vipUntil(b.accountId), days, now);
        this.db.setVipUntil(b.accountId, until);
        this.db.cashPurchaseAdd({ accountId: b.accountId, charId: b.charId, charName: b.charName, item: vipItemId(days), qty: 1, price, at: now });
      });
    } catch (x) {
      if (x instanceof Refused) return { ok: false, msg: x.message };
      throw x;
    }
    return { ok: true, kind: 'vip', msg: `ซื้อ VIP ${days} วันแล้ว (−${price.toLocaleString('en-US')} ${CURRENCY}) · VIP เหลือ ${vipLeftText(until, now)}` };
  }

  /** One purchase; every value from the browser is checked here. */
  buy(b: { accountId: number; guest: boolean; charId: number; charName: string; id: unknown; qty: unknown; price: unknown }): CashBuyResult {
    const now = this.now();
    const cat = this.catalog();
    const owned = b.guest ? [] : this.db.cosmeticsOwned(b.accountId);
    const err = cashBuyError(cat, b.id, b.qty, b.price, this.state(b.accountId, b.guest), owned, b.guest, now);
    if (err) return { ok: false, msg: err };
    const e = cat.items.find((i) => i.id === b.id)!;
    const qty = b.qty as number;
    const cost = e.now * qty;
    try {
      this.db.transaction(() => {
        if (!this.db.crystalsSpend(b.accountId, cost)) throw new Refused(`${CURRENCY}ไม่พอ`);
        if (e.limit !== undefined && (this.db.cashBought(b.accountId)[e.id] ?? 0) + qty > e.limit) throw new Refused('ซื้อครบจำนวนที่จำกัดแล้ว');
        if (e.kind === 'cos') {
          if (!this.db.grantCosmetic(b.accountId, e.ref, CASH_SENDER)) throw new Refused('มีของแต่งตัวชิ้นนี้แล้ว');
        } else {
          const attach: MailAttach = { gold: 0, items: [{ kind: 'stone', stone: e.ref, count: qty }] };
          const sendId = this.db.mailSendInsert({
            senderId: null, senderName: CASH_SENDER, target: `ซื้อจากแคชช็อป: ${b.charName}`,
            title: `ของที่ซื้อจากแคชช็อป: ${STONE_NAME[e.ref as keyof typeof STONE_NAME]} ×${qty}`,
            body: `ซื้อด้วย ${cost.toLocaleString('en-US')} ${CURRENCY} (ตัวละคร ${b.charName})\nกดรับของแนบได้เลย (ใบคูณและโทรโข่งผูกกับตัวละครที่กดรับ)`,
            attach: JSON.stringify(attach), hasAttach: true, at: now, expiresAt: now + MAIL_MS,
          });
          this.db.mailBoxAdd(sendId, b.accountId, null);
        }
        this.db.cashPurchaseAdd({ accountId: b.accountId, charId: b.charId, charName: b.charName, item: e.id, qty, price: e.now, at: now });
      });
    } catch (x) {
      if (x instanceof Refused) return { ok: false, msg: x.message };
      throw x;
    }
    const name = e.kind === 'cos' ? cosById(e.ref)?.name ?? e.ref : `${STONE_NAME[e.ref as keyof typeof STONE_NAME]} ×${qty}`;
    const where = e.kind === 'cos' ? 'ใช้ได้เลยที่กระเป๋า แท็บแฟชั่น' : 'ของอยู่ในจดหมาย';
    return { ok: true, kind: e.kind, msg: `ซื้อ ${name} แล้ว (−${cost.toLocaleString('en-US')} ${CURRENCY}) ${where}` };
  }
}
