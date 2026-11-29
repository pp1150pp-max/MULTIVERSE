// Contact channels (src/shared/contact.ts): GET /api/contact for the Login screen and the in-game menu (no login),
// and /api/admin/contact for the "ช่องทางติดต่อ" card on /admin → Server (feature `contact`).
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db';
import { HttpError, readJson, send } from './http';
import { log, requireFeature } from './admin';
import {
  CONTACT_API, CONTACT_SETTING, cleanContacts, contactView, defaultContacts, readContacts, sameContacts,
  type AdminContact, type ContactLink, type ContactView,
} from '../src/shared/contact';

export const contactLinks = (db: Db): ContactLink[] => readContacts(db.getSetting(CONTACT_SETTING));

/** GET /api/contact. */
export function contactPublicApi(res: ServerResponse, path: string, method: string, db: Db): boolean {
  if (path !== CONTACT_API || method !== 'GET') return false;
  send(res, 200, contactView(contactLinks(db)) satisfies ContactView);
  return true;
}

const adminState = (db: Db): AdminContact => ({ links: contactLinks(db), isDefault: db.getSetting(CONTACT_SETTING) === null });

const summary = (links: ContactLink[]): string => links.map((l) => `${l.label}${l.on ? '' : ' (ปิด)'}`).join(', ') || '(ไม่มี)';

/** GET / POST /api/admin/contact. POST { links } saves the list, POST { reset: true } goes back to the code's. */
export async function contactAdminApi(req: IncomingMessage, res: ServerResponse, path: string, db: Db): Promise<boolean> {
  if (path !== '/api/admin/contact') return false;
  const a = requireFeature(req, db, 'contact');
  if (req.method === 'POST') {
    const body = await readJson(req);
    const before = contactLinks(db);
    let next: ContactLink[];
    if (body.reset === true) next = defaultContacts();
    else {
      const c = cleanContacts(body.links);
      if ('error' in c) throw new HttpError(400, c.error);
      next = c.links;
    }
    // The code's list is stored as no row, so a later change in the code still reaches a server that never edited it.
    const stored = sameContacts(next, defaultContacts()) ? null : JSON.stringify(next);
    if (stored !== db.getSetting(CONTACT_SETTING)) {
      db.setSetting(CONTACT_SETTING, stored);
      log(db, a, 'contact', 'ช่องทางติดต่อ', `${summary(before)} → ${summary(next)}`);
    }
  } else if (req.method !== 'GET') return false;
  send(res, 200, adminState(db));
  return true;
}
