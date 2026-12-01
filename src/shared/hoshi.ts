// Hoshi, the game's mascot and tutor (owner 2026-11-30, docs/systems/hoshi.md): a tiny fairy who peeks out of her own speech
// frame to teach the game, react to what happens to the player and read the owner's announcements. Everything she says and
// when is set in /admin (tab "โฮชิ"), saved with the balance settings: only what differs from the code.
// Browser-only behaviour; the server only stores and checks these settings.

/** Her expressions (sprites/paper/mascot/exp_<id>.png). */
export const HOSHI_EMOS = [
  { id: 'happy', label: 'ดีใจ' },
  { id: 'think', label: 'คิด' },
  { id: 'surprised', label: 'ตกใจ' },
  { id: 'cheer', label: 'เชียร์' },
  { id: 'sad', label: 'เศร้า' },
  { id: 'worried', label: 'กังวล' },
  { id: 'starry', label: 'ตาเป็นประกาย' },
  { id: 'proud', label: 'ภูมิใจ' },
  { id: 'cry', label: 'ร้องไห้โฮ' },
  { id: 'pout', label: 'งอน' },
] as const;
export type HoshiEmo = (typeof HOSHI_EMOS)[number]['id'];
const EMO_IDS = new Set<string>(HOSHI_EMOS.map((e) => e.id));

/** The parts that can be switched off one by one. */
export const HOSHI_PARTS = [
  { id: 'tour', label: 'สอนตอนเริ่ม (ตัวละครเข้าเกมครั้งแรก)' },
  { id: 'topics', label: 'อธิบายระบบตอนเปิดหน้าต่างครั้งแรก' },
  { id: 'help', label: 'ปุ่มรูปโฮชิที่หัวหน้าต่าง (กดดูคำอธิบายซ้ำ)' },
  { id: 'events', label: 'ตอบสนองเหตุการณ์ (ตาย ตีบวก เลเวลอัป ฯลฯ)' },
  { id: 'announce', label: 'อ่านประกาศจากแอดมินแทนแบนเนอร์' },
] as const;
export type HoshiPart = (typeof HOSHI_PARTS)[number]['id'];

/** Numbers: [code value, min, max, label]. */
export const HOSHI_NUMS = {
  showSec: [5, 1, 30, 'กรอบเหตุการณ์ค้างกี่วินาที (ประกาศและคำอธิบายค้างจนกดปิด)'],
  width: [420, 260, 720, 'ความกว้างกรอบคำพูด (px)'],
  annWidth: [560, 300, 800, 'ความกว้างกรอบประกาศ (px)'],
  fontPx: [17, 12, 26, 'ขนาดตัวอักษร (px)'],
  size: [100, 50, 200, 'ขนาดตัวโฮชิ (%)'],
  forgeFrom: [7, 1, 20, 'ตีบวกเริ่มพูดตั้งแต่ +'],
  hpLowPct: [25, 5, 80, 'HP ต่ำกว่ากี่ % ถึงเตือน'],
  tipGearGap: [5, 1, 30, 'คำแนะนำตอนตาย: อุปกรณ์เลเวลต่ำกว่าตัวละครกี่เลเวลถึงแนะนำหาของใหม่'],
  tipForgeBelow: [5, 1, 20, 'คำแนะนำตอนตาย: อาวุธตีบวกต่ำกว่า + เท่าไหร่ถึงแนะนำตีบวก'],
} as const;
export type HoshiNum = keyof typeof HOSHI_NUMS;

/**
 * One thing she can say. `text`: pages split by a new line. Placeholders filled by the game:
 * {lv} level, {item} item name, {n} forge level, {boss} boss name, {map} map name, {why} why Auto stopped.
 */
export interface HoshiRowDef { id: string; label: string; emo: HoshiEmo; text: string; cd?: number }

