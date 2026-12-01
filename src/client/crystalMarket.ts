// The "ตลาดคริสตัล" tab of the cash shop window (docs/systems/crystal-economy.md): an exchange screen with the
// 24-hour numbers, a candle chart, the board (buy and sell prices, no names), the order form, my open orders and the
// claim box. Its parts are built once and only filled again, so what is typed stays while the board refreshes.
// The server checks and does everything (server/crystal-market.ts).
import type { Game } from './Game';
import { currentBalance } from '../shared/balance';
import { CURRENCY } from '../shared/cashShop';
import {
  CMK_FAST_MSG, crystalTax, type CrystalCall, type CrystalInterval, type CrystalLevel, type CrystalReply, type CrystalSide, type CrystalView,
} from '../shared/crystalMarket';
import { cashStateNow } from './cashData';
import { candleAt, candleTime, drawCandles } from './crystalChart';
import { playSound } from './audio/sfx';

/** How often the open tab asks for the board again. */
const REFRESH_MS = 5000;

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

function numInput(onInput: () => void): HTMLInputElement {
  const i = el('input', 'cmk-input');
  i.type = 'number';
  i.min = '1';
  i.step = '1';
  // Keys typed here must not drive the game.
  i.addEventListener('keydown', (e) => e.stopPropagation());
  i.addEventListener('input', onInput);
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
  private iv: CrystalInterval = 'h';
  private side: CrystalSide = 'buy';
  private instant = false;
  /** An order, cancel or claim is on its way. */
  private busy = false;
  private looking = false;
  /** The message shown is a refused refresh: the next good one takes it away. */
  private lookFailed = false;
  private askedAt = 0;
  /** What was last drawn from outside (balance, settings, level, gold). */
  private seen = '';
  /** The claim box count last seen from the server. */
  private lastBox = 0;
  private hover: number | null = null;
  private drawnWidth = 0;

  private readonly balance = el('div', 'cmk-balance');
  private readonly note = el('div', 'cash-note');
  private readonly warn = el('div', 'cmk-warn');
  private readonly msg = el('div', 'cmk-msg');
  private readonly retry = button('ลองใหม่', () => void this.refresh());
  private readonly body = el('div', 'cmk-body');
  private readonly stats = el('div', 'cmk-stats');
  private readonly chartBox = el('div', 'cmk-sec');
  private readonly ivButtons = el('div', 'cmk-row');
  private readonly canvas = el('canvas', 'cmk-chart');
  private readonly caption = el('div', 'cash-note cmk-caption');
  private readonly bids = el('div', 'cmk-col buy');
  private readonly asks = el('div', 'cmk-col sell');
  private readonly sideButtons = el('div', 'cmk-row cmk-sides');
  private readonly typeButtons = el('div', 'cmk-row');
  private readonly priceInput: HTMLInputElement;
  private readonly qtyInput: HTMLInputElement;
  private readonly priceField = el('label', 'cmk-field');
  private readonly summary = el('div', 'cash-note');
  private readonly submit = button('', () => void this.send(), 'cmk-submit');
  private readonly orders = el('div', 'cmk-sec');
  private readonly box = el('div', 'cmk-sec');

  constructor(private readonly g: Game) {
    this.priceInput = numInput(() => this.drawForm());
    this.qtyInput = numInput(() => this.drawForm());
    this.priceField.append(el('span', '', 'เม็ดละ (G)'), this.priceInput);
    const qtyField = el('label', 'cmk-field');
    qtyField.append(el('span', '', 'จำนวน'), this.qtyInput);
    this.canvas.addEventListener('pointermove', (e) => this.point(e.offsetX));
    this.canvas.addEventListener('pointerdown', (e) => this.point(e.offsetX));
    this.canvas.addEventListener('pointerleave', () => this.point(null));
    this.chartBox.append(this.ivButtons, this.canvas, this.caption);
    const board = el('div', 'cmk-board cmk-sec');
    board.append(this.bids, this.asks);
    const form = el('div', 'cmk-sec cmk-form');
    const fields = el('div', 'cmk-row');
    fields.append(this.priceField, qtyField);
    form.append(this.sideButtons, this.typeButtons, fields, this.summary, this.submit);
    this.body.append(this.stats, this.chartBox, board, form, this.orders, this.box);
    this.root.append(el('div', 'cash-hero-title', 'ตลาดคริสตัล'), this.balance, this.note, this.warn, this.msg, this.retry, this.body);
  }

  /** The tab was opened: ask for the board. */
  open(): void {
    this.view = null;
    this.hover = null;
    this.say('', true);
    this.lastBox = this.g.backend.crystalBox;
    this.draw();
    void this.refresh();
  }

  /** Every frame: follow the balance and settings, and ask for the board every few seconds or when the claim box moved. */
  update(): void {
    const box = this.g.backend.crystalBox;
    const moved = box !== this.lastBox;
    if (!this.busy && !this.looking && (moved || (this.view && Date.now() - this.askedAt >= REFRESH_MS))) {
      this.lastBox = box;
      if (!moved || this.view?.box.length !== box) void this.refresh();
    }
    if (this.outside() !== this.seen) this.draw();
    else if (this.view && this.canvas.clientWidth !== this.drawnWidth) this.drawChart();
  }

  private outside(): string {
    const st = cashStateNow();
    return JSON.stringify([st.crystals, st.bound, currentBalance().crystalMarket, this.g.player.level, this.g.player.gold]);
  }

  private say(text: string, ok: boolean): void {
    this.lookFailed = false;
    this.msg.textContent = text;
    this.msg.className = ok ? 'cmk-msg ok' : 'cmk-msg';
    this.msg.classList.toggle('hidden', !text);
  }

  /** Asks for the board; a refusal (walked away, say) shows over the last board and the usual wait goes on. */
  private async refresh(): Promise<void> {
    if (this.looking) return;
    this.looking = true;
    this.askedAt = Date.now();
    const r = await this.g.backend.crystalMarket({ op: 'view', iv: this.iv });
    this.looking = false;
    if (r.view) {
      if (!this.view || this.lookFailed) this.say('', true);
      this.view = r.view;
      // The interval was switched while this one was on its way.
      if (r.view.interval !== this.iv) this.askedAt = 0;
    } else if (this.view && r.msg === CMK_FAST_MSG) {
      // Asked too soon (just after switching the chart): try again shortly.
      this.askedAt = Date.now() - REFRESH_MS + 600;
    } else {
      this.say(r.msg ?? '', false);
      this.lookFailed = true;
    }
    this.draw();
  }

  private async call(c: CrystalCall): Promise<CrystalReply> {
    this.busy = true;
    this.draw();
    const r = await this.g.backend.crystalMarket(c);
    this.busy = false;
    if (r.view) this.view = r.view;
    if (r.msg) {
      this.say(r.msg, r.ok);
      this.g.hud.log(r.msg, r.ok ? '#7ae8ff' : '#ffcf6a');
    }
    if (r.ok && c.op !== 'quote') playSound('cash_buy');
    this.draw();
    return r;
  }

  /** Why no new order can be sent, or ''. */
  private reason(): string {
    const cfg = currentBalance().crystalMarket;
    if (!cfg.on) return 'ตลาดคริสตัลยังไม่เปิด ดูกระดานได้อย่างเดียว';
    if (this.g.backend.guest) return 'Guest ใช้ตลาดคริสตัลไม่ได้ สมัครสมาชิกก่อน';
    if (this.g.player.level < cfg.minLevel) return `ต้องเลเวล ${cfg.minLevel} ขึ้นไปจึงส่งคำสั่งได้`;
    return '';
  }

  private draw(): void {
    const cfg = currentBalance().crystalMarket;
    const st = cashStateNow();
    this.seen = this.outside();
    this.balance.textContent = `คริสตัลที่ขายได้ ${fmt(st.crystals - st.bound)} · ผูกบัญชี ${fmt(st.bound)} · ทอง ${fmt(this.g.player.gold)} G`;
    this.note.textContent = `ซื้อขาย${CURRENCY}กับผู้เล่นคนอื่นด้วยทอง · ขายได้เฉพาะคริสตัลที่ขายได้ (จากการเติมหรือซื้อจากตลาด) · ภาษีทอง ${cfg.taxPct}% หักจากผู้ขาย · ต้องยืนใกล้พ่อค้าคริสตัล`;
    const reason = this.reason();
    this.warn.textContent = reason;
    this.warn.classList.toggle('hidden', !reason);
    this.retry.classList.toggle('hidden', !!this.view);
    this.retry.disabled = this.looking;
    this.retry.textContent = this.looking ? 'กำลังโหลด…' : 'ลองใหม่';
    this.body.classList.toggle('hidden', !this.view);
    if (!this.view) return;
    this.drawStats(this.view);
    this.drawChartBox(this.view);
    this.drawSide(this.bids, 'buy', this.view.bids);
    this.drawSide(this.asks, 'sell', this.view.asks);
    this.drawForm();
    this.drawOrders(this.view);
    this.drawBox(this.view);
  }

  private drawStats(v: CrystalView): void {
    const s = v.stats;
    const stat = (name: string, value: string, cls = '') => {
      const box = el('div', 'cmk-stat');
      box.append(el('span', 'cmk-stat-name', name), el('b', cls, value));
      return box;
    };
    const price = (n: number | null) => (n === null ? '—' : `${fmt(n)} G`);
    const change = s.change === null ? '—' : `${s.change > 0 ? '▲ +' : s.change < 0 ? '▼ ' : ''}${s.change}%`;
    this.stats.replaceChildren(
      stat('ราคาล่าสุด', price(s.last), 'cmk-last'),
      stat('24 ชม.', change, s.change === null || s.change === 0 ? '' : s.change > 0 ? 'cmk-up' : 'cmk-down'),
      stat('สูงสุด 24 ชม.', price(s.high)),
      stat('ต่ำสุด 24 ชม.', price(s.low)),
      stat('ปริมาณ 24 ชม.', `${fmt(s.vol)} เม็ด`),
    );
  }

  private drawChartBox(v: CrystalView): void {
    const on = currentBalance().crystalMarket.chart;
    this.chartBox.classList.toggle('hidden', !on);
    if (!on) return;
    this.ivButtons.replaceChildren(el('span', 'cmk-title cmk-grow', 'กราฟราคา'), ...(['h', 'd'] as const).map((iv) =>
      button(iv === 'h' ? 'รายชั่วโมง' : 'รายวัน', () => {
        if (this.iv === iv) return;
        this.iv = iv;
        this.hover = null;
        this.askedAt = 0;
        this.draw();
      }, this.iv === iv ? 'ui-tab active' : 'ui-tab')));
    const empty = !v.candles.length;
    this.canvas.classList.toggle('hidden', empty);
    if (empty) {
      this.caption.textContent = 'ยังไม่มีการซื้อขาย';
      return;
    }
    this.drawChart();
  }

  private drawChart(): void {
    const v = this.view;
    if (!v?.candles.length) return;
    // Right after switching the interval the candles of the other one are still here: drawn as what they are.
    this.drawnWidth = drawCandles(this.canvas, v.candles, v.interval, this.hover) ? this.canvas.clientWidth : 0;
    const c = v.candles[this.hover ?? v.candles.length - 1] ?? v.candles[v.candles.length - 1];
    this.caption.textContent = `${candleTime(c.t, v.interval)} · เปิด ${fmt(c.open)} · สูง ${fmt(c.high)} · ต่ำ ${fmt(c.low)} · ปิด ${fmt(c.close)} · ปริมาณ ${fmt(c.vol)}`;
  }

  private point(px: number | null): void {
    const v = this.view;
    if (!v?.candles.length) return;
    this.hover = px === null ? null : candleAt(this.canvas, v.candles.length, v.interval, px);
    this.drawChart();
  }

  /** One side of the board; clicking a price puts it in the form, on the other side. */
  private drawSide(col: HTMLElement, side: CrystalSide, levels: readonly CrystalLevel[]): void {
    const max = Math.max(1, ...levels.map((l) => l.qty));
    const head = el('div', 'cmk-level head');
    head.append(el('span', '', side === 'buy' ? 'เสนอซื้อ (G)' : 'เสนอขาย (G)'), el('span', '', 'จำนวน'));
    const rows = levels.map((l) => {
      const b = button('', () => {
        this.side = side === 'buy' ? 'sell' : 'buy';
        this.instant = false;
        this.priceInput.value = String(l.price);
        this.drawForm();
      }, 'cmk-level');
      b.style.setProperty('--fill', `${Math.round((l.qty / max) * 100)}%`);
      b.append(el('span', 'cmk-price', fmt(l.price)), el('span', '', fmt(l.qty)));
      return b;
    });
    col.replaceChildren(head, ...rows);
    if (!rows.length) col.append(el('div', 'cash-note', side === 'buy' ? 'ยังไม่มีคนเสนอซื้อ' : 'ยังไม่มีคนเสนอขาย'));
  }

  private drawForm(): void {
    const cfg = currentBalance().crystalMarket;
    const st = cashStateNow();
    if (!cfg.instant) this.instant = false;
    this.sideButtons.replaceChildren(...(['buy', 'sell'] as const).map((s) => button(s === 'buy' ? 'ซื้อ' : 'ขาย', () => {
      this.side = s;
      this.drawForm();
    }, `cmk-side ${s}${this.side === s ? ' on' : ''}`)));
    this.typeButtons.classList.toggle('hidden', !cfg.instant);
    this.typeButtons.replaceChildren(...[false, true].map((now) => button(now ? 'ทันที' : 'ตั้งราคา', () => {
      this.instant = now;
      this.drawForm();
    }, this.instant === now ? 'ui-tab active' : 'ui-tab')));
    this.priceField.classList.toggle('hidden', this.instant);
    const qty = whole(this.qtyInput.value);
    const price = whole(this.priceInput.value);
    const total = qty * price;
    const gold = this.g.player.gold;
    const sellable = st.crystals - st.bound;
    const buy = this.side === 'buy';
    let ok = !this.busy && !this.reason() && qty >= 1 && (buy || qty <= sellable);
    if (this.instant) {
      this.summary.textContent = buy
        ? `ซื้อที่ราคาถูกสุดบนกระดานไล่ขึ้นไป · ระบบบอกยอดให้ยืนยันก่อน · มีทอง ${fmt(gold)} G`
        : `ขายที่ราคาเสนอซื้อสูงสุดไล่ลงมา · ระบบบอกยอดให้ยืนยันก่อน · ขายได้อีก ${fmt(sellable)} เม็ด`;
    } else {
      ok = ok && qty >= cfg.minLot && price >= cfg.priceMin && price <= cfg.priceMax && (!buy || total <= gold) && (this.view?.mine.length ?? 0) < cfg.slots;
      this.summary.textContent = !total
        ? `ขั้นต่ำ ${fmt(cfg.minLot)} เม็ด · เม็ดละ ${fmt(cfg.priceMin)}–${fmt(cfg.priceMax)} G · คำสั่งอยู่ ${cfg.hours} ชม.`
        : buy
          ? `พักทอง ${fmt(total)} G · มีทอง ${fmt(gold)} G`
          : `ขายหมดได้ ${fmt(total - crystalTax(total, cfg.taxPct))} G (ภาษี ${fmt(crystalTax(total, cfg.taxPct))}) · ขายได้อีก ${fmt(sellable)} เม็ด`;
    }
    this.submit.textContent = this.instant ? (buy ? 'ซื้อทันที' : 'ขายทันที') : buy ? 'ตั้งราคาซื้อ' : 'ตั้งราคาขาย';
    this.submit.className = `cmk-submit ${this.side}`;
    this.submit.disabled = !ok;
  }

  private async send(): Promise<void> {
    if (this.busy) return;
    const qty = whole(this.qtyInput.value);
    const side = this.side;
    if (this.instant) {
      const q = (await this.call({ op: 'quote', side, qty })).quote;
      if (!q) return;
      const short = q.qty < q.want ? `\nบนกระดานมีแค่ ${fmt(q.qty)} จาก ${fmt(q.want)} เม็ด ส่วนที่เหลือจะไม่ถูกส่ง` : '';
      const text = side === 'buy'
        ? `ซื้อทันที ${fmt(q.qty)} เม็ด จ่าย ${fmt(q.gold)} G?${short}`
        : `ขายทันที ${fmt(q.qty)} เม็ด ได้ ${fmt(q.gold - q.tax)} G (ภาษี ${fmt(q.tax)})?${short}`;
      if (!confirm(text)) return;
      if ((await this.call({ op: 'instant', side, qty: q.qty, gold: q.gold, iv: this.iv })).ok) this.clearQty();
      return;
    }
    const price = whole(this.priceInput.value);
    const text = side === 'buy'
      ? `ตั้งราคาซื้อ ${fmt(qty)} เม็ด เม็ดละ ${fmt(price)} G?\nพักทอง ${fmt(qty * price)} G`
      : `ตั้งราคาขาย ${fmt(qty)} เม็ด เม็ดละ ${fmt(price)} G?`;
    if (!confirm(text)) return;
    if ((await this.call({ op: 'place', side, price, qty, iv: this.iv })).ok) this.clearQty();
  }

  private clearQty(): void {
    this.qtyInput.value = '';
    this.draw();
  }

  private drawOrders(v: CrystalView): void {
    const cfg = currentBalance().crystalMarket;
    this.orders.replaceChildren(el('div', 'cmk-title', `คำสั่งของฉัน (${v.mine.length} / ${cfg.slots} รายการ)`));
    for (const o of v.mine) {
      const row = el('div', 'cmk-row');
      const buy = o.side === 'buy';
      row.append(
        el('b', buy ? 'cmk-up' : 'cmk-down', buy ? 'ซื้อ' : 'ขาย'),
        el('span', 'cmk-grow', `เม็ดละ ${fmt(o.price)} G · เหลือ ${fmt(o.left)} จาก ${fmt(o.qty)} เม็ด · ${left(o.expiresAt - Date.now())}`),
        button('ยกเลิก', () => {
          const text = buy
            ? `ยกเลิกคำสั่งซื้อ? ทอง ${fmt(o.left * o.price)} G เข้ากล่องรับเงิน`
            : `ยกเลิกคำสั่งขาย? ${fmt(o.left)} เม็ดคืนเข้าบัญชี`;
          if (confirm(text)) void this.call({ op: 'cancel', id: o.id, iv: this.iv });
        }, 'danger', this.busy),
      );
      this.orders.append(row);
    }
    if (!v.mine.length) this.orders.append(el('div', 'cash-note', 'ไม่มีคำสั่งค้าง'));
  }

  private drawBox(v: CrystalView): void {
    this.box.classList.toggle('hidden', !v.box.length);
    if (!v.box.length) return;
    const total = v.box.reduce((n, r) => n + r.gold - r.tax, 0);
    this.box.replaceChildren(
      el('div', 'cmk-title', `กล่องรับเงิน (${v.box.length})`),
      button(`รับทั้งหมด ${fmt(total)} G`, () => void this.call({ op: 'claim', id: -1, iv: this.iv }), 'primary', this.busy),
    );
    for (const r of v.box) {
      const row = el('div', 'cmk-row');
      const text = r.kind === 'sale'
        ? `ขาย ${fmt(r.qty)} เม็ด เม็ดละ ${fmt(r.price)} G · ได้ ${fmt(r.gold - r.tax)} G (ภาษี ${fmt(r.tax)})`
        : `คืนทองคำสั่งซื้อ ${fmt(r.qty)} เม็ด เม็ดละ ${fmt(r.price)} G · ได้ ${fmt(r.gold)} G`;
      row.append(el('span', 'cmk-grow', text), button('รับ', () => void this.call({ op: 'claim', id: r.id, iv: this.iv }), '', this.busy));
      this.box.append(row);
    }
  }
}
