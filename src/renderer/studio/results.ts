// src/renderer/studio/results.ts
//
// Top 8 Results: the champion big on the left (full art, placement, name,
// points and what they qualified for), 2nd–7th as rows on the right. The
// plate looks (GBVS silver bars, AWT rankings) draw rows as a placement
// plate and a bar like your standings; Tokon paper draws team diamonds.
import type { StudioArt, StudioPlayer } from '../../shared/studio';
import {
  background,
  card,
  cardEdge,
  chroma,
  defs,
  diamondTeam,
  fitSize,
  fitText,
  footer,
  framedArt,
  H,
  Ids,
  image,
  logo,
  pill,
  placement,
  plate,
  plateInk,
  svgOpen,
  tall,
  teamArt,
  textEl,
  titleBlock,
  uniformText,
  W,
  widthOf,
  type Backdrop,
  type Theme,
  inRegion,
  tweakRect,
  mix,
} from './kit';
import { fixImages } from './svgfix';

export interface ResultsInput {
  theme: Theme;
  /** Players with placement "1st"…"7th" (any order). */
  players: StudioPlayer[];
  /** Art by player index: the main first, then the rest of the team. */
  art: Record<number, StudioArt[]>;
  flags: Record<number, string>;
  notes: Record<string, string>;
  tournament: string;
  game: string;
  gameShort: string;
  date: string;
  entrants: number;
  title: string;
  hashtags: string[];
  showPoints: boolean;
  logos: { tournament?: string; game?: string; tour?: string; afgc?: string; light?: { tournament?: boolean; game?: boolean; tour?: boolean } };
  backdrop: Backdrop;
  fontsCss: string;
  /** Champion graphic style: '' (panel), split, poster, banner, marquee. */
  championStyle?: string;
  /** Top 8 Results style: '' (standard) or podium. */
  resultsStyle?: string;
}

const placeNum = (p?: string) => parseInt(p || '0', 10) || 99;
const charLine = (p: StudioPlayer) => (p.characters?.length ? p.characters : p.character ? [p.character] : []).filter(Boolean).map((c) => c.replace(/\s*\(\d\)$/, '')).join(' / ').toUpperCase();

export function buildResults(inp: ResultsInput): string {
  return fixImages(uniformText(() => drawResults(inp)));
}

/** Champion: the winner alone — big art on the right, "CHAMPION" and the event on the left, their panel below. */
export function buildChampion(inp: ResultsInput): string {
  return fixImages(uniformText(() => drawChampion(inp)));
}

function drawChampion(inp: ResultsInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o: string[] = [svgOpen(inp.fontsCss), defs(t)];
  background(o, t, inp.backdrop);
  const order = inp.players.map((p, i) => ({ p, i })).sort((a, b) => placeNum(a.p.placement) - placeNum(b.p.placement));
  const champ = order.find((x) => placeNum(x.p.placement) === 1) || order[0];
  const style = inp.championStyle || '';
  if (champ && style && style !== 'panel') {
    const art = (inp.art[champ.i] || []).filter((a) => a?.url);
    if (style === 'split') champSplit(o, t, ids, inp, champ.p, champ.i, art);
    else if (style === 'poster') champPoster(o, t, ids, inp, champ.p, champ.i, art);
    else if (style === 'banner') champBanner(o, t, ids, inp, champ.p, champ.i, art);
    else champMarquee(o, t, ids, inp, champ.p, champ.i, art);
    o.push('</svg>');
    return o.join('\n');
  }
  const paper = t.id === 'tokonpaper';
  const inset = paper ? 70 : 0;
  const LX = 80 + inset;
  const LW = 780 - inset;

  // The winner's art, big on the right (a team side by side).
  const art = champ ? (inp.art[champ.i] || []).filter((a) => a?.url) : [];
  // Tokon paper with a team: the full team art replaces the diamond of faces, so the name goes in
  // a narrow column at the left and the team gets the room.
  const teamWide = paper && art.length > 1;
  const colLeft = teamWide ? 430 : LW;
  if (art.length) {
    const clip = ids.next('ch');
    o.push(`<clipPath id="${clip}"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath>`);
    const cx = 1290;
    const glow = t.id === 'evo' ? t.c.accent2 : t.id === 'awt' || t.id === 'awtrank' ? (t.matched ? t.c.accent : '#ff2a2a') : t.c.accent;
    o.push(`<ellipse cx="${cx}" cy="560" rx="560" ry="440" fill="${glow}" opacity="${t.light ? 0.05 : 0.07}" filter="url(#kGlow)"/>`);
    if (art.length > 1) {
      // A team: everyone side by side across the right, each in their own column (main first,
      // a little bigger), so nobody covers anybody.
      const team = art.slice(0, 4);
      const n = team.length;
      const x0 = LX + colLeft + 20;
      const x1 = W - 30;
      const colW = (x1 - x0) / n;
      const order = team.map((a, k) => ({ a, k })).reverse(); // main drawn last (on top where columns touch)
      for (const { a, k } of order) {
        const main = k === 0;
        const top = main ? 30 : 80;
        // wide boxes: the pictures have see-through margins, so neighbours only touch at the edges
        const w = colW * (n === 2 ? 1.35 : n === 3 ? (main ? 2.0 : 1.8) : main ? 2.75 : 2.5);
        const b = tweakRect(x0 + colW * (k + 0.5) - w / 2, top, w, H - 40 - top, 'champion');
        o.push(image(a.url, b.x, b.y, b.w, b.h, { fit: 'meet', align: 'xMidYMax', clip, id: main ? 'ChampionArt' : `TeamArt${k}`, art: true }));
      }
    } else {
      const b = tweakRect(cx - 720, 40, 1440, H - 40, 'champion');
      o.push(image(art[0].url, b.x, b.y, b.w, b.h, { fit: 'meet', align: 'xMidYMax', clip, id: 'ChampionArt', art: true }));
    }
    o.push(`<rect x="0" y="${H - 360}" width="${W}" height="360" fill="url(#kShade)"/>`);
  }

  const sub = [inp.date, inp.entrants ? `${inp.entrants} ENTRANTS` : ''].filter(Boolean).join('  ·  ');
  const kicker = [inp.tournament, inp.gameShort || inp.game].filter(Boolean).join('  ·  ');
  titleBlock(o, t, LX, 44 + inset * 0.4, LW, kicker, inp.title || 'CHAMPION', sub);
  if (inp.logos.tournament) o.push(logo(t, inp.logos.tournament, LX, 300 + inset * 0.3, Math.min(560, colLeft), teamWide ? 200 : 230, inp.logos.light?.tournament, { align: 'xMinYMid', id: 'TournamentLogo' }));

  if (champ) {
    if (teamWide) championStack(o, t, inp, champ.p, champ.i, LX, colLeft);
    else if (paper) championDiamond(o, t, ids, inp, champ.p, champ.i, LX, LW);
    else if (t.plates) championPlate(o, t, ids, inp, champ.p, champ.i, LX, 790, LW, 190);
    else championPanel(o, t, ids, inp, champ.p, champ.i, LX, 760, LW, 230);
  }

  const tags = inp.hashtags.filter(Boolean).join('  ·  ');
  footer(o, t, { afgc: inp.logos.afgc, tour: inp.logos.tour, game: inp.logos.game, light: inp.logos.light }, '', tags);
  o.push('</svg>');
  return o.join('\n');
}