/** Reactions to what happens to the player (cd = seconds before the same one can come again). */
export const HOSHI_EVENTS: HoshiRowDef[] = [
  { id: 'ev.die', label: 'ตาย', emo: 'sad', text: 'โอ๊ย… ล้มซะแล้ว ไม่เป็นไรนะนักเดินทาง ลุกขึ้นมาใหม่ได้เสมอ', cd: 60 },
  { id: 'ev.lvl', label: 'เลเวลอัป', emo: 'cheer', text: 'เลเวล {lv} แล้ว! นักเดินทางเก่งขึ้นทุกวันเลย', cd: 30 },
  { id: 'ev.forgeOk', label: 'ตีบวกติด (ตั้งแต่ +ที่ตั้งไว้)', emo: 'cheer', text: 'ติดแล้ว! +{n} เลย สุดยอด!', cd: 0 },
  { id: 'ev.forgeFail', label: 'ตีบวกไม่ติด ระดับไม่ลด', emo: 'think', text: 'อืม… รอบหน้าต้องติดแน่ โฮชิเชื่อ', cd: 20 },
  { id: 'ev.forgeDown', label: 'ตีบวกระดับลด', emo: 'cry', text: 'ฮือออ… ระดับลดเหลือ +{n} แล้ว', cd: 0 },
  { id: 'ev.rare', label: 'ได้ของระดับตำนาน', emo: 'starry', text: 'ว้าว! {item}! ของดีมาก เก็บดี ๆ นะ', cd: 10 },
  { id: 'ev.hpLow', label: 'HP ต่ำ', emo: 'worried', text: 'เลือดเหลือน้อยแล้ว! กินยาเร็ว!', cd: 60 },
  { id: 'ev.bagFull', label: 'กระเป๋าเต็ม', emo: 'pout', text: 'ชิ! กระเป๋าเต็มแล้ว ไปขายหรือฝากคลังกันเถอะ', cd: 300 },
  { id: 'ev.autoOff', label: 'Auto หยุดเอง', emo: 'think', text: 'Auto หยุดแล้วนะ {why}', cd: 30 },
  { id: 'ev.bossSpawn', label: 'บอสโผล่', emo: 'worried', text: '{boss} มาแล้ว! ระวังท่าของมันนะ', cd: 30 },
  { id: 'ev.newMap', label: 'เข้าแมพใหม่ครั้งแรก', emo: 'starry', text: 'ที่นี่คือ {map}! ระวังตัวด้วยนะนักเดินทาง', cd: 0 },
  { id: 'ev.floor2', label: 'ขึ้นชั้น 2 ครั้งแรก', emo: 'starry', text: 'ท่าเรือมิติ! มิติใหม่ทั้งชั้นเลย ไปสำรวจกัน!', cd: 0 },
];

/** The first-time tour: where she points (CSS selectors, the first one on screen wins) and what she says. */
export interface HoshiTourDef extends HoshiRowDef { target: string[]; pose: 'talk' | 'right' | 'up' | 'down' }
export const HOSHI_TOUR: HoshiTourDef[] = [
  { id: 'tour.hello', label: 'ทักทาย', emo: 'happy', pose: 'talk', target: [], text: 'สวัสดี นักเดินทาง! โฮชิเป็นภูติที่ตามแสงสีทองมาหานักเดินทาง จะคอยนำทางข้ามมิติเอง' },
  { id: 'tour.walk', label: 'เดิน', emo: 'happy', pose: 'talk', target: [], text: 'คลิกที่พื้นเพื่อเดินนะ (มือถือใช้จอยซ้ายล่าง)' },
  { id: 'tour.attack', label: 'โจมตี', emo: 'cheer', pose: 'talk', target: [], text: 'เห็นมอนไหม คลิกที่มันเพื่อโจมตี หรือกดปุ่มโจมตีก็ได้' },
  { id: 'tour.skills', label: 'แถบสกิล', emo: 'think', pose: 'down', target: ['#skillbar'], text: 'สกิลอยู่ตรงนี้ กด Q E R หรือแตะปุ่ม' },
  { id: 'tour.hp', label: 'เลือดและมานา', emo: 'worried', pose: 'down', target: ['#orb-hp'], text: 'ลูกแก้วแดงคือเลือด ลูกแก้วฟ้าคือมานา ใกล้หมดเมื่อไหร่ใช้ยานะ' },
  { id: 'tour.auto', label: 'ปุ่ม AUTO', emo: 'happy', pose: 'right', target: ['.top-icon[data-entry="auto"]', '#btn-auto'], text: 'กด AUTO แล้วตัวละครจะฟาร์มให้เองเลย สบายมาก!' },
  { id: 'tour.menu', label: 'ปุ่มเมนู', emo: 'cheer', pose: 'right', target: ['.top-icon[data-entry="menu"]'], text: 'ระบบอื่น ๆ อยู่ในเมนู สงสัยอะไรกดรูปโฮชิที่หัวหน้าต่างได้เลย ไปผจญภัยกัน!' },
];

