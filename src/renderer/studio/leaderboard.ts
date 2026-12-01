// src/renderer/studio/leaderboard.ts
//
// Leaderboard pages in four layouts, any theme:
//  cards     ranks in two columns of 10 with the character framed on the face;
//            qualifier spots as cards on their own page first
//  rankings  your AWT rankings: three columns of 10 plates and bars, no art,
//            a centred header with the tour and game logos and a legend
//  combined  your GBVS standings: the qualifier spots (event logo boxes) and
//            the top 16 on one page, the art at the end of each bar
//  slots     your Tokon qualifiers: event logos over team diamonds and name
//            labels, open spots as empty outlines
//  regions   regional point leaders: a column per tour region with the
//            leader big and the two closest chasers (points behind) under it
//  finalists everyone who qualified on one page, grouped by how: event winners,
//            top point earners, regional point leaders
//  bending   Pro-Bending qualifiers: gold-framed cards, each coloured by the
//            element of the qualified player's character (air, water, earth, fire)
import type { StudioPulse, StudioArt, StudioLeaderRow, StudioSlot } from '../../shared/studio';
import {
  artPanel,
  cjkMarkup,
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
  plate,
  plateInk,
  sectionLabel,
  svgOpen,
  tall,
  teamArt,
  textEl,
  titleBlock,
  uniformText,
  W,
  widthOf,
  type Backdrop,
  type LayoutId,
  type PlateKind,
  type Theme,
  inRegion,
} from './kit';
import { fixImages } from './svgfix';

export interface LeaderboardInput {
  theme: Theme;
  layout: LayoutId;
  circuit: string;
  game: string;
  updated: string;
  cutoff: number;
  /** "ARC WORLD TOUR FINALS". */
  finals: string;
  rows: StudioLeaderRow[];
  slots: StudioSlot[];
  /** Art by key: rows "r<rank>-<name>", slots "s<slot>"; the main first, then the team. */
  art: Record<string, StudioArt[]>;
  flags: Record<string, string>;
  title: string;
  hashtag: string;
  logos: { tour?: string; game?: string; afgc?: string; light?: { tour?: boolean; game?: boolean } };
  backdrop: Backdrop;
  fontsCss: string;
  /** Finalists: points (and rank) under the names; off = just the region for regional leaders, nothing for point earners. */
  showPoints?: boolean;
  /** One picture per character name (the usage chart). */
  charArt?: Record<string, StudioArt>;
  /** The usage chart counts each player's first character only. */
  mainsOnly?: boolean;
  /** The usage chart also lists these characters when nobody uses them (the game's roster). */
  allCharacters?: string[];
  /** World rankings: the word after the number (default PTS), and places moved since last month by discriminator. */
  unit?: string;
  moves?: Record<string, number | 'new'>;
  /** World rankings: leave the number out. */
  hidePoints?: boolean;
  /** Your own line above the footer. */
  note?: string;
  /** Words in place of a row's points, by discriminator ("WORLD #4"). */
  pointsLabel?: Record<string, string>;
  /** What the latest event changed (the race layout). */
  pulse?: StudioPulse | null;
}

export const rowKey = (r: StudioLeaderRow) => `r${r.rank}-${r.name}`;
export const slotKey = (s: StudioSlot) => `s${s.slot}`;

type Page = { name: string; svg: string };

export function buildLeaderboard(inp: LeaderboardInput): Page[] {
  const pages: Page[] = [];
  const slots = inp.slots || [];
  const rows = inp.rows || [];
  const add = (name: string, svg: string) => pages.push({ name: `${inp.circuit} - ${name}`, svg });
  // Each page draws its text at one size per kind (see uniformText).
  const page = (name: string, draw: () => string) => add(name, fixImages(uniformText(draw)));
  switch (inp.layout) {
    case 'rankings': {
      if (slots.length) page('Qualified', () => slotListPage(inp));
      const per = 30;
      const count = Math.max(1, Math.ceil(rows.length / per));
      for (let i = 0; i < count; i++) page(`Rankings${count > 1 ? ` ${i + 1}` : ''}`, () => rankingsPage(inp, rows.slice(i * per, (i + 1) * per)));
      break;
    }
    case 'combined': {
      const firstN = slots.length ? 16 : 20;
      page('Leaderboard', () => combinedPage(inp, rows.slice(0, firstN), 0, slots));
      const rest = rows.slice(firstN);
      for (let i = 0; i * 20 < rest.length; i++) page(`Leaderboard ${i + 2}`, () => combinedPage(inp, rest.slice(i * 20, (i + 1) * 20), i + 1, []));
      break;
    }
    case 'regions': {
      page('Regional Leaders', () => regionsPage(inp));
      break;
    }
    case 'usage': {
      page('Character Usage', () => usagePage(inp));
      break;
    }
    case 'finalists': {
      page('Finalists', () => finalistsPage(inp));
      break;
    }
    case 'race': {
      page('The Race', () => racePage(inp));
      break;
    }
    case 'bending': {
      page('Qualified', () => bendingPage(inp));
      const withPoints = rows.filter((r) => r.points > 0);
      if (withPoints.length) cardsStandings(inp, withPoints, page);
      break;
    }
    case 'slots': {
      if (slots.length) page('Qualifiers', () => diamondsPage(inp));
      const withPoints = rows.filter((r) => r.points > 0);
      if (withPoints.length || !slots.length) cardsStandings(inp, withPoints.length ? withPoints : rows, page);
      break;
    }
    default: {
      if (slots.length) page('Qualified', () => slotCardsPage(inp));
      cardsStandings(inp, rows, page);
    }
  }
  return pages;
}

function cardsStandings(inp: LeaderboardInput, rows: StudioLeaderRow[], page: (n: string, draw: () => string) => void) {
  const per = 20;
  const count = Math.max(1, Math.ceil(rows.length / per));
  for (let i = 0; i < count; i++) page(`Leaderboard${count > 1 ? ` ${i + 1}` : ''}`, () => standingsPage(inp, rows.slice(i * per, (i + 1) * per), i, per));
}

/* ───────────── shared pieces ───────────── */

function open(inp: LeaderboardInput): string[] {
  const o: string[] = [svgOpen(inp.fontsCss), defs(inp.theme)];
  background(o, inp.theme, inp.backdrop);
  return o;
}

/** Title block left, tour logo right (cards layout). */
function frame(o: string[], inp: LeaderboardInput, kicker: string, sub: string) {
  const t = inp.theme;
  const inset = t.id === 'tokonpaper' ? 70 : 0;
  const logoW = 300;
  if (inp.logos.tour) o.push(logo(t, inp.logos.tour, W - 60 - inset - logoW, 40 + inset * 0.4, logoW, 150, inp.logos.light?.tour ?? true, { align: 'xMaxYMid', id: 'TourLogo' }));
  titleBlock(o, t, 60 + inset, 44 + inset * 0.4, W - 120 - inset * 2 - (inp.logos.tour ? logoW + 50 : 0), kicker, inp.title || inp.circuit, sub);
}

function finish(o: string[], inp: LeaderboardInput) {
  const t = inp.theme;
  if (inp.note) o.push(fitText(t.label, W / 2, H - 40 - (t.id === 'tokonpaper' ? 34 : 0) - 30, inp.note.toUpperCase(), 1100, t.label.key === 'bebas' ? 24 : 18, 12, t.c.text, 'middle'));
  footer(o, inp.theme, { afgc: inp.logos.afgc, game: inp.logos.game, light: inp.logos.light }, inp.updated ? `UPDATED ${inp.updated}` : '', inp.hashtag);
  o.push('</svg>');
  return o.join('\n');
}

