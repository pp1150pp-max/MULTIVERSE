// Blacksmith stones: dropped by bosses (reroll stones rarely by other monsters too), stacked in the bag like potions.
// Boss keys (Artifacts) share the stone stack: they stack, sell, trade and list on the market the same way.
import { isBuffScroll, isCardStone, isConsumable, isOrbStone, RARITY_COLOR, type BaseStoneKind, type BossKey, type BuffScroll, type OrbStoneKind, type QuestKey, type StoneKind, type StoneStack } from '../types';
import { cosById } from './cosmetics';
import { CARD_GROUP_NAME, CARD_RARITY_NAME, cardFxLines, cardName, type CardId } from './cards';
import { cardDef, cardNum } from '../cardTuning';
import type { RerollKind } from './reroll';
import { currentBalance } from '../balance';
import { isRuleKind } from '../boundTuning';

/**
 * Most of one kind a bag or stash slot holds, for everything in the usable tab but mystery boxes: potions, stones,
 * keys, feathers, scrolls, cards, orbs (owner 2026-11-29: 20, /admin balance tab, card "กระเป๋า"). A stack saved
 * above it (the owner lowered the number) keeps its count: it just takes no more.
 */
export const useStack = (): number => currentBalance().useStack;
/** Mystery boxes stack higher (owner 2026-11-23: 100 per slot, fixed in code). */
export const MYSTERY_BOX_STACK = 100;
/** The seconds between two box openings by one player (owner 2026-11-23: 0.2 s, fixed in code, enforced by the server). */
export const BOX_OPEN_COOLDOWN = 0.2;
/** Most of this stone kind one bag or stash slot can hold. */
export const stoneStackMax = (k: StoneKind): number => (k === 'mystery_box' ? MYSTERY_BOX_STACK : useStack());
/** What the merchant pays per stone or key (owner: 1,000 G each). */
export const STONE_SELL = 1000;
/** Chance of each stone kind on every boss kill, rolled separately (owner: 10%). */
export const BOSS_STONE_CHANCE = 0.1;
/** Chance of each reroll stone kind on every other monster kill that can drop items, rolled separately (owner: 0.2%). */
export const MONSTER_STONE_CHANCE = 0.002;
/** Stones that other monsters can drop as well as bosses. */
export const MONSTER_STONES: StoneKind[] = ['reroll_values', 'reroll_stat'];
/** The stone each blacksmith reroll uses, one per reroll on top of the gold (owner). */
export const REROLL_STONE: Record<RerollKind, StoneKind> = { values: 'reroll_values', stat: 'reroll_stat', main: 'reroll_main' };

/** Each boss's key, by the boss's monster id (owner: one Artifact per boss). */
export const BOSS_KEY: Record<string, BossKey> = {
  forest_bear: 'key_bear',
  bog_witch: 'key_witch',
  yeti: 'key_yeti',
  volcano_heart: 'key_heart',
  cannon_crab: 'key_crab',
  pegleg_captain: 'key_captain',
  ghost_captain: 'key_ghost',
  kraken: 'key_kraken',
};
/** A phoenix feather at the merchant (owner: 1,000 G); it sells back for half, like potions. */
export const PHOENIX_PRICE = 1000;
/** Revives each player may use in a boss room, per key put in (owner: 3 × keys). */
export const REVIVES_PER_KEY = 3;

/** Each boss's quest key from The Seeker (bound to the character, see isBound). */
export const BOSS_QUEST_KEY: Record<string, QuestKey> = {
  forest_bear: 'qkey_bear',
  bog_witch: 'qkey_witch',
  yeti: 'qkey_yeti',
  volcano_heart: 'qkey_heart',
  cannon_crab: 'qkey_crab',
  pegleg_captain: 'qkey_captain',
  ghost_captain: 'qkey_ghost',
  kraken: 'qkey_kraken',
};
/** The Seeker's key quest: kill this many monsters of the boss's map (owner: 30). */
export const QUEST_KILLS = 30;
/** Said whenever a quest key would leave the bag. */
/** Chance that a monster from a boss's map drops that boss's key, also when it stands in the hub (owner: 1%, lowered to 0.3% on 2026-11-10). */
export const KEY_DROP_CHANCE = 0.003;

