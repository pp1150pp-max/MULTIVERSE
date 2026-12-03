// The bone editor's server side (docs/systems/rig-editor.md): drafts, publishing and going back for the papercraft rigs'
// bone layouts, like the map editor (server/admin-maps.ts). Only the views (where the bones sit) are stored; the
// animations and pxPerUnit always come from rig.json in the repo, so a later change to the repo's animations is never
// hidden behind an old publish.
//
//   GET    /api/admin/rigs/:id/draft             the views to edit: the draft, else the newest published, else the file
//   PUT    /api/admin/rigs/:id/draft             saves the draft (checked here; a bad one is refused)
//   DELETE /api/admin/rigs/:id/draft             throws the draft away
//   POST   /api/admin/rigs/:id/publish           publishes the saved draft as the next revision
//   GET    /api/admin/rigs/:id/revisions[/:rev]  the published revisions (with the views when one is named)
//   POST   /api/admin/rigs/:id/rollback          publishes an old revision again as a new one (rigRollback)
//   GET    /api/rigs/:id                         (public) the whole rig the game uses, 404 = use the file
//
// Tools: rigEdit (owner + GM) for everything but rollback (owner). Saves, publishes and rollbacks go to admin_audit.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db';
import { HttpError, readJson, send } from './http';
import { log, requireFeature } from './admin';
import { parseRig, type RigDef } from '../src/shared/rig/rigMath';
import { checkRigViews, isRigId, RIG_BODY_MAX, withViews, type RigId, type RigViews } from '../src/shared/rig/rigEdit';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const NOTE_MAX = 200;

/** The rig.json that ships with the game, read once (the repo on the server is the source). */
const bundledCache = new Map<RigId, RigDef>();
export function bundledRig(id: RigId): RigDef {
  let r = bundledCache.get(id);
  if (!r) {
    r = parseRig(JSON.parse(readFileSync(join(ROOT, 'public/assets/sprites/player', `${id}_rig`, 'rig.json'), 'utf8')));
    bundledCache.set(id, r);
  }
  return r;
}

/** Views stored in the DB, checked again against today's rig.json (a later repo change may have renamed a bone). */
function viewsOf(id: RigId, json: string | undefined): RigViews | undefined {
  if (!json) return undefined;
  try {
    const r = checkRigViews((JSON.parse(json) as { views?: unknown }).views, bundledRig(id));
    return 'views' in r ? r.views : undefined;
  } catch {
    return undefined;
  }
}

function noteOf(v: unknown): string {
  const n = typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim() : '';
  return [...n].slice(0, NOTE_MAX).join('');
}

const rigParam = (id: string): RigId => {
  if (!isRigId(id)) throw new HttpError(404, 'ไม่มีตัวละครกระดูกนี้');
  return id;
};