/** Name with the sponsor before it (muted / sponsor colour). */
function nameWithSponsor(o: string[], t: Theme, x: number, y: number, r: { name: string; sponsor: string }, size: number, nameFill: string, sponsorFill: string, after = false) {
  const name = (r.name || '').toUpperCase();
  const sponsor = (r.sponsor || '').toUpperCase();
  const css = t.player.css.replace(/"/g, '&quot;');
  const sp = ((t.player.spacing * size) / 20).toFixed(1);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Your AWT rankings put the team tag after the name, a little smaller.
  if (after && sponsor) {
    o.push(
      `<text x="${x}" y="${y}" font-family="${css}" font-weight="${t.player.weight}" font-size="${Math.round(size)}" letter-spacing="${sp}"><tspan fill="${nameFill}">${cjkMarkup(name, size, esc)}</tspan><tspan dx="${Math.round(size * 0.28)}" font-size="${Math.round(size * 0.82)}" fill="${sponsorFill}">${cjkMarkup(sponsor, size * 0.82, esc)}</tspan></text>`
    );
    return;
  }
  o.push(
    `<text x="${x}" y="${y}" font-family="${css}" font-weight="${t.player.weight}"${t.player.italic ? ' font-style="italic"' : ''} font-size="${Math.round(size)}" letter-spacing="${sp}">` +
      (sponsor ? `<tspan fill="${sponsorFill}">${cjkMarkup(sponsor, size, esc)}</tspan>` : '') +
      `<tspan${sponsor ? ` dx="${Math.round(size * 0.3)}"` : ''} fill="${nameFill}">${cjkMarkup(name, size, esc)}</tspan></text>`
  );
}

const fullName = (r: { name: string; sponsor: string }) => `${r.sponsor ? `${r.sponsor} ` : ''}${r.name}`.toUpperCase();

/* ───────────── cards layout ───────────── */

function standingsPage(inp: LeaderboardInput, rows: StudioLeaderRow[], pageIndex: number, per: number): string {
  const t = inp.theme;
  const ids = new Ids();
  const o = open(inp);
  const from = pageIndex * per + 1;
  const to = pageIndex * per + rows.length;
  frame(o, inp, inp.game, inp.cutoff ? `TOP ${inp.cutoff} ON POINTS QUALIFY` : 'GLOBAL LEADERBOARD');
  const inset = t.id === 'tokonpaper' ? 70 : 0;
  const colW = 880 - inset;
  const top = 300;
  const half = Math.ceil(per / 2);
  const gap = 8;
  // Ten rows between the headings and the footer.
  const rowH = Math.min(72, Math.floor((984 - inset * 0.5 - (top + 6) - (half - 1) * gap) / half));
  const cols = [rows.slice(0, half), rows.slice(half)];
  // When any row has a tag under its name, every name takes the tagged size, so they all match.
  const anyTag = rows.some((r) => !!(r.note || r.status === 'auto'));
  if (!rows.length) o.push(fitText(t.label, W / 2, 560, 'NO POINTS ON THIS CIRCUIT YET', 900, 30, 16, t.c.muted, 'middle'));
  cols.forEach((list, ci) => {
    if (!list.length) return;
    const x = ci === 0 ? 60 + inset : W - 60 - inset - colW;
    const a = list[0].rank;
    const b = list[list.length - 1].rank;
    sectionLabel(o, t, x, top - 26, colW, ci === 0 && pageIndex === 0 ? 'STANDINGS' : `RANKS ${a}–${b}`, ci === 0 ? `RANKS ${from}–${to}` : '');
    list.forEach((r, k) => {
      const y = top + 6 + k * (rowH + gap);
      cardRow(o, t, ids, inp, r, x, y, colW, rowH, anyTag);
      const next = list[k + 1];
      if (r.status === 'in' && next && next.status !== 'in' && next.status !== 'auto') {
        o.push(`<line x1="${x}" y1="${y + rowH + gap / 2}" x2="${x + colW}" y2="${y + rowH + gap / 2}" stroke="${t.c.accent}" stroke-width="2" stroke-dasharray="10 6"/>`);
      }
    });
  });
  return finish(o, inp);
}

function cardRow(o: string[], t: Theme, ids: Ids, inp: LeaderboardInput, r: StudioLeaderRow, x: number, y: number, w: number, h: number, anyTag = false, artMax = 0) {
  const key = rowKey(r);
  const strong = r.status === 'auto' || r.status === 'in';
  o.push(`<g id="Rank_${r.rank}">`);
  const box = card(o, t, ids, x, y, w, h, { strong });
  const s = t.slant * h;
  // Rank
  const rankW = 92;
  const rs = tall(t.number) ? h * 0.62 : h * 0.5;
  const rankFill = t.plates ? (strong ? (t.id === 'gbvsbars' ? '#2c4a2c' : t.c.accent) : t.c.cardText) : strong ? t.c.accent : t.light ? t.c.accent2 : t.c.text;
  const rank = String(r.rank);
  o.push(textEl(t.number, x + rankW / 2 + s * 0.5, y + h / 2 + rs * 0.36, rank, Math.min(rs, fitSize(t.number, rank, rankW - 14, rs)), rankFill, { anchor: 'middle' }));
  if (r.tied) o.push(textEl(t.label, x + 10 + s * 0.6, y + 16, 'T', 12, t.c.cardMuted));
  // Character(s), framed on the face and faded towards the name: a box four row-heights wide
  // (240x60), a team split equally, so every name starts in the same place.
  const artX = x + rankW;
  const arts = inp.art[key] || [];
  const n = arts.filter((a) => a?.url).length;
  const artW = artMax ? Math.min(artMax, 4 * h) : 4 * h;
  if (n) {
    const mask = ids.next('mk');
    o.push(`<mask id="${mask}"><rect x="${artX}" y="${y}" width="${n > 1 ? artW * 1.2 : artW}" height="${h}" fill="url(#kFadeR)"/></mask>`);
    const inner: string[] = [];
    inRegion('rows', () => {
      if (n === 1) inner.push(framedArt(arts.find((a) => a?.url), artX, y, artW, h, '', undefined, { ax: 0.4 }));
      else teamArt(inner, t, ids, arts, artX, y, artW, h);
    });
    o.push(`<g clip-path="url(#${box.clip})"><g mask="url(#${mask})">${inner.join('')}</g></g>`);
  }
  // Name (sponsor in muted before it) and flag
  // World rankings, tall rows: flag and sponsor on a small line, the name big under it, the move under the score.
  const two = artMax > 0 && h >= 100;
  const nx = artX + artW - (artMax ? 14 : 40);
  const flag = inp.flags[key];
  const move = inp.moves?.[r.discriminator];
  const ptsW = 170 + (inp.moves && !two ? 84 : 0);
  const maxName = w - (nx - x) - ptsW - 30 - (flag && !two ? 46 : 0);
  const base = Math.min(artMax ? 58 : 999, tall(t.player) ? h * (t.player.key === 'bebas' ? 0.6 : 0.52) : h * 0.4);
  const tagged = !!(r.note || r.status === 'auto');
  // Rows with a tag under the name get a smaller name, so both fit inside the card.
  const cap = tagged || anyTag ? Math.min(base, h * 0.42) : base;
  const ns = fitSize(t.player, two ? (r.name || '').toUpperCase() : fullName(r), maxName, cap);
  const ny = tagged ? y + h * 0.56 : y + h * 0.5 + ns * 0.18 + (t.player.key === 'bebas' ? ns * 0.1 : 0);
  let cx = nx;
  if (two) {
    const top = y + h * 0.5 - 30;
    let sx = nx;
    if (flag) {
      o.push(image(flag, sx, top - 22, 40, 26, { fit: 'meet', align: 'xMinYMid' }));
      sx += 50;
    }
    if (r.sponsor) o.push(fitText(t.label, sx, top, r.sponsor.toUpperCase(), maxName - (sx - nx), 22, 12, t.plates ? t.c.accent2 : t.c.cardMuted));
    nameWithSponsor(o, t, nx, y + h * 0.5 + 6 + ns * 0.72, { name: r.name, sponsor: '' }, ns, t.c.cardText, t.c.cardMuted);
  } else {
    if (flag) {
      const fh = Math.max(ns * 0.62, artMax ? 22 : 0);
      o.push(image(flag, cx, ny - ns * 0.31 - fh / 2, 36, fh, { fit: 'meet', align: 'xMinYMid' }));
      cx += 46;
    }
    nameWithSponsor(o, t, cx, ny, r, ns, t.c.cardText, t.plates ? t.c.accent2 : t.c.cardMuted);
  }
  if (tagged) pill(o, t, cx, y + h * 0.64, r.status === 'auto' ? 'QUALIFIED' : r.note, { size: 11, alt: r.status !== 'auto' });
  // Points
  const px = x + w - 24 - s * 0.3;
  const ps = Math.min(artMax ? 44 : 999, tall(t.pointsFont) ? h * 0.52 : h * 0.4);
  const unit = inp.unit ?? 'PTS';
  const unitSize = Math.min(18, Math.max(11, h * 0.2));
  const numX = unit ? px - 44 : px;
  const py = two && inp.moves && !inp.hidePoints ? y + h / 2 - 14 : y + h / 2;
  const own = inp.pointsLabel?.[r.discriminator];
  if (own !== undefined) o.push(fitText(t.label, px, y + h / 2 + 9, own, 190, Math.min(26, h * 0.34), 12, own.startsWith('UN') ? t.c.cardMuted : t.c.cardText, 'end'));
  else if (!inp.hidePoints) o.push(textEl(t.pointsFont, numX, py + ps * 0.36, r.points.toLocaleString('en-US'), ps, strong ? t.c.points : t.c.cardText, { anchor: 'end' }));
  if (unit && !inp.hidePoints && own === undefined) o.push(textEl(t.label, px, y + h / 2 + ps * 0.36, unit, unitSize, t.c.cardMuted, { anchor: 'end' }));
  // Movement since the last list: a green or red arrow with the places moved, or NEW.
  if (inp.moves && move != null) {
    const mx = two ? px - 40 : px - 170 - 30;
    const my = two && !inp.hidePoints ? y + h / 2 + 34 : y + h / 2;
    const ms = Math.min(20, Math.max(12, h * 0.24));
    if (move === 'new') o.push(textEl(t.label, mx, my + ms * 0.36, 'NEW', ms * 0.8, t.plates ? t.c.accent2 : t.c.accent, { anchor: 'middle' }));
    else {
      const up = move > 0;
      const col = up ? (t.plates || t.light ? '#1f8a3a' : '#5fd08a') : t.plates || t.light ? '#c0392b' : '#ff7a6b';
      const a = ms * 0.42;
      o.push(`<path d="M${mx - 22} ${my + (up ? a : -a)} l${a} ${up ? -2 * a : 2 * a} l${a} ${up ? 2 * a : -2 * a} z" fill="${col}"/>`, textEl(t.label, mx - 22 + 2 * a + 6, my + ms * 0.36, String(Math.abs(move)), ms, col));
    }
  }
  cardEdge(o, t, x, y, w, h, strong);
  o.push('</g>');
}

/* ───────────── the race: players around the cut-off ───────────── */

const ordinalOf = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH'}`;

/** Who's around the points cut-off: six either side of the line, their cushion or gap, and what the latest event did. */
export function raceRows(inp: LeaderboardInput): { rows: StudioLeaderRow[]; split: number; line: number; chaser: number } {
  const pool = (inp.rows || []).filter((r) => r.status !== 'auto' && r.points > 0);
  const n = Math.min(inp.cutoff || 0, pool.length);
  const from = Math.max(0, n - 6);
  const rows = pool.slice(from, n + 6);
  return { rows, split: n - from, line: n ? pool[n - 1].points : 0, chaser: pool[n]?.points ?? 0 };
}

function racePage(inp: LeaderboardInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o = open(inp);
  const p = inp.pulse;
  const { rows, split, line, chaser } = raceRows(inp);
  const sub = [inp.cutoff ? `TOP ${inp.cutoff} ON POINTS QUALIFY` : '', p?.last ? `AFTER ${p.last.name}` : '', p?.next ? `NEXT: ${p.next.name}` : '', p && p.eventsLeft ? `${p.eventsLeft} EVENT${p.eventsLeft === 1 ? '' : 'S'} LEFT` : ''].filter(Boolean).join('  ·  ').toUpperCase();
  frame(o, inp, inp.game, sub);
  const inset = t.id === 'tokonpaper' ? 70 : 0;
  const x = 60 + inset;
  const w = W - 120 - inset * 2;
  if (!rows.length || !inp.cutoff) {
    o.push(fitText(t.label, W / 2, 560, 'THIS TOUR HAS NO POINTS RACE', 900, 30, 16, t.c.muted, 'middle'));
    return finish(o, inp);
  }
  const top = 268;
  const lineGap = split > 0 && split < rows.length ? 46 : 0;
  const gap = 6;
  const rowH = Math.min(64, Math.floor((990 - inset * 0.5 - (inp.note ? 26 : 0) - top - lineGap - (rows.length - 1) * gap) / rows.length));
  const by = new Map((p?.movers || []).map((m) => [m.discriminator, m]));
  const moves: Record<string, number | 'new'> = {};
  for (const r of rows) {
    const m = by.get(r.discriminator);
    if (m && m.rankBefore > 0 && m.rankNow > 0 && m.rankBefore !== m.rankNow) moves[r.discriminator] = m.rankBefore - m.rankNow;
    else if (m && m.rankBefore === 0 && m.rankNow > 0) moves[r.discriminator] = 'new';
  }
  const withMoves: LeaderboardInput = { ...inp, moves };
  const good = t.plates || t.light ? '#1f8a3a' : '#5fd08a';
  const bad = t.plates || t.light ? '#c0392b' : '#ff7a6b';
  const colA = x + w - 760; // what the latest event did
  const colB = x + w - 330; // cushion or gap (right-aligned)
  const hs = t.label.key === 'bebas' ? 20 : 15;
  if (p?.last) o.push(textEl(t.label, colA, top - 12, `AT ${p.last.name}`.toUpperCase(), hs, t.c.muted));
  o.push(textEl(t.label, colB, top - 12, 'TO THE LINE', hs, t.c.muted, { anchor: 'end' }));
  let y = top;
  rows.forEach((r, i) => {
    if (i === split && lineGap) {
      const ly = y - gap / 2 + lineGap / 2;
      const label = `THE LINE · ${line.toLocaleString('en-US')} PTS`;
      const lw = widthOf(t.label, label, 20) + 40;
      o.push(`<rect x="${x}" y="${ly - 1.5}" width="${(w - lw) / 2}" height="3" fill="${t.c.accent}"/>`, `<rect x="${x + (w + lw) / 2}" y="${ly - 1.5}" width="${(w - lw) / 2}" height="3" fill="${t.c.accent}"/>`, textEl(t.label, W / 2, ly + 7, label, 20, t.c.accent, { anchor: 'middle' }));
      y += lineGap;
    }
    const inside = i < split;
    cardRow(o, t, ids, withMoves, { ...r, status: inside ? 'in' : '', note: '' }, x, y, w, rowH, false, 200);
    const mid = y + rowH / 2;
    const fs = Math.min(22, rowH * 0.36);
    const m = by.get(r.discriminator);
    if (p?.last) {
      const did = m && m.placement ? `${ordinalOf(m.placement)}${m.now - m.before > 0 ? ` · +${(m.now - m.before).toLocaleString('en-US')}` : ' · NO GAIN'}` : 'DID NOT SCORE';
      o.push(textEl(t.label, colA, mid + fs * 0.36, did, fs, m && m.now - m.before > 0 ? t.c.cardText : t.c.cardMuted));
    }
    const diff = inside ? r.points - chaser : line - r.points;
    const txt = inside ? (diff > 0 ? `+${diff.toLocaleString('en-US')} CLEAR` : 'LEVEL') : diff > 0 ? `${diff.toLocaleString('en-US')} BEHIND` : 'LEVEL';
    o.push(textEl(t.label, colB, mid + fs * 0.36, txt, fs, diff === 0 ? t.c.cardMuted : inside ? good : bad, { anchor: 'end' }));
    y += rowH + gap;
  });
  return finish(o, inp);
}

/* ───────────── qualifier preview ───────────── */

export interface PreviewInput extends LeaderboardInput {
  /** "PRO BENDING CIRCUIT · QUALIFIER" */
  kicker: string;
  sub: string;
  spotsLeft: number;
  spotsTotal: number;
  spotsHere: number;
  qualifiedHere: string[];
}

/** An upcoming qualifier: the top entrants by world rating on the left, the Finals spots (taken and open) on the right. */
export function buildQualifierPreview(inp: PreviewInput): Page[] {
  const draw = () => {
    const t = inp.theme;
    const ids = new Ids();
    const o = open(inp);
    frame(o, inp, inp.kicker, inp.sub);
    const inset = t.id === 'tokonpaper' ? 70 : 0;
    const top = 300;
    const bottom = 990 - inset * 0.5 - (inp.note ? 26 : 0);
    const lx = 60 + inset;
    const rw = 600;
    const rx = W - 60 - inset - rw;
    const lw = rx - 40 - lx;
    const rows = inp.rows;
    sectionLabel(o, t, lx, top - 26, lw, 'TOP ENTRANTS NOT QUALIFIED YET', 'BY WORLD RANKING');
    if (!rows.length) o.push(fitText(t.label, lx + lw / 2, (top + bottom) / 2, 'ENTRANTS TO BE ANNOUNCED', lw - 80, 30, 16, t.c.muted, 'middle'));
    const gap = 8;
    const rowH = Math.min(92, Math.floor((bottom - top - (Math.max(1, rows.length) - 1) * gap) / Math.max(1, rows.length)));
    rows.forEach((r, i) => cardRow(o, t, ids, inp, r, lx, top + i * (rowH + gap), lw, rowH, false, 240));

    // The spots.
    const here = inp.spotsHere > 0 ? `${inp.spotsHere === 1 ? 'THE WINNER QUALIFIES' : `TOP ${inp.spotsHere} QUALIFY`}` : '';
    sectionLabel(o, t, rx, top - 26, rw, 'FINALS SPOTS', here);
    const head = 132;
    card(o, t, ids, rx, top, rw, head, { strong: true });
    o.push(textEl(t.number, rx + 34, top + head / 2 + 30, String(inp.spotsLeft), 84, t.plates ? t.c.cardText : t.c.accent));
    const nw = widthOf(t.number, String(inp.spotsLeft), 84);
    o.push(textEl(t.label, rx + 34 + nw + 22, top + head / 2 - 2, `OF ${inp.spotsTotal} SPOTS`, 26, t.c.cardText), textEl(t.label, rx + 34 + nw + 22, top + head / 2 + 30, 'STILL OPEN', 26, t.c.cardMuted));
    const slots = inp.slots || [];
    const listTop = top + head + 14;
    const per = Math.max(1, slots.length);
    const sh = Math.min(64, Math.floor((bottom - listTop - (per - 1) * 6) / per));
    slots.forEach((s, i) => {
      const y = listTop + i * (sh + 6);
      card(o, t, ids, rx, y, rw, sh, { strong: s.filled });
      const fs = Math.min(24, sh * 0.42);
      const mid = y + sh / 2 + fs * 0.36;
      const ev = (s.event || '').replace(/\s+20\d\d$/, '').toUpperCase();
      if (s.filled && s.player) {
        const hereToo = inp.qualifiedHere.includes(s.player.name);
        o.push(fitText(t.player, rx + 24, mid, [s.player.sponsor, s.player.name].filter(Boolean).join(' ').toUpperCase(), rw * 0.46, fs, 12, t.c.cardText));
        o.push(fitText(t.label, rx + rw - 24, mid, hereToo ? `${ev} · ENTERED` : ev, rw * 0.44, fs * 0.82, 11, t.c.cardMuted, 'end'));
      } else {
        o.push(fitText(t.label, rx + 24, mid, 'OPEN', 120, fs * 0.85, 12, t.plates ? t.c.cardText : t.c.accent));
        o.push(fitText(t.label, rx + rw - 24, mid, (s.placeholder || ev || 'TBD').toUpperCase(), rw - 170, fs * 0.82, 11, t.c.cardMuted, 'end'));
      }
    });
    return finish(o, inp);
  };
  return [{ name: `${inp.circuit} - Qualifier Preview`, svg: fixImages(uniformText(draw)) }];
}

/* ───────────── world rankings ───────────── */

/** A game's world (or region) top players: two columns of rows, tall ones for a top 10. */
export function buildWorldRankings(inp: LeaderboardInput & { sub: string }): Page[] {
  const draw = () => {
    const t = inp.theme;
    const ids = new Ids();
    const o = open(inp);
    const rows = inp.rows;
    frame(o, inp, inp.game, inp.sub);
    const inset = t.id === 'tokonpaper' ? 70 : 0;
    const colW = 880 - inset;
    const top = 250;
    const half = Math.max(1, Math.ceil(rows.length / 2));
    const gap = half <= 5 ? 14 : 8;
    const rowH = Math.min(132, Math.floor((990 - inset * 0.5 - top - (half - 1) * gap) / half));
    if (!rows.length) o.push(fitText(t.label, W / 2, 560, 'NO RANKED PLAYERS YET', 900, 30, 16, t.c.muted, 'middle'));
    [rows.slice(0, half), rows.slice(half)].forEach((list, ci) => {
      const x = ci === 0 ? 60 + inset : W - 60 - inset - colW;
      list.forEach((r, k) => cardRow(o, t, ids, inp, r, x, top + k * (rowH + gap), colW, rowH, false, rowH >= 100 ? 290 : 210));
    });
    return finish(o, inp);
  };
  return [{ name: inp.title || inp.circuit, svg: fixImages(uniformText(draw)) }];
}

/* ───────────── regional point leaders ───────────── */

const TOUR_REGIONS = ['Asia', 'Oceania', 'EMEA', 'NA', 'LATAM'];

/**
 * One column per tour region: its leader (the best player there outside the auto
 * qualifiers and the global top N, who qualifies if the tour ended today) on a big
 * card with their art, then the two closest chasers with how far behind they are.
 */
function regionsPage(inp: LeaderboardInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o = open(inp);
  frame(o, inp, inp.game, 'REGIONAL POINT LEADERS');
  const found = [...new Set(inp.rows.map((r) => r.region).filter(Boolean))];
  const regions = TOUR_REGIONS.some((r) => found.includes(r)) ? [...TOUR_REGIONS, ...found.filter((r) => !TOUR_REGIONS.includes(r) && r !== 'Unknown')].slice(0, 6) : found.slice(0, 6);
  const inset = t.id === 'tokonpaper' ? 70 : 0;
  const left = 60 + inset;
  const gap = 24;
  const colW = (W - left * 2 - gap * (regions.length - 1)) / Math.max(1, regions.length);
  const explain = inp.cutoff
    ? `THE BEST PLAYER OF EACH REGION OUTSIDE THE TOP ${inp.cutoff} AND THE AUTO QUALIFIERS QUALIFIES`
    : 'THE BEST PLAYER OF EACH REGION QUALIFIES';
  o.push(fitText(t.label, W / 2, 262, explain, W - left * 2, 20, 12, t.c.muted, 'middle'));
  const leadY = 350;
  const leadH = 400;
  const artH = 262;
  const rowH = 86;
  regions.forEach((region, ci) => {
    const x = left + ci * (colW + gap);
    const open = inp.rows.filter((r) => r.region === region && r.status === '' && r.points > 0);
    const leader = open.find((r) => /LEADER/i.test(r.note)) || open[0];
    const chasers = open.filter((r) => r !== leader).slice(0, 2);
    o.push(`<g id="Region_${region.replace(/\W+/g, '')}">`);
    o.push(textEl(t.display, x + colW / 2, leadY - 22, region.toUpperCase(), fitSize(t.display, region.toUpperCase(), colW - 20, 44), t.c.accent, { anchor: 'middle' }));
    if (!leader) {
      o.push(`<rect x="${x}" y="${leadY}" width="${colW}" height="${leadH}" fill="none" stroke="${t.c.panelLine}" stroke-width="2" stroke-dasharray="10 8" rx="${t.radius}"/>`);
      o.push(fitText(t.label, x + colW / 2, leadY + leadH / 2, 'NO POINTS YET', colW - 40, 20, 12, t.c.muted, 'middle'));
      o.push('</g>');
      return;
    }
    // Leader: art on top fading into the card, then flag + name and points.
    const key = rowKey(leader);
    const box = card(o, t, ids, x, leadY, colW, leadH, { strong: true });
    const arts = inp.art[key] || [];
    if (arts.some((a) => a?.url)) {
      const inner: string[] = [];
      inRegion('cards', () => {
        if (arts.filter((a) => a?.url).length === 1) inner.push(framedArt(arts.find((a) => a?.url), x, leadY, colW, artH, '', undefined, { ax: 0.5 }));
        else teamArt(inner, t, ids, arts, x, leadY, colW, artH);
      });
      const fade = ids.next('fd');
      o.push(`<linearGradient id="${fade}" x1="0" y1="0" x2="0" y2="1"><stop offset="0.55" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`);
      const mask = ids.next('mk');
      o.push(`<mask id="${mask}"><rect x="${x}" y="${leadY}" width="${colW}" height="${artH}" fill="url(#${fade})"/></mask>`);
      o.push(`<g clip-path="url(#${box.clip})"><g mask="url(#${mask})">${inner.join('')}</g></g>`);
    }
    const flag = inp.flags[key];
    const name = fullName(leader);
    const ns = fitSize(t.player, name, colW - 40 - (flag ? 50 : 0), tall(t.player) ? 54 : 42);
    const ny = leadY + artH + 52;
    let nx = x + 20;
    if (flag) {
      o.push(image(flag, nx, ny - ns * 0.62, 40, ns * 0.62, { fit: 'meet', align: 'xMinYMid' }));
      nx += 50;
    }
    nameWithSponsor(o, t, nx, ny, leader, ns, t.c.cardText, t.plates ? t.c.accent2 : t.c.cardMuted);
    const ps = tall(t.pointsFont) ? 50 : 38;
    const pts = leader.points.toLocaleString('en-US');
    o.push(textEl(t.pointsFont, x + 20, leadY + leadH - 26, pts, ps, t.c.points, { id: `Points_${region.replace(/\W+/g, '')}` }));
    o.push(textEl(t.label, x + 28 + widthOf(t.pointsFont, pts, ps), leadY + leadH - 26, 'PTS', 18, t.c.cardMuted));
    cardEdge(o, t, x, leadY, colW, leadH, true);
    // Chasers: name, how far behind, art faded in at the right.
    chasers.forEach((r, k) => {
      const y = leadY + leadH + 22 + k * (rowH + 14);
      const ck = rowKey(r);
      const cb = card(o, t, ids, x, y, colW, rowH);
      const ca = inp.art[ck] || [];
      const aw = Math.min(colW * 0.42, rowH * 2.2);
      if (ca.some((a) => a?.url)) {
        const inner: string[] = [];
        inRegion('rows', () => teamArt(inner, t, ids, ca, x + colW - aw, y, aw, rowH, { ax: 0.5 }));
        const mask = ids.next('mk');
        o.push(`<mask id="${mask}"><rect x="${x + colW - aw}" y="${y}" width="${aw}" height="${rowH}" fill="url(#kFadeL)"/></mask>`);
        o.push(`<g clip-path="url(#${cb.clip})"><g mask="url(#${mask})">${inner.join('')}</g></g>`);
      }
      const cf = inp.flags[ck];
      const cn = fullName(r);
      const cs = fitSize(t.player, cn, colW - aw * 0.6 - 30 - (cf ? 36 : 0), tall(t.player) ? 32 : 26);
      let cx = x + 16;
      if (cf) {
        o.push(image(cf, cx, y + 40 - cs * 0.62, 28, cs * 0.62, { fit: 'meet', align: 'xMinYMid' }));
        cx += 36;
      }
      nameWithSponsor(o, t, cx, y + 40, r, cs, t.c.cardText, t.plates ? t.c.accent2 : t.c.cardMuted);
      const behind = leader.points - r.points;
      o.push(fitText(t.label, x + 16, y + rowH - 16, `${r.points.toLocaleString('en-US')} PTS  ·  ${behind ? `−${behind.toLocaleString('en-US')}` : 'TIED'}`, colW - aw * 0.6 - 24, 15, 10, t.c.cardMuted));
      cardEdge(o, t, x, y, colW, rowH);
    });
    o.push('</g>');
  });
  return finish(o, inp);
}

/** Qualifier spots as cards (event logo, character, name); open spots say how to get them. */
/* ───────────── Character usage: how many of the tour's players use each character ───────────── */

/** Every player on the tour once (standings and direct qualifiers), with the characters set for them. */
export function characterUsage(inp: LeaderboardInput): { players: number; list: Array<{ name: string; count: number; mains: number; share: number }> } {
  const seen = new Set<string>();
  const by = new Map<string, { count: number; mains: number }>();
  let players = 0;
  const add = (r: StudioLeaderRow | null | undefined) => {
    if (!r) return;
    const id = r.discriminator || `${r.sponsor}|${r.name}`;
    if (seen.has(id)) return;
    seen.add(id);
    // "Aang (2)" is the same character as "Aang" (another picture).
    const chars = [...new Set((r.characters || []).map((c) => c.replace(/\s*\(\d+\)$/, '')).filter(Boolean))];
    if (!chars.length) return;
    if (inp.mainsOnly) chars.length = 1;
    players++;
    chars.forEach((c, k) => {
      const e = by.get(c) || { count: 0, mains: 0 };
      e.count++;
      if (k === 0) e.mains++;
      by.set(c, e);
    });
  };
  for (const s of inp.slots || []) if (s.filled) add(s.player);
  for (const r of inp.rows) add(r);
  for (const c of inp.allCharacters || []) if (c && !by.has(c)) by.set(c, { count: 0, mains: 0 });
  const list = [...by.entries()].map(([name, e]) => ({ name, ...e, share: players ? e.count / players : 0 })).sort((a, b) => b.count - a.count || b.mains - a.mains || a.name.localeCompare(b.name));
  return { players, list };
}

function usagePage(inp: LeaderboardInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o = open(inp);
  const u = characterUsage(inp);
  frame(o, { ...inp, title: inp.title || 'CHARACTER USAGE' }, inp.circuit, `${u.players} PLAYERS · ${u.list.filter((c) => c.count).length} CHARACTERS USED · ${inp.mainsOnly ? 'MAIN CHARACTERS ONLY' : 'A PLAYER COUNTS FOR EACH CHARACTER THEY USE'}`);
  const inset = t.id === 'tokonpaper' ? 70 : 0;
  const left = 60 + inset;
  const fullW = W - left * 2;
  const top = 232;
  const bottom = 1000 - inset * 0.5;
  const n = u.list.length;
  const cols = n <= 16 ? 2 : n <= 45 ? 3 : 4;
  const perCol = Math.max(1, Math.ceil(n / cols));
  const gapX = 34;
  const cw = (fullW - (cols - 1) * gapX) / cols;
  const rh = Math.min(72, (bottom - top) / perCol);
  const ah = Math.round(rh - 8);
  const max = Math.max(1, ...u.list.map((c) => c.count));
  const track = t.light ? '#000000' : '#ffffff';
  const size = Math.max(15, Math.min(26, ah * 0.5));
  u.list.forEach((c, i) => {
    const x = left + Math.floor(i / perCol) * (cw + gapX);
    const y = top + (i % perCol) * rh;
    o.push(`<g id="Char_${c.name.replace(/[^A-Za-z0-9_-]/g, '')}">`);
    const box = artPanel(o, t, ids, x, y, ah * 1.5, ah);
    const art = inp.charArt?.[c.name] || Object.entries(inp.charArt || {}).find(([k]) => k.replace(/\s*\(\d+\)$/, '') === c.name)?.[1];
    if (art?.url) o.push(inRegion('rows', () => framedArt(art, x, y, ah * 1.5, ah, '', box.clip, {})));
    const tx = x + ah * 1.5 + 14;
    const tw = x + cw - tx;
    const pct = c.count ? `${(c.share * 100).toFixed(c.share * 100 >= 10 ? 0 : 1)}%` : '0%';
    const numW = 150;
    o.push(fitText(t.player, tx, y + ah * 0.5, c.name.toUpperCase(), tw - numW - 8, size, 11, t.c.text));
    o.push(textEl(t.player, x + cw, y + ah * 0.5, `${c.count}`, size, t.c.text, { anchor: 'end' }));
    o.push(textEl(t.label, x + cw - 50, y + ah * 0.5 - 1, pct, Math.max(13, size * 0.72), t.c.text, { anchor: 'end' }));
    const by = y + ah * 0.5 + Math.max(7, ah * 0.16);
    const bh = Math.max(6, Math.round(ah * 0.2));
    o.push(`<rect x="${tx}" y="${by}" width="${tw}" height="${bh}" fill="${track}" fill-opacity="0.12"/>`, c.count ? `<rect x="${tx}" y="${by}" width="${Math.max(3, (tw * c.count) / max).toFixed(1)}" height="${bh}" fill="${t.c.accent}"/>` : '');
    o.push('</g>');
  });
  if (!n) o.push(textEl(t.label, W / 2, 560, 'NO CHARACTERS SET YET', 26, t.c.muted, { anchor: 'middle' }));
  return finish(o, inp);
}

/* ───────────── Finalists: everyone who qualified, grouped by how ───────────── */

const STAR_WORDS: Record<string, string> = { '1': 'ONE', '2': 'TWO', '3': 'THREE', '4': 'FOUR', '5': 'FIVE' };
// "EVO Japan 2026 presented by Levtech" → "EVO JAPAN": the sponsor tail and the year go.
const shortEvent = (s: string) =>
  (s || '')
    .replace(/\s+(?:presented|powered|sponsored)\s+by\b.*$/i, '')
    .replace(/\s+(?:20\d\d|'\d\d)\s*$/, '')
    .toUpperCase();

/** The groups on the Finalists page, in order: event winners, top point earners, regional point leaders. */
export function finalistGroups(inp: LeaderboardInput): Array<{ title: string; right: string; people: Array<{ key: string; r: StudioLeaderRow; caption: string; logo?: string; logoLight?: boolean }> }> {
  const slots = (inp.slots || []).filter((s) => s.filled && s.player);
  const pts = inp.showPoints !== false;
  const winners = slots.length
    ? slots.map((s) => ({ key: slotKey(s), r: s.player!, caption: shortEvent(s.event), logo: s.eventLogo || '', logoLight: !!s.eventLogoLight }))
    : inp.rows.filter((r) => r.status === 'auto').map((r) => ({ key: rowKey(r), r, caption: (r.note || 'QUALIFIED').toUpperCase(), logo: '' }));
  const tiers = [...new Set(slots.map((s) => s.tier).filter(Boolean))];
  const star = tiers.length === 1 ? tiers[0].match(/^(\d)\s*★$/) : null;
  const winTitle = star ? `${STAR_WORDS[star[1]] || star[1]}-STAR TOURNAMENT WINNERS` : winners.length && slots.length ? 'TOURNAMENT WINNERS' : 'QUALIFIED DIRECTLY';
  const points = inp.rows.filter((r) => r.status === 'in').map((r) => ({ key: rowKey(r), r, caption: pts ? `${r.rankText} · ${r.points} PTS` : '' }));
  const leaders = inp.rows
    .filter((r) => r.status === '' && /LEADER$/i.test(r.note || ''))
    .map((r) => ({ key: rowKey(r), r, caption: `${(r.note || '').replace(/\s*LEADER$/i, '')}${pts ? ` · ${r.points} PTS` : ''}` }));
  return [
    { title: winTitle, right: '', people: winners },
    { title: 'TOP POINT EARNERS', right: '', people: points },
    { title: 'REGIONAL POINT LEADERS', right: '', people: leaders },
  ].filter((g) => g.people.length);
}

function finalistsPage(inp: LeaderboardInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o = open(inp);
  const groups = finalistGroups(inp);
  const total = groups.reduce((a, g) => a + g.people.length, 0);
  frame(o, inp, inp.game, `${inp.finals ? `${inp.finals} · ` : ''}${total} PLAYERS QUALIFIED`);
  const inset = t.id === 'tokonpaper' ? 70 : 0;
  const left = 60 + inset;
  const fullW = W - left * 2;
  const gap = 14;
  // Rows per group: up to 10 cards a row. Every card is the same size, each row centred.
  const perRow = groups.map((g) => Math.ceil(g.people.length / Math.ceil(g.people.length / 10)));
  const rowsOf = groups.map((g, i) => Math.ceil(g.people.length / perRow[i]));
  const rowsN = rowsOf.reduce((a, b) => a + b, 0);
  const cw = Math.floor(Math.min(236, ...perRow.map((k) => (fullW - (k - 1) * gap) / k)));
  const top = 222;
  const bottom = 1004 - inset * 0.5;
  const labelH = 36;
  const groupGap = 14;
  const rowGap = 12;
  // Groups whose cards have an event logo get a strip for it under each row of cards.
  const logoH = 44;
  const logoRows = groups.reduce((a, g, i) => a + (g.people.some((p) => p.logo) ? rowsOf[i] : 0), 0);
  const ch = Math.floor(Math.min(300, (bottom - top - logoRows * logoH - groups.length * labelH - (groups.length - 1) * groupGap - (rowsN - groups.length) * rowGap) / Math.max(1, rowsN)));
  // Three lines under the art: flag + sponsor (small), the name (big, on its own line so it has the whole width), how they qualified.
  const textH = Math.min(100, Math.max(76, Math.round(ch * 0.48)));
  const artH = ch - textH;
  o.push('<filter id="finLogoEdge" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="1" stdDeviation="1.4" flood-color="#000" flood-opacity="0.55"/></filter>');
  let y = top;
  groups.forEach((g, gi) => {
    o.push(`<g id="Group_${gi + 1}">`);
    sectionLabel(o, t, left, y + 24, fullW, g.title, g.right);
    y += labelH;
    for (let r = 0; r < rowsOf[gi]; r++) {
      const row = g.people.slice(r * perRow[gi], (r + 1) * perRow[gi]);
      const x0 = left + (fullW - (row.length * cw + (row.length - 1) * gap)) / 2;
      row.forEach((p, i) => {
        const x = Math.round(x0 + i * (cw + gap));
        o.push(`<g id="Finalist_${p.r.name.replace(/[^A-Za-z0-9_-]/g, '')}">`);
        const box = artPanel(o, t, ids, x, y, cw, artH);
        const art = (inp.art[p.key] || []).find((a) => a?.url);
        if (art) o.push(inRegion('cards', () => framedArt(art, x, y, cw, artH, '', box.clip, {})));
        card(o, t, ids, x, y + artH, cw, textH, { cutLeft: false, cutRight: false });
        const flag = inp.flags[p.key];
        const by = y + artH;
        // Line 1: a proper-sized flag and the sponsor. Line 2: the name, alone at full width. Line 3: the event's
        // logo straight on the bar (no box; white logos are drawn in ink on light bars) or, without one, the words.
        const k = textH / 100;
        if (flag) o.push(image(flag, x + 10, by + 7 * k, 46, 30, { fit: 'meet', align: 'xMinYMid' }));
        const sponsor = (p.r.sponsor || '').toUpperCase();
        if (sponsor) o.push(fitText(t.player, x + 10 + (flag ? 54 : 0), by + 7 * k + 24, sponsor, cw - 20 - (flag ? 54 : 0), tall(t.player) ? 24 : 19, 12, t.plates ? t.c.accent2 : t.c.cardMuted));
        const big = tall(t.player) ? 40 : 30;
        const ns = fitSize(t.player, p.r.name.toUpperCase(), cw - 20, big * Math.max(0.8, k));
        nameWithSponsor(o, t, x + 10, by + textH * 0.67, { name: p.r.name, sponsor: '' }, ns, t.c.cardText, t.c.cardMuted);
        if (p.caption) o.push(fitText(t.label, x + 10, by + textH - 10, p.caption, cw - 20, 17, 11, t.c.cardMuted));
        // The event's logo under the card, straight on the page (nothing over the art, no box).
        if (p.logo) o.push(logo(t, p.logo, x + 8, y + ch + 6, cw - 16, logoH - 10, p.logoLight, { align: 'xMidYMid' }));
        o.push('</g>');
      });
      y += ch + (g.people.some((p) => p.logo) ? logoH : 0) + (r < rowsOf[gi] - 1 ? rowGap : 0);
    }
    y += groupGap;
    o.push('</g>');
  });
  return finish(o, inp);
}

function slotCardsPage(inp: LeaderboardInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o = open(inp);
  const list = inp.slots;
  const filled = list.filter((s) => s.filled).length;
  frame(o, inp, inp.game, `${filled} OF ${list.length} QUALIFIED`);
  const inset = t.id === 'tokonpaper' ? 70 : 0;
  const cols = list.length > 9 ? 4 : 3;
  const gapX = 28;
  const gapY = 24;
  const cw = (W - 120 - inset * 2 - (cols - 1) * gapX) / cols;
  const rowsN = Math.ceil(list.length / cols);
  const top = 300;
  // 200 tall for up to three rows of cards, 150 for four.
  const ch = rowsN <= 3 ? 200 : rowsN === 4 ? 150 : Math.floor((980 - top - (rowsN - 1) * gapY) / rowsN);
  sectionLabel(o, t, 60 + inset, top - 26, W - 120 - inset * 2, 'QUALIFIED', inp.finals ? `FOR ${inp.finals}` : '');
  o.push('<filter id="slotLogoEdge" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="1" stdDeviation="1.6" flood-color="#000" flood-opacity="0.6"/></filter>');
  list.forEach((s, i) => {
    const x = 60 + inset + (i % cols) * (cw + gapX);
    const y = top + 6 + Math.floor(i / cols) * (ch + gapY);
    o.push(`<g id="Slot_${s.slot}">`);
    const box = card(o, t, ids, x, y, cw, ch, { strong: s.filled });
    const arts = inp.art[slotKey(s)] || [];
    // Readable: the name, event and placement sit on the card's own plain panel at the left;
    // the art is only on the right, fading into that panel (never behind the text).
    const panelW = Math.round(cw * 0.47);
    const artX = x + panelW - 60;
    if (s.filled && arts.some((a) => a?.url)) {
      const g = ids.next('sf');
      const m = ids.next('sm');
      o.push(
        `<linearGradient id="${g}" gradientUnits="userSpaceOnUse" x1="${artX}" y1="0" x2="${artX + 110}" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient>`,
        `<mask id="${m}"><rect x="${artX}" y="${y}" width="${x + cw - artX}" height="${ch}" fill="url(#${g})"/></mask>`,
        `<g mask="url(#${m})">`
      );
      inRegion('cards', () => teamArt(o, t, ids, arts, artX, y, x + cw - artX, ch, { frameKey: '400x232', clip: box.clip }));
      o.push('</g>');
    }
    const tx = x + 24 + (t.slant ? t.slant * ch * 0.3 : 0);
    const textW = x + panelW - 12 - tx;
    // event logo (or name) at the top left
    // On light cards (the silver plates) a soft dark edge keeps white logos (EVO) visible.
    const shadow = t.id === 'gbvsbars' || t.light;
    if (s.eventLogo) {
      const lg = logo(t, s.eventLogo, tx, y + 16, Math.min(160, textW), ch * 0.3, s.eventLogoLight, { align: 'xMinYMid' });
      o.push(shadow ? `<g filter="url(#slotLogoEdge)">${lg}</g>` : lg);
    }
    else o.push(fitText(t.label, tx, y + 36, (s.event || '').toUpperCase(), textW, 16, 10, t.c.cardText));
    if (s.filled && s.player) {
      const flag = inp.flags[slotKey(s)];
      const big = tall(t.player) ? (t.player.key === 'bebas' ? 58 : 50) : 38;
      const fw = flag ? 46 : 0;
      const ns = fitSize(t.player, fullName(s.player), textW - fw, big);
      if (flag) o.push(image(flag, tx, y + ch - 28 - ns * 0.62, 38, ns * 0.62, { fit: 'meet', align: 'xMinYMid' }));
      nameWithSponsor(o, t, tx + fw, y + ch - 28, s.player, ns, t.c.cardText, t.plates ? t.c.accent2 : t.c.cardMuted);
      pill(o, t, tx, y + ch * 0.44, s.placement ? `${s.placement.toUpperCase()} · QUALIFIED` : 'QUALIFIED', { size: 13 });
    } else {
      o.push(fitText(t.player, tx, y + ch - 30, (s.placeholder || 'TBD').toUpperCase(), cw - 48, tall(t.player) ? 40 : 28, 14, t.c.cardMuted));
    }
    cardEdge(o, t, x, y, cw, ch, s.filled);
    o.push('</g>');
  });
  return finish(o, inp);
}

/* ───────────── Pro-Bending qualifiers (bending) ───────────── */

export type Element = 'air' | 'water' | 'earth' | 'fire' | 'avatar' | 'none';

/** Card colours per element, from the Pro Bending Circuit crest (dark edge → element colour). */
const ELEMENTS: Record<Element, { label: string; dark: string; light: string; ink: string }> = {
  air: { label: 'AIRBENDER', dark: '#141f3a', light: '#4f74b3', ink: '#b9cdf0' },
  water: { label: 'WATERBENDER', dark: '#0e2a30', light: '#3d8a96', ink: '#a9dbe2' },
  earth: { label: 'EARTHBENDER', dark: '#132814', light: '#3f7a3c', ink: '#b5dbae' },
  fire: { label: 'FIREBENDER', dark: '#330c0e', light: '#a0302a', ink: '#f2b0a4' },
  avatar: { label: 'AVATAR', dark: '#1c1a10', light: '#8a7330', ink: '#f3dd9a' },
  none: { label: 'NON-BENDER', dark: '#17181c', light: '#5d6170', ink: '#d5d8e0' },
};
/** Open spots: the navy of your reference cards. */
const OPEN_CARD = { dark: '#0d1438', light: '#2b3f8f' };

/** Avatar Legends characters → their element. Anyone not listed (and Random) is a non-bender. */
const CHARACTER_ELEMENTS: Record<string, Element> = {
  aang: 'air',
  zaheer: 'air',
  katara: 'water',
  korra: 'water',
  kyoshi: 'earth',
  toph: 'earth',
  azula: 'fire',
  ozai: 'fire',
  zuko: 'fire',
  avataraang: 'avatar',
  nightmarekorra: 'avatar',
  sokka: 'none',
};

export function characterElement(character: string): Element {
  const n = String(character || '').replace(/\s*\(\d\)$/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!n) return 'none';
  if (CHARACTER_ELEMENTS[n]) return CHARACTER_ELEMENTS[n];
  if (/air|wind/.test(n)) return 'air';
  if (/water|ice/.test(n)) return 'water';
  if (/earth|metal|lava/.test(n)) return 'earth';
  if (/fire|lightning/.test(n)) return 'fire';
  return 'none';
}

const GOLD_A = '#fbe7a1';
const GOLD_B = '#d6a742';
const GOLD_C = '#9a6b1c';

/** A column of Greek-key (meander) units in gold, like the crest's border. */
function meander(o: string[], x: number, y: number, w: number, h: number, stroke: string) {
  const s = w * 0.72;
  const pad = (w - s) / 2;
  const n = Math.max(1, Math.floor((h - pad * 2) / (s * 1.08)));
  const step = (h - pad * 2) / n;
  const sw = Math.max(1.6, s * 0.11);
  const d: string[] = [];
  for (let i = 0; i < n; i++) {
    const ux = x + pad;
    const uy = y + pad + i * step + (step - s) / 2;
    const p = (fx: number, fy: number) => `${(ux + fx * s).toFixed(1)},${(uy + fy * s).toFixed(1)}`;
    d.push(`M${p(0, 1)} L${p(0, 0)} L${p(1, 0)} L${p(1, 1)} L${p(0.25, 1)} L${p(0.25, 0.25)} L${p(0.75, 0.25)} L${p(0.75, 0.75)} L${p(0.5, 0.75)} L${p(0.5, 0.5)}`);
  }
  o.push(`<path d="${d.join(' ')}" fill="none" stroke="${stroke}" stroke-width="${sw.toFixed(1)}" stroke-linejoin="miter" stroke-linecap="square"/>`);
}

/** The empty-spot silhouette: head and shoulders, with a gold "?". */
function silhouette(o: string[], t: Theme, x: number, y: number, w: number, h: number) {
  const cx = x + w / 2;
  const r = Math.min(w * 0.3, h * 0.2);
  const hy = y + h * 0.36;
  o.push(
    `<ellipse cx="${cx}" cy="${hy}" rx="${r}" ry="${r * 1.18}" fill="#05060a"/>`,
    `<path d="M${x + w * 0.06},${y + h} C${x + w * 0.08},${y + h * 0.66} ${cx - r * 1.2},${hy + r * 1.25} ${cx},${hy + r * 1.2} C${cx + r * 1.2},${hy + r * 1.25} ${x + w * 0.92},${y + h * 0.66} ${x + w * 0.94},${y + h} Z" fill="#05060a"/>`,
    textEl(t.display, cx, hy + r * 0.32, '?', r * 0.9, GOLD_B, { anchor: 'middle' })
  );
}

function bendingPage(inp: LeaderboardInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o: string[] = [svgOpen(inp.fontsCss), defs(t)];
  // Background: your picture (e.g. the crest pattern), else dark with a maroon glow at the top right.
  o.push('<g id="Background">', `<rect width="${W}" height="${H}" fill="#0f0f10"/>`);
  if (inp.backdrop.image) o.push(image(inp.backdrop.image, 0, 0, W, H, { fit: 'slice', opacity: inp.backdrop.imageOpacity ?? 1 }));
  else if (inp.backdrop.art) o.push(image(inp.backdrop.art, 0, 0, W, H, { fit: 'slice' }));
  else
    o.push(
      '<radialGradient id="pbBg" cx="0.85" cy="0" r="0.9"><stop offset="0" stop-color="#4a1a2a"/><stop offset="0.55" stop-color="#1d1216"/><stop offset="1" stop-color="#0f0f10" stop-opacity="0"/></radialGradient>',
      `<rect width="${W}" height="${H}" fill="url(#pbBg)"/>`
    );
  o.push('</g>');
  o.push(
    `<linearGradient id="pbGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${GOLD_A}"/><stop offset="0.5" stop-color="${GOLD_B}"/><stop offset="1" stop-color="${GOLD_C}"/></linearGradient>`,
    `<linearGradient id="pbGoldH" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${GOLD_C}"/><stop offset="0.3" stop-color="${GOLD_A}"/><stop offset="0.6" stop-color="${GOLD_B}"/><stop offset="1" stop-color="${GOLD_C}"/></linearGradient>`,
    '<linearGradient id="pbShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.10"/><stop offset="0.45" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.35"/></linearGradient>'
  );
  for (const [k, e] of Object.entries(ELEMENTS)) {
    if (k === 'avatar') {
      o.push(
        `<linearGradient id="pbEl_avatar" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${ELEMENTS.air.light}"/><stop offset="0.34" stop-color="${ELEMENTS.water.light}"/><stop offset="0.66" stop-color="${ELEMENTS.earth.light}"/><stop offset="1" stop-color="${ELEMENTS.fire.light}"/></linearGradient>`
      );
      continue;
    }
    o.push(`<linearGradient id="pbEl_${k}" x1="0" y1="0" x2="1" y2="0.35"><stop offset="0" stop-color="${e.dark}"/><stop offset="0.55" stop-color="${e.light}"/><stop offset="1" stop-color="${e.dark}"/></linearGradient>`);
  }
  o.push(`<linearGradient id="pbEl_open" x1="0" y1="0" x2="1" y2="0.35"><stop offset="0" stop-color="${OPEN_CARD.dark}"/><stop offset="0.55" stop-color="${OPEN_CARD.light}"/><stop offset="1" stop-color="${OPEN_CARD.dark}"/></linearGradient>`);

  // Header: gold title with a key mark, the qualified count, the circuit crest at the right.
  const list = inp.slots;
  const crestW = 230;
  if (inp.logos.tour) o.push(logo(t, inp.logos.tour, W - 80 - crestW, 34, crestW, 250, true, { align: 'xMaxYMid', id: 'TourLogo' }));
  const title = (inp.title || 'QUALIFIED PLAYERS').toUpperCase();
  const tw = W - 160 - crestW - 60 - 70;
  const ts = fitSize(t.display, title, tw, 84);
  o.push(`<g id="Title">`, textEl(t.display, 80, 150, title, ts, 'url(#pbGold)', { extra: ` stroke="#3a2608" stroke-width="1.2" paint-order="stroke"` }));
  const tEnd = 80 + Math.min(tw, widthOf(t.display, title, ts)) + 18;
  const k = ts * 0.62;
  o.push(
    `<path d="M${tEnd},${150} L${tEnd},${150 - k} L${tEnd + k},${150 - k} L${tEnd + k},${150} L${tEnd + k * 0.25},${150} L${tEnd + k * 0.25},${150 - k * 0.75} L${tEnd + k * 0.75},${150 - k * 0.75} L${tEnd + k * 0.75},${150 - k * 0.25} L${tEnd + k * 0.5},${150 - k * 0.25}" fill="none" stroke="url(#pbGold)" stroke-width="${(k * 0.11).toFixed(1)}"/>`,
    `<rect x="80" y="${150 + 18}" width="${Math.min(tw, tEnd + k - 80)}" height="3" fill="url(#pbGoldH)"/>`
  );
  const sub = [inp.game, inp.finals ? `FOR ${inp.finals}` : ''].filter(Boolean).join('  ·  ').toUpperCase();
  o.push(fitText(t.label, 82, 214, sub, tw, 20, 12, '#e9dcc0'), '</g>');

  // Cards: four across (five when there are more than 12), as many rows as needed.
  const cols = list.length > 12 ? 5 : list.length >= 4 ? 4 : Math.max(1, list.length);
  const rowsN = Math.max(1, Math.ceil(list.length / cols));
  const left = 80;
  const gapX = 34;
  const gapY = rowsN > 2 ? 26 : 40;
  const top = 270;
  const bottom = 985;
  const cw = (W - left * 2 - (cols - 1) * gapX) / cols;
  const ch = Math.min(270, (bottom - top - (rowsN - 1) * gapY) / rowsN);
  const y0 = top + (bottom - top - (rowsN * ch + (rowsN - 1) * gapY)) / 2;
  list.forEach((s, i) => {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, list.length - row * cols);
    const x = left + (cols - inRow) * (cw + gapX) / 2 + (i % cols) * (cw + gapX);
    const y = y0 + row * (ch + gapY);
    const p = s.filled ? s.player : null;
    const el: Element = p ? characterElement(p.characters?.[0] || p.character) : 'none';
    const E = ELEMENTS[el];
    const clip = ids.next('pb');
    const key = Math.max(20, Math.min(30, cw * 0.065));
    o.push(`<g id="Slot_${s.slot}">`, `<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${cw}" height="${ch}"/></clipPath>`);
    o.push(`<rect x="${x}" y="${y}" width="${cw}" height="${ch}" fill="url(#pbEl_${p ? el : 'open'})"/>`);
    if (el === 'avatar') o.push(`<rect x="${x}" y="${y}" width="${cw}" height="${ch}" fill="#000" opacity="0.38"/>`);
    // Fine horizontal lines, like the reference cards.
    o.push(`<g opacity="0.07" clip-path="url(#${clip})">${Array.from({ length: Math.ceil(ch / 6) }, (_, k2) => `<rect x="${x}" y="${y + k2 * 6}" width="${cw}" height="1" fill="#fff"/>`).join('')}</g>`);
    o.push(`<rect x="${x}" y="${y}" width="${cw}" height="${ch}" fill="url(#pbShade)"/>`);
    // Greek-key borders at both ends, the art box after the left one.
    meander(o, x, y, key, ch, 'url(#pbGold)');
    meander(o, x + cw - key, y, key, ch, 'url(#pbGold)');
    const ax = x + key + 4;
    const aw = Math.min(cw * 0.36, ch * 0.62);
    const artClip = ids.next('pba');
    o.push(`<clipPath id="${artClip}"><rect x="${ax}" y="${y + 4}" width="${aw}" height="${ch - 8}"/></clipPath>`);
    const arts = (inp.art[slotKey(s)] || []).filter((a) => a?.url);
    if (p && arts.length) {
      o.push(`<rect x="${ax}" y="${y + 4}" width="${aw}" height="${ch - 8}" fill="${E.dark}" opacity="0.55"/>`);
      inRegion('cards', () => teamArt(o, t, ids, arts, ax, y + 4, aw, ch - 8, { clip: artClip, ax: 0.5 }));
    } else {
      o.push(`<g clip-path="url(#${artClip})">`);
      silhouette(o, t, ax, y + 4 + ch * 0.06, aw, ch - 8 - ch * 0.06);
      o.push('</g>');
    }
    o.push(`<rect x="${ax + aw}" y="${y + 4}" width="3" height="${ch - 8}" fill="url(#pbGold)"/>`);
    // Text: QUALIFIED AT / event, the name, CHARACTER / character · element.
    const tx = ax + aw + 18;
    const tw2 = x + cw - key - 12 - tx;
    const lab = Math.max(11, Math.min(15, ch * 0.058));
    o.push(textEl(t.label, tx, y + ch * 0.17, s.filled ? 'QUALIFIED AT' : 'QUALIFIES AT', lab, GOLD_A));
    // The event's logo when you've added one (Event logos panel), else its name.
    if (s.eventLogo) o.push(logo(t, s.eventLogo, tx, y + ch * 0.17 + lab * 0.5, Math.min(tw2, 230), ch * 0.23, s.eventLogoLight, { align: 'xMinYMid' }));
    else o.push(fitText(t.player, tx, y + ch * 0.17 + lab * 1.75, (s.event || s.placeholder || '').toUpperCase(), tw2, lab * 1.3, 11, GOLD_A));
    const nameStr = p ? fullName(p) : 'TO BE DECIDED';
    const ns = fitSize(t.player, nameStr, tw2, Math.min(44, ch * 0.17));
    const flag = p ? inp.flags[slotKey(s)] : '';
    const nameY = y + ch * 0.6;
    if (p) {
      const fw = flag ? Math.min(34, ns * 0.95) : 0;
      if (flag) o.push(image(flag, tx, nameY - ns * 0.68, fw, ns * 0.62, { fit: 'meet', align: 'xMinYMid' }));
      const ns2 = fitSize(t.player, nameStr, tw2 - (flag ? fw + 8 : 0), ns);
      nameWithSponsor(o, t, tx + (flag ? fw + 8 : 0), nameY, p, ns2, '#ffffff', GOLD_A);
    } else o.push(fitText(t.player, tx, nameY, nameStr, tw2, ns, 12, '#ffffff'));
    const cy2 = y + ch * 0.8;
    o.push(textEl(t.label, tx, cy2, 'CHARACTER', lab, GOLD_A));
    const chars = p ? (p.characters?.length ? p.characters : [p.character]).filter(Boolean).map((c) => c.replace(/\s*\(\d\)$/, '').toUpperCase()) : [];
    o.push(fitText(t.label, tx, cy2 + lab * 1.3, chars.length ? chars.join(' / ') : '???', tw2, lab * 1.1, 9, '#ffffff'));
    // The gold frame.
    o.push(
      `<rect x="${x + 1.5}" y="${y + 1.5}" width="${cw - 3}" height="${ch - 3}" fill="none" stroke="url(#pbGoldH)" stroke-width="4"/>`,
      `<rect x="${x + 7}" y="${y + 7}" width="${cw - 14}" height="${ch - 14}" fill="none" stroke="${GOLD_B}" stroke-opacity="0.45" stroke-width="1"/>`,
      '</g>'
    );
  });

  footer(o, t, { afgc: inp.logos.afgc, game: inp.logos.game, light: inp.logos.light }, '', inp.hashtag);
  o.push('</svg>');
  return o.join('\n');
}

/* ───────────── plates and bars (rankings, combined) ───────────── */

interface BarOpts {
  /** Someone on this page has art: every bar keeps the art box. */
  art: boolean;
  plateW: number;
  /** The plate text: rank ("1ST"), or none for logo plates. */
  label?: string;
  kind: PlateKind;
  logo?: string;
  logoLight?: boolean;
  logoText?: string;
  strong?: boolean;
  sponsorAfter?: boolean;
  points?: string;
  placeholder?: string;
}

function barRow(o: string[], t: Theme, ids: Ids, inp: LeaderboardInput, key: string, r: StudioLeaderRow | null, x: number, y: number, w: number, h: number, b: BarOpts) {
  o.push(`<g id="${key}">`);
  plate(o, t, x, y, b.plateW, h, b.kind);
  if (b.label) {
    const ls = fitSize(t.number, b.label, b.plateW - 16, h * 0.62);
    o.push(textEl(t.number, x + b.plateW / 2, y + h / 2 + ls * 0.36, b.label, ls, plateInk(t, b.kind), { anchor: 'middle' }));
  }
  if (b.kind === 'logo') {
    if (b.logo) o.push(logo(t, b.logo, x + 8, y + 5, b.plateW - 16, h - 10, b.logoLight));
    else if (b.logoText) boxText(o, t, x, y, b.plateW, h, b.logoText.toUpperCase(), plateInk(t, 'logo'));
  }
  const bx = x + b.plateW;
  const bw = w - b.plateW;
  const box = card(o, t, ids, bx, y, bw, h, { strong: b.strong });
  // The art box at the end of the bar is four bar-heights wide (208x52 on the standings), a
  // team split equally. Every bar on the page keeps it when anyone has art, so points line up.
  const arts = b.art ? inp.art[key] || [] : [];
  const n = arts.filter((a) => a?.url).length;
  const aw = b.art ? 4 * h : 0;
  if (n) {
    const inner: string[] = [];
    // The art keeps to its own box at the end of the bar.
    const ac = ids.next('ac');
    o.push(`<clipPath id="${ac}"><rect x="${r1n(bx + bw - aw)}" y="${y}" width="${r1n(aw)}" height="${h}"/></clipPath>`);
    inRegion('rows', () => teamArt(inner, t, ids, arts, bx + bw - aw, y, aw, h, { ax: 0.5, tighter: 1.1 }));
    if (t.id === 'awtrank') {
      const mask = ids.next('mk');
      o.push(`<mask id="${mask}"><rect x="${bx + bw - aw}" y="${y}" width="${aw}" height="${h}" fill="url(#kFadeL)"/></mask>`);
      o.push(`<g clip-path="url(#${box.clip})"><g clip-path="url(#${ac})"><g mask="url(#${mask})">${inner.join('')}</g></g></g>`);
    } else o.push(`<g clip-path="url(#${box.clip})"><g clip-path="url(#${ac})">${inner.join('')}</g></g>`);
  }
  const pad = Math.max(14, h * 0.3);
  const ptsW = b.points ? widthOf(t.pointsFont, b.points, h * 0.4) + 24 : 0;
  const room = bw - pad - aw - ptsW - 16;
  const nx = bx + pad;
  if (r) {
    const flag = inp.flags[key];
    const fs = h * (t.player.key === 'bebas' ? 0.62 : 0.5);
    const ns = fitSize(t.player, fullName(r), room - (flag ? h * 0.8 : 0), fs);
    const ny = y + h / 2 + ns * 0.36;
    let cx = nx;
    if (flag) {
      o.push(image(flag, cx, y + h * 0.26, h * 0.68, h * 0.48, { fit: 'meet', align: 'xMinYMid' }));
      cx += h * 0.8;
    }
    nameWithSponsor(o, t, cx, ny, r, ns, t.c.cardText, t.c.accent2, b.sponsorAfter);
    if (r.note && r.status !== 'auto') {
      const nw = widthOf(t.player, fullName(r), ns) + h * 0.3;
      if (nw + 130 < room) pill(o, t, cx + nw, y + h / 2 - 10, r.note, { size: 11, alt: true });
    }
  } else if (b.placeholder) {
    o.push(fitText(t.player, nx, y + h / 2 + h * 0.2, b.placeholder.toUpperCase(), room, h * 0.5, 12, t.c.cardMuted, 'start', ' opacity="0.75"'));
  }
  if (b.points) {
    const ps = fitSize(t.pointsFont, b.points, ptsW, h * 0.4);
    o.push(textEl(t.pointsFont, bx + bw - aw - 16, y + h / 2 + ps * 0.36, b.points, ps, b.strong && t.id !== 'awtrank' ? t.c.points : t.c.points, { anchor: 'end' }));
  }
  o.push('</g>');
}

/** Your AWT rankings: centred header, legend, three columns of ten. */
function rankingsPage(inp: LeaderboardInput, rows: StudioLeaderRow[]): string {
  const t = inp.theme;
  const ids = new Ids();
  const o = open(inp);
  rankingsHeader(o, inp, inp.title || 'RANKINGS', '');
  const items: Array<[PlateKind, string]> = [];
  if (rows.some((r) => r.status === 'auto')) items.push(['q', inp.finals ? `QUALIFIED FOR ${inp.finals}` : 'QUALIFIED']);
  if (rows.some((r) => r.status === 'in')) items.push(['in', inp.cutoff ? `TOP ${inp.cutoff} ON POINTS` : 'INSIDE THE CUTOFF']);
  if (items.length) legend(o, t, items, 272);
  const cols = 3;
  const gap = 22;
  const x0 = 60;
  const cw = (W - 120 - (cols - 1) * gap) / cols;
  const top = 312;
  const rh = 52;
  const step = 68;
  if (!rows.length) o.push(fitText(t.label, W / 2, 600, 'NO POINTS ON THIS CIRCUIT YET', 900, 36, 16, t.c.muted, 'middle'));
  rows.forEach((r, i) => {
    const c = Math.floor(i / 10);
    const k = i % 10;
    const q = r.status === 'auto' || r.status === 'in';
    barRow(o, t, ids, inp, rowKey(r), r, x0 + c * (cw + gap), top + k * step, cw, rh, {
      art: false,
      plateW: 107,
      label: r.rankText,
      kind: r.status === 'auto' ? 'q' : r.status === 'in' ? 'in' : 'n',
      sponsorAfter: true,
      points: `${r.points.toLocaleString('en-US')} PTS`,
      strong: q,
    });
  });
  return finish(o, inp);
}

function rankingsHeader(o: string[], inp: LeaderboardInput, title: string, sub: string) {
  const t = inp.theme;
  const cx = W / 2;
  const hasTour = !!inp.logos.tour;
  const logoW = 300;
  if (hasTour) o.push(logo(t, inp.logos.tour, cx - logoW / 2, 18, logoW, 214, inp.logos.light?.tour ?? true, { id: 'TourLogo' }));
  const left = hasTour ? cx - logoW / 2 - 60 : cx;
  const ts = fitSize(t.display, title.toUpperCase(), hasTour ? left - 120 : W - 240, t.display.key === 'bebas' ? 96 : 82);
  if (t.id === 'awtrank' || t.id === 'tokonpaper') chroma(o, t.display, left, 168, title.toUpperCase(), ts, t.id === 'awtrank' ? '#f8f8f8' : '#050505', t.id === 'awtrank' ? '#1000d0' : '#4838f0', t.id === 'awtrank' ? '#d00000' : '#f83830', hasTour ? 'end' : 'middle');
  else o.push(textEl(t.display, left, 168, title.toUpperCase(), ts, t.id === 'gbvs' || t.id === 'gbvsbars' ? 'url(#kSilver)' : t.light ? t.c.accent2 : t.c.text, { anchor: hasTour ? 'end' : 'middle' }));
  if (sub) o.push(fitText(t.label, left, 204, sub, 400, t.label.key === 'bebas' ? 26 : 16, 12, t.c.muted, hasTour ? 'end' : 'middle'));
  if (inp.logos.game) o.push(logo(t, inp.logos.game, cx + logoW / 2 + 40, 70, 330, 136, inp.logos.light?.game, { align: 'xMinYMid', id: 'GameLogo' }));
}

/** Plate swatches with what they mean, centred: your "■ QUALIFIED FOR ARC WORLD TOUR FINALS". */
function legend(o: string[], t: Theme, items: Array<[PlateKind, string]>, y: number) {
  const size = t.label.key === 'bebas' ? 36 : 22;
  const gap = 56;
  const widths = items.map(([, text]) => 50 + 14 + widthOf(t.label, text, size));
  let x = W / 2 - (widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1)) / 2;
  items.forEach(([kind, text], i) => {
    plate(o, t, x, y - 30, 50, 44, kind);
    o.push(textEl(t.label, x + 64, y + (t.label.key === 'bebas' ? 6 : 0), text, size, t.c.text));
    x += widths[i] + gap;
  });
}

/** Text in a logo box, on two lines when it's long. */
function boxText(o: string[], t: Theme, x: number, y: number, w: number, h: number, text: string, fill: string) {
  const f = t.label;
  const one = fitSize(f, text, w - 12, Math.min(15, h * 0.34));
  if (one >= 9 || !text.includes(' ')) {
    o.push(textEl(f, x + w / 2, y + h / 2 + one * 0.36, text, Math.max(7, one), fill, { anchor: 'middle' }));
    return;
  }
  const words = text.split(' ');
  let best = 1;
  let bestW = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = widthOf(f, words.slice(0, i).join(' '), 10);
    const b = widthOf(f, words.slice(i).join(' '), 10);
    if (Math.max(a, b) < bestW) {
      bestW = Math.max(a, b);
      best = i;
    }
  }
  const l1 = words.slice(0, best).join(' ');
  const l2 = words.slice(best).join(' ');
  const size = Math.min(fitSize(f, l1, w - 12, h * 0.3), fitSize(f, l2, w - 12, h * 0.3));
  o.push(textEl(f, x + w / 2, y + h / 2 - size * 0.2, l1, size, fill, { anchor: 'middle' }));
  o.push(textEl(f, x + w / 2, y + h / 2 + size * 0.95, l2, size, fill, { anchor: 'middle' }));
}