const BASE_NAME: Record<BaseStoneKind, string> = {
  protect: 'หินกันระดับลด',
  enhance: 'หินตีบวก',
  reroll_values: 'หินสุ่มค่า',
  reroll_stat: 'หินสุ่มสเตตัส',
  drill: 'หินเจาะรู',
  lock: 'หินกันเปลี่ยนสเตตัส',
  reroll_main: 'หินสุ่มค่าหลัก',
  key_bear: 'อุ้งเท้าหมี',
  key_witch: 'ลูกแก้วแม่มดหนอง',
  key_yeti: 'เขี้ยวเยติ',
  key_heart: 'แกนหัวใจลาวา',
  key_crab: 'ก้ามปูทอง',
  key_captain: 'เข็มทิศชี้ขุมทรัพย์',
  key_ghost: 'ระฆังเรือผี',
  key_kraken: 'ตาคราเคน',
  qkey_bear: 'อุ้งเท้าหมี (เควส)',
  qkey_witch: 'ลูกแก้วแม่มดหนอง (เควส)',
  qkey_yeti: 'เขี้ยวเยติ (เควส)',
  qkey_heart: 'แกนหัวใจลาวา (เควส)',
  qkey_crab: 'ก้ามปูทอง (เควส)',
  qkey_captain: 'เข็มทิศชี้ขุมทรัพย์ (เควส)',
  qkey_ghost: 'ระฆังเรือผี (เควส)',
  qkey_kraken: 'ตาคราเคน (เควส)',
  phoenix: 'ขนนกฟีนิกซ์',
  return_scroll: 'ม้วนคัมภีร์กลับเมือง',
  exp_scroll: 'ใบคูณ EXP 100%',
  drop_scroll: 'ใบคูณดรอป 100%',
  megaphone: 'โทรโข่ง',
  mystery_box: 'กล่องปริศนา',
};

const keyDesc = (boss: string, zone: string): string =>
  `กุญแจห้องบอส${boss} ใส่ที่แท่นเรียกบอสใน${zone} (ครั้งละ 1–10 อัน ยิ่งใส่มาก บอสยิ่งแรงและรางวัลยิ่งมาก)`;

// Floor 1's key quests come from The Seeker, floor 2's from the navigator in the harbour (plan 12.5).
const questDesc = (boss: string, giver = 'The Seeker'): string =>
  `กุญแจจาก ${giver}: เปิดห้องบอส${boss}ได้ระดับ ×1 ใช้แล้วหาย (ยกเลิกการเรียก = คืน) เทรด ขาย ฝากคลังได้`;