/**
 * Tips after dying (owner 2026-12-01: "ถ้าตัวละครตาย ให้แนะนำด้วยว่า ต้องทำอะไรเพิ่มให้เก่งขึ้น"): one comes as the death line's
 * last page, chosen from the player's character: a random one of those whose `when` is true, else a random `always` one.
 * Each has its own icon: sprites/paper/mascot/tip_<key>.png (art brief art_templates/mascot/TIPS_ICONS.md); until that file
 * exists the game shows `ico` (a picture already in the game) or the emoji.
 */
export type HoshiTipWhen = 'skills' | 'gear' | 'forge' | 'party' | 'potion' | 'sets' | 'always';
export interface HoshiTipDef extends HoshiRowDef { when: HoshiTipWhen; key: string; ico?: string; emoji: string }
export const HOSHI_TIPS: HoshiTipDef[] = [
  { id: 'tip.skills', key: 'skills', when: 'skills', label: 'มีแต้มสกิลเหลือ', emo: 'think', ico: 'paper/ui/ico_skills', emoji: '✨', text: 'ยังมีแต้มสกิลเหลือ {pts} แต้มนะ! เปิดหน้าต่างสกิลแล้วเรียนหรืออัปแรงก์สกิลก่อน' },
  { id: 'tip.gear', key: 'gear', when: 'gear', label: 'อุปกรณ์เก่า/ช่องว่าง', emo: 'think', ico: 'paper/ui/ico_bag', emoji: '🛡️', text: 'อุปกรณ์บางชิ้นเก่าไปแล้ว หรือยังว่างอยู่ ลองฟาร์มหาของใหม่ หรือหาซื้อในตลาดดูนะ' },
  { id: 'tip.forge', key: 'forge', when: 'forge', label: 'อาวุธยังตีบวกน้อย', emo: 'think', emoji: '🔨', text: 'ลองเอาอาวุธไปตีบวกที่ช่างตีเหล็กดูสิ ยิ่งบวกสูงยิ่งแรงขึ้นเยอะเลย' },
  { id: 'tip.party', key: 'party', when: 'party', label: 'ยังไม่มีปาร์ตี้', emo: 'cheer', ico: 'paper/ui/ico_party', emoji: '🤝', text: 'ไปกันหลายคนสบายกว่านะ! ตั้งปาร์ตี้ได้ที่หน้าต่างปาร์ตี้เลย' },
  { id: 'tip.potion', key: 'potion', when: 'potion', label: 'ยาเลือดหมด', emo: 'worried', emoji: '🧪', text: 'ยาเลือดหมดแล้ว! ซื้อยาที่ร้านพ่อค้าติดตัวไว้เยอะ ๆ นะ' },
  { id: 'tip.sets', key: 'sets', when: 'sets', label: 'เซ็ตไอเทม (Lv41+)', emo: 'starry', emoji: '👑', text: 'ชั้น 2 มีเซ็ตไอเทม ใส่ชิ้นในเซ็ตเดียวกันครบ 3 / 6 / 9 ชิ้นได้โบนัสเพิ่มนะ' },
  { id: 'tip.dodge', key: 'dodge', when: 'always', label: 'แดชหลบท่า', emo: 'think', emoji: '💨', text: 'เห็นวงเตือนบนพื้นเมื่อไหร่ กดแดชหลบออกมาก่อนนะ หลบได้จังหวะพอดีแรงขึ้นด้วย' },
  { id: 'tip.cards', key: 'cards', when: 'always', label: 'เสียบการ์ด', emo: 'starry', emoji: '🃏', text: 'เจาะรูอุปกรณ์ที่ช่างตีเหล็ก แล้วเสียบการ์ดจากมอนสเตอร์ ช่วยให้แรงขึ้นนะ' },
  { id: 'tip.daily', key: 'daily', when: 'always', label: 'เควสรายวัน', emo: 'happy', ico: 'paper/ui/ico_daily', emoji: '📜', text: 'ทำเควสรายวันกับรายสัปดาห์ ได้ทองกับหินตีบวกทุกวันเลยนะ' },
  { id: 'tip.auto', key: 'auto', when: 'always', label: 'ตั้งค่า Auto', emo: 'happy', ico: 'paper/ui/ico_autoset', emoji: '⚙️', text: 'ตั้งค่า Auto ได้ว่ายาหมดแล้วให้ทำอะไร จะได้ไม่ล้มตอนฟาร์มนะ' },
];

