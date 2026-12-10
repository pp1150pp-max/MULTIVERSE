// The "นำทางไป" (📍) on a quest tracker row (owner 2026-11-29): the character walks to where the quest is done, through
// the portals of its floor. From the quest tracker it then acts at once (owner 2026-12-11): the NPC's quest card opens,
// or Auto starts at the monster spot. The full map's walks (no `act`) still just stop beside the NPC / at the spot.
// One leg per map with Game.walkTo; the trip waits for the portal's zone change and goes on in the next map.
// Walking by hand, a right click, a tap on the ground, a map walk or dying drops it. Rules: src/shared/questWalk.ts.
import type { Game } from './Game';
import { findPath } from './pathfind';
import { huntSpots, questLeg, type QuestSpot } from '../shared/questWalk';
import { NPC_USE_RANGE } from '../shared/data/npcs';

/** After the route into a portal ends, how long the trip waits for the server's zone change before it is dropped (ms). */
const PORTAL_WAIT = 3000;
const AUTO_OFF = 'ปิด Auto Play — เดินไปจุดเควส';

export class QuestWalker {
  /** The trip still going on after this leg's portal, or null. */
  private spot: QuestSpot | null = null;
  /** When the route ran out with the trip still pending (performance.now()), or null while it runs. */
  private emptySince: number | null = null;
  /** Whether the trip ends in an action (quest card / Auto) instead of just stopping. Survives the portal legs. */
  private act = false;
  /** The last leg's spot while its route is still being walked (to act on arrival), or null. */
  private arm: QuestSpot | null = null;

  constructor(private readonly g: Game) {}

  /** Turning Auto off for this trip says why. */
  private autoOff = AUTO_OFF;

  /** นำทางไป was pressed (`act`), or a map picked on the full map's whole-floor tab (with its own Auto-off line). */
  start(spot: QuestSpot, autoOff = AUTO_OFF, act = false): void {
    this.autoOff = autoOff;
    this.act = act;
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
    this.arm = null;
    this.act = false;
  }

  /** The backend moved us to another zone: the next leg. */
  onZone(): void {
    const s = this.spot;
    const act = this.act;
    this.cancel();
    if (s) {
      this.act = act;
      this.leg(s);
    }
  }

  /** Each frame: arrival acts; a pending trip whose route ran out with no zone change (a shut portal, pushed away) is dropped. */
  update(): void {
    // The last leg's route ran out: arrived (anything else that drops the route also cancels the trip).
    if (this.arm && !this.g.mapRoute.length) {
      const at = this.arm;
      this.cancel();
      this.arrive(at);
      return;
    }
    if (!this.spot) return;
    if (this.g.mapRoute.length) this.emptySince = null;
    else if (this.emptySince === null) this.emptySince = performance.now();
    else if (performance.now() - this.emptySince > PORTAL_WAIT) this.cancel();
  }

  /** Where an `act` trip ends: the NPC's quest card, or Auto on the quest's monsters (it goes on past the kill count). */
  private arrive(spot: QuestSpot): void {
    const g = this.g;
    if (!g.player.alive) return;
    if (spot.npc) {
      if (g.npcDistance(spot.npc) <= NPC_USE_RANGE) g.npcDialog.openQuests(spot.npc);
    } else if (!spot.at && !g.autoPlay) g.toggleAuto(true);
  }

  /** `Game.walkTo` for the last leg: with `act`, arrival acts (walkTo itself cancels the trip first, so it is set after). */
  private walkLast(spot: QuestSpot, x: number, z: number, act: boolean): boolean {
    const ok = this.g.walkTo(x, z, this.autoOff);
    if (ok && act) {
      this.act = true;
      this.arm = spot;
    }
    return ok;
  }

  private leg(spot: QuestSpot): void {
    const g = this.g;
    const act = this.act;
    const p = g.player;
    const terrain = g.backend.terrain;
    const leg = questLeg(g.backend.zone, spot, p);
    if (leg.t === 'stop') {
      this.act = false;
      g.hud.log(leg.msg, '#ff8a6a');
      return;
    }
    if (leg.t === 'npc') {
      const at = terrain.npcPos[leg.npc];
      if (!at) {
        this.act = false;
        g.hud.log('ไม่พบ NPC ในแมพนี้', '#ff8a6a');
        return;
      }
      // Already beside him: no walk, straight to his card.
      if (act && Math.hypot(at.x - p.x, at.z - p.z) <= NPC_USE_RANGE - 1) {
        this.cancel();
        this.arrive(spot);
        return;
      }
      // Beside him, not into him (owner: stop there, the player talks).
      const stand = terrain.standSpot(at.x, at.z, p.radius, p) ?? at;
      this.walkLast(spot, stand.x, stand.z, act);
      return;
    }
    if (leg.t === 'hunt') {
      const from = { x: p.x, z: p.z };
      const spots = huntSpots(g.backend.zone).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      // Already among them: nothing to walk to.
      if (spots[0] && Math.hypot(spots[0].x - p.x, spots[0].z - p.z) < spots[0].radius + 1) {
        g.hud.log('อยู่ที่จุดล่าแล้ว', '#9fd8ff');
        if (act) {
          this.cancel();
          this.arrive(spot);
        }
        return;
      }
      for (const s of spots) {
        const stand = terrain.standSpot(s.x, s.z, p.radius, p) ?? s;
        if (findPath(terrain, from, stand)) {
          this.walkLast(spot, stand.x, stand.z, act);
          return;
        }
      }
      this.act = false;
      g.hud.log('ไม่พบจุดล่ามอนที่เดินไปได้', '#ff8a6a');
      return;
    }
    if (leg.t === 'point') {
      g.walkTo(leg.x, leg.z, this.autoOff);
      return;
    }
    // A portal: walk into it; unless it is the last leg (to another floor, where the trip just ends), go on after the zone change.
    if (g.walkTo(leg.x, leg.z, this.autoOff) && !leg.last) {
      this.spot = spot;
      this.act = act;
    }
  }
}