const r1n = (n: number) => Math.round(n * 10) / 10;

/** Someone in this list has character art (so the bars keep an art box). */
const hasArtFor = (inp: LeaderboardInput, keys: string[]) => keys.some((k) => (inp.art[k] || []).some((a) => a?.url));

/** The qualifier spots as bars (rankings layout's first page). */
function slotListPage(inp: LeaderboardInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o = open(inp);
  const filled = inp.slots.filter((s) => s.filled).length;
  rankingsHeader(o, inp, inp.title || 'QUALIFIED', `${filled} OF ${inp.slots.length} SPOTS FILLED`);
  if (inp.finals) legend(o, t, [['q', `QUALIFIED FOR ${inp.finals}`]], 272);
  const list = inp.slots;
  const cols = list.length > 10 ? 2 : 1;
  const cw = cols === 2 ? (W - 120 - 30) / 2 : 1100;
  const x0 = cols === 2 ? 60 : (W - cw) / 2;
  const per = Math.ceil(list.length / cols);
  // 56 tall bars (art 224x56) for up to ten a column.
  const step = Math.min(68, Math.floor(660 / Math.max(1, per)));
  const rh = Math.min(56, step - 10);
  const art = hasArtFor(inp, list.filter((s) => s.filled).map(slotKey));
  list.forEach((s, i) => {
    const c = Math.floor(i / per);
    const k = i % per;
    barRow(o, t, ids, inp, slotKey(s), s.filled ? s.player : null, x0 + c * (cw + 30), 312 + k * step, cw, rh, {
      art,
      plateW: 150,
      kind: 'logo',
      logo: s.eventLogo,
      logoLight: s.eventLogoLight,
      logoText: s.tier ? s.event : s.placeholder || s.event,
      strong: s.filled,
      sponsorAfter: true,
      placeholder: s.placeholder,
      points: s.filled ? (s.placement || '').toUpperCase() : '',
    });
  });
  return finish(o, inp);
}

