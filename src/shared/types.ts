// Shared types — no rendering code here so the future Colyseus server can import them.
import { isCardId, type CardId } from './data/cards';

export type Vec2 = { x: number; z: number };

export type ClassId = 'sword' | 'mage' | 'gunslinger';

/** The kinds of gear an item can be. */
export type SlotId = 'weapon' | 'offhand' | 'helmet' | 'necklace' | 'armor' | 'gloves' | 'belt' | 'boots' | 'ring';
export const SLOTS: SlotId[] = ['weapon', 'offhand', 'helmet', 'necklace', 'armor', 'gloves', 'belt', 'boots', 'ring'];
/** Where gear is worn: one place per kind, plus a second place for rings. A ring's own `slot` is always 'ring'. */
export type EquipSlot = SlotId | 'ring2';
export const EQUIP_SLOTS: EquipSlot[] = [...SLOTS, 'ring2'];
export const SLOT_LABEL: Record<SlotId, string> = {
  weapon: 'อาวุธ',
  offhand: 'อาวุธรอง',
  helmet: 'หมวก',
  necklace: 'สร้อย',
  armor: 'เกราะ',
  gloves: 'ถุงมือ',
  belt: 'เข็มขัด',
  boots: 'รองเท้า',
  ring: 'แหวน',
};
export const EQUIP_SLOT_LABEL: Record<EquipSlot, string> = { ...SLOT_LABEL, ring: 'แหวน 1', ring2: 'แหวน 2' };
/** The places an item of this kind can be worn. */
export const wornPlaces = (slot: SlotId): EquipSlot[] => (slot === 'ring' ? ['ring', 'ring2'] : [slot]);

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
export const RARITY_COLOR: Record<Rarity, string> = {
  common: '#d8d8d8',
  uncommon: '#62d862',
  rare: '#4fa0ff',
  epic: '#c56dff',
  legendary: '#ff9a2e',
};
export const RARITY_LABEL: Record<Rarity, string> = {
  common: 'ธรรมดา',
  uncommon: 'ดี',
  rare: 'หายาก',
  epic: 'มหากาพย์',
  legendary: 'ตำนาน',
};

export const STAT_KEYS = [
  'maxHp', 'maxMp', 'atk', 'def', 'crit', 'critDmg', 'atkSpeed', 'moveSpeed', 'hpRegen', 'mpRegen',
  // Item-only mods (owner 2026-11-19): skill cooldown cut, own skill buffs last longer, monster DEF ignored.
  'cdr', 'buffDur', 'armorPen',
  // Owner 2026-12-02: damage-over-time ticks come more often in the same time (total damage up with them).
  'dotRate',
] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type Stats = Record<StatKey, number>;
export const STAT_LABEL: Record<StatKey, string> = {
  maxHp: 'HP สูงสุด',
  maxMp: 'MP สูงสุด',
  atk: 'พลังโจมตี',
  def: 'พลังป้องกัน',
  crit: 'โอกาสคริติคอล %',
  critDmg: 'ดาเมจคริติคอล %',
  atkSpeed: 'ความเร็วโจมตี %',
  moveSpeed: 'ความเร็วเคลื่อนที่ %',
  hpRegen: 'ฟื้น HP / วิ',
  mpRegen: 'ฟื้น MP / วิ',
  cdr: 'ลดคูลดาวน์สกิล %',
  buffDur: 'เพิ่มเวลาบัฟ %',
  armorPen: 'เจาะเกราะ %',
  dotRate: 'ความถี่ดาเมจต่อเนื่อง %',
};
/** Stats only items give (owner 2026-11-19): classes have none of them, so the class tables on /admin leave them out. */
export const ITEM_ONLY_STATS: readonly StatKey[] = ['cdr', 'buffDur', 'armorPen', 'dotRate'];