function drawResults(inp: ResultsInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o: string[] = [svgOpen(inp.fontsCss), defs(t)];
  background(o, t, inp.backdrop);
  if (inp.resultsStyle === 'podium') {
    podium(o, t, ids, inp);
    o.push('</svg>');
    return o.join('\n');
  }

  const order = inp.players.map((p, i) => ({ p, i })).sort((a, b) => placeNum(a.p.placement) - placeNum(b.p.placement));
  const champ = order.find((x) => placeNum(x.p.placement) === 1) || order[0];
  const rest = order.filter((x) => x !== champ).slice(0, 7);
  const paper = t.id === 'tokonpaper';
  const inset = paper ? 70 : 0;

  // Champion art bleeds from the left edge, behind everything on that side.
  const LX = 60 + inset;
  const LW = 820 - inset;
  const champArt = champ ? (inp.art[champ.i] || []).filter((a) => a?.url) : [];
  if (champ && champArt.length && !paper) {
    const clip = ids.next('ca');
    // The whole width: the 2nd–7th rows are drawn on top, so art that runs right goes behind them instead of being cut off.
    o.push(`<clipPath id="${clip}"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath>`);
    if (t.id === 'evo') o.push(`<ellipse cx="${LX + LW / 2}" cy="560" rx="420" ry="380" fill="${t.c.accent2}" opacity="0.18" filter="url(#kGlow)"/>`);
    if (t.id === 'awt' || t.id === 'awtrank') o.push(`<ellipse cx="${LX + LW / 2}" cy="600" rx="430" ry="400" fill="${t.matched ? t.c.accent : '#ff2a2a'}" opacity="${t.id === 'awtrank' ? 0.12 : 0.18}" filter="url(#kGlow)"/>`);
    // The rest of a team stands behind the main, smaller and darker.
    const others = champArt.slice(1, 4);
    others.forEach((a, k) => {
      const side = k % 2 === 0 ? -1 : 1;
      const step = Math.floor(k / 2) + 1;
      const ox = side * 250 * step;
      const b = tweakRect(-40 + ox * 0.9, 300 + step * 30, LX + LW + 80, H - 300 - step * 30, 'champion');
      o.push(`<g opacity="0.55">${image(a.url, b.x, b.y, b.w, b.h, { fit: 'meet', align: 'xMidYMax', clip, art: true })}</g>`);
    });
    if (others.length) o.push(`<rect x="0" y="0" width="${LX + LW + 40}" height="${H}" fill="${t.light ? '#ffffff' : '#000000'}" opacity="0.18" clip-path="url(#${clip})"/>`);
    // 1st place: your zoom and move for the champion (graphic settings > Character art).
    const cb = tweakRect(-40, 236, LX + LW + 80, H - 236, 'champion');
    o.push(image(champArt[0].url, cb.x, cb.y, cb.w, cb.h, { fit: 'meet', align: 'xMidYMax', clip, id: 'ChampionArt', art: true }));
    o.push(`<rect x="0" y="${H - 420}" width="${W}" height="420" fill="url(#kShade)"/>`);
  }

  // Header (left column) and tournament logo (top right).
  const sub = [inp.date, inp.entrants ? `${inp.entrants} ENTRANTS` : ''].filter(Boolean).join('  ·  ');
  const kicker = [inp.tournament, inp.gameShort || inp.game].filter(Boolean).join('  ·  ');
  titleBlock(o, t, LX, 44 + inset * 0.4, LW, kicker, inp.title || 'TOP 8 RESULTS', sub);

  // Champion at the bottom left.
  if (champ) {
    if (paper) championDiamond(o, t, ids, inp, champ.p, champ.i, LX, LW);
    else if (t.plates) championPlate(o, t, ids, inp, champ.p, champ.i, LX, 790, LW, 190);
    else championPanel(o, t, ids, inp, champ.p, champ.i, LX, 760, LW, 230);
  }

  // Rows 2nd–7th on the right.
  const RX = 940;
  const RW = W - 60 - inset - RX;
  if (inp.logos.tournament) o.push(logo(t, inp.logos.tournament, RX, 34 + inset * 0.4, RW, 150, inp.logos.light?.tournament, { align: 'xMaxYMid', id: 'TournamentLogo' }));
  // Rows are always the same height, so the character boxes keep one size: under the logo when
  // there is one, otherwise centred down the right side.
  const rowH = paper ? 92 : t.plates ? 96 : 100;
  const gap = paper ? 11 : t.plates ? 17 : 13;
  const block = 7 * rowH + 6 * gap;
  const top = inp.logos.tournament ? 218 + inset * 0.3 : Math.round((paper ? 140 : 70) + ((paper ? 950 : 996) - (paper ? 140 : 70) - block) / 2);
  const anyArt = rest.some((x) => (inp.art[x.i] || []).some((a) => a?.url));
  rest.forEach((x, k) => {
    const y = top + k * (rowH + gap);
    if (paper) paperRow(o, t, ids, inp, x.p, x.i, k, RX, y, RW, rowH);
    else if (t.plates) plateRow(o, t, ids, inp, x.p, x.i, RX, y, RW, rowH, anyArt);
    else row(o, t, ids, inp, x.p, x.i, RX, y, RW, rowH);
  });

  const tags = inp.hashtags.filter(Boolean).join('  ·  ');
  footer(o, t, { afgc: inp.logos.afgc, tour: inp.logos.tour, game: inp.logos.game, light: inp.logos.light }, '', tags);
  o.push('</svg>');
  return o.join('\n');
}

