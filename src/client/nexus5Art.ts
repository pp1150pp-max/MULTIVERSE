// Pictures of the trial map nexus_v5 (owner 2026-12-11): the painted ground lying flat, the cliff hanging under the island's edge,
// and labelled stand-ins for the pictures not drawn yet. Layout: src/shared/data/nexus5.ts.
import * as THREE from 'three';
import { NEXUS5_ISLAND, NEXUS5_PATHS, NEXUS5_PLAZA, NEXUS5_PORTALS, NEXUS5_PROPS, NEXUS5_STREAM, NEXUS5_STREAM_HALF, type P2 } from '../shared/data/nexus5';
import { imgUrl } from './img';

export const NEXUS5_KEYS: string[] = [...new Set(NEXUS5_PROPS.map((p) => p.key))];
const DIR = 'assets/sprites/paper/nexus5/';
const OUTLINE = '#3b2a20';

/** A simple labelled shape standing in for a picture that is not drawn yet. */
export function drawNexus5StandIn(key: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const tree = /tree|pine/.test(key);
  const low = /bench|flowers|bush|rock|reeds|ice|lava|bridge|rise|lamp/.test(key);
  c.width = 256;
  c.height = tree ? 320 : low ? 160 : 256;
  const g = c.getContext('2d')!;
  g.lineWidth = 6;
  g.strokeStyle = OUTLINE;
  if (tree) {
    g.fillStyle = '#7a5434';
    g.fillRect(112, 200, 32, 116);
    g.strokeRect(112, 200, 32, 116);
    g.fillStyle = /snow/.test(key) ? '#e8f0f4' : /yellow/.test(key) ? '#d9c45a' : /pink/.test(key) ? '#f0a8c0' : /dead/.test(key) ? '#c8683a' : '#6fae4a';
    g.beginPath();
    g.arc(128, 120, 100, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  } else {
    g.fillStyle = /cottage|mill/.test(key) ? '#d9b98a' : /stall/.test(key) ? '#e0a070' : /water/.test(key) ? '#6fb8e0' : '#b8a890';
    g.beginPath();
    g.roundRect(8, 8, 240, c.height - 16, 24);
    g.fill();
    g.stroke();
  }
  g.fillStyle = '#2a1d15';
  g.font = 'bold 26px sans-serif';
  g.textAlign = 'center';
  g.fillText(key.replace('nx_', ''), 128, c.height / 2 + 9);
  return c;
}

/** The island's ground picture covers this box (the island's own extent). */
function islandBox(): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const xs = NEXUS5_ISLAND.map((p) => p[0]);
  const zs = NEXUS5_ISLAND.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

/** A stand-in ground drawn from the layout until nx_ground.png exists: grass, paths, plaza, stream and the 4 lands' circles. */
function paintStandInGround(): HTMLCanvasElement {
  const b = islandBox();
  const S = 2048;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const P = (x: number, z: number): [number, number] => [((x - b.minX) / (b.maxX - b.minX)) * S, ((z - b.minZ) / (b.maxZ - b.minZ)) * S];
  const k = S / (b.maxX - b.minX);
  const line = (pts: P2[], w: number, colour: string) => {
    g.strokeStyle = colour;
    g.lineWidth = w * k;
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    pts.forEach(([x, z], i) => (i ? g.lineTo(...P(x, z)) : g.moveTo(...P(x, z))));
    g.stroke();
  };
  g.save();
  g.beginPath();
  NEXUS5_ISLAND.forEach(([x, z], i) => (i ? g.lineTo(...P(x, z)) : g.moveTo(...P(x, z))));
  g.closePath();
  g.fillStyle = '#8fbf5a';
  g.fill();
  g.clip();
  const land: Record<string, string> = { emerald_forest: '#4f8f3a', misty_marsh: '#7d8f74', ashen_isle: '#4a3c3a', frost_reach: '#e4eef4' };
  const ring: Record<string, string> = { emerald_forest: '#7dff9a', misty_marsh: '#e8f0d0', ashen_isle: '#ff9a3a', frost_reach: '#7ac8ff' };
  for (const [to, [x, z]] of Object.entries(NEXUS5_PORTALS)) {
    g.fillStyle = land[to];
    g.beginPath();
    g.arc(...P(x, z), 9 * k, 0, Math.PI * 2);
    g.fill();
  }
  for (const p of NEXUS5_PATHS) line(p.pts, p.w + 0.5, '#c9ad7f');
  for (const p of NEXUS5_PATHS) line(p.pts, p.w, '#e8d4a8');
  g.fillStyle = '#e2cca0';
  g.beginPath();
  g.arc(...P(0, 0), NEXUS5_PLAZA * k, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#a89878';
  g.lineWidth = 0.6 * k;
  g.beginPath();
  g.arc(...P(0, 0), 2.2 * k, 0, Math.PI * 2);
  g.stroke();
  for (const s of NEXUS5_STREAM) {
    line(s, NEXUS5_STREAM_HALF * 2 + 0.4, '#5a7a8a');
    line(s, NEXUS5_STREAM_HALF * 2, '#6fb8e0');
  }
  for (const [to, [x, z]] of Object.entries(NEXUS5_PORTALS)) {
    g.strokeStyle = ring[to];
    g.lineWidth = 0.5 * k;
    for (const r of [2.6, 2]) {
      g.beginPath();
      g.arc(...P(x, z), r * k, 0, Math.PI * 2);
      g.stroke();
    }
  }
  g.restore();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.35 * k;
  g.beginPath();
  NEXUS5_ISLAND.forEach(([x, z], i) => (i ? g.lineTo(...P(x, z)) : g.moveTo(...P(x, z))));
  g.closePath();
  g.stroke();
  return c;
}

/** Magenta (the art's background) to transparent, and the box of what is left (0..1 of the picture). */
function keyAndMeasure(img: HTMLImageElement): { canvas: HTMLCanvasElement; box: [number, number, number, number] } {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      const m = Math.min(d.data[i], d.data[i + 2]) - d.data[i + 1];
      if (m > 120) d.data[i + 3] = 0;
      else if (m > 40) d.data[i + 3] = Math.round(255 * (1 - (m - 40) / 80));
      if (d.data[i + 3] > 128) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  g.putImageData(d, 0, 0);
  return { canvas: c, box: [x0 / c.width, y0 / c.height, (x1 + 1) / c.width, (y1 + 1) / c.height] };
}

/** The flat ground and the cliff under the island's edge. The picture is fitted so its land covers the island's extent. */
export function buildNexus5Island(): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const b = islandBox();
  const tex = new THREE.CanvasTexture(paintStandInGround());
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide });
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(geo, mat);
  const fit = (box: [number, number, number, number]) => {
    // The picture's land box lands on the island's extent.
    const w = (b.maxX - b.minX) / (box[2] - box[0]);
    const h = (b.maxZ - b.minZ) / (box[3] - box[1]);
    ground.scale.set(w, 1, h);
    ground.position.set(b.minX - box[0] * w + w / 2, 0, b.minZ - box[1] * h + h / 2);
  };
  fit([0, 0, 1, 1]);
  ground.renderOrder = -10;
  group.add(ground);
  owned.push(tex, mat, geo);
  const img = new Image();
  img.onload = () => {
    const { canvas, box } = keyAndMeasure(img);
    const real = new THREE.CanvasTexture(canvas);
    real.colorSpace = THREE.SRGBColorSpace;
    real.anisotropy = 4;
    mat.map = real;
    mat.needsUpdate = true;
    owned.push(real);
    fit(box);
  };
  img.src = imgUrl(`${DIR}nx_ground.png`);

  // The cliff: each edge of the island hangs a wall down into space; the camera sees the ones facing it (south).
  const DEPTH = 7;
  const pos: number[] = [];
  const uv: number[] = [];
  let run = 0;
  const pts = NEXUS5_ISLAND;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    const u0 = run / 8;
    const u1 = (run + len) / 8;
    run += len;
    pos.push(ax, 0, az, bx, 0, bz, bx, -DEPTH, bz, ax, 0, az, bx, -DEPTH, bz, ax, -DEPTH, az);
    uv.push(u0, 1, u1, 1, u1, 0, u0, 1, u1, 0, u0, 0);
  }
  const cliffGeo = new THREE.BufferGeometry();
  cliffGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  cliffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const fallback = document.createElement('canvas');
  fallback.width = 8;
  fallback.height = 64;
  const fg = fallback.getContext('2d')!;
  const grad = fg.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, '#6b4a2e');
  grad.addColorStop(0.08, '#3b2a20');
  grad.addColorStop(0.15, '#7a5a3e');
  grad.addColorStop(1, '#1a1020');
  fg.fillStyle = grad;
  fg.fillRect(0, 0, 8, 64);
  const cliffTex = new THREE.CanvasTexture(fallback);
  cliffTex.colorSpace = THREE.SRGBColorSpace;
  cliffTex.wrapS = THREE.RepeatWrapping;
  const cliffMat = new THREE.MeshBasicMaterial({ map: cliffTex, side: THREE.DoubleSide, transparent: true });
  const cliff = new THREE.Mesh(cliffGeo, cliffMat);
  cliff.renderOrder = -11;
  group.add(cliff);
  owned.push(cliffGeo, cliffTex, cliffMat);
  new THREE.TextureLoader().load(imgUrl(`${DIR}nx_island_cliff.png`), (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    // The uv above repeats every 8 units; the strip keeps its own proportions over the cliff's depth.
    const img = t.image as { width: number; height: number };
    t.repeat.x = 8 / ((DEPTH * img.width) / img.height);
    cliffMat.map = t;
    cliffMat.needsUpdate = true;
    owned.push(t);
  });
  return { group, dispose: () => owned.forEach((o) => o.dispose()) };
}