export interface Item {
  uid: string;
  baseId: string;
  name: string;
  slot: SlotId;
  rarity: Rarity;
  level: number;
  stats: Partial<Stats>;
  value: number;
  /** Enhancement level from the blacksmith (+0 when missing). */
  plus?: number;
  /** Failed enhancement attempts since the last success; each one raises the next chance a little. */
  pity?: number;
  /** Class that can wear it (weapons and armor). Missing = any class, or an older item (see itemClass). */
  cls?: ClassId;
  /**
   * Each rolled stat line with its tier (main stat and extras listed separately). `stats` is still the
   * total of these. Missing on items from before tiers existed — those show no tier.
   */
  lines?: StatLine[];
  /** Tier tables the lines follow (see TIER_VERSION in data/items). Missing = older lines, upgraded on load. */
  tierV?: number;
  /**
   * The tuned tier widths/floor the lines' tier and min–max were worked out with (stampTier in data/items):
   * the central table's, then `;stat=widths|floor` for each stat on the item that has its own table.
   * Missing = the code's own. When it differs from the tables in use, the labels are redone on load; values never change.
   */
  tierK?: string;
  /**
   * The item stat multipliers its values were scaled to (`stat=mult;…`, see itemStatMult in data/items).
   * Missing = all ×1. When it differs from the multipliers in use, the values are scaled on load (once).
   */
  mulK?: string;
  /**
   * Boots only: the per-level growth their move speed main line was made with (data/items.ts setMoveGrowth). Missing =
   * 0.12, before 2026-11-26. When it differs from today's, that line is scaled on load (once).
   */
  mvG?: number;
  /**
   * The /admin T1 table its lines were converted to or rolled with (data/items.ts itemT1Key, owner 2026-11-30): '1' = the
   * code's table, plus `;group.row.band=value` / `;r=%` for each number it uses that the owner changed. Missing = the old
   * formula (the table switched off). When it differs from today's, each line keeps its tier and its place in that tier's
   * range, moved to today's range, on load (and for every saved item when the table is saved / the server starts).
   */
  t1K?: string;
  /**
   * Card sockets from drilling at the blacksmith (card plan PR 2, src/shared/cardSockets.ts): missing = not drilled,
   * 0 = drilled without a socket (can't be drilled again), 1–2 = sockets.
   */
  sockets?: number;
  /** The card in each socket (null = empty), as long as `sockets`; missing when every socket is empty. */
  cards?: (CardId | null)[];
}

/** Stat tiers: 1 is the best, 5 the lowest. Each has its own range (see tierRanges in data/items). */
export type StatTier = 1 | 2 | 3 | 4 | 5;

/**
 * One rolled stat on an item: its value, tier and that tier's range at this item level and rarity
 * (shown as "+34 ATK (T1: 30–40)"). Before TIER_VERSION 2, min–max was the line's whole range.
 */
export interface StatLine {
  stat: StatKey;
  value: number;
  tier: StatTier;
  min: number;
  max: number;
  /**
   * Crit lines only: 1 = rolled with the crit T1 top (owner 2026-11-30, critRangeTuning.ts), measured with the numbers
   * in use. Missing = the old formula (base × level growth × rarity), kept for good on lines made before.
   */
  cv?: 1;
  /**
   * The row's kind once the blacksmith's "สุ่มค่าหลัก" changed one of the item's main rows (owner 2026-12-05): m = main,
   * l = the slot's locked line (weapon crit); then every main row carries one and unmarked rows are extras. Missing on
   * every line = the old reading (main rows found by the kind's stats), so old saves are untouched.
   */
  k?: 'm' | 'l';
}

export type PotionKind = 'hp' | 'mp';
/** Potion sizes: small / medium / large / extra large (2000) / divine (pct = % of max, drop only). */
export type PotionSize = 's' | 'm' | 'l' | 'xl' | 'pct';

/** Potions of one kind and size sharing a bag slot (up to stackLimit in data/potions). */
export interface PotionStack {
  potion: PotionKind;
  size: PotionSize;
  count: number;
  /** Bound to the character (a tutorial quest reward): never merges with unbound bottles. Missing = not bound. */
  bound?: true;
}