/** One topic per window: explained the first time it opens, and again from the Hoshi button on its head. */
/** alt = the same window as drawn inside the NPC talk window (src/client/npcDialog.ts), when it has its own element. */
export interface HoshiTopicDef extends HoshiRowDef { win: string; alt?: string }
export const HOSHI_TOPICS: HoshiTopicDef[] = [
  { id: 'topic.bag', label: 'กระเป๋า', win: 'inventory', emo: 'happy', text: 'นี่คือกระเป๋า! แท็บแรกเก็บของสวมใส่ แท็บที่สองเก็บของใช้ เช่น ยา หิน กุญแจ\nคลิกของเพื่อสวม ช่องรอบตัวละครคือของที่สวมอยู่\nชี้ที่ของค้างไว้ดูค่าได้ กดปุ่มเรียงให้ของเป็นระเบียบนะ' },
  { id: 'topic.skills', label: 'สกิล', win: 'skills-win', emo: 'think', text: 'เลเวลอัปแล้วได้แต้มสกิล กดดาวเพื่อเรียนสกิล\nใส่สกิลในช่อง Q E R ส่วนพาสซีฟใส่ช่องพาสซีฟ\nเปลี่ยนสกิลได้ตอนไม่ได้สู้ และคืนแต้มมาลงใหม่ได้ด้วยนะ' },
  { id: 'topic.auto', label: 'ตั้งค่า Auto', win: 'auto-settings', emo: 'happy', text: 'Auto ฟาร์มให้เองเลย\nตั้งได้ว่าจะเก็บอะไรก่อน ยาหมดหรือกระเป๋าเต็มแล้วทำอะไร' },
  { id: 'topic.shop', label: 'ร้านพ่อค้า', win: 'shop', alt: 'npc-shop-pane', emo: 'happy', text: 'ร้านพ่อค้าขายยาและม้วนกลับเมือง\nของที่ไม่ใช้ขายคืนพ่อค้าได้นะ' },
  { id: 'topic.stash', label: 'คลัง', win: 'stash', emo: 'happy', text: 'คลังใช้ร่วมกันทุกตัวละครในบัญชี ฝากของกับทองไว้ได้' },
  { id: 'topic.forge', label: 'ช่างตีเหล็ก', win: 'forge', emo: 'think', text: 'ช่างตีเหล็กตีบวก สุ่มค่า และสุ่มสเตตัสให้ของได้\nยิ่งตีบวกสูงยิ่งแรง มีหินช่วยตีบวกด้วยนะ' },
  { id: 'topic.market', label: 'ตลาด', win: 'market', emo: 'happy', text: 'ตลาดให้ซื้อขายของกับผู้เล่นคนอื่น\nของที่ขายได้ เงินรอรับที่นายหน้าตลาดนะ' },
  { id: 'topic.map', label: 'แผนที่', win: 'fullmap', emo: 'starry', text: 'แผนที่ใหญ่! คลิกขวา (มือถือแตะ) แมพที่อยากไป ตัวละครจะเดินไปเอง\nแมพที่ยังไปไม่ได้จะเป็นสีเทา' },
  { id: 'topic.party', label: 'ปาร์ตี้', win: 'party-win', emo: 'cheer', text: 'ปาร์ตี้ได้ 3 คน ไปลุยด้วยกันสนุกกว่าเยอะ\nชวนเพื่อนจากหน้าต่างเพื่อนได้เลยนะ' },
  { id: 'topic.friends', label: 'เพื่อน', win: 'friends-win', emo: 'happy', text: 'เพิ่มเพื่อนได้ 50 คน บล็อกคนที่ไม่อยากคุยได้\nกระซิบหาใครก็ได้ที่ออนไลน์' },
  { id: 'topic.trade', label: 'เทรด', win: 'trade-win', emo: 'think', text: 'ใส่ของกับทองแล้วกดยืนยันทั้งคู่\nแก้ข้อเสนอเมื่อไหร่ กดยืนยันใหม่อีกทีนะ' },
  { id: 'topic.mail', label: 'จดหมาย', win: 'mail-win', emo: 'happy', text: 'รางวัลส่วนใหญ่มาทางจดหมาย กดรับของแนบได้เลย\nรีบเปิดรับของดี ๆ กันนะ' },
  { id: 'topic.daily', label: 'ล็อกอินรายวัน', win: 'daily-win', emo: 'happy', text: 'เข้าเกมทุกวันได้ของทุกวัน ส่งทางจดหมายเอง\nพลาดวันไหน ชดเชยฟรีได้เดือนละ 3 วัน' },
  { id: 'topic.dquests', label: 'เควสรายวัน', win: 'dquest-win', emo: 'happy', text: 'เควสรายวันนับเอง ไม่ต้องกดรับ ครบแล้วได้รางวัลทางจดหมาย' },
  { id: 'topic.cash', label: 'แคชช็อป', win: 'cash-win', emo: 'starry', text: 'ร้านคริสตัลมิติ มีของแต่งตัว ใบคูณ และอื่น ๆ' },
  { id: 'topic.room', label: 'ห้องบอส', win: 'room-win', emo: 'worried', text: 'นี่คือแท่นเรียกบอส ใส่กุญแจแล้วบอสจะออกมา\nใส่กุญแจหลายอัน บอสแรงขึ้นแต่รางวัลมากขึ้น\nขนนกฟีนิกซ์ช่วยชุบในห้องบอสได้ ซื้อติดตัวไว้นะ' },
];

