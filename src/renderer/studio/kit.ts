// src/renderer/studio/kit.ts
//
// The shared drawing kit for the graphics studio: the themes (AFGC, GBVS
// World Tour, Arc World Tour, AWT Tokon, EVO, and three looks taken from your
// own tour graphics: GBVS silver bars, AWT rankings, Tokon paper) and the
// pieces every graphic is made of: background, title block, cards, plates,
// pills, VS marks, character art (one character or a team), placements and
// the footer. Each graphic only does layout and calls these, so a new theme
// restyles all of them at once.
import type { StudioArt, StudioThemeId } from '../../shared/studio';
import { WIDTHS } from './widths';

export const W = 1920;
export const H = 1080;

export const esc = (s: string | number | null | undefined) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
export const r1 = (n: number) => Math.round(n * 10) / 10;

/* ───────────── text measuring ───────────── */

export type FontKey = keyof typeof WIDTHS;

const CJK = /[　-鿿가-힯＀-￯]/;
/**
 * Japanese / Chinese / Korean characters come from a fallback font whose glyphs fill
 * the whole em, so next to a condensed caps font (Bebas, Anton) they tower over the
 * Latin letters and run into the sponsor line. They're drawn at this share of the size,
 * about the height of the capitals.
 */
export const CJK_SCALE = 0.78;
const CJK_RUN = /([　-鿿가-힯＀-￯]+)/;
/** Escaped text with each CJK run in a smaller tspan (plain escaped text when there is none). */
export function cjkMarkup(str: string, size: number, escape: (s: string) => string): string {
  if (!CJK.test(str)) return escape(str);
  return str
    .split(CJK_RUN)
    .map((part, i) => (!part ? '' : i % 2 ? `<tspan font-size="${Math.round(size * CJK_SCALE * 10) / 10}">${escape(part)}</tspan>` : escape(part)))
    .join('');
}

/** Width of `text` at `size`, from the real glyph widths of the font. */
export function measure(text: string, size: number, key: FontKey, spacing = 0): number {
  const table = WIDTHS[key] || WIDTHS.montserrat800;
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) || 0;
    if (c >= 32 && c <= 126) w += table[c - 32];
    else if (CJK.test(ch)) w += CJK_SCALE; // drawn smaller, see cjkMarkup
    else w += table[33] * 0.95; // accented letters ≈ "A"
    w += spacing / size;
  }
  return w * size;
}

/** Largest size from `size` down to `min` at which `text` fits in `maxW`. */
export function fit(text: string, maxW: number, size: number, min: number, key: FontKey, spacing = 0): number {
  const w = measure(text, size, key, spacing);
  if (w <= maxW) return size;
  return Math.max(min, Math.floor((size * maxW) / Math.max(1, w)));
}

/* ───────────── themes ───────────── */

export interface FontSpec {
  /** CSS font-family list. */
  css: string;
  key: FontKey;
  weight: number;
  italic?: boolean;
  /** Letter spacing in px at 20px, scaled with the size. */
  spacing: number;
}

export type LayoutId = 'cards' | 'rankings' | 'combined' | 'slots' | 'regions' | 'bending' | 'finalists' | 'usage' | 'race';

export interface Theme {
  id: StudioThemeId;
  name: string;
  /** Heading in the theme picker. */
  group: string;
  light: boolean;
  c: {
    /** Text on the background. */
    text: string;
    muted: string;
    faint: string;
    accent: string;
    accent2: string;
    /** Second colour for things that alternate (Tokon orange / blue). */
    accentB: string;
    onAccent: string;
    panel: string;
    panelLine: string;
    /** Text on cards and bars (dark on the silver and paper looks). */
    cardText: string;
    cardMuted: string;
    /** Points ("798 PTS"). */
    points: string;
    /** Name strip under the art on matchup cards. */
    strip: string;
    /** Behind character art. */
    tint: string;
  };
  display: FontSpec;
  /** Player names. */
  player: FontSpec;
  label: FontSpec;
  number: FontSpec;
  /** Points text. */
  pointsFont: FontSpec;
  /** Slanted cards: horizontal shift per pixel of height (0 = straight). */
  slant: number;
  radius: number;
  /** Rank / placement plates beside bars (your tour looks) instead of big numbers. */
  plates: boolean;
  /** Leaderboard layout when you haven't picked one. */
  layout: LayoutId;
  /** Coloured from your background picture ("Match the background"): the picture is the whole background. */
  matched?: boolean;
  /** Ground colour behind everything (matched themes). */
  bg?: string;
}

const JP = "'Hiragino Kaku Gothic ProN', 'Yu Gothic', 'Meiryo', 'Microsoft YaHei', sans-serif";
const MONT = `'Montserrat', ${JP}`;
const INTER = `'Inter', 'Inter 18pt', 'Montserrat', ${JP}`;
const BEBAS = `'Bebas Neue', 'Anton', 'Impact', ${JP}`;
const OPEN = `'Open Sans', 'Noto Sans', 'Inter', ${JP}`;
const ANTON = `'Anton', 'Impact', ${MONT}`;

const bebas = (spacing = 1): FontSpec => ({ css: BEBAS, key: 'bebas', weight: 400, spacing });
const openBold = (spacing = 0): FontSpec => ({ css: OPEN, key: 'opensans700', weight: 700, spacing });

