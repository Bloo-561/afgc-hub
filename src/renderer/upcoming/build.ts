// src/renderer/upcoming/build.ts
//
// Draws the Upcoming Event graphic as SVG (1920×1080), AFGC News navy and gold.
// Two layouts, picked from the number of anime main events:
//   feature (1–4 main events): a card per game, side events as tiles, and the
//                              stream schedule beside them;
//   wall    (5+ main events):  tour events as big cards, the rest as a logo
//                              wall, registration / team / community info on
//                              the right, and the schedule on its own page.
// A schedule too long for the first page always moves to its own page(s).
// Schedule looks (UpcomingState.scheduleStyle): timeline (lanes per stream,
// with a game key), list, grid (a column per game), cards (a card per game) and
// vertical (a 1080×1350 page per day). Featured character art is framed on the
// face like the Top 8 graphics, black and white behind the Top 8 blocks.
import { fixImages } from '../studio/svgfix';
import { framedArt } from '../studio/kit';
import type { StudioArt } from '../../shared/studio';
import type { UpcomingChannel, UpcomingEvent, UpcomingState, UpcomingStatics, UpcomingStream } from '../../shared/upcoming';
import { FALLBACK_COLORS, fromHex, hslToRgb, hueOf, isHex, lightnessOf, rgbToHsl, shiftLightness, toHex, toneColor } from './colors';
import type { BgPalette } from '../studio/palette';
import { dateRange, dayTitle, formatSpan, partsIn, validDay, weekdayShort, zoneInfo, zonedToUtc, offsetMinutes, type ZoneInfo } from './time';

export interface BuiltPage {
  name: string;
  svg: string;
  /** Pixel size (1920×1080 unless it's a vertical day page). */
  width: number;
  height: number;
}

/** A game's featured character: in colour, and the black-and-white copy. */
export interface UpcomingArt {
  color?: StudioArt;
  bw?: StudioArt;
}

export interface BuildResult {
  pages: BuiltPage[];
  warnings: string[];
  layout: 'feature' | 'wall';
}

export interface BuildInput {
  state: UpcomingState;
  statics: UpcomingStatics;
  /** File path → data: URL for every logo the state uses. */
  images: Record<string, string>;
  /** Embed the fonts (for the PNG). Leave off for the SVG you open in Affinity. */
  embedFonts: boolean;
  /** Logo file path → its main colour (#rrggbb, untoned), read from the logo. */
  colors?: Record<string, string>;
  /** Event key → its featured character's art. */
  art?: Record<string, UpcomingArt>;
  /** Your background picture (data: URL), drawn behind everything. */
  background?: string;
  /** The picture's colours: with state.matchBackground on, the whole graphic takes them. */
  palette?: BgPalette | null;
}

function adjustAll(art: Record<string, UpcomingArt>, events: UpcomingEvent[]): Record<string, UpcomingArt> {
  const out: Record<string, UpcomingArt> = {};
  for (const [k, a] of Object.entries(art)) {
    const e = events.find((x) => x.key === k);
    out[k] = e ? { color: withAdjust(a.color, e), bw: withAdjust(a.bw, e) } : a;
  }
  return out;
}

/* ───────────── colours from your background ───────────── */

const hslHex = (h: number, s: number, l: number) => toHex(hslToRgb(((h % 360) + 360) % 360, Math.max(0, Math.min(1, s)), Math.max(0, Math.min(1, l))));

/**
 * The AFGC navy-and-gold colours mapped to the picture's: navies become the
 * picture's ground in the same depths, gold becomes its strongest colour, the
 * blue-greys become soft tints of it. Platform colours (Twitch purple…) and
 * game colours stay. A light picture still gets dark panels (white text reads
 * on them), tinted with its colour.
 */
export function upcomingRecolor(pal: BgPalette): Record<string, string> {
  const [gh0, gs0] = rgbToHsl(fromHex(pal.base));
  const pick = pal.accent || pal.base;
  const [h, s0] = rgbToHsl(fromHex(pick));
  const gh = gs0 > 0.12 && !pal.light ? gh0 : h;
  const gs = Math.min(0.55, Math.max(0.25, pal.light ? 0.35 : gs0 + 0.1));
  const s = Math.max(0.6, s0);
  const acc = hslHex(h, s * (pal.accent ? 1 : 0.1), 0.6);
  const second = pal.accent2 ? rgbToHsl(fromHex(pal.accent2)) : null;
  // Next-day pink unless the picture is pink itself; then the opposite hue.
  const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  const pinkish = hueGap(h, 330) < 45;
  // A black-and-white picture: everything in greys (only the next-day colour keeps its hue).
  const k = pal.accent ? 1 : 0.12;
  const hslHexK = (hh: number, ss: number, ll: number) => hslHex(hh, ss * k, ll);
  const nh = pinkish ? (second && hueGap(second[0], h) > 60 ? second[0] : h + 170) : 330;
  return {
    // grounds and panels
    '#000d2f': hslHexK(gh, gs, 0.07),
    '#000a24': hslHexK(gh, gs, 0.05),
    '#001445': hslHexK(gh, gs, 0.1),
    '#002a85': hslHexK(gh, gs + 0.1, 0.2),
    '#000718': hslHexK(gh, gs, 0.04),
    '#04194f': hslHexK(gh, gs, 0.11),
    '#062061': hslHexK(gh, gs, 0.14),
    '#06205f': hslHexK(gh, gs, 0.13),
    '#0f2f78': hslHexK(h, 0.4, 0.19),
    '#163a8c': hslHexK(h, 0.45, 0.24),
    '#3a5fb0': hslHexK(h, 0.42, 0.45),
    '#1d3a80': hslHexK(h, 0.5, 0.3),
    // gold
    '#d2ab56': acc,
    '#d8b45f': acc,
    '#b8903e': hslHexK(h, s, 0.4),
    '#f3e2a2': hslHexK(h, s, 0.82),
    '#f5c542': hslHexK(h, Math.max(0.85, s), 0.74),
    // soft text
    '#9fb0d6': hslHexK(h, 0.28, 0.76),
    '#cfe0ff': hslHexK(h, 0.35, 0.88),
    '#d9e2f5': hslHexK(h, 0.3, 0.9),
    '#e6ebf5': hslHexK(h, 0.25, 0.92),
    '#e8f8fb': hslHexK(h, 0.25, 0.94),
    // time rows and next day
    '#27c7da': second ? hslHexK(second[0], 0.7, 0.62) : hslHexK(h + 25, 0.7, 0.65),
    '#e0508e': hslHex(nh, 0.7, 0.58),
    '#ff8fc0': hslHex(nh, 1, 0.78),
    '#ffd3e6': hslHex(nh, 1, 0.9),
  };
}
/** Swaps colours in fill / stroke / stop-color values (never inside url(#id) references). */
function recolor(svg: string, map: Record<string, string>): string {
  return svg.replace(/="(#[0-9a-fA-F]{6})"/g, (m, hex: string) => {
    const to = map[hex.toLowerCase()];
    return to ? `="${to}"` : m;
  });
}

/* ───────────── look ───────────── */

const W = 1920;
const H = 1080;
/** Vertical day pages (4:5, for phones). */
const VW = 1080;
const VH = 1350;
const BG = '#000d2f';
const PANEL = '#04194f';
const LINE = '#1d3a80';
const TXT = '#ffffff';
const MUTED = '#9fb0d6';
const GOLD = '#d2ab56';
const GOLD_L = '#f3e2a2';
const NAVY = '#000d2f';
/** Time rows (every time zone) and the parts that fall on another day: their own colours, so they read as time at a glance. */
const TIME = '#27c7da';
// Pink, not purple: Twitch chips are purple.
const NEXT_DAY = '#e0508e';
/** Next-day times written as text (no shaded strip behind them): a stronger pink. */
const NEXT_DAY_TXT = '#ff8fc0';
/**
 * A block's phase line: Top 8 / Top 6 / Top 4 / Finals in gold text; a full bracket reads
 * "POOLS + TOP 8" with the Top 8 in gold; anything else (pools, Top 16…) muted.
 */
/** A stronger gold than the pale one, so "TOP 8" stands out from the muted phases on navy. */
const TOP_GOLD = '#f5c542';
function phaseLine(phase: string): { plain: string; svg: string } {
  const p = phase.toUpperCase();
  const gold = (t: string) => `<tspan fill="${TOP_GOLD}">${esc(t)}</tspan>`;
  if (/FULL BRACKET/.test(p)) return { plain: 'POOLS + TOP 8', svg: `POOLS + ${gold('TOP 8')}` };
  if (isFinal(p)) return { plain: p, svg: gold(p) };
  return { plain: p, svg: esc(p) };
}

/** A game's schedule colour: set by assignColors from your pick, else its logo (toned), else a stand-in. */
function gameColor(st: UpcomingState, key: string | undefined): string {
  const ev = st.events.find((e) => e.key === key);
  return ev && ev.role !== 'hidden' && isHex(ev.color) ? ev.color : '';
}
/** Two colours a viewer would mix up (same hue, about as light). */
const tooClose = (a: string, b: string) => {
  const d = Math.abs(hueOf(a) - hueOf(b));
  return Math.min(d, 360 - d) < 22 && Math.abs(lightnessOf(a) - lightnessOf(b)) < 0.09;
};
/**
 * Every shown game gets its colour: the one you picked, else its logo's colour
 * toned to the graphic (a step lighter or darker when another game already has
 * almost the same one, like two blue logos), else the next unused stand-in.
 */
/** Each shown game's schedule colour (for the editor's swatches), by event key. */
export function gameColors(events: UpcomingEvent[], colors: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of assignColors(events, colors)) if (isHex(e.color) && e.role !== 'hidden' && e.scope !== 'other') out[e.key] = e.color;
  return out;
}
function assignColors(events: UpcomingEvent[], colors: Record<string, string>): UpcomingEvent[] {
  const taken: string[] = [];
  const order = [...events].filter((e) => e.role !== 'hidden' && e.scope !== 'other').sort((a, b) => a.order - b.order);
  const out = new Map<string, string>();
  for (const e of order) if (isHex(e.color)) taken.push(e.color);
  for (const e of order) {
    if (isHex(e.color)) {
      out.set(e.key, e.color);
      continue;
    }
    const raw = colors[e.logo];
    let col = isHex(raw) ? toneColor(raw) : '';
    if (col && taken.some((t) => tooClose(t, col))) {
      const tries = [shiftLightness(col, 0.12), shiftLightness(col, -0.1)];
      col = tries.find((t) => !taken.some((u) => tooClose(u, t))) || '';
    }
    if (!col) col = FALLBACK_COLORS.find((f) => !taken.some((t) => tooClose(t, f))) || FALLBACK_COLORS[taken.length % FALLBACK_COLORS.length];
    taken.push(col);
    out.set(e.key, col);
  }
  return events.map((e) => (out.has(e.key) ? { ...e, color: out.get(e.key) } : e));
}
/** How schedule blocks tell games apart: a colour per game (default), the game's logo, both, or nothing. */
const gameMark = (st: UpcomingState) => st.blockMark ?? 'color';
const showsColor = (st: UpcomingState) => gameMark(st) !== 'none';
/** The game colour mixed toward the navy background, deep enough for white text. */
function deepen(hex: string, k = 0.55): string {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  const navy = [0x06, 0x14, 0x40];
  const mix = [1, 3, 5].map((i, j) => Math.round(n(i) * k + navy[j] * (1 - k)));
  return `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Top 8 / Top 6 / Top 4 / finals and full-bracket blocks are gold; pools ("POOLS → TOP 8") are not. */
/** Pools that run into a Top cut on the same block ("POOLS → TOP 6"): not gold, but it holds the Top cut. */
const reachesTop = (phase: string) => /POOLS/.test(phase) && /TOP\s*[468]\b/.test(phase);
const isFinal = (phase: string) => !/POOLS/.test(phase) && /TOP\s*[468]\b|FINALS?\b|FULL BRACKET/.test(phase);
/** The legend's name for gold: the cuts actually on the schedule ("TOP 6 / TOP 8"), else "TOP 8". */
function cutsLabel(st: UpcomingState): string {
  const cuts = [...new Set(st.schedule.filter((r) => isFinal((r.phase || '').toUpperCase())).map((r) => /TOP\s*([468])\b/i.exec(r.phase || '')?.[1]).filter(Boolean))].sort();
  const names = cuts.map((n) => `TOP ${n}`);
  if (st.schedule.some((r) => /FULL BRACKET/i.test(r.phase || ''))) names.push('FULL BRACKET');
  return names.length ? names.join(' / ') : 'TOP 8';
}
const F = "'Montserrat', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', 'Meiryo', sans-serif";
const SER = "'Roboto Slab', 'Georgia', serif";

const DEFS =
  '<defs>' +
  '<radialGradient id="glow" cx="0.5" cy="0.2" r="0.85"><stop offset="0" stop-color="#002a85"/><stop offset="0.55" stop-color="#001445"/><stop offset="1" stop-color="#000a24"/></radialGradient>' +
  '<linearGradient id="goldLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b8903e"/><stop offset="0.5" stop-color="#f3e2a2"/><stop offset="1" stop-color="#b8903e"/></linearGradient>' +
  '<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3e2a2"/><stop offset="0.5" stop-color="#d8b45f"/><stop offset="1" stop-color="#b8903e"/></linearGradient>' +
  '<linearGradient id="card" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#062061"/><stop offset="1" stop-color="#04194f"/></linearGradient>' +
  '<linearGradient id="fadeRule" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d2ab56" stop-opacity="0"/><stop offset="0.5" stop-color="#d2ab56" stop-opacity="0.7"/><stop offset="1" stop-color="#d2ab56" stop-opacity="0"/></linearGradient>' +
  // Character art: darkened toward the bottom (text sits there), or faded in from the left on cards.
  '<linearGradient id="artFadeB" x1="0" y1="0" x2="0" y2="1"><stop offset="0.2" stop-color="#000a24" stop-opacity="0"/><stop offset="1" stop-color="#000a24" stop-opacity="0.9"/></linearGradient>' +
  '<linearGradient id="artFadeS" x1="0" y1="0" x2="0" y2="1"><stop offset="0.4" stop-color="#000a24" stop-opacity="0"/><stop offset="1" stop-color="#000a24" stop-opacity="0.75"/></linearGradient>' +
  '<linearGradient id="cardFadeL" x1="0" y1="0" x2="1" y2="0"><stop offset="0.3" stop-color="#06205f" stop-opacity="1"/><stop offset="1" stop-color="#06205f" stop-opacity="0"/></linearGradient>' +
  '</defs>';

/** Channel chips in their platform's own colour (Twitch purple, YouTube red, Kick green); other links in white outline. */
function chipStyle(url: string): { fill: string; text: string; stroke: string } {
  const u = (url || '').toLowerCase();
  if (u.includes('twitch.tv')) return { fill: '#9146ff', text: '#ffffff', stroke: 'none' };
  if (u.includes('youtube.com') || u.includes('youtu.be')) return { fill: '#ff0033', text: '#ffffff', stroke: 'none' };
  if (u.includes('kick.com')) return { fill: '#53fc18', text: NAVY, stroke: 'none' };
  return { fill: 'none', text: TXT, stroke: TXT };
}


/* ───────────── helpers ───────────── */

const esc = (s: string | number | null | undefined) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Rough text width for Montserrat at heavy weights (good enough for fitting). */
function textWidth(text: string, size: number, spacing = 0): number {
  let units = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) || 0;
    if (c >= 0x2e80) units += 1.0;
    else if (/[★☆◆→]/.test(ch)) units += 0.9;
    else if (/[MWÆŒ]/.test(ch)) units += 0.98;
    else if (/[A-ZÀ-ÞŌ]/.test(ch)) units += 0.76;
    else if (/[0-9]/.test(ch)) units += 0.68;
    else if (/[a-zß-ÿō]/.test(ch)) units += 0.6;
    else if (/[\s.,:;'|!·]/.test(ch)) units += 0.3;
    else units += 0.64;
  }
  return units * size + spacing * Math.max(0, [...text].length - 1);
}

function fitSize(text: string, maxW: number, size: number, min: number, spacing = 0): number {
  let s = size;
  while (s > min && textWidth(text, s, spacing) > maxW) s -= 0.5;
  return s;
}

function image(href: string | undefined, x: number, y: number, w: number, h: number, id = '', opacity = 1): string {
  if (!href) return '';
  // Opacity on a group around the picture: Affinity ignores it on the picture itself.
  const img = `<image${id ? ` id="${id}"` : ''} x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" preserveAspectRatio="xMidYMid meet" xlink:href="${href}"/>`;
  return opacity < 1 ? `<g opacity="${opacity}">${img}</g>` : img;
}

const sortEvents = (list: UpcomingEvent[]) => [...list].sort((a, b) => (b.tour ? 1 : 0) - (a.tour ? 1 : 0) || a.order - b.order);

/* ───────────── build ───────────── */

interface Ctx {
  st: UpcomingState;
  sx: UpcomingStatics;
  img: Record<string, string>;
  zones: ZoneInfo[];
  local: ZoneInfo;
  localAbbr: string;
  warnings: string[];
  /** Timeline: set by a first pass when any block can't fit its game logo, so no block shows one (all or none). */
  noBlockLogos?: boolean;
  measuring?: boolean;
  /** Featured art by event key (empty when art is switched off). */
  art: Record<string, UpcomingArt>;
  /** Counter for clip and gradient ids. */
  uid: number;
  /** Side games already drawn as tiles (the rest go in the lists on the right). */
  tiled?: Set<string>;
  /** Side games to draw as logo tiles in the right column (when there's more room there). */
  rightTiles?: UpcomingEvent[];
  /** Your background picture and whether the graphic takes its colours. */
  bgPic: string;
  bgOpacity: number;
  matched: boolean;
  /** A light picture: shaded darker so the white text on it still reads. */
  bgLight: boolean;
}

interface Line {
  kind: 'day' | 'row';
  day: string;
  row?: UpcomingStream;
}

const TIME_RE = /^([01]?\d|2[0-4]):[0-5]\d$/;