function championPanel(o: string[], t: Theme, ids: Ids, inp: ResultsInput, p: StudioPlayer, i: number, x: number, y: number, w: number, h: number) {
  o.push('<g id="Champion">');
  const n = placeNum(p.placement);
  const suffix = (p.placement || '1st').replace(/^\d+/, '') || 'st';
  const big = tall(t.number) ? 170 : 140;
  placement(o, t, x, y - 18, n, suffix, big, true);
  card(o, t, ids, x, y, w, h, { strong: t.id !== 'gbvsbars' });
  const note = inp.notes[p.placement || '1st'] || '';
  const flag = inp.flags[i];
  const name = (p.name || '').toUpperCase();
  const nameSize = tall(t.player) ? 92 : 72;
  const nx = x + 32 + (t.slant ? t.slant * h * 0.5 : 0);
  const nameMax = w - 64 - (flag ? 76 : 0) - (t.slant ? t.slant * h : 0);
  const ns = fitSize(t.player, name, nameMax, nameSize);
  const ny = y + 40 + ns * 0.8;
  if (flag) o.push(image(flag, nx, ny - ns * 0.62, 64, ns * 0.62, { fit: 'meet', align: 'xMinYMid' }));
  const fill = t.id === 'gbvs' ? 'url(#kSilver)' : t.light ? t.c.accent2 : t.c.cardText;
  o.push(textEl(t.player, nx + (flag ? 76 : 0), ny, name, ns, fill, { id: 'ChampionName' }));
  const line = [p.social || '', charLine(p)].filter(Boolean).join('  ·  ');
  if (line) o.push(fitText(t.label, nx, ny + 38, line, w - 64, 19, 12, t.c.cardMuted));
  pills(o, t, inp, p, note, nx, y + h - 52);
  cardEdge(o, t, x, y, w, h, true);
  o.push('</g>');
}

function pills(o: string[], t: Theme, inp: ResultsInput, p: StudioPlayer, note: string, x: number, y: number) {
  const extras = [note.toUpperCase(), inp.showPoints && p.points ? `+${p.points} PTS` : ''].filter(Boolean);
  let px = x;
  extras.forEach((e, k) => {
    px += pill(o, t, px, y, e, { size: 17, alt: k > 0 }) + 12;
  });
}

/* ───────────── champion styles ───────────── */

const stroke = (color: string, width: number) => ` stroke="${color}" stroke-width="${width}" stroke-linejoin="round" paint-order="stroke"`;
const ink = (t: Theme) => (t.light ? '#ffffff' : '#000000');
const onBg = (t: Theme) => t.c.text;

/** The champion's art (and the rest of their team behind, darker) in a box, with your zoom and move. */
function champArt(o: string[], ids: Ids, art: StudioArt[], x: number, y: number, w: number, h: number, align = 'xMidYMid') {
  if (!art.length) return;
  const clip = ids.next('cs');
  o.push(`<clipPath id="${clip}"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath>`);
  art.slice(1, 4).forEach((a, k) => {
    const side = k % 2 === 0 ? -1 : 1;
    const step = Math.floor(k / 2) + 1;
    const b = tweakRect(x + side * w * 0.24 * step, y + h * 0.08 * step, w, h - h * 0.08 * step, 'champion');
    o.push(`<g opacity="0.5">${image(a.url, b.x, b.y, b.w, b.h, { fit: 'meet', align, clip, art: true })}</g>`);
  });
  const b = tweakRect(x, y, w, h, 'champion');
  o.push(image(art[0].url, b.x, b.y, b.w, b.h, { fit: 'meet', align, clip, id: 'ChampionArt', art: true }));
}

function cornerLogos(o: string[], t: Theme, inp: ResultsInput, eventCorner: 'tl' | 'bl' | 'none') {
  if (eventCorner === 'bl' && inp.logos.tournament) o.push(logo(t, inp.logos.tournament, 44, H - 190, 300, 150, inp.logos.light?.tournament, { align: 'xMinYMax', id: 'TournamentLogo' }));
  if (eventCorner === 'tl' && inp.logos.tournament) o.push(logo(t, inp.logos.tournament, 54, 44, 340, 150, inp.logos.light?.tournament, { align: 'xMinYMin', id: 'TournamentLogo' }));
  if (inp.logos.afgc) o.push(image(inp.logos.afgc, W - 250, H - 96, 196, 56, { align: 'xMaxYMax' }));
}

const gameTitle = (inp: ResultsInput) => (inp.game || inp.gameShort || '').toUpperCase();

