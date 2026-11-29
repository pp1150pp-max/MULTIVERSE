// "โค้ดแจกของ" tab of the admin page (src/admin/redeem.ts, docs/systems/redeem-codes.md): the system switch,
// make / edit / switch off / delete codes, many random codes at once, and who used them. Looking = the
// `redeem` tool (owner + GM); changing anything = `redeemEdit` (owner). Everything goes into the audit.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db';
import type { GameWorld } from './world';
import { HttpError, readJson, send } from './http';
import { log, requireFeature, type Admin } from './admin';
import { describeAttach } from '../src/shared/mail';
import {
  checkRedeemCfg, checkRedeemSettings, normCode, randomCode, redeemCfgChanges, rewardText, thaiTime, CODE_RULE_TEXT, REDEEM_BATCH_MAX,
  type AdminRedeem, type RedeemCodeRow, type RedeemSettings,
} from '../src/shared/redeem';

/** Users listed by "ดูคนที่ใช้". */
const USES_MAX = 1000;

function state(db: Db, world: GameWorld, a: Admin): AdminRedeem {
  return { cfg: world.redeem.cfg(), canEdit: a.features.includes('redeemEdit'), codes: db.redeemCodes() };
}

/** The settings as one line of Thai for the audit. */
function describe(s: RedeemSettings): string {
  const reward = rewardText(s.reward, describeAttach({ gold: s.reward.gold, items: s.reward.items }));
  const limits = [
    s.perAccount ? 'บัญชีละ 1 ครั้ง' : 'ตัวละครละ 1 ครั้ง',
    s.maxUses !== null ? `สูงสุด ${s.maxUses.toLocaleString('en-US')} คน` : 'ไม่จำกัดจำนวน',
    ...(s.minLevel ? [`Lv.${s.minLevel}+`] : []),
    ...(s.startAt !== null ? [`เริ่ม ${thaiTime(s.startAt)}`] : []),
    ...(s.endAt !== null ? [`หมดอายุ ${thaiTime(s.endAt)}`] : []),
    ...(s.createdBefore !== null ? [`บัญชีสร้างก่อน ${thaiTime(s.createdBefore)}`] : []),
    s.enabled ? 'เปิด' : 'ปิด',
  ];
  return `${s.note ? `${s.note} · ` : ''}${reward} · ${limits.join(' · ')}`;
}

/** `{ id }` or `{ batch }` from a request. */
function target(body: Record<string, unknown>): { id: number } | { batch: string } {
  if (typeof body.id === 'number' && Number.isSafeInteger(body.id) && body.id > 0) return { id: body.id };
  if (typeof body.batch === 'string' && /^[A-Za-z0-9]{1,40}$/.test(body.batch)) return { batch: body.batch };
  throw new HttpError(400, 'เลือกโค้ดก่อน');
}

function rowsOf(db: Db, t: { id: number } | { batch: string }): RedeemCodeRow[] {
  const rows = 'id' in t ? [db.redeemById(t.id)].filter((r): r is RedeemCodeRow => !!r) : db.redeemBatch(t.batch);
  if (!rows.length) throw new HttpError(404, 'ไม่พบโค้ดนี้ (อาจถูกลบไปแล้ว)');
  return rows;
}

const label = (rows: RedeemCodeRow[]): string => (rows.length === 1 && !rows[0].batch ? rows[0].code : `กลุ่ม ${rows[0].batch} (${rows.length} โค้ด)`);

