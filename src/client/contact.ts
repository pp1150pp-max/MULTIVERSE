// Contact channels (src/shared/contact.ts, owner 2026-11-29): the row under the Login box and the in-game menu's "ติดต่อเรา"
// page. The list comes from GET /api/contact (set on /admin → Server → ช่องทางติดต่อ); every link opens in a new tab.
import { CONTACT_API, contactKind, contactMark, contactUrlOk, type ContactKind, type ContactView } from '../shared/contact';
import { imgUrl } from './img';

type Link = ContactView['links'][number];

let asked: Promise<Link[]> | null = null;
/** The menu's "ติดต่อเรา" button shows only once the server said there is at least one link. */
let haveLinks = false;
export const contactButtonOn = (): boolean => haveLinks;
/** The Facebook / Discord top-row buttons: the first link that is on for each (none = the button hides). */
const byKind = new Map<ContactKind, string>();
export const contactUrlOf = (k: ContactKind): string | undefined => byKind.get(k);

/** The links that are on (asked once per page; nothing when the server can't be reached). */
export function contactLinks(): Promise<Link[]> {
  asked ??= fetch(`api${CONTACT_API.slice('/api'.length)}`)
    .then((r) => (r.ok ? (r.json() as Promise<ContactView>) : { links: [] }))
    .then((v) => (Array.isArray(v.links) ? v.links.filter((l) => typeof l.label === 'string' && typeof l.url === 'string' && contactUrlOk(l.url)) : []))
    .catch(() => [] as Link[])
    .then((links) => {
      haveLinks = links.length > 0;
      for (const l of links) {
        const k = contactKind(l.url);
        if (k && !byKind.has(k)) byKind.set(k, l.url);
      }
      return links;
    });
  return asked;
}

/** One link as a button-looking <a> (built with textContent: the names come from /admin, never as HTML). */
export function contactAnchor(l: Link, cls: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.className = cls;
  a.href = l.url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  const mark = contactMark(l.url, l.icon);
  if (mark) {
    const img = document.createElement('img');
    img.className = 'contact-mark';
    img.src = imgUrl(`assets/sprites/ui/ico_${mark}.png`);
    img.alt = '';
    a.append(img);
  } else if (l.icon) {
    const i = document.createElement('span');
    i.className = 'contact-ico';
    i.textContent = l.icon;
    a.append(i);
  }
  const t = document.createElement('span');
  t.textContent = l.label;
  t.translate = false;
  a.append(t);
  return a;
}

/** Fills #contact-row under the Login box (stays hidden with no links). */
export async function fillLoginContacts(): Promise<void> {
  const row = document.getElementById('contact-row');
  if (!row) return;
  const links = await contactLinks();
  const box = row.querySelector('.contact-links')!;
  box.replaceChildren(...links.map((l) => contactAnchor(l, 'contact-link')));
  row.classList.toggle('hidden', !links.length);
}