/** Split: art filling the left two thirds; event and tour logos stacked on the left; game logo, CHAMPION and the name on the right over a rule. */
function champSplit(o: string[], t: Theme, ids: Ids, inp: ResultsInput, p: StudioPlayer, i: number, art: StudioArt[]) {
  champArt(o, ids, art, -120, -60, 1360, H + 120);
  const v = ids.next('vg');
  o.push(`<radialGradient id="${v}" cx="50%" cy="50%" r="75%"><stop offset="55%" stop-color="${ink(t)}" stop-opacity="0"/><stop offset="100%" stop-color="${ink(t)}" stop-opacity="0.6"/></radialGradient>`);
  o.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="url(#${v})"/>`);
  // Behind the right column so the text reads over the art.
  const g = ids.next('rg');
  o.push(`<linearGradient id="${g}" x1="0" x2="1"><stop offset="0" stop-color="${ink(t)}" stop-opacity="0"/><stop offset="1" stop-color="${ink(t)}" stop-opacity="0.55"/></linearGradient>`);
  o.push(`<rect x="${W - 1000}" y="0" width="1000" height="${H}" fill="url(#${g})"/>`);
  if (inp.logos.tournament) o.push(logo(t, inp.logos.tournament, 70, 170, 360, 200, inp.logos.light?.tournament, { id: 'TournamentLogo' }));
  if (inp.logos.tour) o.push(logo(t, inp.logos.tour, 70, 470, 360, 200, inp.logos.light?.tour));
  const cx = 1460;
  if (inp.logos.game) o.push(logo(t, inp.logos.game, cx - 340, 170, 680, 220, inp.logos.light?.game, { id: 'GameLogo' }));
  else o.push(fitText(t.display, cx, 330, gameTitle(inp), 760, 80, 40, onBg(t), 'middle'));
  o.push(textEl(t.display, cx, 500, inp.title || 'CHAMPION', fitSize(t.display, inp.title || 'CHAMPION', 700, 120), onBg(t), { anchor: 'middle', id: 'ChampionTitle' }));
  const name = (p.name || '').toUpperCase();
  const ns = fitSize(t.player, name, 900, 300);
  o.push(textEl(t.player, cx, 960, name, ns, onBg(t), { anchor: 'middle', id: 'ChampionName', extra: stroke(ink(t), 6) }));
  o.push(`<rect x="${cx - 610}" y="985" width="1220" height="5" fill="${onBg(t)}"/>`);
  const flag = inp.flags[i];
  const sub = [charLine(p), inp.date].filter(Boolean).join('  ·  ');
  if (flag) o.push(image(flag, cx - 610, 1004, 54, 34, { fit: 'meet', align: 'xMinYMid' }));
  if (sub) o.push(fitText(t.label, cx - 610 + (flag ? 66 : 0), 1032, sub, 1100, 24, 14, t.c.muted));
}

/** Poster: art on the left, the game name in big accent letters, a giant faded CHAMPION behind, the name huge. */
function champPoster(o: string[], t: Theme, ids: Ids, inp: ResultsInput, p: StudioPlayer, i: number, art: StudioArt[]) {
  const cx = 1400;
  const title = inp.title || 'CHAMPION';
  o.push(textEl(t.display, cx, 500, title, fitSize(t.display, title, 980, 260), t.c.accent, { anchor: 'middle', id: 'ChampionTitle', extra: ' opacity="0.28"' }));
  champArt(o, ids, art, -80, -30, 1180, H + 60, 'xMidYMax');
  const words = gameTitle(inp).split(/\s+/).filter(Boolean);
  const half = Math.ceil(words.length / 2);
  const lines = words.length > 2 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : [words.join(' ')];
  const gs = Math.min(...lines.map((l) => fitSize(t.display, l, 860, 120)));
  lines.forEach((l, k) => o.push(textEl(t.display, cx, 150 + k * gs * 1.02, l, gs, t.c.accent, { anchor: 'middle', extra: stroke(ink(t), 10) })));
  const name = (p.name || '').toUpperCase();
  const ns = fitSize(t.player, name, 860, 250);
  o.push(textEl(t.player, cx, 840, name, ns, t.c.accent, { anchor: 'middle', id: 'ChampionName', extra: stroke(ink(t), 14) }));
  const flag = inp.flags[i];
  const sub = [charLine(p), [inp.tournament, inp.date].filter(Boolean).join('  ·  ')].filter(Boolean).join('  ·  ');
  if (flag) o.push(image(flag, cx - 32, 880, 64, 40, { fit: 'meet' }));
  if (sub) o.push(fitText(t.label, cx, 960, sub, 860, 24, 14, onBg(t), 'middle'));
  cornerLogos(o, t, inp, 'bl');
}

/** Banner: art in the middle, a framed banner at the bottom with "<GAME> CHAMPION" over the name. */
function champBanner(o: string[], t: Theme, ids: Ids, inp: ResultsInput, p: StudioPlayer, i: number, art: StudioArt[]) {
  champArt(o, ids, art, 300, 20, 1320, 1000, 'xMidYMax');
  const bx = 200;
  const bw = W - 400;
  const by = 800;
  const bh = 200;
  const cut = 24;
  const path = `M${bx + cut} ${by} H${bx + bw - cut} L${bx + bw} ${by + cut} V${by + bh - cut} L${bx + bw - cut} ${by + bh} H${bx + cut} L${bx} ${by + bh - cut} V${by + cut} Z`;
  o.push(`<path d="${path}" fill="${t.light ? '#ffffff' : t.c.panel}" opacity="0.94"/>`);
  o.push(`<path d="${path}" fill="none" stroke="${t.c.cardText}" stroke-width="5"/>`);
  const line1 = `${gameTitle(inp)} ${inp.title || 'CHAMPION'}`.trim();
  o.push(fitText(t.label, W / 2, by + 58, line1, bw - 120, 38, 20, t.c.cardText, 'middle'));
  const name = (p.name || '').toUpperCase();
  const flag = inp.flags[i];
  const ns = fitSize(t.player, name, bw - 220, 100);
  const nw = widthOf(t.player, name, ns);
  const fx = W / 2 - nw / 2 - (flag ? 44 : 0);
  if (flag) o.push(image(flag, fx, by + bh - 30 - ns * 0.62, 70, ns * 0.62, { fit: 'meet', align: 'xMinYMid' }));
  o.push(textEl(t.player, W / 2 + (flag ? 44 : 0), by + bh - 30, name, ns, t.c.cardText, { anchor: 'middle', id: 'ChampionName' }));
  cornerLogos(o, t, inp, 'tl');
}

/* ───────────── Top 8 Results: podium (your CEO results) ───────────── */

const SILVER = ['#f4f6f8', '#c9ced6', '#8e959f', '#d9dde3'];
const BRONZE = ['#f2c39b', '#c7835a', '#7d4526', '#b8734a'];

function metal(o: string[], ids: Ids, stops: string[], vertical = true): string {
  const id = ids.next('mt');
  o.push(
    `<linearGradient id="${id}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${stops
      .map((c, k) => `<stop offset="${(k / (stops.length - 1)).toFixed(2)}" stop-color="${c}"/>`)
      .join('')}</linearGradient>`
  );
  return `url(#${id})`;
}

/**
 * Podium: the champion's art big on the left with a huge faded "1ST" behind and their
 * name on a gradient bar (socials on a tab under it); 2nd and 3rd as two big art
 * cards with silver / bronze strips; 4th–7th as rows with the art in the middle.
 */