export const THEMES: Record<StudioThemeId, Theme> = {
  afgc: {
    id: 'afgc',
    name: 'AFGC',
    group: 'AFGC',
    light: false,
    c: { text: '#ffffff', muted: '#9fb0d6', faint: '#5d6f9e', accent: '#d2ab56', accent2: '#f3e2a2', accentB: '#f3e2a2', onAccent: '#000d2f', panel: '#04194f', panelLine: '#1d3a80', cardText: '#ffffff', cardMuted: '#9fb0d6', points: '#d2ab56', strip: '#03154a', tint: '#08215f' },
    display: { css: MONT, key: 'montserrat900', weight: 900, spacing: 0 },
    player: { css: MONT, key: 'montserrat800', weight: 800, spacing: 0.5 },
    label: { css: MONT, key: 'montserrat700', weight: 700, spacing: 4 },
    number: { css: MONT, key: 'montserrat900', weight: 900, spacing: 0 },
    pointsFont: { css: MONT, key: 'montserrat900', weight: 900, spacing: 0 },
    slant: 0,
    radius: 4,
    plates: false,
    layout: 'cards',
  },
  gbvs: {
    id: 'gbvs',
    name: 'GBVS World Tour · site',
    group: 'GBVS World Tour',
    light: false,
    c: { text: '#ffffff', muted: '#aab2c0', faint: '#646c7c', accent: '#3864ce', accent2: '#ffd600', accentB: '#ffd600', onAccent: '#ffffff', panel: '#141821', panelLine: '#8c93a3', cardText: '#ffffff', cardMuted: '#aab2c0', points: '#ffffff', strip: '#0d1016', tint: '#1e2533' },
    display: { css: `'Marcellus', 'Georgia', serif`, key: 'marcellus', weight: 400, spacing: 3 },
    player: { css: `'Marcellus', 'Georgia', ${JP}`, key: 'marcellus', weight: 400, spacing: 1.5 },
    label: { css: INTER, key: 'inter700', weight: 700, spacing: 3.5 },
    number: { css: `'Marcellus', 'Georgia', serif`, key: 'marcellus', weight: 400, spacing: 0 },
    pointsFont: { css: `'Marcellus', 'Georgia', serif`, key: 'marcellus', weight: 400, spacing: 0 },
    slant: 0,
    radius: 2,
    plates: false,
    layout: 'cards',
  },
  gbvsbars: {
    id: 'gbvsbars',
    name: 'GBVS World Tour · silver bars (your look)',
    group: 'GBVS World Tour',
    light: false,
    c: { text: '#e4e4e4', muted: '#a3a3a3', faint: '#5e5e5e', accent: '#4e664e', accent2: '#1c3f5e', accentB: '#4e4e4e', onAccent: '#ffffff', panel: '#bdbdbd', panelLine: '#e9e9e9', cardText: '#092023', cardMuted: '#2f4a52', points: '#004b4a', strip: 'url(#kBar)', tint: '#1b1b1b' },
    display: { css: `'Marcellus', 'Georgia', serif`, key: 'marcellus', weight: 400, spacing: 1 },
    player: bebas(1.2),
    label: openBold(2),
    number: bebas(0.5),
    pointsFont: openBold(2.5),
    slant: 0,
    radius: 0,
    plates: true,
    layout: 'combined',
  },
  awt: {
    id: 'awt',
    name: 'Arc World Tour · site',
    group: 'Arc World Tour',
    light: false,
    c: { text: '#ffffff', muted: '#bdbdbd', faint: '#6a6a6a', accent: '#e4ff00', accent2: '#ff2a2a', accentB: '#ff2a2a', onAccent: '#050505', panel: '#121212', panelLine: '#2c2c2c', cardText: '#ffffff', cardMuted: '#bdbdbd', points: '#e4ff00', strip: '#0b0b0b', tint: '#1a1a1a' },
    display: { css: ANTON, key: 'anton', weight: 400, spacing: 1 },
    player: { css: ANTON, key: 'anton', weight: 400, spacing: 1 },
    label: { css: INTER, key: 'inter700', weight: 800, spacing: 2.5 },
    number: { css: ANTON, key: 'anton', weight: 400, spacing: 0 },
    pointsFont: { css: ANTON, key: 'anton', weight: 400, spacing: 0 },
    slant: 0.26,
    radius: 0,
    plates: false,
    layout: 'cards',
  },
  awtrank: {
    id: 'awtrank',
    name: 'Arc World Tour · rankings (your look)',
    group: 'Arc World Tour',
    light: false,
    c: { text: '#ffffff', muted: '#b4aec4', faint: '#5a5468', accent: '#ffd700', accent2: '#ffec4e', accentB: '#690025', onAccent: '#ffffff', panel: 'rgba(9,19,28,0.94)', panelLine: '#1b2a3a', cardText: '#ffffff', cardMuted: '#9aa6b8', points: '#eb995b', strip: '#09131c', tint: '#111a25' },
    display: bebas(1.5),
    player: bebas(0.8),
    label: bebas(1.6),
    number: bebas(0.5),
    pointsFont: openBold(2),
    slant: 0,
    radius: 0,
    plates: true,
    layout: 'rankings',
  },
  tokon: {
    id: 'tokon',
    name: 'Arc World Tour (Tōkon) · site',
    group: 'Arc World Tour (Tōkon)',
    light: true,
    c: { text: '#2b2f25', muted: '#666b5b', faint: '#a5a998', accent: '#ff6b00', accent2: '#404539', accentB: '#404539', onAccent: '#ffffff', panel: '#ffffff', panelLine: '#404539', cardText: '#404539', cardMuted: '#666b5b', points: '#ff6b00', strip: '#ffffff', tint: '#e4ddcc' },
    display: { css: ANTON, key: 'anton', weight: 400, spacing: 1 },
    player: { css: ANTON, key: 'anton', weight: 400, spacing: 1 },
    label: { css: INTER, key: 'inter700', weight: 800, spacing: 2.5 },
    number: { css: ANTON, key: 'anton', weight: 400, spacing: 0 },
    pointsFont: { css: ANTON, key: 'anton', weight: 400, spacing: 0 },
    slant: 0,
    radius: 0,
    plates: false,
    layout: 'cards',
  },
  tokonpaper: {
    id: 'tokonpaper',
    name: 'Tōkon · paper (your look)',
    group: 'Arc World Tour (Tōkon)',
    light: true,
    c: { text: '#16151c', muted: '#5f5a52', faint: '#a69f93', accent: '#fb701e', accent2: '#16151c', accentB: '#02a6ff', onAccent: '#efe6da', panel: '#f7f2e9', panelLine: '#16151c', cardText: '#16151c', cardMuted: '#6a645b', points: '#16151c', strip: '#f7f2e9', tint: '#e2d8c9' },
    display: { css: ANTON, key: 'anton', weight: 400, spacing: 0.5 },
    player: bebas(1),
    label: bebas(1.6),
    number: { css: ANTON, key: 'anton', weight: 400, spacing: 0 },
    pointsFont: openBold(1.5),
    slant: 0,
    radius: 0,
    plates: true,
    layout: 'slots',
  },
  evo: {
    id: 'evo',
    name: 'EVO',
    group: 'EVO',
    light: false,
    c: { text: '#f5f6f4', muted: '#c3c8e5', faint: '#6e7499', accent: '#d8ab17', accent2: '#67a9ff', accentB: '#67a9ff', onAccent: '#000025', panel: 'rgba(245,246,244,0.07)', panelLine: 'rgba(245,246,244,0.22)', cardText: '#f5f6f4', cardMuted: '#c3c8e5', points: '#d8ab17', strip: 'rgba(0,0,37,0.55)', tint: 'rgba(103,169,255,0.10)' },
    display: { css: `'Barlow Condensed', 'Barlow Condensed ExtraBold', 'Impact', ${MONT}`, key: 'barlow', weight: 800, italic: true, spacing: 1 },
    player: { css: `'Barlow Condensed', 'Barlow Condensed ExtraBold', 'Impact', ${MONT}`, key: 'barlow', weight: 800, italic: true, spacing: 1 },
    label: { css: INTER, key: 'inter700', weight: 700, spacing: 2.5 },
    number: { css: `'Barlow Condensed', 'Barlow Condensed ExtraBold', 'Impact', ${MONT}`, key: 'barlow', weight: 800, italic: true, spacing: 0 },
    pointsFont: { css: `'Barlow Condensed', 'Barlow Condensed ExtraBold', 'Impact', ${MONT}`, key: 'barlow', weight: 800, italic: true, spacing: 0 },
    slant: 0,
    radius: 14,
    plates: false,
    layout: 'cards',
  },
  probend: {
    id: 'probend',
    name: 'Pro Bending Circuit',
    group: 'Pro Bending Circuit (Avatar)',
    light: false,
    c: { text: '#ffffff', muted: '#d9c9a3', faint: '#7d6c4c', accent: '#d6a742', accent2: '#fbe7a1', accentB: '#a0302a', onAccent: '#1a0f05', panel: 'rgba(20,14,16,0.88)', panelLine: '#8a6a2a', cardText: '#ffffff', cardMuted: '#d9c9a3', points: '#e8c66a', strip: '#150f12', tint: '#2a1a20' },
    display: { css: MONT, key: 'montserrat900', weight: 900, spacing: 0 },
    player: { css: MONT, key: 'montserrat800', weight: 800, spacing: 0.5 },
    label: { css: MONT, key: 'montserrat700', weight: 700, spacing: 4 },
    number: { css: MONT, key: 'montserrat900', weight: 900, spacing: 0 },
    pointsFont: { css: MONT, key: 'montserrat900', weight: 900, spacing: 0 },
    slant: 0,
    radius: 0,
    plates: false,
    layout: 'bending',
  },
};

export const THEME_ORDER: StudioThemeId[] = ['afgc', 'gbvs', 'gbvsbars', 'awt', 'awtrank', 'tokon', 'tokonpaper', 'evo', 'probend'];

/** Condensed fonts get bigger sizes than the wide ones. */
export const tall = (f: FontSpec) => f.key === 'anton' || f.key === 'barlow' || f.key === 'bebas';

