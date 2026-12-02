// Build-only Vite plugin: ships the sprite PNGs from public/assets/sprites/ as WebP.
// The PNGs stay in the repo (new art is still added as PNG); dev serves them as they are.
// - index.html and CSS: `assets/sprites/….png` is rewritten to `.webp` in the build output.
// - TS code: paths go through imgUrl() (src/client/img.ts), which does the same outside dev.
// - After the build, every PNG under <outDir>/assets/sprites/ is converted and the PNG copy removed,
//   so a path that missed the rewrite fails loudly instead of quietly loading the big file.
// Converted files are cached in node_modules/.cache/sprites-webp/ by content hash, so rebuilds are quick.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
// sharp is loaded only when a build converts files, so dev and checkouts without it still start.
type Sharp = typeof import('sharp');

/** Picked with the owner from side-by-side tests: q90 with smart chroma subsampling, alpha kept exact. */
const WEBP = { quality: 90, smartSubsample: true, alphaQuality: 100, effort: 4 } as const;
const SETTINGS_KEY = JSON.stringify(WEBP);
/**
 * Low-memory mode (src/client/lowMem.ts, owner 2026-12-02): every picture whose longer side is at least HALF_MIN px
 * also gets `<name>.half.webp` at half width and height (a quarter of the memory), and `sizes.json` lists those
 * pictures' full sizes ({"paper/monsters/kraken.png": [9900, 1960]}), so the game knows which have a half copy and
 * can lay out a monster before its picture is loaded. The /admin threshold can't go lower (FX_LAYER_RANGE.memHalfMin).
 */
const HALF_MIN = 256;
const SPRITE_PNG = /(assets\/sprites\/[^"'()\s]+)\.png/g;

async function listPngs(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listPngs(p)));
    else if (e.name.toLowerCase().endsWith('.png')) out.push(p);
  }
  return out;
}

/** The cached conversion of `data` (`tag` names the variant), made with `make` the first time. */
async function cachedWebp(data: Buffer, tag: string, cacheDir: string, make: () => Promise<Buffer>): Promise<Buffer> {
  const key = createHash('sha1').update(SETTINGS_KEY).update(tag).update(data).digest('hex');
  const cached = join(cacheDir, key + '.webp');
  try {
    return await readFile(cached);
  } catch {
    const webp = await make();
    await writeFile(cached, webp);
    return webp;
  }
}

async function convert(sharp: Sharp, png: string, cacheDir: string): Promise<{ before: number; after: number; size: [number, number] | null }> {
  const data = await readFile(png);
  const webp = await cachedWebp(data, '', cacheDir, () => sharp(data).webp(WEBP).toBuffer());
  const base = png.slice(0, -4);
  const target = base + '.webp';
  if (await stat(target).then(() => true, () => false)) throw new Error(`[sprites-webp] ${target} already exists next to its PNG`);
  await writeFile(target, webp);
  const { width = 0, height = 0 } = await sharp(data).metadata();
  let size: [number, number] | null = null;
  if (Math.max(width, height) >= HALF_MIN) {
    const half = await cachedWebp(data, 'half', cacheDir, () =>
      sharp(data).resize(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2)), { fit: 'fill' }).webp(WEBP).toBuffer());
    await writeFile(base + '.half.webp', half);
    size = [width, height];
  }
  await rm(png);
  return { before: data.length, after: webp.length, size };
}

export function spritesWebp() {
  let outDir = '';
  let root = '';
  return {
    name: 'sprites-webp',
    apply: 'build' as const,
    configResolved(config: { root: string; build: { outDir: string } }) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    transformIndexHtml: {
      order: 'post' as const,
      handler: (html: string) => html.replace(SPRITE_PNG, '$1.webp'),
    },
    generateBundle(_opts: unknown, bundle: Record<string, { type: string; fileName: string; source?: string | Uint8Array }>) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || typeof file.source !== 'string') continue;
        if (file.fileName.endsWith('.css')) file.source = file.source.replace(SPRITE_PNG, '$1.webp');
      }
    },
    async closeBundle() {
      const sprites = join(outDir, 'assets', 'sprites');
      if (!(await stat(sprites).then((s) => s.isDirectory(), () => false))) return;
      const cacheDir = join(root, 'node_modules', '.cache', 'sprites-webp');
      await mkdir(cacheDir, { recursive: true });
      const pngs = await listPngs(sprites);
      const { default: sharp } = await import('sharp');
      let before = 0, after = 0, next = 0;
      const sizes: Record<string, [number, number]> = {};
      const worker = async () => {
        while (next < pngs.length) {
          const png = pngs[next++];
          const r = await convert(sharp, png, cacheDir);
          before += r.before;
          after += r.after;
          if (r.size) sizes[relative(sprites, png).split(sep).join('/')] = r.size;
        }
      };
      await Promise.all(Array.from({ length: 8 }, worker));
      const sorted = Object.keys(sizes).sort().map((k) => [k, sizes[k]]);
      await writeFile(join(sprites, 'sizes.json'), JSON.stringify(Object.fromEntries(sorted)));
      const mb = (n: number) => (n / 1e6).toFixed(1) + ' MB';
      console.log(`[sprites-webp] ${pngs.length} PNG → WebP: ${mb(before)} → ${mb(after)}; ${sorted.length} half copies`);
    },
  };
}
