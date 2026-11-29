// "อันดับ" tab of the admin page (src/admin/leaderboard.ts, docs/systems/leaderboard.md): the switches, how many places,
// the refresh time, the weekly rewards, and removing a boss record. All behind the `leaderboard` tool (owner). The values
// go through cleanLbOverrides (src/shared/leaderboard.ts); every change is in the audit and reaches players at once.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db';
import type { GameWorld } from './world';
import { HttpError, readJson, send } from './http';
import { log, requireFeature } from './admin';
import { lbBosses, LB_MODES, LB_MODE_NAME, type LbConfig, type LbTier } from '../src/shared/leaderboard';
import { describeAttach } from '../src/shared/mail';

const tiers = (list: LbTier[]): string => list.map((t) => `ถึง ${t.to}: ${describeAttach(t).join(' + ') || '-'}`).join(', ') || 'ไม่มี';

const describe = (c: LbConfig): string =>
  `${c.on ? 'เปิด' : 'ปิด'} · กระดาน ${Object.entries(c.boards).filter(([, on]) => on).map(([id]) => id).join('/') || '-'} · ${c.top} อันดับ · รีเฟรช ${c.minutes} นาที · ` +
  `${c.hideAdmins ? 'ซ่อน' : 'โชว์'}แอดมิน · รางวัลสัปดาห์ ${c.weekly ? 'เปิด' : 'ปิด'} · ${LB_MODES.map((m) => `${LB_MODE_NAME[m]} [${tiers(c.rewards[m])}]`).join(' · ')}`;

/** Handles the leaderboard routes; returns false for any other path. */
export async function leaderboardAdminApi(
  req: IncomingMessage, res: ServerResponse, path: string, method: string, url: URL, db: Db, world: GameWorld,
): Promise<boolean> {
  if (!path.startsWith('/api/admin/leaderboard')) return false;
  const board = world.leaderboard;

  if (method === 'GET' && path === '/api/admin/leaderboard') {
    requireFeature(req, db, 'leaderboard');
    send(res, 200, { config: board.config() });
    return true;
  }
  if (method === 'GET' && path === '/api/admin/leaderboard/records') {
    requireFeature(req, db, 'leaderboard');
    const boss = url.searchParams.get('boss') ?? '';
    const mode = LB_MODES.find((m) => m === url.searchParams.get('mode'));
    if (!lbBosses().includes(boss) || !mode) throw new HttpError(400, 'เลือกบอสและกระดานก่อน');
    send(res, 200, { rows: board.adminRows(boss, mode) });
    return true;
  }
  if (method !== 'POST') return false;

  if (path === '/api/admin/leaderboard') {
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
  const del = /^\/api\/admin\/leaderboard\/records\/(\d{1,12})\/delete$/.exec(path);
  if (del) {
    const a = requireFeature(req, db, 'leaderboard');
    const gone = board.adminDelete(Number(del[1]));
    if (!gone) throw new HttpError(404, 'ไม่พบสถิตินี้ (อาจถูกลบไปแล้ว)');
    log(db, a, 'leaderboard-delete', `#${del[1]}`, gone);
    send(res, 200, { ok: true });
    return true;
  }
  return false;
}
