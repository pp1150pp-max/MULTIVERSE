import './confirmKeys';
import { chatLingerMs, installChatFade, refreshPeek, tagLine, tick as tickChatFade, type FadeKind } from './chatFade';
import { SPACE_COLOUR } from './island';
import { SHRINE_BUFF_ICON, SHRINE_BUFF_NAME } from '../shared/treasure';
import { SHRINE_BUFFS } from '../shared/mapSchema';
import { elementBadge } from './elementBadge';
import { CLASS_PASSIVES } from '../shared/classPassives';
import { placeLabel } from '../shared/channels';
import type { Game } from './Game';
import { NPC_USE_RANGE, type NpcId } from '../shared/data/npcs';
import { LEARNABLE_SKILLS, type SkillSlot } from '../shared/data/classes';
import { applyKeyHints, keyHint, keyLabel, keyOf, onKeysChange } from './keybinds';
import { reachRadius, reachText } from '../shared/data/skillRanges';
import { rankedDmg, skillParamLines, skillReach } from '../shared/skillBook';
import { effectiveStats, enhanceBonus, itemName, plusOf, sellValue } from '../shared/data/enhance';
import {
  entryName, POTION_SIZE_LABEL, potionName, potionSellPrice, stackLimit,
} from '../shared/data/potions';
import { vipLeftText } from '../shared/vip';
import { buffTimeText } from '../shared/buffTime';
import { t } from './i18n';
import { BUFF_LABEL, BUFF_MULT, CARD_HOW, MONSTER_STONES, RETURN_CAST, STONE_COLOR, STONE_DESC, STONE_NAME, stoneStackMax, useStack, stoneSellPrice, stoneUnit } from '../shared/data/stones';
import { CARD_GROUP_NAME, CARD_RARITY_NAME, cardFxLines } from '../shared/data/cards';
import { cardDef } from '../shared/cardTuning';
import { cardFxHtml, gameSocketHost, openCardView, openSocketView, socketTipHtml } from './ui/cardPopup';
import { socketCount } from '../shared/cardSockets';
import { cappedItemMove, itemMoveSpeed, lootPots, type Buffs, type LootFilter, type Player, type SortKey } from '../shared/sim/Player';
import { MONSTERS } from '../shared/data/monsters';
import { currentBalance } from '../shared/balance';
import { SET_MAX_PIECES, setInfo } from '../shared/data/sets';
import { ZONE_1 } from '../shared/data/zones';
import { expToNext, MAX_LEVEL } from '../shared/formulas';
import { expLabels, ExpText } from './expText';
import { blockingGate } from '../shared/data/bossGates';
import {
  BUFF_SCROLLS, isBossKey, isBound, isBoundKind, isQuestKey, isBuffScroll, isCardStone, isConsumable, isOrbStone, isItem, isPotion, isStack, isStone, sameStack, RARITIES, RARITY_COLOR, RARITY_LABEL, EQUIP_SLOTS, EQUIP_SLOT_LABEL, SLOT_LABEL, STAT_KEYS, STAT_LABEL, wornPlaces,
  type BagEntry, type BuffScroll, type Item, type PotionKind, type PotionStack, type StoneStack, type EquipSlot, type StatKey,
} from '../shared/types';
import { drawEdgeMarker, drawMapIcon, drawPin, facingAngle, partyDot } from './mapIcons';
import type { MapIcon } from './mapIconNames';
import { NPC_MAP_ICON } from './fullmap';
import { MarketWindow } from './market';
import { playSound } from './audio/sfx';
import { COIN_ICON, emptySlotIcon, itemIcon, potionIcon, skillIcon, stoneIcon } from './icons';
import { shutdownCancelled, shutdownWarning, type ShutdownMode } from '../shared/net/protocol';
import { isTouchMode, onPointerModeChange } from './touch/device';
import { FashionBag } from './fashionBag';
import { AllInOneMenu } from './allInOne';
import { syncRestyle } from './restyle';
import { nextExpand, TAB_NAME, tabAt, tabOf, tabRange, type BagPay, type BagTab } from '../shared/bagTabs';
import { cashStateNow } from './cashData';
import { imgUrl } from './img';
import { itemTipHintOn, itemTipOn } from './itemTipPrefs';
import { showTierPanel, tierContextHtml, tierLinesHtml } from './ui/itemTipHtml';
import { charPowerHtml, itemPowerHtml, myPower } from './ui/powerHtml';
import { POWER_CSS, POWER_ICON, fmtPower, powerColor, powerOn, recShown, recommendedFor } from '../shared/power';
import { $, chkRow, entryColor, lineHtml, POTION_COLOR, potionTotals, potToggles, readPots, syncPots } from './ui/hudShared';
import { ForgeWindow } from './ui/forge';
import { ShopWindow } from './ui/shop';
import { StashWindow } from './ui/stash';
import { AutoSettingsWindow } from './ui/autoSettings';
import { AutoSummaryWindow } from './ui/autoSummary';
import { ClaimWin } from './claimWin';
import { boundSub, boundValue, sellLine } from './ui/stoneTipLines';
import { MapWindow } from './ui/mapWindow';
import { ItemDetail } from './ui/itemDetail';
import { appendLinked, linkedWords, LinkDraft, LinkPopup } from './chatLinks';
import { resolveLinkRef, type ChatLink, type ChatLinkRef, type ShopLinkKind } from '../shared/chatLinks';
import { CHAT_MAX } from '../shared/net/protocol';

/** Bag slots shown at once (the painted grid). */
const BAG_PAGE = 30;
/** Yellow, like the game's level-up lines. */
const SHUTDOWN_COLOR = '#ffd34a';
/** How long an owner's announcement banner stays up. */
const ANNOUNCE_MS = 10_000;

/** Lines of chat and messages kept for scrolling back (with the chat open); while playing only the newest 9 show (style.css). */
const LOG_KEEP = 50;
/** Sockets whose empty look is their name, not a faded item picture (none: every slot has its picture now). */
const TEXT_SOCKETS: EquipSlot[] = [];

/** The minimap's size on screen, and pixels per world unit. Its canvas holds twice that, to stay sharp. */
const MINIMAP_SIZE = 176;
/** Zoom levels of the minimap (pixels per world unit): far, normal, near. The + and − buttons step through them. */
const MINIMAP_ZOOMS = [1.8, 2.6, 3.8];
const MINIMAP_ZOOM_KEY = 'multiverse-minimap-zoom';
const BAG_SIDE_KEY = 'multiverse-bag-side-collapsed';

export type HudStyle = 'orbs' | 'bars';
const HUD_STYLE_KEY = 'multiverse-hud-style';

function loadHudStyle(): HudStyle {
  try {
    return localStorage.getItem(HUD_STYLE_KEY) === 'bars' ? 'bars' : 'orbs';
  } catch {
    return 'orbs';
  }
}

/** The label on each skill-bar button: the mouse for the basic attack, else the key the player has it on (keybinds.ts). */
const keyFor = (slot: SkillSlot | 'hp' | 'mp'): string => (slot === 'basic' ? 'LMB' : keyLabel(keyOf(slot)));
const POTION_CD = 1.5;

/** What the chat box starts with to whisper someone (quoted when the name has a space). */
export const whisperPrefix = (name: string): string => `/w ${name.includes(' ') ? `"${name}"` : name} `;

const SEEKER_LINES = [
  'ในที่สุดเจ้าก็ตื่นแล้ว… เจ้าคือผู้รอดชีวิตจากโลกที่ถูก The Devourer กลืนกิน',
  'ข้าคือ The Seeker ผู้ตามหาความจริงเบื้องหลังการล่มสลายของมิติทั้งหลาย ตั้งแต่ The Shattering แยก The First Cosmos ออกเป็นเสี่ยง ๆ',
  'แสงสีทองขาวที่พาเจ้ามาที่นี่… ข้าเคยเห็นมันในบันทึกโบราณที่เรียกว่า The Origin',
  'ที่นี่คือเมืองศูนย์กลางมิติ จุดเชื่อมของเศษเสี้ยวมิติที่ยังรอด สี่มุมของเกาะมีประตูสู่ดินแดนต่าง ๆ แต่สัตว์ในนั้นเริ่มคลุ้มคลั่งจากพลังที่รั่วไหล',
  'เหนื่อยเมื่อไหร่ ให้นั่งพักข้างกองไฟในแคมป์ของแต่ละดินแดน กด {talk} เมื่ออยู่ใกล้ เลือดและมานาจะกลับมาเต็ม ส่วนประตูวาร์ปกลางเมืองคือทางไปมิติอื่น',
  'จงเริ่มฝึกฝนที่ป่ามรกต ผ่านประตูมุมบนของเมือง ลึกเข้าไปในป่ามีหมีใหญ่ที่ถูกพลังนั้นครอบงำ หากเจ้าปราบมันได้ เราจะได้เบาะแสแรกของ The Origin',
];

/** Ping colours: green below PING_GOOD_MS, yellow below PING_OK_MS, red from there on. */
const PING_GOOD_MS = 100;
const PING_OK_MS = 250;

export class Hud {
  dialogOpen = false;
  /** Index into MINIMAP_ZOOMS. */
  private mmZoom = 1;
  private slotEls: { kind: SkillSlot | PotionKind; el: HTMLElement; cd: HTMLElement; extra: HTMLElement }[] = [];
  private invDirty = true;
  /** The fashion page of the bag window (owned cosmetics). */
  private fashion!: FashionBag;
  /** The all-in-one backpack look of the bag window (allInOne.ts, /admin switch allInOneMenu). */
  private aio!: AllInOneMenu;
  /** The page of the bag tab shown (a tab bigger than BAG_PAGE slots, once slots can be bought). */
  private bagPage = 0;
  /** The slot purchase settings last drawn (a new object = /admin changed the balance). */
  private bagExpandSeen: unknown = null;
  private bagOpen = false;
  private readonly expText = new ExpText($('expbar'), $('exp-text'));
  /** Level the bag was last drawn for (gear above it is marked as locked). */
  private drawnLevel = 0;
  /** Last buff row drawn (redrawn only when a second ticks over). */
  private drawnBuffs = '';
  private drawnBuffTitles: string[] = [];
  /** A bag or stash item being dragged with the mouse (ghost appears once the mouse moves a few pixels). */
  private drag: { src: 'bag' | 'stash' | 'equip'; i: number; x: number; y: number; ghost: HTMLElement | null } | null = null;
  /** True right after a drag ends, so the click that follows mouseup does nothing. */
  private justDragged = false;
  private mmT = 0;
  private readonly mm: CanvasRenderingContext2D;
  private dialogIdx = 0;
  private confirmYes: (() => void) | null = null;
  /** Set while the amount dialog (stack split / partial sell) is open. */
  private amountDone: ((n: number) => void) | null = null;
  /** The amount dialog's question, and a line under it that follows the amount (e.g. the total to pay). */
  private amountHtml = '';
  private amountHint: ((n: number) => string) | null = null;

  private readonly market: MarketWindow;
  /** NPC windows and other windows split out of this file (src/client/ui/). */
  private readonly forge: ForgeWindow;
  private readonly shop: ShopWindow;
  private readonly stash: StashWindow;
  private readonly autoSet: AutoSettingsWindow;
  /** The "while you were away" Auto summary. */
  readonly autoSummary: AutoSummaryWindow;
  /** The "what you got" window (mail, market claim box, mystery box, weekly point chests). */
  readonly claimWin: ClaimWin;
  private readonly map: MapWindow;
  private readonly detail: ItemDetail;
  /** The window a clicked item link in chat opens. */
  readonly linkPop: LinkPopup;
  /** Item links typed into the chat box (Ctrl+click an item). */
  private readonly chatDraft = new LinkDraft();
  /** The chat history tab picked last ('all', 'chat', 'system', 'party' or 'whisper'). */
  private chatTab = 'all';
  /** Who whispered you last ("/r" answers them). */
  private lastWhisperFrom = '';
  /** Who you whispered with last, either way (plain text in the whisper tab goes to them). */
  private whisperWith = '';
  /** The element whose mouse handler showed the tooltip (placeTip). Leaving it hides the tip, see the constructor. */
  private tipAnchor: Element | null = null;

