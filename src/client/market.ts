// The market broker's window: Buy (search with category, class, rarity and stat filters), Sell (list a
// bag item at a price, see and cancel your listings) and the claim box (gold from sales, items back).
// The server decides everything (server/market.ts); this only asks and shows the answers.
import { t } from './i18n';
import type { Game } from './Game';
import { BOUND_ACTION_MSG, lockedFor } from '../shared/boundRules';
import { NPC_USE_RANGE } from '../shared/data/npcs';
import { CLASSES, CLASS_IDS } from '../shared/data/classes';
import { effectiveStats, enhanceBonus, plusOf, itemName } from '../shared/data/enhance';
import { STONE_COLOR, STONE_NAME, stoneUnit } from '../shared/data/stones';
import {
  isBossKey, isItem, isStone, RARITIES, RARITY_COLOR, RARITY_LABEL, SLOT_LABEL, STAT_KEYS, STAT_LABEL,
  type ClassId, type Item, type Rarity, type StatKey, type StoneStack,
} from '../shared/types';
import {
  listingFee, marketKind, marketSellable, saleTax, sellerGets, soldGets, timeLeftText, unitFromTotal,
  MARKET_FEE_PCT, MARKET_HOURS, MARKET_KINDS, MARKET_PAGE, MARKET_PRICE_MAX, MARKET_SLOTS, MARKET_STAT_FILTERS, MARKET_TAX_PCT, MARKET_THROTTLE_MSG,
  type MarketCall, type MarketKind, type MarketMine, type MarketPriceRef, type MarketQuery, type MarketReply, type MarketRow, type MarketSort,
} from '../shared/sim/market';
import { COIN_ICON, emptySlotIcon, itemIcon, stoneIcon } from './icons';
import { CARD_GROUP_NAME, CARD_GROUPS, CARD_IDS, CARD_RARITIES, type CardGroup } from '../shared/data/cards';
import { playSound } from './audio/sfx';
import type { MarketLineKey } from '../shared/npcTalk';

/** What the window needs from the HUD. */
export interface MarketHost {
  log(msg: string, color?: string): void;
  confirm(html: string, yesLabel: string, onYes: () => void): void;
  askAmount(html: string, max: number, initial: number, onOk: (n: number) => void, hint?: (n: number) => string): void;
  showTip(item: Item, e: MouseEvent, hint: string): void;
  showStoneTip(s: StoneStack, e: MouseEvent, hint: string): void;
  hideTip(): void;
  toggleBag(force?: boolean): void;
  markInventory(): void;
}

export type MarketTab = 'buy' | 'sell' | 'box';
type Tab = MarketTab;
/** What the talk window's broker says after a market action went through. */
const TALK_AFTER: Partial<Record<string, MarketLineKey>> = { mktBuy: 'bought', mktList: 'listed', mktCancel: 'cancelled', mktClaim: 'claimed', mktClaimAll: 'claimed' };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const r1 = (v: number) => Math.round(v * 10) / 10;
const GOLD = '#f2c230';
const ERR = '#ff8a6a';
/** Wait before asking again when the server's 0.1 s flood guard (MARKET_ACT_MS) turned a call away without a message. */
const FLOOD_RETRY_MS = 150;

export class MarketWindow {
  isOpen = false;
  /** The talk window's broker says something about what just happened (npcTalk.market lines); null = nobody listens. */
  onTalk: ((key: MarketLineKey, ...args: (string | number)[]) => void) | null = null;
  private tab: Tab = 'buy';
  // Buy filters, kept while the window is closed and opened again (this play session).
  private kind: MarketKind | null = null;
  private cls: ClassId | null = null;
  private rarities = new Set<Rarity>();
  /** Card groups picked on the "การ์ด" category (none = all). */
  private cardGroups = new Set<CardGroup>();
  private stats: { stat: StatKey; min: number | null }[] = [];
  private page = 0;
  private rows: MarketRow[] = [];
  private total = 0;
  private mine: MarketMine | null = null;
  /** Bag slot picked for listing, or -1. */
  private sellI = -1;
  /** Sell form for a stack (owner 2026-11-29): whole lot or per piece, and which price box was typed in last. */
  private sellMode: 'lot' | 'piece' = 'lot';
  private priceFrom: 'unit' | 'total' = 'total';
  /** Server clock minus this browser's, from the last answer. */
  private clockSkew = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  /** The "more filters" block (Lv, +, price, stats) is open; kept this play session. */
  private moreOpen = false;
  /** Price hints for the picked bag item (null = not asked or none yet), and which item they are for. */
  private ref: MarketPriceRef | null = null;
  private refFor = '';
  private menu: HTMLElement | null = null;

