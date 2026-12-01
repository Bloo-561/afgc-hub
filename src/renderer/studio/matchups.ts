// src/renderer/studio/matchups.ts
//
// Top 8 Matchups: winners semi-finals on the left, losers round 1 on the
// right. Most themes draw each set as a card with both players' character
// art (a team splits its half), the VS mark, names, flags and socials; the
// Tokon paper look draws two team diamonds with name labels, like your
// qualifier graphic. Players arrive in bracket order:
// WS1 P1/P2, WS2 P1/P2, LR1A P1/P2, LR1B P1/P2.
import type { StudioArt, StudioPlayer } from '../../shared/studio';
import {
  background,
  card,
  cardEdge,
  defs,
  diamondTeam,
  fitSize,
  fitText,
  footer,
  Ids,
  image,
  logo,
  sectionLabel,
  svgOpen,
  tall,
  teamArt,
  textEl,
  titleBlock,
  uniformText,
  vs,
  W,
  widthOf,
  type Backdrop,
  type Theme,
  inRegion,
} from './kit';
import { fixImages } from './svgfix';

export interface MatchupsInput {
  theme: Theme;
  players: StudioPlayer[];
  /** Character art by player index: the main first, then the rest of the team. */
  art: Record<number, StudioArt[]>;
  /** Flags by player index. */
  flags: Record<number, string>;
  tournament: string;
  game: string;
  gameShort: string;
  date: string;
  entrants: number;
  title: string;
  hashtags: string[];
  logos: { tournament?: string; game?: string; tour?: string; afgc?: string; light?: { tournament?: boolean; game?: boolean; tour?: boolean } };
  backdrop: Backdrop;
  fontsCss: string;
}

const charLine = (p: StudioPlayer) => {
  const list = (p.characters?.length ? p.characters : p.character ? [p.character] : []).filter(Boolean);
  return list.map((c) => c.replace(/\s*\(\d\)$/, '')).join(' / ').toUpperCase();
};

export function buildMatchups(inp: MatchupsInput): string {
  return fixImages(uniformText(() => drawMatchups(inp)));
}

function drawMatchups(inp: MatchupsInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o: string[] = [svgOpen(inp.fontsCss), defs(t)];
  background(o, t, inp.backdrop);

  // Header: title left, tournament logo right.
  const logoW = 380;
  const inset = t.id === 'tokonpaper' ? 70 : 0;
  if (inp.logos.tournament) o.push(logo(t, inp.logos.tournament, W - 60 - inset - logoW, 40 + inset * 0.4, logoW, 150, inp.logos.light?.tournament, { align: 'xMaxYMid', id: 'TournamentLogo' }));
  const kicker = [inp.tournament, inp.gameShort || inp.game].filter(Boolean).join('  ·  ');
  const sub = [inp.game && inp.gameShort ? inp.game : '', inp.date, inp.entrants ? `${inp.entrants} ENTRANTS` : ''].filter(Boolean).join('  ·  ');
  titleBlock(o, t, 60 + inset, 44 + inset * 0.4, W - 120 - inset * 2 - (inp.logos.tournament ? logoW + 50 : 0), kicker, inp.title || 'TOP 8 MATCHUPS', sub);

  // Two columns of two sets.
  const colW = 880 - inset;
  const cols = [
    { x: 60 + inset, label: 'WINNERS', sets: [0, 1] },
    { x: W - 60 - inset - colW, label: 'LOSERS', sets: [2, 3] },
  ];
  const top = 300;
  const cardH = t.id === 'tokonpaper' ? 308 : 318;
  const gap = t.id === 'tokonpaper' ? 24 : 34;
  for (const col of cols) {
    sectionLabel(o, t, col.x, top - 26, colW, col.label);
    col.sets.forEach((m, k) => {
      const y = top + 6 + k * (cardH + gap);
      if (t.id === 'tokonpaper') diamondSet(o, t, ids, inp, m, col.x, y, colW, cardH);
      else matchCard(o, t, ids, inp, m, col.x, y, colW, cardH);
    });
  }

  const tags = inp.hashtags.filter(Boolean).join('  ·  ');
  footer(o, t, { afgc: inp.logos.afgc, tour: inp.logos.tour, game: inp.logos.game, light: inp.logos.light }, tags, '');
  o.push('</svg>');
  return o.join('\n');
}