/** The theme with your accent colour swapped in. */
export function themed(id: StudioThemeId, accent?: string): Theme {
  const base = THEMES[id] || THEMES.afgc;
  if (!accent || !/^#[0-9a-f]{6}$/i.test(accent)) return base;
  return { ...base, c: { ...base.c, accent } };
}

/* ───────────── building blocks ───────────── */

/** Unique ids per graphic (clip paths, masks). */
export class Ids {
  private n = 0;
  next(prefix: string) {
    this.n += 1;
    return `${prefix}${this.n}`;
  }
}

export function textEl(
  t: FontSpec,
  x: number,
  y: number,
  str: string,
  size: number,
  fill: string,
  opts: { anchor?: 'start' | 'middle' | 'end'; spacing?: number; extra?: string; id?: string } = {}
): string {
  const sp = opts.spacing ?? (t.spacing * size) / 20;
  return (
    `<text${opts.id ? ` id="${opts.id}"` : ''} x="${r1(x)}" y="${r1(y)}"${opts.anchor && opts.anchor !== 'start' ? ` text-anchor="${opts.anchor}"` : ''} font-family="${esc(t.css)}" font-weight="${t.weight}"${t.italic ? ' font-style="italic"' : ''} font-size="${r1(size)}"${sp ? ` letter-spacing="${r1(sp)}"` : ''} fill="${fill}"${opts.extra || ''}>${cjkMarkup(str, size, esc)}</text>`
  );
}

/* ───────────── one text size per graphic ───────────── */

/**
 * While a graphic is drawn inside uniformText(), every fitted text of the same
 * kind (same font and starting size: all the row names, all the socials...)
 * takes the smallest size any of them needed, so the rows match. The graphic
 * is drawn twice: once to find the sizes, once for real.
 */
let sizeGroup: { draw: boolean; min: Map<string, number> } | null = null;
export function uniformText<T>(draw: () => T): T {
  const prev = sizeGroup;
  sizeGroup = { draw: false, min: new Map() };
  try {
    draw();
    sizeGroup.draw = true;
    return draw();
  } finally {
    sizeGroup = prev;
  }
}
function grouped(key: string, size: number, cap: number): number {
  if (!sizeGroup) return size;
  // One freakishly long name doesn't shrink everyone below 60% of the normal size; it gets smaller on its own.
  const floor = cap * 0.6;
  const m = sizeGroup.min.get(key);
  if (!sizeGroup.draw) {
    const v = Math.max(floor, size);
    sizeGroup.min.set(key, m === undefined ? v : Math.min(m, v));
    return size;
  }
  return Math.min(size, m ?? size);
}

/** Fits a string to a width in a theme font and draws it; text that still won't fit at the smallest size is squeezed to the width, never over it. */
export function fitText(t: FontSpec, x: number, y: number, str: string, maxW: number, size: number, min: number, fill: string, anchor: 'start' | 'middle' | 'end' = 'start', extra = ''): string {
  const s = grouped(`${t.key}|${Math.round(size * 10)}`, fit(str, maxW, size, min, t.key, (t.spacing * size) / 20), size);
  const wide = measure(str, s, t.key, (t.spacing * s) / 20) > maxW + 0.5;
  return textEl(t, x, y, str, s, fill, { anchor, extra: wide ? `${extra} textLength="${r1(maxW)}" lengthAdjust="spacingAndGlyphs"` : extra });
}

/** Size at which `str` fits `maxW`, never above `size` (the same for every text of its kind in a uniform graphic). */
export function fitSize(f: FontSpec, str: string, maxW: number, size: number): number {
  return grouped(`${f.key}|${Math.round(size * 10)}`, Math.min(size, (size * Math.max(1, maxW)) / Math.max(1, measure(str, size, f.key, (f.spacing * size) / 20))), size);
}

/** Width of `str` in a theme font at `size`. */
export function widthOf(f: FontSpec, str: string, size: number): number {
  return measure(str, size, f.key, (f.spacing * size) / 20);
}

/** Text with the blue / red offset copies of your AWT and Tokon titles. */
export function chroma(o: string[], f: FontSpec, x: number, y: number, str: string, size: number, fill: string, blue: string, red: string, anchor: 'start' | 'middle' | 'end' = 'start', d = Math.max(2, size * 0.045), id?: string) {
  o.push(textEl(f, x - d, y - d * 0.7, str, size, blue, { anchor }));
  o.push(textEl(f, x + d, y + d * 0.7, str, size, red, { anchor }));
  o.push(textEl(f, x, y, str, size, fill, { anchor, id }));
}

export function image(href: string | undefined, x: number, y: number, w: number, h: number, opts: { fit?: 'meet' | 'slice'; align?: string; clip?: string; opacity?: number; mask?: string; id?: string; flip?: boolean; art?: boolean } = {}): string {
  if (!href) return '';
  const par = `${opts.align || 'xMidYMid'} ${opts.fit || 'meet'}`;
  const flip = opts.flip ? ` transform="translate(${r1(2 * x + w)} 0) scale(-1 1)"` : '';
  const img = `<image${opts.id ? ` id="${opts.id}"` : ''} x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" preserveAspectRatio="${par}"${flip}${opts.art ? ' data-art="1"' : ''} xlink:href="${href}"/>`;
  // Opacity goes on a group around the picture: Affinity ignores it on the picture itself (a 7% texture came in at 100%).
  const op = opts.opacity !== undefined && opts.opacity < 1 ? ` opacity="${opts.opacity}"` : '';
  if (!opts.clip && !opts.mask && !op) return img;
  return `<g${op}${opts.clip ? ` clip-path="url(#${opts.clip})"` : ''}${opts.mask ? ` mask="url(#${opts.mask})"` : ''}>${img}</g>`;
}

/* ───────────── your crops ───────────── */

/**
 * Every character box the graphics draw at 1x (the graphic is 1920x1080), by
 * graphic and team size, in every theme and layout (measured from the
 * drawing code). The app asks for these when it loads a player's art and
 * uses your crop from a "framed WxH" folder in the game's character images
 * folder: one named for the box's size, or failing that one of the same
 * shape (scaled to fit). Without one, the full art is framed on the face.
 */
export const CROP_SIZES: Record<'matchups' | 'results' | 'champion' | 'leaderboard', Record<1 | 2 | 3 | 4, string[]>> = {
  matchups: {
    1: ['436x218', '192x192', '468x218'],
    2: ['218x218', '291x218', '96x192'],
    3: ['145x218', '213x218', '96x96'],
    4: ['109x218', '174x218', '96x96'],
  },
  results: {
    1: ['560x100', '288x96', '88x88', '472x472'],
    2: ['200x100', '144x96', '226x100', '44x88', '236x472'],
    3: ['133x100', '96x96', '159x100', '44x44', '236x236'],
    4: ['100x100', '72x96', '126x100', '44x44', '236x236'],
  },
  // The champion uses the full art (no crops).
  champion: { 1: [], 2: [], 3: [], 4: [] },
  leaderboard: {
    1: ['224x56', '240x60', '152x152', '208x52', '400x200', '264x66', '200x50', '220x220', '300x150', '300x200', '228x57', '116x29', '160x40', '192x192', '232x116', '100x25', '136x34', '76x19'],
    2: ['112x56', '120x60', '76x152', '104x52', '200x200', '132x66', '110x220', '100x50', '150x150', '150x200', '114x57', '136x60', '127x56', '96x192', '116x116', '58x29', '80x40', '118x52', '252x200', '149x66', '38x19', '50x25', '68x34', '113x50', '189x150', '202x200', '146x116', '66x29', '90x40', '43x19', '57x25', '77x34'],
    3: ['75x56', '80x60', '76x76', '69x52', '133x200', '88x66', '110x110', '100x150', '67x50', '100x200', '76x57', '96x60', '89x56', '96x96', '39x29', '53x40', '77x116', '83x52', '185x200', '105x66', '25x19', '33x25', '45x34', '139x150', '80x50', '152x200', '107x116', '46x29', '64x40', '30x19', '40x25', '54x34'],
    4: ['56x56', '60x60', '76x76', '52x52', '100x200', '66x66', '110x110', '50x50', '75x150', '75x200', '57x57', '76x60', '71x56', '96x96', '29x29', '40x40', '58x116', '66x52', '152x200', '83x66', '19x19', '25x25', '34x34', '114x150', '63x50', '127x200', '37x29', '50x40', '88x116', '24x19', '32x25', '43x34'],
  },
};

/** The crop sizes to ask for a player with `team` characters (and fewer, for art that's missing). */
export function cropSizes(kind: keyof typeof CROP_SIZES, team: number): string[] {
  const n = Math.max(1, Math.min(4, team || 1));
  const out: string[] = [];
  for (let k = 1; k <= n; k++) for (const s of CROP_SIZES[kind][k as 1 | 2 | 3 | 4]) if (!out.includes(s)) out.push(s);
  return out;
}

/** Your crop for a box this size (within a couple of pixels), if the app found one. */
function cropFor(art: StudioArt, w: number, h: number): string {
  let best = '';
  let off = Infinity;
  for (const c of art.crops || []) {
    for (const key of c.sizes) {
      const m = /^(\d+)x(\d+)$/.exec(key);
      if (!m || !c.url) continue;
      const dw = Math.abs(Number(m[1]) - w);
      const dh = Math.abs(Number(m[2]) - h);
      if (dw <= 2.5 && dh <= 2.5 && dw + dh < off) {
        best = c.url;
        off = dw + dh;
      }
    }
  }
  return best;
}

/** Lets a caller see every character box drawn (sizes for the crop guide). */
let boxWatch: ((w: number, h: number) => void) | null = null;
export function watchArtBoxes(fn: ((w: number, h: number) => void) | null) {
  boxWatch = fn;
}

/**
 * Character art framed on the face, like the crop script: the box is about
 * two face-heights tall (2.3 for wide strips), the face centred across and a
 * little above the middle, with your hand-tuned nudges for that frame size.
 * Your own crop for the box's size wins; art without a face map just fills
 * the box.
 */
/* ───────────── your art tweaks (graphic settings > Character art) ───────────── */

/** Zoom and moves you set for one part of a graphic, on top of each character's face. */
export interface ArtTweak {
  zoom?: number;
  dx?: number;
  dy?: number;
}
let artTweaks: Record<string, ArtTweak> = {};
let artRegion = '';
/** The tweaks for the graphic being drawn (set around a build, then cleared). */
export function setArtTweaks(t: Record<string, ArtTweak> | undefined | null) {
  artTweaks = t || {};
}
/** Draws `fn` as one part of the graphic ("champion", "rows", "players"…), so that part's tweaks apply. */
export function inRegion<T>(region: string, fn: () => T): T {
  const prev = artRegion;
  artRegion = region;
  try {
    return fn();
  } finally {
    artRegion = prev;
  }
}
function currentTweak(): ArtTweak {
  return artTweaks[artRegion] || {};
}
/** A picture's box with the current part's zoom (around the middle) and move (in box sizes). */
export function tweakRect(x: number, y: number, w: number, h: number, region?: string): { x: number; y: number; w: number; h: number } {
  const t = (region !== undefined ? artTweaks[region] : currentTweak()) || {};
  const z = t.zoom || 1;
  const nw = w * z;
  const nh = h * z;
  return { x: x - (nw - w) / 2 + (t.dx || 0) * w, y: y - (nh - h) / 2 + (t.dy || 0) * h, w: nw, h: nh };
}

export function framedArt(art: StudioArt | undefined, x: number, y: number, w: number, h: number, frameKey: string, clip?: string, opts: { tighter?: number; ax?: number; clamp?: boolean } = {}): string {
  if (!art?.url) return '';
  if (boxWatch) boxWatch(w, h);
  const tw = currentTweak();
  const crop = cropFor(art, w, h);
  // Where this picture sits, so the preview can tell which character you click (Adjust art).
  const mark = art.rel ? `<rect data-rel="${esc(art.rel)}" data-box="${r1(x)},${r1(y)},${r1(w)},${r1(h)}" width="0" height="0" fill="none"/>` : '';
  if (crop || !art.face || !art.aspect) {
    // A crop picture (or art without a face): zoom and move the picture inside the box.
    const r = tw.zoom || tw.dx || tw.dy ? tweakRect(x, y, w, h) : { x, y, w, h };
    const img = image(crop || art.url, r.x, r.y, r.w, r.h, { fit: 'slice', align: crop ? 'xMidYMid' : 'xMidYMin', art: true });
    if (r.w === w && r.x === x && r.y === y) return mark + image(crop || art.url, x, y, w, h, { fit: 'slice', align: crop ? 'xMidYMid' : 'xMidYMin', clip, art: true });
    return mark + (clip ? `<g clip-path="url(#${clip})">${img}</g>` : img);
  }
  const ih = 1000;
  const iw = art.aspect * ih;
  const [fx, fy, fw, fh] = art.face;
  const nd = { ...(art.nudge || {}), ...((art.frames && art.frames[frameKey]) || {}) };
  const aspect = w / h;
  const k = (aspect > 2.2 ? 2.3 : 2.0) / (opts.tighter || 1);
  const ch = (fh * ih * k) / ((nd.zoom || 1) * (tw.zoom || 1));
  const cw = ch * aspect;
  const fcx = fx * iw + (fw * iw) / 2 + (nd.dx || 0) * cw;
  const fcy = fy * ih + fh * ih * 0.55 + (nd.dy || 0) * ch;
  // Your move for this part: + moves the character right / down in the box.
  let left = fcx - cw * (opts.ax ?? 0.5) - (tw.dx || 0) * cw;
  let top = fcy - ch * 0.45 - (tw.dy || 0) * ch;
  // Clamped: the box never shows past the picture's edges (no empty band over a face near the top).
  if (opts.clamp) {
    left = Math.max(0, Math.min(left, iw - cw)) || (iw < cw ? (iw - cw) / 2 : 0);
    top = Math.max(0, Math.min(top, ih - ch));
  }
  const s = h / ch;
  const live = art.rel ? ` data-rel="${esc(art.rel)}" data-box="${r1(x)},${r1(y)},${r1(w)},${r1(h)}" data-ax="${opts.ax ?? 0.5}"` : '';
  const img = `<image x="${r1(x - left * s)}" y="${r1(y - top * s)}" width="${r1(iw * s)}" height="${r1(ih * s)}" preserveAspectRatio="none" data-art="1"${live} xlink:href="${art.url}"/>`;
  return mark + (clip ? `<g clip-path="url(#${clip})">${img}</g>` : img);
}

/**
 * One character, or a team side by side: the box is cut into slices (slanted
 * on slanted themes), each framed on its own character's face. `clip` keeps
 * everything inside the card.
 */
export function teamArt(o: string[], t: Theme, ids: Ids, arts: Array<StudioArt | undefined>, x: number, y: number, w: number, h: number, opts: { frameKey?: string; clip?: string; ax?: number; max?: number; divider?: string; tighter?: number } = {}) {
  const list = arts.filter((a): a is StudioArt => !!a?.url).slice(0, opts.max || 4);
  if (!list.length) return;
  const wrap = (s: string) => (opts.clip ? `<g clip-path="url(#${opts.clip})">${s}</g>` : s);
  if (list.length === 1) {
    o.push(wrap(framedArt(list[0], x, y, w, h, opts.frameKey || '', undefined, { ax: opts.ax, tighter: opts.tighter })));
    return;
  }
  const n = list.length;
  const s = t.slant * h;
  const sw = w / n;
  // Slices a whole number of pixels wide (145 + 146 + 145), so every slice matches a crop size.
  const edge = (i: number) => (i === n ? x + w : x + Math.round(i * sw));
  const parts: string[] = [];
  list.forEach((a, i) => {
    const cid = ids.next('ts');
    const x0 = edge(i);
    const x1 = edge(i + 1);
    // Slanted slices lean like the theme's cards; the outer ones keep the box's own edges.
    const d = s
      ? `M${r1(i === 0 ? x0 : x0 + s / 2)} ${r1(y)}H${r1(i === n - 1 ? x1 + s : x1 + s / 2)}L${r1(i === n - 1 ? x1 : x1 - s / 2)} ${r1(y + h)}H${r1(i === 0 ? x0 - s : x0 - s / 2)}Z`
      : `M${r1(x0)} ${r1(y)}H${r1(x1)}V${r1(y + h)}H${r1(x0)}Z`;
    parts.push(`<clipPath id="${cid}"><path d="${d}"/></clipPath>`);
    parts.push(`<g clip-path="url(#${cid})">${framedArt(a, x0 - (s ? s / 2 : 0), y, x1 - x0 + (s ? s : 0), h, '', undefined, { tighter: (opts.tighter || 1) * (n > 2 ? 1.08 : 1) })}</g>`);
  });
  // Thin lines between the slices.
  const line = opts.divider || (t.light ? '#ffffff' : '#000000');
  for (let i = 1; i < n; i++) {
    const xm = edge(i);
    parts.push(s ? `<path d="M${r1(xm + s / 2)} ${r1(y)}L${r1(xm - s / 2)} ${r1(y + h)}" stroke="${line}" stroke-width="3"/>` : `<rect x="${r1(xm - 1.5)}" y="${r1(y)}" width="3" height="${r1(h)}" fill="${line}"/>`);
  }
  o.push(wrap(parts.join('')));
}

/**
 * The Tokon team diamond: one character fills it, two split it down the
 * middle, three or four sit in the four small diamonds (top, left, right,
 * bottom) like your qualifier graphic. Empty spots show the outline.
 */
export function diamondTeam(o: string[], ids: Ids, arts: Array<StudioArt | undefined>, cx: number, cy: number, r: number, color: string, empty = '#efe6da', stroke = 5, mirror = false) {
  const list = arts.filter((a): a is StudioArt => !!a?.url).slice(0, 4);
  const big = `M${r1(cx)} ${r1(cy - r)}L${r1(cx + r)} ${r1(cy)}L${r1(cx)} ${r1(cy + r)}L${r1(cx - r)} ${r1(cy)}Z`;
  const outer = ids.next('dm');
  o.push(`<clipPath id="${outer}"><path d="${big}"/></clipPath>`);
  o.push(`<path d="${big}" fill="${empty}"/>`);
  const sq = (a: StudioArt, x: number, y: number, s: number, clip: string) => `<g clip-path="url(#${clip})">${framedArt(a, x, y, s, s, '', undefined, { tighter: 1.05 })}</g>`;
  if (list.length === 1) {
    o.push(sq(list[0], cx - r, cy - r, 2 * r, outer));
  } else if (list.length === 2) {
    // Each half gets a box as tall as the diamond (r wide, 2r tall), so the art reaches both tips.
    const l = ids.next('dm');
    const rr = ids.next('dm');
    o.push(`<clipPath id="${l}"><path d="M${r1(cx)} ${r1(cy - r)}L${r1(cx)} ${r1(cy + r)}L${r1(cx - r)} ${r1(cy)}Z"/></clipPath>`);
    o.push(`<clipPath id="${rr}"><path d="M${r1(cx)} ${r1(cy - r)}L${r1(cx + r)} ${r1(cy)}L${r1(cx)} ${r1(cy + r)}Z"/></clipPath>`);
    const half = (a: StudioArt, x: number, clip: string) => `<g clip-path="url(#${clip})">${framedArt(a, x, cy - r, r, 2 * r, '', undefined, { tighter: 0.85 })}</g>`;
    o.push(half(list[0], cx - r, l), half(list[1], cx, rr));
    o.push(`<path d="M${r1(cx)} ${r1(cy - r)}V${r1(cy + r)}" stroke="${color}" stroke-width="${stroke}"/>`);
  } else if (list.length > 2) {
    const h = r / 2;
    // Tokon team order: 1 main on top, 2 shooter on the right, 3 vertical at the bottom,
    // 4 utility on the left. Mirrored for player 2 on a matchup (shooter left, utility right).
    const side = mirror ? -1 : 1;
    const spots = [
      [cx, cy - h],
      [cx + side * h, cy],
      [cx, cy + h],
      [cx - side * h, cy],
    ];
    spots.forEach(([sx, sy], i) => {
      const a = list[i];
      if (!a) return;
      const id = ids.next('dm');
      o.push(`<clipPath id="${id}"><path d="M${r1(sx)} ${r1(sy - h)}L${r1(sx + h)} ${r1(sy)}L${r1(sx)} ${r1(sy + h)}L${r1(sx - h)} ${r1(sy)}Z"/></clipPath>`);
      o.push(sq(a, sx - h, sy - h, 2 * h, id));
    });
  }
  // The cross through the middle (four spots) and the outline.
  if (list.length !== 1 && list.length !== 2) o.push(`<path d="M${r1(cx - r / 2)} ${r1(cy - r / 2)}L${r1(cx + r / 2)} ${r1(cy + r / 2)}M${r1(cx + r / 2)} ${r1(cy - r / 2)}L${r1(cx - r / 2)} ${r1(cy + r / 2)}" stroke="${color}" stroke-width="${stroke}"/>`);
  o.push(`<path d="${big}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linejoin="miter"/>`);
}

/** Card outline: a rectangle, or a parallelogram when the theme slants. */
export function shapePath(t: Theme, x: number, y: number, w: number, h: number, cutLeft = true, cutRight = true): string {
  const s = t.slant * h;
  if (!s) {
    const r = Math.min(t.radius, h / 2, w / 2);
    if (!r) return `M${r1(x)} ${r1(y)}H${r1(x + w)}V${r1(y + h)}H${r1(x)}Z`;
    return `M${r1(x + r)} ${r1(y)}H${r1(x + w - r)}A${r} ${r} 0 0 1 ${r1(x + w)} ${r1(y + r)}V${r1(y + h - r)}A${r} ${r} 0 0 1 ${r1(x + w - r)} ${r1(y + h)}H${r1(x + r)}A${r} ${r} 0 0 1 ${r1(x)} ${r1(y + h - r)}V${r1(y + r)}A${r} ${r} 0 0 1 ${r1(x + r)} ${r1(y)}Z`;
  }
  const l = cutLeft ? s : 0;
  const rr = cutRight ? s : 0;
  return `M${r1(x + l)} ${r1(y)}H${r1(x + w)}L${r1(x + w - rr)} ${r1(y + h)}H${r1(x)}Z`;
}

/** Gradients and filters every theme uses. Put once at the top of the SVG. */
export function defs(t: Theme): string {
  const c = t.c;
  const backBase = t.bg ? t.bg : t.light ? '#ffffff' : t.id === 'gbvs' ? '#11151d' : t.id === 'evo' ? '#00062f' : t.id === 'awt' ? '#121212' : t.id === 'gbvsbars' ? '#161616' : t.id === 'awtrank' ? '#09131c' : '#04194f';
  const plain = /^#[0-9a-f]{6}$/i.test(c.accent) ? c.accent : '#d2ab56';
  return (
    '<defs>' +
    `<linearGradient id="kAccent" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${plain}"/><stop offset="1" stop-color="${mix(plain, '#ffffff', 0.35)}"/></linearGradient>` +
    `<linearGradient id="kAccentV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix(plain, '#ffffff', 0.35)}"/><stop offset="1" stop-color="${plain}"/></linearGradient>` +
    '<linearGradient id="kSilver" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="0.55" stop-color="#dfe3ea"/><stop offset="1" stop-color="#9aa2b1"/></linearGradient>' +
    '<linearGradient id="kSilverLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7d8492" stop-opacity="0.2"/><stop offset="0.5" stop-color="#e9ecf2"/><stop offset="1" stop-color="#7d8492" stop-opacity="0.2"/></linearGradient>' +
    // Matched to your picture: the gold and the red-to-blue winner bar take the picture's colours too.
    (t.matched
      ? `<linearGradient id="kWinner" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${plain}"/><stop offset="0.5" stop-color="${mix(plain, /^#/.test(c.accent2) ? c.accent2 : '#ffffff', 0.5)}"/><stop offset="1" stop-color="${/^#/.test(c.accent2) && !t.light ? c.accent2 : mix(plain, '#000000', 0.3)}"/></linearGradient>` +
        `<linearGradient id="kGold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${mix(plain, '#000000', 0.3)}"/><stop offset="0.35" stop-color="${mix(plain, '#ffffff', 0.45)}"/><stop offset="0.65" stop-color="${plain}"/><stop offset="1" stop-color="${mix(plain, '#000000', 0.35)}"/></linearGradient>`
      : '<linearGradient id="kWinner" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff2a2a"/><stop offset="0.5" stop-color="#b026ff"/><stop offset="1" stop-color="#2f6bff"/></linearGradient>' +
        '<linearGradient id="kGold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9c7a2e"/><stop offset="0.35" stop-color="#f3e2a2"/><stop offset="0.65" stop-color="#d2ab56"/><stop offset="1" stop-color="#8d6c25"/></linearGradient>') +
    `<linearGradient id="kPanel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.id === 'gbvs' ? '#1c2230' : c.panel}"/><stop offset="1" stop-color="${t.id === 'gbvs' ? '#0d1016' : c.panel}"/></linearGradient>` +
    `<linearGradient id="kShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.light ? '#ffffff' : '#000000'}" stop-opacity="0"/><stop offset="1" stop-color="${t.light ? '#ffffff' : '#000000'}" stop-opacity="${t.light ? 0.92 : 0.85}"/></linearGradient>` +
    `<linearGradient id="kFadeR" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="0.62" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="kFadeL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.35" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient>` +
    `<linearGradient id="kBackL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${backBase}" stop-opacity="0.95"/><stop offset="0.55" stop-color="${backBase}" stop-opacity="0.6"/><stop offset="1" stop-color="${t.light ? '#ffffff' : '#000000'}" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="kBack" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.light ? '#ffffff' : '#000000'}" stop-opacity="0"/><stop offset="0.3" stop-color="${t.light ? '#ffffff' : '#000000'}" stop-opacity="1"/></linearGradient>` +
    // Your GBVS standings: chrome bars (green tint when qualifying), plates and the logo box.
    '<linearGradient id="kBar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d6d6d6"/><stop offset="0.12" stop-color="#f4f4f4"/><stop offset="0.34" stop-color="#cfcfcf"/><stop offset="0.64" stop-color="#a2a2a2"/><stop offset="0.84" stop-color="#8c8c8c"/><stop offset="1" stop-color="#c4c4c4"/></linearGradient>' +
    '<linearGradient id="kBarQ" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ccd9cc"/><stop offset="0.12" stop-color="#eef4ee"/><stop offset="0.34" stop-color="#c2d2c2"/><stop offset="0.64" stop-color="#94aa94"/><stop offset="0.84" stop-color="#809880"/><stop offset="1" stop-color="#b4c6b4"/></linearGradient>' +
    `<linearGradient id="kPlateQ" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix(plain, '#ffffff', 0.08)}"/><stop offset="1" stop-color="${mix(plain, '#000000', 0.3)}"/></linearGradient>` +
    '<linearGradient id="kPlateN" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#565656"/><stop offset="1" stop-color="#333333"/></linearGradient>' +
    '<linearGradient id="kLogoBox" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5d5d5d"/><stop offset="0.55" stop-color="#343434"/><stop offset="1" stop-color="#262626"/></linearGradient>' +
    // Your AWT rankings: the gold plate (bright edges, deep middle).
    `<linearGradient id="kGoldPlate" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.id === 'awtrank' ? mix(plain, '#ffffff', 0) : '#ffd700'}"/><stop offset="0.5" stop-color="${t.id === 'awtrank' ? mix(plain, '#5a3d00', 0.38) : '#c5a028'}"/><stop offset="1" stop-color="${t.id === 'awtrank' ? mix(plain, '#ffffff', 0.25) : '#ffe73f'}"/></linearGradient>` +
    '<filter id="kGlow" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="9"/></filter>' +
    '<filter id="kGlowS" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="4"/></filter>' +
    // White logos turned ink-coloured on light themes.
    `<filter id="kInk"><feColorMatrix type="matrix" values="${t.id === 'tokonpaper' ? '0 0 0 0 0.06  0 0 0 0 0.06  0 0 0 0 0.08' : '0 0 0 0 0.25  0 0 0 0 0.27  0 0 0 0 0.22'}  0 0 0 1 0"/></filter>` +
    '<filter id="kSoft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.5"/></filter>' +
    (t.id === 'tokonpaper'
      ? '<filter id="tkGrain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0.35  0 0 0 0 0.28  0 0 0 0 0.2  0 0 0 0.09 0"/></filter>' +
        '<filter id="tkRough" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.09" numOctaves="3" seed="4" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="26" xChannelSelector="R" yChannelSelector="G"/></filter>'
      : '') +
    '</defs>'
  );
}

/** Mixes two #rrggbb colours (amount of b, 0–1). */
export function mix(a: string, b: string, amount: number): string {
  const pa = hex(a);
  const pb = hex(b);
  if (!pa || !pb) return a;
  const m = pa.map((v, i) => Math.round(v + (pb[i] - v) * amount));
  return `#${m.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
function hex(c: string): number[] | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
}

export interface Backdrop {
  texture?: string;
  /** The theme's own background picture (AWT rankings waves). */
  art?: string;
  /** Your own background picture. */
  image?: string;
  imageOpacity?: number;
}

/** Full-bleed background for the theme. */
export function background(o: string[], t: Theme, b: Backdrop) {
  o.push('<g id="Background">');
  // Matched to your picture: the picture is the background, with nothing of the theme's own on top
  // (it usually has its own frame and glow), just a light shade so text stays readable.
  if (t.matched && b.image) {
    o.push(`<rect width="${W}" height="${H}" fill="${t.bg || (t.light ? '#ffffff' : '#000000')}"/>`);
    o.push(image(b.image, 0, 0, W, H, { fit: 'slice', opacity: b.imageOpacity ?? 0.9 }));
    o.push(`<rect width="${W}" height="${H}" fill="${t.light ? '#ffffff' : '#000000'}" opacity="0.12"/>`);
    o.push('</g>');
    return;
  }
  switch (t.id) {
    case 'afgc':
      o.push(
        '<radialGradient id="bgA" cx="0.5" cy="0.25" r="0.85"><stop offset="0" stop-color="#0b2a7a"/><stop offset="0.55" stop-color="#03154a"/><stop offset="1" stop-color="#000d2f"/></radialGradient>',
        `<rect width="${W}" height="${H}" fill="url(#bgA)"/>`
      );
      if (b.texture) o.push(image(b.texture, 0, 0, W, H, { fit: 'slice', opacity: 0.07 }));
      break;
    case 'gbvs':
      o.push(
        '<radialGradient id="bgG" cx="0.62" cy="0.3" r="0.9"><stop offset="0" stop-color="#2b3242"/><stop offset="0.5" stop-color="#151922"/><stop offset="1" stop-color="#07080b"/></radialGradient>',
        `<rect width="${W}" height="${H}" fill="url(#bgG)"/>`,
        `<g opacity="0.06" fill="#ffffff"><path d="M1500 0 L1660 0 L980 1080 L760 1080 Z"/><path d="M1760 0 L1840 0 L1360 1080 L1240 1080 Z"/><path d="M1180 0 L1240 0 L520 1080 L430 1080 Z"/></g>`,
        `<linearGradient id="bgGb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27455c" stop-opacity="0"/><stop offset="1" stop-color="#27455c" stop-opacity="0.55"/></linearGradient>`,
        `<rect y="760" width="${W}" height="320" fill="url(#bgGb)"/>`
      );
      if (b.texture) o.push(image(b.texture, 0, 0, W, H, { fit: 'slice', opacity: 0.05 }));
      break;
    case 'gbvsbars':
      // Your GBVS standings: the dark crest texture at full strength, edges darkened.
      o.push(`<rect width="${W}" height="${H}" fill="#141414"/>`);
      if (b.texture) o.push(image(b.texture, 0, -120, W, H + 600, { fit: 'slice', align: 'xMidYMin' }));
      o.push(
        '<radialGradient id="bgGs" cx="0.5" cy="0.42" r="0.75"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.7" stop-color="#000" stop-opacity="0.18"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/></radialGradient>',
        `<rect width="${W}" height="${H}" fill="url(#bgGs)"/>`
      );
      break;
    case 'awt':
      o.push(
        `<rect width="${W}" height="${H}" fill="#050505"/>`,
        '<radialGradient id="bgR" cx="0.12" cy="0.95" r="0.7"><stop offset="0" stop-color="#ff1a1a" stop-opacity="0.55"/><stop offset="0.6" stop-color="#7a0000" stop-opacity="0.18"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>',
        '<radialGradient id="bgP" cx="0.92" cy="0.08" r="0.6"><stop offset="0" stop-color="#5b2bff" stop-opacity="0.38"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>',
        `<rect width="${W}" height="${H}" fill="url(#bgR)"/><rect width="${W}" height="${H}" fill="url(#bgP)"/>`,
        `<g stroke="#ffffff" stroke-opacity="0.05" stroke-width="2">${Array.from({ length: 14 }, (_, i) => `<line x1="${-200 + i * 170}" y1="${H}" x2="${200 + i * 170}" y2="0"/>`).join('')}</g>`
      );
      break;
    case 'probend':
      // Your Pro Bending crest pattern (Assets\backgrounds\Pro Bending pattern.png), else dark with a maroon glow.
      o.push(`<rect width="${W}" height="${H}" fill="#0f0f10"/>`);
      if (b.art) o.push(image(b.art, 0, 0, W, H, { fit: 'slice', align: 'xMidYMid' }));
      else
        o.push(
          '<radialGradient id="bgPb" cx="0.85" cy="0" r="0.9"><stop offset="0" stop-color="#4a1a2a"/><stop offset="0.55" stop-color="#1d1216"/><stop offset="1" stop-color="#0f0f10" stop-opacity="0"/></radialGradient>',
          `<rect width="${W}" height="${H}" fill="url(#bgPb)"/>`
        );
      break;
    case 'awtrank':
      // Your AWT rankings: black with the red / purple silk waves.
      o.push(`<rect width="${W}" height="${H}" fill="#000000"/>`);
      if (b.art) o.push(image(b.art, 0, 0, W, H, { fit: 'slice', align: 'xMidYMid' }));
      else
        o.push(
          '<radialGradient id="bgWr" cx="0.1" cy="0.45" r="0.6"><stop offset="0" stop-color="#5c0020" stop-opacity="0.75"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>',
          '<radialGradient id="bgWp" cx="0.85" cy="0.5" r="0.6"><stop offset="0" stop-color="#2b0a5e" stop-opacity="0.8"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>',
          `<rect width="${W}" height="${H}" fill="url(#bgWr)"/><rect width="${W}" height="${H}" fill="url(#bgWp)"/>`
        );
      break;
    case 'tokon':
      o.push(
        `<rect width="${W}" height="${H}" fill="#efe9dc"/>`,
        `<path d="M-100 820 C 400 600, 900 980, 2020 640 L2020 760 C 1000 1060, 420 760, -100 960 Z" fill="#9cc3e6" opacity="0.45"/>`,
        `<path d="M-100 880 C 520 700, 1100 1040, 2020 760 L2020 820 C 1100 1080, 560 820, -100 980 Z" fill="#ff9a4d" opacity="0.28"/>`,
        `<path d="M-100 160 C 600 20, 1200 300, 2020 120 L2020 170 C 1200 360, 600 90, -100 230 Z" fill="#9cc3e6" opacity="0.22"/>`,
        `<rect width="${W}" height="10" fill="#404539"/>`
      );
      if (b.texture) o.push(image(b.texture, 0, 0, W, H, { fit: 'slice', opacity: 0.04 }));
      break;
    case 'tokonpaper':
      tokonPaper(o);
      break;
    case 'evo':
      o.push(
        '<linearGradient id="bgE" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#000025"/><stop offset="0.6" stop-color="#000a51"/><stop offset="1" stop-color="#00083c"/></linearGradient>',
        `<rect width="${W}" height="${H}" fill="url(#bgE)"/>`,
        '<radialGradient id="bgEg" cx="0.85" cy="0.1" r="0.55"><stop offset="0" stop-color="#67a9ff" stop-opacity="0.38"/><stop offset="1" stop-color="#67a9ff" stop-opacity="0"/></radialGradient>',
        '<radialGradient id="bgEg2" cx="0.05" cy="1" r="0.5"><stop offset="0" stop-color="#3b5bff" stop-opacity="0.3"/><stop offset="1" stop-color="#3b5bff" stop-opacity="0"/></radialGradient>',
        `<rect width="${W}" height="${H}" fill="url(#bgEg)"/><rect width="${W}" height="${H}" fill="url(#bgEg2)"/>`,
        `<g stroke="#c3c8e5" stroke-opacity="0.05" stroke-width="1">${Array.from({ length: 13 }, (_, i) => `<line x1="${i * 160}" y1="0" x2="${i * 160}" y2="${H}"/>`).join('')}${Array.from({ length: 8 }, (_, i) => `<line x1="0" y1="${i * 160}" x2="${W}" y2="${i * 160}"/>`).join('')}</g>`
      );
      break;
  }
  if (b.image) {
    o.push(image(b.image, 0, 0, W, H, { fit: 'slice', opacity: b.imageOpacity ?? 0.35 }));
    // keep text readable over the picture
    o.push(`<rect width="${W}" height="${H}" fill="${t.light ? '#ffffff' : '#000000'}" opacity="0.25"/>`);
  }
  // frame lines
  if (t.id === 'afgc') o.push(`<rect x="0" y="10" width="${W}" height="3" fill="url(#kGold)"/><rect x="0" y="${H - 13}" width="${W}" height="3" fill="url(#kGold)"/>`);
  if (t.id === 'gbvs') o.push(`<rect x="22" y="22" width="${W - 44}" height="${H - 44}" fill="none" stroke="#c9ced8" stroke-opacity="0.35" stroke-width="1.5"/>${[ [22, 22], [W - 22, 22], [22, H - 22], [W - 22, H - 22] ].map(([x, y]) => diamond(x, y, 7, '#e9ecf2')).join('')}`);
  if (t.id === 'awt') o.push(`<rect x="0" y="0" width="${W}" height="8" fill="${t.c.accent}"/>`);
  if (t.id === 'evo') o.push(`<rect x="0" y="${H - 6}" width="${W}" height="6" fill="${t.c.accent}"/>`);
  o.push('</g>');
}

/** Your Tokon qualifier sheet: paper, brush strokes in the corners and the print marks. */
function tokonPaper(o: string[]) {
  const mark = '#9cc0d8';
  o.push(
    `<rect width="${W}" height="${H}" fill="#ebe2d4"/>`,
    `<rect width="${W}" height="${H}" filter="url(#tkGrain)"/>`,
    // brush strokes: beige diagonals under the orange corner, blue in the bottom right
    `<g filter="url(#tkRough)">`,
    `<path d="M70 300 C 220 190, 420 90, 640 40 L660 70 C 450 130, 260 230, 95 330 Z" fill="#cdbfad" opacity="0.85"/>`,
    `<path d="M0 360 C 160 250, 420 150, 700 80 L712 104 C 450 180, 200 290, 10 400 Z" fill="#d3c6b4" opacity="0.7"/>`,
    `<path d="M-40 -40 H700 L640 26 C 420 80, 200 170, 70 300 L60 520 L-40 540 Z" fill="#f36905"/>`,
    `<path d="M1180 1140 C 1420 1000, 1700 900, 1990 790 L1990 1140 Z" fill="#259ee7"/>`,
    `<path d="M1460 1140 C 1640 1050, 1820 990, 1990 930 L1990 1140 Z" fill="#7fbde6" opacity="0.6"/>`,
    `</g>`,
    // the frame and trim marks
    `<rect x="88" y="46" width="${W - 176}" height="${H - 92}" fill="none" stroke="${mark}" stroke-width="2.5"/>`,
    `<rect x="104" y="62" width="${W - 208}" height="${H - 124}" fill="none" stroke="${mark}" stroke-width="1.5"/>`,
    `<rect x="2" y="2" width="${W - 4}" height="${H - 4}" fill="none" stroke="#b9b7b0" stroke-width="2"/>`,
    ...[0, 1].map((side) => {
      const x = side ? W - 46 : 26;
      return `<g fill="${mark}"><rect x="${x}" y="452" width="20" height="8"/><rect x="${x}" y="468" width="20" height="8"/><rect x="${x}" y="484" width="20" height="40"/><rect x="${x}" y="532" width="20" height="8"/><rect x="${x}" y="548" width="20" height="8"/><rect x="${x + 9}" y="560" width="2" height="80"/></g>`;
    }),
    `<g font-family="'Inter', 'Montserrat', sans-serif" font-weight="600" font-size="11" fill="${mark}" letter-spacing="1">`,
    `<text x="150" y="16">COPY AREA</text><text x="${W - 230}" y="16">COPY AREA</text><text x="${W / 2 - 40}" y="${H - 8}">TRIM</text>`,
    `<text transform="translate(36 ${H - 60}) rotate(-90)">COPY AREA</text><text transform="translate(${W - 30} 160) rotate(90)">COPY AREA</text>`,
    `</g>`,
    `<g stroke="${mark}" stroke-width="1.5"><path d="M110 22H240M${W - 110} 22H${W - 240}M${W / 2} 0V30M${W / 2} ${H}V${H - 30}"/></g>`
  );
}

export function diamond(cx: number, cy: number, r: number, fill: string): string {
  return `<path d="M${r1(cx)} ${r1(cy - r)}L${r1(cx + r)} ${r1(cy)}L${r1(cx)} ${r1(cy + r)}L${r1(cx - r)} ${r1(cy)}Z" fill="${fill}"/>`;
}

/** The GBVS heading ornament: a fine silver line with diamond tips and hooks. */
export function ornLine(o: string[], x1: number, x2: number, y: number) {
  const w = x2 - x1;
  if (w < 40) return;
  o.push(
    `<linearGradient id="orn${Math.round(x1)}_${Math.round(y)}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8c8c8c"/><stop offset="0.5" stop-color="#5c5c5c"/><stop offset="1" stop-color="#8c8c8c"/></linearGradient>`,
    `<rect x="${r1(x1 + 22)}" y="${r1(y - 0.75)}" width="${r1(w - 44)}" height="1.5" fill="url(#orn${Math.round(x1)}_${Math.round(y)})"/>`,
    `<path d="M${r1(x1)} ${r1(y)}L${r1(x1 + 14)} ${r1(y - 4)}L${r1(x1 + 30)} ${r1(y)}L${r1(x1 + 14)} ${r1(y + 4)}Z" fill="#9a9a9a"/>`,
    `<path d="M${r1(x2)} ${r1(y)}L${r1(x2 - 14)} ${r1(y - 4)}L${r1(x2 - 30)} ${r1(y)}L${r1(x2 - 14)} ${r1(y + 4)}Z" fill="#9a9a9a"/>`,
    `<path d="M${r1(x1 + 44)} ${r1(y - 6)}q-7 6 0 12M${r1(x1 + 52)} ${r1(y - 4)}q-5 4 0 8M${r1(x2 - 44)} ${r1(y - 6)}q7 6 0 12M${r1(x2 - 52)} ${r1(y - 4)}q5 4 0 8" stroke="#8a8a8a" stroke-width="1.5" fill="none"/>`
  );
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s\-/])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()).replace(/\b(Vs|Of|At|The|For)\b/g, (m) => (m === 'Vs' ? 'vs' : m.toLowerCase()));

/** Kicker, big title and a sub line; returns the bottom of the block. */
export function titleBlock(o: string[], t: Theme, x: number, y: number, maxW: number, kicker: string, title: string, sub: string): number {
  if (t.id === 'tokonpaper' && x < 430) {
    // clear of the orange brush stroke in the corner
    const shift = 430 - x;
    x += shift;
    maxW -= shift;
  }
  o.push('<g id="Title">');
  if (kicker) o.push(fitText(t.label, x + 2, y + 22, kicker.toUpperCase(), maxW, t.label.key === 'bebas' ? 26 : 20, 13, t.id === 'gbvsbars' ? t.c.muted : t.id === 'tokonpaper' ? t.c.text : t.c.accent));
  const big = t.display.key === 'bebas' ? 112 : tall(t.display) ? 96 : 70;
  const ts = fit(title.toUpperCase(), maxW, big, 40, t.display.key, (t.display.spacing * big) / 20);
  const ty = y + 22 + ts * (t.display.key === 'bebas' ? 0.86 : 0.98);
  if (t.id === 'evo') o.push(textEl(t.display, x, ty, title.toUpperCase(), ts, t.c.accent2, { extra: ' filter="url(#kGlow)" opacity="0.75"' }));
  if (t.id === 'awtrank') chroma(o, t.display, x, ty, title.toUpperCase(), ts, '#f8f8f8', '#1000d0', '#d00000');
  else if (t.id === 'tokonpaper') chroma(o, t.display, x, ty, title.toUpperCase(), ts, '#050505', '#4838f0', '#f83830');
  else if (t.id === 'gbvsbars') {
    o.push(textEl(t.display, x, ty, title.toUpperCase(), ts, '#ffffff', { extra: ' filter="url(#kGlowS)" opacity="0.35"' }));
    o.push(textEl(t.display, x, ty, title.toUpperCase(), ts, 'url(#kSilver)'));
  } else {
    const fill = t.id === 'gbvs' ? 'url(#kSilver)' : t.light ? t.c.accent2 : t.c.text;
    o.push(textEl(t.display, x, ty, title.toUpperCase(), ts, fill));
  }
  let bottom = ty + 8;
  if (sub) {
    o.push(fitText(t.label, x + 3, ty + 40, sub.toUpperCase(), maxW, t.label.key === 'bebas' ? 24 : 18, 12, t.c.muted));
    bottom = ty + 48;
  }
  if (t.id === 'gbvs') o.push(`<rect x="${x}" y="${r1(bottom + 10)}" width="${Math.min(maxW, 520)}" height="1.5" fill="url(#kSilverLine)"/>${diamond(x + Math.min(maxW, 520) / 2, bottom + 10.75, 5, '#e9ecf2')}`);
  if (t.id === 'awt' || t.id === 'tokon') o.push(`<rect x="${x}" y="${r1(bottom + 8)}" width="120" height="6" fill="${t.c.accent}"/>`);
  o.push('</g>');
  return bottom + 16;
}

/** A section heading with an accent mark and a thin rule. */
export function sectionLabel(o: string[], t: Theme, x: number, y: number, w: number, text: string, right = '') {
  const size = 22;
  switch (t.id) {
    case 'gbvs':
      o.push(diamond(x + 6, y - 7, 6, t.c.accent));
      o.push(textEl(t.display, x + 22, y, text.toUpperCase(), 26, '#ffffff', { spacing: 3 }));
      break;
    case 'gbvsbars': {
      // Centred Marcellus heading between two ornament lines, like "Standings".
      const label = titleCase(text);
      const ts = 40;
      const tw = measure(label, ts, 'marcellus', 0.6);
      const cx = x + w / 2;
      o.push(textEl(t.display, cx, y + 6, label, ts, '#ffffff', { anchor: 'middle', spacing: 0.6, extra: ' filter="url(#kGlowS)" opacity="0.25"' }));
      o.push(textEl(t.display, cx, y + 6, label, ts, '#9c9c9c', { anchor: 'middle', spacing: 0.6 }));
      const gap = 40;
      const len = Math.min(330, (w - tw) / 2 - gap);
      ornLine(o, cx - tw / 2 - gap - len, cx - tw / 2 - gap, y - 6);
      ornLine(o, cx + tw / 2 + gap, cx + tw / 2 + gap + len, y - 6);
      if (right) o.push(fitText(t.label, x + w, y + 30, right.toUpperCase(), w * 0.45, 13, 10, t.c.faint, 'end'));
      return;
    }
    case 'awtrank':
      // Your rankings legend: a gold plate square and the label in Bebas.
      o.push(`<rect x="${x}" y="${y - 24}" width="26" height="30" fill="url(#kGoldPlate)"/>`);
      o.push(textEl(t.label, x + 38, y + 4, text.toUpperCase(), 32, t.c.text));
      if (right) o.push(fitText(t.label, x + w, y + 2, right.toUpperCase(), w * 0.45, 22, 14, t.c.muted, 'end'));
      return;
    case 'tokonpaper':
      o.push(`<rect x="${x}" y="${y - 26}" width="10" height="34" fill="${t.c.accent}"/><rect x="${x + 14}" y="${y - 26}" width="10" height="34" fill="${t.c.accentB}"/>`);
      o.push(textEl(t.label, x + 36, y + 6, text.toUpperCase(), 36, t.c.text));
      if (right) o.push(fitText(t.label, x + w, y + 4, right.toUpperCase(), w * 0.45, 24, 14, t.c.muted, 'end'));
      o.push(`<rect x="${x}" y="${y + 14}" width="${w}" height="1.5" fill="${t.c.text}" opacity="0.35"/>`);
      return;
    case 'awt':
    case 'tokon':
      o.push(`<path d="M${x} ${y - 22}h16l-6 26h-16z" fill="${t.c.accent}"/>`);
      o.push(textEl(t.display, x + 22, y + 3, text.toUpperCase(), 30, t.light ? t.c.accent2 : t.c.text, { spacing: 1.5 }));
      break;
    case 'evo':
      o.push(textEl(t.display, x, y + 4, text.toUpperCase(), 34, t.c.text, { spacing: 1 }));
      break;
    default:
      o.push(`<rect x="${x}" y="${y - 20}" width="5" height="26" fill="${t.c.accent}"/>`);
      o.push(textEl(t.label, x + 16, y + 2, text.toUpperCase(), size, t.c.text, { spacing: 3.5 }));
  }
  if (right) o.push(fitText(t.label, x + w, y, right.toUpperCase(), w * 0.45, 15, 11, t.c.muted, 'end'));
  o.push(`<rect x="${x}" y="${y + 14}" width="${w}" height="1" fill="${t.light ? t.c.accent2 : t.c.text}" opacity="${t.light ? 0.25 : 0.12}"/>`);
}

/** A card (panel). Returns its outline so callers can clip pictures to it. */
export function card(o: string[], t: Theme, ids: Ids, x: number, y: number, w: number, h: number, opts: { strong?: boolean; cutLeft?: boolean; cutRight?: boolean } = {}): { clip: string; d: string } {
  const d = shapePath(t, x, y, w, h, opts.cutLeft !== false, opts.cutRight !== false);
  const clip = ids.next('cl');
  o.push(`<clipPath id="${clip}"><path d="${d}"/></clipPath>`);
  switch (t.id) {
    case 'gbvs':
      o.push(`<path d="${d}" fill="url(#kPanel)" stroke="${opts.strong ? '#e9ecf2' : '#8c93a3'}" stroke-opacity="${opts.strong ? 0.9 : 0.55}" stroke-width="1.5"/>`);
      break;
    case 'gbvsbars':
      o.push(`<path d="${d}" fill="url(#${opts.strong ? 'kBarQ' : 'kBar'})"/>`, `<rect x="${x}" y="${y}" width="${w}" height="1.5" fill="#ffffff" opacity="0.7"/>`);
      break;
    case 'awt':
      o.push(`<path d="${d}" fill="${t.c.panel}"/>`);
      break;
    case 'awtrank':
      o.push(`<path d="${d}" fill="${t.c.panel}"/>`);
      break;
    case 'tokon':
      o.push(`<path d="${d}" fill="#ffffff" stroke="${t.c.accent2}" stroke-width="2.5"/>`);
      break;
    case 'tokonpaper':
      o.push(`<path d="${d}" fill="${t.c.panel}" stroke="${t.c.panelLine}" stroke-width="2"/>`);
      break;
    case 'evo':
      o.push(`<path d="${d}" fill="${t.c.panel}" stroke="${opts.strong ? t.c.accent : t.c.panelLine}" stroke-width="${opts.strong ? 2 : 1}"/>`);
      break;
    default:
      o.push(`<path d="${d}" fill="${t.c.panel}" stroke="${t.c.panelLine}"/>`);
  }
  return { clip, d };
}

/** A dark panel (art behind a card's name bar), for the plate looks. */
export function artPanel(o: string[], t: Theme, ids: Ids, x: number, y: number, w: number, h: number): { clip: string } {
  const clip = ids.next('cl');
  o.push(`<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath>`);
  const fill = t.id === 'gbvsbars' ? '#1a1a1a' : t.id === 'awtrank' ? '#09131c' : t.id === 'tokonpaper' ? t.c.tint : t.c.tint;
  o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${t.id === 'tokonpaper' ? ` stroke="${t.c.panelLine}" stroke-width="2"` : ''}/>`);
  return { clip };
}