  constructor(private readonly g: Game, private readonly host: MarketHost) {
    $('market-close').onclick = () => this.close();
    for (const b of document.querySelectorAll<HTMLElement>('[data-mtab]')) b.onclick = () => this.showTab(b.dataset.mtab as Tab);
    this.buildFilters();
    $('mkt-moretoggle').onclick = () => {
      this.moreOpen = !this.moreOpen;
      this.renderMore();
    };
    this.renderMore();
    const later = () => this.searchSoon();
    for (const id of ['mkt-name', 'mkt-lvmin', 'mkt-lvmax', 'mkt-plus', 'mkt-pmax']) {
      const el = $<HTMLInputElement>(id);
      el.addEventListener('input', later);
      // Typing here must not move the character or trigger skills.
      el.addEventListener('keydown', (e) => e.stopPropagation());
    }
    $('mkt-sort').addEventListener('change', () => this.search(0));
    $('mkt-fit').addEventListener('change', () => this.search(0));
    $('mkt-reset').onclick = () => this.resetFilters();
    $('mkt-prev').onclick = () => this.page > 0 && this.search(this.page - 1);
    $('mkt-next').onclick = () => (this.page + 1) * MARKET_PAGE < this.total && this.search(this.page + 1);
    $('mkt-claimall').onclick = () => this.claim(-1);

    const list = $('mkt-list');
    list.addEventListener('click', (e) => {
      const id = Number((e.target as HTMLElement).closest<HTMLElement>('[data-buy]')?.dataset.buy);
      if (id) this.askBuy(id);
    });
    this.tipOn(list, () => this.rows, 'กดปุ่ม "ซื้อ" เพื่อซื้อ');
    const active = $('mkt-active');
    active.addEventListener('click', (e) => {
      const id = Number((e.target as HTMLElement).closest<HTMLElement>('[data-cancel]')?.dataset.cancel);
      if (id) this.askCancel(id);
    });
    this.tipOn(active, () => this.mine?.active ?? [], 'ของที่คุณลงขายอยู่');
    const box = $('mkt-box');
    box.addEventListener('click', (e) => {
      const id = Number((e.target as HTMLElement).closest<HTMLElement>('[data-claim]')?.dataset.claim);
      if (id) this.claim(id);
    });
    this.tipOn(box, () => this.mine?.box ?? [], 'กด "รับ" เพื่อรับเข้ากระเป๋า');
    const form = $('mkt-sellform');
    form.addEventListener('input', (e) => {
      this.syncPrices((e.target as HTMLElement).id);
      this.renderFee();
    });
    form.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.list();
    });
    form.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const mode = t.closest<HTMLElement>('[data-mode]')?.dataset.mode;
      if (mode === 'lot' || mode === 'piece') {
        this.sellMode = mode;
        form.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
        this.renderFee();
      } else if (t.closest('#mkt-listgo')) this.list();
      else if (t.closest('#mkt-listcancel')) this.pick(-1);
    });
  }

  // ------------------------------------------------------------ open / close

  /** Opens the window. `inTalk` = inside the NPC talk window (npcMarketPane.ts): no bag window beside it. */
  open(inTalk = false): void {
    this.isOpen = true;
    $('market').classList.remove('hidden');
    if (!inTalk) this.host.toggleBag(true);
    this.showTab(this.tab);
    this.refreshMine();
    if (this.tab !== 'buy') this.search(this.page);
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.closeMenu();
    this.sellI = -1;
    this.refFor = '';
    $('market').classList.add('hidden');
    this.host.hideTip();
    this.host.markInventory();
  }

  /** Every frame while open: closes when the player walks away or dies; keeps the gold and box count fresh. */
  update(): void {
    if (!this.isOpen) return;
    const p = this.g.player;
    if (this.g.backend.npcDistance('broker') > NPC_USE_RANGE || !p.alive) {
      this.close();
      return;
    }
    $('mkt-gold').innerHTML = `${COIN_ICON} ${p.gold.toLocaleString()} G`;
    const n = this.g.backend.marketBox;
    const boxN = $('mkt-boxn');
    const txt = n ? `(${n})` : '';
    if (boxN.textContent !== txt) {
      boxN.textContent = txt;
      if (this.tab === 'box') this.refreshMine();
    }
    // The picked bag slot changed under us (moved, sold): drop the pick.
    if (this.sellI >= 0 && !marketSellable(p.bag[this.sellI])) this.pick(-1);
  }

  /** Right click on a bag slot while the window is open: pick it for listing. */
  bagRightClick(i: number): void {
    const e = this.g.player.bag[i];
    if (!e) return;
    if (!marketSellable(e)) {
      this.say(lockedFor(e, 'market') ? BOUND_ACTION_MSG.market : 'ยาลงขายในตลาดไม่ได้ (ขายให้พ่อค้าแทน)', ERR);
      this.onTalk?.('notSellable');
      return;
    }
    if (this.g.backend.guest) {
      this.say('Guest ซื้อขายในตลาดไม่ได้ — สมัครสมาชิกเพื่อใช้ตลาด', ERR);
      this.onTalk?.('guest');
      return;
    }
    this.showTab('sell');
    this.pick(i);
    this.onTalk?.('pick', isItem(e) ? e.name : STONE_NAME[e.stone]);
  }

  /** Shows a tab ("buy", "sell", "box"), as its button would. */
  openTab(t: Tab): void {
    if (this.isOpen) this.showTab(t);
    else this.tab = t;
  }

  /** The tab shown ("buy", "sell", "box"). */
  get tabNow(): Tab {
    return this.tab;
  }

  get bagHint(): string {
    return 'คลิกขวา = เลือกของมาลงขายในตลาด · คลิกซ้าย = สวมใส่ · ยาลงขายไม่ได้';
  }

  private showTab(t: Tab): void {
    this.tab = t;
    this.say('');
    for (const b of document.querySelectorAll<HTMLElement>('[data-mtab]')) b.classList.toggle('active', b.dataset.mtab === t);
    for (const b of document.querySelectorAll<HTMLElement>('[data-mbody]')) b.classList.toggle('hidden', b.dataset.mbody !== t);
    if (t === 'buy') this.search(this.page);
    else {
      this.refreshMine();
      if (t === 'sell') this.renderSellForm();
    }
  }

  // ------------------------------------------------------------ requests

  private async call(c: MarketCall): Promise<MarketReply> {
    const r = await this.g.backend.market(c);
    if (r.now) this.clockSkew = r.now - Date.now();
    return r;
  }

  private say(msg: string, color = '#e8e2d0'): void {
    const el = $('mkt-msg');
    el.textContent = msg;
    el.style.color = color;
  }

  private searchSoon(delay = 500): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search(0), delay);
  }

  private query(page: number): MarketQuery {
    const num = (id: string) => {
      const v = Number($<HTMLInputElement>(id).value);
      return $<HTMLInputElement>(id).value.trim() && Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined;
    };
    this.renderMore();
    const q: MarketQuery = { page, sort: $<HTMLSelectElement>('mkt-sort').value as MarketSort };
    if (this.kind) q.kind = this.kind;
    if (this.cls) q.cls = this.cls;
    // Cards: only the card rarities count (the others are hidden on the card category), plus the card group chips.
    const rars = this.kind === 'card' ? [...this.rarities].filter((r) => (CARD_RARITIES as Rarity[]).includes(r)) : [...this.rarities];
    if (rars.length) q.rarities = rars;
    if (this.kind === 'card' && this.cardGroups.size) q.cardGroups = [...this.cardGroups];
    const name = $<HTMLInputElement>('mkt-name').value.trim();
    if (name) q.name = name;
    q.lvMin = num('mkt-lvmin');
    q.lvMax = num('mkt-lvmax');
    q.plusMin = num('mkt-plus');
    q.priceMax = num('mkt-pmax');
    if ($<HTMLInputElement>('mkt-fit').checked) {
      // Gear this character can wear: its class (or any class) and up to its level.
      const p = this.g.player;
      q.cls = p.cls.id;
      q.lvMax = Math.min(q.lvMax ?? Infinity, p.level);
    }
    if (this.stats.length) q.stats = this.stats.map((f) => ({ stat: f.stat, min: f.min ?? 0 }));
    return q;
  }

  private async search(page: number): Promise<void> {
    if (!this.isOpen) return;
    const r = await this.call({ a: 'mktSearch', q: this.query(page) });
    if (!r.ok) {
      // The flood guard says nothing: keep the last message (e.g. "ซื้อ … แล้ว") on screen.
      if (r.msg) this.say(r.msg, ERR);
      // No message = the server's 0.1 s flood guard (e.g. a search right after a buy on a fast connection): try again
      // almost at once. The search limit's own message: wait for the bucket to refill a little.
      if (!r.msg || r.msg === MARKET_THROTTLE_MSG) {
        if (this.searchTimer) clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => this.search(page), r.msg ? 1500 : FLOOD_RETRY_MS);
      }
      return;
    }
    const shown = $('mkt-msg').textContent;
    if (shown === MARKET_THROTTLE_MSG || shown === t(MARKET_THROTTLE_MSG)) this.say('');
    if (!r.page) return;
    this.rows = r.page.rows;
    this.total = r.page.total;
    this.page = r.page.page;
    this.renderList();
  }

  private async refreshMine(): Promise<void> {
    if (!this.isOpen || this.g.backend.guest) {
      this.renderMine();
      return;
    }
    const r = await this.call({ a: 'mktMine' });
    if (r.ok && r.mine) {
      this.mine = r.mine;
      this.renderMine();
    } else if (!r.ok && !r.msg) setTimeout(() => this.refreshMine(), 300);
  }

  /** Sends a trade and shows what came back; returns whether it worked. */
  private async act(c: MarketCall): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    try {
      let r = await this.call(c);
      // Turned away by the flood guard (sent right after another market call): once more, a moment later.
      if (!r.ok && !r.msg) {
        await new Promise((ok) => setTimeout(ok, FLOOD_RETRY_MS));
        r = await this.call(c);
      }
      if (!r.ok && !r.msg) return false;
      this.say(r.msg ?? '', r.ok ? GOLD : ERR);
      if (r.msg) this.host.log(r.msg, r.ok ? GOLD : ERR);
      if (r.got) this.g.hud.claimWin.show({ from: 'market', got: r.got });
      if (r.ok) {
        playSound('trade');
        const said = TALK_AFTER[c.a];
        if (said) this.onTalk?.(said);
      }
      if (r.mine) {
        this.mine = r.mine;
        this.renderMine();
      }
      this.host.markInventory();
      return r.ok;
    } finally {
      this.busy = false;
    }
  }

  private askBuy(id: number): void {
    const row = this.rows.find((r) => r.id === id);
    if (!row) return;
    if (this.g.backend.guest) {
      this.say('Guest ซื้อขายในตลาดไม่ได้ — สมัครสมาชิกเพื่อใช้ตลาด', ERR);
      return;
    }
    // Per piece: how many (1 to what is left), the total following the amount.
    const e = row.entry;
    const unit = row.unit;
    if (unit && isStone(e) && e.count > 1) {
      const word = stoneUnit(e.stone);
      this.host.askAmount(
        `ซื้อ ${this.nameHtml(e)} จาก ${esc(row.seller)}<br>ชิ้นละ <b style="color:${GOLD}">${unit.toLocaleString()} G</b> · เหลือ ${e.count.toLocaleString()} ${word} — ซื้อกี่${word}?`,
        e.count,
        // Start at what the buyer can afford (all of it if they can).
        Math.max(1, Math.min(e.count, Math.floor(this.g.player.gold / unit))),
        (n) => void this.buyPieces(row, n),
        (n) => {
          const cost = n * unit;
          const left = this.g.player.gold - cost;
          return `รวม <b style="color:${GOLD}">${cost.toLocaleString()} G</b> · ` +
            (left < 0 ? `<span style="color:${ERR}">ทองไม่พอ</span>` : `ทองคงเหลือหลังซื้อ ${left.toLocaleString()} G`);
        },
      );
      return;
    }
    if (this.g.player.gold < row.price) {
      this.say(`ทองไม่พอ (ต้องใช้ ${row.price.toLocaleString()} G)`, ERR);
      return;
    }
    this.host.confirm(
      `ซื้อ ${this.nameHtml(row.entry)}<br>จาก ${esc(row.seller)} ราคา <b style="color:${GOLD}">${row.price.toLocaleString()} G</b>?` +
      `<br><small>ทองคงเหลือหลังซื้อ ${(this.g.player.gold - row.price).toLocaleString()} G</small>`,
      'ซื้อ',
      async () => {
        this.say('กำลังซื้อ…');
        const ok = await this.act({ a: 'mktBuy', id, price: row.price });
        // Bought: take the row off the list now, without waiting for the new search (owner 2026-11-20: buying felt slow).
        if (ok) {
          this.rows = this.rows.filter((r) => r.id !== id);
          this.total = Math.max(0, this.total - 1);
          this.renderList();
        }
        this.search(this.page);
      },
    );
  }

  /** Buys `n` pieces of a per-piece listing at the unit price shown; what is left stays on sale. */
  private async buyPieces(row: MarketRow, n: number): Promise<void> {
    const unit = row.unit;
    const e = row.entry;
    if (!unit || !isStone(e)) return;
    if (this.g.player.gold < n * unit) {
      this.say(`ทองไม่พอ (ต้องใช้ ${(n * unit).toLocaleString()} G)`, ERR);
      return;
    }
    this.say('กำลังซื้อ…');
    const ok = await this.act({ a: 'mktBuy', id: row.id, unit, n });
    // Bought: show what is left at once (all of it: the row goes), without waiting for the new search.
    if (ok) {
      const left = e.count - n;
      this.rows = left > 0
        ? this.rows.map((r) => (r.id === row.id ? { ...r, entry: { ...e, count: left }, price: left * unit } : r))
        : this.rows.filter((r) => r.id !== row.id);
      if (left <= 0) this.total = Math.max(0, this.total - 1);
      this.renderList();
    }
    this.search(this.page);
  }

  private askCancel(id: number): void {
    const row = this.mine?.active.find((r) => r.id === id);
    if (!row) return;
    this.host.confirm(
      `ยกเลิกการขาย ${this.nameHtml(row.entry)}?<br><small>ของจะไปอยู่ในกล่องรับของ · ค่าลงขายไม่คืน</small>`,
      'ยกเลิกการขาย',
      () => void this.act({ a: 'mktCancel', id }),
    );
  }

  private claim(id: number): void {
    void this.act({ a: 'mktClaim', id });
  }

  private async list(): Promise<void> {
    const i = this.sellI;
    const e = this.g.player.bag[i];
    if (i < 0 || !marketSellable(e)) return;
    const plan = this.sellPlan();
    if (!plan) {
      this.say(`ใส่ราคา 1 – ${MARKET_PRICE_MAX.toLocaleString()} G`, ERR);
      return;
    }
    const fee = listingFee(plan.total);
    if (this.g.player.gold < fee) {
      this.say(`ทองไม่พอจ่ายค่าลงขาย ${fee.toLocaleString()} G`, ERR);
      return;
    }
    // Part of a stack: n (the rest stays in the bag). Per piece: the unit price (the server works out the total).
    const n = isStone(e) && plan.n < e.count ? plan.n : undefined;
    const call: MarketCall = plan.unit !== null ? { a: 'mktList', i, unit: plan.unit, n } : { a: 'mktList', i, price: plan.total, n };
    if (await this.act(call)) {
      this.refFor = '';
      this.pick(-1);
    }
  }

  // ------------------------------------------------------------ filters

  private buildFilters(): void {
    $('mkt-cls').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cls]');
      if (!b) return;
      this.cls = (b.dataset.cls || null) as ClassId | null;
      this.renderFilters();
      this.search(0);
    });
    $('mkt-rar').addEventListener('click', (e) => {
      const r = (e.target as HTMLElement).closest<HTMLElement>('[data-rar]')?.dataset.rar as Rarity | undefined;
      if (!r) return;
      if (this.rarities.has(r)) this.rarities.delete(r);
      else this.rarities.add(r);
      this.renderFilters();
      this.search(0);
    });
    $('mkt-cgrp').addEventListener('click', (e) => {
      const gr = (e.target as HTMLElement).closest<HTMLElement>('[data-cgrp]')?.dataset.cgrp as CardGroup | undefined;
      if (!gr) return;
      if (this.cardGroups.has(gr)) this.cardGroups.delete(gr);
      else this.cardGroups.add(gr);
      this.renderFilters();
      this.search(0);
    });
    $('mkt-cats').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-kind]');
      if (!b) return;
      this.kind = (b.dataset.kind || null) as MarketKind | null;
      this.renderFilters();
      this.search(0);
    });
    const st = $('mkt-stats');
    st.addEventListener('change', (e) => {
      const t = e.target as HTMLElement;
      const row = Number(t.closest<HTMLElement>('[data-srow]')?.dataset.srow);
      if (t instanceof HTMLSelectElement && this.stats[row]) {
        this.stats[row].stat = t.value as StatKey;
        this.search(0);
      }
    });
    st.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      const row = Number(t.closest<HTMLElement>('[data-srow]')?.dataset.srow);
      if (t.tagName === 'INPUT' && this.stats[row]) {
        const v = Number(t.value);
        this.stats[row].min = t.value.trim() && Number.isFinite(v) && v > 0 ? v : null;
        this.searchSoon();
      }
    });
    st.addEventListener('keydown', (e) => e.stopPropagation());
    st.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-sadd]')) {
        const used = new Set(this.stats.map((f) => f.stat));
        const stat = STAT_KEYS.find((k) => !used.has(k));
        if (stat && this.stats.length < MARKET_STAT_FILTERS) this.stats.push({ stat, min: null });
        this.renderFilters();
        this.search(0);
      } else if (t.closest('[data-sdel]')) {
        this.stats.splice(Number(t.closest<HTMLElement>('[data-sdel]')!.dataset.sdel), 1);
        if (!this.stats.length && $<HTMLSelectElement>('mkt-sort').value === 'stat') $<HTMLSelectElement>('mkt-sort').value = 'priceAsc';
        this.renderFilters();
        this.search(0);
      }
    });
    this.renderFilters();
  }

  private resetFilters(): void {
    this.kind = null;
    this.cls = null;
    this.rarities.clear();
    this.cardGroups.clear();
    this.stats = [];
    for (const id of ['mkt-name', 'mkt-lvmin', 'mkt-lvmax', 'mkt-plus', 'mkt-pmax']) $<HTMLInputElement>(id).value = '';
    $<HTMLInputElement>('mkt-fit').checked = false;
    $<HTMLSelectElement>('mkt-sort').value = 'priceAsc';
    this.renderFilters();
    this.renderMore();
    this.search(0);
  }

  private renderFilters(): void {
    const myCls = this.g.player.cls.id;
    const kindIcon = (k: MarketKind) => (k === 'card' ? stoneIcon(CARD_IDS[0]!) : k === 'stone' ? stoneIcon('enhance') : k === 'artifact' ? stoneIcon('key_bear') : k === 'consumable' ? stoneIcon('return_scroll') : k === 'cosmetic' ? stoneIcon('mystery_box') : emptySlotIcon(k, myCls));
    const kindLabel = (k: MarketKind) => (k === 'card' ? 'การ์ด' : k === 'stone' ? 'หินตีบวก' : k === 'artifact' ? 'Artifact' : k === 'consumable' ? 'ของใช้' : k === 'cosmetic' ? 'ของแต่งตัว' : SLOT_LABEL[k]);
    $('mkt-cats').innerHTML =
      `<button class="mkt-cat${this.kind ? '' : ' on'}" data-kind=""><span class="mkt-cat-ic">${COIN_ICON}</span>ทั้งหมด</button>` +
      MARKET_KINDS.map((k) =>
        `<button class="mkt-cat${this.kind === k ? ' on' : ''}" data-kind="${k}"><span class="mkt-cat-ic">${kindIcon(k)}</span>${kindLabel(k)}</button>`).join('');
    $('mkt-cls').innerHTML =
      `<button class="mkt-chip${this.cls ? '' : ' on'}" data-cls="">ทุกอาชีพ</button>` +
      CLASS_IDS.map((c) => `<button class="mkt-chip${this.cls === c ? ' on' : ''}" data-cls="${c}">${CLASSES[c].name}</button>`).join('');
    const isCard = this.kind === 'card';
    $('mkt-rar').innerHTML = (isCard ? (CARD_RARITIES as Rarity[]) : RARITIES).map((r) =>
      `<button class="mkt-chip${this.rarities.has(r) ? ' on' : ''}" data-rar="${r}" style="--rc:${RARITY_COLOR[r]}">${RARITY_LABEL[r]}</button>`).join('');
    // Card groups: only on the card category. Short name on the chip, the slots it fits in on hover.
    $('mkt-cgrp-row').classList.toggle('hidden', !isCard);
    $('mkt-cgrp').innerHTML = CARD_GROUPS.map((gr) =>
      `<button class="mkt-chip${this.cardGroups.has(gr) ? ' on' : ''}" data-cgrp="${gr}" title="${CARD_GROUP_NAME[gr]}">${CARD_GROUP_NAME[gr].replace(/\s*\(.*$/, '')}</button>`).join('');
    $('mkt-stats').innerHTML = this.stats.map((f, i) =>
      `<div class="mkt-srow" data-srow="${i}"><select>${STAT_KEYS.map((k) =>
        `<option value="${k}"${k === f.stat ? ' selected' : ''}${k !== f.stat && this.stats.some((o) => o.stat === k) ? ' disabled' : ''}>${STAT_LABEL[k]}</option>`).join('')}</select>` +
      ` อย่างน้อย <input type="number" min="0" step="any" placeholder="มีก็พอ" value="${f.min ?? ''}"><button data-sdel="${i}" title="ลบ">✕</button></div>`).join('') +
      (this.stats.length < MARKET_STAT_FILTERS ? `<button class="mkt-chip" data-sadd="1">+ เพิ่มสเตตัส</button>` : '');
  }

  // ------------------------------------------------------------ lists

  private nameHtml(e: Item | StoneStack): string {
    if (isStone(e)) return `<b style="color:${STONE_COLOR[e.stone]}">${STONE_NAME[e.stone]} ×${e.count}</b>`;
    return `<b style="color:${RARITY_COLOR[e.rarity]}">${esc(itemName(e))}</b>`;
  }

  private cell(e: Item | StoneStack): string {
    if (isStone(e)) {
      return `<div class="cell pot stone" style="--rc:${STONE_COLOR[e.stone]}">${stoneIcon(e.stone)}<span class="ilv">×${e.count}</span></div>`;
    }
    const plus = plusOf(e) ? `<span class="iplus">+${plusOf(e)}</span>` : '';
    const locked = this.g.player.canEquip(e) ? '' : ' locked';
    return `<div class="cell r-${e.rarity}${locked}" style="--rc:${RARITY_COLOR[e.rarity]}">${itemIcon(e)}${plus}<span class="ilv">Lv.${e.level}</span></div>`;
  }

  /** Every stat line of the item (main and extras, with tiers), the filtered ones highlighted. */
  private statLine(e: Item | StoneStack): string {
    if (isStone(e)) return `<span class="mkt-dim">${isBossKey(e.stone) ? 'Artifact · กุญแจห้องบอส' : 'วัตถุดิบตีบวก · ดรอปจากบอส'}</span>`;
    const want = new Set(this.stats.map((f) => f.stat));
    const pct = (k: StatKey) => (STAT_LABEL[k].endsWith('%') ? '%' : '');
    const label = (k: StatKey) => STAT_LABEL[k].replace(/ %$/, '');
    const one = (k: StatKey, v: number, tier?: number) =>
      `<span class="mkt-stat${want.has(k) ? ' hit' : ''}">${label(k)} +${r1(v)}${pct(k)}${tier ? ` <i class="tier t${tier}">T${tier}</i>` : ''}</span>`;
    let html = e.lines?.length
      ? e.lines.map((l) => one(l.stat, l.value, l.tier)).join('')
      : (Object.keys(effectiveStats(e)) as StatKey[]).map((k) => one(k, effectiveStats(e)[k] ?? 0)).join('');
    const bonus = enhanceBonus(e);
    const b = (Object.keys(bonus) as StatKey[]).filter((k) => bonus[k]).map((k) => `${label(k)} +${r1(bonus[k] ?? 0)}`).join(' · ');
    if (e.lines?.length && b) html += `<span class="mkt-enh">ตีบวก: ${b}</span>`;
    return html || '<span class="mkt-dim">—</span>';
  }

  /**
   * For a stack of 2+: "ชิ้นละ 120 G · แยกชิ้น · " (per piece: buy any amount) or "≈ 120 G/ก้อน · ยกกอง · " (all at once).
   * Else nothing.
   */
  private unitPrice(r: MarketRow): string {
    const e = r.entry;
    if (!isStone(e) || e.count < 2) return '';
    const word = stoneUnit(e.stone);
    return r.unit
      ? `${word}ละ ${r.unit.toLocaleString()} G · แยกชิ้น · `
      : `≈ ${Math.ceil(r.price / e.count).toLocaleString()} G/${word} · ยกกอง · `;
  }

  private renderMore(): void {
    const filled = ['mkt-lvmin', 'mkt-lvmax', 'mkt-plus', 'mkt-pmax'].filter((id) => $<HTMLInputElement>(id).value.trim()).length + this.stats.length;
    $('mkt-more').classList.toggle('hidden', !this.moreOpen);
    $('mkt-moretoggle').textContent = `ตัวกรองเพิ่มเติม ${this.moreOpen ? '▴' : '▾'}${filled ? ` (ใช้อยู่ ${filled})` : ''}`;
  }

  private left(r: MarketRow): string {
    return timeLeftText(r.expiresAt - (Date.now() + this.clockSkew));
  }

  private renderList(): void {
    const gold = this.g.player.gold;
    $('mkt-list').innerHTML = this.rows.length
      ? this.rows.map((r) => {
        const e = r.entry;
        const sub = isItem(e)
          ? `${RARITY_LABEL[e.rarity]} · ${SLOT_LABEL[e.slot]}${e.cls ? ` · ${CLASSES[e.cls].name}` : ''}`
          : 'หิน';
        const buy = r.mine
          ? '<span class="mkt-dim">ของคุณ</span>'
          : `<button data-buy="${r.id}"${gold < (r.unit ?? r.price) ? ' class="poor"' : ''}>ซื้อ</button>`;
        return `<div class="mkt-row" data-id="${r.id}">${this.cell(e)}` +
          `<div class="mkt-info"><div>${this.nameHtml(e)} <span class="mkt-dim">${sub} · ${esc(r.seller)}</span></div>` +
          `<div class="mkt-lines">${this.statLine(e)}</div></div>` +
          `<div class="mkt-price">${r.price.toLocaleString()} G<small>${this.unitPrice(r)}${this.left(r)}</small></div>${buy}</div>`;
      }).join('')
      : '<div class="mkt-empty">ไม่พบของที่ตรงกับตัวกรอง</div>';
    const pages = Math.max(1, Math.ceil(this.total / MARKET_PAGE));
    $('mkt-found').textContent = `พบ ${this.total.toLocaleString()} รายการ`;
    $('mkt-pageno').textContent = `หน้า ${this.page + 1} / ${pages}`;
    $<HTMLButtonElement>('mkt-prev').disabled = this.page <= 0;
    $<HTMLButtonElement>('mkt-next').disabled = this.page + 1 >= pages;
  }

  private renderMine(): void {
    const m = this.mine;
    const guest = this.g.backend.guest;
    $('mkt-slots').textContent = m ? `${m.slotsUsed}/${MARKET_SLOTS}` : '';
    $('mkt-active').innerHTML = guest
      ? '<div class="mkt-empty">Guest ซื้อขายในตลาดไม่ได้ — สมัครสมาชิกเพื่อใช้ตลาด</div>'
      : m?.active.length
      ? m.active.map((r) => `<div class="mkt-row" data-id="${r.id}">${this.cell(r.entry)}` +
        `<div class="mkt-info"><div>${this.nameHtml(r.entry)}</div><div class="mkt-lines">${this.statLine(r.entry)}</div></div>` +
        `<div class="mkt-price">${r.price.toLocaleString()} G<small>${this.unitPrice(r)}<span>เหลือ ${this.left(r)}</span></small></div>` +
        `<button data-cancel="${r.id}">ยกเลิก</button></div>`).join('')
      : '<div class="mkt-empty">ยังไม่ได้ลงขายอะไร</div>';
    $('mkt-box').innerHTML = m?.box.length
      ? m.box.map((r) => {
        const what = r.status === 'sold'
          ? `<span style="color:${GOLD}">ขายได้ +${soldGets(r).toLocaleString()} G</span> <span class="mkt-dim">(ราคา ${r.price.toLocaleString()} หักภาษี ${(r.tax ?? saleTax(r.price)).toLocaleString()} · ผู้ซื้อ ${esc(r.buyer ?? '')})</span>`
          : `<span class="mkt-dim">${r.status === 'expired' ? 'หมดเวลา' : 'ยกเลิกแล้ว'} — รับของคืน</span>`;
        return `<div class="mkt-row" data-id="${r.id}">${this.cell(r.entry)}` +
          `<div class="mkt-info"><div>${this.nameHtml(r.entry)}</div><div class="mkt-lines">${what}</div></div>` +
          `<button data-claim="${r.id}" class="primary">รับ</button></div>`;
      }).join('')
      : `<div class="mkt-empty">${guest ? 'Guest ซื้อขายในตลาดไม่ได้' : 'ไม่มีของรอรับ'}</div>`;
    $<HTMLButtonElement>('mkt-claimall').disabled = !m?.box.length;
    if (this.tab === 'sell') this.renderSellForm();
  }

  // ------------------------------------------------------------ listing

  private pick(i: number): void {
    // Another item: start from its whole stack (the amount typed was for the one before).
    if (i !== this.sellI) document.getElementById('mkt-qty')?.remove();
    this.sellI = i;
    this.renderSellForm();
    this.host.markInventory();
    void this.loadRef();
  }

  /** Asks for the lowest price now and the recent sold price of what is picked (once per kind of item). */
  private async loadRef(): Promise<void> {
    const e = this.sellI >= 0 ? this.g.player.bag[this.sellI] : null;
    if (!marketSellable(e) || this.g.backend.guest) {
      this.refFor = '';
      this.ref = null;
      return;
    }
    const key = isItem(e) ? `i${marketKind(e)}|${e.name}` : `s${e.stone}`;
    if (key === this.refFor) return;
    this.refFor = key;
    this.ref = null;
    this.renderRef();
    // The server drops anything that follows another market call within 100 ms (silently): wait, and retry once.
    let r: MarketReply = { ok: false };
    for (let tries = 0; tries < 3 && this.refFor === key; tries++) {
      await new Promise((res) => setTimeout(res, tries ? 1200 : 250));
      if (this.refFor !== key || this.sellI < 0 || !marketSellable(this.g.player.bag[this.sellI])) return;
      r = await this.call({ a: 'mktPrice', i: this.sellI });
      if (r.ok || (r.msg && r.msg !== MARKET_THROTTLE_MSG)) break;
    }
    if (this.refFor !== key) return;
    if (r.ok && r.priceRef) this.ref = r.priceRef;
    else {
      this.refFor = '';
      const el = document.getElementById('mkt-ref');
      if (el) el.innerHTML = '<span class="mkt-dim">ดูราคาตลาดไม่ได้ในตอนนี้</span>';
      return;
    }
    this.renderRef();
  }

  private renderRef(): void {
    const el = document.getElementById('mkt-ref');
    if (!el) return;
    const e = this.sellI >= 0 ? this.g.player.bag[this.sellI] : null;
    if (!marketSellable(e)) return;
    const unit = isStone(e) ? `/${stoneUnit(e.stone)}` : '';
    const g = (n: number | null, none: string) => (n === null ? `<span class="mkt-dim">${none}</span>` : `<b>${n.toLocaleString()} G${unit}</b>`);
    el.innerHTML = this.ref
      ? `ราคาต่ำสุดที่ขายอยู่ตอนนี้: ${g(this.ref.lowest, 'ยังไม่มีใครขาย')} · ` +
        `ขายได้ล่าสุด${this.ref.soldN ? ` (เฉลี่ย ${this.ref.soldN} ครั้ง)` : ''}: ${g(this.ref.sold, 'ยังไม่เคยขายได้')}`
      : '<span class="mkt-dim">กำลังดูราคาตลาด…</span>';
  }

  // ------------------------------------------------------------ bag right-click menu (near the broker)

  /** Right click on a bag item while standing at the broker with the window closed: list it, find its kind, or drop it. */
  bagMenu(i: number, ev: MouseEvent, drop: () => void): void {
    this.closeMenu();
    const e = this.g.player.bag[i];
    if (!marketSellable(e)) return drop();
    const m = document.createElement('div');
    m.className = 'mkt-ctx';
    const add = (label: string, fn: () => void) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => {
        this.closeMenu();
        fn();
      };
      m.appendChild(b);
    };
    add('ลงขายในตลาด', () => {
      if (this.g.backend.guest) return this.host.log('Guest ซื้อขายในตลาดไม่ได้ — สมัครสมาชิกเพื่อใช้ตลาด', ERR);
      this.tab = 'sell';
      this.open();
      this.pick(i);
    });
    add('หาชิ้นแบบนี้ในตลาด', () => this.searchLike(i));
    add('ทิ้งไอเทม', drop);
    m.style.left = `${Math.min(ev.clientX, window.innerWidth - 190)}px`;
    m.style.top = `${Math.min(ev.clientY, window.innerHeight - 110)}px`;
    document.body.appendChild(m);
    this.menu = m;
    // Any click elsewhere (or Escape) closes it; listeners are added after this very click finishes.
    setTimeout(() => {
      const off = (x: Event) => {
        if (x instanceof KeyboardEvent && x.key !== 'Escape') return;
        if (x.target instanceof Node && m.contains(x.target)) return;
        this.closeMenu();
        document.removeEventListener('mousedown', off, true);
        document.removeEventListener('keydown', off, true);
      };
      document.addEventListener('mousedown', off, true);
      document.addEventListener('keydown', off, true);
    });
  }

  private closeMenu(): void {
    this.menu?.remove();
    this.menu = null;
  }

  /** Opens the Buy tab searching for this kind of item: same category and name, nothing else filtered. */
  private searchLike(i: number): void {
    const e = this.g.player.bag[i];
    if (!marketSellable(e)) return;
    this.kind = marketKind(e);
    this.cls = null;
    this.rarities.clear();
    this.cardGroups.clear();
    this.stats = [];
    for (const id of ['mkt-lvmin', 'mkt-lvmax', 'mkt-plus', 'mkt-pmax']) $<HTMLInputElement>(id).value = '';
    $<HTMLInputElement>('mkt-fit').checked = false;
    $<HTMLSelectElement>('mkt-sort').value = 'priceAsc';
    $<HTMLInputElement>('mkt-name').value = (isItem(e) ? e.name : STONE_NAME[e.stone]).slice(0, 30);
    this.renderFilters();
    this.tab = 'buy';
    if (this.isOpen) this.showTab('buy');
    else this.open();
  }

  /** The bag slot picked for listing (the bag outlines it). */
  get picked(): number {
    return this.isOpen ? this.sellI : -1;
  }

  /** A whole number typed in `id`, 1 to `max`; null = empty or not that. */
  private numInput(id: string, max: number): number | null {
    const el = document.getElementById(id) as HTMLInputElement | null;
    const v = Number(el?.value);
    return el && el.value.trim() !== '' && Number.isInteger(v) && v >= 1 && v <= max ? v : null;
  }

  /** How many of the picked stack go up (the whole stack for gear or a single). */
  private sellCount(): number {
    const e = this.sellI >= 0 ? this.g.player.bag[this.sellI] : null;
    if (!isStone(e)) return 1;
    return this.numInput('mkt-qty', e.count) ?? e.count;
  }

  /**
   * What the sell form says (owner 2026-11-29): how many, and either a unit price (per piece) or the total (whole lot).
   * The price comes from whichever box was typed in last: a unit price × the amount, or a total (per piece: divided
   * and rounded down, at least 1 G, so the real total can be a little less than typed). null = no valid price yet.
   */
  private sellPlan(): { n: number; unit: number | null; total: number; typed: number | null } | null {
    const n = this.sellCount();
    const stack = n >= 2;
    const perPiece = stack && this.sellMode === 'piece';
    const unitIn = stack ? this.numInput('mkt-unit', MARKET_PRICE_MAX) : null;
    const totalIn = this.numInput('mkt-price', MARKET_PRICE_MAX);
    const fromUnit = stack && this.priceFrom === 'unit';
    let unit: number;
    let total: number;
    if (fromUnit) {
      if (unitIn === null) return null;
      unit = unitIn;
      total = unit * n;
    } else {
      if (totalIn === null) return null;
      unit = unitFromTotal(totalIn, n);
      total = perPiece ? unit * n : totalIn;
    }
    if (total < 1 || total > MARKET_PRICE_MAX) return null;
    return { n, unit: perPiece ? unit : null, total, typed: fromUnit ? null : totalIn };
  }

  /** A price box was typed in (or the amount changed): fill the other box from it. */
  private syncPrices(changed: string): void {
    if (changed === 'mkt-unit') this.priceFrom = 'unit';
    else if (changed === 'mkt-price') this.priceFrom = 'total';
    else if (changed !== 'mkt-qty') return;
    const unitEl = document.getElementById('mkt-unit') as HTMLInputElement | null;
    const totalEl = document.getElementById('mkt-price') as HTMLInputElement | null;
    if (!unitEl || !totalEl) return;
    const n = this.sellCount();
    if (this.priceFrom === 'unit') {
      const u = this.numInput('mkt-unit', MARKET_PRICE_MAX);
      totalEl.value = u === null ? '' : String(u * n);
    } else {
      const tot = this.numInput('mkt-price', MARKET_PRICE_MAX);
      unitEl.value = tot === null ? '' : String(unitFromTotal(tot, n));
    }
  }

  private renderSellForm(): void {
    const form = $('mkt-sellform');
    const e = this.sellI >= 0 ? this.g.player.bag[this.sellI] : null;
    if (this.g.backend.guest) {
      form.innerHTML = '';
      return;
    }
    if (!marketSellable(e)) {
      form.innerHTML = `<div class="mkt-help">คลิกขวาที่อุปกรณ์หรือหินในกระเป๋าเพื่อเลือกมาลงขาย<br>` +
        `<small>ค่าลงขาย ${MARKET_FEE_PCT}% (ไม่คืน) · ภาษีเมื่อขายได้ ${MARKET_TAX_PCT}% · วางขาย ${MARKET_HOURS} ชม. · ` +
        `ลงขายพร้อมกันได้ ${MARKET_SLOTS} ชิ้นต่อบัญชี · ยาลงขายไม่ได้</small></div>`;
      return;
    }
    const val = (id: string) => esc((document.getElementById(id) as HTMLInputElement | null)?.value ?? '');
    const keepPrice = val('mkt-price');
    const head = `<div class="mkt-row">${this.cell(e)}<div class="mkt-info"><div>${this.nameHtml(e)}</div>` +
      `<div class="mkt-lines">${this.statLine(e)}</div></div></div>`;
    const buttons = `<button id="mkt-listgo" class="primary">ลงขาย</button><button id="mkt-listcancel">ไม่ขาย</button>`;
    const priceBox = (id: string, ph: string, v: string) =>
      `<input id="${id}" type="number" min="1" max="${MARKET_PRICE_MAX}" step="1" placeholder="${ph}" value="${v}" class="wide">`;
    if (isStone(e) && e.count > 1) {
      // A stack (owner 2026-11-29): how many, sell per piece or as a whole lot, and a unit price or a total (each fills the other).
      const word = stoneUnit(e.stone);
      const qty = this.numInput('mkt-qty', e.count) ?? e.count;
      const chip = (m: 'lot' | 'piece', label: string, tip: string) =>
        `<button class="mkt-chip${this.sellMode === m ? ' on' : ''}" data-mode="${m}" title="${tip}">${label}</button>`;
      form.innerHTML = head +
        `<div class="mkt-line"><span>จำนวน</span><input id="mkt-qty" type="number" min="1" max="${e.count}" step="1" value="${qty}"> / ${e.count.toLocaleString()} ${word}</div>` +
        `<div class="mkt-line"><span>วิธีขาย</span>${chip('lot', 'ขายยกกอง', 'ผู้ซื้อต้องซื้อทั้งหมด')}${chip('piece', 'ขายแยกชิ้น', 'ผู้ซื้อเลือกซื้อบางส่วนได้')}</div>` +
        `<div class="mkt-line"><span>ราคาต่อ${word}</span>${priceBox('mkt-unit', `G ต่อ${word}`, val('mkt-unit'))}</div>` +
        `<div class="mkt-line"><span>ราคารวม</span>${priceBox('mkt-price', 'G ทั้งหมด', keepPrice)}${buttons}</div>` +
        `<div id="mkt-ref" class="mkt-ref"></div><div id="mkt-fee" class="mkt-small"></div>`;
      this.syncPrices('mkt-qty');
    } else {
      this.priceFrom = 'total';
      form.innerHTML = head +
        `<div class="mkt-line"><span>ราคา</span>${priceBox('mkt-price', 'ราคา (G)', keepPrice)}${buttons}</div>` +
        `<div id="mkt-ref" class="mkt-ref"></div><div id="mkt-fee" class="mkt-small"></div>`;
    }
    this.renderRef();
    this.renderFee();
    (document.getElementById(this.priceFrom === 'unit' && document.getElementById('mkt-unit') ? 'mkt-unit' : 'mkt-price') as HTMLInputElement).focus();
  }

  private renderFee(): void {
    const el = document.getElementById('mkt-fee');
    if (!el) return;
    const plan = this.sellPlan();
    if (!plan) {
      el.innerHTML = `ใส่ราคา 1 – ${MARKET_PRICE_MAX.toLocaleString()} G`;
      return;
    }
    const e = this.sellI >= 0 ? this.g.player.bag[this.sellI] : null;
    const word = isStone(e) ? stoneUnit(e.stone) : '';
    const price = plan.total;
    let what = '';
    if (plan.n >= 2) {
      what = plan.unit !== null
        ? `ขายแยกชิ้น: ${word}ละ <b>${plan.unit.toLocaleString()} G</b> × ${plan.n.toLocaleString()} = รวม <b>${price.toLocaleString()} G</b>` +
          (plan.typed !== null && plan.typed !== price ? ` <span class="mkt-dim">(ปัดลงจาก ${plan.typed.toLocaleString()} G)</span>` : '') +
          ' · ผู้ซื้อเลือกจำนวนได้<br>'
        : `ขายยกกอง ${plan.n.toLocaleString()} ${word}: รวม <b>${price.toLocaleString()} G</b> (≈ ${Math.ceil(price / plan.n).toLocaleString()} G/${word}) · ผู้ซื้อต้องซื้อทั้งหมด<br>`;
    }
    el.innerHTML = what +
      `ค่าลงขาย ${MARKET_FEE_PCT}%: <b>${listingFee(price).toLocaleString()} G</b> (จ่ายตอนนี้ ไม่คืน) · ` +
      (plan.unit !== null
        ? `ภาษีเมื่อขายได้ ${MARKET_TAX_PCT}% ต่อการซื้อแต่ละครั้ง (อย่างน้อย 1 G) · ` +
          `ได้รับจริงเมื่อขายหมด ประมาณ <b style="color:${GOLD}">${sellerGets(price, true).toLocaleString()} G</b>`
        : `ภาษีเมื่อขายได้ ${MARKET_TAX_PCT}%: ${saleTax(price).toLocaleString()} G · ` +
          `ได้รับจริงเมื่อขายได้ <b style="color:${GOLD}">${sellerGets(price).toLocaleString()} G</b>`);
  }

  // ------------------------------------------------------------ tooltips

  private tipOn(el: HTMLElement, rows: () => readonly MarketRow[], hint: string): void {
    el.addEventListener('mousemove', (e) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.cell')) return this.host.hideTip();
      const id = Number(t.closest<HTMLElement>('[data-id]')?.dataset.id);
      const row = rows().find((r) => r.id === id);
      if (!row) return this.host.hideTip();
      if (isStone(row.entry)) this.host.showStoneTip(row.entry, e, hint);
      else this.host.showTip(row.entry, e, hint);
    });
    el.addEventListener('mouseleave', () => this.host.hideTip());
  }
}