/** How she reads the owner's announcements: the picture and on/off (the text is the announcement; this one is only a sample for /admin). */
export const HOSHI_ANNOUNCE: HoshiRowDef = { id: 'ann.read', label: 'ประกาศจากแอดมิน', emo: 'happy', text: 'เซิร์ฟเวอร์จะปิดปรับปรุงคืนนี้ 23:00–01:00 น. ระหว่างนั้นเข้าเกมไม่ได้นะ' };

/** Pressing "ออกจากระบบ" (owner 2026-12-01: โฮชิทำหน้าสงสาร ถามว่าจะไปแล้วจริง ๆ หรอ): buttons อยู่ต่อ / ไปจริง ๆ. Off = straight out. */
export const HOSHI_LEAVE: HoshiRowDef = { id: 'leave.ask', label: 'กดออกจากระบบ', emo: 'cry', text: 'จะไปแล้วจริง ๆ หรอ… อยู่เล่นกับโฮชิอีกนิดนะ นะ นะ' };
export const HOSHI_LEAVE_BUTTONS = ['อยู่ต่อ', 'ไปจริง ๆ'] as const;

export const HOSHI_ROWS: HoshiRowDef[] = [...HOSHI_EVENTS, ...HOSHI_TIPS, ...HOSHI_TOUR, ...HOSHI_TOPICS, HOSHI_ANNOUNCE, HOSHI_LEAVE];

/** What the browser knows about the player for choosing a tip. */
export interface HoshiTipFacts { level: number; skillPoints: number; emptySlots: number; oldestGear: number; weaponPlus: number; inParty: boolean; hpPotions: number }
/** The tips that fit this player (on, and their `when` true), else the `always` ones that are on. */
export function hoshiTipsFor(cfg: HoshiConfig, f: HoshiTipFacts): HoshiTipDef[] {
  const on = HOSHI_TIPS.filter((t) => cfg.rows[t.id]?.on);
  const fits = (w: HoshiTipWhen): boolean => {
    switch (w) {
      case 'skills': return f.skillPoints > 0;
      case 'gear': return f.emptySlots > 0 || f.oldestGear <= f.level - cfg.nums.tipGearGap;
      case 'forge': return f.weaponPlus < cfg.nums.tipForgeBelow;
      case 'party': return !f.inParty;
      case 'potion': return f.hpPotions <= 0;
      case 'sets': return f.level >= 41;
      default: return false;
    }
  };
  const mine = on.filter((t) => t.when !== 'always' && fits(t.when));
  return mine.length ? mine : on.filter((t) => t.when === 'always');
}

// ------------------------------------------------------------------ her pictures (owner 2026-11-30: "ให้เลือกได้ด้วยว่าจะเอารูปไหน")