/** The finishing touch on a card, drawn after its contents. */
export function cardEdge(o: string[], t: Theme, x: number, y: number, w: number, h: number, strong = false) {
  if (t.id === 'afgc' && strong) o.push(`<rect x="${x}" y="${y}" width="5" height="${h}" fill="url(#kAccentV)"/>`);
  if (t.id === 'awt') {
    const s = t.slant * h;
    o.push(`<path d="M${r1(x + s)} ${y}H${r1(x + w)}L${r1(x + w - 2)} ${y + 6}H${r1(x + s - 2)}Z" fill="url(#kWinner)" opacity="${strong ? 1 : 0.85}"/>`);
  }
  if (t.id === 'tokon' && strong) o.push(`<rect x="${x}" y="${y}" width="${w}" height="8" fill="${t.c.accent}"/>`);
  if (t.id === 'gbvs' && strong) {
    o.push(diamond(x, y, 6, '#e9ecf2'), diamond(x + w, y, 6, '#e9ecf2'), diamond(x, y + h, 6, '#e9ecf2'), diamond(x + w, y + h, 6, '#e9ecf2'));
  }
}

/**
 * A rank / placement plate beside a bar (your tour looks): 'q' qualified or
 * on top, 'n' everyone else, 'logo' the dark box an event logo sits in.
 * Other themes get a plain accent / panel block.
 */
