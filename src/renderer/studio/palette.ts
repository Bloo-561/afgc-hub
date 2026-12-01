// src/renderer/studio/palette.ts
//
// "Match the background": reads the colours of the picture you import and
// turns the theme you picked into one in those colours. The theme still sets
// the style (fonts, card shapes, layout); the picture sets the colours, and
// it's drawn full-bleed without the theme's own frame and decorations.
import type { Theme } from './kit';
import { fromHex, hslToRgb, rgbToHsl, toHex, type Rgb } from '../upcoming/colors';

export interface BgPalette {
  /** The picture's ground colour (its darker half, or lighter half on a light picture). */
  base: string;
  /** Its strongest colour ('' when the picture is only black, white and grey). */
  accent: string;
  /** A second colour clearly apart from the first, or ''. */
  accent2: string;
  /** Mostly light picture: dark text on it. */
  light: boolean;
}

const hsl = (h: number, s: number, l: number) => toHex(hslToRgb(((h % 360) + 360) % 360, Math.max(0, Math.min(1, s)), Math.max(0, Math.min(1, l))));
const luma = ([r, g, b]: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const rgba = (hex: string, a: number) => {
  const [r, g, b] = fromHex(hex);
  return `rgba(${r},${g},${b},${a})`;
};

/** The palette from raw RGBA pixels (any size; a small copy of the picture is plenty). */
export function paletteFromPixels(data: ArrayLike<number>): BgPalette | null {
  const px: Rgb[] = [];
  for (let i = 0; i + 3 < data.length; i += 4) if (data[i + 3] > 127) px.push([data[i], data[i + 1], data[i + 2]]);
  if (!px.length) return null;
  const lum = px.map(luma);
  const avg = lum.reduce((n, v) => n + v, 0) / lum.length;
  const light = avg > 0.6;
  // Ground: the average of the darker (or lighter) half.
  const sorted = [...lum].sort((a, b) => a - b);
  const mid = sorted[Math.floor(sorted.length / 2)];
  const half = px.filter((_, i) => (light ? lum[i] >= mid : lum[i] <= mid));
  const base = toHex(half.reduce<Rgb>((s, p) => [s[0] + p[0] / half.length, s[1] + p[1] / half.length, s[2] + p[2] / half.length], [0, 0, 0]));

  // Colours: 24 hue buckets, weighted by how colourful and how bright each pixel is.
  const buckets = Array.from({ length: 24 }, () => ({ wt: 0, r: 0, g: 0, b: 0 }));
  for (const p of px) {
    const [h, s, l] = rgbToHsl(p);
    if (s < 0.3 || l < 0.12 || l > 0.85) continue;
    const wt = s * s * Math.min(1, l * 2.2);
    const bk = buckets[Math.floor(h / 15) % 24];
    bk.wt += wt;
    bk.r += p[0] * wt;
    bk.g += p[1] * wt;
    bk.b += p[2] * wt;
  }
  const score = (i: number) => buckets[i].wt + 0.5 * (buckets[(i + 23) % 24].wt + buckets[(i + 1) % 24].wt);
  const order = buckets.map((_, i) => i).sort((a, b) => score(b) - score(a));
  const colourOf = (i: number) => toHex([buckets[i].r / buckets[i].wt, buckets[i].g / buckets[i].wt, buckets[i].b / buckets[i].wt]);
  const best = order[0];
  // A few coloured pixels in a black-and-white picture don't make a colour.
  const accent = buckets[best].wt > px.length * 0.01 ? colourOf(best) : '';
  let accent2 = '';
  if (accent) {
    const second = order.find((i) => {
      const d = Math.abs(i - best) * 15;
      return Math.min(d, 360 - d) >= 45 && buckets[i].wt > 0 && score(i) >= score(best) * 0.22;
    });
    if (second !== undefined) accent2 = colourOf(second);
  }
  return { base, accent, accent2, light };
}

/** Reads a picture (data: URL) in the app. */
export async function backgroundPalette(url: string): Promise<BgPalette | null> {
  if (!url) return null;
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('background'));
    img.src = url;
  });
  const scale = Math.min(1, 160 / Math.max(img.naturalWidth || 160, img.naturalHeight || 90));
  const w = Math.max(1, Math.round((img.naturalWidth || 160) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 90) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  return paletteFromPixels(ctx.getImageData(0, 0, w, h).data);
}

/**
 * The theme you picked, in the picture's colours. `accent` (your accent colour,
 * if you set one) wins over the picture's.
 */
export function themeFromPalette(base: Theme, pal: BgPalette, accent?: string): Theme {
  const ground = rgbToHsl(fromHex(pal.base));
  const pick = /^#[0-9a-f]{6}$/i.test(accent || '') ? (accent as string) : pal.accent;
  const [h0, s0] = pick ? rgbToHsl(fromHex(pick)) : [ground[0], 0.5];
  const h = h0;
  const gh = ground[1] > 0.12 ? ground[0] : h;
  const s = Math.max(0.6, s0);
  if (!pal.light) {
    const acc = pick && pick === accent ? pick : hsl(h, s, Math.max(0.5, Math.min(0.62, rgbToHsl(fromHex(pick || '#888888'))[2])));
    const acc2 = pal.accent2 ? hsl(rgbToHsl(fromHex(pal.accent2))[0], Math.max(0.55, rgbToHsl(fromHex(pal.accent2))[1]), 0.62) : hsl(h, s, 0.8);
    return {
      ...base,
      light: false,
      matched: true,
      bg: hsl(gh, Math.min(0.5, ground[1] + 0.1), Math.min(0.1, ground[2])),
      c: {
        ...base.c,
        text: '#ffffff',
        muted: hsl(h, 0.28, 0.76),
        faint: hsl(h, 0.18, 0.46),
        accent: acc,
        accent2: acc2,
        accentB: acc2,
        onAccent: luma(fromHex(acc)) > 0.55 ? hsl(h, 0.5, 0.08) : '#ffffff',
        panel: rgba(hsl(gh, 0.35, 0.07), 0.84),
        panelLine: hsl(h, 0.55, 0.36),
        cardText: '#ffffff',
        cardMuted: hsl(h, 0.28, 0.76),
        points: acc,
        strip: rgba(hsl(gh, 0.4, 0.05), 0.88),
        tint: hsl(h, 0.5, 0.14),
      },
    };
  }
  const ink = hsl(gh, 0.35, 0.1);
  const acc = pick && pick === accent ? pick : hsl(h, s, Math.max(0.4, Math.min(0.52, rgbToHsl(fromHex(pick || '#666666'))[2])));
  return {
    ...base,
    light: true,
    matched: true,
    bg: hsl(gh, Math.min(0.4, ground[1]), Math.max(0.9, ground[2])),
    c: {
      ...base.c,
      text: ink,
      muted: hsl(h, 0.15, 0.36),
      faint: hsl(h, 0.12, 0.62),
      accent: acc,
      accent2: ink,
      accentB: pal.accent2 ? hsl(rgbToHsl(fromHex(pal.accent2))[0], 0.6, 0.45) : hsl(h, 0.4, 0.3),
      onAccent: luma(fromHex(acc)) > 0.55 ? ink : '#ffffff',
      panel: rgba(hsl(gh, 0.3, 0.97), 0.9),
      panelLine: hsl(h, 0.3, 0.3),
      cardText: ink,
      cardMuted: hsl(h, 0.15, 0.36),
      points: acc,
      strip: rgba(hsl(gh, 0.3, 0.97), 0.92),
      tint: hsl(h, 0.3, 0.88),
    },
  };
}