function podium(o: string[], t: Theme, ids: Ids, inp: ResultsInput) {
  const order = inp.players.map((p, i) => ({ p, i })).sort((a, b) => placeNum(a.p.placement) - placeNum(b.p.placement));
  const champ = order.find((x) => placeNum(x.p.placement) === 1) || order[0];
  const rest = order.filter((x) => x !== champ).slice(0, 7);
  const hf = heavy(t);
  const nf = heavyName(t);
  const RX = 1096;
  const RW = W - 60 - RX;

  // Champion: "1ST" behind, art, logo, name bar.
  if (champ) {
    o.push(textEl(hf, 24, 850, '1ST', 300, t.c.accent, { extra: ' opacity="0.3"' }));
    const art = (inp.art[champ.i] || []).filter((a) => a?.url);
    const clip = ids.next('pc');
    o.push(`<clipPath id="${clip}"><rect x="0" y="0" width="${RX - 10}" height="${H}"/></clipPath>`);
    art.slice(1, 4).forEach((a, k) => {
      const b = tweakRect(-60 + (k % 2 ? 1 : -1) * 260 * (Math.floor(k / 2) + 1), 160, 1180, H - 160, 'champion');
      o.push(`<g opacity="0.5">${image(a.url, b.x, b.y, b.w, b.h, { fit: 'meet', align: 'xMidYMax', clip, art: true })}</g>`);
    });
    if (art[0]) {
      const b = tweakRect(-60, 40, 1180, H - 40, 'champion');
      o.push(image(art[0].url, b.x, b.y, b.w, b.h, { fit: 'meet', align: 'xMidYMax', clip, id: 'ChampionArt', art: true }));
    }
    if (inp.logos.tournament) o.push(logo(t, inp.logos.tournament, 46, 28, 320, 130, inp.logos.light?.tournament, { align: 'xMinYMin', id: 'TournamentLogo' }));
    const bx = 90;
    const by = 866;
    const bw = 900;
    const bh = 108;
    const bar = metal(o, ids, [mix(t.c.accent, '#ffffff', 0.45), t.c.accent, mix(t.c.accent, '#000000', 0.35), mix(t.c.accent, '#ffffff', 0.25)], false);
    o.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="10" fill="${bar}" stroke="${mix(t.c.accent, '#ffffff', 0.5)}" stroke-width="2"/>`);
    const name = (champ.p.name || '').toUpperCase();
    const flag = inp.flags[champ.i];
    const ns = fitSize(nf, name, bw - 80 - (flag ? 80 : 0), 72);
    const nw = widthOf(nf, name, ns);
    const ncx = bx + bw / 2 + (flag ? 40 : 0);
    if (flag) o.push(image(flag, ncx - nw / 2 - 80, by + bh / 2 - 22, 64, 44, { fit: 'meet' }));
    o.push(textEl(nf, ncx, by + bh / 2 + ns * 0.36, name, ns, '#ffffff', { anchor: 'middle', id: 'ChampionName', extra: stroke('#000000', 6) }));
    const line = [champ.p.social || '', charLine(champ.p), inp.showPoints && champ.p.points ? `+${champ.p.points} PTS` : ''].filter(Boolean).join('  ·  ');
    if (line) {
      o.push(`<rect x="${bx + 100}" y="${by + bh}" width="${bw - 200}" height="58" rx="8" fill="#0b0b0f" opacity="0.92"/>`);
      o.push(fitText(t.label, bx + bw / 2, by + bh + 38, line.toUpperCase(), bw - 240, 22, 12, t.c.accent, 'middle'));
    }
  }

  // 2nd and 3rd: two big cards.
  const top2 = rest.slice(0, 2);
  const cw = (RW - 16) / 2;
  const ch = 372;
  top2.forEach((x, k) => {
    const cx = RX + k * (cw + 16);
    const cy = 54;
    const n = placeNum(x.p.placement);
    const tone = n === 2 ? SILVER : BRONZE;
    const clip = ids.next('pk');
    o.push(`<clipPath id="${clip}"><rect x="${cx}" y="${cy}" width="${cw}" height="${ch}"/></clipPath>`);
    o.push(`<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" fill="${mix(t.c.panel.startsWith('#') ? t.c.panel : '#1a1a1a', '#000000', 0.2)}"/>`);
    const inner: string[] = [];
    inRegion('rows', () => teamArt(inner, t, ids, inp.art[x.i] || [], cx, cy, cw, ch - 82, { ax: 0.5 }));
    o.push(`<g clip-path="url(#${clip})">${inner.join('')}</g>`);
    const strip = metal(o, ids, tone, false);
    o.push(`<rect x="${cx}" y="${cy + ch - 82}" width="${cw}" height="82" fill="${strip}"/>`);
    const pf = metal(o, ids, tone);
    const label = String(n);
    const suf = (x.p.placement || '').replace(/^\d+/, '').toUpperCase() || 'TH';
    const ps = 96;
    o.push(textEl(hf, cx + 12, cy + ch - 92, label, ps, pf, { extra: stroke('#000000', 6) }));
    o.push(textEl(hf, cx + 16 + widthOf(hf, label, ps), cy + ch - 92, suf, ps * 0.5, pf, { extra: stroke('#000000', 4) }));
    const flag = inp.flags[x.i];
    const nm = (x.p.name || '').toUpperCase();
    const ns = fitSize(nf, nm, cw - 30 - (flag ? 44 : 0), 40);
    let nx = cx + 14;
    if (flag) {
      o.push(image(flag, nx, cy + ch - 62, 36, 24, { fit: 'meet', align: 'xMinYMid' }));
      nx += 44;
    }
    o.push(textEl(nf, nx, cy + ch - 36, nm, ns, '#15161a'));
    const sub = [x.p.social || '', inp.showPoints && x.p.points ? `+${x.p.points} PTS` : ''].filter(Boolean).join('  ·  ');
    if (sub) o.push(fitText(t.label, cx + 14, cy + ch - 12, sub.toUpperCase(), cw - 28, 14, 10, '#2b2d33'));
    o.push(`<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" fill="none" stroke="${mix(tone[0], '#000000', 0.2)}" stroke-width="3"/>`);
  });

  // 4th–7th: rows.
  const rows = rest.slice(2);
  const rh = 106;
  const gap = 12;
  rows.forEach((x, k) => {
    const y = 54 + ch + 14 + k * (rh + gap);
    const clip = ids.next('pr');
    o.push(`<clipPath id="${clip}"><rect x="${RX}" y="${y}" width="${RW}" height="${rh}"/></clipPath>`);
    o.push(`<rect x="${RX}" y="${y}" width="${RW}" height="${rh}" fill="#120d08" opacity="0.88" stroke="${mix(t.c.accent, '#000000', 0.2)}" stroke-width="2"/>`);
    const ax = RX + 150;
    const aw = 300;
    const arts = inp.art[x.i] || [];
    if (arts.some((a) => a?.url)) {
      const mask = ids.next('pm');
      const g = ids.next('pg');
      o.push(`<linearGradient id="${g}" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.2"/><stop offset="0.2" stop-color="#fff"/><stop offset="0.7" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`);
      o.push(`<mask id="${mask}"><rect x="${ax}" y="${y}" width="${aw}" height="${rh}" fill="url(#${g})"/></mask>`);
      const inner: string[] = [];
      inRegion('rows', () => teamArt(inner, t, ids, arts, ax, y, aw, rh, { ax: 0.5 }));
      o.push(`<g clip-path="url(#${clip})"><g mask="url(#${mask})">${inner.join('')}</g></g>`);
    }
    const n = placeNum(x.p.placement);
    const suf = (x.p.placement || '').replace(/^\d+/, '').toUpperCase() || 'TH';
    const ps = 70;
    o.push(textEl(hf, RX + 16, y + rh / 2 + ps * 0.36, String(n), ps, '#ffffff'));
    o.push(textEl(hf, RX + 20 + widthOf(hf, String(n), ps), y + rh / 2 + ps * 0.36, suf, ps * 0.5, '#ffffff'));
    const nm = (x.p.name || '').toUpperCase();
    const flag = inp.flags[x.i];
    const nx = RX + RW - 20;
    const maxW = RW - (ax + aw - RX) - 20;
    const ns = fitSize(nf, nm, maxW - (flag ? 44 : 0), 44);
    o.push(textEl(nf, nx, y + 54, nm, ns, '#ffffff', { anchor: 'end' }));
    if (flag) o.push(image(flag, nx - widthOf(nf, nm, ns) - 46, y + 54 - 26, 36, 24, { fit: 'meet', align: 'xMaxYMid' }));
    const sub = [x.p.social || '', inp.showPoints && x.p.points ? `+${x.p.points} PTS` : ''].filter(Boolean).join('  ·  ');
    if (sub) o.push(fitText(t.label, nx, y + 84, sub.toUpperCase(), maxW, 15, 10, mix(t.c.accent, '#ffffff', 0.3), 'end'));
  });
}

