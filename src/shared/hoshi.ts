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
  { id: 'ev.bagFull', label: 'กระเป๋าเต็ม', emo: 'pout', text: 'ชิ! กระเป๋าเต็มแล้ว ของตกพื้นหมดเลย', cd: 300 },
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
  { id: 'tour.auto', label: 'ปุ่ม AUTO', emo: 'happy', pose: 'right', target: ['.top-icon[data-entry="auto"]', '#btn-auto'], text: 'กด AUTO แล้วตัวละครจะฟาร์มเอง (ได้ EXP ครึ่งเดียวนะ)' },
  { id: 'tour.menu', label: 'ปุ่มเมนู', emo: 'cheer', pose: 'right', target: ['.top-icon[data-entry="menu"]'], text: 'ระบบอื่น ๆ อยู่ในเมนู สงสัยอะไรกดรูปโฮชิที่หัวหน้าต่างได้เลย ไปผจญภัยกัน!' },
];

/** One topic per window: explained the first time it opens, and again from the Hoshi button on its head. */
export interface HoshiTopicDef extends HoshiRowDef { win: string }
export const HOSHI_TOPICS: HoshiTopicDef[] = [
  { id: 'topic.bag', label: 'กระเป๋า', win: 'inventory', emo: 'happy', text: 'นี่คือกระเป๋า! แท็บแรกเก็บของสวมใส่ แท็บที่สองเก็บของใช้ เช่น ยา หิน กุญแจ\nคลิกของเพื่อสวม ช่องรอบตัวละครคือของที่สวมอยู่\nชี้ที่ของค้างไว้ดูค่าได้ กดปุ่มเรียงให้ของเป็นระเบียบนะ' },
  { id: 'topic.skills', label: 'สกิล', win: 'skills-win', emo: 'think', text: 'เลเวลอัปแล้วได้แต้มสกิล กดดาวเพื่อเรียนสกิล\nใส่สกิลในช่อง Q E R ส่วนพาสซีฟใส่ช่องพาสซีฟ\nเปลี่ยนสกิลได้ตอนไม่ได้สู้ คืนแต้มฟรีจนถึง Lv31 นะ' },
  { id: 'topic.auto', label: 'ตั้งค่า Auto', win: 'auto-settings', emo: 'happy', text: 'Auto ฟาร์มให้เองแต่ได้ EXP ครึ่งเดียว\nตั้งได้ว่าจะเก็บอะไรก่อน ยาหมดหรือกระเป๋าเต็มแล้วทำอะไร' },
  { id: 'topic.shop', label: 'ร้านพ่อค้า', win: 'shop', emo: 'happy', text: 'ร้านพ่อค้าขายยาและม้วนกลับเมือง\nของที่ไม่ใช้ขายคืนพ่อค้าได้นะ' },
  { id: 'topic.stash', label: 'คลัง', win: 'stash', emo: 'happy', text: 'คลังใช้ร่วมกันทุกตัวละครในบัญชี ฝากของกับทองไว้ได้' },
  { id: 'topic.forge', label: 'ช่างตีเหล็ก', win: 'forge', emo: 'think', text: 'ช่างตีเหล็กตีบวก สุ่มค่า และสุ่มสเตตัสให้ของได้\nตีบวกสูง ๆ อาจไม่ติดหรือระดับลด หินกันระดับลดช่วยได้นะ' },
  { id: 'topic.market', label: 'ตลาด', win: 'market', emo: 'happy', text: 'ตลาดให้ซื้อขายของกับผู้เล่นคนอื่น\nของที่ขายได้ เงินรอรับที่นายหน้าตลาดนะ' },
  { id: 'topic.map', label: 'แผนที่', win: 'fullmap', emo: 'starry', text: 'แผนที่ใหญ่! กดแมพที่อยากไป ตัวละครจะเดินไปเอง\nแมพที่ยังไปไม่ได้จะเป็นสีเทา' },
  { id: 'topic.party', label: 'ปาร์ตี้', win: 'party-win', emo: 'cheer', text: 'ปาร์ตี้ได้ 3 คน ของดรอปแชร์กัน\nEXP แบ่งให้เพื่อนในแมพเดียวกันด้วย' },
  { id: 'topic.friends', label: 'เพื่อน', win: 'friends-win', emo: 'happy', text: 'เพิ่มเพื่อนได้ 50 คน บล็อกคนที่ไม่อยากคุยได้\nกระซิบหาใครก็ได้ที่ออนไลน์' },
  { id: 'topic.trade', label: 'เทรด', win: 'trade-win', emo: 'think', text: 'ใส่ของกับทองแล้วกดยืนยันทั้งคู่\nถ้าแก้ข้อเสนอต้องยืนยันใหม่ ทองโดนภาษี 3% นะ' },
  { id: 'topic.mail', label: 'จดหมาย', win: 'mail-win', emo: 'happy', text: 'รางวัลส่วนใหญ่มาทางจดหมาย กดรับของแนบได้เลย\nจดหมายหมดอายุใน 30 วันนะ' },
  { id: 'topic.daily', label: 'ล็อกอินรายวัน', win: 'daily-win', emo: 'happy', text: 'เข้าเกมทุกวันได้ของทุกวัน ส่งทางจดหมายเอง\nพลาดวันไหน ชดเชยฟรีได้เดือนละ 3 วัน' },
  { id: 'topic.dquests', label: 'เควสรายวัน', win: 'dquest-win', emo: 'happy', text: 'เควสรายวันนับเอง ไม่ต้องกดรับ ครบแล้วได้รางวัลทางจดหมาย' },
  { id: 'topic.cash', label: 'แคชช็อป', win: 'cash-win', emo: 'starry', text: 'ร้านคริสตัลมิติ มีของแต่งตัว ใบคูณ และอื่น ๆ' },
  { id: 'topic.room', label: 'ห้องบอส', win: 'room-win', emo: 'worried', text: 'นี่คือแท่นเรียกบอส ใส่กุญแจแล้วบอสจะออกมา\nใส่กุญแจหลายอัน บอสแรงขึ้นแต่รางวัลมากขึ้น\nขนนกฟีนิกซ์ช่วยชุบในห้องบอสได้ ซื้อติดตัวไว้นะ' },
];