export function buildUpcoming(input: BuildInput): BuildResult {
  const { statics: sx, images: img } = input;
  const warnings: string[] = [];
  // Stream blocks still being typed ("1", "6p") are left off until they read as a time.
  const okRows = (input.state.schedule || []).filter((r) => validDay(r.day) && TIME_RE.test(r.start || '') && (!r.end || TIME_RE.test(r.end)));
  const skipped = (input.state.schedule || []).length - okRows.length;
  if (skipped) warnings.push(`${skipped} stream block${skipped === 1 ? ' is' : 's are'} left off the graphic for now — see the ⚠ note under ${skipped === 1 ? 'it' : 'them'} on the Stream schedule tab.`);
  const st: UpcomingState = { ...input.state, schedule: okRows, events: assignColors(sideRoles(input.state.events || []), input.colors || {}) };
  // Two blocks on the same stream at the same time are almost always a typo; on the graphic they squeeze into one row.
  {
    const endOf = (r: UpcomingStream) => {
      const s0 = toMin(r.start);
      let e0 = r.end ? toMin(r.end) : s0 + 60;
      if (e0 <= s0) e0 += 1440;
      return e0;
    };
    const nameOf = (r: UpcomingStream) => (st.events.find((e) => e.key === r.eventKey)?.short || r.title || 'a block').toUpperCase();
    const groups = new Map<string, UpcomingStream[]>();
    for (const r of okRows) groups.set(`${r.day}|${r.channel}`, [...(groups.get(`${r.day}|${r.channel}`) || []), r]);
    for (const [k, list] of groups) {
      list.sort((p, q) => toMin(p.start) - toMin(q.start));
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1];
        const b = list[i];
        if (toMin(b.start) < endOf(a)) {
          const ch = st.channels.find((c) => c.key === k.split('|')[1]);
          warnings.push(
            `${nameOf(a)} (${a.start}–${a.end || '?'}) and ${nameOf(b)} (${b.start}–${b.end || '?'}) overlap on ${ch?.label || 'the same stream'} on ${dayTitle(a.day)}, so they share one row. Fix the times, or move one to another stream.`
          );
        }
      }
    }
  }
  const venue = st.timezone || 'UTC';
  const local: ZoneInfo = { ...zoneInfo(venue), zone: venue };
  const refMs = (st.startAt || Date.now() / 1000) * 1000;
  // Other zones, without any that match the venue's clock that weekend.
  const zones: ZoneInfo[] = [];
  const seen = new Set<number>([offsetMinutes(venue, refMs)]);
  for (const z of st.zones || []) {
    const info = zoneInfo(z);
    const off = offsetMinutes(z, refMs);
    if (seen.has(off)) continue;
    seen.add(off);
    zones.push(info);
  }
  if (zones.length > 4) {
    warnings.push('Only 4 extra time zones fit — the rest are left off.');
    zones.length = 4;
  }
  const ctx: Ctx = { st, sx, img, zones: [local, ...zones], local, localAbbr: local.abbr(refMs), warnings, art: st.scheduleArt === false ? {} : adjustAll(input.art || {}, st.events), uid: 0,
    bgPic: input.background || '', bgOpacity: st.backgroundOpacity ?? 0.9, matched: !!(st.matchBackground && input.background && input.palette), bgLight: !!input.palette?.light };

  const visible = st.events.filter((e) => e.role !== 'hidden' && e.scope !== 'other');
  const mains = sortEvents(visible.filter((e) => e.role === 'main'));
  const sides = sortEvents(visible.filter((e) => e.role === 'side'));
  // Main games stacked beside the schedule: up to 4, or up to 6 when no side game needs a logo tile
  // (team events are one line of text, so they don't count). "Beside the games" asks for it up to 6 regardless.
  const place = st.schedulePlace ?? 'auto';
  const tileSides = sides.filter((e) => !e.teams);
  const layout: 'feature' | 'wall' = mains.length <= 4 || (mains.length <= 6 && (!tileSides.length || place === 'beside')) ? 'feature' : 'wall';

  const lines = scheduleLines(st);
  // A style that was taken out (the stream table) falls back to the timeline.
  const style = (st.scheduleStyle as string) === 'table' ? 'timeline' : st.scheduleStyle ?? 'timeline';
  const useTimeline = style === 'timeline';
  // Grid, cards and vertical always get their own page(s).
  const ownPage = style === 'grid' || style === 'cards' || style === 'vertical';
  const FEATURE_LINES = 16;
  // Timeline: up to 2 days beside the main events; otherwise its own pages, 2 days each.
  const tlDays = [...new Set(lines.map((l) => l.day))].sort();
  const fitsBeside = useTimeline ? tlDays.length <= 2 : lines.length <= FEATURE_LINES;
  const scheduleOnFirst = !ownPage && place !== 'page' && layout === 'feature' && lines.length > 0 && fitsBeside;
  if (place === 'beside' && lines.length > 0 && !ownPage && !scheduleOnFirst)
    warnings.push(layout !== 'feature' ? 'More than 6 main games: the schedule can’t go beside them, so it has its own image.' : useTimeline ? 'The schedule covers more than 2 days, so it has its own images.' : 'The schedule has more than 16 lines, so it has its own image.');
  const dayPages: string[][] = [];
  if (useTimeline && lines.length && !scheduleOnFirst) for (let i = 0; i < tlDays.length; i += 2) dayPages.push(tlDays.slice(i, i + 2));
  const schedulePages: Line[][] = ownPage ? [] : !useTimeline && lines.length && !scheduleOnFirst ? splitLines(lines, 16) : dayPages.map((d) => lines.filter((l) => d.includes(l.day)));
  const hasOwn = ownPage && lines.length > 0;

  const pages: BuiltPage[] = [];
  const first: string[] = [];
  frame(first, ctx, input.embedFonts, st.kicker || 'UPCOMING EVENT');
  if (layout === 'feature') feature(first, ctx, mains, sides, scheduleOnFirst ? lines : null, schedulePages.length > 0 || hasOwn);
  else wall(first, ctx, mains, schedulePages.length > 0 || hasOwn);
  first.push('</svg>');
  pages.push({ name: st.title || st.name, svg: first.join('\n'), width: W, height: H });

  const base = st.title || st.name;
  schedulePages.forEach((chunk, i) => {
    const o: string[] = [];
    frame(o, ctx, input.embedFonts, schedulePages.length > 1 ? `STREAM SCHEDULE · ${i + 1} OF ${schedulePages.length}` : 'STREAM SCHEDULE');
    if (useTimeline) {
      label(o, 60, 248, 'STREAM SCHEDULE', W - 120, timelineRight(ctx));
      timeline(o, ctx, 60, 272, W - 120, 1000, dayPages[i]);
    } else {
      label(o, 60, 248, 'STREAM SCHEDULE', W - 120, scheduleRight(ctx));
      schedule(o, ctx, chunk, 60, 268, W - 120, 958);
    }
    o.push('</svg>');
    pages.push({ name: `${base} - Schedule${schedulePages.length > 1 ? ` ${i + 1}` : ''}`, svg: o.join('\n'), width: W, height: H });
  });

  if (hasOwn) {
    const groups = style === 'grid' ? gridPages(ctx, tlDays) : style === 'cards' ? cardPages(ctx, scheduledGames(ctx, tlDays)) : tlDays.map((d) => [d]);
    groups.forEach((g, i) => {
      const o: string[] = [];
      const n = groups.length;
      if (style === 'vertical') {
        frame(o, ctx, input.embedFonts, `STREAM SCHEDULE · ${dayTitle(g[0])}`, VW, VH);
        vertical(o, ctx, g[0]);
      } else {
        frame(o, ctx, input.embedFonts, n > 1 ? `STREAM SCHEDULE · ${i + 1} OF ${n}` : 'STREAM SCHEDULE');
        // Which stream each short chip is: a key over the schedule.
        const pageKeys = new Set(st.schedule.filter((r) => r.channel && (style === 'grid' ? g.includes(r.day) : g.includes(r.eventKey))).map((r) => r.channel));
        const keyed = st.channels.some((ch) => pageKeys.has(ch.key));
        if (keyed) streamKey(o, ctx, 60, 212, W - 120, pageKeys);
        if (style === 'grid') grid(o, ctx, g, 60, keyed ? 244 : 214, W - 120, 1000);
        else cards(o, ctx, g, 60, keyed ? 236 : 214, W - 120, 1000);
      }
      o.push('</svg>');
      const vert = style === 'vertical';
      const suffix = vert ? ` ${weekdayShort(g[0])}` : n > 1 ? ` ${i + 1}` : '';
      pages.push({ name: `${base} - Schedule${vert ? ' (vertical)' : ''}${suffix}`, svg: o.join('\n'), width: vert ? VW : W, height: vert ? VH : H });
    });
  }
  if (!mains.length) warnings.push('No main events: set at least one game to "Main".');
  // Pictures written at their real fitted size, so Affinity doesn't stretch them.
  const map = ctx.matched && input.palette ? upcomingRecolor(input.palette) : null;
  return { pages: pages.map((p) => ({ ...p, svg: fixImages(map ? recolor(p.svg, map) : p.svg) })), warnings, layout };
}

/* ───────────── shared page parts ───────────── */

function frame(o: string[], c: Ctx, embedFonts: boolean, kicker: string, W = 1920, H = 1080) {
  const { st, sx, img } = c;
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  if (embedFonts && sx.fontsCss) o.push(`<style>${sx.fontsCss}</style>`);
  o.push(DEFS);
  o.push('<g id="Background">');
  o.push(`<rect width="${W}" height="${H}" fill="url(#glow)"/>`);
  if (sx.texture && !c.matched) o.push(`<g id="Texture" opacity="0.07"><image width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice" xlink:href="${sx.texture}"/></g>`);
  // Your picture over it; matched, it's the whole background (it has its own frame), with a light shade for the text.
  if (c.bgPic) {
    o.push(`<g id="Picture" opacity="${c.bgOpacity}"><image width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice" xlink:href="${c.bgPic}"/></g>`);
    o.push(`<rect width="${W}" height="${H}" fill="#000a24" opacity="${c.bgLight ? 0.55 : c.matched ? 0.18 : 0.25}"/>`);
  }
  if (!c.matched) o.push(`<rect x="0" y="10" width="${W}" height="3" fill="url(#goldLine)"/><rect x="0" y="${H - 13}" width="${W}" height="3" fill="url(#goldLine)"/>`);
  o.push('</g>');

  // Header
  o.push('<g id="Header">');
  // Title on the left (lined up with the columns below), event logo big on the right.
  const logo = st.logo ? img[st.logo] : '';
  const tx = 60;
  const logoW = W < 1500 ? 300 : 380;
  if (logo) o.push(`<image id="EventLogo" x="${W - 60 - logoW}" y="34" width="${logoW}" height="146" preserveAspectRatio="xMaxYMid meet" xlink:href="${logo}"/>`);
  const titleRoom = (logo ? W - 60 - logoW - 50 : W - 60) - tx;
  const title = (st.title || st.name || '').toUpperCase();
  const ts = fitSize(title, titleRoom, 66, 34);
  const dates = st.dates || dateRange(st.timezone || 'UTC', st.startAt, st.endAt);
  const info = [dates, st.place].filter(Boolean).join('  ·  ');
  o.push(`<text id="Kicker" x="${tx + 2}" y="82" font-family="${F}" font-weight="700" font-size="20" letter-spacing="5" fill="${GOLD}">${esc(kicker)}</text>`);
  o.push(`<text id="EventName" x="${tx}" y="142" font-family="${F}" font-weight="900" font-size="${ts}" fill="${TXT}">${esc(title)}</text>`);
  o.push(`<text id="EventInfo" x="${tx + 3}" y="174" font-family="${F}" font-weight="600" font-size="${fitSize(info, titleRoom, 20, 14, 2.5)}" letter-spacing="2.5" fill="${MUTED}">${esc(info)}</text>`);
  o.push(`<rect x="60" y="200" width="${W - 120}" height="1.5" fill="url(#fadeRule)"/>`);
  o.push('</g>');

  // Footer
  const fy = H - 40;
  o.push('<g id="Footer">');
  o.push(image(sx.afgcLogo, 60, fy - 28, 130, 34, 'AFGC_logo'));
  // "& REGISTRATION" only while registration is still open; the brackets link always stays.
  const regOpen = !!st.registration?.closesAt && st.registration.closesAt * 1000 > Date.now();
  // Narrow pages: the link starts after the AFGC logo and stops before the hashtag.
  const narrow = W < 1500;
  const linkX = narrow ? 60 + 130 + 24 : W / 2;
  const linkRoom = narrow ? W - linkX - 60 - (st.footerRight ? textWidth(st.footerRight, 22) + 30 : 0) : W - 470;
  if (st.footerLink)
    o.push(
      `<text x="${linkX}" y="${fy}" text-anchor="${narrow ? 'start' : 'middle'}" font-family="${F}" font-weight="600" font-size="${fitSize(`${regOpen ? 'BRACKETS & REGISTRATION' : 'BRACKETS'} · ${st.footerLink.toUpperCase()}`, linkRoom, 16, 9, 2)}" letter-spacing="2" fill="${MUTED}">${regOpen ? 'BRACKETS &amp; REGISTRATION' : 'BRACKETS'} · <tspan fill="${TXT}" font-weight="800">${esc(st.footerLink.toUpperCase())}</tspan></text>`
    );
  if (st.footerRight) o.push(`<text x="${W - 60}" y="${fy}" text-anchor="end" font-family="${SER}" font-weight="700" font-size="22" fill="${GOLD}">${esc(st.footerRight)}</text>`);
  o.push('</g>');
}

function label(o: string[], x: number, y: number, text: string, w: number, right = '', color = GOLD) {
  o.push(
    `<g><rect x="${x}" y="${y - 21}" width="5" height="26" fill="${color}"/>` +
      `<text x="${x + 16}" y="${y}" font-family="${F}" font-weight="800" font-size="${fitSize(text, w - 30 - (right ? textWidth(right.replace(/<[^>]+>/g, ''), 14, 2) + 30 : 0), 24, 16, 2.5)}" letter-spacing="2.5" fill="${TXT}">${esc(text)}</text>` +
      (right ? `<text x="${x + w}" y="${y}" text-anchor="end" font-family="${F}" font-weight="600" font-size="14" letter-spacing="2" fill="${MUTED}">${right}</text>` : '') +
      `<rect x="${x}" y="${y + 13}" width="${w}" height="1" fill="${LINE}"/></g>`
  );
}

function tourLogo(c: Ctx, e: UpcomingEvent): string {
  if (e.tour === 'awt') return c.sx.awtLogo;
  if (e.tour === 'gbvs') return c.sx.gbvsLogo;
  // Any other tour: its own logo, matched by the tour's name at the start of the tour line.
  const text = (e.tourText || '').toUpperCase();
  const hit = Object.keys(c.sx.tourLogos || {}).find((name) => name && text.startsWith(name));
  return hit ? c.sx.tourLogos![hit] : '';
}

/** Gold pill with the tour's name; a muted outline pill when it's not a tour stop. */
function pill(o: string[], x: number, y: number, text: string, gold: boolean | 'line', size = 14, maxW = 9999): number {
  const s = fitSize(text, maxW - 26, size, 10, 1.5);
  const w = textWidth(text, s, 1.5) + 26;
  if (gold === 'line')
    o.push(
      `<rect x="${r1(x)}" y="${y + 0.75}" width="${r1(w)}" height="26.5" rx="3" fill="${GOLD}" fill-opacity="0.1" stroke="${GOLD}" stroke-width="1.5"/><text x="${r1(x + 13)}" y="${y + 19.5}" font-family="${F}" font-weight="800" font-size="${s}" letter-spacing="1.5" fill="${GOLD_L}">${esc(text)}</text>`
    );
  else if (gold)
    o.push(
      `<rect x="${r1(x)}" y="${y}" width="${r1(w)}" height="28" rx="3" fill="url(#gold)"/><text x="${r1(x + 13)}" y="${y + 19.5}" font-family="${F}" font-weight="800" font-size="${s}" letter-spacing="1.5" fill="${NAVY}">${esc(text)}</text>`
    );
  else
    o.push(
      `<rect x="${r1(x)}" y="${y}" width="${r1(w)}" height="28" rx="3" fill="none" stroke="${MUTED}" stroke-opacity="0.6"/><text x="${r1(x + 13)}" y="${y + 19.5}" font-family="${F}" font-weight="700" font-size="${s}" letter-spacing="1.5" fill="${MUTED}">${esc(text)}</text>`
    );
  return w;
}


/** "SUN 16:00 CET": the event's Top 8 (or last) stream block. */
function finalsBlock(c: Ctx, e: UpcomingEvent): UpcomingStream | null {
  const rows = c.st.schedule.filter((r) => r.eventKey === e.key && r.day && r.start);
  if (!rows.length) return null;
  const top = rows.filter((r) => isFinal((r.phase || '').toUpperCase()));
  return (top.length ? top : rows).sort((a, b) => (a.day + a.start).localeCompare(b.day + b.start))[0];
}
function finalsTime(c: Ctx, e: UpcomingEvent): string {
  const pick = finalsBlock(c, e);
  return pick ? `${weekdayShort(pick.day)} ${pick.start} ${c.localAbbr}` : '';
}
/** "TOP 6" when that's what the event's last stream is; "TOP 8" otherwise. */
function finalsName(c: Ctx, e: UpcomingEvent): string {
  const m = /TOP\s*(\d+)/i.exec(finalsBlock(c, e)?.phase || '');
  return m && +m[1] <= 8 ? `TOP ${m[1]}` : 'TOP 8';
}

function firstStream(c: Ctx, e: UpcomingEvent): string {
  const rows = c.st.schedule.filter((r) => r.eventKey === e.key && r.day && r.start).sort((a, b) => (a.day + a.start).localeCompare(b.day + b.start));
  return rows.length ? `${weekdayShort(rows[0].day)} ${rows[0].start}` : '';
}

/* ───────────── feature layout ───────────── */