/** Your GBVS standings: tour logo top left, qualifier spots beside it, the top 16 below. */
function combinedPage(inp: LeaderboardInput, rows: StudioLeaderRow[], pageIndex: number, slots: StudioSlot[]): string {
  const t = inp.theme;
  const ids = new Ids();
  const o = open(inp);
  const first = pageIndex === 0;
  // Tour logo (big on the first page); without one, the title.
  if (inp.logos.tour) {
    const lt = inp.logos.light?.tour ?? true;
    o.push(first ? logo(t, inp.logos.tour, 38 + (t.id === 'tokonpaper' ? 80 : 0), 36 + (t.id === 'tokonpaper' ? 40 : 0), 505 - (t.id === 'tokonpaper' ? 100 : 0), 240 - (t.id === 'tokonpaper' ? 40 : 0), lt, { id: 'TourLogo' }) : logo(t, inp.logos.tour, 60 + (t.id === 'tokonpaper' ? 70 : 0), 30, 300, 130, lt, { align: 'xMinYMid', id: 'TourLogo' }));
  } else titleBlock(o, t, 60, 44, first && slots.length ? 480 : 900, inp.game, inp.title || inp.circuit, '');
  // A circuit with only qualifier spots (no points yet): the spots get the whole page.
  if (first && slots.length && !rows.length) {
    sectionLabel(o, t, 160, 336, W - 320, 'QUALIFIERS', inp.finals ? `FOR ${inp.finals}` : '');
    const per = Math.ceil(slots.length / 2);
    // 66 tall bars (art 264x66) for up to 14 spots, 50 tall (200x50) for up to 20.
    const step = per <= 7 ? 84 : Math.min(59, Math.floor(590 / per));
    const rh = per <= 7 ? 66 : Math.min(50, step - 9);
    const cw = 790;
    const xs = [160, W - 160 - cw];
    const art = hasArtFor(inp, slots.filter((s) => s.filled).map(slotKey));
    slots.forEach((s, i) => {
      const c = Math.floor(i / per);
      const k = i % per;
      barRow(o, t, ids, inp, slotKey(s), s.filled ? s.player : null, xs[c], 402 + k * step, cw, rh, {
        art,
        plateW: 150,
        kind: 'logo',
        logo: s.eventLogo,
        logoLight: s.eventLogoLight,
        logoText: s.tier ? s.event : s.placeholder || s.event,
        placeholder: s.placeholder,
        points: s.filled ? (s.placement || '').toUpperCase() : '',
      });
    });
    return finish(o, inp);
  }
  let top: number;
  if (first && slots.length) {
    const ax = 598;
    const aw = W - 50 - ax;
    sectionLabel(o, t, ax, 50, aw, 'AUTO QUALIFIERS');
    const per = Math.ceil(slots.length / 2);
    // 50 tall bars (art 200x50) for up to 8 spots, 40 tall for 9-10, 34 for 11-12.
    const step = per <= 4 ? 55 : Math.floor(226 / per);
    const rh = per <= 4 ? 50 : per === 5 ? 40 : per === 6 ? 34 : step - 3;
    const cw = (aw - 20) / 2;
    const art = hasArtFor(inp, slots.filter((s) => s.filled).map(slotKey));
    slots.forEach((s, i) => {
      const c = Math.floor(i / per);
      const k = i % per;
      barRow(o, t, ids, inp, slotKey(s), s.filled ? s.player : null, ax + c * (cw + 20), 92 + k * step, cw, rh, {
        art,
        plateW: 107,
        kind: 'logo',
        logo: s.eventLogo,
        logoLight: s.eventLogoLight,
        logoText: s.tier ? s.event : s.placeholder || s.event,
        placeholder: s.placeholder,
      });
    });
    top = 452;
    sectionLabel(o, t, 160, 386, W - 320, 'STANDINGS', inp.cutoff ? `TOP ${inp.cutoff} QUALIFY ON POINTS` : '');
  } else {
    top = first ? 330 : 250;
    sectionLabel(o, t, 160, top - 64, W - 320, 'STANDINGS', inp.cutoff ? `TOP ${inp.cutoff} QUALIFY ON POINTS` : '');
  }
  const perCol = first && slots.length ? 8 : 10;
  // Always 52 tall (art 208x52); the spacing takes up the rest.
  const step = Math.min(72, Math.floor((990 - top) / perCol));
  const rh = 52;
  const cw = 790;
  const xs = [160, W - 160 - cw];
  const art = hasArtFor(inp, rows.map(rowKey));
  if (!rows.length) o.push(fitText(t.label, W / 2, top + 140, 'NO POINTS ON THIS CIRCUIT YET', 900, 30, 16, t.c.muted, 'middle'));
  rows.forEach((r, i) => {
    const c = Math.floor(i / perCol);
    const k = i % perCol;
    const q = r.status === 'auto' || r.status === 'in';
    barRow(o, t, ids, inp, rowKey(r), r, xs[c], top + k * step, cw, rh, {
      art,
      plateW: 107,
      label: r.rankText,
      kind: r.status === 'auto' ? 'q' : r.status === 'in' ? 'in' : 'n',
      strong: q,
      points: `${r.points.toLocaleString('en-US')} PTS`,
    });
  });
  return finish(o, inp);
}