  constructor(private readonly g: Game) {
    // The tooltip goes away whenever the mouse is no longer over what showed it. Each window hides it on its own
    // too, but a fast flick skips those: a cell with only a mousemove handler and no mouseleave (the shop pane's
    // bag), or a grid redrawn under the mouse so its cells never get their leave event.
    document.addEventListener('mousemove', (e) => {
      const a = this.tipAnchor;
      if (!a || this.tipFrozen) return;
      if (!a.isConnected || !(e.target instanceof Node) || !a.contains(e.target)) {
        this.tipAnchor = null;
        this.hideTip();
      }
    }, true);
    document.documentElement.addEventListener('mouseleave', () => this.hideTip());
    this.setupTipShift();
    // The skill-buff icons over the skill bar (owner 2026-11-19): point at one for that skill's details and time left.
    const barBuffs = $('bar-buffs');
    const buffTip = (e: MouseEvent) => {
      const cell = (e.target as HTMLElement).closest<HTMLElement>('.vbuff');
      if (cell?.dataset.skill) this.showBuffTip(cell.dataset.skill, e);
      else this.hideTip();
    };
    barBuffs.addEventListener('mouseover', buffTip);
    barBuffs.addEventListener('mousemove', buffTip);
    barBuffs.addEventListener('mouseleave', () => this.hideTip());
    this.market = new MarketWindow(g, this);
    this.shop = new ShopWindow(g, this);
    this.stash = new StashWindow(g, this);
    this.forge = new ForgeWindow(g, this);
    this.autoSet = new AutoSettingsWindow(g);
    this.autoSummary = new AutoSummaryWindow(g);
    this.claimWin = new ClaimWin(g);
    this.map = new MapWindow(g);
    this.detail = new ItemDetail(g, this, { forge: this.forge, shop: this.shop, stash: this.stash, market: this.market });
    this.linkPop = new LinkPopup(this);
    this.setupItemLinks();
    $('hud').classList.remove('hidden');
    this.mm = $<HTMLCanvasElement>('minimap').getContext('2d')!;
    this.hudStyle = loadHudStyle();
    this.applyHudStyle();
    onPointerModeChange(() => this.applyHudStyle());
    // Big enough to show up late on first opening the bag, so it's fetched now.
    new Image().src = imgUrl('assets/sprites/ui/inventory.png');
    $('btn-hud-style').onclick = () => this.setHudStyle(this.hudStyle === 'orbs' ? 'bars' : 'orbs');
    try {
      const saved = Number(localStorage.getItem(MINIMAP_ZOOM_KEY));
      if (Number.isInteger(saved) && saved >= 0 && saved < MINIMAP_ZOOMS.length) this.mmZoom = saved;
    } catch {
      // Blocked storage only means the zoom isn't remembered.
    }
    this.syncMinimapZoom();
    $('minimap').onclick = () => this.toggleMap(true);
    $('mm-search').onclick = () => this.toggleMap(true);
    $('mm-plus').onclick = () => this.setMinimapZoom(this.mmZoom + 1);
    $('mm-minus').onclick = () => this.setMinimapZoom(this.mmZoom - 1);
    $('hud-name').textContent = g.player.name;
    $('hud-name').translate = false;
    this.showZoneName();
    $('hud-online').classList.toggle('hidden', !g.backend.online);
    $('hud-guest').classList.toggle('hidden', !g.backend.guest);
    // The guest's "บันทึกตัวละคร" (accountUi.ts): the system menu builds it (it knows whether Google is on).
    $('btn-hud-guest-save').onclick = () => g.sysMenu.openGuestSave();
    this.buildSkillbar();
    onKeysChange(() => {
      this.buildSkillbar();
      applyKeyHints();
    });
    applyKeyHints();

    $('btn-auto').onclick = () => g.toggleAuto();
    $('btn-bag').onclick = () => this.toggleBag();
    $('btn-help').onclick = () => this.toggleHelp();
    $('btn-respawn').onclick = () => g.respawn();
    $('inv-close').onclick = () => this.toggleBag(false);
    this.aio = new AllInOneMenu(g);
    this.fashion = new FashionBag(g, () => this.hideTip(), () => {
      this.bagPage = 0;
      this.markInventory();
    });
    // Fold the bag's left panel away (and back); remembered in this browser only.
    const bagBox = $('inventory');
    const sideBtn = $('inv-side-toggle');
    const setSide = (collapsed: boolean): void => {
      bagBox.classList.toggle('side-collapsed', collapsed);
      sideBtn.textContent = collapsed ? '▶' : '◀';
      const tip = collapsed ? 'แสดงแผงค่าสถานะ' : 'พับแผงค่าสถานะ';
      sideBtn.title = tip;
      sideBtn.setAttribute('aria-label', tip);
    };
    let sideCollapsed = false;
    try {
      sideCollapsed = localStorage.getItem(BAG_SIDE_KEY) === '1';
    } catch {
      /* storage blocked: start with the panel shown */
    }
    setSide(sideCollapsed);
    sideBtn.onclick = () => {
      sideCollapsed = !sideCollapsed;
      setSide(sideCollapsed);
      try {
        localStorage.setItem(BAG_SIDE_KEY, sideCollapsed ? '1' : '0');
      } catch {
        /* storage blocked: only this session remembers */
      }
    };
    $('help-close').onclick = () => this.toggleHelp(false);
    $('dialog').onclick = () => this.advanceDialog();
    $('btn-reconnect').onclick = () => location.reload();
    const chat = $<HTMLInputElement>('chat-input');
    installChatFade($('log')); // fade times + hover to read faded lines (src/client/chatFade.ts)
    // ✕ on the tab row hides the open chat (owner 2026-12-04); mousedown kept from taking the typing focus.
    $('log-hide').addEventListener('mousedown', (e) => e.preventDefault());
    $('log-hide').onclick = () => this.closeChat();
    // History tabs (shown while the chat is open): everything, players' chat only, or the game's own lines.
    for (const b of $('log-tabs').querySelectorAll<HTMLButtonElement>('[data-tab]')) {
      b.addEventListener('mousedown', (e) => e.preventDefault()); // keep typing in the chat box
      b.onclick = () => {
        const log = $('log');
        log.classList.remove('tab-chat', 'tab-system', 'tab-party', 'tab-whisper');
        this.chatTab = b.dataset.tab ?? 'all';
        if (b.dataset.tab !== 'all') log.classList.add(`tab-${b.dataset.tab}`);
        for (const o of $('log-tabs').querySelectorAll('[data-tab]')) o.classList.toggle('active', o === b);
        log.scrollTop = log.scrollHeight;
      };
    }
    chat.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const text = chat.value.trim();
        // The party tab sends to the party; "/p text" does from any tab. Whispers: "/w Name text"
        // ("/w "Two Words" text" for a name with a space), "/r text" answers the last whisper, and the
        // whisper tab sends plain text to whoever you whispered with last.
        const p = /^\/p\s+/i.exec(text);
        const w = /^\/w\s+(?:"([^"]+)"|(\S+))\s+([\s\S]+)$/i.exec(text);
        const r = /^\/r\s+([\s\S]+)$/i.exec(text);
        const links = this.chatDraft.refs(text);
        if (p) g.backend.chat(text.slice(p[0].length), true, links);
        else if (w) g.backend.whisper((w[1] ?? w[2]).trim(), w[3], links);
        else if (/^\/w(\s|$)/i.test(text)) this.log('กระซิบ: พิมพ์ /w ชื่อ ข้อความ (ชื่อที่มีเว้นวรรคใส่ "…")', '#e6a0ff');
        else if (r || (text && this.chatTab === 'whisper' && !text.startsWith('/'))) {
          const to = r ? this.lastWhisperFrom : this.whisperWith;
          if (to) g.backend.whisper(to, r ? r[1] : text, links);
          else this.log(r ? 'ยังไม่มีใครกระซิบหาคุณ' : 'ยังไม่ได้เลือกคนกระซิบ — พิมพ์ /w ชื่อ ข้อความ', '#e6a0ff');
        } else if (text) g.backend.chat(text, this.chatTab === 'party', links);
        // Sent: the chat stays up to read (not typed in) for a while, then closes (lingerChat via the blur).
        chat.value = '';
        this.chatDraft.clear();
        chat.blur();
      } else if (e.key === 'Escape') this.closeChat(); // Esc = close now
    });
    // Clicked away (into the game): the same wait. Typing in it again stops the wait.
    chat.addEventListener('blur', () => this.lingerChat());
    chat.addEventListener('focus', () => clearTimeout(this.chatLinger));

    const bag = $('bag-grid');
    this.setupDrag(bag, 'bag');
    this.setupDragEnd();
    // Touch: a tap opens the item's detail sheet with buttons, since a phone has no hover or right click.
    bag.addEventListener('click', (e) => {
      if (!isTouchMode() || this.justDragged) return;
      const i = this.cellIndex(e);
      if (i < 0 || !g.player.bag[i]) return;
      e.stopImmediatePropagation();
      this.detail.openDetail({ bag: i });
    }, true);
    bag.addEventListener('click', (e) => {
      if (this.justDragged) return;
      const i = this.cellIndex(e);
      if (i < 0) return;
      const entry = g.player.bag[i];
      // While trading a click offers the item (all of it; Shift+drag onto the trade window offers part of a stack).
      if (g.trade.open) {
        if (entry) g.trade.offer(i);
        return;
      }
      if (isStone(entry)) {
        if (entry.stone === 'return_scroll') g.useReturnScroll();
        else if (isBuffScroll(entry.stone)) g.backend.useBuffScroll(entry.stone);
        else if (entry.stone === 'megaphone') g.megaphone.toggle(true);
        else if (entry.stone === 'mystery_box') {
          g.backend.openBox(i, false);
          playSound('box_open');
        }
        else if (isOrbStone(entry.stone)) g.backend.useOrbItem(i);
        else if (isCardStone(entry.stone)) {
          this.hideTip();
          // At the blacksmith's card fusion a card goes into the next fusion slot instead.
          if (this.forge.fusing) this.forge.forgePlace(entry);
          else openCardView(entry.stone, gameSocketHost(g));
        }
        return;
      }
      // Shift+click on drilled gear: its sockets, with the cards to take out (card plan 4.3).
      if (e.shiftKey && isItem(entry) && socketCount(entry) > 0) {
        this.hideTip();
        this.openSockets(entry);
        return;
      }
      // At the blacksmith a click on gear puts it in the forge's slot instead of wearing it.
      if (this.forge.isOpen && isItem(entry)) {
        this.hideTip();
        this.forge.forgePlace(entry);
        return;
      }
      if (isItem(entry) && this.shop.blocksEquip()) return;
      const block = isItem(entry) ? g.player.equipBlock(entry) : null;
      if (block && isItem(entry)) {
        this.log(`ใส่ ${itemName(entry)} ไม่ได้ — ${block}`, '#ff8a6a');
        return;
      }
      g.backend.equip(i);
      if (isPotion(entry)) this.log(`ปุ่ม ${entry.potion === 'hp' ? 1 : 2} จะใช้${potionName(entry.potion, entry.size)}`, '#9fd8ff');
      this.hideTip();
      this.markInventory();
    });
    bag.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const i = this.cellIndex(e);
      const item = i >= 0 ? g.player.bag[i] : null;
      if (!item) return;
      this.hideTip();
      if (g.trade.open) {
        g.trade.offer(i);
        return;
      }
      if (this.stash.isOpen) {
        g.backend.stashPut(i, -1);
        this.markInventory();
        return;
      }
      if (this.market.isOpen) {
        this.market.bagRightClick(i);
        return;
      }
      const name = `<b style="color:${entryColor(item)}">${entryName(item)}</b>`;
      if (this.shop.isOpen) {
        this.shop.sellFromBag(i);
        return;
      }
      // A mystery box: right click opens the whole stack (owner 2026-11-22).
      if (isStone(item) && item.stone === 'mystery_box') {
        g.backend.openBox(i, true);
        playSound('box_open');
        return;
      }
      const dropAsk = () => this.askDrop(i);
      // Standing at the market broker: offer to list it or search for the same kind (the menu also has "drop").
      if (g.backend.npcDistance('broker') <= NPC_USE_RANGE) {
        this.market.bagMenu(i, e, dropAsk);
        return;
      }
      dropAsk();
    });
    bag.addEventListener('mousemove', (e) => {
      // On touch a tooltip popping up on the first tap makes iOS drop the tap's click.
      if (this.drag?.ghost || isTouchMode()) return;
      const i = this.cellIndex(e);
      const item = i >= 0 ? g.player.bag[i] : null;
      const right = this.stash.isOpen ? 'ฝากเข้าคลัง' : this.market.isOpen ? 'เลือกมาลงขายในตลาด' : this.shop.isOpen ? (isStack(item) ? 'ขายทั้งช่อง' : 'ขาย') : 'ทิ้งไอเทม';
      const split = item && isStack(item) && item.count > 1 ? ' · Shift+ลาก: แบ่งกอง' : '';
      if (g.trade.open && item) {
        const part = isStack(item) && item.count > 1 ? ' · Shift+ลากไปที่หน้าต่างเทรด: เสนอบางส่วน' : '';
        this.showEntryTip(item, e, g.trade.offeredSlots().has(i) ? 'เสนออยู่ — เอาออกที่หน้าต่างเทรด' : `คลิก: เสนอในการเทรด${part}`);
        return;
      }
      if (isPotion(item)) this.showPotionTip(item, e, `คลิกซ้าย: ใช้กับปุ่มด่วน · คลิกขวา: ${right}${split}`);
      else if (isStone(item) && item.stone === 'mystery_box' && !this.stash.isOpen && !this.market.isOpen && !this.shop.isOpen) this.showStoneTip(item, e, `คลิกซ้าย: เปิด 1 กล่อง · คลิกขวา: เปิดทั้งกอง${split}`);
      else if (isStone(item)) this.showStoneTip(item, e, `${item.stone === 'return_scroll' ? `คลิกซ้าย / ปุ่ม ${keyHint('scroll')}: ใช้ · ` : isBuffScroll(item.stone) || item.stone === 'megaphone' || item.stone === 'mystery_box' || isOrbStone(item.stone) ? 'คลิกซ้าย: ใช้ · ' : isCardStone(item.stone) ? 'คลิกซ้าย: ดูการ์ด · ' : ''}คลิกขวา: ${right}${split}`);
      else if (item) {
        const both = item.slot === 'ring' && g.player.equipment.ring && g.player.equipment.ring2;
        const sock = socketCount(item) > 0 ? ' · Shift+คลิก: ดู/ถอดการ์ด' : '';
        if (this.forge.isOpen) this.showTip(item, e, `คลิกซ้าย / ลาก: วางที่ช่างตีเหล็ก · คลิกขวา: ${right}${sock}`);
        else this.showTip(item, e, `คลิกซ้าย: สวมใส่${both ? ' (แทนแหวน 1 · ลากไปช่องแหวน 2 เพื่อแทนวงนั้น)' : ''} · คลิกขวา: ${right}${sock}`);
      }
      else this.hideTip();
    });
    bag.addEventListener('mouseleave', () => this.hideTip());

    // The bag's sort controls and the stash's always show the same choice.
    const sortDir = (desc: boolean) => {
      for (const b of [$('sort-dir'), $('stash-sort-dir')]) {
        b.dataset.desc = desc ? '1' : '0';
        b.textContent = desc ? 'มาก → น้อย' : 'น้อย → มาก';
      }
    };
    $('sort-dir').onclick = () => sortDir($('sort-dir').dataset.desc !== '1');
    $('stash-sort-dir').onclick = () => sortDir($('sort-dir').dataset.desc !== '1');
    const sortKeys = ['sort-key', 'stash-sort-key'].map((id) => $<HTMLSelectElement>(id));
    for (const sel of sortKeys) sel.addEventListener('change', () => sortKeys.forEach((o) => (o.value = sel.value)));
    const lf = $('loot-filter');
    lf.innerHTML = chkRow('เก็บ',
      RARITIES.map((r) => `<label style="color:${RARITY_COLOR[r]}"><input type="checkbox" data-rarity="${r}">${RARITY_LABEL[r]}</label>`).join('')) +
      potToggles();
    lf.addEventListener('change', () => {
      const rarities = RARITIES.filter((r) => lf.querySelector<HTMLInputElement>(`[data-rarity="${r}"]`)!.checked);
      this.sendLootFilter({ rarities, pots: readPots(lf) });
    });
    lf.title = 'ของ/ยาที่ไม่ได้ติ๊กจะไม่ถูกเก็บ (ทั้งตอน Auto และเดินเอง) · หมวดอื่น (รวมทอง) ตั้งในหน้าต่างตั้งค่า Auto';
    // The same potion toggles in the Auto settings window.
    const ap = $('aset-pots');
    ap.innerHTML = potToggles();
    // On the pet tab ("สัตว์เลี้ยงเก็บให้") they are the pet's sizes.
    ap.addEventListener('change', () => (this.autoSet.onPetTab ? this.autoSet.sendPet(readPots(ap)) : this.sendLootFilter({ pots: readPots(ap) })));
    $('sort-go').onclick = () => {
      g.backend.sortBag($<HTMLSelectElement>('sort-key').value as SortKey, $('sort-dir').dataset.desc === '1');
      this.hideTip();
      this.markInventory();
    };

    const eq = $('equip-slots');
    const eqSlot = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('[data-slot]')?.dataset.slot as EquipSlot | undefined;
    // Worn gear can only be dragged to the blacksmith's slot, so dragging starts only while it is open.
    eq.addEventListener('mousedown', (e) => {
      const slot = eqSlot(e);
      if (e.button !== 0 || !this.forge.isOpen || !slot || !g.player.equipment[slot]) return;
      e.preventDefault();
      this.drag = { src: 'equip', i: EQUIP_SLOTS.indexOf(slot), x: e.clientX, y: e.clientY, ghost: null };
    });
    eq.addEventListener('click', (e) => {
      if (!isTouchMode() || this.justDragged) return;
      const slot = eqSlot(e);
      if (!slot || !g.player.equipment[slot]) return;
      e.stopImmediatePropagation();
      this.detail.openDetail({ slot });
    }, true);
    eq.addEventListener('click', (e) => {
      if (this.justDragged) return;
      const slot = eqSlot(e);
      if (!slot) return;
      this.hideTip();
      const worn = g.player.equipment[slot];
      if (e.shiftKey && worn && socketCount(worn) > 0) {
        this.openSockets(worn);
        return;
      }
      if (this.forge.isOpen) {
        const item = g.player.equipment[slot];
        if (item) this.forge.forgePlace(item);
        return;
      }
      if (this.shop.blocksEquip()) return;
      g.backend.unequip(slot);
      this.markInventory();
    });
    eq.addEventListener('mousemove', (e) => {
      if (this.drag?.ghost || isTouchMode()) return;
      const slot = eqSlot(e);
      const item = slot ? g.player.equipment[slot] : undefined;
      const sock = item && socketCount(item) > 0 ? ' · Shift+คลิก: ดู/ถอดการ์ด' : '';
      if (item) this.showTip(item, e, (this.forge.isOpen ? 'คลิก / ลาก: วางที่ช่างตีเหล็ก' : 'คลิก: ถอดเก็บเข้ากระเป๋า') + sock);
      else this.hideTip();
    });
    eq.addEventListener('mouseleave', () => this.hideTip());

    const sg = $('stash-grid');
    this.setupDrag(sg, 'stash');
    sg.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const i = this.stashIndex(e);
      if (i < 0 || !g.player.stash.items[i]) return;
      this.hideTip();
      g.backend.stashTake(i, -1);
      this.markInventory();
    });
    sg.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-buyrow]')) return this.stash.buyStashRow();
      if (!isTouchMode() || this.justDragged) return;
      const i = this.stashIndex(e);
      if (i >= 0 && g.player.stash.items[i]) this.detail.openDetail({ stash: i });
    });
    sg.addEventListener('mousemove', (e) => {
      if (this.drag?.ghost) return;
      const i = this.stashIndex(e);
      const item = i >= 0 ? g.player.stash.items[i] : null;
      const hint = 'คลิกขวา: ย้ายเข้ากระเป๋า · ลากเพื่อย้าย' + (item && isStack(item) && item.count > 1 ? ' · Shift+ลาก: แบ่งกอง' : '');
      if (isPotion(item)) this.showPotionTip(item, e, hint);
      else if (isStone(item)) this.showStoneTip(item, e, hint);
      else if (item) this.showTip(item, e, hint);
      else this.hideTip();
    });
    sg.addEventListener('mouseleave', () => this.hideTip());

    $('confirm-yes').onclick = () => {
      const fn = this.confirmYes;
      this.closeConfirm();
      fn?.();
    };
    $('confirm-no').onclick = () => this.closeConfirm();

    // Amount dialog: the slider and the number box follow each other.
    const range = $<HTMLInputElement>('amount-range');
    const num = $<HTMLInputElement>('amount-num');
    range.oninput = () => {
      num.value = range.value;
      this.renderAmountHint();
    };
    num.oninput = () => {
      const v = Math.floor(Number(num.value));
      if (Number.isFinite(v)) range.value = String(Math.max(1, Math.min(Number(range.max), v)));
      this.renderAmountHint();
    };
    const amountOk = () => {
      const fn = this.amountDone;
      const n = Number(num.value);
      if (!fn) return;
      // Out of range or not a whole number: keep the dialog open.
      if (!Number.isInteger(n) || n < 1 || n > Number(range.max)) {
        num.value = range.value;
        return;
      }
      this.closeAmount();
      fn(n);
    };
    $('amount-ok').onclick = amountOk;
    $('amount-cancel').onclick = () => this.closeAmount();
    for (const el of [range, num]) {
      el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') amountOk();
        else if (e.key === 'Escape') this.closeAmount();
      });
    }

    this.log(`ยินดีต้อนรับสู่ ${g.zone.name} — กด ${keyHint('help')} เพื่อดูวิธีควบคุม`, '#cfe8ff');
    // The chat starts open on entering the game, until the player hides it (owner 2026-12-04, chatFade.openOnEnter).
    const cf = currentBalance().chatFade;
    if (cf.on && cf.openOnEnter && !isTouchMode()) this.openChatIdle();
  }

  /** Shows the open chat without taking the keyboard and without a timer: it stays until ✕ / Esc (or a message sent, then the usual wait). */
  private openChatIdle(): void {
    if (!$('chat').classList.contains('hidden')) return;
    $('chat').classList.remove('hidden');
    const log = $('log');
    log.classList.add('open');
    log.scrollTop = log.scrollHeight;
  }

  private showZoneName(): void {
    const z = this.g.zone;
    $('hud-zone').textContent = `${z.name} · ${z.nameTh}  (Lv.${z.levels[0]}–${z.levels[1]})`;
  }

  /** Last HUD Power badge drawn ("" = hidden), so the per-frame update only touches the page when it changes. */
  private hudPowerWas = '';
  /**
   * The HUD's Power badge under the level (owner 2026-11-30): the player's Power, coloured against this map's recommended
   * Power (a boss room: the boss's, × √keys is shown at the altar only). Towns: plain. Hidden while /admin has Power off.
   */
  private drawHudPower(): void {
    const el = $('hud-power');
    let html = '';
    let title = '';
    if (powerOn()) {
      const have = myPower(this.g.player).total;
      const rec = recShown() ? recommendedFor(this.g.zone.id) : null;
      const c = rec ? powerColor(have, rec.power) : null;
      html = `${POWER_ICON} ${fmtPower(have)}` + (rec ? ` <small>/ ${fmtPower(rec.power)}</small>` : '');
      if (c) html = `<span style="color:${POWER_CSS[c]}">${html}</span>`;
      title = rec ? `Power ของคุณ ${fmtPower(have)} · ${rec.kind === 'boss' ? 'บอสนี้' : 'แมพนี้'}แนะนำ ${fmtPower(rec.power)}` : `Power ของคุณ ${fmtPower(have)}`;
    }
    if (html === this.hudPowerWas) return;
    this.hudPowerWas = html;
    el.classList.toggle('hidden', !html);
    el.innerHTML = html;
    el.title = title;
  }

  /** Called after walking through a portal. */
  onZoneChanged(): void {
    const z = this.g.zone;
    this.showZoneName();
    this.closePanels();
    this.markInventory();
    this.log(`เดินทางสู่ ${z.name} · ${placeLabel(z, this.g.backend.channel)} (Lv.${z.levels[0]}–${z.levels[1]})`, '#9fffd8');
    this.log(z.subtitle, '#b9c9c0');
    // Power (owner 2026-11-30): what this map wants, and a warning when the player is short of it.
    const rec = recShown() ? recommendedFor(z.id) : null;
    if (rec) {
      const have = myPower(this.g.player).total;
      const c = powerColor(have, rec.power);
      this.log(`${POWER_ICON} Power แนะนำ ${fmtPower(rec.power)} · ของคุณ ${fmtPower(have)}` +
        (c === 'green' ? '' : c === 'yellow' ? ' — ต่ำกว่าที่แนะนำเล็กน้อย ระวังตัว' : ' — ต่ำกว่าที่แนะนำมาก อันตราย!'), POWER_CSS[c]);
    }
  }

  /** The bag or stash slot list a drag started from. */
  private dragList(src: 'bag' | 'stash' | 'equip'): readonly (BagEntry | null)[] {
    const p = this.g.player;
    return src === 'bag' ? p.bag : src === 'stash' ? p.stash.items : EQUIP_SLOTS.map((s) => p.equipment[s] ?? null);
  }

  /** Starts dragging items out of the bag grid or the stash grid (bag cells carry data-i, stash cells data-s). */
  private setupDrag(grid: HTMLElement, src: 'bag' | 'stash'): void {
    grid.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const i = src === 'bag' ? this.cellIndex(e) : this.stashIndex(e);
      if (i < 0 || !this.dragList(src)[i]) return;
      e.preventDefault();
      this.drag = { src, i, x: e.clientX, y: e.clientY, ghost: null };
    });
  }

  /**
   * Drag & drop, for both grids:
   * - bag → another bag slot: swap places (the same potion merges up to a full stack)
   * - bag → the potion quick key (1 / 2): that key uses the dragged potion's size
   * - bag → the game world: drop it on the ground right away (no confirm)
   * - bag → the shop: sell · bag → a stash slot or the stash window: store it
   * - stash → another stash slot: swap / merge · stash → a bag slot or the bag window: take it out
   */
  private setupDragEnd(): void {
    const g = this.g;
    window.addEventListener('mousemove', (e) => {
      const d = this.drag;
      if (!d) return;
      if (!d.ghost) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
        const src = d.src === 'bag'
          ? $('bag-grid').querySelector<HTMLElement>(`[data-i="${d.i}"]`)
          : d.src === 'stash'
            ? $('stash-grid').querySelector<HTMLElement>(`[data-s="${d.i}"]`)
            : $('equip-slots').querySelector<HTMLElement>(`[data-slot="${EQUIP_SLOTS[d.i]}"]`);
        if (!src || !this.dragList(d.src)[d.i]) {
          this.drag = null;
          return;
        }
        const ghost = src.cloneNode(true) as HTMLElement;
        ghost.removeAttribute('data-i');
        ghost.removeAttribute('data-s');
        ghost.removeAttribute('data-slot');
        ghost.classList.add('drag-ghost');
        document.body.append(ghost);
        d.ghost = ghost;
        src.classList.add('dragging');
        this.hideTip();
      }
      d.ghost.style.left = `${e.clientX}px`;
      d.ghost.style.top = `${e.clientY}px`;
      this.markDropTarget(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', (e) => {
      const d = this.drag;
      this.drag = null;
      if (!d?.ghost) return;
      d.ghost.remove();
      this.markDropTarget(-1, -1);
      document.querySelector('.cell.dragging')?.classList.remove('dragging');
      this.justDragged = true;
      setTimeout(() => (this.justDragged = false), 0);
      const target = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const cell = target?.closest<HTMLElement>('#bag-grid [data-i]');
      const stashCell = this.stash.isOpen ? target?.closest<HTMLElement>('#stash-grid [data-s]') : null;
      // Gear dropped anywhere on the blacksmith's window goes into its slot (worn gear stays worn).
      const forge = this.forge.isOpen && d.src !== 'stash' ? target?.closest('#forge') : null;
      if (d.src === 'equip') {
        const worn = this.dragList('equip')[d.i];
        if (forge && worn) this.forge.forgePlace(worn);
        return;
      }
      if (forge) {
        const entry = g.player.bag[d.i];
        if (entry) this.forge.forgePlace(entry);
        return;
      }
      // While trading, dropping a bag item on the trade window offers it (Shift: part of a stack).
      if (d.src === 'bag' && g.trade.isTarget(target)) {
        const entry = g.player.bag[d.i];
        if (!entry) return;
        if (e.shiftKey && isStack(entry) && entry.count > 1) {
          const name = `<b style="color:${entryColor(entry)}">${entryName(entry)}</b>`;
          this.askAmount(`เสนอ ${name} กี่${isPotion(entry) ? 'ขวด' : 'ก้อน'}?`, entry.count, entry.count, (n) => g.trade.offer(d.i, n));
        } else g.trade.offer(d.i);
        return;
      }
      // Shift+drag a stack onto an empty slot (or the same stack): ask how many to move.
      if (e.shiftKey && this.splitDrag(d.src, d.i, cell, stashCell)) return;
      if (d.src === 'stash') {
        if (!g.player.stash.items[d.i]) return;
        if (stashCell) {
          const to = Number(stashCell.dataset.s);
          if (to !== d.i) g.backend.stashMove(d.i, to);
        } else if (cell) {
          // Onto a slot of the other bag tab: take it out to wherever it fits in its own tab instead.
          const to = Number(cell.dataset.i);
          const it = g.player.stash.items[d.i]!;
          g.backend.stashTake(d.i, tabAt(g.player.bagSlots, to) === tabOf(it) ? to : -1);
        } else if (target?.closest('#inventory .inv-window')) {
          g.backend.stashTake(d.i, -1);
        }
        this.markInventory();
        return;
      }
      const item = g.player.bag[d.i];
      if (!item) return;
      const socket = target?.closest<HTMLElement>('#equip-slots [data-slot]');
      const quick = target?.closest<HTMLElement>('.skill-hp, .skill-mp');
      const shop = this.shop.isOpen ? target?.closest<HTMLElement>('#shop') : null;
      if (socket) {
        this.equipByDrag(d.i, socket.dataset.slot as EquipSlot);
      } else if (stashCell) {
        // A swap would bring the stash entry back into this bag slot: if it belongs in the other tab, just store.
        const to = Number(stashCell.dataset.s);
        const back = g.player.stash.items[to];
        const swaps = back && !sameStack(item, back) && tabOf(back) !== tabOf(item);
        g.backend.stashPut(d.i, swaps ? -1 : to);
      } else if (this.stash.isOpen && target?.closest('#stash')) {
        g.backend.stashPut(d.i, -1);
      } else if (shop) {
        this.shop.sellFromBag(d.i);
      } else if (cell) {
        const to = Number(cell.dataset.i);
        if (to !== d.i) g.backend.moveInBag(d.i, to);
      } else if (quick) {
        const kind: PotionKind = quick.classList.contains('skill-hp') ? 'hp' : 'mp';
        if (isPotion(item) && item.potion === kind) {
          g.backend.equip(d.i);
          this.log(`ปุ่ม ${keyHint(kind)} จะใช้${potionName(item.potion, item.size)}`, '#9fd8ff');
        } else {
          this.log(`ลากยา HP ไปที่ปุ่ม ${keyHint('hp')} · ยา MP ไปที่ปุ่ม ${keyHint('mp')}`, '#ff8a6a');
        }
      } else if (target === g.renderer.domElement) {
        // Dropping destroys the item for good (owner 2026-11-23): always ask first.
        this.askDrop(d.i);
      }
      this.markInventory();
    });
  }

  /**
   * Shift+drag of a stack (2 or more) onto a bag/stash slot that is empty or holds the same stack with room:
   * opens the amount dialog and moves that many. Returns false (normal drag rules apply) when it doesn't fit that.
   */
  splitDrag(from: 'bag' | 'stash', i: number, cell: HTMLElement | null | undefined, stashCell: HTMLElement | null | undefined): boolean {
    const to: 'bag' | 'stash' | null = stashCell ? 'stash' : cell ? 'bag' : null;
    const j = stashCell ? Number(stashCell.dataset.s) : cell ? Number(cell.dataset.i) : -1;
    if (!to || (from === to && i === j)) return false;
    // Stacks only go in the usable tab.
    if (to === 'bag' && tabAt(this.g.player.bagSlots, j) !== 'use') return false;
    const a = this.dragList(from)[i];
    if (!isStack(a) || a.count < 2) return false;
    const b = this.dragList(to)[j];
    let max = a.count - 1;
    if (b) {
      if (!isStack(b) || !sameStack(a, b)) return false;
      max =Math.min(max, stackLimit(b) - b.count);
    }
    if (max < 1) return false;
    const name = `<b style="color:${entryColor(a)}">${entryName(a)}</b>`;
    this.askAmount(`ย้าย ${name} กี่${isPotion(a) ? 'ขวด' : 'ก้อน'}?`, max, Math.min(max, Math.ceil(a.count / 2)), (n) => {
      if (from === 'bag' && to === 'bag') this.g.backend.splitInBag(i, j, n);
      else this.g.backend.stashSplit(from, i, to, j, n);
      this.markInventory();
    });
    return true;
  }

  /** Highlights whatever the dragged item would land on. Pass (-1, -1) to clear. */
  private markDropTarget(x: number, y: number): void {
    document.querySelector('.drop-target')?.classList.remove('drop-target');
    if (x < 0) return;
    const t = document.elementFromPoint(x, y) as HTMLElement | null;
    if (this.forge.isOpen && this.drag?.src !== 'stash' && t?.closest('#forge')) {
      $('forge-slot').classList.add('drop-target');
      return;
    }
    if (this.drag?.src === 'equip') return;
    let sel = '#bag-grid [data-i], .skill-hp, .skill-mp';
    if (this.drag?.src === 'stash') sel = '#stash-grid [data-s], #bag-grid [data-i], #inventory .inv-window';
    else if (this.stash.isOpen) sel += ', #stash-grid [data-s], #stash';
    else if (this.shop.isOpen) sel += ', #shop';
    const el = t?.closest<HTMLElement>(sel);
    el?.classList.add('drop-target');
  }

  private cellIndex(e: Event): number {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
    return el ? Number(el.dataset.i) : -1;
  }

  private stashIndex(e: Event): number {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-s]');
    return el ? Number(el.dataset.s) : -1;
  }

  // ------------------------------------------------------------ build

  private buildSkillbar(): void {
    const bar = $('skillbar');
    bar.innerHTML = '';
    const add = (kind: SkillSlot | PotionKind, icon: string, key: string) => {
      const el = document.createElement('div');
      el.className = `skill skill-${kind}`;
      el.innerHTML = `<div class="icon">${icon}</div><div class="cd"></div><div class="key">${key}</div><div class="extra"></div>`;
      // The game's own tooltip, not the browser's `title`. Rebuilt on every move so the cooldown stays current.
      el.addEventListener('mouseenter', (e) => this.showSkillTip(kind, key, e));
      el.addEventListener('mousemove', (e) => this.showSkillTip(kind, key, e));
      el.addEventListener('mouseleave', () => {
        this.hideTip();
        this.g.showSkillRange(null);
      });
      bar.append(el);
      this.slotEls.push({ kind, el, cd: el.querySelector('.cd')!, extra: el.querySelector('.extra')! });
    };
    // Basic attack, the three loadout slots (their icons follow the skill worn, see update) and the dash.
    for (const slot of ['basic', 'q', 'e', 'r', 'dash'] as const) {
      const sk = this.g.player.skill(slot);
      add(slot, sk ? skillIcon(sk.id) : '', keyFor(slot));
    }
    add('hp', potionIcon('hp'), keyFor('hp'));
    add('mp', potionIcon('mp'), keyFor('mp'));
  }

  /** Tooltip for a skill-bar button (skill or potion); desktop only. Skills also ring their reach on the ground. */
  /** Tooltip of a skill buff running on us: the skill (rank and numbers when it is one of ours) and the time left. */
  private showBuffTip(id: string, e: MouseEvent): void {
    if (isTouchMode()) return;
    const p = this.g.player;
    const tip = $('tooltip');
    const sk = LEARNABLE_SKILLS.find((x) => x.sk.id === id)?.sk;
    const buff = p.shownBuffs.find((b) => b.id === id);
    if (!sk || !buff) {
      this.hideTip();
      return;
    }
    const left = Math.max(0, buff.left - (performance.now() / 1000 - p.shownBuffsAt));
    // A party member's buff: its numbers depend on their rank, which we don't know, so only its description.
    const rank = p.skillRank(sk);
    const lines = rank > 0 ? skillParamLines(sk, rank).map((l) => `<div><span class="tt-val">${l}</span></div>`).join('') : '';
    tip.innerHTML =
      `<div class="tt-name">${sk.name} (${sk.nameTh})</div>` +
      `<div class="tt-sub">บัพที่ได้รับ${rank > 0 ? ` · แรงก์ ${rank}` : ''}</div>` +
      `<div class="tt-stats"><div>${sk.desc}</div>${lines}</div>` +
      `<div class="tt-hint">เหลือ ${left.toFixed(1)} วิ (จาก ${buff.total.toFixed(1)} วิ)</div>`;
    this.placeTip(tip, e);
  }

  private showSkillTip(kind: SkillSlot | PotionKind, key: string, e: MouseEvent): void {
    if (isTouchMode()) return;
    const p = this.g.player;
    const tip = $('tooltip');
    if (kind === 'hp' || kind === 'mp') {
      const size = p.potionToUse(kind) ?? p.potSel[kind];
      tip.innerHTML =
        `<div class="tt-name" style="color:${POTION_COLOR[kind]}">${potionName(kind, size)}</div>` +
        `<div class="tt-sub">ยา · ปุ่ม ${key}</div>` +
        `<div class="tt-stats"><div>ฟื้น <span class="tt-val">${p.potionHealLabel(kind, size)} ${kind.toUpperCase()}</span></div></div>` +
        `<div class="tt-hint">คลิกยาในกระเป๋าเพื่อเลือกขนาด</div>`;
      this.placeTip(tip, e);
      return;
    }
    const sk = p.skill(kind);
    if (!sk) {
      tip.innerHTML = `<div class="tt-name">ช่อง ${key} ว่าง</div><div class="tt-hint">กด ${keyHint('skills')} เปิดหน้าต่างสกิลเพื่อเรียนและใส่สกิล</div>`;
      this.placeTip(tip, e);
      return;
    }
    const reach = skillReach(sk);
    const stacks = p.chargeMax(sk);
    const held = p.chargesOf(sk);
    const remain = stacks ? (held < stacks ? p.cd[sk.id] ?? 0 : 0) : p.cd[sk.id] ?? 0;
    const rank = p.skillRank(sk);
    const full = p.skillCooldown(sk);
    const stats = [
      sk.kind === 'normal' || sk.kind === 'ult' ? `<div>แรงก์ <span class="tt-val">${rank}</span>${sk.dmg > 0 ? ` · ดาเมจ <span class="tt-val">${Math.round(rankedDmg(sk, rank) * 100)}% ATK</span>` : ''}</div>` : '',
      // The basic attack's damage and speed (tuned on /admin, owner 2026-11-20).
      sk.kind === 'basic' ? `<div>ดาเมจ <span class="tt-val">${Math.round(rankedDmg(sk, 1) * 100)}% ATK</span> · <span class="tt-val">${Math.round(p.attackRate * 100) / 100} ครั้ง/วิ</span></div>` : '',
      sk.mp ? `<div>MP <span class="tt-val">${p.skillMp(sk)}</span></div>` : '',
      full ? `<div>คูลดาวน์ <span class="tt-val">${full} วิ${stacks ? (sk.kind === 'dash' ? ' ต่อ 1 ครั้ง' : ' ต่อ 1 อัน') : ''}</span></div>` : '',
      stacks ? `<div>เก็บได้ <span class="tt-val">${held} / ${stacks} ${sk.kind === 'dash' ? 'ครั้ง' : 'อัน'}</span></div>` : '',
      // The mage's class passive Warp turns the dash into a vanish-and-appear (classPassives.ts).
      sk.kind === 'dash' && p.warpOn() ? `<div><span class="tt-val">${CLASS_PASSIVES.mage!.nameTh}: หายตัวไปโผล่ปลายทางทันที</span></div>` : '',
      // The sword's class passive Dash Slash: the dash slashes what it passes.
      sk.kind === 'dash' && p.slashOn() ? `<div><span class="tt-val">${CLASS_PASSIVES.sword!.nameTh}: ฟันมอนที่พุ่งผ่าน ${Math.round(currentBalance().skills.classPassive.slash.dmg * 100)}% ATK + ช้าลง</span></div>` : '',
      ...skillParamLines(sk, Math.max(1, rank)).map((l) => `<div><span class="tt-val">${l}</span></div>`),
      reach ? `<div><span class="tt-val">${reachText(reach)}</span></div>` : '',
    ].join('');
    tip.innerHTML =
      `<div class="tt-name">${sk.name} (${sk.nameTh})</div>` +
      `<div class="tt-sub">ปุ่ม ${key}</div>` +
      `<div class="tt-stats"><div>${elementBadge(sk.id)}${sk.desc}</div>${stats}</div>` +
      (remain > 0 ? `<div class="tt-hint">คูลดาวน์เหลือ ${remain.toFixed(1)} วิ</div>` : '');
    this.placeTip(tip, e);
    this.g.showSkillRange(reach ? reachRadius(reach) : null);
  }

  // ------------------------------------------------------------ per-frame

  update(dt: number): void {
    const p = this.g.player;
    // Return-scroll cast bar, filling up over RETURN_CAST seconds.
    // The same bar while opening a treasure chest (docs/systems/chests-shrines.md).
    const cast = $('cast-bar');
    const chest = p.chestT > 0 && p.chestTotal > 0;
    cast.classList.toggle('hidden', !(p.castT > 0) && !chest);
    if (p.castT > 0 || chest) (cast.firstElementChild as HTMLElement).style.width = `${(chest ? 1 - p.chestT / p.chestTotal : 1 - p.castT / RETURN_CAST) * 100}%`;
    const castText = cast.querySelector('span');
    const castLine = chest ? 'กำลังเปิดหีบสมบัติ…' : 'กำลังวาร์ปกลับเมือง…';
    if (castText && castText.dataset.line !== castLine) {
      castText.dataset.line = castLine;
      castText.textContent = t(castLine);
    }
    this.drawBuffs(p.buffs, p.shrineBuffs);
    if (p.level !== this.drawnLevel) {
      this.drawnLevel = p.level;
      this.markInventory();
    }
    const need = expToNext(p.level);
    const hpShare = `${(Math.max(0, p.hp) / p.maxHp) * 100}%`;
    const mpShare = `${(p.mp / p.stats.maxMp) * 100}%`;
    const hpText = `${Math.ceil(Math.max(0, p.hp))} / ${Math.round(p.maxHp)}`;
    const mpText = `${Math.floor(p.mp)} / ${Math.round(p.stats.maxMp)}`;
    $('hp-fill').style.width = hpShare;
    // What is left of a skill's shield, in blue next to the HP (shown only while there is one).
    const shield = Math.ceil(p.shield);
    $('hp-text').textContent = shield > 0 ? `${hpText}  · โล่ ${shield}` : hpText;
    const orbShield = $('orb-hp-shield');
    orbShield.classList.toggle('hidden', shield <= 0);
    if (shield > 0) orbShield.textContent = `โล่ ${shield}`;
    $('mp-fill').style.width = mpShare;
    $('mp-text').textContent = mpText;
    $('hud').classList.toggle('orbs-near', currentBalance().fxLayer.orbsNearBar); // /admin can flip it live
    $('orb-hp-fill').style.height = hpShare;
    $('orb-hp-text').textContent = hpText;
    $('orb-mp-fill').style.height = mpShare;
    $('orb-mp-text').textContent = mpText;
    const maxed = currentBalance().expNum && p.level >= MAX_LEVEL;
    $('exp-fill').style.width = `${maxed ? 100 : Math.min(1, p.exp / need) * 100}%`; // /admin can lower the EXP needed below what is held
    // At the cap "MAX" wins over the Lv 80 gate: there is no level left for the boss to unlock.
    const gate = maxed ? null : blockingGate(p.level, p.bossKills);
    this.expText.show(gate ? [`EXP เต็ม — ต้องลงบอส ${gate.nameTh}`] : expLabels(p.level, p.exp, need));
    $('expbar').title = gate ? `ต้องลงบอส ${gate.nameTh} ก่อนถึงจะเลเวลเกิน ${gate.level} ได้ (EXP ที่เกินจะหายไป)` : '';
    $('hud-level').textContent = `Lv.${p.level} ${p.cls.name}`;
    this.drawHudPower();
    $('hud-gold').textContent = `${p.gold.toLocaleString()} G`;
    if (this.g.backend.online) {
      $('hud-online').textContent = `🌐 ในแมพนี้ ${this.g.backend.hereCount} คน${isTouchMode() ? '' : ` · กด ${keyHint('chat')} เพื่อแชท`}`;
      // The whole server's count: the server sends it to owner and GM only.
      const all = this.g.backend.onlineCount;
      $('hud-online-all').classList.toggle('hidden', all === null);
      if (all !== null) $('hud-online-all').textContent = `🛡 ออนไลน์ทั้งหมด ${all} คน${this.g.backend.onlineNote ? ` · ${this.g.backend.onlineNote}` : ''}`;
    }
    this.showPing(this.g.backend.ping);

    for (const s of this.slotEls) {
      if (s.kind === 'hp' || s.kind === 'mp') {
        const size = p.potionToUse(s.kind) ?? p.potSel[s.kind];
        const count = p.potionCount(s.kind, size);
        s.extra.textContent = `${POTION_SIZE_LABEL[size]} ${count}`;
        const img = s.el.querySelector<HTMLImageElement>('.icon img');
        const src = imgUrl(`assets/sprites/icons/potion_${s.kind}_${size}.png`);
        if (img && img.getAttribute('src') !== src) img.setAttribute('src', src);
        s.el.title = `${potionName(s.kind, size)} — ฟื้น ${p.potionHealLabel(s.kind, size)} ${s.kind.toUpperCase()}\nคลิกยาในกระเป๋าเพื่อเลือกขนาด`;
        s.cd.style.height = `${(Math.max(0, p.potCd) / POTION_CD) * 100}%`;
        s.el.classList.toggle('empty', count <= 0);
        continue;
      }
      const sk = p.skill(s.kind);
      // The skill worn on Q/E/R can change (skill window): swap the icon, empty slots show none.
      if (s.el.dataset.sk !== (sk?.id ?? '')) {
        s.el.dataset.sk = sk?.id ?? '';
        s.el.querySelector('.icon')!.innerHTML = sk ? skillIcon(sk.id) : '';
        s.el.classList.toggle('empty', !sk);
      }
      if (!sk) {
        s.cd.style.height = '0%';
        s.extra.textContent = '';
        continue;
      }
      const full = p.skillCooldown(sk);
      const stacks = p.chargeMax(sk);
      const held = p.chargesOf(sk);
      // A charge skill shows the charges left on the icon and the wheel of the one coming back.
      const remain = stacks ? (held < stacks ? p.cd[sk.id] ?? 0 : 0) : p.cd[sk.id] ?? 0;
      s.cd.style.height = full ? `${(remain / full) * 100}%` : '0%';
      s.extra.textContent = stacks ? `×${held}${held === 0 && remain > 0 ? ` ${remain.toFixed(1)}` : ''}` : remain > 0 ? remain.toFixed(1) : '';
      s.el.classList.toggle('nomp', p.mp < p.skillMp(sk));
    }

    const auto = $('btn-auto');
    auto.classList.toggle('active', this.g.autoPlay);
    auto.textContent = this.g.autoPlay ? 'AUTO: ON (F)' : 'AUTO: OFF (F)';

    const boss = this.g.monsters.find((m) => m.shownAsBoss && m.alive && (m.isHostile || m.def.move === 'double' || Math.hypot(m.x - p.x, m.z - p.z) < 16));
    const bb = $('boss-bar');
    bb.classList.toggle('hidden', !boss);
    if (boss) {
      $('boss-name').textContent = `Lv.${boss.level} ${boss.def.name}${boss.enraged ? ' — ENRAGED' : ''}`;
      $('boss-fill').style.width = `${(boss.hp / boss.maxHp) * 100}%`;
    }

    if (this.shop.isOpen) {
      if (this.g.npcDistance('merchant') > NPC_USE_RANGE || !p.alive) this.shop.closeShop();
      else this.shop.renderShopMoney();
    }
    if (this.forge.isOpen && (this.g.npcDistance('blacksmith') > NPC_USE_RANGE || !p.alive)) this.forge.closeForge();
    this.market.update();
    if (this.stash.isOpen) {
      if (this.g.npcDistance('keeper') > NPC_USE_RANGE || !p.alive) this.stash.closeStash();
      else this.stash.renderStashMoney();
    }

    this.mmT -= dt;
    if (this.mmT <= 0) {
      this.mmT = 0.1;
      syncRestyle();
      this.drawMinimap();
      this.map.redraw();
    }
    // The slot purchase buttons follow /admin at once (a balance update doesn't touch the bag itself).
    const expand = currentBalance().bagExpand;
    if (expand !== this.bagExpandSeen) {
      this.bagExpandSeen = expand;
      this.invDirty = true;
    }
    if ((this.bagOpen || this.stash.isOpen) && this.invDirty) this.renderInventory();
    if (this.bagOpen) this.fashion.update(this.shop.isOpen || this.stash.isOpen || this.forge.isOpen || this.market.isOpen || this.g.trade.open);
  }

  /** HP and MP as orbs in the bottom corners, or long bars at the top. The player picks; each browser remembers it. */
  private shownPing: number | null | undefined;

  /** "● 85 ms" under the minimap, coloured by how slow the connection is; "—" when disconnected. */
  private showPing(ms: number | null): void {
    if (ms === this.shownPing) return;
    this.shownPing = ms;
    // A pong overdue for 10 s or more: the connection has stalled, shown in whole seconds.
    $('hud-ping-ms').textContent = ms === null ? '—' : ms >= 10_000 ? `${Math.floor(ms / 1000)} s` : `${ms} ms`;
    const cls = ms === null ? 'ping-none' : ms < PING_GOOD_MS ? 'ping-good' : ms < PING_OK_MS ? 'ping-ok' : 'ping-bad';
    $('hud-ping').className = cls;
  }

  /** The player's HP/MP choice (orbs or bars). Touch play shows the bars whatever it is (owner 2026-11-11). */
  private hudStyle: HudStyle = 'orbs';

  private applyHudStyle(): void {
    const shown = isTouchMode() ? 'bars' : this.hudStyle;
    const hud = $('hud');
    hud.classList.toggle('hud-orbs', shown === 'orbs');
    hud.classList.toggle('hud-bars', shown === 'bars');
    hud.classList.toggle('orbs-near', currentBalance().fxLayer.orbsNearBar);
    $('btn-hud-style').textContent = this.hudStyle === 'orbs' ? 'HP/MP: ลูกแก้ว' : 'HP/MP: แถบ';
  }

  /** HP/MP as the player picked it (เมนู → ตั้งค่า → ทั่วไป); touch screens always show the bars. */
  get hpStyle(): HudStyle {
    return this.hudStyle;
  }

  setHudStyle(style: HudStyle): void {
    this.hudStyle = style;
    this.applyHudStyle();
    try {
      localStorage.setItem(HUD_STYLE_KEY, style);
    } catch {
      // Blocked storage only means the choice isn't remembered.
    }
  }

  private drawMinimap(): void {
    const ctx = this.mm;
    const W = MINIMAP_SIZE;
    const c = W / 2;
    const g = this.g;
    const p = g.player;
    const sc = MINIMAP_ZOOMS[this.mmZoom];
    const S = Math.SQRT1_2;
    const zoom = ctx.canvas.width / W;
    ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, c - 3, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = SPACE_COLOUR;
    ctx.fillRect(0, 0, W, W);
    // The zone's map picture, slid so the player sits in the middle.
    const world = g.world;
    const f = sc / world.mapScale;
    const [ix, iy] = world.mapAt(p.x, p.z);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(world.mapImage, c - ix * f, c - iy * f, world.mapImage.width * f, world.mapImage.height * f);
    const toMM = (x: number, z: number): [number, number] => {
      const dx = x - p.x;
      const dz = z - p.z;
      return [c + (dx - dz) * S * sc, c + (dx + dz) * S * sc];
    };
    const dot = (x: number, z: number, r: number, col: string) => {
      const [mx, my] = toMM(x, z);
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.stroke();
    };
    const icon = (name: MapIcon, x: number, z: number, size: number) => drawMapIcon(ctx, name, ...toMM(x, z), size);
    for (const l of g.loots) if (l.kind.type === 'item') dot(l.x, l.z, 2.4, RARITY_COLOR[l.kind.item.rarity]);
    let boss: { x: number; z: number } | null = null;
    for (const m of g.monsters) {
      if (!m.alive) continue;
      if (m.shownAsBoss) boss = m;
      else if (m.isHostile) icon('fight', m.x, m.z, 12);
      else dot(m.x, m.z, 2.4, '#f2a640');
    }
    if (boss) icon('boss', boss.x, boss.z, 20);
    for (const pt of g.backend.zone.portals) icon('portal', pt.x, pt.z, 18);
    for (const r of g.backend.terrain.restSpots) icon('camp', r.x, r.z, 14);
    const wg = g.backend.terrain.warpGate;
    if (wg) icon('portal', wg.x, wg.z, 18);
    for (const n of g.shownNpcs) icon(NPC_MAP_ICON[n.id], n.x, n.z, 15);
    for (const o of g.backend.players) {
      if (o !== p && !g.party.memberOf(o)) drawMapIcon(ctx, 'ally', ...toMM(o.x, o.z), 16, facingAngle(o.faceX, o.faceZ));
    }
    // Party members on this map, even far away (the snapshot carries them all): a green ring, kept on the edge when out of range.
    for (const m of g.party.mapMates()) {
      let [mx, my] = toMM(m.x, m.z);
      const d = Math.hypot(mx - c, my - c);
      const edge = c - 9;
      if (d > edge) {
        mx = c + ((mx - c) / d) * edge;
        my = c + ((my - c) / d) * edge;
      }
      partyDot(ctx, mx, my, 5);
    }
    // Where a map click is sending the player: the rest of the route and its end.
    const route = g.mapRoute;
    const rim = c - 3;
    if (route.length) {
      ctx.beginPath();
      ctx.moveTo(c, c);
      for (const pt of route) ctx.lineTo(...toMM(pt.x, pt.z));
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 243, 192, 0.9)';
      ctx.stroke();
      ctx.setLineDash([]);
      const end = route[route.length - 1];
      const [ex, ey] = toMM(end.x, end.z);
      if (Math.hypot(ex - c, ey - c) <= rim - 8) drawMapIcon(ctx, 'flag', ex, ey, 18);
      else drawEdgeMarker(ctx, c, rim, ex, ey, (x, y, s) => drawMapIcon(ctx, 'flag', x, y, s));
    }
    const pin = this.map.myPin();
    if (pin) {
      const [px, py] = toMM(pin.x, pin.z);
      if (Math.hypot(px - c, py - c) <= rim - 8) drawPin(ctx, px, py, 20);
      else drawEdgeMarker(ctx, c, rim, px, py, (x, y, s) => drawPin(ctx, x, y + s * 0.4, s * 1.1));
    }
    // Town NPCs and gates beyond the minimap's reach: a small icon on the rim, pointing their way.
    for (const pt of g.backend.zone.portals) drawEdgeMarker(ctx, c, rim, ...toMM(pt.x, pt.z), (x, y, s) => drawMapIcon(ctx, 'portal', x, y, s));
    for (const n of g.shownNpcs) drawEdgeMarker(ctx, c, rim, ...toMM(n.x, n.z), (x, y, s) => drawMapIcon(ctx, NPC_MAP_ICON[n.id], x, y, s));
    drawMapIcon(ctx, 'player', c, c, 22, facingAngle(p.faceX, p.faceZ));
    ctx.restore();
    // A two-tone gold rim.
    for (const [width, colour] of [[6, '#2a1d0c'], [4, '#c9a85a'], [1, '#f6e3a1']] as const) {
      ctx.lineWidth = width;
      ctx.strokeStyle = colour;
      ctx.beginPath();
      ctx.arc(c, c, c - 3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // ------------------------------------------------------------ inventory

  markInventory(): void {
    this.invDirty = true;
    if (this.forge.isOpen) this.forge.renderForge();
  }

  toggleBag(force?: boolean): void {
    this.bagOpen = force ?? !this.bagOpen;
    $('inventory').classList.toggle('hidden', !this.bagOpen);
    if (this.bagOpen) this.aio.sync();
    if (!this.bagOpen) {
      this.hideTip();
      this.detail.closeDetail();
      this.fashion.reset();
    }
    this.invDirty = true;
  }

  toggleHelp(force?: boolean): void {
    $('help').classList.toggle('hidden', !(force ?? $('help').classList.contains('hidden')));
  }

  /** Change part of the loot filter, keeping the rest. */
  private sendLootFilter(change: Partial<LootFilter>): void {
    const cur = this.g.player.lootFilter;
    const pots = change.pots ?? lootPots(cur);
    this.g.backend.setLootFilter({
      rarities: change.rarities ?? [...cur.rarities],
      potions: pots.hp.length + pots.mp.length > 0,
      pots,
      pick: change.pick ?? cur.pick,
    });
    syncPots($('loot-filter'), this.g.player.lootFilter);
    // The Auto window shows the same potion and rarity ticks (or the pet's, on its pet tab).
    this.autoSet.fillPickup();
  }

  private setMinimapZoom(i: number): void {
    this.mmZoom = Math.max(0, Math.min(MINIMAP_ZOOMS.length - 1, i));
    this.syncMinimapZoom();
    try {
      localStorage.setItem(MINIMAP_ZOOM_KEY, String(this.mmZoom));
    } catch {
      // Blocked storage only means the zoom isn't remembered.
    }
  }

  private syncMinimapZoom(): void {
    $<HTMLButtonElement>('mm-plus').disabled = this.mmZoom >= MINIMAP_ZOOMS.length - 1;
    $<HTMLButtonElement>('mm-minus').disabled = this.mmZoom <= 0;
  }

  // ------------------------------------------------------------ full map (ui/mapWindow.ts)

  toggleMap(force?: boolean): void {
    this.map.toggleMap(force);
  }

  // ------------------------------------------------------------ auto settings (ui/autoSettings.ts)

  toggleAutoSettings(force?: boolean): void {
    this.autoSet.toggleAutoSettings(force);
  }

  /** The range being typed while the settings window is open (clamped), else null. */
  autoRangePreview(): number | null {
    return this.autoSet.autoRangePreview();
  }

  /** Anything Esc would close: a window, the chat box or an NPC conversation (the system menu aside). */
  anyPanelOpen(): boolean {
    if (this.dialogOpen || !$('chat').classList.contains('hidden')) return true;
    return !!document.querySelector('#hud .panel:not(.hidden):not(#sys-menu)');
  }

  /** The amount dialog or a confirm box is up (Esc closes that first). */
  hasOverlay(): boolean {
    return !!this.amountDone || !!this.confirmYes;
  }

  closePanels(): void {
    if (this.amountDone) return this.closeAmount();
    if (this.confirmYes) return this.closeConfirm();
    // A prompt inside the merchant's shop in the talk window: Esc closes just that.
    if (this.g.npcDialog.dismissPrompt()) return;
    if (this.detail.isOpen) return this.detail.closeDetail();
    if (this.linkPop.isOpen) return this.linkPop.close();
    this.closeChat();
    this.toggleAutoSettings(false);
    this.toggleMap(false);
    this.toggleBag(false);
    this.toggleHelp(false);
    this.g.skillWin.toggle(false);
    this.shop.closeShop();
    this.stash.closeStash();
    this.forge.closeForge();
    this.market.close();
    this.g.party.toggle(false);
    this.g.trade.toggleFind(false);
    this.g.mailUI.toggle(false);
    this.g.report.toggle(false);
    this.g.megaphone.toggle(false);
    this.g.daily.toggle(false);
    this.g.dailyQuests.toggle(false);
    this.g.news.toggle(false);
    this.g.leaderboard.toggle(false);
    this.g.friends.toggle(false);
    this.g.cosmetics.toggle(false);
    this.g.quests.toggle(false);
    this.g.cashShop.toggle(false);
    this.g.channels.toggle(false);
    this.g.rooms.toggle(false);
    this.g.rooms.hideLobby();
    if (this.dialogOpen) this.closeDialog();
    this.g.tutorial.close();
    this.g.npcDialog.close();
    this.g.tutorial.closeReward();
  }

  talkTo(id: NpcId): void {
    // The talk window (owner 2026-11-26, npcDialog.ts); off on /admin = straight to the NPC's own window as before.
    if (currentBalance().npcTalk.on) return this.g.npcDialog.show(id);
    // A tutorial step to take or hand in here: talk about it first (that window has a button on to the NPC's own).
    if (id !== 'seeker' && id !== 'navigator' && this.g.tutorial.wants(id)) return this.g.tutorial.show(id);
    this.openNpcWindow(id);
  }

  /** The NPC's own window (shop, stash, forge, market…), skipping the tutorial talk. */
  openNpcWindow(id: NpcId): void {
    // His key quests; his story is a button in that window.
    if (id === 'seeker') this.g.quests.toggle(true);
    else if (id === 'merchant') this.openShop();
    else if (id === 'keeper') {
      // The server refuses guests' stash actions too; this just says why up front.
      if (this.g.backend.guest) this.log('Guest ใช้คลังเก็บของไม่ได้ — สมัครสมาชิกเพื่อใช้คลัง (ตัวละครนี้จะย้ายไปอยู่ในบัญชีใหม่)', '#ffcf6a');
      else this.openStash();
    }
    else if (id === 'broker') this.openMarket();
    else if (id === 'stylist') this.g.cosmetics.toggle(true, 'shop');
    else if (id === 'crystal') this.g.cashShop.toggle(true);
    else this.openForge();
  }

  // ------------------------------------------------------------ confirm

  confirm(html: string, yesLabel: string, onYes: () => void): void {
    $('confirm-text').innerHTML = html;
    $('confirm-yes').textContent = yesLabel;
    this.confirmYes = onYes;
    $('confirm').classList.remove('hidden');
  }

  closeConfirm(): void {
    this.confirmYes = null;
    $('confirm').classList.add('hidden');
  }

  /**
   * Asks "how many?" (1 to `max`, starting at `initial`) with a slider and a number box; `onOk` gets the whole number.
   * `hint` = a line under the question that follows the amount (e.g. the total to pay).
   */
  askAmount(html: string, max: number, initial: number, onOk: (n: number) => void, hint?: (n: number) => string): void {
    this.amountHtml = html;
    this.amountHint = hint ?? null;
    for (const id of ['amount-range', 'amount-num']) {
      const el = $<HTMLInputElement>(id);
      el.max = String(max);
      el.value = String(Math.max(1, Math.min(max, initial)));
    }
    this.renderAmountHint();
    this.amountDone = onOk;
    $('amount').classList.remove('hidden');
    $<HTMLInputElement>('amount-num').focus();
  }

  private renderAmountHint(): void {
    const n = Number($<HTMLInputElement>('amount-range').value);
    $('amount-text').innerHTML = this.amountHtml + (this.amountHint ? `<br><small>${this.amountHint(n)}</small>` : '');
  }

  private closeAmount(): void {
    this.amountDone = null;
    $('amount').classList.add('hidden');
  }

  // ------------------------------------------------------------ NPC windows (ui/shop.ts, ui/stash.ts, ui/forge.ts)

  /** Market broker: the window lives in market.ts. Guests may look but not trade (the server refuses it too). */
  private openMarket(inTalk = false): void {
    this.shop.closeShop();
    this.forge.closeForge();
    this.stash.closeStash();
    this.market.open(inTalk);
  }

  /** The market inside the NPC talk window (npcMarketPane.ts): no bag window beside it. */
  openMarketInTalk(): void {
    this.toggleBag(false);
    this.openMarket(true);
  }

  /** The market window (the talk window's broker pane drives it). */
  get marketWin(): MarketWindow {
    return this.market;
  }

  /** Something of yours sold or expired at the market: a banner, a chat line and the trade sound. */
  marketNote(text: string, sub?: string): void {
    this.banner(text, sub, '#f2c230');
    this.log(sub ? `${text} — ${sub}` : text, '#f2c230');
    playSound('trade');
  }

  private openShop(inTalk = false): void {
    this.market.close();
    this.forge.closeForge();
    this.stash.closeStash();
    this.shop.openShop(inTalk);
  }

  /** The merchant's shop inside the NPC talk window (npcShopPane.ts): marks the shop open without its old window. */
  openShopInTalk(): void {
    this.toggleBag(false);
    this.openShop(true);
  }

  /** Whether the merchant's shop counts as open (the HUD closes it when the player walks away or dies). */
  get shopOpen(): boolean {
    return this.shop.isOpen;
  }

  closeShop(): void {
    this.shop.closeShop();
  }

  private openStash(inTalk = false): void {
    this.shop.closeShop();
    this.forge.closeForge();
    this.market.close();
    this.stash.openStash(inTalk);
  }

  /** The stash inside the NPC talk window (npcStashPane.ts): no bag window beside it. */
  openStashInTalk(): void {
    this.toggleBag(false);
    this.openStash(true);
  }

  /** The stash window (the talk window's keeper pane drives it). */
  get stashWin(): StashWindow {
    return this.stash;
  }

  private openForge(inTalk = false): void {
    this.shop.closeShop();
    this.stash.closeStash();
    this.market.close();
    this.forge.openForge(inTalk);
  }

  /** The blacksmith's window inside the NPC talk window (npcForgePane.ts): no bag window beside it. */
  openForgeInTalk(): void {
    this.toggleBag(false);
    this.openForge(true);
  }

  /** The blacksmith window (the talk window's blacksmith pane drives it). */
  get forgeWin(): ForgeWindow {
    return this.forge;
  }

  /** True while the blacksmith window is open (Game skips your own overhead enhance text then: the window shows it). */
  get forgeShown(): boolean {
    return this.forge.forgeShown;
  }

  // ------------------------------------------------------------ bag

  itemCell(item: BagEntry | null | undefined, attrs: string, placeholder = '', selected = false): string {
    if (!item) return `<div class="cell empty" ${attrs}>${placeholder}</div>`;
    if (isPotion(item)) {
      // The outline marks the size the quick key uses.
      const quick = this.g.player.potSel[item.potion] === item.size;
      return `<div class="cell pot${quick ? ' quick' : ''}" ${attrs} style="--rc:${POTION_COLOR[item.potion]}">${potionIcon(item.potion, item.size)}` +
        `<span class="psize">${POTION_SIZE_LABEL[item.size]}</span><span class="ilv">×${item.count}</span></div>`;
    }
    if (isStone(item)) {
      return `<div class="cell pot stone" ${attrs} style="--rc:${STONE_COLOR[item.stone]}">${stoneIcon(item.stone)}` +
        `<span class="ilv">×${item.count}</span></div>`;
    }
    const icon = itemIcon(item);
    const plus = plusOf(item) ? `<span class="iplus">+${plusOf(item)}</span>` : '';
    const locked = this.g.player.canEquip(item) ? '' : ' locked';
    // No socket marks on the icon (owner 2026-11-26): sockets show only in the tooltip when pointing at the item.
    return `<div class="cell r-${item.rarity}${selected ? ' sel' : ''}${locked}" ${attrs} style="--rc:${RARITY_COLOR[item.rarity]}">${icon}${plus}<span class="ilv">Lv.${item.level}</span></div>`;
  }

  private renderInventory(): void {
    this.invDirty = false;
    const p = this.g.player;
    const emptyLook = (s: EquipSlot): string => TEXT_SOCKETS.includes(s)
      ? `<span class="ph-label">${EQUIP_SLOT_LABEL[s]}</span>`
      : `<span class="ph">${emptySlotIcon(s, p.cls.id)}</span>`;
    $('equip-slots').innerHTML = EQUIP_SLOTS.map((s) =>
      `<div class="eq-row eq-${s}" title="${EQUIP_SLOT_LABEL[s]}">${this.itemCell(p.equipment[s], `data-slot="${s}"`, emptyLook(s))}</div>`,
    ).join('');
    const picked = this.market.picked;
    // Things on offer in an open trade stay in the bag but are marked (and the server refuses to move them).
    const offered = this.g.trade.offeredSlots();
    // Only the tab picked above the slots (กระเป๋า / ประเภทใช้งาน), BAG_PAGE slots a page; `data-i` stays the
    // slot's place in the whole bag, so dragging, trading, the market and chat links work as before.
    const tab = this.fashion.bagTab;
    const [ta, tb] = tabRange(p.bagSlots, tab);
    const pages = Math.max(1, Math.ceil((tb - ta) / BAG_PAGE));
    this.bagPage = Math.min(this.bagPage, pages - 1);
    const from = ta + this.bagPage * BAG_PAGE;
    $('bag-grid').innerHTML = p.bag.slice(from, Math.min(tb, from + BAG_PAGE)).map((it, k) => {
      const i = from + k;
      const cell = this.itemCell(it, `data-i="${i}"`, '', i === picked);
      return offered.has(i) ? cell.replace('class="cell ', 'class="cell trade-offered ') : cell;
    }).join('');
    this.renderBagMore(tab, pages);
    const fmt = (k: StatKey, v: number) =>
      k === 'hpRegen' || k === 'mpRegen' || k === 'cdr' || k === 'buffDur' || k === 'armorPen' || k === 'dotRate' ? v.toFixed(1) : String(Math.round(v));
    // Move speed from items past the cap (owner 2026-11-26): "50 (เต็มเพดาน, ของ 190)".
    const moveRaw = itemMoveSpeed(p.equipment, p.cls.id);
    const moveNote = moveRaw > cappedItemMove(moveRaw)
      ? ` <span class="stat-cap">${t('(เต็มเพดาน, ของ {0})', [Math.round(moveRaw)])}</span>` : '';
    $('stat-list').innerHTML = charPowerHtml(p) + STAT_KEYS.map((k) => {
      // A buff on now: its share in green after the number (owner 2026-11-28).
      const add = p.buffBonus[k] ?? 0;
      const shown = fmt(k, add);
      const buff = add && shown !== '0' && shown !== '0.0' ? ` <span class="stat-buff">(${add > 0 ? '+' : ''}${shown})</span>` : '';
      return `<div class="stat"><span>${STAT_LABEL[k]}</span><b${buff ? ' class="buffed"' : ''}>${fmt(k, p.stats[k])}${buff}${k === 'moveSpeed' ? moveNote : ''}</b></div>`;
    },
    ).join('') + cardFxHtml(Object.values(p.equipment));
    $('inv-gold').innerHTML = `${COIN_ICON} ${p.gold.toLocaleString()} G`;
    this.aio.refresh();
    $('inv-pots').innerHTML = potionTotals(this.g.player);
    const lf = $('loot-filter');
    for (const r of RARITIES) lf.querySelector<HTMLInputElement>(`[data-rarity="${r}"]`)!.checked = p.lootFilter.rarities.includes(r);
    syncPots(lf, p.lootFilter);
    if (this.stash.isOpen) this.stash.renderStash();
    $('bag-hint').textContent = this.g.trade.open
      ? 'กำลังเทรด: คลิกของเพื่อเสนอ · ลากไปที่หน้าต่างเทรดก็ได้ (Shift+ลาก = เสนอบางส่วนของกองยา/หิน) · ของที่เสนออยู่มีกรอบเขียว'
      : this.market.isOpen
      ? this.market.bagHint
      : this.stash.isOpen
      ? 'คลิกซ้าย = สวมใส่ / เลือกยาให้ปุ่มด่วน · คลิกขวา = ฝากเข้าคลัง · ลากไปวางในคลังได้'
      : this.shop.isOpen
      ? 'คลิกซ้าย = สวมใส่ / เลือกยาให้ปุ่มด่วน · คลิกขวา = ขายให้พ่อค้า · คลิกช่องสวมใส่ = ถอด'
      : 'คลิกซ้าย = สวมใส่ / เลือกยาให้ปุ่มด่วน · คลิกขวา = ทิ้งไอเทม · คลิกช่องสวมใส่ = ถอด · ขายของได้ที่พ่อค้าเท่านั้น';
  }

  /**
   * Under the bag slots: the pages of a tab bigger than BAG_PAGE, and the slot purchase buttons (only while
   * /admin has it on, BalanceTuning.bagExpand). The server checks and charges (Sim.bagExpandGold, world bagExpandCrystal).
   */
  private renderBagMore(tab: BagTab, pages: number): void {
    const box = $('bag-more');
    const p = this.g.player;
    const cfg = currentBalance().bagExpand;
    const next = nextExpand(cfg, p.bagSlots, tab);
    const parts: HTMLElement[] = [];
    if (pages > 1 && currentBalance().allInOneMenu) {
      // The backpack menu: numbered page buttons (1 2 3) instead of the arrows.
      for (let i = 0; i < pages; i++) {
        const n = document.createElement('button');
        n.className = i === this.bagPage ? 'bag-pg on' : 'bag-pg';
        n.textContent = String(i + 1);
        n.title = `หน้า ${i + 1} / ${pages}`;
        n.onclick = () => { this.bagPage = i; this.markInventory(); };
        parts.push(n);
      }
    } else if (pages > 1) {
      const prev = document.createElement('button');
      const nextPage = document.createElement('button');
      prev.textContent = '◀';
      nextPage.textContent = '▶';
      prev.disabled = this.bagPage === 0;
      nextPage.disabled = this.bagPage >= pages - 1;
      prev.onclick = () => { this.bagPage--; this.markInventory(); };
      nextPage.onclick = () => { this.bagPage++; this.markInventory(); };
      const at = document.createElement('span');
      at.textContent = `${this.bagPage + 1} / ${pages}`;
      parts.push(prev, at, nextPage);
    }
    if (cfg.on && typeof next !== 'string') {
      const name = TAB_NAME[tab];
      const buy = (pay: BagPay, label: string, price: number) => {
        const b = document.createElement('button');
        b.className = 'bag-expand';
        b.textContent = `+${next.add} ช่อง ${label}`;
        b.title = `ขยาย${name}อีก ${next.add} ช่อง`;
        b.onclick = () => {
          const have = pay === 'gold' ? p.gold : cashStateNow().crystals;
          if (have < price) {
            this.log(pay === 'gold' ? `ทองไม่พอ — ต้องใช้ ${price.toLocaleString()} G` : `คริสตัลมิติไม่พอ — ต้องใช้ ${price.toLocaleString()}`, '#ff8a6a');
            return;
          }
          this.confirm(
            `ขยาย${name}อีก ${next.add} ช่อง (${p.bagSlots[tab]} → ${p.bagSlots[tab] + next.add})?<br><small>จ่าย ${label} · เฉพาะตัวละครนี้</small>`,
            `จ่าย ${label}`,
            () => {
              this.g.backend.bagExpand(tab, pay, price);
              this.markInventory();
            },
          );
        };
        parts.push(b);
      };
      if (cfg.gold) buy('gold', `${next.gold.toLocaleString()} G`, next.gold);
      if (cfg.crystal && !this.g.backend.guest) buy('crystal', `${next.crystal.toLocaleString()} คริสตัลมิติ`, next.crystal);
    }
    box.replaceChildren(...parts);
    box.classList.toggle('hidden', !parts.length);
  }

  /** Fashion bag: true (with a log line) when the merchant window is open and wearing is refused. */
  shopBlocksEquip(): boolean {
    return this.shop.blocksEquip();
  }

  /** Dropping a bag item on a socket wears it there; a ring replaces the ring of that socket. */
  equipByDrag(i: number, slot: EquipSlot): void {
    const g = this.g;
    const item = g.player.bag[i];
    if (!isItem(item) || this.shop.blocksEquip()) return;
    const block = g.player.equipBlock(item);
    if (block) this.log(`ใส่ ${itemName(item)} ไม่ได้ — ${block}`, '#ff8a6a');
    else if (!wornPlaces(item.slot).includes(slot)) this.log(`${itemName(item)} ใส่ช่อง${EQUIP_SLOT_LABEL[slot]}ไม่ได้`, '#ff8a6a');
    else g.backend.equip(i, slot);
  }

  /** Ask before throwing a bag item away (it is destroyed for good, nothing lands on the ground). */
  /** The socket panel of drilled gear (Shift+click, or "ถอดการ์ด" on the touch sheet). */
  openSockets(item: Item): void {
    openSocketView(item, (html, yes, onYes) => this.confirm(html, yes, onYes), (uid, i) => {
      this.g.backend.unsocketCard(uid, i);
      this.markInventory();
    });
  }

  askDrop(i: number): void {
    const item = this.g.player.bag[i];
    if (!item) return;
    const name = `<b style="color:${entryColor(item)}">${entryName(item)}</b>`;
    this.confirm(
      `ทิ้ง ${name}?<br><small>⚠ ไอเทมจะหายไปถาวร กู้คืนไม่ได้ · ถ้าจะขาย ให้ไปหาพ่อค้าที่เมือง</small>`,
      'ทิ้งถาวร',
      () => {
        if (this.g.player.bag[i] !== item) return;
        this.g.dropFromBag(i);
        this.markInventory();
        if (this.forge.isOpen) this.forge.renderForge();
      },
    );
  }
  /** The tooltip for any bag entry (gear, potion or stone). */
  showEntryTip(entry: BagEntry, e: MouseEvent, hint: string): void {
    if (isPotion(entry)) this.showPotionTip(entry, e, hint);
    else if (isStone(entry)) this.showStoneTip(entry, e, hint);
    else this.showTip(entry, e, hint);
  }

  showTip(item: Item, e: MouseEvent, hint: string): void {
    const tip = $('tooltip');
    const p = this.g.player;
    // A worn item compares with nothing; one in the bag with what a click would replace.
    const eq = Object.values(p.equipment).includes(item) ? item : p.equipment[p.equipPlace(item)];
    const stats = effectiveStats(item);
    const eqStats = eq ? effectiveStats(eq) : {};
    const r1 = (v: number) => Math.round(v * 10) / 10;
    const diffOf = (k: StatKey) => {
      if (!eq || eq === item) return '';
      const d = r1((stats[k] ?? 0) - (eqStats[k] ?? 0));
      return Math.abs(d) > 0.05 ? `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}</span>` : '';
    };
    let lines: string;
    let tipTiered = false;
    if (item.lines?.length) {
      // Each rolled line with its tier (T1 best) and that tier's range at this item level.
      const tiered = tierLinesHtml(item);
      lines = tiered ?? item.lines.map((l) => `<div class="tt-line">${lineHtml(l)}</div>`).join('');
      tipTiered = tiered !== null;
      const bonus = enhanceBonus(item);
      const bonusText = (Object.keys(bonus) as StatKey[]).filter((k) => bonus[k]).map((k) => `+${r1(bonus[k] ?? 0)} ${STAT_LABEL[k]}`).join(' · ');
      if (bonusText) lines += `<div class="tt-enh">ตีบวก: ${bonusText}</div>`;
      if (eq && eq !== item) {
        // One row per stat that changes: equipped value, this item's value, then ▲/▼ by how much.
        const keys = [...new Set([...Object.keys(stats), ...Object.keys(eqStats)])] as StatKey[];
        const rows = keys.map((k) => {
          const was = r1(eqStats[k] ?? 0), now = r1(stats[k] ?? 0), d = r1(now - was);
          if (Math.abs(d) <= 0.05) return '';
          const change = `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}</span>`;
          return `<tr><td>${STAT_LABEL[k]}</td><td class="was">${was}</td><td>${now}</td><td>${change}</td></tr>`;
        }).join('');
        if (rows) {
          lines += `<div class="tt-cmp"><div class="tt-cmp-title">เทียบกับที่ใส่อยู่</div><table>` +
            `<tr><th></th><th>ใส่อยู่</th><th>ชิ้นนี้</th><th></th></tr>${rows}</table></div>`;
        }
      }
    } else {
      // Items from before tiers: totals only.
      lines = (Object.keys(stats) as StatKey[]).map((k) => {
        const d = diffOf(k);
        return `<div>+${r1(stats[k] ?? 0)} ${STAT_LABEL[k]}${d ? ` (${d})` : ''}</div>`;
      }).join('');
    }
    // A frozen tooltip (Shift held) stays as it is until Shift is let go.
    if (this.tipFrozen) return;
    tip.innerHTML =
      `<div class="tt-name" style="color:${RARITY_COLOR[item.rarity]}">${itemName(item)}</div>` +
      `<div class="tt-sub">${RARITY_LABEL[item.rarity]} · ${SLOT_LABEL[item.slot]} · iLv.${item.level}${plusOf(item) ? ` · ตีบวก +${plusOf(item)}` : ''}</div>` +
      itemPowerHtml(item, eq && eq !== item ? eq : null) +
      (tipTiered ? tierContextHtml(item) : '') +
      `<div class="tt-stats">${lines || '<div>—</div>'}</div>` +
      setHtml(item, p.equipment) +
      socketTipHtml(item) +
      (p.equipBlock(item) ? `<div class="tt-req">${p.equipBlock(item)}</div>` : '') +
      `<div class="tt-hint">${hint}${tipTiered && itemTipHintOn() ? this.tierHint(hint) : ''}</div><div class="tt-val">ขายให้พ่อค้าได้ ${sellValue(item)} G</div>`;
    this.tipItem = tipTiered ? item : null;
    tip.classList.toggle('tt-new', tipTiered);
    this.placeTip(tip, e);
    // Shift already down when the mouse arrives: show the panel at once.
    if (tipTiered && e.shiftKey && !isTouchMode()) this.freezeTip(0);
  }

  // ------------------------------------------------------------ tooltip: Shift panel (owner 2026-11-30)

  /**
   * The tail of the hint line that tells where the tier details are (owner 2026-11-30). No hint of its own = the touch sheet or
   * the chat link window, where a tap on a line opens them; otherwise the mouse way (Shift), or the tap on a touch screen.
   */
  private tierHint(hint: string): string {
    if (!hint) return 'แตะบรรทัด ดูช่วงเทียร์';
    return isTouchMode() ? ' · แตะบรรทัด ดูช่วงเทียร์' : ' · ชี้บรรทัด + Shift ดูช่วงเทียร์';
  }

  /** The item whose tier-aware tooltip is up (null: any other tooltip). */
  private tipItem: Item | null = null;
  /** Shift is held on that tooltip: it stops following the mouse and can be pointed at (its lines pick the panel). */
  private tipFrozen = false;
  /** The mouse is on the frozen tooltip (so leaving the item's cell does not hide it). */
  private tipHover = false;
  /** hideTip came while the tooltip was frozen: hide it unless the mouse is on it by then, or once Shift is let go. */
  private tipHidePending = false;
  /** Where the mouse was when the tooltip was last placed (the panel is kept off it). */
  private tipPoint = { x: 0, y: 0 };

  /** Starts the Shift panel for line `i` of the tooltip now showing (if it is a tier-aware one and the player wants a panel). */
  private freezeTip(i: number): void {
    const tip = $('tooltip');
    const item = this.tipItem;
    // Only a tooltip that really has the tier lines (a potion or stone tooltip under the same anchor does not).
    if (!item || tip.classList.contains('hidden') || !itemTipOn() || !tip.querySelector('.tt-line[data-li]')) return;
    this.tipFrozen = true;
    tip.classList.add('frozen');
    showTierPanel(tip, item, i, false);
    this.fitFrozenTip(tip);
  }

  /**
   * The panel makes the tooltip taller (and sometimes wider): put it back fully on screen, and never under the cursor, so a
   * Shift+click on the item still reaches the item. Tries below-right, above-right, then left of the cursor.
   */
  private fitFrozenTip(tip: HTMLElement): void {
    const w = tip.offsetWidth, h = tip.offsetHeight, m = 8, gap = 16;
    const { x: px, y: py } = this.tipPoint;
    const spots: [number, number][] = [
      [px + gap, py + gap], [px + gap, py - gap - h], [px - gap - w, py + gap], [px - gap - w, py - gap - h],
    ];
    const fits = ([x, y]: [number, number]) => x >= m && y >= m && x + w <= window.innerWidth - m && y + h <= window.innerHeight - m;
    const spot = spots.find(fits) ?? [
      Math.max(m, Math.min(px + gap, window.innerWidth - w - m)),
      Math.max(m, Math.min(py + gap, window.innerHeight - h - m)),
    ];
    tip.style.left = `${spot[0]}px`;
    tip.style.top = `${spot[1]}px`;
  }

  private unfreezeTip(): void {
    if (!this.tipFrozen) return;
    this.tipFrozen = false;
    const tip = $('tooltip');
    tip.classList.remove('frozen');
    tip.querySelector('.tt-panel')?.remove();
    tip.querySelectorAll('.tt-line.sel').forEach((el) => el.classList.remove('sel'));
    if (this.tipHidePending) this.hideTipNow();
  }

  /** Shift down / up and pointing at a line of the tooltip. Set up once, with the constructor. */
  private setupTipShift(): void {
    const tip = $('tooltip');
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Shift' && !e.repeat && !this.tipFrozen) this.freezeTip(0);
    });
    document.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') this.unfreezeTip();
    });
    window.addEventListener('blur', () => this.unfreezeTip());
    tip.addEventListener('mouseenter', () => { this.tipHover = true; });
    tip.addEventListener('mouseleave', () => {
      this.tipHover = false;
      // Off the tooltip again: it follows the mouse as usual (hidden at once if the mouse had left the item for it).
      this.unfreezeTip();
    });
    tip.addEventListener('mouseover', (e) => {
      if (!this.tipFrozen || !this.tipItem) return;
      const line = (e.target as HTMLElement).closest<HTMLElement>('.tt-line[data-li]');
      if (line) showTierPanel(tip, this.tipItem, Number(line.dataset.li), false);
    });
  }

  showPotionTip(s: PotionStack, e: MouseEvent, hint: string): void {
    const tip = $('tooltip');
    const quick = this.g.player.potSel[s.potion] === s.size;
    tip.innerHTML =
      `<div class="tt-name" style="color:${POTION_COLOR[s.potion]}">${potionName(s.potion, s.size)}</div>` +
      `<div class="tt-sub">ยา · ${s.count} / ${useStack()} ขวด${quick ? ` · ใช้กับปุ่ม ${s.potion === 'hp' ? 1 : 2} อยู่` : ''}${s.bound ? ' · ผูกกับตัวละคร (รางวัลภารกิจ)' : ''}</div>` +
      `<div class="tt-stats"><div>ฟื้น ${this.g.player.potionHealLabel(s.potion, s.size)} ${s.potion.toUpperCase()} ต่อขวด</div></div>` +
      `<div class="tt-hint">${hint}</div><div class="tt-val">${s.bound ? 'ขาย ทิ้ง ฝากคลัง หรือเทรดไม่ได้' : `ขายให้พ่อค้าได้ขวดละ ${potionSellPrice(s.potion, s.size)} G`}</div>`;
    this.placeTip(tip, e);
  }

  /**
   * The buff chips under the online line. With the /admin switch `buffTotal` (owner 2026-11-25): one chip each for
   * the total EXP and drop bonus (scroll ×2 times VIP, as Sim counts them), the sources and their time left on hover.
   * Off: one chip per running scroll with its time left (h:mm:ss), VIP not shown.
   * With `fxLayer.buffTimeNums` (owner 2026-12-01) a chip's time left is a number under its icon: on a total, whichever
   * of the scroll and the shrine ends first (VIP is never counted, so a VIP-only chip has no number).
   */
  private drawBuffs(buffs: Buffs, shrineBuffs: Player['shrineBuffs']): void {
    const hms = (sec: number) => {
      const s = Math.ceil(sec);
      return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    };
    const parts: string[] = [];
    const titles: string[] = [];
    // The number under each chip's icon (undefined = none). Kept out of the html so a tick doesn't redraw the chips.
    const times: (number | undefined)[] = [];
    const b = currentBalance();
    const timed = b.fxLayer.buffTimeNums;
    const chip = (color: string, icon: string, label: string, left: number | undefined) => {
      const num = timed && left !== undefined;
      times.push(num ? left : undefined);
      parts.push(`<div class="buff" style="--bc:${color}">${num ? `<span class="bic">${icon}<b class="vbt"></b></span>` : icon}<span>${label}</span></div>`);
    };
    if (b.buffTotal) {
      const vipLeft = vipLeftText(cashStateNow().vipUntil, Date.now());
      const rows: [BuffScroll, string, number][] = [['exp_scroll', 'EXP', b.vipExpPct], ['drop_scroll', 'ดรอป', b.vipDropPct]];
      for (const [k, label, vipPct] of rows) {
        const left = buffs[k] ?? 0;
        const scroll = left > 0;
        const vip = !!vipLeft && vipPct > 0;
        // A shrine's EXP buff is part of the EXP total too (docs/systems/chests-shrines.md).
        const shrine = k === 'exp_scroll' ? shrineBuffs.exp : undefined;
        if (!scroll && !vip && !shrine) continue;
        const mult = (scroll ? BUFF_MULT : 1) * (shrine ? 1 + shrine.pct / 100 : 1) * (vip ? 1 + vipPct / 100 : 1);
        const total = Math.round((mult - 1) * 100);
        const color = scroll ? STONE_COLOR[k] : '#ffd98a';
        const soonest = Math.min(scroll ? left : Infinity, shrine ? shrine.left : Infinity);
        chip(color, stoneIcon(k), `${label} +${total}%`, soonest === Infinity ? undefined : soonest);
        const lines = [`${label} รวม +${total}% (×${Number(mult.toFixed(2))})`];
        if (scroll) lines.push(`• ${STONE_NAME[k]} ×${BUFF_MULT} (+${(BUFF_MULT - 1) * 100}%) · เหลือ ${hms(left)} (นับเฉพาะตอนออนไลน์)`);
        if (shrine) lines.push(`• ศาลเจ้า +${shrine.pct}% · เหลือ ${hms(shrine.left)}`);
        if (vip) lines.push(`• VIP +${vipPct}% · เหลือ ${vipLeft}`);
        if ((scroll ? 1 : 0) + (vip ? 1 : 0) + (shrine ? 1 : 0) > 1) lines.push('ใบคูณ ศาลเจ้า และ VIP คูณกัน');
        // Each line on its own through the dictionary (a whole multi-line title matches no key).
        titles.push(lines.map((l) => t(l)).join('\n'));
      }
    } else {
      for (const k of BUFF_SCROLLS) {
        const left = buffs[k];
        if (!left || left <= 0) continue;
        chip(STONE_COLOR[k], stoneIcon(k), timed ? BUFF_LABEL[k] : `${BUFF_LABEL[k]} ${hms(left)}`, left);
        titles.push(`${STONE_NAME[k]} — เวลาที่เหลือ (นับเฉพาะตอนออนไลน์)`);
      }
    }
    // Shrine buffs (EXP is in the total above when that badge is on): a chip each with the time left.
    for (const k of SHRINE_BUFFS) {
      const sb = shrineBuffs[k];
      if (!sb || sb.left <= 0 || (k === 'exp' && b.buffTotal)) continue;
      const icon = `<img class="gi" src="${imgUrl(`assets/sprites/icons/shrine_buff_${k}.png`)}" alt="" draggable="false" onerror="this.outerHTML='${SHRINE_BUFF_ICON[k]}'">`;
      chip('#f070c0', icon, `${SHRINE_BUFF_NAME[k]} +${sb.pct}%`, sb.left);
      titles.push([`พรจากศาลเจ้า: ${SHRINE_BUFF_NAME[k]} +${sb.pct}%`, `เหลือ ${hms(sb.left)} · หายเมื่อตาย`].map((l) => t(l)).join('\n'));
    }
    const box = $('hud-buffs');
    const html = parts.join('');
    if (html !== this.drawnBuffs) {
      this.drawnBuffs = html;
      this.drawnBuffTitles = [];
      box.innerHTML = html;
    }
    times.forEach((left, i) => {
      if (left === undefined) return;
      const el = box.children[i]?.querySelector('.vbt');
      const text = buffTimeText(left);
      if (el && el.textContent !== text) el.textContent = text;
    });
    // Titles carry the ticking times: set on the same chips, so a hover tip is not torn down every second.
    // Compared with what we set last, not the attribute (English mode's page translator rewrites that).
    titles.forEach((tt, i) => {
      const c = box.children[i];
      if (!c || this.drawnBuffTitles[i] === tt) return;
      this.drawnBuffTitles[i] = tt;
      c.setAttribute('title', tt);
    });
  }

  showStoneTip(s: StoneStack, e: MouseEvent, hint: string): void {
    const tip = $('tooltip');
    if (isCardStone(s.stone)) return this.showCardTip(s, e, hint);
    tip.innerHTML =
      `<div class="tt-name" style="color:${STONE_COLOR[s.stone]}">${STONE_NAME[s.stone]}</div>` +
      `<div class="tt-sub">${
        isBoundKind(s.stone) && isConsumable(s.stone) ? boundSub(s)
        : isConsumable(s.stone) ? `ของใช้ · ${s.count} / ${stoneStackMax(s.stone)} ${stoneUnit(s.stone)} · ซื้อได้ที่พ่อค้า`
        : isBossKey(s.stone) ? `Artifact · ${s.count} / ${useStack()} อัน · ดรอปจากมอนสเตอร์ในแมพของบอส`
        : isQuestKey(s.stone) ? `กุญแจเควส · ${s.count} / ${useStack()} อัน · จาก The Seeker`
        : s.stone === 'phoenix' ? `ไอเทมชุบชีวิต · ${s.count} / ${useStack()} อัน · ซื้อจากพ่อค้า`
        // Reroll stones also drop (rarely) from ordinary monsters: MONSTER_STONES.
        : MONSTER_STONES.includes(s.stone) ? `วัตถุดิบช่างตีเหล็ก · ${s.count} / ${useStack()} ก้อน · ดรอปจากบอส และมอนสเตอร์ทั่วไป (หายาก)`
        : `วัตถุดิบตีบวก · ${s.count} / ${useStack()} ก้อน · ดรอปจากบอสเท่านั้น`}${s.bound ? ' · ผูกกับตัวละคร (รางวัลภารกิจ)' : ''}</div>` +
      `<div class="tt-stats"><div>${STONE_DESC[s.stone].replace('ปุ่ม G', `ปุ่ม ${keyHint('scroll')}`)}</div></div>` +
      `<div class="tt-hint">${hint}</div><div class="tt-val">${isBound(s) ? boundValue(s) : sellLine(s)}</div>`;
    this.placeTip(tip, e);
  }

  /**
   * A monster card's tooltip (card-system PR 1): name, rarity, the slots it fits and its effects, all from the card
   * tuning the server sent (the /admin card tab), and that it can't be socketed yet.
   */
  private showCardTip(s: StoneStack, e: MouseEvent, hint: string): void {
    const d = isCardStone(s.stone) ? cardDef(s.stone) : undefined;
    if (!d) return;
    const tip = $('tooltip');
    tip.innerHTML =
      `<div class="tt-name" style="color:${STONE_COLOR[s.stone]}">${STONE_NAME[s.stone]}</div>` +
      `<div class="tt-sub">การ์ด${CARD_RARITY_NAME[d.rarity]} · ${s.count} / ${stoneStackMax(s.stone)} ใบ</div>` +
      `<div class="tt-stats">${cardFxLines(d.fx).map((l) => `<div>${l}</div>`).join('')}</div>` +
      `<div class="tt-sub">ใส่ได้: ${CARD_GROUP_NAME[d.group]}</div>` +
      `<div class="tt-sub" style="color:#ffcf6a">${CARD_HOW}</div>` +
      `<div class="tt-hint">${hint}</div><div class="tt-val">ขายให้พ่อค้าได้ใบละ ${stoneSellPrice(s.stone).toLocaleString()} G</div>`;
    this.placeTip(tip, e);
  }

  placeTip(tip: HTMLElement, e: MouseEvent): void {
    // Touch: never pop up. iOS drops a tap's click when the tap's hover changes the page, so every
    // tooltip on a tappable cell (shop, stash, market, trade, forge) would eat the tap.
    if (isTouchMode()) {
      tip.classList.add('hidden');
      return;
    }
    tip.classList.remove('hidden');
    this.tipPoint = { x: e.clientX, y: e.clientY };
    // Not for a made-up event (no currentTarget) or a listener on the window/document: those keep the old rules.
    const at = e.currentTarget;
    this.tipAnchor = at instanceof Element && at !== document.documentElement && at !== document.body ? at : null;
    const x = Math.min(e.clientX + 16, window.innerWidth - tip.offsetWidth - 8);
    const y = Math.min(e.clientY + 16, window.innerHeight - tip.offsetHeight - 8);
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  hideTip(): void {
    if (this.tipFrozen) {
      // The mouse has to cross the gap between the item and its tooltip (which sits 16px away) to point at a line: give it a moment.
      this.tipHidePending = true;
      setTimeout(() => {
        if (this.tipFrozen && this.tipHidePending && !this.tipHover) this.hideTipNow();
      }, 300);
      return;
    }
    this.hideTipNow();
  }

  private hideTipNow(): void {
    this.tipHidePending = false;
    this.unfreezeTip();
    this.tipAnchor = null;
    this.tipItem = null;
    this.tipHover = false;
    $('tooltip').classList.add('hidden');
  }

  // ------------------------------------------------------------ log / overlays

  // ------------------------------------------------------------ online

  /**
   * Ctrl+click (⌘+click on a Mac) an item in the bag, worn gear, the stash or the merchant's stock: its
   * "[name]" goes into the megaphone window if that is open, else into the chat box (opened if closed).
   * Caught before the cells' own handlers, so the click doesn't also wear, use, buy or start a drag, and
   * the chat box keeps focus (its blur would close it).
   */
  private setupItemLinks(): void {
    const g = this.g;
    const at = (e: MouseEvent): ChatLinkRef | null => {
      if (!(e.ctrlKey || e.metaKey) || !currentBalance().chatLinks) return null;
      const t = e.target as HTMLElement | null;
      const bag = t?.closest<HTMLElement>('#bag-grid [data-i]');
      if (bag) return { bag: Number(bag.dataset.i) };
      const st = t?.closest<HTMLElement>('#stash-grid [data-s]');
      if (st) return { stash: Number(st.dataset.s) };
      const slot = t?.closest<HTMLElement>('#equip-slots [data-slot]');
      if (slot) return { slot: slot.dataset.slot as EquipSlot };
      const buy = t?.closest<HTMLElement>('#shop-buy [data-buy]');
      if (buy) return { shop: buy.dataset.buy as ShopLinkKind };
      if (t?.closest('#shop-buy [data-phoenix]')) return { shop: 'phoenix' };
      if (t?.closest('#shop-buy [data-buy-scroll]')) return { shop: 'return_scroll' };
      return null;
    };
    const swallow = (e: MouseEvent): void => {
      if (!at(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const link = (e: MouseEvent): void => {
      const ref = at(e);
      if (!ref) return;
      e.preventDefault();
      e.stopPropagation();
      const p = g.player;
      const entry = resolveLinkRef(ref, { bag: p.bag, stash: p.stash.items, equipment: p.equipment });
      if (!entry) return;
      let why: string;
      if (g.megaphone.open) why = g.megaphone.addLink(entry, ref);
      else {
        const input = $<HTMLInputElement>('chat-input');
        if ($('chat').classList.contains('hidden')) this.openChat();
        why = this.chatDraft.add(input, entry, ref, CHAT_MAX);
        input.focus();
      }
      if (why) this.log(why, '#ff8a6a');
    };
    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'dblclick'] as const) window.addEventListener(type, swallow, true);
    window.addEventListener('click', link, true);
    // A Mac turns Ctrl+click into a right click: that one links too (and doesn't sell or store).
    window.addEventListener('contextmenu', (e) => { if (e.ctrlKey && !e.metaKey) link(e); }, true);
  }

  /** Opens the chat box; `prefill` (e.g. "/w Name ") replaces what is typed, for answering a whisper. */
  openChat(prefill?: string): void {
    const box = $('chat');
    const input = $<HTMLInputElement>('chat-input');
    if (!box.classList.contains('hidden')) {
      // Already up (maybe waiting to close after a message): type in it again.
      clearTimeout(this.chatLinger);
      if (prefill !== undefined) input.value = prefill;
      input.focus();
      return;
    }
    box.classList.remove('hidden');
    // The log turns into a scrollable history (every kept line, faded or not) while the chat is open.
    const log = $('log');
    log.classList.add('open');
    log.scrollTop = log.scrollHeight;
    // Focus after this frame so the Enter that opened it doesn't also send it.
    setTimeout(() => {
      if (prefill !== undefined) input.value = prefill;
      input.focus();
    }, 0);
  }

  /** Timer that closes the chat after it stopped being typed in (lingerChat). */
  private chatLinger = 0;

  /**
   * The chat stopped being typed in (a message sent, or a click into the game): it stays open to read, without the
   * keyboard, for /admin's seconds (chatFade.ts, owner 2026-12-04), then closes. 0 = closes at once, as before.
   */
  private lingerChat(): void {
    if ($('chat').classList.contains('hidden')) return;
    const ms = chatLingerMs();
    if (ms <= 0) return this.closeChat();
    clearTimeout(this.chatLinger);
    if (ms !== Infinity) this.chatLinger = window.setTimeout(() => this.closeChat(), ms); // Infinity = until ✕ / Esc
  }

  closeChat(): void {
    clearTimeout(this.chatLinger);
    const input = $<HTMLInputElement>('chat-input');
    input.value = '';
    this.chatDraft.clear();
    $('chat').classList.add('hidden');
    $('log').classList.remove('open');
    input.blur();
    refreshPeek(); // a mouse still over the log keeps the faded lines readable (chatFade.ts)
  }

  /**
   * A chat line; an empty name means a server notice (someone joined or left). `ch: 'party'` = party chat or
   * a party notice; `ch: 'whisper'` = a whisper from `name`, or (with `to`) your own whisper to `to`.
   */
  chatLine(name: string, text: string, fadeMs?: number, ch?: 'party' | 'whisper', to?: string, links?: ChatLink[]): void {
    const open = (entry: BagEntry) => this.linkPop.open(entry);
    const party = ch === 'party';
    const el = document.createElement('div');
    if (name && ch === 'whisper') {
      el.className = 'log-line chat whisper';
      const b = document.createElement('b');
      b.textContent = to ? `[กระซิบถึง ${to}]: ` : `[กระซิบ] ${name}: `;
      // Click the line to answer that person.
      const other = to ?? name;
      el.title = `คลิกเพื่อกระซิบตอบ ${other}`;
      el.onclick = () => this.openChat(whisperPrefix(other));
      el.addEventListener('mousedown', (e) => e.preventDefault()); // keep typing in the chat box
      if (!to) this.lastWhisperFrom = name;
      this.whisperWith = other;
      el.append(b, linkedWords(text, links, open));
    } else if (name) {
      el.className = `log-line chat${party ? ' party' : ''}`;
      const b = document.createElement('b');
      b.textContent = party ? `[ปาร์ตี้] ${name}: ` : `${name}: `;
      el.append(b, linkedWords(text, links, open));
    } else {
      el.className = `log-line system${party ? ' party' : ''}`;
      el.textContent = text;
    }
    // Without its own time: a player's line follows the chat time, a server notice the system time (chatFade.ts).
    this.pushLog(el, fadeMs ?? (name ? 'chat' : 'notice'));
  }

  /**
   * The server is about to stop or restart: a banner that stays up and ticks down (until the
   * connection closes), and the same count as yellow lines in the chat.
   */
  shutdownCountdown(mode: ShutdownMode, seconds: number | null, serverText?: string): void {
    if (seconds === null) {
      document.getElementById('shutdown-banner')?.remove();
      const text = shutdownCancelled(mode);
      this.banner(text, undefined, SHUTDOWN_COLOR);
      this.log(text, SHUTDOWN_COLOR);
      return;
    }
    // The server's line (the owner's wording, set on the admin page); textContent only, never HTML.
    const text = typeof serverText === 'string' && serverText ? serverText : shutdownWarning(mode, seconds);
    let el = document.getElementById('shutdown-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'shutdown-banner';
      $('hud').append(el);
    }
    el.textContent = text;
    // The owner's own wording from /admin is never translated; the game's default line is.
    el.translate = !(typeof serverText === 'string' && serverText);
    this.log(text, SHUTDOWN_COLOR);
  }

  /** performance.now() until which the owner's banner is up: a megaphone waits for it instead of covering it. */
  private adminBannerUntil = 0;

  /**
   * An announcement: a banner for a while (like the restart warning) and a chat line. From the server's
   * owner, or (`megaphone`) from a player's megaphone: same frame, its own heading and the character's name.
   */
  announce(text: string, from: string, direct: boolean, megaphone = false, box = false, boxHead?: string, links: ChatLink[] = []): void {
    const wait = this.adminBannerUntil - performance.now();
    // Players' banners (megaphone, mystery box prize) wait for the owner's instead of covering it.
    if ((megaphone || box) && wait > 0) {
      window.setTimeout(() => this.announce(text, from, direct, megaphone, box, boxHead, links), wait + 50);
      return;
    }
    if (box) {
      this.boxBanner(text, boxHead);
      return;
    }
    // The owner's announcement: Hoshi reads it in her frame when that is on (/admin → โฮชิ); the chat line stays.
    const byHoshi = !megaphone && this.g.hoshi.announce(text, from, direct);
    if (!megaphone && !byHoshi) this.adminBannerUntil = performance.now() + ANNOUNCE_MS;
    if (byHoshi) return this.announceLine(text, from, direct, megaphone, links);
    document.getElementById('announce-banner')?.remove();
    const el = document.createElement('div');
    el.id = 'announce-banner';
    if (megaphone) el.classList.add('megaphone');
    // Text only (textContent), so nothing the sender types can become HTML on anyone's screen.
    const head = document.createElement('div');
    head.className = 'announce-head';
    head.textContent = megaphone ? '📣 โทรโข่ง' : direct ? '📢 ข้อความจาก GM ถึงคุณ' : '📢 ประกาศ';
    const body = document.createElement('div');
    body.translate = false; // the owner's / a player's own words (src/client/i18n.ts)
    const open = (entry: BagEntry) => this.linkPop.open(entry);
    appendLinked(body, text, links, open);
    const sign = document.createElement('div');
    sign.className = 'announce-from';
    sign.textContent = `— ${from}`;
    sign.translate = false;
    el.append(head, body, sign);
    $('hud').append(el);
    setTimeout(() => el.remove(), ANNOUNCE_MS);
    this.announceLine(text, from, direct, megaphone, links);
  }

  /** An announcement's line in the chat log (also when Hoshi read it instead of the banner). */
  private announceLine(text: string, from: string, direct: boolean, megaphone: boolean, links: ChatLink[]): void {
    const open = (entry: BagEntry) => this.linkPop.open(entry);
    const line = document.createElement('div');
    line.className = 'log-line';
    line.style.color = megaphone ? STONE_COLOR.megaphone : SHUTDOWN_COLOR;
    if (megaphone) line.translate = false; // a player's own words
    if (megaphone) {
      line.textContent = `📣 ${from}: `;
      appendLinked(line, text, links, open);
    } else line.textContent = direct ? `📢 ข้อความจาก ${from} ถึงคุณ: ${text}` : `📢 ประกาศ: ${text} — ${from}`;
    this.pushLog(line, ANNOUNCE_MS * 3);
  }

  /** A mystery box prize for the whole server (owner 2026-11-22): the announcement banner with its own heading and no sender. */
  /** A player event for everyone: a mystery box prize, or () another, e.g. an enhancement at forge bannerFrom. */
  private boxBanner(text: string, head = '🎁 กล่องปริศนา'): void {
    document.getElementById('announce-banner')?.remove();
    const el = document.createElement('div');
    el.id = 'announce-banner';
    el.classList.add('megaphone');
    const headEl = document.createElement('div');
    headEl.className = 'announce-head';
    headEl.textContent = head;
    const body = document.createElement('div');
    body.textContent = text;
    el.append(headEl, body);
    $('hud').append(el);
    setTimeout(() => el.remove(), ANNOUNCE_MS);
    const line = document.createElement('div');
    line.className = 'log-line';
    line.style.color = STONE_COLOR.mystery_box;
    line.textContent = text;
    this.pushLog(line, ANNOUNCE_MS * 3);
  }

  /** Reconnecting on its own: try `attempt` is on its way; null = back in (the banner goes). */
  showReconnecting(attempt: number | null): void {
    let el = document.getElementById('reconnect-banner');
    if (attempt === null) {
      if (el) {
        el.remove();
        this.log('เชื่อมต่อใหม่สำเร็จ', '#9fd8ff');
      }
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = 'reconnect-banner';
      $('hud').append(el);
      this.log('หลุดการเชื่อมต่อ — กำลังเชื่อมต่อใหม่…', '#ff8a6a');
    }
    const big = document.createElement('div');
    big.textContent = 'กำลังเชื่อมต่อใหม่…';
    const small = document.createElement('small');
    small.textContent = `ครั้งที่ ${attempt}${this.g.autoPlay && !this.g.backend.guest ? ' · Auto ยังฟาร์มต่อบน server' : ''}`;
    el.replaceChildren(big, small);
  }

  showDisconnect(msg: string): void {
    document.getElementById('shutdown-banner')?.remove();
    document.getElementById('reconnect-banner')?.remove();
    $('disconnect-msg').textContent = msg;
    $('disconnect').classList.remove('hidden');
  }

  /** Big centred text that fades out by itself. */
  banner(text: string, sub?: string, color = '#ff6a5a'): void {
    const el = document.createElement('div');
    el.className = 'banner';
    el.style.color = color;
    const big = document.createElement('div');
    big.className = 'banner-text';
    big.textContent = text;
    el.append(big);
    if (sub) {
      const small = document.createElement('div');
      small.className = 'banner-sub';
      small.textContent = sub;
      el.append(small);
    }
    $('hud').append(el);
    setTimeout(() => el.remove(), 2600);
  }

  log(msg: string, color = '#e8e2d0'): void {
    const el = document.createElement('div');
    el.className = 'log-line';
    el.style.color = color;
    el.textContent = msg;
    this.pushLog(el, 'sys');
  }

  /** `fade`: the line's kind (its time comes from chatFade.ts) or its own fixed milliseconds. */
  private pushLog(el: HTMLElement, fade: FadeKind | number): void {
    const box = $('log');
    // Pinned to the newest line unless the player scrolled up to read older ones.
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 8;
    box.append(el);
    const lines = box.getElementsByClassName('log-line');
    while (lines.length > LOG_KEEP) lines[0].remove();
    tagLine(el, fade);
    tickChatFade(box);
    if (atBottom) box.scrollTop = box.scrollHeight;
  }

  logItem(item: Item): void {
    this.log(`ได้รับ [${itemName(item)}] (${RARITY_LABEL[item.rarity]})`, RARITY_COLOR[item.rarity]);
  }

  showDeath(): void {
    $('death').classList.remove('hidden');
  }

  hideDeath(): void {
    $('death').classList.add('hidden');
  }

  openDialog(): void {
    this.dialogOpen = true;
    this.dialogIdx = 0;
    $('dialog').classList.remove('hidden');
    this.renderDialog();
  }

  private renderDialog(): void {
    $('dialog-text').textContent = SEEKER_LINES[this.dialogIdx].replace('{talk}', keyHint('talk'));
    $('dialog-next').textContent = this.dialogIdx < SEEKER_LINES.length - 1 ? 'คลิกเพื่ออ่านต่อ ▸' : 'คลิกเพื่อออกเดินทาง ▸';
  }

  private advanceDialog(): void {
    this.dialogIdx++;
    if (this.dialogIdx >= SEEKER_LINES.length) this.closeDialog();
    else this.renderDialog();
  }

  private closeDialog(): void {
    this.dialogOpen = false;
    $('dialog').classList.add('hidden');
    this.seekerStoryDone();
  }

  /** The Seeker's story, for the talk window to page through (npcDialog.ts). */
  get seekerLines(): readonly string[] {
    return SEEKER_LINES;
  }

  /** The Seeker's story has been read to the end: the first time, the first goal goes in the chat. */
  seekerStoryDone(): void {
    if (!this.g.metSeeker) {
      this.g.metSeeker = true;
      const boss = MONSTERS[ZONE_1.lair!.boss];
      this.log(`ภารกิจ: ฝึกฝนในป่ามรกต แล้วปราบ ${boss.name}`, '#ffd34a');
    }
  }
}

/**
 * An item's set part for its tooltip: the set's badge and "ชุดโจรสลัด (2/9)", then each bonus step with what it
 * gives (steps add up), lit once that many pieces are worn.
 */
function setHtml(item: Item, equipment: Partial<Record<EquipSlot, Item>>): string {
  const s = setInfo(item, equipment, currentBalance().sets);
  if (!s) return '';
  const badge = `<img class="tt-set-badge" src="${imgUrl(`assets/sprites/icons/set_${s.set}.png`)}" alt="" draggable="false" onerror="this.remove()">`;
  const steps = s.steps.map((n, i) => {
    // One text per stat so the English dictionary finds each (docs/systems/i18n.md).
    const what = STAT_KEYS.filter((k) => s.bonus[i]?.[k]).map((k) => `<span>${STAT_LABEL[k]}</span> +${s.bonus[i][k]}`).join(', ') ||
      '<span>ยังไม่มีโบนัส</span>';
    return `<div class="${s.pieces >= n ? 'on' : ''}"><span>${n} ชิ้น:</span> ${what}</div>`;
  }).join('');
  return `<div class="tt-set"><div class="tt-set-name">${badge}<span>${s.name}</span> (${s.pieces}/${SET_MAX_PIECES})</div><div class="tt-set-steps">${steps}</div></div>`;
}