/** Every picture of her (sprites/paper/mascot/<id>.png) a line can use. */
export const HOSHI_PICS = [
  { id: 'peek_happy', label: 'เกาะขอบ ดีใจ' },
  { id: 'peek_think', label: 'เกาะขอบ คิด' },
  ...HOSHI_EMOS.map((e) => ({ id: `exp_${e.id}`, label: e.label })),
  { id: 'point_talk', label: 'ท่าพูด' },
  { id: 'point_right', label: 'ชี้ขวา' },
  { id: 'point_up', label: 'ชี้ขึ้น' },
  { id: 'point_down', label: 'ชี้ลง' },
] as const;
/** The tour's whole floating figure: not the peeking poses (they are cut at the frame's edge). */
export const isTourRow = (id: string): boolean => id.startsWith('tour.');
export const hoshiPicsFor = (id: string): (typeof HOSHI_PICS)[number][] => HOSHI_PICS.filter((p) => !isTourRow(id) || !p.id.startsWith('peek_'));
/** The picture peeking out of the frame: the chosen one, else her peeking pose for happy / thinking, else that expression. */
export const hoshiPeekPic = (r: { emo: HoshiEmo; pic: string }): string => r.pic || (r.emo === 'happy' || r.emo === 'think' ? `peek_${r.emo}` : `exp_${r.emo}`);
/** The tour's floating figure: the chosen one, else her pointing pose for that step. */
export const hoshiFigurePic = (r: { pic: string }, pose: HoshiTourDef['pose']): string => r.pic || `point_${pose}`;
/** "🎮 ลองในเกม" on /admin tab "โฮชิ": the unsaved settings and the line to say, for the game tab it opens (?hoshiTry=1, localStorage). */
export const HOSHI_TRY_KEY = 'mv_hoshi_try';
export interface HoshiTry { cfg: HoshiConfig; row: string }
/** Sample values for the {placeholders} in /admin previews and "ลองในเกม". */
export const HOSHI_SAMPLE_VARS: Record<string, string | number> = { pts: 3, lv: 36, n: 8, item: 'ดาบเพลิงตำนาน', boss: 'ปูยักษ์กระดองปืนใหญ่', map: 'ป่ามรกต', why: 'ยาหมดแล้ว' };
const ROW = new Map(HOSHI_ROWS.map((r) => [r.id, r]));
/** The longest page /admin takes, and pages per row. */
export const HOSHI_PAGE_LEN = 200;
export const HOSHI_PAGES = 6;

/** pic = a HOSHI_PICS id, '' = from the expression (the code's look). */
export interface HoshiRow { on: boolean; emo: HoshiEmo; text: string; cd: number; pic: string }
export interface HoshiConfig {
  on: boolean;
  parts: Record<HoshiPart, boolean>;
  nums: Record<HoshiNum, number>;
  rows: Record<string, HoshiRow>;
}
export interface HoshiRowTuning { on?: boolean; emo?: HoshiEmo; text?: string; cd?: number; pic?: string }
export interface HoshiTuning {
  on?: boolean;
  parts?: Partial<Record<HoshiPart, boolean>>;
  nums?: Partial<Record<HoshiNum, number>>;
  rows?: Record<string, HoshiRowTuning>;
}

export function codeHoshi(): HoshiConfig {
  return {
    on: true,
    parts: Object.fromEntries(HOSHI_PARTS.map((p) => [p.id, true])) as Record<HoshiPart, boolean>,
    nums: Object.fromEntries(Object.entries(HOSHI_NUMS).map(([k, v]) => [k, v[0]])) as Record<HoshiNum, number>,
    rows: Object.fromEntries(HOSHI_ROWS.map((r) => [r.id, { on: true, emo: r.emo, text: r.text, cd: r.cd ?? 0, pic: '' }])),
  };
}

export function mergeHoshi(t: HoshiTuning | undefined): HoshiConfig {
  const c = codeHoshi();
  if (!t) return c;
  if (t.on !== undefined) c.on = t.on;
  Object.assign(c.parts, t.parts);
  Object.assign(c.nums, t.nums);
  for (const [id, r] of Object.entries(t.rows ?? {})) if (c.rows[id]) Object.assign(c.rows[id], r);
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
/** Pages tidied: spaces squeezed per page, empty pages dropped. */
export const hoshiPages = (text: string): string[] => text.split('\n').map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);