/** Handles the redeem routes; returns false for any other path. */
export async function redeemAdminApi(
  req: IncomingMessage, res: ServerResponse, path: string, method: string, db: Db, world: GameWorld,
): Promise<boolean> {
  if (!path.startsWith('/api/admin/redeem')) return false;
  if (method === 'GET' && path === '/api/admin/redeem') {
    send(res, 200, state(db, world, requireFeature(req, db, 'redeem')));
    return true;
  }
  if (method === 'GET' && path === '/api/admin/redeem/uses') {
    requireFeature(req, db, 'redeem');
    const q = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const t = target({ id: q.has('id') ? Number(q.get('id')) : undefined, batch: q.get('batch') ?? undefined });
    send(res, 200, db.redeemUses(rowsOf(db, t).map((r) => r.id), USES_MAX));
    return true;
  }
  if (method !== 'POST') return false;
  const a = requireFeature(req, db, 'redeemEdit');
  const body = await readJson(req);
  const at = Date.now();

  if (path === '/api/admin/redeem/settings') {
    const c = checkRedeemCfg(body.cfg, true);
    if (!c.value) throw new HttpError(400, c.error ?? 'ค่าไม่ถูกต้อง');
    const before = world.redeem.cfg();
    const changes = redeemCfgChanges(before, c.value);
    if (changes) {
      world.redeem.setCfg(c.value);
      log(db, a, 'redeem-switch', 'โค้ดแจกของ', changes);
      if (before.on !== c.value.on) world.redeemSwitched();
    }
    send(res, 200, state(db, world, a));
    return true;
  }

  if (path === '/api/admin/redeem/create') {
    const s = checkRedeemSettings(body.settings);
    if (typeof s === 'string') throw new HttpError(400, s);
    const code = normCode(body.code);
    if (!code) throw new HttpError(400, CODE_RULE_TEXT);
    if (!db.redeemInsert(code, s, null, a.acc.username, at)) throw new HttpError(409, `มีโค้ด ${code} อยู่แล้ว`);
    log(db, a, 'redeem-create', code, describe(s));
    send(res, 200, state(db, world, a));
    return true;
  }

  if (path === '/api/admin/redeem/batch') {
    const s = checkRedeemSettings(body.settings);
    if (typeof s === 'string') throw new HttpError(400, s);
    const n = body.count;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > REDEEM_BATCH_MAX) throw new HttpError(400, `จำนวนโค้ดต้องเป็น 1–${REDEEM_BATCH_MAX}`);
    const batch = `B${at.toString(36).toUpperCase()}${randomCode(4)}`;
    // Each random code is for one person (owner 2026-11-29): one use in all.
    const one: RedeemSettings = { ...s, maxUses: 1 };
    const codes: string[] = [];
    db.transaction(() => {
      for (let tries = 0; codes.length < n && tries < n * 20; tries++) {
        const c = randomCode();
        if (db.redeemInsert(c, one, batch, a.acc.username, at)) codes.push(c);
      }
      if (codes.length < n) throw new HttpError(500, 'สุ่มโค้ดไม่ซ้ำไม่ได้ ลองใหม่');
    });
    log(db, a, 'redeem-batch', `กลุ่ม ${batch} (${n} โค้ด)`, describe(one));
    send(res, 200, { ...state(db, world, a), batch, made: codes });
    return true;
  }

  if (path === '/api/admin/redeem/edit') {
    const t = target(body);
    const rows = rowsOf(db, t);
    const checked = checkRedeemSettings(body.settings);
    if (typeof checked === 'string') throw new HttpError(400, checked);
    // A random code (one of a batch, or the whole batch) stays one person each.
    const s: RedeemSettings = rows[0].batch ? { ...checked, maxUses: 1 } : checked;
    let code: string | undefined;
    if ('id' in t && !rows[0].batch && body.code !== undefined) {
      const c = normCode(body.code);
      if (!c) throw new HttpError(400, CODE_RULE_TEXT);
      if (c !== rows[0].code) {
        if (db.redeemByCode(c)) throw new HttpError(409, `มีโค้ด ${c} อยู่แล้ว`);
        code = c;
      }
    }
    // Lowering the limit below what was used already is fine (the code just counts as full).
    db.redeemUpdate(t, s, code);
    log(db, a, 'redeem-edit', `${label(rows)}${code ? ` → ${code}` : ''}`, describe(s));
    send(res, 200, state(db, world, a));
    return true;
  }

  if (path === '/api/admin/redeem/delete') {
    const t = target(body);
    const rows = rowsOf(db, t);
    const used = rows.reduce((n, r) => n + r.used, 0);
    db.redeemDelete(t);
    log(db, a, 'redeem-delete', label(rows), `ลบ ${rows.length} โค้ด (เคยใช้ไป ${used.toLocaleString('en-US')} ครั้ง)`);
    send(res, 200, state(db, world, a));
    return true;
  }
  return false;
}