/** A heavy font for the big words: the theme's display font, or Montserrat Black when that one is thin (GBVS Marcellus). */
function heavy(t: Theme): Theme['display'] {
  const thick = t.display.weight >= 700 || ['anton', 'bebas', 'barlow'].includes(t.display.key);
  return thick ? t.display : { css: "'Montserrat', 'Arial Black', sans-serif", key: 'montserrat900', weight: 900, spacing: 0 };
}
const heavyName = (t: Theme): Theme['player'] => (t.player.weight >= 700 || ['anton', 'bebas', 'barlow'].includes(t.player.key) ? t.player : heavy(t));

/**
 * Marquee (your CEO champion graphics): the game name small at the top, a giant CHAMPION
 * under it filled behind the art and outlined in front of it, so the character bursts
 * through; the name huge at the bottom with an outline; event logo bottom left.
 */
function champMarquee(o: string[], t: Theme, ids: Ids, inp: ResultsInput, p: StudioPlayer, i: number, art: StudioArt[]) {
  const f = heavy(t);
  const title = (inp.title || 'CHAMPION').toUpperCase();
  const ts = fitSize(f, title, W - 80, 330);
  const capTop = 112;
  const base = capTop + ts * 0.72;
  const g = ids.next('mf');
  o.push(`<linearGradient id="${g}" x1="0" y1="${capTop}" x2="0" y2="${base}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="0.25" stop-color="${t.c.accent}"/><stop offset="1" stop-color="${t.c.accent}"/></linearGradient>`);
  const sf = ids.next('msh');
  o.push(`<filter id="${sf}" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="6" stdDeviation="14" flood-color="#000000" flood-opacity="0.7"/></filter>`);
  const titleEl = textEl(f, W / 2, base, title, ts, `url(#${g})`, { anchor: 'middle', id: 'ChampionTitle', extra: ` stroke="${mix(t.c.accent, '#000000', 0.35)}" stroke-width="4" paint-order="stroke"` });
  // CHAMPION sits wholly behind the art (no outline over the character), and the art
  // gets a soft dark shadow so it lifts off the letters wherever they overlap.
  o.push(titleEl);
  o.push(`<g filter="url(#${sf})">`);
  champArt(o, ids, art, 140, capTop + 30, W - 280, H - capTop - 30, 'xMidYMax');
  o.push('</g>');
  o.push(fitText(f, W / 2, 84, gameTitle(inp), 1500, 54, 26, '#ffffff', 'middle', stroke(t.light ? t.c.accent2 : '#000000', 7)));
  const sh = ids.next('ms');
  o.push(`<linearGradient id="${sh}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000000" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.65"/></linearGradient>`);
  o.push(`<rect x="0" y="${H - 360}" width="${W}" height="360" fill="url(#${sh})"/>`);
  const nf = heavyName(t);
  const name = (p.name || '').toUpperCase();
  const flag = inp.flags[i];
  const ns = fitSize(nf, name, 1400 - (flag ? 120 : 0), 220);
  const nw = widthOf(nf, name, ns);
  const ny = H - 66;
  const nx = W / 2 + (flag ? 55 : 0);
  if (flag) o.push(image(flag, nx - nw / 2 - 120, ny - ns * 0.62, 96, ns * 0.5, { fit: 'meet', align: 'xMaxYMid' }));
  o.push(textEl(nf, nx, ny, name, ns, '#ffffff', { anchor: 'middle', id: 'ChampionName', extra: stroke(t.c.accent, 12) }));
  cornerLogos(o, t, inp, 'bl');
}

/** Plate looks: a big "1ST" plate and a bar with the name. */
function championPlate(o: string[], t: Theme, ids: Ids, inp: ResultsInput, p: StudioPlayer, i: number, x: number, y: number, w: number, h: number) {
  o.push('<g id="Champion">');
  const pw = 190;
  plate(o, t, x, y, pw, h, 'q');
  const suffix = (p.placement || '1st').replace(/^\d+/, '').toUpperCase() || 'ST';
  const num = String(placeNum(p.placement));
  const ps = 150;
  const nw = widthOf(t.number, num, ps);
  const sw = widthOf(t.number, suffix, ps * 0.42);
  const px = x + (pw - nw - sw - 6) / 2;
  o.push(textEl(t.number, px, y + h / 2 + ps * 0.36, num, ps, plateInk(t, 'q')));
  o.push(textEl(t.number, px + nw + 6, y + h / 2 + ps * 0.36 - ps * 0.42, suffix, ps * 0.42, plateInk(t, 'q')));
  const bx = x + pw;
  const bw = w - pw;
  // Not the green "qualified" bar of the GBVS silver look: that colour is for the leaderboard only.
  card(o, t, ids, bx, y, bw, h, { strong: t.id !== 'gbvsbars' });
  const note = inp.notes[p.placement || '1st'] || '';
  const flag = inp.flags[i];
  const name = (p.name || '').toUpperCase();
  const nx = bx + 28;
  // A sponsor sits on its own line above the name, so the name starts lower (and is never taller than the room left).
  const top = p.sponsor ? 52 : 22;
  const ns = Math.min(fitSize(t.player, name, bw - 56 - (flag ? 70 : 0), 104), Math.max(40, (h - top - 32 - 50) / 0.72));
  const ny = y + top + ns * 0.72;
  if (flag) o.push(image(flag, nx, ny - ns * 0.6, 58, ns * 0.6, { fit: 'meet', align: 'xMinYMid' }));
  if (p.sponsor) o.push(fitText(t.player, nx + (flag ? 70 : 0), y + 42, p.sponsor.toUpperCase(), bw - 80, 28, 16, t.c.accent2));
  o.push(textEl(t.player, nx + (flag ? 70 : 0), ny, name, ns, t.c.cardText, { id: 'ChampionName' }));
  const line = [p.social || '', charLine(p)].filter(Boolean).join('  ·  ');
  if (line) o.push(fitText(t.pointsFont, nx, ny + 32, line, bw - 56, 18, 11, t.c.cardMuted));
  pills(o, t, inp, p, note, nx, y + h - 46);
  o.push('</g>');
}