export const HOSHI_ROWS: HoshiRowDef[] = [...HOSHI_EVENTS, ...HOSHI_TOUR, ...HOSHI_TOPICS];
const ROW = new Map(HOSHI_ROWS.map((r) => [r.id, r]));
/** The longest page /admin takes, and pages per row. */
export const HOSHI_PAGE_LEN = 200;
export const HOSHI_PAGES = 6;

export interface HoshiRow { on: boolean; emo: HoshiEmo; text: string; cd: number }
export interface HoshiConfig {
  on: boolean;
  parts: Record<HoshiPart, boolean>;
  nums: Record<HoshiNum, number>;
  rows: Record<string, HoshiRow>;
}
export interface HoshiRowTuning { on?: boolean; emo?: HoshiEmo; text?: string; cd?: number }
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
    rows: Object.fromEntries(HOSHI_ROWS.map((r) => [r.id, { on: true, emo: r.emo, text: r.text, cd: r.cd ?? 0 }])),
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

/** A frame's spot in the code (top left, px, at size 100%): reactions above the skill bar, announcements at the top. */
export function hoshiHome(slot: HoshiSlot, w: number, h: number, vw: number, vh: number): { x: number; y: number } {
  if (slot === 'announce') return { x: (vw - w) / 2, y: 110 };
  // Topics sit beside their window; this spot is only for the /admin example (and a topic with no window on screen).
  if (slot === 'topic') return { x: vw * 0.02, y: vh * 0.3 };
  return { x: (vw - w) / 2, y: vh - h - 170 };
}

export interface HoshiFit { x: number; y: number; s: number; origin: string }

/**
 * Where a frame goes: `spot` (its top left at size 100%) moved by the layout's x% / y% of the screen (not for topics), drawn at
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
  const moveX = slot === 'topic' ? 0 : ((pos?.x ?? 0) * vw) / 100;
  const moveY = slot === 'topic' ? 0 : ((pos?.y ?? 0) * vh) / 100;
  // The box as drawn (scaled around the origin).
  const dx = w * (1 - s) * ox, dy = h * (1 - s) * oy;
  let left = spot.x + moveX + dx, top = spot.y + moveY + dy;
  const minL = 8 + room.left * s, minT = Math.max(8 + room.top * s, minTop);
  left = Math.max(minL, Math.min(left, vw - w * s - 8));
  top = Math.max(minT, Math.min(top, vh - h * s - 8));
  return { x: left - dx, y: top - dy, s, origin };
}
