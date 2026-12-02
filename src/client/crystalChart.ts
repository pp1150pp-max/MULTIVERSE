// The price chart of the crystal market tab: candles with volume bars under them, drawn on a canvas (no library).
// Only numbers and times go on the canvas, so there is nothing to translate.
import type { CrystalCandle, CrystalInterval } from '../shared/crystalMarket';
import { CMK_CANDLES } from '../shared/crystalMarket';

const UP = '#4cd07a';
const DOWN = '#ff6b5e';
const GRID = 'rgba(201, 162, 74, 0.18)';
const TEXT = '#b9b0cf';
/** Space on the right for the price labels. */
const AXIS_W = 52;
const HEIGHT = 180;
/** Share of the height the volume bars take. */
const VOL_PART = 0.22;

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const two = (n: number) => String(n).padStart(2, '0');

/** A candle's start in Thai time: "14:00" for an hour, "02/12" for a day. */
export function candleTime(t: number, iv: CrystalInterval): string {
  const d = new Date(t + 7 * 3_600_000);
  return iv === 'h' ? `${two(d.getUTCHours())}:00` : `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}`;
}

/**
 * Draws `candles` (the latest of CMK_CANDLES[iv].n, aligned to the right) at the canvas' width on screen.
 * `hover` = the index of the candle under the pointer. False = the canvas isn't on screen yet.
 */
export function drawCandles(canvas: HTMLCanvasElement, candles: readonly CrystalCandle[], iv: CrystalInterval, hover: number | null = null): boolean {
  const w = canvas.clientWidth;
  if (!w) return false;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(HEIGHT * dpr);
  const g = canvas.getContext('2d');
  if (!g) return false;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, HEIGHT);
  if (!candles.length) return true;
  const plotW = w - AXIS_W;
  const volH = HEIGHT * VOL_PART;
  const priceH = HEIGHT - volH - 22;
  let lo = Math.min(...candles.map((c) => c.low));
  let hi = Math.max(...candles.map((c) => c.high));
  // A flat market still needs some height to sit in.
  const pad = Math.max((hi - lo) * 0.08, hi === lo ? Math.max(1, hi * 0.05) : 0);
  lo = Math.max(0, lo - pad);
  hi += pad;
  const y = (p: number) => 6 + (1 - (p - lo) / (hi - lo)) * priceH;
  const n = CMK_CANDLES[iv].n;
  const step = plotW / n;
  const x = (i: number) => (n - candles.length + i + 0.5) * step;

  g.font = '10px sans-serif';
  g.textBaseline = 'middle';
  g.fillStyle = TEXT;
  g.strokeStyle = GRID;
  g.lineWidth = 1;
  for (const p of [hi, (hi + lo) / 2, lo]) {
    g.beginPath();
    g.moveTo(0, Math.round(y(p)) + 0.5);
    g.lineTo(plotW, Math.round(y(p)) + 0.5);
    g.stroke();
    g.fillText(fmt(p), plotW + 4, y(p));
  }

  const maxVol = Math.max(1, ...candles.map((c) => c.vol));
  const volBase = HEIGHT - 14;
  const body = Math.max(1, Math.floor(step * 0.68));
  candles.forEach((c, i) => {
    const color = c.close >= c.open ? UP : DOWN;
    const cx = x(i);
    g.fillStyle = color;
    g.strokeStyle = color;
    g.beginPath();
    g.moveTo(Math.round(cx) + 0.5, y(c.high));
    g.lineTo(Math.round(cx) + 0.5, y(c.low));
    g.stroke();
    const top = y(Math.max(c.open, c.close));
    g.fillRect(Math.round(cx - body / 2), top, body, Math.max(1, y(Math.min(c.open, c.close)) - top));
    if (c.vol) {
      const h = Math.max(1, (c.vol / maxVol) * (volH - 4));
      g.globalAlpha = 0.45;
      g.fillRect(Math.round(cx - body / 2), volBase - h, body, h);
      g.globalAlpha = 1;
    }
  });
  if (hover !== null && candles[hover]) {
    g.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    g.beginPath();
    g.moveTo(Math.round(x(hover)) + 0.5, 0);
    g.lineTo(Math.round(x(hover)) + 0.5, volBase);
    g.stroke();
  }
  // Times: the first, the middle and the latest candle.
  g.fillStyle = TEXT;
  g.textBaseline = 'alphabetic';
  for (const [i, align] of [[0, 'left'], [Math.floor((candles.length - 1) / 2), 'center'], [candles.length - 1, 'right']] as const) {
    if (align === 'center' && candles.length < 12) continue;
    if (align === 'left' && candles.length < 6) continue;
    g.textAlign = align;
    g.fillText(candleTime(candles[i].t, iv), align === 'left' ? x(i) - step / 2 : align === 'right' ? x(i) + step / 2 : x(i), HEIGHT - 2);
  }
  g.textAlign = 'left';
  return true;
}

/** The candle under `px` (a pointer position inside the canvas), or null. */
export function candleAt(canvas: HTMLCanvasElement, count: number, iv: CrystalInterval, px: number): number | null {
  const plotW = canvas.clientWidth - AXIS_W;
  if (plotW <= 0) return null;
  const n = CMK_CANDLES[iv].n;
  const i = Math.floor(px / (plotW / n)) - (n - count);
  return i >= 0 && i < count ? i : null;
}