function matchCard(o: string[], t: Theme, ids: Ids, inp: MatchupsInput, m: number, x: number, y: number, w: number, h: number) {
  const p1 = inp.players[m * 2];
  const p2 = inp.players[m * 2 + 1];
  const artH = 218;
  const strip = h - artH;
  o.push(`<g id="Set_${m + 1}">`);
  const box = card(o, t, ids, x, y, w, h, { strong: false });

  // Art halves. Slanted themes split along a diagonal; others split straight with a gap.
  const s = t.slant * artH;
  const mid = x + w / 2;
  const gapW = t.slant ? 18 : 10;
  const left = ids.next('al');
  const right = ids.next('ar');
  if (s) {
    o.push(`<clipPath id="${left}"><path d="M${x} ${y}H${mid + s / 2 - gapW / 2}L${mid - s / 2 - gapW / 2} ${y + artH}H${x}Z"/></clipPath>`);
    o.push(`<clipPath id="${right}"><path d="M${mid + s / 2 + gapW / 2} ${y}H${x + w}V${y + artH}H${mid - s / 2 + gapW / 2}Z"/></clipPath>`);
  } else {
    o.push(`<clipPath id="${left}"><rect x="${x}" y="${y}" width="${w / 2 - gapW / 2}" height="${artH}"/></clipPath>`);
    o.push(`<clipPath id="${right}"><rect x="${mid + gapW / 2}" y="${y}" width="${w / 2 - gapW / 2}" height="${artH}"/></clipPath>`);
  }
  o.push(`<g clip-path="url(#${box.clip})">`);
  // Behind the art: a tint per side so empty halves still read as two players.
  o.push(`<g clip-path="url(#${left})"><rect x="${x}" y="${y}" width="${w}" height="${artH}" fill="${t.c.tint}"/></g>`);
  o.push(`<g clip-path="url(#${right})"><rect x="${x}" y="${y}" width="${w}" height="${artH}" fill="${t.c.tint}"/></g>`);
  // Each player's art box: 436x218 on straight cards (just over the 435 px you see), wider on
  // slanted ones so the art reaches the diagonal. A team splits it.
  if (s) {
    const halfW = w / 2 + s / 2;
    art(o, t, ids, inp.art[m * 2], p1, x, y, halfW, artH, left);
    art(o, t, ids, inp.art[m * 2 + 1], p2, mid - s / 2, y, halfW, artH, right);
  } else {
    const halfW = w / 2 - gapW / 2 + 1;
    art(o, t, ids, inp.art[m * 2], p1, x, y, halfW, artH, left);
    art(o, t, ids, inp.art[m * 2 + 1], p2, x + w - halfW, y, halfW, artH, right);
  }
  // Shade the bottom of the art so the name strip reads.
  o.push(`<rect x="${x}" y="${y + artH - 70}" width="${w}" height="70" fill="url(#kShade)" opacity="${t.plates ? 0.45 : 0.7}"/>`);
  o.push('</g>');

  // Name strip
  const sy = y + artH;
  o.push(`<rect x="${x + (t.slant ? 0 : 1)}" y="${sy}" width="${w - (t.slant ? s : 2)}" height="${strip - 1}" fill="${t.c.strip}" clip-path="url(#${box.clip})"/>`);
  const line = t.id === 'gbvs' ? 'url(#kSilverLine)' : t.id === 'awtrank' ? 'url(#kGoldPlate)' : t.id === 'gbvsbars' ? '#ffffff' : t.c.accent;
  o.push(`<rect x="${x}" y="${sy}" width="${w}" height="${t.id === 'awtrank' ? 4 : 2}" fill="${line}" clip-path="url(#${box.clip})"${t.id === 'gbvsbars' ? ' opacity="0.8"' : ''}/>`);
  // On slanted cards the left edge moves right going up and the right edge moves left going down.
  const nameRow = sy + strip * 0.55;
  const leftX = x + 24 + t.slant * (y + h - nameRow);
  const rightX = x + w - 24 - t.slant * (nameRow - y);
  playerText(o, t, inp, m * 2, p1, leftX, sy, strip, w / 2 - 70, 'start');
  playerText(o, t, inp, m * 2 + 1, p2, rightX, sy, strip, w / 2 - 70, 'end');

  // VS in the middle of the art.
  vs(o, t, mid, y + artH / 2, t.id === 'gbvs' ? 92 : t.id === 'gbvsbars' ? 88 : 96);
  cardEdge(o, t, x, y, w, h);
  o.push('</g>');
}

function art(o: string[], t: Theme, ids: Ids, arts: StudioArt[] | undefined, p: StudioPlayer | undefined, x: number, y: number, w: number, h: number, clip: string) {
  if (arts?.some((a) => a?.url)) {
    inRegion('players', () => teamArt(o, t, ids, arts, x, y, w, h, { frameKey: '400x232', clip }));
    return;
  }
  // No art: the player's initial, big and faint.
  const ch = (p?.name || '?').trim().charAt(0).toUpperCase() || '?';
  o.push(`<g clip-path="url(#${clip})">${textEl(t.display, x + w / 2, y + h * 0.78, ch, h * 0.9, t.light ? t.c.accent2 : '#ffffff', { anchor: 'middle', extra: ' opacity="0.08"' })}</g>`);
}

