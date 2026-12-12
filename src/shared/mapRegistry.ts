// Where the game gets a map's layout from (docs/plans/map-editor.md, section 3.4, PR 3).
//
// For now there is only one source: the JSON baked into the bundle (src/shared/data/maps/*.json, made by
// tools/bake_maps.ts). Server and browser import the same files, so both build the same Terrain. No DB, no network:
// PR 5 adds `set()` callers (published layouts from the DB, a draft preview) and the /admin switch below decides
// whether those are used at all.
import { CHEST_MAP_IDS, type MapData } from './mapSchema';
import nexus_city from './data/maps/nexus_city.json';
import emerald_forest from './data/maps/emerald_forest.json';
import misty_marsh from './data/maps/misty_marsh.json';
import frost_reach from './data/maps/frost_reach.json';
import ashen_isle from './data/maps/ashen_isle.json';
import emerald_forest_room from './data/maps/emerald_forest_room.json';
import misty_marsh_room from './data/maps/misty_marsh_room.json';
import frost_reach_room from './data/maps/frost_reach_room.json';
import ashen_isle_room from './data/maps/ashen_isle_room.json';
import harbor_town from './data/maps/harbor_town.json';
import shipwreck_beach from './data/maps/shipwreck_beach.json';
import shipwreck_beach_room from './data/maps/shipwreck_beach_room.json';
import smugglers_cove from './data/maps/smugglers_cove.json';
import smugglers_cove_room from './data/maps/smugglers_cove_room.json';
import ghost_ship_graveyard from './data/maps/ghost_ship_graveyard.json';
import ghost_ship_graveyard_room from './data/maps/ghost_ship_graveyard_room.json';
import kraken_maelstrom from './data/maps/kraken_maelstrom.json';
import kraken_maelstrom_room from './data/maps/kraken_maelstrom_room.json';
import nexus_v5 from './data/maps/nexus_v5.json';

const BUNDLED: Record<string, MapData> = Object.fromEntries(
  ([nexus_city, emerald_forest, emerald_forest_room, misty_marsh, misty_marsh_room, frost_reach, frost_reach_room, ashen_isle, ashen_isle_room, harbor_town, shipwreck_beach, shipwreck_beach_room, smugglers_cove, smugglers_cove_room, ghost_ship_graveyard, ghost_ship_graveyard_room, kraken_maelstrom, kraken_maelstrom_room, nexus_v5] as unknown as MapData[]).map((m) => [m.id, m]),
);

/**
 * A layout saved before chests and shrines existed (2026-11-27) has no `chests` / `shrines` field at all: it gets the bundled
 * file's, so a farm map the owner published earlier still has them. An empty list (the owner took them all away) stays empty.
 */
export function withBundledTreasure(map: MapData): MapData {
  const b = BUNDLED[map.id];
  if (!b || !CHEST_MAP_IDS.includes(map.id) || (map.chests !== undefined && map.shrines !== undefined)) return map;
  return {
    ...map,
    ...(map.chests === undefined && b.chests ? { chests: b.chests.map((c) => ({ ...c })) } : {}),
    ...(map.shrines === undefined && b.shrines ? { shrines: b.shrines.map((c) => ({ ...c })) } : {}),
  };
}

/**
 * A layout saved before an NPC existed has no pin for it: the bundled file's is added (owner 2026-11-30: a nexus_city published
 * before the navigator came in, #476 2026-11-24, hid him while his floor 2 quest pointed at him). The editor only moves NPCs,
 * never removes them (src/admin/mapEditor/pointTools.ts), so a missing one is always an older layout. NPCs in it keep their spot.
 */
export function withBundledNpcs(map: MapData): MapData {
  const b = BUNDLED[map.id];
  const have = new Set(map.npcs.map((n) => n.id));
  const add = b ? b.npcs.filter((n) => !have.has(n.id)) : [];
  return add.length ? { ...map, npcs: [...map.npcs, ...add.map((n) => ({ ...n }))] } : map;
}

/** A published layout as the game runs it: plus the bundled file's NPCs, chests and shrines it was saved without. */
export function withBundled(map: MapData): MapData {
  return withBundledNpcs(withBundledTreasure(map));
}

/** Layouts that replace the bundled ones (empty in PR 3: nothing sets them yet). */
const override = new Map<string, MapData>();
/**
 * Maps made in the editor with "＋ แมพใหม่" (src/shared/customZones.ts): they have no bundled JSON, only a published layout in the DB.
 * Not touched by the "ใช้แมพจาก DB" switch (there is no file to fall back to); a hidden or deleted one is simply not here.
 */
const custom = new Map<string, MapData>();
/** /admin "ใช้แมพจาก DB" (balance.mapFromDb). Off = always the bundled JSON, the emergency way out. Does nothing while `override` is empty. */
let useOverrides = true;

export const MapRegistry = {
  /** The layout for a zone or boss room (id `<field>_room`), or undefined when it has none. */
  get(zoneId: string): MapData | undefined {
    return (useOverrides ? override.get(zoneId) : undefined) ?? BUNDLED[zoneId] ?? custom.get(zoneId);
  },
  /** The JSON that ships with the game, whatever the switch says. */
  bundled(zoneId: string): MapData | undefined {
    return BUNDLED[zoneId];
  },
  /** The bundled maps, then the editor-made maps the game runs now. */
  ids(): string[] {
    return [...Object.keys(BUNDLED), ...custom.keys()];
  },
  /** An editor-made map (published, not hidden) for the game to run. */
  setCustom(map: MapData): void {
    custom.set(map.id, map);
  },
  removeCustom(zoneId?: string): void {
    if (zoneId) custom.delete(zoneId);
    else custom.clear();
  },
  isCustom(zoneId: string): boolean {
    return custom.has(zoneId);
  },
  /** Replace a zone's layout (PR 5 and later). Takes effect for Terrains built afterwards. */
  set(map: MapData): void {
    override.set(map.id, withBundled(map));
  },
  clear(zoneId?: string): void {
    if (zoneId) override.delete(zoneId);
    else override.clear();
  },
  setUseOverrides(on: boolean): void {
    useOverrides = on;
  },
};
