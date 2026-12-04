// How long lines stay in the chat log before they fade, and hovering to read them again (owner 2026-12-04,
// docs/systems/world-and-ui.md). /admin sets the times (BalanceTuning.chatFade); a player may pick their own time for
// players' chat in Settings → ทั่วไป (kept in this browser). Each line remembers when it came and what kind it is, and a
// half-second tick fades it, so a changed setting reaches lines already on screen.
import { currentBalance } from '../shared/balance';
import { OLD_CHAT_MS, OLD_LINES, OLD_SYS_MS } from '../shared/chatFadeTuning';

/** chat = a player's chat line, notice = a server notice through the chat (someone joined), sys = a log line. */
export type FadeKind = 'chat' | 'notice' | 'sys';

/** The player's choice for chat lines: the server's time, seconds, or never. */
export const CHAT_FADE_PREFS = ['server', '30', '60', '180', 'never'] as const;
export type ChatFadePref = (typeof CHAT_FADE_PREFS)[number];

const KEY = 'mv.chatFade';
let pref: ChatFadePref = load();

function load(): ChatFadePref {
  try {
    const v = localStorage.getItem(KEY);
    return CHAT_FADE_PREFS.includes(v as ChatFadePref) ? (v as ChatFadePref) : 'server';
  } catch {
    return 'server';
  }
}

export const chatFadePref = (): ChatFadePref => pref;
export function setChatFadePref(p: ChatFadePref): void {
  pref = p;
  try {
    localStorage.setItem(KEY, p);
  } catch {
    // private window / storage off: the choice lasts until the page closes
  }
  if (box) tick(box);
}

/** Milliseconds a line of this kind stays (Infinity = never fades). */
export function fadeMs(kind: FadeKind): number {
  const c = currentBalance().chatFade;
  if (!c.on) return kind === 'sys' ? OLD_SYS_MS : OLD_CHAT_MS;
  if (kind === 'chat' && pref !== 'server') return pref === 'never' ? Infinity : Number(pref) * 1000;
  return (kind === 'chat' ? c.chatSec : c.sysSec) * 1000;
}

/** Lines shown while the chat is closed. */
const linesShown = (): number => {
  const c = currentBalance().chatFade;
  return c.on ? c.lines : OLD_LINES;
};

/** Tags a new line: when it came, and its kind or its own fixed time. */
export function tagLine(el: HTMLElement, fade: FadeKind | number): void {
  el.dataset.t = String(performance.now());
  if (typeof fade === 'number') el.dataset.fm = String(fade);
  else el.dataset.fk = fade;
}

let box: HTMLElement | null = null;

// The player's choice for the open chat after sending / clicking away: close by itself, or stay until hidden (✕ / Esc).
// Kept in this browser; someone who never picked follows /admin (ChatFadeConfig.stay).
const STAY_KEY = 'mv.chatStay';
let stayPref: boolean | null = loadStay();

function loadStay(): boolean | null {
  try {
    const v = localStorage.getItem(STAY_KEY);
    return v === 'stay' ? true : v === 'auto' ? false : null;
  } catch {
    return null;
  }
}

/** The open chat stays until the player hides it. */
export const chatStays = (): boolean => currentBalance().chatFade.on && (stayPref ?? currentBalance().chatFade.stay);
export function setChatStays(on: boolean): void {
  stayPref = on;
  try {
    localStorage.setItem(STAY_KEY, on ? 'stay' : 'auto');
  } catch {
    // private window / storage off: the choice lasts until the page closes
  }
}

/** Milliseconds the open chat stays up after sending or clicking away (0 = closes at once, as before; Infinity = until hidden). */
export function chatLingerMs(): number {
  const c = currentBalance().chatFade;
  if (!c.on) return 0;
  return chatStays() ? Infinity : c.lingerSec * 1000;
}

/** Fades lines past their time and hides all but the newest lines shown while the chat is closed. */
export function tick(log: HTMLElement): void {
  const now = performance.now();
  const lines = log.getElementsByClassName('log-line') as HTMLCollectionOf<HTMLElement>;
  const first = lines.length - linesShown();
  for (let i = 0; i < lines.length; i++) {
    const el = lines[i];
    const ms = el.dataset.fm !== undefined ? Number(el.dataset.fm) : fadeMs((el.dataset.fk as FadeKind) ?? 'sys');
    el.classList.toggle('fade', now - Number(el.dataset.t ?? now) >= ms);
    el.classList.toggle('over', i < first);
  }
}

/** The mouse's last place (null = not a mouse, or none yet). */
let mouse: { x: number; y: number } | null = null;

/** Sets `peek` on the log while the mouse is over it and the chat is closed. Also called when the chat closes, so the
 *  faded lines stay readable under a mouse that has not moved since. */
export function refreshPeek(): void {
  const log = box;
  if (!log) return;
  const c = currentBalance().chatFade;
  let inside = false;
  if (mouse && c.on && c.hover && !log.classList.contains('open') && log.childElementCount) {
    const r = log.getBoundingClientRect();
    inside = mouse.x >= r.left && mouse.x <= r.right && mouse.y >= r.top && mouse.y <= r.bottom;
  }
  if (inside !== log.classList.contains('peek')) log.classList.toggle('peek', inside);
}

/** Starts the tick and the hover peek for the chat log. */
export function installChatFade(log: HTMLElement): void {
  box = log;
  window.setInterval(() => tick(log), 500);
  // Hover = the faded lines come back where they were. The log takes no pointer events while closed (clicks go to
  // the game), so the mouse position is checked against its box instead. Mouse only: touch screens have no hover.
  window.addEventListener('pointermove', (e) => {
    mouse = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null;
    refreshPeek();
  }, { capture: true, passive: true });
  // A click on the open log's text (to read it, or on an item link) keeps the chat open: without this the chat box
  // loses focus, its blur closes the chat and the faded lines vanish. The click itself still happens.
  log.addEventListener('mousedown', (e) => {
    if (log.classList.contains('open') && e.button === 0 && e.target !== log) e.preventDefault();
  });
}