function playerText(o: string[], t: Theme, inp: MatchupsInput, i: number, p: StudioPlayer | undefined, x: number, sy: number, strip: number, maxW: number, anchor: 'start' | 'end') {
  if (!p) return;
  const name = (p.name || 'TBD').toUpperCase();
  const flag = inp.flags[i];
  const flagW = flag ? 42 : 0;
  const nameSize = t.player.key === 'bebas' ? 54 : tall(t.player) ? 46 : 36;
  const nameY = sy + strip * (t.player.key === 'bebas' ? 0.6 : 0.55);
  // Flag sits before the name (left card) or after it (right card).
  const room = maxW - (flag ? flagW + 12 : 0);
  const ns = fitSize(t.player, name, room, nameSize);
  const ink = t.c.cardText;
  if (anchor === 'start') {
    if (flag) o.push(image(flag, x, nameY - ns * 0.62, flagW, ns * 0.62, { fit: 'meet', align: 'xMinYMid' }));
    o.push(textEl(t.player, x + (flag ? flagW + 12 : 0), nameY, name, ns, ink));
  } else {
    if (flag) o.push(image(flag, x - flagW, nameY - ns * 0.62, flagW, ns * 0.62, { fit: 'meet', align: 'xMaxYMid' }));
    o.push(textEl(t.player, x - (flag ? flagW + 12 : 0), nameY, name, ns, ink, { anchor: 'end' }));
  }
  const line = [p.social || '', charLine(p)].filter(Boolean).join('  ·  ');
  if (line) o.push(fitText(t.label, x, nameY + (t.label.key === 'bebas' ? 30 : 26), line, maxW, t.label.key === 'bebas' ? 22 : 15, 11, t.c.cardMuted, anchor));
}

/** Tokon paper: two team diamonds with VS between and a name label under each. */
function diamondSet(o: string[], t: Theme, ids: Ids, inp: MatchupsInput, m: number, x: number, y: number, w: number, h: number) {
  o.push(`<g id="Set_${m + 1}">`);
  // 192x192 diamonds (the same size as one row of 8 qualifier diamonds).
  const r = Math.min(96, Math.floor((h - 116) / 2));
  const cy = y + r;
  const spots = [
    { i: m * 2, cx: x + r + 40, color: t.c.accent, mirror: false },
    { i: m * 2 + 1, cx: x + w - r - 40, color: t.c.accentB, mirror: true },
  ];
  for (const s of spots) {
    inRegion('players', () => diamondTeam(o, ids, inp.art[s.i] || [], s.cx, cy, r, s.color, '#efe6da', 5, s.mirror));
    // labels stay within their own diamond's lane so neighbours never touch
    nameLabel(o, t, inp, s.i, s.cx, cy + r + 18, s.color, Math.min(w / 2 - 40, 2 * (r + 40) - 10));
  }
  vs(o, t, x + w / 2, cy, 110);
  // what's being played, under the VS
  const a = inp.players[m * 2];
  const b = inp.players[m * 2 + 1];
  const chars = [a && charLine(a), b && charLine(b)].filter(Boolean) as string[];
  if (chars.length === 2) {
    o.push(fitText(t.label, x + w / 2, cy + 74, chars[0], w * 0.34, 20, 12, t.c.accent, 'middle'));
    o.push(fitText(t.label, x + w / 2, cy + 98, chars[1], w * 0.34, 20, 12, t.c.accentB, 'middle'));
  }
  o.push('</g>');
}

/** A solid label with the name (orange or blue), flag and social under it. */
function nameLabel(o: string[], t: Theme, inp: MatchupsInput, i: number, cx: number, y: number, color: string, maxW: number) {
  const p = inp.players[i];
  if (!p) return;
  const name = (p.name || 'TBD').toUpperCase();
  const size = fitSize(t.player, name, maxW - 40, 58);
  const tw = widthOf(t.player, name, size);
  const lw = Math.max(170, tw + 36);
  const lh = 64;
  o.push(`<rect x="${cx - lw / 2}" y="${y}" width="${lw}" height="${lh}" fill="${color}"/>`);
  o.push(textEl(t.player, cx, y + lh / 2 + size * 0.35, name, size, t.c.onAccent, { anchor: 'middle' }));
  const flag = inp.flags[i];
  const social = p.social || '';
  if (flag || social) {
    const sw = social ? widthOf(t.label, social.toUpperCase(), 22) : 0;
    const total = (flag ? 34 : 0) + (flag && social ? 8 : 0) + sw;
    let sx = cx - total / 2;
    if (flag) {
      o.push(image(flag, sx, y + lh + 12, 34, 22, { fit: 'meet', align: 'xMinYMid' }));
      sx += 42;
    }
    if (social) o.push(textEl(t.label, sx, y + lh + 31, social.toUpperCase(), 22, t.c.muted));
  }
}

export const MATCHUP_SIZE = { W };
