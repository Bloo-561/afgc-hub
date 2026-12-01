// src/renderer/studio/road.ts
//
// "Road to <event>": one deciding event, the players whose Finals spot depends on it and what
// each of them needs. Two (or one) big cards with condition rows, up to two "knock-on" cards
// underneath. Drawn in the chosen theme's fonts and colours.
import type { StudioArt } from '../../shared/studio';
import { Backdrop, background, defs, esc, fitSize, fitText, footer, framedArt, Ids, image, inRegion, logo, svgOpen, textEl, Theme, W, widthOf } from './kit';
import { fixImages } from './svgfix';

export type RoadTone = 'in' | 'maybe' | 'out';
export interface RoadCardRow {
  label: string;
  line: string;
  sub: string;
  tone: RoadTone;
}
export interface RoadCard {
  /** Key into art / flags. */
  key: string;
  name: string;
  prefix: string;
  stat: string;
  rows: RoadCardRow[];
  /** Small cards: their one line and the smaller one under it. */
  line: string;
  sub: string;
}
export interface RoadInput {
  theme: Theme;
  backdrop: Backdrop;
  fontsCss: string;
  kicker: string;
  title: string;
  subtitle: string;
  footnote: string;
  hashtag: string;
  big: RoadCard[];
  small: RoadCard[];
  art: Record<string, StudioArt[]>;
  flags: Record<string, string>;
  logos: { tour?: string; afgc?: string; game?: string; light?: { game: boolean; tour: boolean } };
  /** The deciding event's logo: in the title (in place of the event's name), top right, or not shown. */
  eventLogo?: { url: string; light: boolean; aspect: number; place: RoadLogoPlace; replaces: string };
}
export type RoadLogoPlace = 'title' | 'corner' | 'off';

const TONE: Record<RoadTone, string> = { in: '#8fd18a', maybe: '#e8c66a', out: '#e27d6f' };