/** Tokon paper: the champion's team in a big diamond, "1ST" stamped beside it. */
/** Tokon paper, a team: 1ST, the name label and the social stacked at the left (no diamond). */
function championStack(o: string[], t: Theme, inp: ResultsInput, p: StudioPlayer, i: number, x: number, w: number) {
  o.push('<g id="Champion">');
  const suffix = (p.placement || '1st').replace(/^\d+/, '').toUpperCase() || 'ST';
  const num = String(placeNum(p.placement));
  const py = 700;
  chroma(o, t.number, x, py, num, 160, '#050505', '#4838f0', '#f83830');
  chroma(o, t.number, x + widthOf(t.number, num, 160) + 8, py - 72, suffix, 66, '#050505', '#4838f0', '#f83830');
  const name = (p.name || '').toUpperCase();
  const size = fitSize(t.player, name, w - 44, 72);
  const lw = Math.min(w, Math.max(220, widthOf(t.player, name, size) + 44));
  const ly = py + 28;
  o.push(`<rect x="${x}" y="${ly}" width="${lw}" height="80" fill="${t.c.accent}"/>`);
  o.push(textEl(t.player, x + 22, ly + 40 + size * 0.35, name, size, t.c.onAccent, { id: 'ChampionName' }));
  const flag = inp.flags[i];
  const note = inp.notes[p.placement || '1st'] || '';
  const extras = [p.social || '', note.toUpperCase(), inp.showPoints && p.points ? `+${p.points} PTS` : ''].filter(Boolean).join('  ·  ');
  let ex = x;
  if (flag) {
    o.push(image(flag, ex, ly + 94, 36, 24, { fit: 'meet', align: 'xMinYMid' }));
    ex += 46;
  }
  if (extras) o.push(fitText(t.label, ex, ly + 114, extras, w - (ex - x), 24, 13, t.c.text));
  o.push('</g>');
}

function championDiamond(o: string[], t: Theme, ids: Ids, inp: ResultsInput, p: StudioPlayer, i: number, x: number, w: number) {
  o.push('<g id="Champion">');
  const r = 236;
  const cx = x + w / 2 + 30;
  const cy = 300 + r;
  inRegion('champion', () => diamondTeam(o, ids, inp.art[i] || [], cx, cy, r, t.c.accent, '#efe6da', 7));
  const suffix = (p.placement || '1st').replace(/^\d+/, '').toUpperCase() || 'ST';
  chroma(o, t.number, x, cy - 40, String(placeNum(p.placement)), 170, '#050505', '#4838f0', '#f83830');
  chroma(o, t.number, x + widthOf(t.number, String(placeNum(p.placement)), 170) + 8, cy - 112, suffix, 70, '#050505', '#4838f0', '#f83830');
  // name label under the diamond
  const name = (p.name || '').toUpperCase();
  const size = fitSize(t.player, name, w - 80, 70);
  const lw = Math.max(240, widthOf(t.player, name, size) + 44);
  const ly = cy + r + 14;
  o.push(`<rect x="${cx - lw / 2}" y="${ly}" width="${lw}" height="78" fill="${t.c.accent}"/>`);
  o.push(textEl(t.player, cx, ly + 39 + size * 0.35, name, size, t.c.onAccent, { anchor: 'middle', id: 'ChampionName' }));
  const flag = inp.flags[i];
  const note = inp.notes[p.placement || '1st'] || '';
  const extras = [p.social || '', note.toUpperCase(), inp.showPoints && p.points ? `+${p.points} PTS` : ''].filter(Boolean).join('  ·  ');
  if (extras || flag) {
    const ew = extras ? Math.min(w - 60, widthOf(t.label, extras, 24)) : 0;
    let ex = cx - (ew + (flag ? 44 : 0)) / 2;
    if (flag) {
      o.push(image(flag, ex, ly + 90, 36, 24, { fit: 'meet', align: 'xMinYMid' }));
      ex += 44;
    }
    if (extras) o.push(fitText(t.label, ex, ly + 110, extras, w - 60, 24, 14, t.c.text));
  }
  o.push('</g>');
}

function row(o: string[], t: Theme, ids: Ids, inp: ResultsInput, p: StudioPlayer, i: number, x: number, y: number, w: number, h: number) {
  o.push(`<g id="Place_${p.placement || ''}">`);
  const box = card(o, t, ids, x, y, w, h);
  const s = t.slant * h;
  // Character strip, faded towards the name.
  // One character: a 560x100 strip. A team: 400x100 split equally (200 / 133 / 100 each), with
  // the fade carried a little past it so the last one still shows.
  const artX = x + 150;
  const arts = inp.art[i] || [];
  if (arts.some((a) => a?.url)) {
    const mask = ids.next('mk');
    const n = Math.min(4, arts.filter((a) => a?.url).length);
    const aw = n > 1 ? 4 * h : 5.6 * h;
    const fade = n > 1 ? aw * 1.25 : aw;
    o.push(`<mask id="${mask}"><rect x="${artX}" y="${y}" width="${fade}" height="${h}" fill="url(#kFadeR)"/></mask>`);
    const inner: string[] = [];
    inRegion('rows', () => {
      if (n === 1) inner.push(framedArt(arts.find((a) => a?.url), artX, y, aw, h, '', undefined, { ax: 0.32 }));
      else teamArt(inner, t, ids, arts, artX, y, aw, h);
    });
    o.push(`<g clip-path="url(#${box.clip})"><g mask="url(#${mask})">${inner.join('')}</g></g>`);
  }
  // Placement
  const n = placeNum(p.placement);
  const suffix = (p.placement || '').replace(/^\d+/, '');
  const ps = tall(t.number) ? h * 0.66 : h * 0.54;
  const py = y + h * 0.5 + ps * 0.36 - (inp.showPoints && p.points ? h * 0.1 : 0);
  placement(o, t, x + 24 + s * 0.5, py, n, suffix, ps);
  // Points under the placement, so they never collide with the name.
  if (inp.showPoints && p.points) o.push(textEl(t.label, x + 26 + s * 0.2, y + h * 0.86, `+${p.points} PTS`, Math.min(15, h * 0.14), t.c.accent));
  // Name, social (right aligned)
  const rx = x + w - 26 - (t.slant ? s * 0.25 : 0);
  const name = (p.name || '').toUpperCase();
  const flag = inp.flags[i];
  const nameSize = tall(t.player) ? h * 0.42 : h * 0.33;
  const maxW = w * 0.5;
  const ns = fitSize(t.player, name, maxW, nameSize);
  const ny = y + h * 0.56;
  // a soft backing so names read over the art
  o.push(`<rect x="${x + w * 0.38}" y="${y + 1}" width="${w * 0.62 - 1}" height="${h - 2}" fill="url(#kBack)" opacity="${t.light ? 0.7 : 0.45}" clip-path="url(#${box.clip})"/>`);
  o.push(textEl(t.player, rx, ny, name, ns, t.c.cardText, { anchor: 'end' }));
  const nw = widthOf(t.player, name, ns);
  if (flag) o.push(image(flag, rx - nw - 14 - 40, ny - ns * 0.6, 40, ns * 0.6, { fit: 'meet', align: 'xMaxYMid' }));
  const line = [p.social || '', inp.notes[p.placement || ''] ? inp.notes[p.placement || ''].toUpperCase() : ''].filter(Boolean).join('  ·  ');
  if (line) o.push(fitText(t.label, rx, ny + h * 0.26, line, maxW, Math.min(16, h * 0.15), 10, t.c.cardMuted, 'end'));
  cardEdge(o, t, x, y, w, h);
  o.push('</g>');
}