export type PlateKind = 'q' | 'in' | 'n' | 'logo';

export function plate(o: string[], t: Theme, x: number, y: number, w: number, h: number, kind: PlateKind, alt = false) {
  let fill: string;
  let extra = '';
  if (t.id === 'gbvsbars') fill = kind === 'q' || kind === 'in' ? 'url(#kPlateQ)' : kind === 'logo' ? 'url(#kLogoBox)' : 'url(#kPlateN)';
  else if (t.id === 'awtrank') {
    // gold = qualified; inside the points cutoff = your maroon plate edged in gold
    fill = kind === 'q' ? 'url(#kGoldPlate)' : kind === 'logo' ? '#0d1a26' : t.c.accentB;
    if (kind === 'in') extra = `<rect x="${r1(x + 2)}" y="${r1(y + 2)}" width="${r1(w - 4)}" height="${r1(h - 4)}" fill="none" stroke="url(#kGoldPlate)" stroke-width="3"/>`;
  } else if (t.id === 'tokonpaper') fill = kind === 'logo' ? '#f7f2e9' : kind === 'q' ? (alt ? t.c.accentB : t.c.accent) : kind === 'in' ? t.c.accentB : t.c.text;
  else fill = kind === 'q' || kind === 'in' ? t.c.accent : kind === 'logo' ? t.c.panel : t.light ? t.c.accent2 : mix(/^#/.test(t.c.panel) ? t.c.panel : '#1a1a1a', '#000000', 0.35);
  o.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" fill="${fill}"${t.id === 'tokonpaper' && kind === 'logo' ? ` stroke="${t.c.panelLine}" stroke-width="2"` : ''}/>${extra}`);
}

/** Text colour on a plate. */
export function plateInk(t: Theme, kind: PlateKind): string {
  if (t.id === 'tokonpaper') return kind === 'logo' ? t.c.text : t.c.onAccent;
  if (t.id === 'awtrank' && kind === 'in') return '#ffe27a';
  if (t.plates) return '#ffffff';
  return kind === 'q' || kind === 'in' ? t.c.onAccent : t.light ? '#ffffff' : t.c.text;
}

/** A small filled label; returns its width. */
export function pill(o: string[], t: Theme, x: number, y: number, text: string, opts: { size?: number; anchor?: 'start' | 'end'; alt?: boolean } = {}): number {
  const size = opts.size ?? 16;
  const label = text.toUpperCase();
  const f = t.label.key === 'bebas' ? t.label : t.label;
  const ls = f.key === 'bebas' ? size * 1.3 : size;
  const tw = measure(label, ls, f.key, (f.spacing * ls) / 20);
  const pw = tw + size * 1.4;
  const ph = size * 1.75;
  const px = opts.anchor === 'end' ? x - pw : x;
  let fill = opts.alt ? (t.light ? t.c.accent2 : 'rgba(255,255,255,0.12)') : t.id === 'gbvs' ? 'url(#kSilver)' : t.id === 'afgc' ? 'url(#kGold)' : t.c.accent;
  let color = opts.alt ? (t.light ? '#ffffff' : t.c.text) : t.id === 'gbvs' ? '#141821' : t.c.onAccent;
  if (t.id === 'gbvsbars') {
    fill = opts.alt ? 'url(#kPlateN)' : 'url(#kPlateQ)';
    color = '#ffffff';
  } else if (t.id === 'awtrank') {
    fill = opts.alt ? t.c.accentB : 'url(#kGoldPlate)';
    color = '#ffffff';
  } else if (t.id === 'tokonpaper') {
    fill = opts.alt ? t.c.accentB : t.c.accent;
    color = t.c.onAccent;
  }
  const r = t.id === 'evo' ? ph / 2 : t.id === 'gbvs' ? 2 : t.id === 'afgc' ? 3 : 0;
  if (t.slant) {
    const s = ph * t.slant;
    o.push(`<path d="M${r1(px + s)} ${r1(y)}H${r1(px + pw + s)}L${r1(px + pw)} ${r1(y + ph)}H${r1(px)}Z" fill="${fill}"/>`);
  } else o.push(`<rect x="${r1(px)}" y="${r1(y)}" width="${r1(pw)}" height="${r1(ph)}" rx="${r}" fill="${fill}"/>`);
  o.push(textEl(f, px + pw / 2 + (t.slant ? (ph * t.slant) / 2 : 0), y + ph * (f.key === 'bebas' ? 0.76 : 0.68), label, ls, color, { anchor: 'middle' }));
  return pw;
}

/** The "VS" between two players. */
export function vs(o: string[], t: Theme, cx: number, cy: number, size: number) {
  switch (t.id) {
    case 'gbvs':
      o.push(`<path d="M${cx} ${cy - size * 0.7}L${cx + size * 0.7} ${cy}L${cx} ${cy + size * 0.7}L${cx - size * 0.7} ${cy}Z" fill="#0d1016" stroke="url(#kSilver)" stroke-width="2"/>`);
      o.push(textEl(t.display, cx, cy + size * 0.2, 'VS', size * 0.55, 'url(#kSilver)', { anchor: 'middle', spacing: 1 }));
      break;
    case 'gbvsbars':
      o.push(`<path d="M${cx} ${cy - size * 0.66}L${cx + size * 0.66} ${cy}L${cx} ${cy + size * 0.66}L${cx - size * 0.66} ${cy}Z" fill="url(#kBar)" stroke="#2a2a2a" stroke-width="2"/>`);
      o.push(textEl(t.display, cx, cy + size * 0.19, 'VS', size * 0.5, t.c.cardText, { anchor: 'middle', spacing: 1 }));
      break;
    case 'awt':
      o.push(textEl(t.display, cx, cy + size * 0.36, 'VS', size, 'url(#kWinner)', { anchor: 'middle', extra: ' stroke="#050505" stroke-width="6" paint-order="stroke"' }));
      break;
    case 'awtrank':
      chroma(o, t.display, cx, cy + size * 0.36, 'VS', size * 1.1, '#f8f8f8', '#1000d0', '#d00000', 'middle');
      break;
    case 'tokon':
      o.push(textEl(t.display, cx, cy + size * 0.36, 'VS', size, t.c.accent, { anchor: 'middle', extra: ` stroke="#ffffff" stroke-width="8" paint-order="stroke"` }));
      break;
    case 'tokonpaper':
      chroma(o, t.display, cx, cy + size * 0.36, 'VS', size, '#050505', '#4838f0', '#f83830', 'middle');
      break;
    case 'evo':
      o.push(textEl(t.display, cx, cy + size * 0.36, 'VS', size, t.c.accent2, { anchor: 'middle', extra: ' filter="url(#kGlow)"' }));
      o.push(textEl(t.display, cx, cy + size * 0.36, 'VS', size, t.c.text, { anchor: 'middle' }));
      break;
    default:
      o.push(textEl(t.display, cx, cy + size * 0.36, 'VS', size, 'url(#kGold)', { anchor: 'middle', extra: ' font-style="italic" stroke="#000d2f" stroke-width="6" paint-order="stroke"' }));
  }
}

/** "1ST", "2ND"… a big number with a small suffix. Returns the width. */
export function placement(o: string[], t: Theme, x: number, y: number, n: number, suffix: string, size: number, champion = false): number {
  const num = String(n);
  const sw = measure(num, size, t.number.key);
  let fill = champion ? (t.id === 'awt' ? 'url(#kWinner)' : t.id === 'gbvs' ? t.c.accent2 : t.id === 'afgc' ? 'url(#kGold)' : t.c.accent) : t.light ? t.c.accent2 : t.c.text;
  if (t.id === 'awtrank' && champion) fill = 'url(#kGoldPlate)';
  if (t.id === 'gbvsbars' && champion) fill = 'url(#kSilver)';
  if (t.id === 'tokonpaper') fill = champion ? t.c.accent : t.c.text;
  o.push(textEl(t.number, x, y, num, size, fill));
  o.push(textEl(t.number, x + sw + size * 0.04, y - size * 0.42, suffix.toUpperCase(), size * 0.42, champion ? fill : t.id === 'gbvsbars' ? '#9c9c9c' : t.c.accent));
  return sw + size * 0.04 + measure(suffix.toUpperCase(), size * 0.42, t.number.key);
}

export interface FooterLogos {
  afgc?: string;
  tour?: string;
  game?: string;
  /** Logos that are white (drawn in ink on light themes). */
  light?: { tour?: boolean; game?: boolean };
}

/** A logo; white ones are turned ink-coloured on the light themes. */
export function logo(t: Theme, href: string | undefined, x: number, y: number, w: number, h: number, light: boolean | undefined, opts: { align?: string; id?: string } = {}): string {
  if (!href) return '';
  const img = image(href, x, y, w, h, opts);
  return t.light && light ? `<g filter="url(#kInk)">${img}</g>` : img;
}

/** AFGC logo left, a line of text in the middle, tour / game logos right. */
export function footer(o: string[], t: Theme, logos: FooterLogos, middle: string, right = '') {
  const fy = H - 40 - (t.id === 'tokonpaper' ? 34 : 0);
  const lx = t.id === 'tokonpaper' ? 130 : 60;
  o.push('<g id="Footer">');
  if (logos.afgc) {
    if (t.light) o.push(`<rect x="${lx - 8}" y="${fy - 34}" width="146" height="46" fill="${t.id === 'tokonpaper' ? t.c.text : '#404539'}"/>`);
    o.push(image(logos.afgc, lx, fy - 28, 130, 34));
  }
  if (middle) o.push(fitText(t.label, W / 2, fy - 3, middle.toUpperCase(), 980, t.label.key === 'bebas' ? 22 : 16, 11, t.c.muted, 'middle'));
  let rx = W - 60 - (t.id === 'tokonpaper' ? 70 : 0);
  if (right) {
    const rs = t.label.key === 'bebas' ? 24 : 17;
    o.push(fitText(t.label, rx, fy - 3, right, 420, rs, 12, t.id === 'gbvsbars' ? t.c.muted : t.id === 'tokonpaper' ? t.c.text : t.c.accent, 'end'));
    rx -= Math.min(420, measure(right, rs, t.label.key, (t.label.spacing * rs) / 20)) + 24;
  }
  for (const [l, isTour] of [[logos.game, false], [logos.tour, true]] as Array<[string | undefined, boolean]>) {
    if (!l) continue;
    const light = isTour ? logos.light?.tour ?? true : logos.light?.game ?? false;
    o.push(logo(t, l, rx - 150, fy - 40, 150, 56, light, { align: 'xMaxYMid' }));
    rx -= 168;
  }
  o.push('</g>');
}

export function svgOpen(fontsCss: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${fontsCss ? `<style>${fontsCss}</style>` : ''}`;
}