const BASE_DESC: Record<BaseStoneKind, string> = {
  protect: 'ใช้ตอนตีบวก: ถ้าล้มเหลว ระดับจะไม่ลด (ใช้ 1 ก้อนต่อครั้ง)',
  enhance: 'วัตถุดิบตีบวกตั้งแต่ +11 ขึ้นไป (ใช้ 1 ก้อนต่อครั้ง)',
  reroll_values: 'ใช้ตอนสุ่มค่าตัวเลขที่ช่างตีเหล็ก (ใช้ 1 ก้อนต่อครั้ง)',
  reroll_stat: 'ใช้ตอนสุ่มสเตตัสที่ช่างตีเหล็ก (ใช้ 1 ก้อนต่อครั้ง)',
  drill: 'ใช้ตอนเจาะรูอุปกรณ์ที่ช่างตีเหล็ก (ใช้ 1 ก้อนต่อครั้ง) · เจาะได้ครั้งเดียวต่อชิ้น ได้ 0–2 ช่องสำหรับเสียบการ์ด',
  lock: 'ใช้ตอนสุ่มสเตตัส/สุ่มค่าตัวเลข/สุ่มค่าหลักที่ช่างตีเหล็ก: ติ๊ก 🔒 หน้าแถวที่ไม่อยากให้เปลี่ยน · ยิ่งล็อกหลายแถว ยิ่งใช้หินและทองมากขึ้นแบบทวีคูณ',
  reroll_main: 'ใช้ตอนสุ่มค่าหลักที่ช่างตีเหล็ก (ใช้ 1 ก้อนต่อครั้ง) · เปลี่ยนชนิดสเตตัสของค่าหลัก 1 แถว',
  key_bear: keyDesc('หมี', 'ป่ามรกต'),
  key_witch: keyDesc('แม่มดหนอง', 'หนองน้ำหมอก'),
  key_yeti: keyDesc('เยติ', 'ดินแดนหิมะ'),
  key_heart: keyDesc('หัวใจภูเขาไฟ', 'เกาะภูเขาไฟ'),
  key_crab: keyDesc('ปูยักษ์กระดองปืนใหญ่', 'หาดเรือแตก'),
  key_captain: keyDesc('กัปตันขาไม้', 'อ่าวลักลอบ'),
  key_ghost: keyDesc('กัปตันผีเรือคนตาย', 'สุสานเรือผี'),
  key_kraken: keyDesc('คราเคน', 'วังวนกลางทะเล'),
  qkey_bear: questDesc('หมี'),
  qkey_witch: questDesc('แม่มดหนอง'),
  qkey_yeti: questDesc('เยติ'),
  qkey_heart: questDesc('หัวใจภูเขาไฟ'),
  qkey_crab: questDesc('ปูยักษ์กระดองปืนใหญ่', 'นักเดินเรือแห่งมิติ'),
  qkey_captain: questDesc('กัปตันขาไม้', 'นักเดินเรือแห่งมิติ'),
  qkey_ghost: questDesc('กัปตันผีเรือคนตาย', 'นักเดินเรือแห่งมิติ'),
  qkey_kraken: questDesc('คราเคน', 'นักเดินเรือแห่งมิติ'),
  phoenix: 'ใช้ตอนล้มในห้องบอส: ฟื้นตรงที่ล้มด้วย HP/MP ครึ่งหนึ่ง (1 อันต่อครั้ง ใช้ได้สูงสุด 3 ครั้งต่อกุญแจที่ใส่)',
  return_scroll: 'ร่าย 3 วินาทีแล้ววาร์ปกลับกลางเมืองของชั้นที่อยู่ (ปุ่ม G หรือคลิก) · โดนโจมตี เดิน ตี หรือใช้สกิลระหว่างร่าย = ยกเลิก ม้วนไม่หาย',
  exp_scroll: 'คลิกเพื่อใช้: EXP ที่ได้ ×2 (รวมส่วนแบ่งปาร์ตี้และตอนเปิด Auto) นาน 30 นาทีที่ออนไลน์ · ใช้ซ้อนได้ บวกเวลาเพิ่ม สูงสุด 5 ชั่วโมง',
  drop_scroll: 'คลิกเพื่อใช้: โอกาสดรอปไอเทม ยา หิน และกุญแจ ×2 (ไม่รวมทอง) นาน 30 นาทีที่ออนไลน์ · นับใบของคนที่ได้สิทธิ์เก็บของ · ใช้ซ้อนได้ บวกเวลาเพิ่ม สูงสุด 5 ชั่วโมง',
  megaphone: 'คลิกเพื่อใช้: พิมพ์ข้อความไม่เกิน 100 ตัว ประกาศขึ้นกลางจอถึงผู้เล่นทุกคนในเซิร์ฟเวอร์ · ทั้งเซิร์ฟเวอร์ประกาศได้ 1 ครั้งต่อ 30 วินาที ถ้าติดคิว โทรโข่งไม่หาย',
  mystery_box: 'คลิกเพื่อเปิด 1 กล่อง · คลิกขวา: เปิดทั้งกอง — สุ่มได้อุปกรณ์ หิน กุญแจบอส ของใช้ ทอง หรือลูกแก้วตีบวก (ต้องมีที่ว่างในกระเป๋า)',
};