/** Plate looks: placement plate, then a bar with the name, socials, points and the art at the right end. */
function plateRow(o: string[], t: Theme, ids: Ids, inp: ResultsInput, p: StudioPlayer, i: number, x: number, y: number, w: number, h: number, anyArt: boolean) {
  o.push(`<g id="Place_${p.placement || ''}">`);
  const n = placeNum(p.placement);
  const top3 = n <= 3;
  const kind = top3 ? 'q' : 'n';
  const pw = Math.round(h * 1.5);
  plate(o, t, x, y, pw, h, kind);
  const label = (p.placement || '').toUpperCase();
  const ls = fitSize(t.number, label, pw - 20, h * 0.58);
  o.push(textEl(t.number, x + pw / 2, y + h / 2 + ls * 0.36, label, ls, plateInk(t, kind), { anchor: 'middle' }));
  const bx = x + pw;
  const bw = w - pw;
  const box = card(o, t, ids, bx, y, bw, h); // plain bars: the green "qualified" bar is for the leaderboard only
  // art at the right end of the bar, faded in from the left: 288x96 (three row-heights), a team
  // split equally. Every row keeps the box when anyone has art, so the points line up.
  const arts = inp.art[i] || [];
  const hasArt = arts.some((a) => a?.url);
  const aw = anyArt ? 3 * h : 0;
  if (hasArt) {
    const mask = ids.next('mk');
    const ac = ids.next('ac');
    o.push(`<clipPath id="${ac}"><rect x="${bx + bw - aw}" y="${y}" width="${aw}" height="${h}"/></clipPath>`);
    o.push(`<mask id="${mask}"><rect x="${bx + bw - aw}" y="${y}" width="${aw}" height="${h}" fill="url(#kFadeL)"/></mask>`);
    const inner: string[] = [];
    inRegion('rows', () => teamArt(inner, t, ids, arts, bx + bw - aw, y, aw, h, { ax: 0.5 }));
    o.push(`<g clip-path="url(#${box.clip})"><g clip-path="url(#${ac})"><g mask="url(#${mask})">${inner.join('')}</g></g></g>`);
  }
  const flag = inp.flags[i];
  const nx = bx + 22;
  const name = (p.name || '').toUpperCase();
  const sponsor = (p.sponsor || '').toUpperCase();
  const room = bw - aw - 44 - (flag ? 52 : 0) - (inp.showPoints && p.points ? 150 : 0);
  const full = sponsor ? `${sponsor} ${name}` : name;
  const ns = fitSize(t.player, full, room, h * 0.56);
  const ny = y + h * 0.52;
  let cx = nx;
  if (flag) {
    o.push(image(flag, cx, ny - ns * 0.62, 40, ns * 0.62, { fit: 'meet', align: 'xMinYMid' }));
    cx += 52;
  }
  if (sponsor) {
    o.push(textEl(t.player, cx, ny, sponsor, ns, t.id === 'awtrank' ? t.c.accent2 : t.c.accent2));
    cx += widthOf(t.player, `${sponsor} `, ns);
  }
  o.push(textEl(t.player, cx, ny, name, ns, t.c.cardText));
  const line = [p.social || '', charLine(p), inp.notes[p.placement || ''] ? inp.notes[p.placement || ''].toUpperCase() : ''].filter(Boolean).join('  ·  ');
  if (line) o.push(fitText(t.pointsFont, nx, ny + h * 0.3, line, bw - aw - 44, Math.min(17, h * 0.16), 10, t.c.cardMuted));
  if (inp.showPoints && p.points) o.push(textEl(t.pointsFont, bx + bw - aw - 16, y + h / 2 + 9, `+${p.points} PTS`, Math.min(26, h * 0.25), t.c.points, { anchor: 'end' }));
  o.push('</g>');
}

/** Tokon paper: small team diamond, placement, a coloured name label, points. */
function paperRow(o: string[], t: Theme, ids: Ids, inp: ResultsInput, p: StudioPlayer, i: number, k: number, x: number, y: number, w: number, h: number) {
  o.push(`<g id="Place_${p.placement || ''}">`);
  const color = k % 2 === 0 ? t.c.accentB : t.c.accent;
  const r = 44; // an 88x88 diamond
  inRegion('rows', () => diamondTeam(o, ids, inp.art[i] || [], x + r + 4, y + h / 2, r, color, '#efe6da', 4));
  const label = (p.placement || '').toUpperCase();
  const lx = x + 2 * r + 26;
  o.push(textEl(t.number, lx, y + h / 2 + h * 0.2, label, h * 0.54, t.c.text));
  const nameX = lx + Math.max(widthOf(t.number, '7TH', h * 0.54), widthOf(t.number, label, h * 0.54)) + 22;
  const name = (p.name || '').toUpperCase();
  const pointsW = inp.showPoints && p.points ? 150 : 0;
  const room = x + w - nameX - pointsW - 20;
  const size = fitSize(t.player, name, room - 30, h * 0.5);
  const lw = Math.min(room, widthOf(t.player, name, size) + 30);
  const lh = h * 0.62;
  const ly = y + (h - lh) / 2 - h * 0.08;
  o.push(`<rect x="${nameX}" y="${ly}" width="${lw}" height="${lh}" fill="${color}"/>`);
  o.push(textEl(t.player, nameX + 15, ly + lh / 2 + size * 0.35, name, size, t.c.onAccent));
  const flag = inp.flags[i];
  const line = [p.social || '', charLine(p), inp.notes[p.placement || ''] ? inp.notes[p.placement || ''].toUpperCase() : ''].filter(Boolean).join('  ·  ');
  let sx = nameX;
  if (flag) {
    o.push(image(flag, sx, ly + lh + 5, 26, 17, { fit: 'meet', align: 'xMinYMid' }));
    sx += 32;
  }
  if (line) o.push(fitText(t.label, sx, ly + lh + 20, line, room, 18, 11, t.c.muted));
  if (pointsW) o.push(textEl(t.pointsFont, x + w, y + h / 2 + 8, `+${p.points} PTS`, 24, t.c.text, { anchor: 'end' }));
  o.push(`<rect x="${x}" y="${y + h + 7}" width="${w}" height="1.5" fill="${t.c.text}" opacity="0.18"/>`);
  o.push('</g>');
}