function feature(o: string[], c: Ctx, mains: UpcomingEvent[], sides: UpcomingEvent[], lines: Line[] | null, scheduleNext: boolean) {
  const { st } = c;
  const LX = 60;
  const LW = 660;
  const anyEntrants = st.showEntrants && mains.some((e) => e.entrants > 0);
  const asOf = st.entrantsAsOf ? new Date(st.entrantsAsOf * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase() : '';
  label(o, LX, 248, (st.mainTitle || 'MAIN GAMES').toUpperCase(), LW, anyEntrants && asOf ? `ENTRANTS AS OF ${asOf}` : '');

  // Up to 6 side games as tiles (not team events); the rest go in the lists.
  const tileSides = sides.filter((e) => !e.teams).slice(0, 6);
  c.tiled = new Set(tileSides.map((e) => e.key));
  const teams = teamItems(c);
  const community = communityItems(c);
  // With the schedule on the right, the team / side lists go under the side tiles as one line each.
  const extraLines: Array<[string, string[]]> = [];
  if (lines && teams.length) extraLines.push([st.teamTitle || 'TEAM EVENTS', teams]);
  if (lines && community.length) extraLines.push([st.communityTitle || (tileSides.length ? 'MORE SIDE GAMES' : 'SIDE GAMES'), community]);

  const tileRow = tileSides.length > 0;
  const tileH = 150;
  const sideBlock = tileRow ? 50 + 30 + tileH : 0;
  const extrasH = extraLines.length * 26 + (extraLines.length ? 14 : 0);
  const top = 278;
  const gap = 14;
  const n = Math.max(1, mains.length);
  const avail = 992 - top - sideBlock - extrasH;
  const cardH = Math.max(92, Math.min(mains.some((e) => e.stake) ? 150 : 132, (avail - (n - 1) * gap) / n));
  o.push('<g id="Main_events">');
  mains.forEach((e, i) => featureCard(o, c, e, LX, top + i * (cardH + gap), LW, cardH));
  o.push('</g>');
  let y = top + mains.length * (cardH + gap) - gap;

  if (tileRow) {
    const sy = y + 50;
    label(o, LX, sy, (c.st.sideTitle || 'SIDE GAMES').toUpperCase(), LW);
    const shown = tileSides;
    const tg = 16;
    const tw = Math.min(220, (LW - (shown.length - 1) * tg) / shown.length);
    o.push('<g id="Side_events">');
    shown.forEach((e, i) => sideTile(o, c, e, LX + i * (tw + tg), sy + 30, tw, tileH));
    o.push('</g>');
    y = sy + 30 + tileH;
  }
  if (extraLines.length) {
    let ly = y + 34;
    for (const [title, items] of extraLines) {
      const text = `${title.toUpperCase()}: `;
      o.push(
        `<text x="${LX}" y="${ly}" font-family="${F}" font-weight="700" font-size="${fitSize(text + items.join(' · '), LW, 15, 10, 1)}" letter-spacing="1" fill="${GOLD_L}">${esc(text)}<tspan fill="${TXT}">${esc(items.join(' · '))}</tspan></text>`
      );
      ly += 26;
    }
    // The panel behind the left column reaches under these lines too.
    y = ly - 18;
  }
  if (y > 1000) c.warnings.push('The left column is too full — fewer main or side events would fit better.');

  const RX = 760;
  const RW = 1100;
  if (lines) {
    // Two panels so the events (left) and the schedule (right) read as separate blocks.
    o.splice(o.indexOf('<g id="Main_events">'), 0,
      `<g id="Panels"><rect x="38" y="214" width="704" height="${Math.max(560, Math.min(1004, y + 26) - 214)}" rx="10" fill="#ffffff" fill-opacity="0.035" stroke="${LINE}" stroke-opacity="0.9"/>` +
        `<rect x="${RX - 18}" y="214" width="${RW + 36}" height="790" rx="10" fill="#000718" fill-opacity="0.6" stroke="${LINE}" stroke-opacity="0.9"/></g>`);
    if ((c.st.scheduleStyle ?? 'timeline') === 'timeline') {
      label(o, RX, 248, 'STREAM SCHEDULE', RW, timelineRight(c));
      timeline(o, c, RX, 272, RW, 1000);
    } else {
      label(o, RX, 248, 'STREAM SCHEDULE', RW, scheduleRight(c));
      schedule(o, c, lines, RX, 268, RW, 966);
    }
  } else {
    infoStack(o, c, RX, RW, scheduleNext);
  }
}

function featureCard(o: string[], c: Ctx, e: UpcomingEvent, x: number, y: number, w: number, h: number) {
  const logoW = Math.min(225, h * 1.7);
  o.push(`<g id="Main_${e.key}">`);
  o.push(`<rect x="${x}" y="${y}" width="${w}" height="${r1(h)}" fill="url(#card)" stroke="${LINE}"/>`);
  if (e.tour) o.push(`<rect x="${x}" y="${y}" width="5" height="${r1(h)}" fill="url(#gold)"/>`);
  o.push(`<rect x="${x + 5}" y="${y}" width="${r1(logoW)}" height="${r1(h)}" fill="${BG}" fill-opacity="0.6"/>`);
  // The game's schedule colour under its logo, so the card and its blocks match.
  const gc = showsColor(c.st) && c.st.schedule.some((r) => r.eventKey === e.key) ? gameColor(c.st, e.key) : '';
  if (gc) o.push(`<rect x="${x + 5}" y="${r1(y + h - 4)}" width="${r1(logoW)}" height="4" fill="${gc}"/>`);
  const logo = e.logo ? c.img[e.logo] : '';
  if (logo) o.push(image(logo, x + 20, y + 14, logoW - 30, h - 28, 'GameLogo'));
  else o.push(`<text x="${r1(x + 5 + logoW / 2)}" y="${r1(y + h / 2 + 7)}" text-anchor="middle" font-family="${F}" font-weight="900" font-size="${fitSize(e.short, logoW - 24, 24, 12)}" fill="${TXT}">${esc(e.short)}</text>`);
  const tx = x + logoW + 27;
  const textW = w - (tx - x) - 18;
  const details: string[] = [];
  if (c.st.showEntrants && e.entrants > 0) details.push(`<tspan fill="${TXT}" font-weight="800">${e.entrants}</tspan> ENTRANTS`);
  const ft = finalsTime(c, e);
  // Stack: name, pill, stake, details — centred in the card.
  const parts: Array<{ h: number; draw: (yy: number) => void }> = [];
  const nameSize = fitSize(e.label, textW, 22, 14, 0.5);
  parts.push({ h: nameSize + 4, draw: (yy) => o.push(`<text x="${tx}" y="${r1(yy + nameSize)}" font-family="${F}" font-weight="800" font-size="${nameSize}" letter-spacing="0.5" fill="${TXT}">${esc(e.label)}</text>`) });
  const tl = tourLogo(c, e);
  const pillText = e.tour ? e.tourText || 'TOUR EVENT' : e.tag || 'OPEN BRACKET';
  parts.push({
    h: 30,
    draw: (yy) => {
      let px = tx;
      if (e.tour && tl) {
        const lw = e.tour === 'awt' ? 44 : 78;
        o.push(image(tl, tx, yy - 4, lw, 36, 'TourLogo'));
        px = tx + lw + 10;
      }
      // Solid gold is kept for Top 8s, so the tour badge is a gold outline.
      pill(o, px, yy, pillText, e.tour ? 'line' : false, 14, textW - (px - tx));
    },
  });
  if (e.tour && e.tag) parts.push({ h: 20, draw: (yy) => o.push(`<text x="${tx}" y="${yy + 15}" font-family="${F}" font-weight="800" font-size="13" letter-spacing="1.5" fill="${GOLD_L}">${esc(e.tag)}</text>`) });
  if (e.stake && h >= 120) {
    const s = fitSize(e.stake, textW, 15, 10, 1.2);
    parts.push({ h: s + 6, draw: (yy) => o.push(`<text x="${tx}" y="${r1(yy + s)}" font-family="${F}" font-weight="800" font-size="${s}" letter-spacing="1.2" fill="${GOLD_L}">${esc(e.stake)}</text>`) });
  }
  // The Top 8 time in a gold block, like the Top 8 blocks on the schedule.
  if (ft) details.push(`${finalsName(c, e)} <tspan fill="${GOLD_L}" font-weight="800">${esc(ft)}</tspan>`);
  if (details.length) {
    const plain = details.join('   ·   ').replace(/<[^>]+>/g, '');
    const s = fitSize(plain, textW, 17, 11, 1.5);
    parts.push({ h: s + 4, draw: (yy) => o.push(`<text x="${tx}" y="${r1(yy + s)}" font-family="${F}" font-weight="600" font-size="${s}" letter-spacing="1.5" fill="${MUTED}">${details.join('   ·   ')}</text>`) });
  }
  const gapY = 12;
  const total = parts.reduce((a, p) => a + p.h, 0) + gapY * (parts.length - 1);
  let yy = y + (h - total) / 2;
  for (const p of parts) {
    p.draw(r1(yy));
    yy += p.h + gapY;
  }
  o.push('</g>');
}

function sideTile(o: string[], c: Ctx, e: UpcomingEvent, x: number, y: number, w: number, h: number) {
  o.push(`<g id="Side_${e.key}"><rect x="${r1(x)}" y="${y}" width="${r1(w)}" height="${h}" fill="url(#card)" stroke="${LINE}"/>`);
  const gc = showsColor(c.st) && c.st.schedule.some((r) => r.eventKey === e.key) ? gameColor(c.st, e.key) : '';
  if (gc) o.push(`<rect x="${r1(x)}" y="${r1(y + h - 4)}" width="${r1(w)}" height="4" fill="${gc}"/>`);
  const logo = e.logo ? c.img[e.logo] : '';
  if (logo) o.push(image(logo, x + 12, y + 10, w - 24, 78, 'SideLogo'));
  else o.push(`<text x="${r1(x + w / 2)}" y="${y + 58}" text-anchor="middle" font-family="${F}" font-weight="900" font-size="${fitSize(e.short, w - 20, 22, 11)}" fill="${TXT}">${esc(e.short)}</text>`);
  o.push(`<text x="${r1(x + w / 2)}" y="${y + 114}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${fitSize(e.short, w - 14, 14, 9, 0.8)}" letter-spacing="0.8" fill="${TXT}">${esc(e.short)}</text>`);
  const when = firstStream(c, e) || (c.st.showEntrants && e.entrants ? `${e.entrants} ENTRANTS` : '');
  if (when) o.push(`<text x="${r1(x + w / 2)}" y="${y + 137}" text-anchor="middle" font-family="${F}" font-weight="700" font-size="13" letter-spacing="1.2" fill="${GOLD_L}">${esc(when)}</text>`);
  o.push('</g>');
}

/* ───────────── wall layout ───────────── */

function wall(o: string[], c: Ctx, mains: UpcomingEvent[], scheduleNext: boolean) {
  const LX = 60;
  const LW = 1180;
  // Up to 4 tour events as cards, two a row.
  const tours = mains.filter((e) => e.tour).slice(0, 4);
  if (mains.filter((e) => e.tour).length > 4) c.warnings.push('Only 4 tour events get a card — the rest are with the main games.');
  const rest = mains.filter((e) => !tours.includes(e));
  let y = 248;
  if (tours.length) {
    const tourName = (e: UpcomingEvent) =>
      e.tour === 'awt' ? 'ARC WORLD TOUR' : e.tour === 'gbvs' ? 'GBVS WORLD TOUR' : (e.tourText || '').split(' · ')[0].toUpperCase();
    const names = [...new Set(tours.map(tourName).filter(Boolean))];
    label(o, LX, y, 'TOUR EVENTS', LW, names.join(' · '));
    const cw = tours.length === 1 ? LW : (LW - 20) / 2;
    const rows = Math.ceil(tours.length / 2);
    const ch = rows > 1 ? 148 : 164;
    o.push('<g id="Tour_events">');
    tours.forEach((e, i) => tourCard(o, c, e, LX + (i % 2) * (cw + 20), 274 + Math.floor(i / 2) * (ch + 14), cw, ch));
    o.push('</g>');
    y = 274 + rows * (ch + 14) - 14 + 54;
  }
  // Side games (not team events) as logo tiles: a third section under the main games, or the
  // right column when that has more room. Text only when there are far too many for any tiles.
  const sideAll = oneTilePerGame(sortEvents(c.st.events.filter((e) => e.role === 'side' && e.scope !== 'other' && !e.teams)));
  const bottom = 990;
  const layouts: Array<[number, number]> = [
    [4, 150],
    [5, 140],
    [6, 128],
    [6, 108],
    [7, 100],
    [8, 92],
  ];
  const sideLayouts: Array<[number, number]> = [...layouts, [9, 82], [10, 74]];
  const gx = 14;
  const gy = 12;
  const SEC = 54 + 24; // gap + label above the side tiles
  const height = (n: number, cc: number, hh: number) => {
    const rows = Math.ceil(n / cc);
    return rows ? rows * hh + (rows - 1) * gy : 0;
  };
  const top = y + 24;
  const mainOnly = layouts.find(([cc, hh]) => top + height(rest.length, cc, hh) <= bottom) || layouts[layouts.length - 1];
  // Bottom-left plan: the pair of sizes that keeps the side tiles biggest.
  let best: { cols: number; th: number; sCols: number; sTh: number } | null = null;
  if (sideAll.length) {
    for (const [cc, hh] of layouts) {
      for (const [sc, sh] of sideLayouts) {
        if (sc < cc || sh > hh) continue;
        if (top + height(rest.length, cc, hh) + SEC + height(sideAll.length, sc, sh) > bottom) continue;
        if (!best || sh > best.sTh || (sh === best.sTh && hh > best.th)) best = { cols: cc, th: hh, sCols: sc, sTh: sh };
      }
    }
  }
  // Right-column plan: under registration and the team list, above the stream note.
  let rightH = 0;
  if (sideAll.length) {
    const scratch: string[] = [];
    let ry = 248;
    const reg = c.st.registration;
    if (reg.show && (registrationText(c) || reg.lines.some(Boolean))) ry += 26 + (tours.length ? 164 : 150) + 56;
    const teams = teamItems(c);
    if (teams.length) ry = chips(scratch, teams, 1280, ry + 24, 580) + 56;
    const avail = 896 - (ry + 24);
    for (const cc of [2, 3, 4]) {
      const rows = Math.ceil(sideAll.length / cc);
      const hh = Math.min(150, (avail - (rows - 1) * gy) / rows);
      if ((580 - (cc - 1) * gx) / cc >= 125 && hh > rightH) rightH = Math.floor(hh);
    }
  }
  let [cols, th] = mainOnly;
  let sCols = cols;
  let sTh = th;
  let sideShown: UpcomingEvent[] = [];
  // The bottom section when its tiles can be a decent size; the right column only when it's much better.
  if (sideAll.length && rightH >= 80 && (best?.sTh || 0) < 100 && rightH > (best?.sTh || 0)) {
    c.rightTiles = sideAll;
  } else if (best && best.sTh >= 74) {
    ({ cols, th, sCols, sTh } = best);
    sideShown = sideAll;
  } else if (sideAll.length) {
    // Far too many: as many as fit at the smallest size; only the rest become text on the right.
    [sCols, sTh] = sideLayouts[sideLayouts.length - 1];
    const left = bottom - (top + height(rest.length, cols, th)) - SEC;
    const rows = left > sTh ? Math.floor((left + gy) / (sTh + gy)) : 0;
    sideShown = sideAll.slice(0, rows * sCols);
    if (sideShown.length < sideAll.length) c.warnings.push(`${sideAll.length - sideShown.length} side games didn’t fit as logos, so they’re listed as text on the right.`);
  }
  label(o, LX, y, (c.st.mainTitle || 'MAIN GAMES').toUpperCase(), LW, wallRight(c));
  const tw = (LW - (cols - 1) * gx) / cols;
  const maxTiles = cols * Math.max(1, Math.floor((bottom - top + gy) / (th + gy)));
  if (rest.length > maxTiles) c.warnings.push(`Only ${maxTiles} games fit on the wall — ${rest.length - maxTiles} left off. Set a few to Side or Hidden.`);
  o.push('<g id="Anime_events">');
  rest.slice(0, maxTiles).forEach((e, i) => wallTile(o, c, e, LX + (i % cols) * (tw + gx), top + Math.floor(i / cols) * (th + gy), tw, th));
  o.push('</g>');
  if (sideShown.length) {
    const sy = top + height(Math.min(rest.length, maxTiles), cols, th) + 54;
    const stw = (LW - (sCols - 1) * gx) / sCols;
    label(o, LX, sy, (c.st.sideTitle || 'SIDE GAMES').toUpperCase(), LW);
    o.push('<g id="Side_games">');
    sideShown.forEach((e, i) => wallTile(o, c, e, LX + (i % sCols) * (stw + gx), sy + 24 + Math.floor(i / sCols) * (sTh + gy), stw, sTh));
    o.push('</g>');
  }
  c.tiled = new Set([...sideShown, ...(c.rightTiles || [])].map((e) => e.key));
  infoStack(o, c, 1280, 580, scheduleNext, tours.length > 0);
}

function wallRight(c: Ctx): string {
  const any = c.st.showEntrants && c.st.events.some((e) => e.role === 'main' && e.entrants > 0);
  if (!any || !c.st.entrantsAsOf) return '';
  return `ENTRANTS AS OF ${new Date(c.st.entrantsAsOf * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase()}`;
}

function tourCard(o: string[], c: Ctx, e: UpcomingEvent, x: number, y: number, w: number, h: number) {
  o.push(`<g id="Tour_${e.key}"><rect x="${r1(x)}" y="${y}" width="${r1(w)}" height="${h}" fill="url(#card)" stroke="${LINE}"/>`);
  o.push(`<rect x="${r1(x)}" y="${y}" width="5" height="${h}" fill="url(#gold)"/>`);
  o.push(`<rect x="${r1(x + 5)}" y="${y}" width="200" height="${h}" fill="${BG}" fill-opacity="0.6"/>`);
  const logo = e.logo ? c.img[e.logo] : '';
  if (logo) o.push(image(logo, x + 20, y + 22, 170, h - 44, 'GameLogo'));
  else o.push(`<text x="${r1(x + 105)}" y="${y + h / 2 + 8}" text-anchor="middle" font-family="${F}" font-weight="900" font-size="${fitSize(e.short, 180, 26, 12)}" fill="${TXT}">${esc(e.short)}</text>`);
  const tx = x + 226;
  const textW = w - 226 - 18;
  const ns = fitSize(e.label, textW, 22, 14, 0.5);
  o.push(`<text x="${r1(tx)}" y="${y + 42}" font-family="${F}" font-weight="800" font-size="${ns}" letter-spacing="0.5" fill="${TXT}">${esc(e.label)}</text>`);
  const tl = tourLogo(c, e);
  let px = tx;
  if (tl) {
    const lw = e.tour === 'awt' ? 44 : 78;
    o.push(image(tl, tx, y + 56, lw, 40, 'TourLogo'));
    px = tx + lw + 10;
  }
  pill(o, px, y + 62, e.tourText || 'TOUR EVENT', 'line', 14, textW - (px - tx));
  const stake = e.stake || e.tag;
  if (stake) {
    // Two lines when it's long.
    const one = fitSize(stake, textW, 15, 15, 1.2) >= 15 && textWidth(stake, 15, 1.2) <= textW;
    if (one) o.push(`<text x="${r1(tx)}" y="${y + 130}" font-family="${F}" font-weight="800" font-size="15" letter-spacing="1.2" fill="${GOLD_L}">${esc(stake)}</text>`);
    else {
      const [a, b] = splitTwo(stake);
      const s = Math.min(fitSize(a, textW, 15, 10, 1.2), fitSize(b, textW, 15, 10, 1.2));
      o.push(`<text x="${r1(tx)}" y="${y + 124}" font-family="${F}" font-weight="800" font-size="${s}" letter-spacing="1.2" fill="${GOLD_L}">${esc(a)}</text>`);
      o.push(`<text x="${r1(tx)}" y="${y + 146}" font-family="${F}" font-weight="800" font-size="${s}" letter-spacing="1.2" fill="${GOLD_L}">${esc(b)}</text>`);
    }
  } else {
    const ft = finalsTime(c, e);
    const d = [c.st.showEntrants && e.entrants ? `${e.entrants} ENTRANTS` : '', ft ? `${finalsName(c, e)} ${ft}` : ''].filter(Boolean).join('  ·  ');
    if (d) o.push(`<text x="${r1(tx)}" y="${y + 130}" font-family="${F}" font-weight="700" font-size="16" letter-spacing="1.5" fill="${MUTED}">${esc(d)}</text>`);
  }
  o.push('</g>');
}

function splitTwo(s: string): [string, string] {
  const parts = s.split(' · ');
  if (parts.length === 2) return [parts[0], parts[1]];
  const ws = s.split(' ');
  let best = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < ws.length; i++) {
    const d = Math.abs(ws.slice(0, i).join(' ').length - ws.slice(i).join(' ').length);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return [ws.slice(0, best).join(' '), ws.slice(best).join(' ')];
}

/** One tile per game: a game with two side brackets shows once (its biggest). */
function oneTilePerGame(list: UpcomingEvent[]): UpcomingEvent[] {
  const out: UpcomingEvent[] = [];
  for (const e of list) {
    const key = (x: UpcomingEvent) => (x.logo || x.gameName || x.short).toLowerCase();
    const at = out.findIndex((x) => key(x) === key(e));
    if (at < 0) out.push(e);
    else if ((e.entrants || 0) > (out[at].entrants || 0)) out[at] = e;
  }
  return out;
}

function wallTile(o: string[], c: Ctx, e: UpcomingEvent, x: number, y: number, w: number, h: number) {
  o.push(`<g id="Game_${e.key}"><rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${h}" fill="url(#card)" stroke="${LINE}"/>`);
  const tag = e.tag || (e.tour ? e.tourText : '');
  const topPad = tag ? 28 : 14;
  const labelH = 36;
  const logo = e.logo ? c.img[e.logo] : '';
  if (logo) o.push(image(logo, x + 18, y + topPad, w - 36, h - labelH - topPad - 4, 'GameLogo'));
  else o.push(`<text x="${r1(x + w / 2)}" y="${r1(y + (h - labelH) / 2 + 12)}" text-anchor="middle" font-family="${F}" font-weight="900" font-size="${fitSize(e.short, w - 24, Math.min(30, (h - labelH) * 0.45), 7)}" fill="${TXT}">${esc(e.short)}</text>`);
  const sub = finalsTime(c, e) ? `${finalsName(c, e)} ${finalsTime(c, e)}` : c.st.showEntrants && e.entrants ? `${e.entrants} ENTRANTS` : '';
  // The full name when it fits, else the short one (so nothing spills out of a small tile).
  const name = textWidth(e.label, 8.5, 1) <= w - 16 ? e.label : e.short;
  const ls = fitSize(name, w - 16, 13, 7, 1);
  o.push(`<text x="${r1(x + w / 2)}" y="${r1(y + h - (sub ? 26 : 14))}" text-anchor="middle" font-family="${F}" font-weight="700" font-size="${ls}" letter-spacing="1" fill="${MUTED}">${esc(name)}</text>`);
  if (sub) o.push(`<text x="${r1(x + w / 2)}" y="${r1(y + h - 9)}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${fitSize(sub, w - 16, 12, 8.5, 1)}" letter-spacing="1" fill="${GOLD_L}">${esc(sub)}</text>`);
  if (tag) {
    const s = fitSize(tag, w - 20, 11, 8, 1.2);
    const tw = textWidth(tag, s, 1.2) + 20;
    o.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${r1(tw)}" height="22" fill="url(#gold)"/><text x="${r1(x + 10)}" y="${r1(y + 15.5)}" font-family="${F}" font-weight="800" font-size="${s}" letter-spacing="1.2" fill="${NAVY}">${esc(tag)}</text>`);
  }
  o.push('</g>');
}

/* ───────────── right-hand info ───────────── */

/** Only main, side and hidden: an old "team" or "community" game is a side game. */
function sideRoles(events: UpcomingEvent[]): UpcomingEvent[] {
  return events.map((e) => (e.role === 'main' || e.role === 'side' || e.role === 'hidden' ? e : { ...e, role: 'side' }));
}

const sideGames = (c: Ctx) => {
  // Not the ones shown as tiles, nor a second bracket of a game that has a tile.
  const gk = (e: UpcomingEvent) => (e.logo || e.gameName || e.short).toLowerCase();
  const tiledGames = new Set(c.st.events.filter((e) => c.tiled?.has(e.key)).map(gk));
  return sortEvents(c.st.events.filter((e) => e.role === 'side' && e.scope !== 'other' && !c.tiled?.has(e.key) && !(!e.teams && tiledGames.has(gk(e)))));
};

/** Side games that are team events (not already shown as tiles): the team list. */
function teamItems(c: Ctx): string[] {
  return sideGames(c).filter((e) => e.teams).map((e) => e.short);
}

/** Every other side game (not already shown as tiles), plus the ones you typed: the side list. */
function communityItems(c: Ctx): string[] {
  const fromEvents = sideGames(c).filter((e) => !e.teams).map((e) => e.short);
  const extra = (c.st.communityExtra || '')
    .split(/[,\n]/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return [...new Set([...fromEvents, ...extra])];
}

/** Outlined chips that wrap; returns the y under the last row. */
function chips(o: string[], items: string[], x: number, y: number, w: number): number {
  const H = 34;
  const G = 10;
  let cx = x;
  let cy = y;
  for (const t of items) {
    const s = fitSize(t, w - 28, 15, 10, 1.5);
    const cw = Math.min(w, textWidth(t, s, 1.5) + 34);
    if (cx > x && cx + cw > x + w) {
      cx = x;
      cy += H + G;
    }
    o.push(`<rect x="${r1(cx)}" y="${r1(cy)}" width="${r1(cw)}" height="${H}" fill="url(#card)" stroke="${LINE}"/><text x="${r1(cx + cw / 2)}" y="${r1(cy + H / 2 + s * 0.36)}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${s}" letter-spacing="1.5" fill="${TXT}">${esc(t)}</text>`);
    cx += cw + G;
  }
  return cy + H;
}

function registrationText(c: Ctx): string {
  const r = c.st.registration;
  if (r.closesText) return r.closesText.toUpperCase();
  if (!r.closesAt) return '';
  const ms = r.closesAt * 1000;
  const p = partsIn(c.st.timezone || 'UTC', ms);
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const hh = p.h % 12 || 12;
  const t = `${hh}${p.mi ? `:${String(p.mi).padStart(2, '0')}` : ''} ${p.h < 12 ? 'AM' : 'PM'}`;
  return `${months[p.m - 1]} ${p.d}, ${p.y} · ${t} ${c.localAbbr}`;
}

function infoStack(o: string[], c: Ctx, x: number, w: number, scheduleNext: boolean, alignWithCards = false) {
  const { st } = c;
  let y = 248;
  o.push('<g id="Info">');
  const reg = st.registration;
  if (reg.show && (registrationText(c) || reg.lines.some(Boolean))) {
    label(o, x, y, 'REGISTRATION', w);
    const bh = alignWithCards ? 164 : 150;
    o.push(`<rect x="${x}" y="${y + 26}" width="${w}" height="${bh}" fill="url(#card)" stroke="${LINE}"/>`);
    const when = registrationText(c);
    let ly = y + 26;
    if (when) {
      const [date, ...rest] = when.split(' · ');
      o.push(`<text x="${x + 24}" y="${ly + 36}" font-family="${F}" font-weight="700" font-size="14" letter-spacing="2.5" fill="${MUTED}">REGISTRATION CLOSES</text>`);
      const ds = fitSize(date + (rest.length ? ' · ' + rest.join(' · ') : ''), w - 48, 32, 18);
      o.push(`<text x="${x + 24}" y="${ly + 76}" font-family="${F}" font-weight="900" font-size="${ds}" fill="${TXT}">${esc(date)}${rest.length ? `<tspan font-size="${Math.round(ds * 0.62)}" font-weight="800" fill="${GOLD_L}"> · ${esc(rest.join(' · '))}</tspan>` : ''}</text>`);
      if (reg.lines.some(Boolean)) o.push(`<rect x="${x + 24}" y="${ly + 94}" width="${w - 48}" height="1" fill="${LINE}"/>`);
      ly += 94;
    }
    reg.lines.filter(Boolean).slice(0, 2).forEach((line, i) => {
      o.push(`<text x="${x + 24}" y="${ly + 30 + i * 24}" font-family="${F}" font-weight="700" font-size="${fitSize(line, w - 48, 15, 10, 1)}" letter-spacing="1" fill="${TXT}">${esc(line.toUpperCase())}</text>`);
    });
    y += 26 + bh + 56;
  }
  // Side games: team events, then every other side game (and any you typed).
  const teams = teamItems(c);
  if (teams.length) {
    label(o, x, y, st.teamTitle || 'TEAM EVENTS', w);
    y = chips(o, teams, x, y + 24, w) + 56;
  }
  // Side games as logo tiles here, when the wall had more room on this side.
  if (c.rightTiles?.length) {
    const n = c.rightTiles.length;
    const avail = 896 - (y + 24);
    let cc = 2;
    let hh = 0;
    for (const k of [2, 3, 4]) {
      const rows = Math.ceil(n / k);
      const h0 = Math.min(150, (avail - (rows - 1) * 12) / rows);
      if ((w - (k - 1) * 14) / k >= 125 && h0 > hh) [cc, hh] = [k, Math.floor(h0)];
    }
    const tw = (w - (cc - 1) * 14) / cc;
    label(o, x, y, (st.sideTitle || 'SIDE GAMES').toUpperCase(), w);
    o.push('<g id="Side_games">');
    c.rightTiles.forEach((e, i) => wallTile(o, c, e, x + (i % cc) * (tw + 14), y + 24 + Math.floor(i / cc) * (hh + 12), tw, hh));
    o.push('</g>');
    y += 24 + Math.ceil(n / cc) * (hh + 12) - 12 + 40;
  }
  const community = communityItems(c);
  if (community.length) {
    label(o, x, y, st.communityTitle || (c.tiled?.size ? 'MORE SIDE GAMES' : 'SIDE GAMES'), w);
    y = chips(o, community, x, y + 24, w);
    if (st.communityNote) {
      o.push(`<text x="${x}" y="${y + 26}" font-family="${F}" font-weight="600" font-size="13" letter-spacing="1" fill="${MUTED}">${esc(st.communityNote.toUpperCase())}</text>`);
      y += 26;
    }
    y += 40;
  }
  if (y > 905) c.warnings.push('The side game lists run into the stream note — shorten the headings or hide a few side games.');
  // Stream note at the bottom.
  const zonesText = c.zones.map((z) => z.abbr((st.startAt || 0) * 1000)).join(' · ');
  const by = Math.max(y, 912);
  if (by + 78 <= 1000) {
    const head = scheduleNext ? 'FULL STREAM SCHEDULE · NEXT IMAGE' : st.schedule.length ? 'STREAM SCHEDULE' : 'STREAM SCHEDULE · COMING SOON';
    const sub = `${st.channels.length ? `${st.channels.length} STREAM${st.channels.length === 1 ? '' : 'S'} · ` : ''}TIMES IN ${zonesText}`;
    o.push(
      `<g id="Stream_note"><rect x="${x}" y="${by}" width="${w}" height="78" fill="none" stroke="${GOLD}" stroke-opacity="0.7" stroke-dasharray="6 5"/>` +
        `<text x="${x + 22}" y="${by + 33}" font-family="${F}" font-weight="800" font-size="${fitSize(head, w - 44, 17, 11, 2)}" letter-spacing="2" fill="${GOLD_L}">${head}</text>` +
        `<text x="${x + 22}" y="${by + 59}" font-family="${F}" font-weight="600" font-size="${fitSize(sub, w - 44, 14, 9, 1)}" letter-spacing="1" fill="${MUTED}">${esc(sub)}</text></g>`
    );
  } else if (y > 1000) {
    c.warnings.push('The right column is too full — shorten the team or community lists.');
  }
  o.push('</g>');
}

/* ───────────── stream schedule ───────────── */

function scheduleLines(st: UpcomingState): Line[] {
  const order = new Map(st.channels.map((ch, i) => [ch.key, i]));
  const rows = st.schedule
    .filter((r) => r.day && r.start && (r.eventKey || r.title))
    .sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start) || (order.get(a.channel) ?? 99) - (order.get(b.channel) ?? 99));
  const out: Line[] = [];
  let day = '';
  for (const row of rows) {
    if (row.day !== day) {
      day = row.day;
      out.push({ kind: 'day', day });
    }
    out.push({ kind: 'row', day, row });
  }
  return out;
}

function splitLines(lines: Line[], per: number): Line[][] {
  const pages: Line[][] = [];
  let cur: Line[] = [];
  for (const l of lines) {
    if (cur.length >= per || (l.kind === 'day' && cur.length >= per - 1)) {
      pages.push(cur);
      cur = [];
    }
    if (!cur.length && l.kind === 'row') cur.push({ kind: 'day', day: l.day });
    cur.push(l);
  }
  if (cur.length) pages.push(cur);
  return pages;
}

function scheduleRight(c: Ctx): string {
  const top8 = c.st.schedule.some((r) => isFinal((r.phase || '').toUpperCase()));
  const marker = c.st.schedule.some((r) => r.day && r.start && c.zones.slice(1).some((z) => formatSpan(r.day, r.start, r.end, c.st.timezone || 'UTC', z).marker));
  return [
    top8 ? `<tspan fill="${TOP_GOLD}" font-weight="800">${cutsLabel(c.st).replace(' / FULL BRACKET', '')}</tspan>` : '',
    marker ? `<tspan fill="${NEXT_DAY}" font-weight="800">+1</tspan> NEXT DAY` : '',
    c.st.scheduleNote ? esc(c.st.scheduleNote.toUpperCase()) : '',
  ]
    .filter(Boolean)
    .join('   ·   ');
}

function schedule(o: string[], c: Ctx, lines: Line[], x: number, y: number, w: number, legendY: number) {
  const { st } = c;
  const venue = st.timezone || 'UTC';
  const hasCh = st.channels.length > 0;
  const chW = hasCh ? 112 : 0;
  const zones = c.zones;
  const colW = w >= 1500 ? 200 : zones.length >= 5 ? 128 : 140;
  const zonesX = x + w - zones.length * colW;
  const evX = x + chW + (hasCh ? 10 : 4);
  const evW = zonesX - evX - 16;
  // Rows shrink a little when there are many, so a page holds up to 16 lines.
  const room = legendY - 24 - (y + 58);
  const RH = lines.length * 42 <= room ? 42 : Math.max(34, Math.floor(room / Math.max(1, lines.length)));
  const textY = Math.round(RH * 0.667);
  const refMs = (st.startAt || 0) * 1000;
  o.push('<g id="Schedule">');
  // Venue column band.
  const tableH = 58 + lines.length * RH;
  // The time columns in the time colour, the venue's strongest.
  o.push(`<rect x="${zonesX}" y="${y}" width="${zones.length * colW}" height="${tableH}" fill="${TIME}" fill-opacity="0.07"/>`);
  o.push(`<rect x="${zonesX}" y="${y}" width="${colW}" height="${tableH}" fill="${TIME}" fill-opacity="0.12"/>`);
  if (hasCh) o.push(`<text x="${x + 4}" y="${y + 30}" font-family="${F}" font-weight="700" font-size="14" letter-spacing="2" fill="${MUTED}">STREAM</text>`);
  o.push(`<text x="${evX}" y="${y + 30}" font-family="${F}" font-weight="700" font-size="14" letter-spacing="2" fill="${MUTED}">EVENT</text>`);
  zones.forEach((z, i) => {
    const cx = zonesX + i * colW + colW / 2;
    const flags = i === 0 ? (c.sx.venueFlag ? [c.sx.venueFlag] : []) : z.flags.map((f) => c.sx.flags[f]).filter(Boolean);
    const fw = 22;
    const total = flags.length * (fw + 4) - 4;
    flags.forEach((f, k) => o.push(image(f, cx - total / 2 + k * (fw + 4), y + 2, fw, fw)));
    const name = i === 0 ? `${(st.city || 'LOCAL').toUpperCase()} ${c.localAbbr}` : z.label === z.abbr(refMs) ? z.label : `${z.label} ${z.abbr(refMs)}`;
    o.push(`<text x="${r1(cx)}" y="${y + 44}" text-anchor="middle" font-family="${F}" font-weight="700" font-size="${fitSize(name, colW - 8, 13, 9, 1.5)}" letter-spacing="1.5" fill="${i === 0 ? TXT : MUTED}">${esc(name)}</text>`);
  });
  let ly = y + 58;
  for (const l of lines) {
    if (l.kind === 'day') {
      o.push(`<text x="${x + 4}" y="${ly + textY - 1}" font-family="${F}" font-weight="800" font-size="17" letter-spacing="3" fill="${GOLD}">${esc(dayTitle(l.day))}</text>`);
      o.push(`<rect x="${x}" y="${ly + RH - 4}" width="${w}" height="1" fill="${LINE}"/>`);
      ly += RH;
      continue;
    }
    const r = l.row as UpcomingStream;
    const ev = st.events.find((e) => e.key === r.eventKey);
    const game = (ev?.short || r.title || '').toUpperCase();
    const phase = (r.phase || '').toUpperCase();
    const final = isFinal(phase);
    o.push(`<rect x="${x}" y="${ly + 3}" width="${w}" height="${RH - 6}" fill="${final ? GOLD : '#ffffff'}" fill-opacity="${final ? 0.16 : 0.025}"/>`);
    if (final) o.push(`<rect x="${x}" y="${ly + 3}" width="4" height="${RH - 6}" fill="url(#gold)"/>`);
    if (hasCh) {
      const ch = st.channels.find((cc) => cc.key === r.channel);
      if (ch) {
        const s = chipStyle(ch.url);
        o.push(
          `<rect x="${x + 4}" y="${ly + (RH - 23) / 2}" width="${chW - 22}" height="23" rx="3" fill="${s.fill}" stroke="${s.stroke}" stroke-opacity="0.8"/>` +
            `<text x="${x + 4 + (chW - 22) / 2}" y="${ly + (RH - 23) / 2 + 16.5}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${fitSize(ch.label, chW - 30, 13, 8, 1.5)}" letter-spacing="1.5" fill="${s.text}">${esc(ch.label)}</text>`
        );
      }
    }
    const k = Math.min(1, evW / Math.max(1, textWidth(game, 19) + 10 + textWidth(phase, 15, 1)));
    const gs = Math.max(11, 19 * k);
    const ps = Math.max(9, 15 * k);
    o.push(
      `<text x="${evX}" y="${ly + textY}" font-family="${F}" font-weight="800" font-size="${r1(gs)}" fill="${TXT}">${esc(game)}` +
        (phase ? `<tspan dx="10" font-weight="700" font-size="${r1(ps)}" letter-spacing="1" fill="${final ? GOLD_L : MUTED}">${esc(phase)}</tspan>` : '') +
        '</text>'
    );
    zones.forEach((z, i) => {
      const cx = zonesX + i * colW + colW / 2;
      const span = formatSpan(r.day, r.start, r.end, venue, z);
      const fs = fitSize(span.text, colW - (span.marker ? 26 : 10), 17, 11);
      o.push(
        `<text x="${r1(cx)}" y="${ly + textY}" text-anchor="middle" font-family="${F}" font-weight="${i === 0 ? 800 : 600}" font-size="${fs}" fill="${TXT}">${esc(span.text)}` +
          (span.marker ? `<tspan dx="3" dy="-7" font-size="11" font-weight="800" fill="${NEXT_DAY}">${esc(span.marker)}</tspan>` : '') +
          '</text>'
      );
    });
    ly += RH;
  }
  // Channel key: chip + platform logo (from the link) + channel name.
  if (hasCh) {
    let lx = x + 4;
    let lyy = legendY;
    st.channels.forEach((ch) => {
      const s = chipStyle(ch.url);
      const cw = 62;
      const plat = platformOf(ch.url);
      const logo = plat ? c.sx.platformLogos?.[plat] || '' : '';
      const lw = logo ? 30 : plat ? textWidth(plat.toUpperCase(), 13) + 4 : 0;
      const name = channelName(ch.url);
      const nw = name ? textWidth(name, 15) + 12 : 0;
      const total = cw + (lw ? 10 + lw : 0) + nw;
      if (lx > x + 4 && lx + total > x + w) {
        lx = x + 4;
        lyy += 30;
      }
      o.push(
        `<rect x="${r1(lx)}" y="${lyy - 17}" width="${cw}" height="22" rx="3" fill="${s.fill}" stroke="${s.stroke}" stroke-opacity="0.8"/>` +
          `<text x="${r1(lx + cw / 2)}" y="${lyy - 1}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${fitSize(ch.label, cw - 8, 12, 7, 1)}" letter-spacing="1" fill="${s.text}">${esc(ch.label)}</text>`
      );
      let px = lx + cw + 10;
      if (logo) o.push(`<image id="${plat}_logo" x="${r1(px)}" y="${lyy - 19}" width="${lw}" height="26" preserveAspectRatio="xMinYMid meet" xlink:href="${logo}"/>`);
      else if (plat) o.push(`<text x="${r1(px)}" y="${lyy - 1}" font-family="${F}" font-weight="800" font-size="13" letter-spacing="1" fill="${MUTED}">${plat.toUpperCase()}</text>`);
      if (lw) px += lw + 2;
      if (name) o.push(`<text x="${r1(px + 8)}" y="${lyy}" font-family="${F}" font-weight="600" font-size="15" fill="${TXT}">${esc(name)}</text>`);
      lx += total + 28;
    });
  }
  o.push('</g>');
  if (y + tableH > legendY - 24) c.warnings.push('The schedule runs into the channel key — fewer rows would fit better.');
}

/** "twitch" / "youtube" / "kick" from a stream link. */
function platformOf(url: string): 'twitch' | 'youtube' | 'kick' | '' {
  const u = (url || '').toLowerCase();
  if (u.includes('twitch.tv')) return 'twitch';
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'youtube';
  if (u.includes('kick.com')) return 'kick';
  return '';
}

/** The channel's name from its link: "twitch.tv/HeadstomperTV" → "HeadstomperTV", "youtube.com/@evo" → "@evo". */
function channelName(url: string): string {
  const parts = (url || '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/).filter(Boolean);
  if (parts.length < 2) return platformOf(url) ? '' : (url || '').replace(/^https?:\/\//i, '');
  const seg = parts[1] === 'c' || parts[1] === 'channel' || parts[1] === 'user' ? parts[2] || '' : parts[1];
  return decodeURIComponent(seg);
}

/* ───────────── stream schedule: timeline ───────────── */

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

function timelineRight(c: Ctx): string {
  const top8 = c.st.schedule.some((r) => isFinal((r.phase || '').toUpperCase()));
  return [top8 ? `<tspan fill="${TOP_GOLD}" font-weight="800">${cutsLabel(c.st).replace(' / FULL BRACKET', '')}</tspan>` : '', top8 ? `<tspan fill="#3a5fb0">■</tspan> EARLIER ROUNDS` : '', `<tspan fill="${NEXT_DAY}">■</tspan> NEXT / OTHER DAY`, c.st.scheduleNote ? esc(c.st.scheduleNote.toUpperCase()) : ''].filter(Boolean).join('   ·   ');
}

/** "3AM" / "12PM" (12-hour zones) or "17" (24-hour zones); midnight shows the weekday. */
function rulerLabel(z: ZoneInfo, utc: number, short = false): { text: string; day: boolean } {
  const p = partsIn(z.zone, utc);
  if (p.h === 0 && p.mi === 0) return { text: p.weekday.slice(0, 3), day: true };
  const mm = p.mi ? `:${String(p.mi).padStart(2, '0')}` : '';
  if (!z.h12) return { text: `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`, day: false };
  if (short) return { text: `${p.h % 12 || 12}${mm}${p.h < 12 ? 'a' : 'p'}`, day: false };
  return { text: `${p.h % 12 || 12}${mm}${p.h < 12 ? 'AM' : 'PM'}`, day: false };
}

/**
 * One timeline per day: hour strips for every time zone on top, one lane per stream
 * underneath, and each block drawn as a bar from its start to its end.
 */
function timeline(o: string[], c: Ctx, x: number, y: number, w: number, bottom: number, onlyDays?: string[]) {
  // First pass (thrown away) finds out whether every block can show its logo.
  if (!c.measuring && c.noBlockLogos === undefined) {
    const warn = c.warnings.length;
    c.measuring = true;
    c.noBlockLogos = false;
    timeline([], c, x, y, w, bottom, onlyDays);
    c.measuring = false;
    c.warnings.length = warn;
  }
  const { st } = c;
  const venue = st.timezone || 'UTC';
  const rows = st.schedule.filter((r) => r.day && r.start && (r.eventKey || r.title) && (!onlyDays || onlyDays.includes(r.day)));
  const days = [...new Set(rows.map((r) => r.day))].sort();
  if (!days.length) return;
  // Streams with nothing on them are left out; blocks with no stream share one lane.
  const used = new Set(rows.map((r) => r.channel));
  const named = st.channels.filter((ch) => used.has(ch.key));
  const channels = named.length ? [...named, ...(rows.some((r) => !st.channels.some((ch) => ch.key === r.channel)) ? [{ key: '', label: '', url: '' }] : [])] : [{ key: '', label: '', url: '' }];
  const laneOf = (r: UpcomingStream) => {
    const i = channels.findIndex((ch) => ch.key === r.channel);
    return i >= 0 ? i : channels.length - 1;
  };
  const zones = c.zones;
  // The game key: which colour is which game.
  if (showsColor(st)) {
    gameKey(o, c, x + 4, y + 14, w - 8, [...new Set(rows.map((r) => r.eventKey))]);
    y += 30;
  }
  const LABEL_W = 200;
  const tx = x + LABEL_W;
  const tw = w - LABEL_W - 6;

  // Each day's hours (first start to last end).
  const spanOf = (day: string) => {
    const list = rows.filter((r) => r.day === day);
    let a0 = Math.min(...list.map((r) => toMin(r.start)));
    let b0 = Math.max(
      ...list.map((r) => {
        const s0 = toMin(r.start);
        let e0 = r.end ? toMin(r.end) : s0 + 60;
        if (e0 <= s0) e0 += 1440;
        return e0;
      })
    );
    a0 = Math.floor(a0 / 60) * 60;
    b0 = Math.ceil(b0 / 60) * 60;
    if (b0 - a0 < 4 * 60) b0 = a0 + 4 * 60;
    return { a: a0, b: b0 };
  };
  const spans = new Map(days.map((d) => [d, spanOf(d)]));
  // "Same hour width" keeps one hour equally wide on every day (the longest day fills the panel).
  const maxHours = Math.max(...[...spans.values()].map((sp) => (sp.b - sp.a) / 60));
  const stretch = st.timelineFill === 'stretch';
  // Only the streams that have something on that day get a lane.
  const lanesFor = (day: string) => {
    const dayRows = rows.filter((r) => r.day === day);
    const list = channels.filter((ch) => dayRows.some((r) => laneOf(r) === channels.indexOf(ch)));
    return list.length ? list : [channels[0]];
  };
  const laneCount = days.reduce((n, d) => n + lanesFor(d).length, 0);

  // Sizes: shrink rulers and lanes until every day fits.
  const DAY_H = 34;
  const GAP = 22;
  let RUL = 30;
  let LANE = 100;
  const need = () => days.length * (DAY_H + zones.length * RUL + 6) + laneCount * LANE + (days.length - 1) * GAP;
  while (need() > bottom - y && (LANE > 60 || RUL > 24)) {
    if (LANE > 60) LANE -= 2;
    if (RUL > 24 && LANE < 80) RUL -= 1;
  }
  while (need() > bottom - y && LANE > 40) LANE -= 2;
  while (need() > bottom - y && RUL > 18) RUL -= 1;
  if (need() > bottom - y) c.warnings.push('The stream timeline is too tall for this space — fewer days or streams would fit better.');

  o.push('<g id="Schedule_timeline">');
  let cy = y;
  days.forEach((day, di) => {
    const list = rows.filter((r) => r.day === day);
    const { a, b } = spans.get(day)!;
    // Stretched: every day fills the whole panel (a short day gets wider hours).
    const px = tw / Math.max(1, stretch ? (b - a) / 60 : maxHours);
    const X = (m: number) => tx + ((m - a) / 60) * px;
    // Start times are where times are printed (and lines drawn). An end only
    // matters when something else starts then, and then it's already a start.
    const marks = [...new Set(list.map((r) => toMin(r.start)))].sort((p, q) => p - q);

    // Day heading
    o.push(`<text x="${x + 4}" y="${cy + 22}" font-family="${F}" font-weight="800" font-size="17" letter-spacing="3" fill="${GOLD}">${esc(dayTitle(day))}</text>`);
    cy += DAY_H;

    // Hour strips, venue first.
    const gridTop = cy;
    zones.forEach((z, zi) => {
      const ry = cy + zi * RUL;
      const isVenue = zi === 0;
      // Every time row has the time colour; the venue's row is the strongest.
      // Every time row the same; the venue is already first.
      o.push(`<rect x="${x}" y="${ry + 1}" width="${r1(X(b) - x + 6)}" height="${RUL - 2}" rx="3" fill="${TIME}" fill-opacity="0.1"/>`);
      const flags = isVenue ? (c.sx.venueFlag ? [c.sx.venueFlag] : []) : z.flags.map((f) => c.sx.flags[f]).filter(Boolean);
      const fh = Math.min(18, RUL - 10);
      const fw = fh * 1.375;
      flags.slice(0, 2).forEach((f, k) => o.push(image(f, x + 6 + k * (fw + 3), ry + (RUL - fh) / 2, fw, fh)));
      const name = isVenue ? `${(st.city || 'LOCAL').toUpperCase()} ${c.localAbbr}` : z.label === z.abbr((st.startAt || 0) * 1000) ? z.label : `${z.label} ${z.abbr((st.startAt || 0) * 1000)}`;
      const nx = x + 6 + Math.min(2, flags.length) * (fw + 3) + (flags.length ? 4 : 0);
      o.push(`<text x="${r1(nx)}" y="${r1(ry + RUL / 2 + 4.5)}" font-family="${F}" font-weight="700" font-size="${fitSize(name, LABEL_W - (nx - x) - 10, RUL >= 28 ? 14 : 12, 8, 1)}" letter-spacing="1" fill="${MUTED}">${esc(name)}</text>`);
      // Shade where this zone is on a different day than the venue (like "Saturday in blue").
      const base = zonedToUtc(day, '00:00', venue);
      const dateAt = (m: number) => partsIn(z.zone, base + m * 60000).date;
      if (!isVenue) {
        let segStart: number | null = null;
        for (let m = a; m <= b; m += 15) {
          const other = dateAt(Math.min(m, b - 1)) !== day;
          if (other && segStart === null) segStart = m;
          if ((!other || m >= b) && segStart !== null) {
            const end = other ? b : m;
            o.push(`<rect x="${r1(X(segStart))}" y="${ry + 1}" width="${r1(X(end) - X(segStart))}" height="${RUL - 2}" fill="${NEXT_DAY}" fill-opacity="0.2"/>`);
            segStart = null;
          }
        }
      }
      // Start times only, left-aligned on their line. Close starts (17:30, 18:00)
      // get a smaller size to fit the room before the next one.
      const base0 = Math.min(15, RUL - 10);
      marks.forEach((m, mi) => {
        const lx = X(m);
        const room = (mi < marks.length - 1 ? X(marks[mi + 1]) : X(b)) - lx - 8;
        const lab = rulerLabel(z, base + m * 60000, false);
        const t = lab.day ? (z.h12 ? '12AM' : '00:00') : lab.text;
        const size = Math.min(base0, Math.floor((base0 * room) / Math.max(1, textWidth(t, base0))));
        if (size < 9) return; // two starts a few minutes apart: the first label covers it
        o.push(
          `<text x="${r1(lx + 5)}" y="${r1(ry + RUL / 2 + 4.5)}" font-family="${F}" font-weight="700" font-size="${size}" fill="${!isVenue && dateAt(Math.min(m, b - 1)) !== day ? '#ffd3e6' : '#e8f8fb'}">${esc(t)}</text>`
        );
      });
    });
    cy += zones.length * RUL + 6;

    // Lanes
    const lanesTop = cy;
    const dayLanes = lanesFor(day);
    const lanesH = dayLanes.length * LANE;
    // Hour grid lines through the lanes.
    for (let m = a; m <= b; m += 60) o.push(`<rect x="${r1(X(m))}" y="${lanesTop}" width="1" height="${lanesH}" fill="#ffffff" fill-opacity="0.035"/>`);
    for (const m of marks) o.push(`<rect x="${r1(X(m))}" y="${gridTop}" width="1" height="${lanesTop + lanesH - gridTop}" fill="#ffffff" fill-opacity="0.16"/>`);
    dayLanes.forEach((ch, li) => {
      const ly = lanesTop + li * LANE;
      const laneIndex = channels.indexOf(ch);
      o.push(`<rect x="${x}" y="${ly + 3}" width="${r1(X(b) - x + 6)}" height="${LANE - 6}" rx="4" fill="#ffffff" fill-opacity="0.025"/>`);
      if (ch.key) {
        const s = chipStyle(ch.url);
        const plat = platformOf(ch.url);
        const logo = plat ? c.sx.platformLogos?.[plat] || '' : '';
        const chipY = ly + LANE / 2 - (LANE >= 52 ? 20 : 11);
        o.push(
          `<rect x="${x + 6}" y="${r1(chipY)}" width="70" height="22" rx="3" fill="${s.fill}" stroke="${s.stroke}" stroke-opacity="0.8"/>` +
            `<text x="${x + 41}" y="${r1(chipY + 15.5)}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${fitSize(ch.label, 62, 12, 7, 1)}" letter-spacing="1" fill="${s.text}">${esc(ch.label)}</text>`
        );
        if (logo) o.push(`<image x="${x + 82}" y="${r1(chipY - 1)}" width="24" height="24" preserveAspectRatio="xMidYMid meet" xlink:href="${logo}"/>`);
        const nm = channelName(ch.url);
        if (nm && LANE >= 52) o.push(`<text x="${x + 6}" y="${r1(chipY + 40)}" font-family="${F}" font-weight="600" font-size="${fitSize(nm, LABEL_W - 16, 13, 9)}" fill="${MUTED}">${esc(nm)}</text>`);
      }
      // Blocks in this lane; overlapping ones share the lane height.
      const mine = list.filter((r) => laneOf(r) === laneIndex).sort((p, q) => toMin(p.start) - toMin(q.start));
      const tracks: number[] = [];
      const placed = mine.map((r) => {
        const s0 = toMin(r.start);
        let e0 = r.end ? toMin(r.end) : s0 + 60;
        if (e0 <= s0) e0 += 1440;
        let t = tracks.findIndex((end) => end <= s0);
        if (t < 0) {
          t = tracks.length;
          tracks.push(e0);
        } else tracks[t] = e0;
        return { r, s0, e0, t };
      });
      const nT = Math.max(1, tracks.length);
      const bh = (LANE - 10) / nT;
      for (const { r, s0, e0, t } of placed) {
        const ev = st.events.find((e) => e.key === r.eventKey);
        const game = (ev?.short || r.title || '').toUpperCase();
        const phase = (r.phase || '').toUpperCase();
        const final = isFinal(phase);
        const bx = X(s0) + 2;
        const bw = Math.max(8, X(e0) - X(s0) - 4);
        const by = ly + 5 + t * bh;
        const h = bh - 2;
        // Every block navy (or, "Filled", in the game's colour); a Top 8 shows in its gold phase text.
        const fillMode = gameMark(st) === 'fill';
        const fc = fillMode ? gameColor(st, r.eventKey) : '';
        o.push(
          fc
            ? `<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(h)}" rx="5" fill="${deepen(fc)}" stroke="${fc}" stroke-opacity="${final ? 1 : 0.7}" stroke-width="${final ? 2 : 1}"/>`
            : `<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(h)}" rx="5" fill="${final ? '#163a8c' : '#0f2f78'}" stroke="${final ? GOLD : '#3a5fb0'}" stroke-opacity="${final ? 0.55 : 0.6}"/>`
        );
        // Top 8: the featured character in black and white, faded in from the right.
        // Top 8 blocks, and pools that run into a Top cut on the same stream ("POOLS → TOP 6").
        const bwArt = final || reachesTop(phase) ? artFor(c, r.eventKey || '', final) : undefined;
        // Narrow blocks get a bigger share of their width, so even a short Top 6 shows the character.
        const aw = Math.min(bw * (bw < 160 ? 0.7 : 0.55), h * 2.4);
        if (bwArt?.url && aw >= 40 && !c.measuring) {
          const id = `ta${++c.uid}`;
          const ax = bx + bw - aw;
          const fill = fc ? deepen(fc) : '#163a8c';
          o.push(
            `<defs><clipPath id="${id}"><rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(h)}" rx="5"/></clipPath>` +
              `<linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${fill}" stop-opacity="1"/><stop offset="0.6" stop-color="${fill}" stop-opacity="0"/></linearGradient></defs>` +
              `<g clip-path="url(#${id})">${boxArt(c, bwArt, ax, by, aw, h, 0.7)}` +
              `<rect x="${r1(ax - 1)}" y="${r1(by)}" width="${r1(aw + 1)}" height="${r1(h)}" fill="url(#${id}g)"/></g>` +
              `<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(h)}" rx="5" fill="none" stroke="${fc || GOLD}" stroke-opacity="${fc ? 1 : 0.55}" stroke-width="${fc ? 2 : 1}"/>`
          );
        }
        // The game's colour as a bar down the left edge.
        const gc = showsColor(st) && !fillMode ? gameColor(st, r.eventKey) : '';
        if (gc) o.push(`<path d="M${r1(bx + 5)} ${r1(by)}H${r1(bx + 7)}V${r1(by + h)}H${r1(bx + 5)}A5 5 0 0 1 ${r1(bx)} ${r1(by + h - 5)}V${r1(by + 5)}A5 5 0 0 1 ${r1(bx + 5)} ${r1(by)}Z" fill="${gc}"/>`);
        // Game logo on the left of every block: as big as the block allows after the text gets
        // what it needs to stay readable; left off only when even a small logo won't fit.
        // No logos on schedule blocks: too many are too small for one (the colour tells games apart).
        const logo = '';
        const pad = gc ? 14 : 8;
        const needText = Math.max(48, Math.min(textWidth(game, 13), bw * 0.55), phase ? Math.min(textWidth(phase, 9, 1), bw * 0.5) : 0);
        const room = bw - pad - 4 - 10 - needText;
        const ideal = Math.min(h * 1.7, 110);
        let lw = logo && room >= 26 ? Math.min(ideal, room, bw * 0.45) : 0;
        // A logo squeezed to a smudge, or one that makes the name shrink or cut off, isn't worth it:
        // the name gets the whole block instead.
        if (lw && (lw < ideal * 0.6 || fitSize(game, bw - pad - 4 - lw - 10, 21, 8) < Math.min(15, h * 0.3) - 0.5)) lw = 0;
        // Logos only: all blocks or none (one without a logo among ones with them looks like a
        // mistake). With colours too, the colour already ties every block to its game.
        if (gameMark(st) === 'logo') {
          if (logo && !lw && c.measuring) c.noBlockLogos = true;
          if (c.noBlockLogos) lw = 0;
        }
        if (lw) o.push(`<image x="${r1(bx + pad)}" y="${r1(by + 5)}" width="${r1(lw)}" height="${r1(h - 10)}" preserveAspectRatio="xMidYMid meet" xlink:href="${logo}"/>`);
        const inner = bw - pad - 4 - (lw ? lw + 10 : 0);
        const gs = Math.min(21, h * 0.3, fitSize(game, inner, 21, 8));
        const twoLines = h >= 38 && phase;
        const tX = bx + pad + (lw ? lw + 10 : 0);
        if (twoLines) {
          const pl = phaseLine(phase);
          o.push(`<text x="${r1(tX)}" y="${r1(by + h / 2 - 2 - (h > 60 ? 4 : 0))}" font-family="${F}" font-weight="800" font-size="${r1(gs)}" fill="${TXT}">${esc(game)}</text>`);
          o.push(`<text x="${r1(tX)}" y="${r1(by + h / 2 + (h > 60 ? 18 : 13))}" font-family="${F}" font-weight="800" font-size="${r1(Math.min(h > 60 ? 14 : 12, fitSize(pl.plain, inner, h > 60 ? 14 : 12, 7, 1)))}" letter-spacing="1" fill="${fc ? '#e6ebf5' : MUTED}">${pl.svg}</text>`);
        } else {
          const pl = phaseLine(phase);
          const txt = phase ? `${game} · ${pl.plain}` : game;
          o.push(`<text x="${r1(tX)}" y="${r1(by + h / 2 + 5)}" font-family="${F}" font-weight="800" font-size="${r1(Math.min(14, fitSize(txt, inner, 14, 7)))}" fill="${TXT}">${esc(game)}${phase ? ` · <tspan fill="${MUTED}">${pl.svg}</tspan>` : ''}</text>`);
        }
      }
    });
    cy = lanesTop + lanesH + (di < days.length - 1 ? GAP : 0);
  });
  o.push('</g>');
}

/** Colour swatches with the game's short name, in one row ("■ GGST  ■ GBVSR …"). */
function gameKey(o: string[], c: Ctx, x: number, y: number, w: number, keys: string[]) {
  const evs = c.st.events.filter((e) => keys.includes(e.key) && gameColor(c.st, e.key)).sort((a, b) => a.order - b.order);
  if (!evs.length) return;
  const names = evs.map((e) => (e.short || e.label).toUpperCase());
  let size = 13;
  const widthAt = (sz: number) => names.reduce((n, t) => n + sz * 1.55 + textWidth(t, sz, 1) + sz * 2, 0);
  while (size > 9 && widthAt(size) > w) size -= 0.5;
  let kx = x;
  o.push('<g id="Game_key">');
  evs.forEach((e, i) => {
    const sw = size * 1.05;
    o.push(
      `<rect x="${r1(kx)}" y="${r1(y - sw / 2)}" width="${r1(sw)}" height="${r1(sw)}" rx="3" fill="${gameColor(c.st, e.key)}"/>` +
        `<text x="${r1(kx + sw + 7)}" y="${r1(y + size * 0.36)}" font-family="${F}" font-weight="800" font-size="${size}" letter-spacing="1" fill="${TXT}">${esc(names[i])}</text>`
    );
    kx += size * 1.55 + textWidth(names[i], size, 1) + size * 2;
  });
  o.push('</g>');
}

/* ───────────── grid, cards, vertical ───────────── */

/**
 * The featured character for a block: black and white (default), in colour, or
 * black and white with Top 8 blocks in colour — your "Character art" setting.
 */
function artFor(c: Ctx, key: string, final: boolean): StudioArt | undefined {
  const a = c.art[key];
  if (!a) return undefined;
  const mode = c.st.artStyle ?? 'bw';
  const color = mode === 'color' || (mode === 'mixed' && final);
  return (color ? a.color : a.bw) || a.bw || a.color;
}

/** Your move / zoom for this game's art on the schedule, on top of its face (Graphics > Crops). */
export function withAdjust(art: StudioArt | undefined, e: Pick<UpcomingEvent, 'artZoom' | 'artDx' | 'artDy'>): StudioArt | undefined {
  if (!art) return art;
  const n = art.nudge || {};
  return { ...art, frames: { ...(art.frames || {}), upcoming: { dx: (n.dx || 0) + (e.artDx || 0), dy: (n.dy || 0) + (e.artDy || 0), zoom: (n.zoom || 1) * (e.artZoom || 1) } } };
}

/**
 * A featured character framed on the face inside one box, and nothing outside
 * it (the picture is bigger than the box, so it's always clipped to it).
 */
function boxArt(c: Ctx, art: StudioArt | undefined, x: number, y: number, w: number, h: number, opacity: number, rx = 0): string {
  if (!art?.url || w < 8 || h < 8) return '';
  const id = `ab${++c.uid}`;
  return (
    `<defs><clipPath id="${id}"><rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"${rx ? ` rx="${rx}"` : ''}/></clipPath></defs>` +
    `<g opacity="${opacity}">${framedArt(art, x, y, w, h, 'upcoming', id, { clamp: true })}</g>`
  );
}

const endMin = (r: UpcomingStream) => {
  const s0 = toMin(r.start);
  let e0 = r.end ? toMin(r.end) : s0 + 60;
  if (e0 <= s0) e0 += 1440;
  return e0;
};
const dayRows = (c: Ctx, days: string[]) => c.st.schedule.filter((r) => days.includes(r.day) && r.start && (r.eventKey || r.title));
function hourSpan(list: UpcomingStream[]): { a: number; b: number } {
  const a = Math.floor(Math.min(...list.map((r) => toMin(r.start))) / 60) * 60;
  let b = Math.ceil(Math.max(...list.map(endMin)) / 60) * 60;
  if (b - a < 3 * 60) b = a + 3 * 60;
  return { a, b };
}
/** A venue time ("14:00" on day) in another zone: "8AM" / "22:00", and whether it's another date there. */
function zoneTime(c: Ctx, z: ZoneInfo, day: string, m: number): { text: string; other: boolean } {
  const utc = zonedToUtc(day, '00:00', c.st.timezone || 'UTC') + m * 60000;
  const lab = rulerLabel(z, utc);
  const text = lab.day ? (z.h12 ? '12AM' : '00:00') : lab.text;
  return { text, other: partsIn(z.zone, utc).date !== day };
}
const zoneAbbr = (c: Ctx, z: ZoneInfo, i: number) => (i === 0 ? c.localAbbr : z.abbr((c.st.startAt || 0) * 1000));
/** Channel name in a colour readable on navy (lighter than the chip's own). */
function platformTint(url: string): string {
  const p = platformOf(url);
  return p === 'twitch' ? '#c9b8ff' : p === 'youtube' ? '#ff8a99' : p === 'kick' ? '#7dff57' : '#cfe0ff';
}
const channelOf = (c: Ctx, key: string) => c.st.channels.find((ch) => ch.key === key);

/**
 * The stream key: each short chip used on the page ("TNS") with its platform logo and
 * channel name ("twitch.tv/TNS"), so a viewer knows where to watch. One row, right-aligned.
 */
function streamKey(o: string[], c: Ctx, x: number, y: number, w: number, keys: Set<string>) {
  const used = c.st.channels.filter((ch) => ch.key && keys.has(ch.key));
  if (!used.length) return;
  const items = used.map((ch) => {
    const plat = platformOf(ch.url);
    const name = channelName(ch.url) || ch.url.replace(/^https?:\/\//i, '');
    const host = plat === 'twitch' ? 'twitch.tv/' : plat === 'kick' ? 'kick.com/' : plat === 'youtube' && !name.startsWith('@') ? 'youtube.com/' : '';
    return { ch, logo: plat ? c.sx.platformLogos?.[plat] || '' : '', text: `${host}${name}`.toUpperCase() };
  });
  const H = 26;
  let size = 14;
  const widthAt = (sz: number) =>
    items.reduce((n, it) => n + Math.max(46, textWidth(it.ch.label.toUpperCase(), 12, 1) + 18) + 8 + (it.logo ? 26 : 0) + textWidth(it.text, sz, 1) + 26, 0) + textWidth('STREAMS', 13, 3) + 18;
  while (size > 9 && widthAt(size) > w) size -= 0.5;
  let cx = x + w - Math.min(w, widthAt(size));
  o.push('<g id="Stream_key">');
  o.push(`<text x="${r1(cx)}" y="${r1(y + H / 2 + 5)}" font-family="${F}" font-weight="800" font-size="13" letter-spacing="3" fill="${GOLD}">STREAMS</text>`);
  cx += textWidth('STREAMS', 13, 3) + 18;
  for (const it of items) {
    const st = chipStyle(it.ch.url);
    const lab = it.ch.label.toUpperCase();
    const cw = Math.max(46, textWidth(lab, 12, 1) + 18);
    o.push(
      `<rect x="${r1(cx)}" y="${r1(y)}" width="${r1(cw)}" height="${H}" rx="4" fill="${st.fill}" stroke="${st.stroke}" stroke-opacity="0.8"/>` +
        `<text x="${r1(cx + cw / 2)}" y="${r1(y + H / 2 + 4.5)}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="12" letter-spacing="1" fill="${st.text}">${esc(lab)}</text>`
    );
    cx += cw + 8;
    if (it.logo) {
      o.push(`<image x="${r1(cx)}" y="${r1(y + 2)}" width="22" height="22" preserveAspectRatio="xMidYMid meet" xlink:href="${it.logo}"/>`);
      cx += 26;
    }
    o.push(`<text x="${r1(cx)}" y="${r1(y + H / 2 + size * 0.36)}" font-family="${F}" font-weight="700" font-size="${size}" letter-spacing="1" fill="${platformTint(it.ch.url)}">${esc(it.text)}</text>`);
    cx += textWidth(it.text, size, 1) + 26;
  }
  o.push('</g>');
}
const gameName = (c: Ctx, r: UpcomingStream) => (c.st.events.find((e) => e.key === r.eventKey)?.short || r.title || '').toUpperCase();

/** Games that have a block on these days, in your event order (main games first). */
function scheduledGames(c: Ctx, days: string[]): UpcomingEvent[] {
  const rows = dayRows(c, days);
  const vis = c.st.events.filter((e) => e.role !== 'hidden' && e.scope !== 'other' && rows.some((r) => r.eventKey === e.key));
  return [...sortEvents(vis.filter((e) => e.role === 'main')), ...sortEvents(vis.filter((e) => e.role !== 'main'))];
}

/** Grid pages: as many days as fit with hours at least 22 px tall. */
function gridPages(c: Ctx, days: string[]): string[][] {
  const hoursOf = (d: string) => {
    const sp = hourSpan(dayRows(c, [d]));
    return (sp.b - sp.a) / 60;
  };
  const room = 1000 - 214 - 92;
  const pages: string[][] = [];
  let cur: string[] = [];
  let hrs = 0;
  for (const d of days) {
    const h = hoursOf(d);
    const fits = (hrs + h) * 22 + (cur.length + 1) * 40 <= room;
    if (cur.length && !fits) {
      pages.push(cur);
      cur = [];
      hrs = 0;
    }
    cur.push(d);
    hrs += h;
  }
  if (cur.length) pages.push(cur);
  return pages;
}

/**
 * B · Game grid: a column per game (logo on top, its colour underneath), hours
 * going down with the time in every zone on the left, and each stream block in
 * its game's column. Top 8 blocks carry the featured character.
 */
function grid(o: string[], c: Ctx, days: string[], x: number, y: number, w: number, bottom: number) {
  const games = scheduledGames(c, days);
  if (!games.length) return;
  const zones = c.zones.slice(0, 4);
  const ZW = zones.map((z) => (z.h12 ? 62 : 56));
  const timeW = 14 + ZW.reduce((n, v) => n + v, 0);
  const x0 = x + timeW;
  const cw = (w - timeW) / games.length;

  // Game headers.
  const hy = y + 10;
  const HH = 70;
  o.push('<g id="Schedule_grid">');
  games.forEach((e, i) => {
    const gx = x0 + i * cw;
    const col = gameColor(c.st, e.key) || '#3a5fb0';
    const logo = e.logo ? c.img[e.logo] : '';
    o.push(`<rect x="${r1(gx + 3)}" y="${hy}" width="${r1(cw - 6)}" height="${HH}" rx="5" fill="#06205f" stroke="${LINE}"/>`);
    if (logo) o.push(image(logo, gx + 12, hy + 7, cw - 24, HH - 22));
    else {
      const name = (e.short || e.label).toUpperCase();
      o.push(`<text x="${r1(gx + cw / 2)}" y="${hy + 38}" text-anchor="middle" font-family="${F}" font-weight="900" font-size="${fitSize(name, cw - 24, 22, 10)}" fill="${TXT}">${esc(name)}</text>`);
    }
    o.push(`<rect x="${r1(gx + 3)}" y="${hy + HH - 7}" width="${r1(cw - 6)}" height="7" fill="${col}"/>`);
  });
  // Zone names over the time column.
  let zx = x + 8;
  zones.forEach((z, i) => {
    const t = zoneAbbr(c, z, i);
    o.push(`<text x="${r1(zx)}" y="${hy + HH - 8}" font-family="${F}" font-weight="800" font-size="${fitSize(t, ZW[i] - 6, 12, 8, 1)}" letter-spacing="1" fill="${i === 0 ? GOLD_L : MUTED}">${esc(t)}</text>`);
    zx += ZW[i];
  });

  let cy = hy + HH + 14;
  const DAY_H = 32;
  const GAP = 14;
  const spans = days.map((d) => hourSpan(dayRows(c, [d])));
  const totalH = spans.reduce((n, sp) => n + (sp.b - sp.a) / 60, 0);
  const ph = Math.min(40, (bottom - cy - days.length * DAY_H - (days.length - 1) * GAP) / totalH);
  if (ph < 18) c.warnings.push('The game grid is very tight on this page — fewer hours or days would read better.');
  days.forEach((day, di) => {
    const { a, b } = spans[di];
    const hours = (b - a) / 60;
    o.push(`<text x="${x + 4}" y="${r1(cy + 21)}" font-family="${F}" font-weight="800" font-size="17" letter-spacing="3" fill="${GOLD}">${esc(dayTitle(day))}</text>`);
    cy += DAY_H;
    const top = cy;
    for (let k = 0; k < hours; k++) {
      const ry = top + k * ph;
      const m = a + k * 60;
      o.push(`<rect x="${x}" y="${r1(ry)}" width="${w}" height="${r1(ph - 1)}" fill="#ffffff" fill-opacity="${k % 2 ? 0.03 : 0.055}"/>`);
      const ts = Math.min(14, ph * 0.5);
      let tx = x + 8;
      zones.forEach((z, zi) => {
        const zt = zoneTime(c, z, day, m);
        o.push(
          `<text x="${r1(tx)}" y="${r1(ry + ph / 2 + ts * 0.36)}" font-family="${F}" font-weight="${zi === 0 ? 800 : 600}" font-size="${r1(Math.min(ts, fitSize(zt.text, ZW[zi] - 6, ts, 7)))}" fill="${zi === 0 ? TXT : zt.other ? NEXT_DAY_TXT : '#cfe0ff'}">${esc(zt.text)}</text>`
        );
        tx += ZW[zi];
      });
    }
    // Blocks, side by side when one game is on two streams at once.
    const list = dayRows(c, [day]);
    games.forEach((e, gi) => {
      const mine = list.filter((r) => r.eventKey === e.key).sort((p, q) => toMin(p.start) - toMin(q.start));
      const tracks: number[] = [];
      const placed = mine.map((r) => {
        let t = tracks.findIndex((end) => end <= toMin(r.start));
        if (t < 0) {
          t = tracks.length;
          tracks.push(endMin(r));
        } else tracks[t] = endMin(r);
        return { r, t };
      });
      const nT = Math.max(1, tracks.length);
      const col = gameColor(c.st, e.key) || '#3a5fb0';
      for (const { r, t } of placed) {
        const tw = (cw - 8) / nT;
        const bx = x0 + gi * cw + 4 + t * tw;
        const bw = tw - (nT > 1 ? 3 : 0);
        const by = top + ((toMin(r.start) - a) / 60) * ph + 2;
        const bh = ((endMin(r) - toMin(r.start)) / 60) * ph - 4;
        const phase = (r.phase || '').toUpperCase();
        const fin = isFinal(phase);
        const fill = deepen(col);
        o.push(`<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(bh)}" rx="5" fill="${fill}"/>`);
        const art = fin || reachesTop(phase) ? artFor(c, e.key, fin) : undefined;
        if (art?.url && bh >= 50) {
          const id = `ga${++c.uid}`;
          o.push(
            `<defs><clipPath id="${id}"><rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(bh)}" rx="5"/></clipPath></defs>` +
              `<g clip-path="url(#${id})">${boxArt(c, art, bx, by, bw, bh, 0.85)}<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(bh)}" fill="url(#artFadeS)"/></g>`
          );
        }
        o.push(`<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(bh)}" rx="5" fill="none" stroke="${fin ? GOLD : col}" stroke-width="${fin ? 2 : 1}"/>`);
        const pl = phaseLine(phase);
        const ch = channelOf(c, r.channel);
        const chText = (ch?.label || '').toUpperCase();
        const inner = bw - 14;
        const cxm = bx + bw / 2;
        if (bh >= 44) {
          // Text at the bottom on art, else in the middle.
          const ty = art?.url && bh >= 50 ? by + bh - 30 : by + bh / 2 - 3;
          const ps = Math.min(16, fitSize(pl.plain, inner, 16, 8, 1));
          o.push(`<text x="${r1(cxm)}" y="${r1(ty)}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${ps}" letter-spacing="1" fill="#e6ebf5">${pl.svg || esc(gameName(c, r))}</text>`);
          if (chText) o.push(`<text x="${r1(cxm)}" y="${r1(ty + 18)}" text-anchor="middle" font-family="${F}" font-weight="700" font-size="${fitSize(chText, inner, 12, 7, 1.5)}" letter-spacing="1.5" fill="${platformTint(ch?.url || '')}">${esc(chText)}</text>`);
        } else {
          const txt = [pl.plain, chText].filter(Boolean).join(' · ');
          o.push(
            `<text x="${r1(cxm)}" y="${r1(by + bh / 2 + 4.5)}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${Math.min(13, fitSize(txt, inner, 13, 6, 1))}" letter-spacing="1" fill="#e6ebf5">${pl.svg}${chText ? ` · <tspan fill="${platformTint(ch?.url || '')}">${esc(chText)}</tspan>` : ''}</text>`
          );
        }
      }
    });
    cy = top + hours * ph + GAP;
  });
  // Legend under the grid.
  const legend = [`<tspan fill="${TOP_GOLD}" font-weight="800">${cutsLabel(c.st).replace(' / FULL BRACKET', '')}</tspan>`, `<tspan fill="${NEXT_DAY_TXT}">PINK TIME</tspan> = NEXT / OTHER DAY`, c.st.scheduleNote ? esc(c.st.scheduleNote.toUpperCase()) : ''].filter(Boolean).join('   ·   ');
  o.push(`<text x="${x + w}" y="${r1(Math.min(bottom + 14, cy + 8))}" text-anchor="end" font-family="${F}" font-weight="700" font-size="13" letter-spacing="2" fill="${MUTED}">${legend}</text>`);
  o.push('</g>');
}

/** Card pages: up to 8 games each. */
function cardPages(c: Ctx, order: UpcomingEvent[]): string[][] {
  const keys = order.filter((e) => c.st.schedule.some((r) => r.eventKey === e.key)).map((e) => e.key);
  const pages: string[][] = [];
  for (let i = 0; i < keys.length; i += 8) pages.push(keys.slice(i, i + 8));
  return pages;
}

/**
 * C · Game cards: one card per game — a stripe in its colour with the day(s),
 * the logo, then every stream block (phase, time in the venue plus one more
 * zone, and the stream) — with the featured character faded in on the right.
 * (`keys` are event keys; the caller hands them in as the page's "days".)
 */
function cards(o: string[], c: Ctx, keys: string[], x: number, y: number, w: number, bottom: number) {
  const evs = keys.map((k) => c.st.events.find((e) => e.key === k)).filter((e): e is UpcomingEvent => !!e);
  const n = evs.length;
  if (!n) return;
  const cols = n <= 4 ? n : n <= 6 ? 3 : 4;
  const rowsN = Math.ceil(n / cols);
  const gap = 24;
  const top = y + 16;
  const cw = (w - (cols - 1) * gap) / cols;
  const chh = (bottom - top - (rowsN - 1) * gap) / rowsN;
  const other = c.zones[1];
  o.push('<g id="Schedule_cards">');
  evs.forEach((e, i) => {
    const gx = x + (i % cols) * (cw + gap);
    const gy = top + Math.floor(i / cols) * (chh + gap);
    const col = gameColor(c.st, e.key) || '#3a5fb0';
    const list = c.st.schedule.filter((r) => r.eventKey === e.key && r.start).sort((p, q) => p.day.localeCompare(q.day) || toMin(p.start) - toMin(q.start));
    const id = `cc${++c.uid}`;
    o.push(`<defs><clipPath id="${id}"><rect x="${r1(gx)}" y="${r1(gy)}" width="${r1(cw)}" height="${r1(chh)}" rx="8"/></clipPath></defs>`);
    o.push(`<rect x="${r1(gx)}" y="${r1(gy)}" width="${r1(cw)}" height="${r1(chh)}" rx="8" fill="#06205f" stroke="${LINE}"/>`);
    const STRIPE = 40;
    const art = artFor(c, e.key, false);
    o.push(`<g clip-path="url(#${id})">`);
    if (art?.url) {
      const aw = cw * 0.62;
      o.push(boxArt(c, art, gx + cw - aw, gy + STRIPE, aw, chh - STRIPE, 0.45));
      o.push(`<rect x="${r1(gx + cw - aw - 1)}" y="${r1(gy + STRIPE)}" width="${r1(aw * 0.6)}" height="${r1(chh - STRIPE)}" fill="url(#cardFadeL)"/>`);
    }
    o.push(`<rect x="${r1(gx)}" y="${r1(gy)}" width="${r1(cw)}" height="${STRIPE}" fill="${col}"/></g>`);
    const dayNames = [...new Set(list.map((r) => r.day))].sort().map((d) => (list.length && new Set(list.map((r) => r.day)).size === 1 ? dayTitle(d).split(' · ')[0] : weekdayShort(d)));
    const dayText = dayNames.join(' · ');
    o.push(`<text x="${r1(gx + 18)}" y="${r1(gy + 27)}" font-family="${F}" font-weight="800" font-size="${fitSize(dayText, cw - 36, 16, 10, 3)}" letter-spacing="3" fill="#ffffff">${esc(dayText)}</text>`);
    // Logo (or the name) under the stripe.
    const logo = e.logo ? c.img[e.logo] : '';
    const lh = Math.min(110, chh * 0.24);
    const ly0 = gy + STRIPE + 16;
    if (logo) o.push(image(logo, gx + 18, ly0, cw * 0.62, lh, '', 1).replace('xMidYMid', 'xMinYMid'));
    else {
      const name = (e.label || e.short).toUpperCase();
      o.push(`<text x="${r1(gx + 18)}" y="${r1(ly0 + lh / 2 + 12)}" font-family="${F}" font-weight="900" font-size="${fitSize(name, cw * 0.7, 34, 14)}" fill="${TXT}">${esc(name)}</text>`);
    }
    // Stream blocks, as many as fit (the last ones, which hold the Top 8, win).
    let ly = ly0 + lh + 34;
    const room = gy + chh - 16 - ly;
    // Bigger lines when the card has room, down to 42 px when it's full.
    const step = Math.max(42, Math.min(64, room / Math.max(1, list.length)));
    const ps = r1(Math.min(20, step * 0.33));
    const ts = r1(Math.min(16.5, step * 0.27));
    const fit = Math.max(1, Math.floor((room + step - 34) / step));
    const shown = list.length > fit ? list.slice(list.length - fit) : list;
    if (list.length > fit) c.warnings.push(`${(e.short || e.label).toUpperCase()}: only the last ${fit} of its ${list.length} stream blocks fit on its card.`);
    const inner = cw - 36;
    for (const r of shown) {
      const pl = phaseLine((r.phase || '').toUpperCase());
      const ch = channelOf(c, r.channel);
      const venue = `${weekdayShort(r.day)} ${r.start} ${c.localAbbr}`;
      const ot = other ? zoneTime(c, other, r.day, toMin(r.start)) : null;
      const otText = ot ? `${ot.text} ${zoneAbbr(c, other, 1)}` : '';
      const line = [venue, otText, (ch?.label || '').toUpperCase()].filter(Boolean).join('  ·  ');
      const size = Math.min(ts, fitSize(line, inner, ts, 8, 1));
      o.push(`<text x="${r1(gx + 18)}" y="${r1(ly)}" font-family="${F}" font-weight="800" font-size="${Math.min(ps, fitSize(pl.plain || 'STREAM', inner, ps, 9, 1))}" letter-spacing="1" fill="${MUTED}">${pl.svg || 'STREAM'}</text>`);
      o.push(
        `<text x="${r1(gx + 18)}" y="${r1(ly + step * 0.42)}" font-family="${F}" font-weight="700" font-size="${size}" letter-spacing="1" fill="${TXT}">${esc(venue)}${otText ? `  ·  <tspan fill="${ot?.other ? NEXT_DAY_TXT : '#cfe0ff'}">${esc(otText)}</tspan>` : ''}${ch ? `  ·  <tspan fill="${platformTint(ch.url)}">${esc(ch.label.toUpperCase())}</tspan>` : ''}</text>`
      );
      ly += step;
    }
  });
  o.push('</g>');
}

/**
 * D · Vertical day page (1080×1350): the day's streams as columns, time going
 * down (venue and one more zone on the left). Pools carry the featured
 * character in black and white; Top 8 blocks in full colour.
 */
function vertical(o: string[], c: Ctx, day: string) {
  const list = dayRows(c, [day]);
  if (!list.length) return;
  const used = c.st.channels.filter((ch) => list.some((r) => r.channel === ch.key));
  const lanes = used.length ? [...used, ...(list.some((r) => !used.some((ch) => ch.key === r.channel)) ? [{ key: '', label: '', url: '' }] : [])] : [{ key: '', label: '', url: '' }];
  const laneOf = (r: UpcomingStream) => {
    const i = lanes.findIndex((ch) => ch.key === r.channel);
    return i >= 0 ? i : lanes.length - 1;
  };
  const { a, b } = hourSpan(list);
  const zones = c.zones.slice(0, 2);
  const x0 = 190;
  const tw = VW - 44 - x0;
  const cwid = tw / lanes.length;
  const top = 276;
  const bottom = VH - 96;
  const ph = (bottom - top) / ((b - a) / 60);
  o.push('<g id="Schedule_vertical">');
  // Stream headers in their platform's colour.
  lanes.forEach((ch, i) => {
    const s = chipStyle(ch.url);
    const hx = x0 + i * cwid + 3;
    o.push(`<rect x="${r1(hx)}" y="216" width="${r1(cwid - 6)}" height="44" rx="5" fill="${ch.key ? s.fill : '#0f2f78'}" stroke="${s.stroke}" stroke-opacity="0.8"/>`);
    const t = (ch.label || 'STREAM').toUpperCase();
    const nm = ch.key ? channelName(ch.url).toUpperCase() : '';
    if (nm && nm !== t) {
      // Chip label plus the channel it is, so "TNS" can be found.
      o.push(`<text x="${r1(hx + (cwid - 6) / 2)}" y="235" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${fitSize(t, cwid - 20, 15, 9, 1.5)}" letter-spacing="1.5" fill="${s.text}">${esc(t)}</text>`);
      o.push(`<text x="${r1(hx + (cwid - 6) / 2)}" y="252" text-anchor="middle" font-family="${F}" font-weight="700" font-size="${fitSize(nm, cwid - 16, 11, 7, 0.5)}" letter-spacing="0.5" fill="${s.text}" fill-opacity="0.85">${esc(nm)}</text>`);
    } else
      o.push(`<text x="${r1(hx + (cwid - 6) / 2)}" y="244" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${fitSize(t, cwid - 20, 17, 9, 1.5)}" letter-spacing="1.5" fill="${ch.key ? s.text : TXT}">${esc(t)}</text>`);
  });
  // Zone names over the time column.
  zones.forEach((z, i) => o.push(`<text x="46" y="${236 + i * 20}" font-family="${F}" font-weight="800" font-size="13" letter-spacing="1.5" fill="${i === 0 ? GOLD_L : MUTED}">${esc(i === 0 ? `${(c.st.city || 'LOCAL').toUpperCase()} ${c.localAbbr}` : zoneAbbr(c, z, i))}</text>`));
  const hours = (b - a) / 60;
  for (let k = 0; k <= hours; k++) {
    const yy = top + k * ph;
    o.push(`<rect x="40" y="${r1(yy)}" width="${VW - 80}" height="1" fill="#ffffff" fill-opacity="0.12"/>`);
    if (k === hours) break;
    zones.forEach((z, zi) => {
      const zt = zoneTime(c, z, day, a + k * 60);
      o.push(`<text x="46" y="${r1(yy + 22 + zi * 19)}" font-family="${F}" font-weight="${zi === 0 ? 800 : 600}" font-size="${zi === 0 ? 16 : 13}" fill="${zi === 0 ? TXT : zt.other ? NEXT_DAY_TXT : MUTED}">${esc(zt.text)}</text>`);
    });
  }
  // Two blocks at once on one stream (a typo, warned about) sit side by side instead of on top of each other.
  const track = new Map<UpcomingStream, { t: number; n: number }>();
  lanes.forEach((_, li) => {
    const mine = list.filter((r) => laneOf(r) === li).sort((p, q) => toMin(p.start) - toMin(q.start));
    // Only blocks that actually overlap share the width (a cluster ends when nothing is still running).
    let ends: number[] = [];
    let cluster: UpcomingStream[] = [];
    const close = () => cluster.forEach((r) => (track.get(r)!.n = Math.max(1, ends.length)));
    for (const r of mine) {
      if (cluster.length && Math.max(...ends) <= toMin(r.start)) {
        close();
        ends = [];
        cluster = [];
      }
      let t = ends.findIndex((e) => e <= toMin(r.start));
      if (t < 0) t = ends.push(0) - 1;
      ends[t] = endMin(r);
      track.set(r, { t, n: 1 });
      cluster.push(r);
    }
    close();
  });
  for (const r of list) {
    const ev = c.st.events.find((e) => e.key === r.eventKey);
    const col = gameColor(c.st, r.eventKey) || '#3a5fb0';
    const tk = track.get(r) || { t: 0, n: 1 };
    const bw = (cwid - 8) / tk.n - (tk.n > 1 ? 3 : 0);
    const bx = x0 + laneOf(r) * cwid + 4 + tk.t * (bw + (tk.n > 1 ? 3 : 0));
    const by = top + ((toMin(r.start) - a) / 60) * ph + 3;
    const bh = ((endMin(r) - toMin(r.start)) / 60) * ph - 6;
    const phase = (r.phase || '').toUpperCase();
    const fin = isFinal(phase);
    const art = ev ? artFor(c, ev.key, fin) : undefined;
    const id = `va${++c.uid}`;
    o.push(`<defs><clipPath id="${id}"><rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(bh)}" rx="6"/></clipPath></defs>`);
    o.push(`<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(bh)}" rx="6" fill="${deepen(col)}"/>`);
    const showArt = !!art?.url && bh >= 80;
    if (showArt) o.push(`<g clip-path="url(#${id})">${boxArt(c, art, bx, by, bw, bh, fin ? 0.95 : 0.45)}<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(bh)}" fill="url(#artFadeB)"/></g>`);
    o.push(`<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(bh)}" rx="6" fill="none" stroke="${fin ? GOLD : col}" stroke-width="${fin ? 2.5 : 1.5}"/>`);
    const game = gameName(c, r);
    const pl = phaseLine(phase);
    const inner = bw - 26;
    const gs = Math.min(26, fitSize(game, inner, 26, 10));
    const pss = Math.min(16, fitSize(pl.plain, inner, 16, 8, 1));
    // Name and phase at the bottom over art; in the middle of a short block.
    const gy = showArt ? by + bh - 16 - (pl.plain ? pss + 8 : 0) : by + bh / 2 + (pl.plain ? -2 : gs * 0.36);
    o.push(`<text x="${r1(bx + 14)}" y="${r1(gy)}" font-family="${F}" font-weight="900" font-size="${gs}" fill="#ffffff">${esc(game)}</text>`);
    if (pl.plain) o.push(`<text x="${r1(bx + 14)}" y="${r1(gy + pss + 8)}" font-family="${F}" font-weight="800" font-size="${pss}" letter-spacing="1" fill="#d9e2f5">${pl.svg}</text>`);
  }
  const legend = [`<tspan fill="${TOP_GOLD}" font-weight="800">${cutsLabel(c.st).replace(' / FULL BRACKET', '')}</tspan>`, zones[1] ? `<tspan fill="${NEXT_DAY_TXT}">PINK</tspan> = NEXT DAY` : '', c.st.scheduleNote ? esc(c.st.scheduleNote.toUpperCase()) : ''].filter(Boolean).join('  ·  ');
  o.push(`<text x="${VW - 44}" y="${bottom + 26}" text-anchor="end" font-family="${F}" font-weight="700" font-size="13" letter-spacing="1.5" fill="${MUTED}">${legend}</text>`);
  o.push('</g>');
}

/* ───────────── This Weekend: several tournaments on one graphic ───────────── */

export interface WeekendItem {
  /** The tournament as loaded for the Upcoming Event editor. */
  state: UpcomingState;
  /** featured = a big card up top; minor = a smaller card in "Also this weekend". */
  tier: 'featured' | 'minor';
  /** The tournament's hashtag for its card ('' = none). */
  hashtag?: string;
  /** Flag of the venue's country (data URL), shown before the place. */
  flag?: string;
  /** Leave the tour line off this card. */
  hideTour?: boolean;
}

export interface WeekendInput {
  title: string;
  kicker: string;
  /** Bottom-right text (a hashtag). */
  footerRight: string;
  /** Bottom-middle text, e.g. "FULL SCHEDULE · AFGC.GG". */
  footerLink: string;
  /** Section heading over the smaller tournaments. */
  minorTitle: string;
  items: WeekendItem[];
  statics: UpcomingStatics;
  images: Record<string, string>;
  embedFonts: boolean;
  background?: string;
  backgroundOpacity?: number;
  matchBackground?: boolean;
  palette?: BgPalette | null;
}

/** One tournament, as the weekend cards show it. */
interface WeekendCardInfo {
  name: string;
  when: string;
  where: string;
  logo: string;
  games: UpcomingEvent[];
  entrants: number;
  stream: UpcomingChannel | undefined;
  link: string;
  /** Each game's Top cut and when it's on stream ("TOP 6", "SAT 16:30 PT"), from its schedule. */
  tops: Record<string, { cut: string; time: string }>;
  /** Pro tours its games are part of: tour logo + "ARC WORLD TOUR · SILVER EVENT". */
  tours: Array<{ logo: string; text: string; tour: string }>;
  hashtag: string;
  flag: string;
}

function weekendInfo(base: Ctx, st0: UpcomingState, it?: WeekendItem): WeekendCardInfo {
  const st = { ...st0, events: sideRoles(st0.events || []) };
  const zone = st.timezone || 'UTC';
  const d0 = st.startAt ? partsIn(zone, st.startAt * 1000).date : '';
  const d1 = st.endAt ? partsIn(zone, Math.max(st.startAt, st.endAt) * 1000).date : d0;
  const days = d0 ? (d0 === d1 ? weekdayShort(d0) : `${weekdayShort(d0)}–${weekdayShort(d1)}`) : '';
  const range = dateRange(zone, st.startAt, st.endAt).replace(/,\s*\d{4}$/, '');
  const shown = st.events.filter((e) => e.role === 'main' || e.role === 'side');
  const games = [...sortEvents(shown.filter((e) => e.role === 'main')), ...sortEvents(shown.filter((e) => e.role === 'side'))];
  const tours: WeekendCardInfo['tours'] = [];
  if (!it?.hideTour)
    for (const e of games) {
      if (!e.tour) continue;
      const text = (e.tourText || (e.tour === 'awt' ? 'ARC WORLD TOUR' : e.tour === 'gbvs' ? 'GBVS WORLD TOUR' : 'TOUR EVENT')).toUpperCase();
      if (!tours.some((x) => x.text === text)) tours.push({ logo: tourLogo(base, e), text, tour: e.tour });
    }
  return {
    tours: tours.slice(0, 2),
    hashtag: (it?.hashtag || '').trim().toUpperCase(),
    flag: it?.flag || '',
    name: (st.title || st.name || '').toUpperCase(),
    when: [days, range].filter(Boolean).join(' · '),
    where: (st.online ? 'ONLINE' : st.place || '').toUpperCase(),
    logo: st.logo,
    games,
    entrants: st.showEntrants === false ? 0 : games.reduce((n, e) => n + (e.entrants || 0), 0),
    stream: st.channels[0],
    link: (st.footerLink || (st.slug ? `start.gg/${st.slug}` : '')).toUpperCase(),
    tops: (() => {
      // The tournament's own clock, as on its Upcoming Event graphic.
      const c: Ctx = { ...base, st, localAbbr: zoneInfo(zone).abbr((st.startAt || Date.now() / 1000) * 1000) };
      const out: Record<string, { cut: string; time: string }> = {};
      for (const e of games) out[e.key] = { cut: finalsName(c, e), time: finalsTime(c, e) };
      return out;
    })(),
  };
}

/** A stream as a small chip in its platform's colour; returns its width. */
function streamChip(o: string[], x: number, y: number, ch: UpcomingChannel, maxW: number, h = 30): number {
  const s = chipStyle(ch.url);
  // The channel's real name (a short chip label like "GDL" means nothing on its own).
  const plat = platformOf(ch.url);
  const nm = channelName(ch.url);
  const t = (nm ? `${plat === 'twitch' ? 'twitch.tv/' : plat === 'kick' ? 'kick.com/' : ''}${nm}` : ch.label || 'STREAM').toUpperCase();
  const size = fitSize(t, maxW - 24, 14, 9, 1);
  const w = Math.min(maxW, textWidth(t, size, 1) + 24);
  o.push(
    `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${h}" rx="4" fill="${s.fill}" stroke="${s.stroke}"/>` +
      `<text x="${r1(x + w / 2)}" y="${r1(y + h / 2 + size * 0.36)}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${size}" letter-spacing="1" fill="${s.text}">${esc(t)}</text>`
  );
  return w;
}

/** A big card: logo up top, then name, dates and place, game logos, entrants and stream. */
function featuredCard(o: string[], c: Ctx, t: WeekendCardInfo, x: number, y: number, w: number, h: number) {
  const id = `wf${++c.uid}`;
  o.push(`<g id="${esc(t.name.replace(/[^A-Za-z0-9]+/g, '_'))}">`);
  o.push(`<defs><clipPath id="${id}"><rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="8"/></clipPath></defs>`);
  o.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="8" fill="${PANEL}" stroke="${LINE}"/>`);
  o.push(`<g clip-path="url(#${id})"><rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="5" fill="url(#gold)"/></g>`);
  const pad = 26;
  const inner = w - pad * 2;
  // Logo box (or the name, big, when there's no logo).
  const logoH = Math.min(190, h * 0.36);
  const logo = t.logo ? c.img[t.logo] : '';
  let ty = y + 26;
  if (logo) o.push(image(logo, x + pad, ty, inner, logoH));
  else {
    const s = fitSize(t.name, inner, 54, 22);
    o.push(`<text x="${r1(x + w / 2)}" y="${r1(ty + logoH / 2 + s * 0.36)}" text-anchor="middle" font-family="${F}" font-weight="900" font-size="${s}" fill="${TXT}">${esc(t.name)}</text>`);
  }
  ty += logoH + 22;
  o.push(`<rect x="${r1(x + pad)}" y="${r1(ty)}" width="${r1(inner)}" height="1.5" fill="url(#fadeRule)"/>`);
  ty += 40;
  if (logo) {
    const s = fitSize(t.name, inner, 30, 16);
    o.push(`<text x="${r1(x + pad)}" y="${r1(ty)}" font-family="${F}" font-weight="900" font-size="${s}" fill="${TXT}">${esc(t.name)}</text>`);
    ty += 32;
  }
  o.push(`<text x="${r1(x + pad)}" y="${r1(ty)}" font-family="${F}" font-weight="800" font-size="${fitSize(t.when, inner, 19, 12, 2)}" letter-spacing="2" fill="${GOLD}">${esc(t.when)}</text>`);
  ty += 28;
  if (t.where) {
    const fx = t.flag ? 32 : 0;
    if (t.flag) o.push(image(t.flag, x + pad, ty - 15, 24, 18));
    o.push(`<text x="${r1(x + pad + fx)}" y="${r1(ty)}" font-family="${F}" font-weight="600" font-size="${fitSize(t.where, inner - fx, 17, 11, 2)}" letter-spacing="2" fill="${MUTED}">${esc(t.where)}</text>`);
    ty += 22;
  }
  // Pro tour stops: the tour's logo and a gold outline pill.
  for (const tr of t.tours) {
    ty += 8;
    let px = x + pad;
    if (tr.logo) {
      const lw = tr.tour === 'awt' ? 34 : 60;
      o.push(image(tr.logo, px, ty - 2, lw, 30, 'TourLogo'));
      px += lw + 8;
    }
    pill(o, px, ty, tr.text, 'line', 13, x + w - pad - px);
    ty += 30;
  }
  // Games: logos in a row (names where there's no logo), as big as the room allows.
  const bottomRow = y + h - 26 - 30;
  const gamesTop = ty + 18;
  const gamesH = Math.min(96, bottomRow - 20 - gamesTop);
  const n = t.games.length;
  // With Top 8 times, each tile gets a line under the logo ("TOP 6 · SAT 16:30 PT").
  const timed = t.games.some((e) => t.tops[e.key]?.time);
  if (n && gamesH >= 26) {
    const perRow = Math.min(n, Math.max(3, Math.floor(inner / (timed ? 150 : 110))));
    const rows = Math.ceil(n / perRow);
    const rh = Math.min(timed ? 124 : 92, (bottomRow - 20 - gamesTop - (rows - 1) * 8) / rows);
    const gw = (inner - (perRow - 1) * 10) / perRow;
    t.games.forEach((e, i) => {
      const gx = x + pad + (i % perRow) * (gw + 10);
      const gy = gamesTop + Math.floor(i / perRow) * (rh + 8);
      if (gy + rh > bottomRow - 12) return;
      const gl = e.logo ? c.img[e.logo] : '';
      o.push(`<rect x="${r1(gx)}" y="${r1(gy)}" width="${r1(gw)}" height="${r1(rh)}" rx="5" fill="#000a24" fill-opacity="0.45" stroke="${LINE}"/>`);
      const top = t.tops[e.key];
      const lineH = timed && rh >= 60 ? 34 : 0;
      const lh = rh - lineH;
      if (gl) o.push(image(gl, gx + 8, gy + 6, gw - 16, lh - 12));
      else {
        const nm = (e.short || e.label).toUpperCase();
        o.push(`<text x="${r1(gx + gw / 2)}" y="${r1(gy + lh / 2 + 5)}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${fitSize(nm, gw - 14, 15, 8, 1)}" letter-spacing="1" fill="${TXT}">${esc(nm)}</text>`);
      }
      if (lineH && top?.time) {
        const a = `${top.cut} `;
        const size = Math.min(12.5, fitSize(a + top.time, gw - 12, 12.5, 7, 0.8));
        o.push(`<rect x="${r1(gx)}" y="${r1(gy + lh)}" width="${r1(gw)}" height="1" fill="${LINE}"/>`);
        o.push(`<text x="${r1(gx + gw / 2)}" y="${r1(gy + lh + lineH / 2 + size * 0.36)}" text-anchor="middle" font-family="${F}" font-weight="700" font-size="${size}" letter-spacing="0.8" fill="${MUTED}">${esc(top.cut)} <tspan fill="${TOP_GOLD}" font-weight="800">${esc(top.time)}</tspan></text>`);
      }
    });
  }
  // Bottom: entrants, stream, link.
  let bx = x + pad;
  if (t.entrants) bx += pill(o, bx, bottomRow + 1, `${t.entrants} ENTRANTS`, 'line', 14) + 10;
  const hw = t.hashtag ? Math.min(inner * 0.45, textWidth(t.hashtag, 16, 1.5)) : 0;
  if (t.stream) bx += streamChip(o, bx, bottomRow, t.stream, Math.max(80, x + w - pad - bx - (hw ? hw + 14 : 0))) + 10;
  if (t.hashtag) o.push(`<text x="${r1(x + w - pad)}" y="${r1(bottomRow + 21)}" text-anchor="end" font-family="${F}" font-weight="800" font-size="${fitSize(t.hashtag, Math.max(60, x + w - pad - bx), 16, 10, 1.5)}" letter-spacing="1.5" fill="${GOLD_L}">${esc(t.hashtag)}</text>`);
  o.push('</g>');
}

/** A smaller card: logo square on the left, then name, dates and place, game names, entrants and stream. */
function minorCard(o: string[], c: Ctx, t: WeekendCardInfo, x: number, y: number, w: number, h: number) {
  o.push(`<g id="${esc(t.name.replace(/[^A-Za-z0-9]+/g, '_'))}">`);
  o.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="6" fill="${PANEL}" stroke="${LINE}"/>`);
  o.push(`<rect x="${r1(x)}" y="${r1(y)}" width="4" height="${r1(h)}" fill="${GOLD}" fill-opacity="0.8"/>`);
  const logo = t.logo ? c.img[t.logo] : '';
  const box = Math.min(h - 24, w * 0.3);
  const lx = x + 18;
  if (logo) {
    o.push(`<rect x="${r1(lx)}" y="${r1(y + (h - box) / 2)}" width="${r1(box)}" height="${r1(box)}" rx="5" fill="#000a24" fill-opacity="0.45"/>`);
    o.push(image(logo, lx + 6, y + (h - box) / 2 + 6, box - 12, box - 12));
  }
  const tx = logo ? lx + box + 18 : lx;
  const inner = x + w - 16 - tx;
  const big = h >= 120;
  let ty = y + (big ? 36 : 30);
  const ns = fitSize(t.name, inner, big ? 24 : 20, 12);
  o.push(`<text x="${r1(tx)}" y="${r1(ty)}" font-family="${F}" font-weight="900" font-size="${ns}" fill="${TXT}">${esc(t.name)}</text>`);
  ty += big ? 26 : 22;
  const info = [t.when, t.where].filter(Boolean).join('  ·  ');
  const fx = t.flag && t.where ? 26 : 0;
  if (fx) o.push(image(t.flag, tx, ty - 12, 20, 15));
  o.push(`<text x="${r1(tx + fx)}" y="${r1(ty)}" font-family="${F}" font-weight="700" font-size="${fitSize(info, inner - fx, 14, 9, 1.5)}" letter-spacing="1.5" fill="${GOLD_L}">${esc(info)}</text>`);
  ty += big ? 26 : 22;
  // The tour, as one line of gold text (with its logo) when it fits.
  if (t.tours.length && ty + 8 < y + h - (big ? 40 : 10)) {
    const tr = t.tours[0];
    let px = tx;
    if (tr.logo) {
      const lw = tr.tour === 'awt' ? 24 : 42;
      o.push(image(tr.logo, px, ty - 15, lw, 20, 'TourLogo'));
      px += lw + 8;
    }
    const tt = t.tours.map((x) => x.text).join('  ·  ');
    o.push(`<text x="${r1(px)}" y="${r1(ty)}" font-family="${F}" font-weight="800" font-size="${fitSize(tt, x + w - 16 - px, 13, 8, 1.2)}" letter-spacing="1.2" fill="${GOLD}">${esc(tt)}</text>`);
    ty += big ? 24 : 20;
  }
  const games = t.games.map((e) => (e.short || e.label).toUpperCase()).join('  ·  ');
  // Tall cards show the game logos; otherwise their names.
  const logoRow = h >= 150 && t.games.some((e) => e.logo && c.img[e.logo]);
  if (logoRow) {
    const gh = Math.min(46, y + h - 48 - ty);
    const gw = Math.min(110, (inner - (t.games.length - 1) * 8) / Math.max(1, t.games.length));
    t.games.forEach((e, i) => {
      const gx = tx + i * (gw + 8);
      const gl = e.logo ? c.img[e.logo] : '';
      o.push(`<rect x="${r1(gx)}" y="${r1(ty - 12)}" width="${r1(gw)}" height="${r1(gh)}" rx="4" fill="#000a24" fill-opacity="0.45" stroke="${LINE}"/>`);
      if (gl) o.push(image(gl, gx + 5, ty - 8, gw - 10, gh - 8));
      else {
        const nm = (e.short || e.label).toUpperCase();
        o.push(`<text x="${r1(gx + gw / 2)}" y="${r1(ty - 12 + gh / 2 + 4)}" text-anchor="middle" font-family="${F}" font-weight="800" font-size="${fitSize(nm, gw - 10, 12, 7, 1)}" fill="${TXT}">${esc(nm)}</text>`);
      }
    });
  } else if (games && ty + 4 < y + h - (big ? 34 : 6)) {
    o.push(`<text x="${r1(tx)}" y="${r1(ty)}" font-family="${F}" font-weight="700" font-size="${fitSize(games, inner, 14, 9, 1)}" letter-spacing="1" fill="${MUTED}">${esc(games)}</text>`);
    ty += 14;
  }
  // Entrants and stream along the bottom when the card is tall enough, else to the right of the name.
  if (big) {
    let bx = tx;
    const by = y + h - 36;
    if (t.entrants) {
      const et = `${t.entrants} ENTRANTS`;
      o.push(`<text x="${r1(bx)}" y="${r1(by + 18)}" font-family="${F}" font-weight="800" font-size="13" letter-spacing="1.5" fill="${TXT}">${esc(et)}</text>`);
      bx += textWidth(et, 13, 1.5) + 14;
    }
    const hw = t.hashtag ? textWidth(t.hashtag, 13, 1.5) : 0;
    if (t.stream) streamChip(o, bx, by, t.stream, Math.max(70, x + w - 16 - bx - (hw ? hw + 12 : 0)), 26);
    if (t.hashtag) o.push(`<text x="${r1(x + w - 16)}" y="${r1(by + 18)}" text-anchor="end" font-family="${F}" font-weight="800" font-size="13" letter-spacing="1.5" fill="${GOLD_L}">${esc(t.hashtag)}</text>`);
  }
  o.push('</g>');
}

/**
 * This Weekend: up to three featured tournaments as big cards and up to eight
 * smaller ones under "Also this weekend", on one 1920×1080 page.
 */
export function buildWeekend(input: WeekendInput): BuildResult {
  const warnings: string[] = [];
  const items = input.items.filter((i) => i.state);
  const starts = items.map((i) => i.state.startAt).filter(Boolean);
  const ends = items.map((i) => i.state.endAt || i.state.startAt).filter(Boolean);
  const zone = items[0]?.state.timezone || 'UTC';
  const st = {
    version: 1,
    slug: 'this-weekend',
    sources: [],
    tournamentId: 0,
    name: input.title || 'THIS WEEKEND',
    title: input.title || 'THIS WEEKEND',
    kicker: input.kicker,
    startAt: starts.length ? Math.min(...starts) : 0,
    endAt: ends.length ? Math.max(...ends) : 0,
    timezone: zone,
    city: '',
    state: '',
    countryCode: '',
    countryName: '',
    online: false,
    dates: '',
    place: items.length ? `${items.length} TOURNAMENT${items.length === 1 ? '' : 'S'}` : '',
    logo: '',
    footerLink: input.footerLink,
    footerRight: input.footerRight,
    entrantsAsOf: 0,
    showEntrants: true,
    registration: { show: false, closesAt: null, closesText: '', lines: [] },
    teamTitle: '',
    communityTitle: '',
    communityExtra: '',
    communityNote: '',
    channels: [],
    schedule: [],
    zones: [],
    scheduleNote: '',
    matchBackground: input.matchBackground,
    backgroundOpacity: input.backgroundOpacity,
    events: [],
    savedAt: 0,
  } as UpcomingState;
  const local: ZoneInfo = { ...zoneInfo(zone), zone };
  const ctx: Ctx = {
    st,
    sx: input.statics,
    img: input.images,
    zones: [local],
    local,
    localAbbr: local.abbr((st.startAt || Date.now() / 1000) * 1000),
    warnings,
    art: {},
    uid: 0,
    bgPic: input.background || '',
    bgOpacity: input.backgroundOpacity ?? 0.9,
    matched: !!(input.matchBackground && input.background && input.palette),
    bgLight: !!input.palette?.light,
  };

  let featured = items.filter((i) => i.tier === 'featured');
  let minors = items.filter((i) => i.tier !== 'featured');
  // Only smaller tournaments, and few of them: they get the big cards (nothing to be smaller than).
  if (!featured.length && minors.length <= 3) {
    featured = minors;
    minors = [];
  }
  if (featured.length > 3) {
    warnings.push(`Only 3 featured tournaments fit; ${featured.slice(3).map((i) => i.state.title || i.state.name).join(', ')} moved to the smaller cards.`);
    minors = [...featured.slice(3), ...minors];
    featured = featured.slice(0, 3);
  }
  if (minors.length > 8) {
    warnings.push(`Only 8 smaller tournaments fit; left off: ${minors.slice(8).map((i) => i.state.title || i.state.name).join(', ')}.`);
    minors = minors.slice(0, 8);
  }
  if (!items.length) warnings.push('Add the weekend’s tournaments (start.gg links) to fill the graphic.');

  const o: string[] = [];
  frame(o, ctx, input.embedFonts, input.kicker || 'THIS WEEKEND IN THE AFGC');
  const X = 60;
  const WW = W - 120;
  const TOP = 228;
  const BOTTOM = 1000;
  const GAP = 24;
  const minorRows = minors.length ? (featured.length ? (minors.length <= 4 ? 1 : 2) : Math.ceil(minors.length / (minors.length <= 4 ? 2 : minors.length <= 6 ? 3 : 4))) : 0;
  const minorCols = minors.length ? (featured.length ? Math.min(4, Math.ceil(minors.length / minorRows)) : minors.length <= 4 ? 2 : minors.length <= 6 ? 3 : 4) : 0;
  const LABEL_H = 46;
  const minorRowH = featured.length ? (minorRows === 1 ? 140 : 118) : Math.min(200, (BOTTOM - TOP - LABEL_H - (minorRows - 1) * 16) / Math.max(1, minorRows));
  const minorH = minors.length ? LABEL_H + minorRows * minorRowH + (minorRows - 1) * 16 : 0;
  // Only smaller tournaments: their block sits in the middle of the page.
  const minorTop = featured.length ? 0 : TOP + Math.max(0, (BOTTOM - TOP - minorH) / 2);
  const featH = featured.length ? BOTTOM - TOP - (minors.length ? minorH + GAP : 0) : 0;

  if (featured.length) {
    const fw = (WW - (featured.length - 1) * GAP) / featured.length;
    featured.forEach((it, i) => featuredCard(o, ctx, weekendInfo(ctx, it.state, it), X + i * (fw + GAP), TOP, fw, featH));
  }
  if (minors.length) {
    const my = featured.length ? TOP + featH + GAP : minorTop;
    label(o, X, my + 22, (input.minorTitle || (featured.length ? 'ALSO THIS WEEKEND' : 'THIS WEEKEND')).toUpperCase(), WW);
    const cw = (WW - (minorCols - 1) * 16) / minorCols;
    minors.forEach((it, i) => {
      const r = Math.floor(i / minorCols);
      const col = i % minorCols;
      // A short last row is centred.
      const inRow = Math.min(minorCols, minors.length - r * minorCols);
      const off = ((minorCols - inRow) * (cw + 16)) / 2;
      minorCard(o, ctx, weekendInfo(ctx, it.state, it), X + off + col * (cw + 16), my + LABEL_H + r * (minorRowH + 16), cw, minorRowH);
    });
  }
  o.push('</svg>');
  const map = ctx.matched && input.palette ? upcomingRecolor(input.palette) : null;
  const svg = fixImages(map ? recolor(o.join('\n'), map) : o.join('\n'));
  return { pages: [{ name: input.title || 'This Weekend', svg, width: W, height: H }], warnings, layout: 'feature' };
}