export function checkHoshiTuning(x: unknown, strict: boolean): { tuning: HoshiTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  const fail = (msg: string): { error: string } => ({ error: `โฮชิ: ${msg}` });
  if (!isObj(x)) return strict ? fail('ค่าไม่ถูกต้อง') : { tuning: undefined };
  const out: HoshiTuning = {};
  if (typeof x.on === 'boolean') { if (!x.on) out.on = false; } else if (x.on !== undefined && strict) return fail('สวิตช์ไม่ถูกต้อง');
  if (x.parts !== undefined) {
    if (!isObj(x.parts)) { if (strict) return fail('สวิตช์ส่วนต่าง ๆ ไม่ถูกต้อง'); } else {
      const parts: Partial<Record<HoshiPart, boolean>> = {};
      for (const [k, v] of Object.entries(x.parts)) {
        if (!HOSHI_PARTS.some((p) => p.id === k) || typeof v !== 'boolean') { if (strict) return fail(`สวิตช์ "${k.slice(0, 20)}" ไม่ถูกต้อง`); continue; }
        if (!v) parts[k as HoshiPart] = false;
      }
      if (Object.keys(parts).length) out.parts = parts;
    }
  }
  if (x.nums !== undefined) {
    if (!isObj(x.nums)) { if (strict) return fail('ตัวเลขไม่ถูกต้อง'); } else {
      const nums: Partial<Record<HoshiNum, number>> = {};
      for (const [k, v] of Object.entries(x.nums)) {
        const d = (HOSHI_NUMS as Record<string, readonly [number, number, number, string]>)[k];
        if (!d || typeof v !== 'number' || !Number.isInteger(v) || v < d[1] || v > d[2]) {
          if (strict) return fail(d ? `${d[3]} ต้องเป็นจำนวนเต็ม ${d[1]}–${d[2]}` : `ไม่รู้จักค่า "${k.slice(0, 20)}"`);
          continue;
        }
        if (v !== d[0]) nums[k as HoshiNum] = v;
      }
      if (Object.keys(nums).length) out.nums = nums;
    }
  }
  if (x.rows !== undefined) {
    if (!isObj(x.rows)) { if (strict) return fail('บทพูดไม่ถูกต้อง'); } else {
      const rows: Record<string, HoshiRowTuning> = {};
      for (const [id, raw] of Object.entries(x.rows)) {
        const def = ROW.get(id);
        if (!def || !isObj(raw)) { if (strict) return fail(`ไม่รู้จักบทพูด "${id.slice(0, 30)}"`); continue; }
        const r: HoshiRowTuning = {};
        if (raw.on === false) r.on = false; else if (raw.on !== undefined && raw.on !== true && strict) return fail(`${def.label}: สวิตช์ไม่ถูกต้อง`);
        if (raw.emo !== undefined) {
          if (typeof raw.emo !== 'string' || !EMO_IDS.has(raw.emo)) { if (strict) return fail(`${def.label}: อารมณ์ไม่ถูกต้อง`); } else if (raw.emo !== def.emo) r.emo = raw.emo as HoshiEmo;
        }
        if (raw.text !== undefined) {
          const pages = typeof raw.text === 'string' ? hoshiPages(raw.text) : null;
          if (!pages || !pages.length || pages.length > HOSHI_PAGES || pages.some((p) => p.length > HOSHI_PAGE_LEN)) {
            if (strict) return fail(`${def.label}: ข้อความต้องมี 1–${HOSHI_PAGES} หน้า หน้าละไม่เกิน ${HOSHI_PAGE_LEN} ตัวอักษร`);
          } else if (pages.join('\n') !== def.text) r.text = pages.join('\n');
        }
        if (raw.pic !== undefined && raw.pic !== '') {
          if (typeof raw.pic !== 'string' || !hoshiPicsFor(id).some((p) => p.id === raw.pic)) { if (strict) return fail(`${def.label}: รูปไม่ถูกต้อง`); }
          else r.pic = raw.pic;
        }
        if (raw.cd !== undefined) {
          if (typeof raw.cd !== 'number' || !Number.isInteger(raw.cd) || raw.cd < 0 || raw.cd > 3600) { if (strict) return fail(`${def.label}: คูลดาวน์ต้องเป็น 0–3600 วินาที`); }
          else if (raw.cd !== (def.cd ?? 0)) r.cd = raw.cd;
        }
        if (Object.keys(r).length) rows[id] = r;
      }
      if (Object.keys(rows).length) out.rows = rows;
    }
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

const onOff = (b: boolean): string => (b ? 'เปิด' : 'ปิด');
/** Audit lines of what differs between two configs. */
export function hoshiChanges(a: HoshiConfig, b: HoshiConfig): string[] {
  const out: string[] = [];
  if (a.on !== b.on) out.push(`โฮชิ ${onOff(a.on)} → ${onOff(b.on)}`);
  for (const p of HOSHI_PARTS) if (a.parts[p.id] !== b.parts[p.id]) out.push(`โฮชิ ${p.label} ${onOff(a.parts[p.id])} → ${onOff(b.parts[p.id])}`);
  for (const [k, d] of Object.entries(HOSHI_NUMS)) if (a.nums[k as HoshiNum] !== b.nums[k as HoshiNum]) out.push(`โฮชิ ${d[3]} ${a.nums[k as HoshiNum]} → ${b.nums[k as HoshiNum]}`);
  for (const r of HOSHI_ROWS) {
    const x = a.rows[r.id], y = b.rows[r.id];
    if (x.on !== y.on) out.push(`โฮชิ "${r.label}" ${onOff(x.on)} → ${onOff(y.on)}`);
    if (x.emo !== y.emo) out.push(`โฮชิ "${r.label}" อารมณ์ ${x.emo} → ${y.emo}`);
    if (x.pic !== y.pic) out.push(`โฮชิ "${r.label}" รูป ${x.pic || 'ตามอารมณ์'} → ${y.pic || 'ตามอารมณ์'}`);
    if (x.cd !== y.cd) out.push(`โฮชิ "${r.label}" คูลดาวน์ ${x.cd} → ${y.cd} วิ`);
    if (x.text !== y.text) out.push(`โฮชิ "${r.label}": "${x.text.replace(/\n/g, ' / ')}" → "${y.text.replace(/\n/g, ' / ')}"`);
  }
  return out;
}

/** {key} placeholders filled; unknown ones left as they are. */
export function hoshiFill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

// ------------------------------------------------------------------ where her frames sit ("จัดหน้าจอเกม", src/shared/hudLayout.ts)

/** Her three frames as layout parts: reactions, announcements (both move, resize, hide) and window topics / the tour (size only). */
export type HoshiSlot = 'event' | 'announce' | 'topic';
export const HOSHI_SLOT_PART: Record<HoshiSlot, string> = { event: 'hoshi-event', announce: 'hoshi-announce', topic: 'hoshi-topic' };
/**
 * Hoshi peeking out of each frame, placed on her own (owner 2026-12-01: "ขยับโฮชิได้ แยกกับกล่องข้อความ"): x / y move her from
 * her spot on the frame (% of the screen, anywhere round it; once moved she is drawn whole, not cut by the frame's edge),
 * s = her size, hide = no Hoshi on that frame.
 */
export const HOSHI_SLOT_FIG: Record<HoshiSlot, string> = { event: 'hoshi-event-fig', announce: 'hoshi-announce-fig', topic: 'hoshi-topic-fig' };

/** A frame's spot in the code (top left, px, at size 100%): reactions above the skill bar, announcements at the top. */
export function hoshiHome(slot: HoshiSlot, w: number, h: number, vw: number, vh: number): { x: number; y: number } {
  if (slot === 'announce') return { x: (vw - w) / 2, y: 110 };
  // Topics sit beside their window; this spot is only for the /admin example (and a topic with no window on screen).
  if (slot === 'topic') return { x: vw * 0.02, y: vh * 0.3 };
  return { x: (vw - w) / 2, y: vh - h - 170 };
}

export interface HoshiFit { x: number; y: number; s: number; origin: string }

/**
 * Where a frame goes: `spot` (its top left at size 100%) moved by the layout's x% / y% of the screen (a topic's spot is beside
 * its window or the tour's Hoshi, so its move is from there), drawn at
 * the layout's size around the part's corner (CSS `scale` + transform-origin), then kept on screen: 8 px from each edge plus
 * `room` (how far her peeking figure / name plate stick out above and left of the frame) and never above `minTop`.
 * w / h = the frame's size at 100%. Returns the unscaled box's top left, the scale and the transform-origin.
 */
export function hoshiFit(slot: HoshiSlot, spot: { x: number; y: number }, w: number, h: number, vw: number, vh: number,
  pos: { x?: number; y?: number; s?: number } | undefined, room: { top: number; left: number }, minTop: number): HoshiFit {
  const s = pos?.s ?? 1;
  const origin = slot === 'event' ? 'bottom center' : slot === 'announce' ? 'top center' : 'top left';
  const ox = slot === 'topic' ? 0 : 0.5;
  const oy = slot === 'event' ? 1 : 0;
  const moveX = ((pos?.x ?? 0) * vw) / 100;
  const moveY = ((pos?.y ?? 0) * vh) / 100;
  // The box as drawn (scaled around the origin).
  const dx = w * (1 - s) * ox, dy = h * (1 - s) * oy;
  let left = spot.x + moveX + dx, top = spot.y + moveY + dy;
  const minL = 8 + room.left * s, minT = Math.max(8 + room.top * s, minTop);
  left = Math.max(minL, Math.min(left, vw - w * s - 8));
  top = Math.max(minT, Math.min(top, vh - h * s - 8));
  return { x: left - dx, y: top - dy, s, origin };
}
