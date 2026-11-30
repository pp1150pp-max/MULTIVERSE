// Power data from real play (owner 2026-11-30, docs/systems/power.md) for the /admin "Power" card: boss-room ends and farm
// minutes / deaths by Power band, summed by src/shared/powerStats.ts. Viewing needs the `balance` tool; clearing is owner only.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db';
import { send } from './http';
import { log, requireAdmin, requireFeature } from './admin';
import { farmSummary, fightSummary } from '../src/shared/powerStats';

/** How many of the newest boss fights the summary reads. */
const FIGHTS_READ = 20_000;

/** Handles the Power data routes; returns false for any other path. */
export async function powerAdminApi(req: IncomingMessage, res: ServerResponse, path: string, method: string, db: Db): Promise<boolean> {
  if (!path.startsWith('/api/admin/power-stats')) return false;
  if (method === 'GET' && path === '/api/admin/power-stats') {
    requireFeature(req, db, 'balance');
    send(res, 200, { fights: fightSummary(db.powerFights(FIGHTS_READ)), farm: farmSummary(db.powerFarm()) });
    return true;
  }
  if (method === 'POST' && path === '/api/admin/power-stats/reset') {
    const a = requireAdmin(req, db, 'owner');
    db.powerReset();
    log(db, a, 'power-stats-reset', 'Power', 'ลบข้อมูลการสู้/ฟาร์มทั้งหมด');
    send(res, 200, { ok: true });
    return true;
  }
  return false;
}