/**
 * Boss-only blacksmith materials: protection keeps the + level on a fail, enhance is needed from +11, lock keeps the
 * ticked lines through a reroll (owner 2026-12-02, lockTuning.ts).
 */
export type BlacksmithStone = 'protect' | 'enhance' | 'reroll_values' | 'reroll_stat' | 'drill' | 'lock' | 'reroll_main';
export const BLACKSMITH_STONES: BlacksmithStone[] = ['protect', 'enhance', 'reroll_values', 'reroll_stat', 'drill', 'lock', 'reroll_main'];
/**
 * Boss keys (Artifacts): one per boss, put into its summoner to open the boss room. They stack, sell,
 * trade and go on the market exactly like stones, so they share the stone stack (see BOSS_KEY in data/stones).
 */
export type BossKey = 'key_bear' | 'key_witch' | 'key_yeti' | 'key_heart' | 'key_crab' | 'key_captain' | 'key_ghost' | 'key_kraken';
export const BOSS_KEYS: BossKey[] = ['key_bear', 'key_witch', 'key_yeti', 'key_heart', 'key_crab', 'key_captain', 'key_ghost', 'key_kraken'];
/**
 * Quest keys from The Seeker: one per boss, bound to the character. They open the boss's room at ×1
 * without being used up, and vanish once that boss is killed. They can't leave the bag (no selling,
 * dropping, stash, trade or market), only move around in it. See isBound.
 */
export type QuestKey = 'qkey_bear' | 'qkey_witch' | 'qkey_yeti' | 'qkey_heart' | 'qkey_crab' | 'qkey_captain' | 'qkey_ghost' | 'qkey_kraken';
export const QUEST_KEYS: QuestKey[] = ['qkey_bear', 'qkey_witch', 'qkey_yeti', 'qkey_heart', 'qkey_crab', 'qkey_captain', 'qkey_ghost', 'qkey_kraken'];
/** Phoenix feathers: sold by the merchant, used to get up again where you fell in a boss room. Not on the market. */
export type ShopStone = 'phoenix';
/**
 * Consumables bought from the merchant (owner 2026-11-10: the return scroll). They share the stone stack too,
 * so they stack, sell, trade, go in the stash and on the market (under their own "ของใช้" tab).
 */
export type Consumable = 'return_scroll' | BuffScroll | 'megaphone' | 'mystery_box';
export const CONSUMABLES: Consumable[] = ['return_scroll', 'exp_scroll', 'drop_scroll', 'megaphone', 'mystery_box'];
/**
 * Timed boosts (owner 2026-11-12): EXP ×2 and drop chance ×2 for 30 minutes of play each. Rewards (daily
 * login, mail from the owner), never bought, so they are bound to the character like quest keys.
 */
export type BuffScroll = 'exp_scroll' | 'drop_scroll';
export const BUFF_SCROLLS: BuffScroll[] = ['exp_scroll', 'drop_scroll'];
/** Reward consumables, all bound: the buff scrolls and the megaphone (one server-wide announcement each). */
export const REWARD_ITEMS: Consumable[] = [...BUFF_SCROLLS, 'megaphone'];
/** Everything a stone stack can hold: blacksmith stones, boss keys, quest keys, phoenix feathers and consumables. */
export type BaseStoneKind = BlacksmithStone | BossKey | QuestKey | ShopStone | Consumable;
/**
 * An enhancement-orb cosmetic carried as a bag item (from the mystery box, owner 2026-11-22): its kind is the
 * orb's cosmetic id (`orb_<n>`, src/shared/orbItems.ts). It stacks, trades, goes in the stash and on the market
 * like a stone; clicking it gives the orb to the account. The merchant doesn't buy it.
 */