const BASE_COLOR: Record<BaseStoneKind, string> = {
  protect: '#6fd8ff',
  enhance: '#ff9a2e',
  reroll_values: '#ffd34a',
  reroll_stat: '#b67cff',
  drill: '#7fd4c8',
  lock: '#ff8fc8',
  reroll_main: '#ff9a4a',
  key_bear: '#9ad86a',
  key_witch: '#6fd8b0',
  key_yeti: '#cfeeff',
  key_heart: '#ff6a3a',
  key_crab: '#ffc94a',
  key_captain: '#e8b04a',
  key_ghost: '#7fe0d0',
  key_kraken: '#b07ae8',
  qkey_bear: '#9ad86a',
  qkey_witch: '#6fd8b0',
  qkey_yeti: '#cfeeff',
  qkey_heart: '#ff6a3a',
  qkey_crab: '#ffc94a',
  qkey_captain: '#e8b04a',
  qkey_ghost: '#7fe0d0',
  qkey_kraken: '#b07ae8',
  phoenix: '#ff9a3a',
  return_scroll: '#5fe0d0',
  exp_scroll: '#7ee06a',
  drop_scroll: '#ffc23a',
  megaphone: '#ffb347',
  mystery_box: '#e07aff',
};

/** An orb item's orb (undefined once the orb was taken out of the shop list in /admin). */
const orbOf = (k: OrbStoneKind) => {
  const c = cosById(k);
  return c?.slot === 'orb' ? c : undefined;
};
export const ORB_STONE_COLOR = '#9ad0ff';
export const orbStoneName = (k: OrbStoneKind): string => `ลูกแก้ว ${orbOf(k)?.name ?? '(ถูกนำออกแล้ว)'}`;
const orbStoneDesc = (k: OrbStoneKind): string =>
  orbOf(k)
    ? 'คลิกเพื่อใช้: ได้หน้าตาลูกแก้วตีบวกนี้เข้าบัญชี (สวมได้ที่กระเป๋าแฟชั่น) · ถ้ามีอยู่แล้วใช้ไม่ได้ เก็บไว้เทรดหรือขายในตลาดได้ · ขายให้พ่อค้าไม่ได้'
    : 'ลูกแก้วนี้ถูกนำออกจากเกมแล้ว ใช้ไม่ได้';

/** How to socket a card (owner 2026-11-26: clicked in the bag, anywhere). */
export const CARD_HOW = 'คลิกการ์ดเพื่อเสียบลงอุปกรณ์ที่เจาะรูแล้ว (เจาะรูได้ที่ช่างตีเหล็ก)';
/** A card item's description, from the card tuning (the group and effects the owner set on the /admin card tab). */
const cardStoneDesc = (k: CardId): string => {
  const d = cardDef(k);
  if (!d) return '';
  return `การ์ดมอนสเตอร์ระดับ${CARD_RARITY_NAME[d.rarity]} · ${cardFxLines(d.fx).join(' · ')} · ใส่ได้: ${CARD_GROUP_NAME[d.group]} · ${CARD_HOW}`;
};
/** A card item's colour: its rarity's. */
const cardStoneColor = (k: CardId): string => RARITY_COLOR[cardDef(k)?.rarity ?? 'rare'];

/**
 * The fixed kinds' values, and for an orb item (any `orb_<n>` key) or a card item (`card_<monster>`) the value worked out
 * from the orb or the card.
 */