/** Handles the admin rig routes; false for any other path. */
export async function rigsAdminApi(req: IncomingMessage, res: ServerResponse, path: string, method: string, db: Db): Promise<boolean> {
  const m = /^\/api\/admin\/rigs\/([a-z0-9_]{1,40})\/(draft|publish|revisions|rollback)(?:\/(\d{1,9}))?$/.exec(path);
  if (!m) return false;
  const [, rawId, what, revText] = m;

  if (what === 'draft' && method === 'GET') {
    requireFeature(req, db, 'rigEdit');
    const id = rigParam(rawId);
    const draft = db.rigDraft(id);
    const pub = db.rigPublished(id);
    const dv = viewsOf(id, draft?.json);
    const pv = viewsOf(id, pub?.json);
    const base = bundledRig(id);
    send(res, 200, {
      views: dv ?? pv ?? base.views,
      source: dv ? 'draft' : pv ? 'published' : 'bundled',
      baseRev: dv ? draft!.rev : pv ? pub!.rev : 0,
      publishedRev: pub?.rev ?? null,
      draft: draft ? { author: draft.author, note: draft.note, updatedAt: draft.updatedAt, broken: !dv } : null,
    });
    return true;
  }

  if (what === 'draft' && method === 'PUT') {
    const a = requireFeature(req, db, 'rigEdit');
    const id = rigParam(rawId);
    const body = await readJson(req, RIG_BODY_MAX);
    const r = checkRigViews(body.views, bundledRig(id));
    if ('error' in r) throw new HttpError(400, r.error);
    const baseRev = typeof body.baseRev === 'number' && Number.isSafeInteger(body.baseRev) && body.baseRev >= 0 ? body.baseRev : 0;
    const note = noteOf(body.note);
    db.saveRigDraft(id, baseRev, JSON.stringify({ views: r.views }), a.acc.username, note);
    log(db, a, 'rig-draft', id, `ร่างจาก rev ${baseRev}${note ? ` · ${note}` : ''}`);
    send(res, 200, { ok: true });
    return true;
  }

  if (what === 'draft' && method === 'DELETE') {
    const a = requireFeature(req, db, 'rigEdit');
    const id = rigParam(rawId);
    if (db.rigDraft(id)) {
      db.deleteRigDraft(id);
      log(db, a, 'rig-draft-delete', id, 'ทิ้งร่าง');
    }
    send(res, 200, { ok: true });
    return true;
  }

  if (what === 'publish' && method === 'POST') {
    const a = requireFeature(req, db, 'rigEdit');
    const id = rigParam(rawId);
    const body = await readJson(req);
    const views = viewsOf(id, db.rigDraft(id)?.json);
    if (!views) throw new HttpError(400, 'ยังไม่มีร่างให้เผยแพร่ (หรือร่างไม่ผ่านการตรวจ) บันทึกร่างก่อน');
    const note = noteOf(body.note);
    const rev = db.publishRig(id, JSON.stringify({ views }), a.acc.username, note);
    db.deleteRigDraft(id); // the editor starts from what was just published
    log(db, a, 'rig-publish', id, `rev ${rev}${note ? ` · ${note}` : ''}`);
    send(res, 200, { ok: true, rev });
    return true;
  }

  if (what === 'revisions' && method === 'GET') {
    requireFeature(req, db, 'rigEdit');
    const id = rigParam(rawId);
    if (revText === undefined) {
      send(res, 200, { revisions: db.rigRevisions(id) });
      return true;
    }
    const row = db.rigPublished(id, Number(revText));
    if (!row) throw new HttpError(404, 'ไม่มี revision นี้ (เก็บย้อนหลังไว้ 20 revision)');
    send(res, 200, { rev: row.rev, author: row.author, note: row.note, updatedAt: row.updatedAt, views: viewsOf(id, row.json) ?? null });
    return true;
  }

  if (what === 'rollback' && method === 'POST') {
    const a = requireFeature(req, db, 'rigEdit');
    if (!a.features.includes('rigRollback')) throw new HttpError(403, 'ต้องมีสิทธิ์ "ย้อนกระดูกกลับ revision เก่า"');
    const id = rigParam(rawId);
    const body = await readJson(req);
    const to = body.rev;
    if (typeof to !== 'number' || !Number.isSafeInteger(to) || to < 1) throw new HttpError(400, 'revision ไม่ถูกต้อง');
    const row = db.rigPublished(id, to);
    if (!row) throw new HttpError(404, 'ไม่มี revision นี้ (เก็บย้อนหลังไว้ 20 revision)');
    const views = viewsOf(id, row.json);
    if (!views) throw new HttpError(400, 'revision นี้ใช้กับ rig.json ปัจจุบันไม่ได้แล้ว (กระดูกในไฟล์เปลี่ยน)');
    const note = noteOf(body.note) || `ย้อนกลับไป rev ${to}`;
    const rev = db.publishRig(id, JSON.stringify({ views }), a.acc.username, note);
    log(db, a, 'rig-rollback', id, `rev ${rev} · ${note}`);
    send(res, 200, { ok: true, rev });
    return true;
  }

  throw new HttpError(405, 'ใช้วิธีเรียกนี้ไม่ได้');
}

/** GET /api/rigs/:id: the whole rig the game draws (the file's animations + the newest published views); 404 = use the file. */
export function rigsPublicApi(res: ServerResponse, path: string, method: string, db: Db): boolean {
  if (method !== 'GET') return false;
  const m = /^\/api\/rigs\/([a-z0-9_]{1,40})$/.exec(path);
  if (!m) return false;
  if (!isRigId(m[1])) throw new HttpError(404, 'ไม่มีตัวละครกระดูกนี้');
  const pub = db.rigPublished(m[1]);
  const views = viewsOf(m[1], pub?.json);
  if (!pub || !views) throw new HttpError(404, 'ยังไม่เคยเผยแพร่');
  send(res, 200, { ...withViews(bundledRig(m[1]), views), rev: pub.rev });
  return true;
}
