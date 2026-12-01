// The "ตลาดคริสตัล" tab of the cash shop window (docs/systems/crystal-economy.md): the listings (cheapest first),
// selling, my listings and the gold waiting in my claim box. It keeps its own element so what is typed stays while
// the window around it redraws. The server checks and does everything (server/crystal-market.ts).
import type { Game } from './Game';
import { currentBalance } from '../shared/balance';
import { CURRENCY } from '../shared/cashShop';
import { CMK_PAGE, crystalTax, type CrystalCall, type CrystalRow, type CrystalView } from '../shared/crystalMarket';
import { cashStateNow } from './cashData';
import { playSound } from './audio/sfx';

const fmt = (n: number) => n.toLocaleString('en-US');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function button(label: string, onClick: () => void, cls = '', disabled = false): HTMLButtonElement {
  const b = el('button', cls, label);
  b.onclick = onClick;
  b.disabled = disabled;
  return b;
}

function numInput(value: string, placeholder: string, onInput: (v: string) => void): HTMLInputElement {
  const i = el('input', 'cmk-input');
  i.type = 'number';
  i.min = '1';
  i.step = '1';
  i.value = value;
  i.placeholder = placeholder;
  // Keys typed here must not drive the game.
  i.addEventListener('keydown', (e) => e.stopPropagation());
  i.addEventListener('input', () => onInput(i.value));
  return i;
}

const whole = (v: string): number => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : 0);

/** "อีก 5 ชม." / "อีก 12 นาที". */
function left(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  return min >= 120 ? `อีก ${Math.floor(min / 60)} ชม.` : `อีก ${min} นาที`;
}

export class CrystalMarketPane {
  readonly root = el('div', 'cmk');
  private view: CrystalView | null = null;
  private msg: { text: string; ok: boolean } | null = null;
  private busy = false;
  private page = 0;
  private sellQty = '';
  private sellUnit = '';
  /** The listing whose buy row is open, and the amount typed there. */
  private buying: { id: number; qty: string } | null = null;
  /** What was last drawn from outside (balance, settings, level). */
  private seen = '';
  /** The claim box count last seen from the server. */
  private lastBox = 0;

  constructor(private readonly g: Game) {}

  /** The tab was opened: ask for the listings. */
  open(): void {
    this.view = null;
    this.msg = null;
    this.buying = null;
    this.page = 0;
    this.lastBox = this.g.backend.crystalBox;
    void this.call({ op: 'list' });
  }

  /** Every redraw of the window: follow the balance and settings, and ask again when the claim box changed. */
  update(): void {
    // Only when the server's count moves (a sale arrived): a reply of ours already carries the box it changed.
    const box = this.g.backend.crystalBox;
    if (box !== this.lastBox && !this.busy) {
      this.lastBox = box;
      if (this.view && this.view.box.length !== box) void this.call({ op: 'list', page: this.page }, true);
    }
    const key = JSON.stringify([cashStateNow().crystals, cashStateNow().bound, currentBalance().crystalMarket, this.g.player.level]);
    if (key !== this.seen) this.draw();
  }