const withOrbs = (base: Record<BaseStoneKind, string>, orb: (k: OrbStoneKind) => string, card: (k: CardId) => string): Record<StoneKind, string> =>
  new Proxy(base as Record<StoneKind, string>, { get: (t, k) => (isOrbStone(k) ? orb(k) : isCardStone(k) ? card(k) : Reflect.get(t, k)) });

export const STONE_NAME = withOrbs(BASE_NAME, orbStoneName, cardName);
export const STONE_DESC = withOrbs(BASE_DESC, orbStoneDesc, cardStoneDesc);
export const STONE_COLOR = withOrbs(BASE_COLOR, () => ORB_STONE_COLOR, cardStoneColor);

/** "ก้อน" for stones, "อัน" for keys and feathers, "ม้วน" for the return scroll, "ใบ" for cards (checked first: card_ghost_monkey contains "key_"). */
export const stoneUnit = (k: StoneKind): string => (isCardStone(k) ? 'ใบ' : isOrbStone(k) ? 'ลูก' : k === 'mystery_box' ? 'กล่อง' : k === 'return_scroll' ? 'ม้วน' : isBuffScroll(k) ? 'ใบ' : k === 'megaphone' ? 'อัน' : k.includes('key_') || k === 'phoenix' ? 'อัน' : 'ก้อน');

/** Return scroll: the merchant's price (owner: 500 G) and how long it takes to cast (owner: 3 s). */
export const RETURN_SCROLL_PRICE = 500;
export const RETURN_CAST = 3;

/** What the merchant pays for one: shop items (feather, consumables) half their shop price, stones and keys STONE_SELL. */
export function stoneSellPrice(k: StoneKind): number {
  if (k === 'phoenix') return PHOENIX_PRICE / 2;
  // Cards: their rarity's price on the /admin card tab (sell_rare / sell_epic / sell_legendary).
  if (isCardStone(k)) {
    const d = cardDef(k);
    return d ? cardNum(`sell_${d.rarity}`) : 0;
  }
  // Orb items are sold on the market or traded, never to the merchant.
  if (isOrbStone(k)) return 0;
  // Bound rewards: what /admin lets the merchant pay (boundTuning.ts; 0 = not for sale).
  if (isRuleKind(k)) return currentBalance().boundItems[k].sell;
  return isConsumable(k) ? Math.floor(RETURN_SCROLL_PRICE / 2) : STONE_SELL;
}

export function stoneStackValue(s: StoneStack): number {
  return stoneSellPrice(s.stone) * s.count;
}

/** A buff scroll's boost (owner 2026-11-12: +100% = ×2), what one scroll adds (30 min) and the most that can be stored (5 h), in seconds of play. */
export const BUFF_MULT = 2;
export const BUFF_TIME = 30 * 60;
export const BUFF_MAX = 5 * 60 * 60;
/** Short label of each buff on the HUD. */
export const BUFF_LABEL: Record<BuffScroll, string> = { exp_scroll: 'EXP ×2', drop_scroll: 'ดรอป ×2' };

/** Buff time left as "1 ชม. 05 นาที" / "12 นาที". */
export function fmtBuff(sec: number): string {
  const m = Math.ceil(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)} ชม. ${String(m % 60).padStart(2, '0')} นาที` : `${m} นาที`;
}

/** Megaphone (owner 2026-11-12): longest message, and one announcement this often across the whole server. */
export const MEGAPHONE_MAX = 100;
export const MEGAPHONE_EVERY_MS = 30_000;

/** A megaphone message cleaned the way chat is (control characters out, trimmed), or why it can't be sent. */
export function megaphoneText(raw: unknown): { text: string } | { error: string } {
  if (typeof raw !== 'string') return { error: 'ข้อความไม่ถูกต้อง' };
  const text = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!text) return { error: 'พิมพ์ข้อความก่อนใช้โทรโข่ง' };
  if ([...text].length > MEGAPHONE_MAX) return { error: `ข้อความยาวได้ไม่เกิน ${MEGAPHONE_MAX} ตัว` };
  return { text };
}
