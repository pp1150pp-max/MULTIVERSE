// The 📍 on a quest tracker row (owner 2026-11-29): the character walks to where the quest is done, through the
// portals of its floor, then stops (beside the NPC, or at the nearest monster spot: no Auto, no talk window).
// One leg per map with Game.walkTo; the trip waits for the portal's zone change and goes on in the next map.
// Walking by hand, a right click, a tap on the ground, a map walk or dying drops it. Rules: src/shared/questWalk.ts.
import type { Game } from './Game';
import { findPath } from './pathfind';
import { huntSpots, questLeg, type QuestSpot } from '../shared/questWalk';

/** After the route into a portal ends, how long the trip waits for the server's zone change before it is dropped (ms). */
const PORTAL_WAIT = 3000;
const AUTO_OFF = 'ปิด Auto Play — เดินไปจุดเควส';

export class QuestWalker {
  /** The trip still going on after this leg's portal, or null. */
  private spot: QuestSpot | null = null;
  /** When the route ran out with the trip still pending (performance.now()), or null while it runs. */
  private emptySince: number | null = null;

  constructor(private readonly g: Game) {}

  /** Turning Auto off for this trip says why. */
  private autoOff = AUTO_OFF;

  /** The 📍 was pressed, or a map picked on the full map's whole-floor tab (with its own Auto-off line). */
  start(spot: QuestSpot, autoOff = AUTO_OFF): void {
    this.autoOff = autoOff;
    this.leg(spot);
  }

  /** The trip still going on past this map, for the map window's "walking to …" line. */
  get pending(): QuestSpot | null {
    return this.spot;
  }

  /** The player took over (walked, clicked, tapped, died): the trip ends here. */
  cancel(): void {
    this.spot = null;
    this.emptySince = null;
  }

  /** The backend moved us to another zone: the next leg. */
  onZone(): void {
    const s = this.spot;
    this.cancel();
    if (s) this.leg(s);
  }

  /** Each frame: a pending trip whose route ran out with no zone change (a shut portal, pushed away) is dropped. */
  update(): void {
    if (!this.spot) return;
    if (this.g.mapRoute.length) this.emptySince = null;
    else if (this.emptySince === null) this.emptySince = performance.now();
    else if (performance.now() - this.emptySince > PORTAL_WAIT) this.cancel();
  }

  private leg(spot: QuestSpot): void {
    const g = this.g;
    const p = g.player;
    const terrain = g.backend.terrain;
    const leg = questLeg(g.backend.zone, spot, p);
    if (leg.t === 'stop') {
      g.hud.log(leg.msg, '#ff8a6a');
      return;
    }
    if (leg.t === 'npc') {
      const at = terrain.npcPos[leg.npc];
      if (!at) {
        g.hud.log('ไม่พบ NPC ในแมพนี้', '#ff8a6a');
        return;
      }
      // Beside him, not into him (owner: stop there, the player talks).
      const stand = terrain.standSpot(at.x, at.z, p.radius, p) ?? at;
      g.walkTo(stand.x, stand.z, this.autoOff);
      return;
    }
    if (leg.t === 'hunt') {
      const from = { x: p.x, z: p.z };
      const spots = huntSpots(g.backend.zone).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      // Already among them: nothing to walk to.
      if (spots[0] && Math.hypot(spots[0].x - p.x, spots[0].z - p.z) < spots[0].radius + 1) {
        g.hud.log('อยู่ที่จุดล่าแล้ว', '#9fd8ff');
        return;
      }
      for (const s of spots) {
        const stand = terrain.standSpot(s.x, s.z, p.radius, p) ?? s;
        if (findPath(terrain, from, stand)) {
          g.walkTo(stand.x, stand.z, this.autoOff);
          return;
        }
      }
      g.hud.log('ไม่พบจุดล่ามอนที่เดินไปได้', '#ff8a6a');
      return;
    }
    if (leg.t === 'point') {
      g.walkTo(leg.x, leg.z, this.autoOff);
      return;
    }
    // A portal: walk into it; unless it is the last leg (to another floor), go on after the zone change.
    if (g.walkTo(leg.x, leg.z, this.autoOff) && !leg.last) this.spot = spot;
  }
}
