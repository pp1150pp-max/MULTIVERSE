// "อันดับ" tab of the admin page (src/admin/leaderboard.ts, docs/systems/leaderboard.md). The switches, how many
// places, the refresh time and the weekly rewards are behind the `leaderboard` tool (owner). Cleaning the boards (boss
// records to the trash and back, test accounts) is behind `leaderboardClean` (owner + GM). Every value goes through
// the cleaners in src/shared/leaderboard.ts; every change is in the audit and reaches players at once.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db';
import type { GameWorld } from './world';
import { HttpError, readJson, send } from './http';
import { log, mayTouch, requireFeature } from './admin';
import {
  cleanLbFilter, LB_ADMIN_ROWS, LB_MODES, LB_MODE_NAME, LB_QUERY_MAX, type LbConfig, type LbRecordFilter, type LbTier,
} from '../src/shared/leaderboard';
import { describeAttach } from '../src/shared/mail';

const tiers = (list: LbTier[]): string => list.map((t) => `ถึง ${t.to}: ${describeAttach(t).join(' + ') || '-'}`).join(', ') || 'ไม่มี';

const describe = (c: LbConfig): string =>
  `${c.on ? 'เปิด' : 'ปิด'} · กระดาน ${Object.entries(c.boards).filter(([, on]) => on).map(([id]) => id).join('/') || '-'} · ${c.top} อันดับ · รีเฟรช ${c.minutes} นาที · ` +
  `${c.hideAdmins ? 'ซ่อน' : 'โชว์'}แอดมิน · ${c.skipStaffRuns ? 'ไม่บันทึก' : 'บันทึก'}สถิติบอสของแอดมิน/ทดสอบ · รางวัลสัปดาห์ ${c.weekly ? 'เปิด' : 'ปิด'} · ` +
  LB_MODES.map((m) => `${LB_MODE_NAME[m]} [${tiers(c.rewards[m])}]`).join(' · ');

/** Room for LB_ADMIN_ROWS ticked rows in one request. */
const BODY_MAX = 64 * 1024;
/** Records written out in one audit line; the rest are only counted (all of them are in the trash for a while). */
const AUDIT_ROWS = 30;
const auditList = (rows: string[]): string =>
  rows.slice(0, AUDIT_ROWS).join(' | ') + (rows.length > AUDIT_ROWS ? ` | และอีก ${rows.length - AUDIT_ROWS} แถว` : '');

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const isRef = (v: unknown): v is { id: number; at: number } =>
  !!v && typeof v === 'object' && isId((v as { id?: unknown }).id) && isId((v as { at?: unknown }).at);

const filterOf = (raw: unknown): LbRecordFilter => {
  const f = cleanLbFilter(raw);
  if (typeof f === 'string') throw new HttpError(400, f);
  return f;
};

