// Trial map "nexus_v5" (owner 2026-12-11): Nexus City redrawn like art-samples/camera-c/nexus_v5_outline.png, for camera C.
// Shapes measured off the concept (1000 px frame, rift at 480,470): x = (px - 480) / 19.8, z = (py - 470) / 17.15
// (the concept looks down 60°, so its ground is squashed by 0.866). tools/nexus5-map.ts bakes maps/nexus_v5.json from this,
// and the browser paints a stand-in ground from it until the painted ground picture exists.

export type P2 = [number, number];
const W = (px: number, py: number): P2 => [+((px - 480) / 19.8).toFixed(2), +((py - 470) / 17.15).toFixed(2)];
const all = (pts: [number, number][]): P2[] => pts.map(([x, y]) => W(x, y));

/** The island's edge, clockwise from the top left (forest islet). */
export const NEXUS5_ISLAND: P2[] = all([
  [20, 180], [30, 70], [120, 25], [260, 45], [300, 150], [330, 175], [430, 140], [440, 60], [520, 20], [640, 15], [720, 60],
  [760, 110], [800, 80], [900, 60], [985, 110], [990, 230], [960, 300], [985, 430], [975, 560], [900, 600], [860, 650],
  [870, 690], [930, 690], [985, 760], [985, 900], [900, 940], [700, 935], [530, 900], [400, 880], [390, 950], [250, 960],
  [80, 920], [20, 870], [10, 760], [100, 690], [170, 640], [60, 600], [20, 520], [15, 380], [40, 300], [20, 250],
]);

/**
 * The stream's middle line, one piece: from the marsh corner down over the waterfall's pool, under the bridge (where the mill
 * path crosses it, NEXUS5_BRIDGE) and off the island's right edge. The map leaves it open only under the bridge.
 */
export const NEXUS5_STREAM: P2[][] = [
  all([[870, 250], [855, 330], [830, 375], [805, 410], [800, 440], [830, 480], [880, 515], [930, 555], [1000, 585]]),
];
/** Where the mill path crosses the stream: the bridge's middle; the water is walkable this far either side along it. */
export const NEXUS5_BRIDGE = { at: W(803, 419), half: 1.7 };
/** Half the stream's width (world units). */
export const NEXUS5_STREAM_HALF = 1.4;

/** The walkways, as path lines (the first is the main one). */
export const NEXUS5_PATHS: { id: string; w: number; pts: P2[] }[] = [
  { id: 'forest', w: 3, pts: all([[480, 470], [400, 400], [330, 280], [270, 230], [210, 180], [165, 145]]) },
  { id: 'seeker', w: 2.6, pts: all([[480, 470], [470, 380], [418, 290], [470, 200], [530, 175]]) },
  { id: 'marsh', w: 3, pts: all([[480, 470], [600, 330], [720, 312], [790, 250], [880, 160]]) },
  { id: 'mill', w: 2.6, pts: all([[480, 470], [600, 420], [700, 410], [775, 412], [860, 432], [905, 470]]) },
  { id: 'ash', w: 3, pts: all([[480, 470], [420, 560], [350, 650], [330, 740], [280, 800], [160, 815]]) },
  { id: 'frost', w: 3, pts: all([[480, 470], [420, 600], [380, 700], [450, 760], [600, 800], [820, 825]]) },
];
/** The round plaza round the rift. */
export const NEXUS5_PLAZA = 4.8;

