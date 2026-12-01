// src/renderer/upcoming/colors.ts
//
// Game colours for the schedule, taken from each game's logo and toned to the
// AFGC navy look (no neon: mid saturation, mid lightness, so white text reads
// on top and the colours sit with the gold and navy).

export type Rgb = [number, number, number];

const hex2 = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
export const toHex = ([r, g, b]: Rgb) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
export const isHex = (s: string | undefined): s is string => !!s && /^#[0-9a-f]{6}$/i.test(s);
export const fromHex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;

export function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb(h: number, s: number, l: number): Rgb {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    t = ((t % 1) + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const k = h / 360;
  return [f(k + 1 / 3) * 255, f(k) * 255, f(k - 1 / 3) * 255];
}

/** A logo colour toned for the graphic: saturation 45–68%, lightness 40–52%. */
export function toneColor(hex: string): string {
  const [h, s, l] = rgbToHsl(fromHex(hex));
  // Yellows and oranges read muddy when dark: keep them a little lighter.
  const warm = h >= 30 && h <= 70;
  return toHex(hslToRgb(h, Math.max(0.45, Math.min(0.68, s)), Math.max(warm ? 0.46 : 0.4, Math.min(0.52, l))));
}

/** Toned stand-ins when a logo has no colour of its own (white or black logos). */
export const FALLBACK_COLORS = ['#c0404a', '#3f6fd0', '#3a9e6c', '#d9803f', '#7a5fd0', '#2f8fae', '#9fb63c', '#a87444'];

export function hueOf(hex: string): number {
  return rgbToHsl(fromHex(hex))[0];
}
export function lightnessOf(hex: string): number {
  return rgbToHsl(fromHex(hex))[2];
}
/** The same colour a step lighter or darker (to tell two blue logos apart). */
export function shiftLightness(hex: string, by: number): string {
  const [h, s, l] = rgbToHsl(fromHex(hex));
  return toHex(hslToRgb(h, s, Math.max(0.3, Math.min(0.66, l + by))));
}

/**
 * The logo's main colour (its biggest block of saturated pixels), or '' for a
 * logo that's only white, black or grey. Runs in the app (needs a canvas).
 */
export async function logoColor(dataUrl: string): Promise<string> {
  if (!dataUrl) return '';
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('logo'));
    img.src = dataUrl;
  });
  const N = 72;
  const scale = Math.min(1, N / Math.max(img.naturalWidth || N, img.naturalHeight || N));
  const w = Math.max(1, Math.round((img.naturalWidth || N) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || N) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  // 24 hue buckets, weighted by how colourful each pixel is.
  const buckets = Array.from({ length: 24 }, () => ({ wt: 0, r: 0, g: 0, b: 0 }));
  let solid = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    if (a < 0.5) continue;
    solid++;
    const rgb: Rgb = [data[i], data[i + 1], data[i + 2]];
    const [hh, s, l] = rgbToHsl(rgb);
    if (s < 0.35 || l < 0.14 || l > 0.9) continue;
    const wt = s * (1 - Math.abs(l - 0.5)) * a;
    const bk = buckets[Math.floor(hh / 15) % 24];
    bk.wt += wt;
    bk.r += rgb[0] * wt;
    bk.g += rgb[1] * wt;
    bk.b += rgb[2] * wt;
  }
  // Neighbouring buckets count together (a red that's half 0–15°, half 345–360°).
  let best = -1;
  let bestWt = 0;
  for (let i = 0; i < 24; i++) {
    const wt = buckets[i].wt + 0.5 * (buckets[(i + 23) % 24].wt + buckets[(i + 1) % 24].wt);
    if (wt > bestWt) {
      bestWt = wt;
      best = i;
    }
  }
  // A few coloured pixels in a white logo (an outline, a dot) don't make it a colour logo.
  if (best < 0 || buckets[best].wt < solid * 0.04) return '';
  const bk = buckets[best];
  return toHex([bk.r / bk.wt, bk.g / bk.wt, bk.b / bk.wt]);
}

/** A black-and-white copy of a picture (for the art behind schedule blocks), as a data URL. */
export async function grayscale(url: string, maxSide = 1200): Promise<string> {
  if (!url) return '';
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('art'));
    img.src = url;
  });
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return url;
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h);
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(px, 0, 0);
  return canvas.toDataURL('image/png');
}
