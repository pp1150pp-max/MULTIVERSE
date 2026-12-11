// Bakes src/shared/data/maps/nexus_v5.json (the trial map, owner 2026-12-11) from src/shared/data/nexus5.ts.
// Run: npx tsx tools/nexus5-map.ts
import { writeFileSync } from 'node:fs';
import {
  NEXUS5_ISLAND, NEXUS5_NPCS, NEXUS5_PATHS, NEXUS5_PORTALS, NEXUS5_PROPS, NEXUS5_RISE_WALLS, NEXUS5_STREAM, NEXUS5_STREAM_HALF, type P2,
} from '../src/shared/data/nexus5';

const HALF = 40;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** A thick line as one quad per segment. */
function band(line: P2[], half: number): P2[][] {
  const out: P2[][] = [];
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const nx = (-(bz - az) / l) * half;
    const nz = ((bx - ax) / l) * half;
    // Stretched a little along the line so neighbouring quads overlap at the bends.
    const ex = ((bx - ax) / l) * half * 0.6;
    const ez = ((bz - az) / l) * half * 0.6;
    out.push([[ax - ex + nx, az - ez + nz], [bx + ex + nx, bz + ez + nz], [bx + ex - nx, bz + ez - nz], [ax - ex - nx, az - ez - nz]].map(([x, z]) => [r2(x), r2(z)] as P2));
  }
  return out;
}

const blockers: { id: string; pts: P2[] }[] = [];
// Everything outside the island: the square's frame joined to the island's edge by a thin slit (one keyhole polygon).
const E = HALF + 2;
const first = NEXUS5_ISLAND[0];
blockers.push({ id: 'space', pts: [[-E, first[1]], [-E, -E], [E, -E], [E, E], [-E, E], [-E, first[1] + 0.01], [first[0], first[1] + 0.01], ...[...NEXUS5_ISLAND].reverse()] });
NEXUS5_STREAM.forEach((line, i) => band(line, NEXUS5_STREAM_HALF).forEach((pts, j) => blockers.push({ id: `stream${i}_${j}`, pts })));
NEXUS5_RISE_WALLS.forEach((line, i) => band(line, 0.5).forEach((pts, j) => blockers.push({ id: `rise${i}_${j}`, pts })));

let n = 0;
const props = NEXUS5_PROPS.map((p) => {
  if (p.box) {
    // The picture stands on the building's front; its body is behind it (away from the camera, −z).
    const [w, d] = p.box;
    const [x, z] = p.at;
    blockers.push({ id: `house${n}`, pts: [[x - w / 2, z - d], [x + w / 2, z - d], [x + w / 2, z - 0.4], [x - w / 2, z - 0.4]].map(([a, b]) => [r2(a), r2(b)] as P2) });
  }
  return { id: `n5_${n++}`, key: p.key, x: p.at[0], z: p.at[1], h: p.h, rot: 0, flip: false, fade: p.h >= 4 };
});

const map = {
  schema: 1,
  id: 'nexus_v5',
  floor: 1,
  rev: 1,
  zone: { half: HALF, theme: 'forest', start: { x: 2, z: 4 }, safe: { x: 0, z: 0, half: HALF } },
  paths: NEXUS5_PATHS,
  water: [],
  props,
  blockers,
  colliders: [{ x: 0, z: 0, r: 1.4 }],
  walkable: { half: HALF - 2 },
  npcs: Object.entries(NEXUS5_NPCS).map(([id, [x, z]]) => ({ id, x, z })),
  rest: [{ kind: 'fountain', x: 0, z: 0 }],
  portals: Object.entries(NEXUS5_PORTALS).map(([to, [x, z]]) => ({ to, x, z, minLevel: 0 })),
  spawns: [],
};
writeFileSync('src/shared/data/maps/nexus_v5.json', JSON.stringify(map, null, 1) + '\n');
console.log('nexus_v5.json:', props.length, 'props,', blockers.length, 'blockers');