/** Each thing standing on the map: picture key, foot position (px in the concept frame), height in world units. */
type Placed = { key: string; at: [number, number]; h: number; box?: [number, number] };
const PLACED: Placed[] = [
  // Batch 1 (box = footprint width × depth behind the foot, solid).
  { key: 'nx_forge', at: [290, 440], h: 7.0, box: [8, 4.5] },
  { key: 'nx_storage', at: [205, 545], h: 9.6, box: [5.5, 4] },
  { key: 'nx_observatory', at: [590, 205], h: 7.7, box: [7, 4.5] },
  // On the rise, behind its cliff strip (was at the cliff line, in the marsh path's way).
  { key: 'nx_crystal_shop', at: [720, 235], h: 6.7, box: [6.5, 4] },
  { key: 'nx_trading_house', at: [730, 650], h: 8.8, box: [8, 4.5] },
  { key: 'nx_rift', at: [480, 470], h: 7.8 },
  // Batch 2 (owner's Codex art 2026-12-11; heights as laid out, cottages and bridge from the art's own proportions).
  { key: 'nx_cottage_c', at: [130, 470], h: 6.4, box: [5, 3.5] },
  { key: 'nx_cottage_a', at: [300, 905], h: 6.4, box: [5, 3.5] },
  { key: 'nx_cottage_b', at: [660, 788], h: 6.6, box: [5, 3.5] },
  { key: 'nx_watermill', at: [918, 492], h: 5.5, box: [4.5, 3] },
  { key: 'nx_bridge', at: [803, 436], h: 3.6 },
  // The rise's straight front, stairs in its middle under the observatory; 12.7 wide, it ends before the marsh path.
  { key: 'nx_rise_front', at: [582, 290], h: 2.15 },
  { key: 'nx_waterfall', at: [848, 345], h: 3.2 },
  { key: 'nx_stall_fruit', at: [505, 682], h: 3.2, box: [3, 1.5] },
  { key: 'nx_stall_veg', at: [585, 677], h: 3.2, box: [3, 1.5] },
  { key: 'nx_lamp', at: [395, 432], h: 3.2 }, { key: 'nx_lamp', at: [565, 427], h: 3.2 },
  { key: 'nx_lamp', at: [370, 560], h: 3.2 }, { key: 'nx_lamp', at: [590, 555], h: 3.2 },
  { key: 'nx_bench', at: [615, 315], h: 1.6 }, { key: 'nx_bench', at: [260, 640], h: 1.6 },
  { key: 'nx_tree_round', at: [60, 100], h: 5 }, { key: 'nx_tree_round', at: [150, 75], h: 5.5 }, { key: 'nx_tree_round', at: [235, 90], h: 5 },
  { key: 'nx_tree_round', at: [100, 215], h: 4.5 }, { key: 'nx_tree_round', at: [480, 75], h: 4.5 }, { key: 'nx_tree_round', at: [580, 725], h: 4 },
  { key: 'nx_tree_round', at: [462, 775], h: 4 }, { key: 'nx_tree_round', at: [140, 320], h: 4.5 },
  { key: 'nx_tree_yellow', at: [338, 240], h: 5 }, { key: 'nx_tree_yellow', at: [390, 140], h: 4.5 },
  { key: 'nx_tree_pink', at: [80, 395], h: 5 },
  { key: 'nx_pine', at: [430, 140], h: 5 },
  { key: 'nx_snow_pine', at: [740, 735], h: 4.5 }, { key: 'nx_snow_pine', at: [800, 720], h: 5 }, { key: 'nx_snow_pine', at: [930, 800], h: 4.5 },
  { key: 'nx_dead_tree', at: [200, 720], h: 4.5 }, { key: 'nx_dead_tree', at: [70, 860], h: 3.5 },
  { key: 'nx_reeds', at: [800, 130], h: 2 }, { key: 'nx_reeds', at: [950, 155], h: 2 }, { key: 'nx_reeds', at: [890, 245], h: 2 }, { key: 'nx_reeds', at: [800, 460], h: 1.8 },
  { key: 'nx_rock_a', at: [230, 170], h: 1.4 }, { key: 'nx_rock_b', at: [840, 300], h: 1.6 }, { key: 'nx_rock_a', at: [950, 430], h: 1.4 },
  { key: 'nx_lava_rock', at: [60, 760], h: 3 }, { key: 'nx_lava_rock', at: [110, 900], h: 2.4 },
  { key: 'nx_ice_crystal', at: [880, 765], h: 2 }, { key: 'nx_ice_crystal', at: [725, 860], h: 1.8 },
  { key: 'nx_bush', at: [180, 580], h: 1.6 }, { key: 'nx_bush', at: [420, 790], h: 1.6 }, { key: 'nx_bush', at: [610, 305], h: 1.4 },
  { key: 'nx_flowers', at: [300, 590], h: 1 }, { key: 'nx_flowers', at: [470, 655], h: 1 }, { key: 'nx_flowers', at: [570, 355], h: 1 },
];
export const NEXUS5_PROPS: Placed[] = PLACED.map((p) => ({ ...p, at: W(p.at[0], p.at[1]) }));

/** Where each NPC stands (in front of its shop) and the 4 magic circles that lead to the 4 lands. */
export const NEXUS5_NPCS: Record<string, P2> = {
  blacksmith: W(300, 480), keeper: W(235, 575), seeker: W(565, 300), crystal: W(720, 250), broker: W(690, 685), merchant: W(545, 710),
};
export const NEXUS5_PORTALS: Record<string, P2> = {
  emerald_forest: W(150, 140), misty_marsh: W(895, 145), ashen_isle: W(155, 815), frost_reach: W(825, 825),
};
/**
 * The rise's cliff face either side of the stairs: nobody walks up it, only the stairs. World units: nx_rise_front stands
 * on z −10.5 from x −1.2 to 11.5 (h 2.15 × 1273/215 px), its stairs the middle 16.6 % (x 4.1–6.2).
 */
export const NEXUS5_RISE_WALLS: P2[][] = [[[-1.2, -10.8], [4.05, -10.8]], [[6.25, -10.8], [11.2, -10.8]]];