/** Handles the leaderboard routes; returns false for any other path. */
export async function leaderboardAdminApi(
  req: IncomingMessage, res: ServerResponse, path: string, method: string, url: URL, db: Db, world: GameWorld,
): Promise<boolean> {
  if (path !== '/api/admin/leaderboard' && !path.startsWith('/api/admin/leaderboard/')) return false;
  const board = world.leaderboard;
  const route = `${method} ${path.slice('/api/admin/leaderboard'.length)}`;

  // ------------------------------------------------------------ settings and rewards

  if (route === 'GET ') {
    requireFeature(req, db, 'leaderboard');
    send(res, 200, { config: board.config() });
    return true;
  }
  if (route === 'POST ') {
    const a = requireFeature(req, db, 'leaderboard');
    const body = await readJson(req);
    const before = describe(board.config());
    const o = board.setOverrides(body.overrides);
    if (typeof o === 'string') throw new HttpError(400, o);
    const after = describe(board.config());
    if (after !== before) {
      log(db, a, 'leaderboard', 'อันดับ', `${before} → ${after}`);
      world.leaderboardChanged();
    }
    send(res, 200, { config: board.config() });
    return true;
  }

  // ------------------------------------------------------------ boss records and the trash

  if (route === 'GET /records') {
    requireFeature(req, db, 'leaderboardClean');
    send(res, 200, board.adminFind(filterOf(Object.fromEntries(url.searchParams))));
    return true;
  }
  // Either the ticked rows (`refs`), or everything a filter matches (`filter` + `expect`, the number confirmed).
  if (route === 'POST /records/delete') {
    const a = requireFeature(req, db, 'leaderboardClean');
    const { refs, filter: raw, expect } = await readJson(req, BODY_MAX);
    let gone: string[];
    let how: string;
    if (refs !== undefined && raw === undefined) {
      if (!Array.isArray(refs) || !refs.length || refs.length > LB_ADMIN_ROWS || !refs.every(isRef)) throw new HttpError(400, 'เลือกสถิติที่จะลบก่อน');
      gone = board.adminDelete(refs, a.acc.username);
      if (!gone.length) throw new HttpError(404, 'ไม่พบสถิติที่เลือก (อาจถูกลบหรือมีสถิติใหม่แทนแล้ว)');
      how = 'ติ๊กเลือก';
    } else if (raw !== undefined && refs === undefined) {
      const filter = filterOf(raw);
      if (!isId(expect)) throw new HttpError(400, 'ไม่มีสถิติที่ตรงกับตัวกรอง');
      const done = board.adminDeleteMatching(filter, expect, a.acc.username);
      if (!done) throw new HttpError(409, 'จำนวนสถิติที่ตรงตัวกรองเปลี่ยนไปแล้ว ยังไม่ได้ลบ ดูรายการใหม่แล้วกดอีกครั้ง');
      gone = done;
      how = `ตามตัวกรอง ${JSON.stringify(filter)}`;
    } else throw new HttpError(400, 'เลือกสถิติที่จะลบก่อน');
    log(db, a, 'leaderboard-delete', `${gone.length} แถว (${how})`, auditList(gone));
    send(res, 200, { deleted: gone.length });
    return true;
  }
  if (route === 'GET /trash') {
    requireFeature(req, db, 'leaderboardClean');
    send(res, 200, board.adminTrash());
    return true;
  }
  if (route === 'POST /trash/restore') {
    const a = requireFeature(req, db, 'leaderboardClean');
    const { ids } = await readJson(req, BODY_MAX);
    if (!Array.isArray(ids) || !ids.length || ids.length > LB_ADMIN_ROWS || !ids.every(isId)) throw new HttpError(400, 'เลือกสถิติที่จะกู้ก่อน');
    const { restored, blocked } = board.adminRestore(ids, a.acc.username);
    if (!restored.length && !blocked.length) throw new HttpError(404, 'ไม่พบสถิตินี้ในถังขยะ (อาจกู้ไปแล้วหรือหมดอายุ)');
    if (restored.length) log(db, a, 'leaderboard-restore', `${restored.length} แถว`, auditList(restored));
    send(res, 200, { restored: restored.length, blocked: blocked.length });
    return true;
  }

  // ------------------------------------------------------------ test accounts

  if (route === 'GET /people') {
    requireFeature(req, db, 'leaderboardClean');
    const id = (['level', 'cards', 'gold'] as const).find((b) => b === url.searchParams.get('board'));
    if (!id) throw new HttpError(400, 'เลือกกระดานก่อน');
    send(res, 200, { rows: board.adminPeople(id) });
    return true;
  }
  if (route === 'GET /accounts') {
    requireFeature(req, db, 'leaderboardClean');
    const q = (url.searchParams.get('q') ?? '').trim();
    if (!q || q.length > LB_QUERY_MAX) throw new HttpError(400, `พิมพ์ชื่อบัญชีหรือตัวละคร (ไม่เกิน ${LB_QUERY_MAX} ตัวอักษร)`);
    send(res, 200, { rows: db.lbAccountSearch(q, 30).map((r) => ({ ...r, test: db.lbIsTest(r.accountId) })) });
    return true;
  }
  if (route === 'GET /tests') {
    requireFeature(req, db, 'leaderboardClean');
    send(res, 200, { rows: board.adminTests() });
    return true;
  }
  if (route === 'POST /tests') {
    const a = requireFeature(req, db, 'leaderboardClean');
    const { accountId, on } = await readJson(req);
    if (!isId(accountId) || typeof on !== 'boolean') throw new HttpError(400, 'เลือกบัญชีก่อน');
    const acc = db.accountName(accountId);
    if (!acc || acc.guest) throw new HttpError(404, 'ไม่พบบัญชีนี้ (Guest ไม่ขึ้นอันดับอยู่แล้ว)');
    // The same rule as the other account tools: an owner's account never, another staff member's only with staffTarget.
    const may = mayTouch(db, a, accountId);
    if (may !== 'ok') throw new HttpError(403, may === 'owner' ? 'แตะบัญชีเจ้าของไม่ได้' : 'ไม่มีสิทธิ์จัดการบัญชีทีมงานคนอื่น');
    if (board.setTest(accountId, on, a.acc.username)) {
      log(db, a, 'leaderboard-test', acc.username, on ? 'ติ๊กเป็นบัญชีทดสอบ (ซ่อนจากอันดับ)' : 'เลิกติ๊กบัญชีทดสอบ');
    }
    send(res, 200, { rows: board.adminTests() });
    return true;
  }
  return false;
}