export type OrbStoneKind = `orb_${number}`;
/**
 * Everything a stone stack can hold: the fixed kinds (STONE_KINDS), orb items and monster cards (`card_<monster>`,
 * src/shared/data/cards.ts, plan docs/plans/card-system.md PR 1). Cards stack like stones (useStack), trade, go in the stash,
 * the mail and on the market like a stone, and sell to the merchant at their rarity's price (card tuning).
 */
export type StoneKind = BaseStoneKind | OrbStoneKind | CardId;
/** The fixed stone kinds (orb items are not listed: they come and go with the orbs made in /admin). */
export const STONE_KINDS: BaseStoneKind[] = [...BLACKSMITH_STONES, ...BOSS_KEYS, ...QUEST_KEYS, 'phoenix', ...CONSUMABLES];
export const isOrbStone = (k: unknown): k is OrbStoneKind => typeof k === 'string' && /^orb_[1-9]d{0,5}$/.test(k);
export const isBaseStone = (k: unknown): k is BaseStoneKind => (STONE_KINDS as unknown[]).includes(k);
/** A monster card carried as a bag item (not listed in STONE_KINDS, like orb items). */
export const isCardStone = (k: unknown): k is CardId => isCardId(k);
/** A stone kind read from a save or a message: a fixed kind, an orb item or a monster card. */
export const isStoneKind = (k: unknown): k is StoneKind => isBaseStone(k) || isOrbStone(k) || isCardId(k);
export const isBossKey = (k: StoneKind): k is BossKey => (BOSS_KEYS as StoneKind[]).includes(k);
export const isQuestKey = (k: StoneKind): k is QuestKey => (QUEST_KEYS as StoneKind[]).includes(k);
export const isConsumable = (k: StoneKind): k is Consumable => (CONSUMABLES as StoneKind[]).includes(k);
export const isBuffScroll = (k: StoneKind): k is BuffScroll => (BUFF_SCROLLS as StoneKind[]).includes(k);
/** Kinds bound to the character: quest keys and reward consumables (REWARD_ITEMS). */
// Floor 1 quest keys and quest rewards are no longer bound (owner 2026-11-24); the login/mail reward items still are.
export const isBoundKind = (k: StoneKind): boolean => (REWARD_ITEMS as StoneKind[]).includes(k);
/** A bound stack (isBoundKind, or marked bound: tutorial quest rewards): stays in its owner's bag. */
export const isBound = (e: BagEntry | null | undefined): boolean => (isStack(e) && e.bound === true) || (isStone(e) && isBoundKind(e.stone));

/** Stones of one kind sharing a bag slot (up to stoneStackMax in data/stones). */
export interface StoneStack {
  stone: StoneKind;
  count: number;
  /** Bound to the character (a tutorial quest reward): never merges with unbound stones. Missing = not bound. */
  bound?: true;
}

/** Anything a bag slot can hold. */
export type BagEntry = Item | PotionStack | StoneStack;
/** Bag entries that stack: potions and stones. */
export type Stack = PotionStack | StoneStack;

export function isPotion(e: BagEntry | null | undefined): e is PotionStack {
  return !!e && 'potion' in e;
}

export function isStone(e: BagEntry | null | undefined): e is StoneStack {
  return !!e && 'stone' in e;
}

export function isStack(e: BagEntry | null | undefined): e is Stack {
  return isPotion(e) || isStone(e);
}

/** Gear (anything that isn't a stack). */
export function isItem(e: BagEntry | null | undefined): e is Item {
  return !!e && !isStack(e);
}

/** Two stacks that may merge: the same potion kind and size, or the same stone, both bound or both not. */
export function sameStack(a: BagEntry | null | undefined, b: BagEntry | null | undefined): boolean {
  if (isStack(a) && isStack(b) && !a.bound !== !b.bound) return false;
  if (isPotion(a) && isPotion(b)) return a.potion === b.potion && a.size === b.size;
  if (isStone(a) && isStone(b)) return a.stone === b.stone;
  return false;
}