  /** `quiet` = our own refresh: a refusal (asked too soon) is not shown. */
  private async call(c: CrystalCall, quiet = false): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.draw();
    const r = await this.g.backend.crystalMarket(c);
    this.busy = false;
    if (r.view) {
      this.view = r.view;
      this.page = r.view.page;
    }
    if (c.op !== 'list') {
      this.msg = r.msg ? { text: r.msg, ok: r.ok } : null;
      if (r.msg) this.g.hud.log(r.msg, r.ok ? '#7ae8ff' : '#ffcf6a');
      if (r.ok) playSound('cash_buy');
    } else if (!quiet) {
      if (!r.ok) this.msg = { text: r.msg ?? '', ok: false };
      else if (this.msg && !this.msg.ok) this.msg = null;
    }
    this.draw();
    return r.ok;
  }

  private draw(): void {
    const cfg = currentBalance().crystalMarket;
    const st = cashStateNow();
    this.seen = JSON.stringify([st.crystals, st.bound, cfg, this.g.player.level]);
    const sellable = st.crystals - st.bound;
    const guest = this.g.backend.guest;
    const reason = !cfg.on ? 'ตลาดคริสตัลยังไม่เปิด ดูรายการได้อย่างเดียว'
      : guest ? 'Guest ใช้ตลาดคริสตัลไม่ได้ สมัครสมาชิกก่อน'
        : this.g.player.level < cfg.minLevel ? `ต้องเลเวล ${cfg.minLevel} ขึ้นไปจึงลงขายหรือซื้อได้`
          : '';
    const out: HTMLElement[] = [
      el('div', 'cash-hero-title', 'ตลาดคริสตัล'),
      el('div', 'cmk-balance', `คริสตัลที่ขายได้ ${fmt(sellable)} · ผูกบัญชี ${fmt(st.bound)}`),
      el('div', 'cash-note', `ซื้อขาย${CURRENCY}กับผู้เล่นคนอื่นด้วยทอง · ขายได้เฉพาะคริสตัลที่ขายได้ (จากการเติมหรือซื้อจากตลาด) · ภาษีทอง ${cfg.taxPct}% หักจากผู้ขาย · ต้องยืนใกล้พ่อค้าคริสตัล`),
    ];
    if (reason) out.push(el('div', 'cmk-warn', reason));
    if (this.msg?.text) out.push(el('div', this.msg.ok ? 'cmk-msg ok' : 'cmk-msg', this.msg.text));
    const v = this.view;
    if (!v) {
      out.push(button(this.busy ? 'กำลังโหลด…' : 'ลองใหม่', () => void this.call({ op: 'list' }), '', this.busy));
      this.root.replaceChildren(...out);
      return;
    }

    // Gold waiting for me.
    if (v.box.length) {
      const total = v.box.reduce((n, s) => n + s.gold - s.tax, 0);
      const box = el('div', 'cmk-sec');
      box.append(el('div', 'cmk-title', `กล่องรับเงิน (${v.box.length})`),
        button(`รับทั้งหมด ${fmt(total)} G`, () => void this.call({ op: 'claim', id: -1, page: this.page }), 'primary', this.busy));
      for (const s of v.box) {
        const row = el('div', 'cmk-row');
        row.append(el('span', 'cmk-grow', `ขาย ${fmt(s.qty)} เม็ด เม็ดละ ${fmt(s.unit)} G ให้ ${s.buyer} · ได้ ${fmt(s.gold - s.tax)} G (ภาษี ${fmt(s.tax)})`),
          button('รับ', () => void this.call({ op: 'claim', id: s.id, page: this.page }), '', this.busy));
        box.append(row);
      }
      out.push(box);
    }

    // The listings.
    const list = el('div', 'cmk-sec');
    const head = el('div', 'cmk-row');
    head.append(el('span', 'cmk-title cmk-grow', `รายการขาย (${fmt(v.total)})`),
      button('รีเฟรช', () => void this.call({ op: 'list', page: this.page }), '', this.busy));
    list.append(head);
    if (!v.rows.length) list.append(el('div', 'cash-empty', 'ยังไม่มีใครลงขาย'));
    for (const r of v.rows) list.append(this.listing(r, !!reason));
    const pages = Math.max(1, Math.ceil(v.total / CMK_PAGE));
    if (pages > 1) {
      const nav = el('div', 'cmk-row');
      nav.append(button('◀', () => void this.call({ op: 'list', page: this.page - 1 }), '', this.busy || this.page <= 0),
        el('span', '', `หน้า ${this.page + 1} / ${pages}`),
        button('▶', () => void this.call({ op: 'list', page: this.page + 1 }), '', this.busy || this.page >= pages - 1));
      list.append(nav);
    }
    out.push(list);

    // Selling.
    const sell = el('div', 'cmk-sec');
    sell.append(el('div', 'cmk-title', `ลงขาย (${v.mine.length} / ${cfg.slots} รายการ)`));
    const hint = el('div', 'cash-note');
    const sellBtn = button('ลงขาย', () => void this.doSell(), 'primary');
    const check = () => {
      const qty = whole(this.sellQty);
      const unit = whole(this.sellUnit);
      const total = qty * unit;
      sellBtn.disabled = this.busy || !!reason || qty < cfg.minLot || qty > sellable || unit < cfg.priceMin || unit > cfg.priceMax || v.mine.length >= cfg.slots;
      hint.textContent = qty && unit
        ? `ราคารวม ${fmt(total)} G · ขายหมดได้ ${fmt(total - crystalTax(total, cfg.taxPct))} G`
        : `ขั้นต่ำ ${fmt(cfg.minLot)} เม็ด · เม็ดละ ${fmt(cfg.priceMin)}–${fmt(cfg.priceMax)} G · วางขาย ${cfg.hours} ชม. ไม่หมดคืนเข้าบัญชี`;
    };
    const form = el('div', 'cmk-row');
    form.append(
      el('span', '', 'จำนวน'), numInput(this.sellQty, `${cfg.minLot}`, (x) => { this.sellQty = x; check(); }),
      el('span', '', 'เม็ดละ (G)'), numInput(this.sellUnit, `${cfg.priceMin}`, (x) => { this.sellUnit = x; check(); }),
      sellBtn,
    );
    check();
    sell.append(form, hint);
    for (const r of v.mine) {
      const row = el('div', 'cmk-row');
      row.append(el('span', 'cmk-grow', `เหลือ ${fmt(r.qty)} เม็ด · เม็ดละ ${fmt(r.unit)} G · ${left(r.expiresAt - Date.now())}`),
        button('ยกเลิก', () => {
          if (confirm(`ยกเลิกการขาย ${fmt(r.qty)} เม็ด? คริสตัลคืนเข้าบัญชี`)) void this.call({ op: 'cancel', id: r.id, page: this.page });
        }, 'danger', this.busy));
      sell.append(row);
    }
    out.push(sell);
    this.root.replaceChildren(...out);
  }

  private listing(r: CrystalRow, blocked: boolean): HTMLElement {
    const wrap = el('div', 'cmk-listing');
    const row = el('div', 'cmk-row');
    row.append(
      el('span', 'cmk-price', `เม็ดละ ${fmt(r.unit)} G`),
      el('span', 'cmk-grow', `เหลือ ${fmt(r.qty)} เม็ด · ${r.seller} · ${left(r.expiresAt - Date.now())}`),
    );
    // A seller's name is typed by a player: never translated.
    row.lastElementChild!.setAttribute('translate', 'no');
    if (r.mine) row.append(el('span', 'cmk-mine', 'ของคุณ'));
    else {
      row.append(button('ซื้อ', () => {
        this.buying = this.buying?.id === r.id ? null : { id: r.id, qty: String(r.qty) };
        this.draw();
      }, '', blocked || this.busy));
    }
    wrap.append(row);
    if (this.buying?.id === r.id && !blocked && !r.mine) {
      const b = this.buying;
      const gold = this.g.player.gold;
      const total = el('span', 'cmk-grow');
      const ok = button('ยืนยันซื้อ', () => void this.doBuy(r, whole(b.qty)), 'primary');
      const check = () => {
        const n = whole(b.qty);
        total.textContent = `จ่าย ${fmt(n * r.unit)} G · มีทอง ${fmt(gold)} G`;
        ok.disabled = this.busy || n < 1 || n > r.qty || n * r.unit > gold;
      };
      const buyRow = el('div', 'cmk-row');
      buyRow.append(el('span', '', 'จำนวน'), numInput(b.qty, '1', (x) => { b.qty = x; check(); }), total, ok);
      check();
      wrap.append(buyRow);
    }
    return wrap;
  }

  private async doSell(): Promise<void> {
    const qty = whole(this.sellQty);
    const unit = whole(this.sellUnit);
    if (!confirm(`ลงขาย ${fmt(qty)} เม็ด เม็ดละ ${fmt(unit)} G?`)) return;
    if (await this.call({ op: 'sell', qty, unit })) {
      this.sellQty = '';
      this.draw();
    }
  }

  private async doBuy(r: CrystalRow, qty: number): Promise<void> {
    if (!confirm(`ซื้อ ${fmt(qty)} เม็ด จ่าย ${fmt(qty * r.unit)} G?`)) return;
    if (await this.call({ op: 'buy', id: r.id, qty, unit: r.unit, page: this.page })) {
      this.buying = null;
      this.draw();
    }
  }
}