/* ───────────── slots layout (team diamonds) ───────────── */

function diamondsPage(inp: LeaderboardInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o = open(inp);
  rankingsHeader(o, inp, inp.title || 'QUALIFIERS', '');
  const list = inp.slots;
  const perRow = list.length > 8 ? Math.ceil(list.length / 2) : list.length;
  const rowsN = Math.ceil(list.length / perRow);
  const inset = t.id === 'tokonpaper' ? 130 : 70;
  const span = W - inset * 2;
  const pitch = Math.min(250, span / Math.max(1, perRow));
  // Room per row of spots: logo, diamond, name label, flag.
  const top = rowsN > 1 ? 262 : 300;
  const bottomY = 950;
  const blockH = (bottomY - top) / rowsN;
  const logoH = rowsN > 1 ? 70 : 150;
  const labelH = rowsN > 1 ? 52 : 80;
  // Diamonds: 220x220 for one row of up to 7 spots, 192x192 for a row of 8, 152x152 on two rows.
  const r = Math.min(rowsN > 1 ? 76 : perRow <= 7 ? 110 : 96, Math.floor(pitch * 0.47), Math.floor((blockH - logoH - labelH - 70) / 2));
  const nameSize = labelH * 0.86;
  for (let rr = 0; rr < rowsN; rr++) {
    const slice = list.slice(rr * perRow, (rr + 1) * perRow);
    const x0 = W / 2 - (slice.length * pitch) / 2 + pitch / 2;
    const y0 = top + rr * blockH;
    const cy = y0 + logoH + 22 + r;
    // event logos over each run of spots from the same event
    let i = 0;
    while (i < slice.length) {
      let j = i;
      while (j + 1 < slice.length && slice[j + 1].event === slice[i].event && slice[j + 1].tier === slice[i].tier) j++;
      const cx = x0 + ((i + j) / 2) * pitch;
      const lw = Math.min(330, (j - i + 1) * pitch - 20);
      const s = slice[i];
      if (s.eventLogo) o.push(logo(t, s.eventLogo, cx - lw / 2, y0, lw, logoH, s.eventLogoLight, { id: `EventLogo_${s.slot}` }));
      else {
        // no logo: the event's name (or "Last Chance Qualifier" for spots no event fills)
        const label = (s.tier ? s.event : s.placeholder || s.event || '').toUpperCase();
        o.push(fitText(t.label, cx, y0 + logoH / 2 + 12, label, lw, t.label.key === 'bebas' ? 44 : 26, 14, t.c.text, 'middle'));
      }
      i = j + 1;
    }
    slice.forEach((s, k) => {
      const cx = x0 + k * pitch;
      const color = (rr * perRow + k) % 2 === 0 ? t.c.accent : t.c.accentB;
      o.push(`<g id="Slot_${s.slot}">`);
      inRegion('slots', () => diamondTeam(o, ids, s.filled ? inp.art[slotKey(s)] || [] : [], cx, cy, r, color, t.light ? '#ebe2d4' : 'rgba(0,0,0,0.25)', 5));
      if (s.filled && s.player) {
        const name = (s.player.name || '').toUpperCase();
        const size = fitSize(t.player, name, pitch - 34, nameSize);
        const lw = Math.max(r * 1.2, widthOf(t.player, name, size) + 28);
        const ly = cy + r + 16;
        o.push(`<rect x="${cx - lw / 2}" y="${ly}" width="${lw}" height="${labelH}" fill="${color}"/>`);
        o.push(textEl(t.player, cx, ly + labelH / 2 + size * 0.36, name, size, t.c.onAccent, { anchor: 'middle' }));
        const flag = inp.flags[slotKey(s)];
        if (flag) o.push(image(flag, cx - 18, ly + labelH + 8, 36, 24, { fit: 'meet' }));
      }
      o.push('</g>');
    });
  }
  return finish(o, inp);
}

export const LEADERBOARD_SIZE = { W, H };
