// How long chat and system lines stay on screen before they fade (owner 2026-12-04, docs/systems/world-and-ui.md).
// Players' chat (general, party, whisper) and system lines (log, server notices) have their own seconds; lines that
// pass their own time (the CPU warning, announcements) keep it. Hovering the mouse over the chat log brings the faded
// lines back where they were. Tuned on /admin → ปรับสมดุล → "แชทบนจอ", saved inside the balance tuning
// (`BalanceTuning.chatFade`), only what differs from the code. Browser side only.

export interface ChatFadeConfig {
  /** Off = the old times (chat 15 s, system 7 s), 9 lines, no player choice. */
  on: boolean;
  /** Mouse over the chat log shows the faded lines again (not on touch screens). */
  hover: boolean;
  /** Seconds a player's chat line stays. */
  chatSec: number;
  /** Seconds a system line stays. */
  sysSec: number;
  /** Lines shown while the chat is closed. */
  lines: number;
  /** Seconds the open chat stays up (not typed in) after sending or clicking away, then closes (0 = at once, as before). Esc closes at once. */
  lingerSec: number;
  /** What players start with: the open chat stays until they hide it (✕ / Esc) instead of closing after lingerSec. They may change it in Settings. */
  stay: boolean;
  /** On entering the game the chat starts open (not typed in) and stays until the player hides it (✕ / Esc / sending then the wait). Not on touch screens. */
  openOnEnter: boolean;
}

/** What is saved: only what differs from the code. */
export type ChatFadeTuning = Partial<ChatFadeConfig>;

export const CHAT_FADE_RANGE = {
  chatSec: [5, 600],
  sysSec: [3, 600],
  lines: [3, 20],
  lingerSec: [0, 120],
} as const satisfies Record<string, readonly [number, number]>;
export const CHAT_FADE_NUM_NAME: Record<keyof typeof CHAT_FADE_RANGE, string> = {
  chatSec: 'แชทผู้เล่นค้างบนจอ (วิ)',
  sysSec: 'ข้อความระบบค้างบนจอ (วิ)',
  lines: 'จำนวนบรรทัดที่เห็นตอนแชทปิด',
  lingerSec: 'หน้าต่างแชทค้างหลังส่ง/คลิกออก (วิ, 0 = ปิดทันที)',
};
export const CHAT_FADE_FLAG_NAME = {
  on: 'เวลาแชทค้างบนจอแบบใหม่ (ปิด = แชท 15 วิ ระบบ 7 วิ 9 บรรทัด ส่ง/คลิกออกแล้วแชทปิดทันทีแบบเดิม)',
  hover: 'ชี้เมาส์ที่กล่องแชทแล้วบรรทัดที่จางไปกลับมา',
  stay: 'ค่าเริ่มต้นของผู้เล่น: หน้าต่างแชทค้างไว้จนกดซ่อน (ไม่ติ๊ก = ปิดเองตามวินาที)',
  openOnEnter: 'เข้าเกมแล้วหน้าต่างแชทเปิดค้างไว้จนกดซ่อน (ไม่รวมจอสัมผัส)',
} as const;
type Flag = keyof typeof CHAT_FADE_FLAG_NAME;
const FLAGS = Object.keys(CHAT_FADE_FLAG_NAME) as Flag[];
const NUMS = Object.keys(CHAT_FADE_RANGE) as (keyof typeof CHAT_FADE_RANGE)[];

/** The old times, used while the switch is off. */
export const OLD_CHAT_MS = 15000;
export const OLD_SYS_MS = 7000;
export const OLD_LINES = 9;

/** The code's own numbers (a fresh copy): on, hover on, chat 60 s, system 15 s, 9 lines, the open chat stays 20 s (owner 2026-12-04). */
export function codeChatFade(): ChatFadeConfig {
  return { on: true, hover: true, chatSec: 60, sysSec: 15, lines: 9, lingerSec: 20, stay: false, openOnEnter: true };
}
const CODE = codeChatFade();

export function mergeChatFade(t: ChatFadeTuning | undefined): ChatFadeConfig {
  const c = codeChatFade();
  if (!t) return c;
  for (const k of FLAGS) if (t[k] !== undefined) c[k] = t[k]!;
  for (const k of NUMS) if (t[k] !== undefined) c[k] = t[k]!;
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** Checks the `chatFade` part of a balance tuning (see checkBalance); values equal to the code are left out. */
export function checkChatFadeTuning(x: unknown, strict: boolean): { tuning: ChatFadeTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: 'ค่าแชทบนจอไม่ถูกต้อง' } : { tuning: undefined };
  const TOP: string[] = [...FLAGS, ...NUMS];
  if (strict) {
    const extra = Object.keys(x).find((k) => !TOP.includes(k));
    if (extra) return { error: `แชทบนจอ: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const out: ChatFadeTuning = {};
  for (const k of FLAGS) {
    const v = x[k];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      if (strict) return { error: `${CHAT_FADE_FLAG_NAME[k]} ต้องเป็นเปิด/ปิด` };
      continue;
    }
    if (v !== CODE[k]) out[k] = v;
  }
  for (const k of NUMS) {
    const v = x[k];
    if (v === undefined) continue;
    const [lo, hi] = CHAT_FADE_RANGE[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
      if (strict) return { error: `${CHAT_FADE_NUM_NAME[k]} ต้องอยู่ระหว่าง ${lo} ถึง ${hi}` };
      continue;
    }
    const n = Math.round(v);
    if (n !== CODE[k]) out[k] = n;
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** Audit lines of what differs between two configs. */
export function chatFadeChanges(a: ChatFadeConfig, b: ChatFadeConfig): string[] {
  const onOff = (v: boolean) => (v ? 'เปิด' : 'ปิด');
  const out: string[] = [];
  for (const k of FLAGS) if (a[k] !== b[k]) out.push(`${CHAT_FADE_FLAG_NAME[k]} ${onOff(a[k])} → ${onOff(b[k])}`);
  for (const k of NUMS) if (a[k] !== b[k]) out.push(`${CHAT_FADE_NUM_NAME[k]} ${a[k]} → ${b[k]}`);
  return out;
}
