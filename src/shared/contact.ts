// Contact channels (owner 2026-11-29, "ติดต่อเรา"): links to the owner's Facebook page, the Discord server and whatever is
// added later. Shown under the Login box and in the in-game menu's "ติดต่อเรา" page; every link opens in a new tab.
// Edited on /admin → Server → "ช่องทางติดต่อ" (feature `contact`), saved as one server setting; no row = the code's list below.

/** Public, no login: the links that are switched on (src/client/contact.ts). */
export const CONTACT_API = '/api/contact';
/** The settings row (JSON of ContactLink[]). */
export const CONTACT_SETTING = 'contact-links';

export const CONTACT_MAX = 10;
export const CONTACT_LABEL_MAX = 30;
/** Emoji / short text in front of the name (a few characters: one emoji may be several). */
export const CONTACT_ICON_MAX = 8;
export const CONTACT_URL_MAX = 300;

export interface ContactLink {
  /** Shown on the button, e.g. "Discord". */
  label: string;
  /** An emoji in front of the name ('' = none). A Facebook / Discord link on its code emoji shows the paper mark instead (contactMark). */
  icon: string;
  /** http(s) only. */
  url: string;
  /** Off = kept on /admin but not shown to players. */
  on: boolean;
}

/** What players get: only the links that are on, in order. */
export interface ContactView {
  links: { label: string; icon: string; url: string }[];
}

/** GET / POST /api/admin/contact. */
export interface AdminContact {
  links: ContactLink[];
  /** True while nothing is saved (the list is the code's). */
  isDefault: boolean;
}

/** The code's list (a fresh copy). */
export function defaultContacts(): ContactLink[] {
  return [
    { label: 'Facebook', icon: '📘', url: 'https://www.facebook.com/profile.php?id=61596904743527', on: true },
    { label: 'Discord', icon: '💬', url: 'https://discord.gg/2yYvm79BdU', on: true },
  ];
}

const chars = (s: string): number => [...s].length;

/** Is this a link we are willing to put in an <a href>? (http / https, absolute, no spaces.) */
export function contactUrlOk(url: string): boolean {
  if (!url || url.length > CONTACT_URL_MAX || /\s/.test(url)) return false;
  try {
    const u = new URL(url);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname;
  } catch {
    return false;
  }
}

/** Checks a list from the admin page (strict: any bad row refuses the whole save, in Thai). */
export function cleanContacts(v: unknown): { links: ContactLink[] } | { error: string } {
  if (!Array.isArray(v)) return { error: 'รูปแบบข้อมูลไม่ถูกต้อง' };
  if (v.length > CONTACT_MAX) return { error: `มีได้ไม่เกิน ${CONTACT_MAX} ช่องทาง` };
  const links: ContactLink[] = [];
  for (const [i, raw] of v.entries()) {
    const row = `แถวที่ ${i + 1}`;
    if (!raw || typeof raw !== 'object') return { error: `${row}: รูปแบบข้อมูลไม่ถูกต้อง` };
    const r = raw as Record<string, unknown>;
    if (typeof r.label !== 'string' || typeof r.icon !== 'string' || typeof r.url !== 'string' || typeof r.on !== 'boolean') return { error: `${row}: รูปแบบข้อมูลไม่ถูกต้อง` };
    const label = r.label.trim();
    const icon = r.icon.trim();
    const url = r.url.trim();
    if (!label) return { error: `${row}: ใส่ชื่อช่องทาง` };
    if (chars(label) > CONTACT_LABEL_MAX) return { error: `${row}: ชื่อยาวได้ไม่เกิน ${CONTACT_LABEL_MAX} ตัว` };
    if (chars(icon) > CONTACT_ICON_MAX) return { error: `${row}: อีโมจิยาวได้ไม่เกิน ${CONTACT_ICON_MAX} ตัว` };
    if (!contactUrlOk(url)) return { error: `${row}: ลิงก์ต้องขึ้นต้นด้วย https:// (หรือ http://) และไม่มีช่องว่าง` };
    links.push({ label, icon, url, on: r.on });
  }
  return { links };
}

/** The saved row read back (anything unreadable = the code's list, so a bad row never hides the links). */
export function readContacts(stored: string | null): ContactLink[] {
  if (stored === null) return defaultContacts();
  try {
    const c = cleanContacts(JSON.parse(stored));
    return 'links' in c ? c.links : defaultContacts();
  } catch {
    return defaultContacts();
  }
}

export function contactView(links: ContactLink[]): ContactView {
  return { links: links.filter((l) => l.on).map(({ label, icon, url }) => ({ label, icon, url })) };
}

/** Which top-row button opens this link (by its host), if any. */
export type ContactKind = 'facebook' | 'discord';
export function contactKind(url: string): ContactKind | null {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  const is = (d: string) => host === d || host.endsWith(`.${d}`);
  if (is('facebook.com') || is('fb.com') || is('fb.me')) return 'facebook';
  if (is('discord.gg') || is('discord.com') || is('discordapp.com')) return 'discord';
  return null;
}

/**
 * The paper mark a link shows instead of its emoji (Login row, "ติดต่อเรา" page; owner 2026-11-29): a Facebook / Discord
 * link that still has the code's emoji for it. Another emoji, or none, is shown as /admin set it.
 */
export function contactMark(url: string, icon: string): ContactKind | null {
  const k = contactKind(url);
  return k && defaultContacts().some((d) => d.icon === icon && contactKind(d.url) === k) ? k : null;
}

export const sameContacts = (a: ContactLink[], b: ContactLink[]): boolean => JSON.stringify(a) === JSON.stringify(b);