export function buildRoad(inp: RoadInput): string {
  const t = inp.theme;
  const ids = new Ids();
  const o: string[] = [svgOpen(inp.fontsCss), defs(t)];
  background(o, t, inp.backdrop);
  const light = !!t.light;
  const panel = light ? '#ffffff' : '#151517';
  const ink = light ? '#1c1c1f' : '#f2f2f2';
  const soft = light ? '#5c5c62' : '#b8b8b8';
  const line = light ? '#c9c9c9' : '#4a4a4f';
  // Condition lines read as sentences: the label font without its wide tracking.
  const body = { ...t.label, spacing: Math.min(t.label.spacing, 0.5) };
  const tone = (k: RoadTone) => (light ? { in: '#2f8f3a', maybe: '#a87a00', out: '#c0392b' }[k] : TONE[k]);
  o.push(
    `<linearGradient id="roadSilver" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f4f2"/><stop offset="0.5" stop-color="#d9dbd6"/><stop offset="1" stop-color="#b9bcb6"/></linearGradient>`,
    `<linearGradient id="roadFade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${panel}" stop-opacity="1"/><stop offset="0.12" stop-color="${panel}" stop-opacity="0.92"/><stop offset="0.6" stop-color="${panel}" stop-opacity="0"/></linearGradient>`
  );

  // ── Header ──
  o.push('<g id="Header">');
  if (inp.logos.tour) o.push(logo(t, inp.logos.tour, 60, 40, 330, 200, inp.logos.light?.tour, { align: 'xMidYMid', id: 'TourLogo' }));
  const ev = inp.eventLogo && inp.eventLogo.url && inp.eventLogo.place !== 'off' ? inp.eventLogo : null;
  const corner = ev?.place === 'corner';
  if (corner) o.push(logo(t, ev!.url, W - 390, 40, 330, 200, ev!.light, { align: 'xMidYMid', id: 'EventLogo' }));
  const cx = corner ? W / 2 + (inp.logos.tour ? 0 : -200) : inp.logos.tour ? 1240 : W / 2;
  const tw = corner ? 1060 : inp.logos.tour ? 1240 : 1700;
  if (inp.kicker) o.push(fitText(t.label, cx, 88, inp.kicker.toUpperCase(), tw, 22, 12, soft, 'middle'));
  if (ev && !corner) {
    // "Road to" + the logo where the event's name was.
    const name = ev.replaces.trim();
    const lead = name && inp.title.toLowerCase().endsWith(name.toLowerCase()) ? inp.title.slice(0, inp.title.length - name.length).trim() : inp.title.trim();
    const aspect = Math.max(0.3, Math.min(ev.aspect || 2.5, 8));
    let ts = 112;
    const total = (size: number) => (lead ? widthOf(t.display, lead, size) + size * 0.3 : 0) + Math.min(size * (lead ? 1.3 : 1.4) * aspect, lead ? 760 : 1100);
    if (total(ts) > tw) ts = Math.max(40, (ts * tw) / total(ts));
    const lh = Math.min(ts * (lead ? 1.3 : 1.4), (lead ? 760 : 1100) / aspect);
    const lw = lh * aspect;
    const x0 = cx - total(ts) / 2;
    const mid = lead ? 194 - ts * 0.36 : 160;
    if (lead) o.push(textEl(t.display, x0, 190, lead, ts, ink, { id: 'Title' }));
    o.push(logo(t, ev.url, x0 + total(ts) - lw, mid - lh / 2, lw, lh, ev.light, { align: 'xMidYMid', id: 'EventLogo' }));
  } else {
    const ts = fitSize(t.display, inp.title, tw, 112);
    o.push(textEl(t.display, cx, 190, inp.title, ts, ink, { anchor: 'middle', id: 'Title' }));
  }
  if (inp.subtitle) o.push(fitText(t.label, cx, 246, inp.subtitle.toUpperCase(), tw, 24, 12, t.c.accent, 'middle'));
  const half = Math.min(330, widthOf(t.label, inp.subtitle.toUpperCase(), 24) / 2);
  o.push(
    `<g stroke="${soft}" fill="${soft}"><line x1="${cx - half}" y1="272" x2="${cx - 24}" y2="272" stroke-width="2"/><line x1="${cx + 24}" y1="272" x2="${cx + half}" y2="272" stroke-width="2"/><path d="M${cx - 12} 272 l12 -6 l12 6 l-12 6 z"/></g>`,
    '</g>'
  );

  // ── Big cards ──
  const small = inp.small.slice(0, 2);
  const big = inp.big.slice(0, 2);
  const top = 300;
  // Tokon paper's footer sits higher (its trim marks), so the cards end higher there.
  const bigH = (small.length ? 520 : 680) - (t.id === 'tokonpaper' ? 44 : 0);
  const gap = 40;
  const bw = big.length > 1 ? (W - 120 - gap) / 2 : W - 120;
  big.forEach((c, n) => {
    const x = 60 + n * (bw + gap);
    const y = top;
    const artX = x + Math.min(530, bw * 0.6);
    const clip = ids.next('rc');
    const aclip = ids.next('ra');
    o.push(`<g id="Card_${esc(c.name).replace(/[^A-Za-z0-9_-]/g, '')}">`);
    o.push(`<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${bw}" height="${bigH}"/></clipPath><clipPath id="${aclip}"><rect x="${artX + 60}" y="${y}" width="${x + bw - artX - 60}" height="${bigH}"/></clipPath>`);
    o.push(`<rect x="${x}" y="${y}" width="${bw}" height="${bigH}" fill="${panel}" stroke="${line}" stroke-width="2"/>`);
    const art = (inp.art[c.key] || []).find((a) => a?.url);
    if (art) {
      o.push(inRegion('road', () => framedArt(art, artX, y, x + bw - artX, bigH, '', aclip, { ax: 0.6 })));
      o.push(`<rect x="${artX + 60}" y="${y}" width="${x + bw - artX - 60}" height="${bigH}" fill="url(#roadFade)"/>`);
    }
    // name bar
    const barW = Math.min(bw * 0.62, 560);
    const plate = t.plates || !light;
    o.push(`<rect x="${x}" y="${y}" width="${barW}" height="74" fill="${plate ? 'url(#roadSilver)' : t.c.accent}"/>`);
    const flag = inp.flags[c.key];
    let nx = x + 24;
    if (flag) {
      o.push(image(flag, nx, y + 22, 46, 31, { fit: 'meet', align: 'xMidYMid' }));
      nx += 62;
    }
    const nameInk = plate ? '#26303a' : t.c.onAccent;
    const full = [c.prefix, c.name].filter(Boolean).join(' ').toUpperCase();
    const ns = fitSize(t.player, full, x + barW - 20 - nx, 56);
    if (c.prefix) {
      const pw = widthOf(t.player, c.prefix.toUpperCase() + ' ', ns);
      o.push(textEl(t.player, nx, y + 37 + ns * 0.36, c.prefix.toUpperCase(), ns, plate ? '#4d6a8a' : nameInk));
      o.push(textEl(t.player, nx + pw, y + 37 + ns * 0.36, c.name.toUpperCase(), ns, nameInk));
    } else o.push(textEl(t.player, nx, y + 37 + ns * 0.36, c.name.toUpperCase(), ns, nameInk));
    if (c.stat) o.push(fitText(t.label, x + 24, y + 116, c.stat.toUpperCase(), artX - x - 10, 20, 12, t.c.accent));
    // rows
    const rows = c.rows.slice(0, 4);
    const step = Math.min(130, (bigH - 150) / Math.max(rows.length, 1));
    let yy = y + 172 + Math.max(0, (bigH - 150 - step * rows.length) / 2);
    const textW = artX + 60 - (x + 246) - 10;
    for (const r of rows) {
      const col = tone(r.tone);
      o.push(`<rect x="${x + 24}" y="${yy - 38}" width="200" height="52" fill="${col}" fill-opacity="0.14" stroke="${col}" stroke-width="2"/>`);
      o.push(fitText(t.player, x + 124, yy - 1, r.label.toUpperCase(), 186, 34, 16, col, 'middle'));
      o.push(fitText(body, x + 246, yy - 14, r.line, textW, 26, 14, ink));
      if (r.sub) o.push(fitText(body, x + 246, yy + 14, r.sub, textW, 19, 12, soft));
      yy += step;
    }
    o.push('</g>');
  });

  // ── Knock-on ──
  if (small.length) {
    const y = top + bigH + 52;
    const lw = 560;
    o.push(
      `<g stroke="${soft}" fill="${soft}"><line x1="${W / 2 - lw}" y1="${y - 24}" x2="${W / 2 - 130}" y2="${y - 24}" stroke-width="2"/><line x1="${W / 2 + 130}" y1="${y - 24}" x2="${W / 2 + lw}" y2="${y - 24}" stroke-width="2"/></g>`,
      textEl(t.label, W / 2, y - 17, 'THE KNOCK-ON', 18, soft, { anchor: 'middle', spacing: 5 })
    );
    const sw = small.length > 1 ? (W - 120 - gap) / 2 : W - 120;
    small.forEach((c, n) => {
      const x = 60 + n * (sw + gap);
      const h = 120;
      const aclip = ids.next('rs');
      const artX = x + sw - 320;
      o.push(`<g id="Small_${n + 1}"><clipPath id="${aclip}"><rect x="${artX}" y="${y}" width="320" height="${h}"/></clipPath>`);
      o.push(`<rect x="${x}" y="${y}" width="${sw}" height="${h}" fill="${panel}" stroke="${line}" stroke-width="2"/>`);
      const art = (inp.art[c.key] || []).find((a) => a?.url);
      if (art) {
        o.push(inRegion('road', () => framedArt(art, artX, y, 320, h, '', aclip, { ax: 0.5 })));
        o.push(`<rect x="${artX}" y="${y}" width="320" height="${h}" fill="url(#roadFade)" clip-path="url(#${aclip})"/>`);
      }
      const flag = inp.flags[c.key];
      let nx = x + 22;
      if (flag) {
        o.push(image(flag, nx, y + 20, 40, 27, { fit: 'meet', align: 'xMidYMid' }));
        nx += 52;
      }
      const full = [c.prefix, c.name].filter(Boolean).join(' ').toUpperCase();
      const ns = fitSize(t.player, full, 360, 40);
      o.push(textEl(t.player, nx, y + 33 + ns * 0.36, full, ns, ink));
      if (c.stat) o.push(fitText(t.label, nx + widthOf(t.player, full, ns) + 16, y + 44, c.stat.toUpperCase(), artX - (nx + widthOf(t.player, full, ns) + 16) - 10, 16, 10, soft));
      o.push(fitText(body, x + 24, y + 82, c.line, artX - x - 34, 22, 12, ink));
      if (c.sub) o.push(fitText(body, x + 24, y + 107, c.sub, artX - x - 34, 17, 11, soft));
      o.push('</g>');
    });
  }

  footer(o, t, { afgc: inp.logos.afgc, game: inp.logos.game, light: inp.logos.light }, inp.footnote.toUpperCase(), inp.hashtag);
  o.push('</svg>');
  return fixImages(o.join('\n'));
}
