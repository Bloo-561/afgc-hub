// src/renderer/lib/graphic-posts.ts
//
// The post that goes with each graphic (Copy post beside Save image): what it shows, what changed,
// the date and the hashtag. Plain text for X / Bluesky; change anything after pasting.
import type { StudioLeaderboard, StudioLeaderRow, StudioRankings } from '../../shared/studio';
import type { UpcomingState } from '../../shared/upcoming';
import type { LayoutId } from '../studio/kit';
import { characterUsage, finalistGroups, raceRows, type LeaderboardInput } from '../studio/leaderboard';

const num = (n: number) => n.toLocaleString('en-US');
const who = (r: { name: string; sponsor?: string }) => [r.sponsor, r.name].filter(Boolean).join(' ');
const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const dayOf = (ts: number, zone?: string) => new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(zone ? { timeZone: zone } : {}) });
const join = (lines: Array<string | false | null | undefined>) =>
  lines
    .filter((l): l is string => typeof l === 'string')
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
const tag = (h: string) => {
  const s = (h || '').trim();
  return s ? (s.startsWith('#') ? s : `#${s.replace(/\s+/g, '')}`) : '';
};

/** What the latest event changed, as lines ("▲ Name: 3rd, +150 (5th → 3rd)"). */
function changeLines(d: StudioLeaderboard, max = 5): string[] {
  const p = d.pulse;
  if (!p?.last) return [];
  const out: string[] = [];
  for (const m of p.movers.slice(0, max)) {
    const gain = m.now - m.before;
    const place = m.placement ? `${ord(m.placement)} at ${p.last.name}` : p.last.name;
    if (m.note === 'direct') out.push(`✅ ${m.name} qualified (${place})`);
    else if (m.note === 'in') out.push(`▲ ${m.name} moves into a spot: ${place}${gain > 0 ? `, +${num(gain)}` : ''}`);
    else if (m.note === 'out') out.push(`▼ ${m.name} drops out of the spots`);
    else if (gain > 0) out.push(`▲ ${m.name}: ${place}, +${num(gain)}${m.rankBefore && m.rankNow && m.rankBefore !== m.rankNow ? ` (${ord(m.rankBefore)} → ${ord(m.rankNow)})` : ''}`);
  }
  for (const n of p.dropped) if (!out.some((l) => l.includes(n))) out.push(`▼ ${n} is pushed out of the spots`);
  return out;
}

const nextLine = (d: StudioLeaderboard) => {
  const p = d.pulse;
  if (!p?.next) return p && !p.eventsLeft ? 'That was the last event of the tour.' : '';
  return `Next: ${p.next.name}${p.next.tier ? ` (${p.next.tier})` : ''}, ${dayOf(p.next.startAt)}${p.eventsLeft > 1 ? ` · ${p.eventsLeft} events left` : ' · the last event'}`;
};

export function leaderboardPost(d: StudioLeaderboard, layout: LayoutId, a: { note: string; showHashtag: boolean; inp: LeaderboardInput }): string {
  const hash = a.showHashtag ? tag(d.hashtag) : '';
  const head = (what: string) => `${d.circuit}: ${what}`;
  const after = d.pulse?.last ? `After ${d.pulse.last.name}` : `As of ${d.updated}`;

  if (layout === 'finalists') {
    const groups = finalistGroups(a.inp);
    const total = groups.reduce((n, g) => n + g.people.length, 0);
    return join([
      head(`the ${total} players qualified${d.finals ? ` for ${titleCase(d.finals)}` : ''}`),
      '',
      ...groups.flatMap((g) => [`${titleCase(g.title)}:`, g.people.map((x) => who(x.r)).join(', '), '']),
      a.note,
      hash,
    ]);
  }
  if (layout === 'usage') {
    const u = characterUsage(a.inp);
    return join([
      head(`character usage${a.inp.mainsOnly ? ' (main characters)' : ''}`),
      `${u.players} players, ${u.list.filter((c) => c.count > 0).length} characters`,
      '',
      ...u.list.filter((c) => c.count > 0).slice(0, 10).map((c, i) => `${i + 1}. ${c.name}: ${c.count} (${Math.round(c.share * 100)}%)`),
      '',
      a.note,
      hash,
    ]);
  }
  if (layout === 'race') {
    const r = raceRows(a.inp);
    const inside = r.rows.slice(0, r.split);
    const outside = r.rows.slice(r.split);
    return join([
      head(`the race for the top ${d.cutoff}`),
      `${after}. The line: ${num(r.line)} pts`,
      '',
      'Holding a spot:',
      ...inside.map((x) => `${x.rank}. ${who(x)}: ${num(x.points)} (+${num(x.points - r.chaser)})`),
      '',
      'Chasing:',
      ...outside.map((x) => `${x.rank}. ${who(x)}: ${num(x.points)} (${num(r.line - x.points)} behind)`),
      '',
      ...changeLines(d, 4),
      '',
      nextLine(d),
      a.note,
      hash,
    ]);
  }
  if (layout === 'slots' || layout === 'bending' || (!d.rows.length && d.slots.length)) {
    const filled = d.slots.filter((s) => s.filled && s.player);
    return join([
      head(`${filled.length} of ${d.slots.length} spots taken${d.finals ? ` for ${titleCase(d.finals)}` : ''}`),
      '',
      ...filled.map((s) => `✅ ${who(s.player as StudioLeaderRow)} (${s.event.replace(/\s+20\d\d$/, '')})`),
      '',
      ...changeLines(d, 3).filter((l) => !l.startsWith('✅')),
      nextLine(d),
      a.note,
      hash,
    ]);
  }
  // Standings (cards, rankings list, combined, regions).
  const pool = d.rows.filter((r) => r.points > 0 || r.status === 'auto');
  const show = Math.min(pool.length, Math.max(8, Math.min(12, d.cutoff || 8)));
  const lines: string[] = [];
  let lineDrawn = false;
  let nonAuto = 0;
  pool.slice(0, show).forEach((r) => {
    if (r.status !== 'auto') nonAuto++;
    if (!lineDrawn && d.cutoff && r.status !== 'auto' && nonAuto === d.cutoff + 1) {
      lines.push(`— top ${d.cutoff} qualify —`);
      lineDrawn = true;
    }
    lines.push(`${r.rank}. ${who(r)}: ${num(r.points)}${r.status === 'auto' ? ' ✅' : r.note ? ` (${titleCase(r.note)})` : ''}`);
  });
  const changes = changeLines(d);
  return join([head(`standings, ${d.updated}`), d.pulse?.last ? `${after}:` : '', '', ...lines, '', ...(changes.length ? [...changes, ''] : []), d.pulse?.line ? `The line for the top ${d.cutoff}: ${num(d.pulse.line)} pts` : '', nextLine(d), a.note, hash]);
}

function titleCase(s: string) {
  return s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
}

export function rankingsPost(d: StudioRankings, rows: StudioLeaderRow[], region: string, showHashtag: boolean): string {
  const move = (r: StudioLeaderRow) => {
    const m = region ? undefined : d.moves[r.discriminator];
    return m === 'new' ? ' (new)' : typeof m === 'number' ? (m > 0 ? ` (▲${m})` : ` (▼${-m})`) : '';
  };
  return join([
    `${d.game}: ${region || 'World'} rankings, top ${rows.length} · ${titleCase(d.month)}`,
    '',
    ...rows.map((r) => `${r.rank}. ${who(r)}${move(r)}`),
    '',
    `${num(d.ranked)} ranked players${region ? '' : '. Arrows: places moved since last month'}`,
    showHashtag ? '#AFGC' : '',
  ]);
}

interface RoadPerson {
  name: string;
  prefix: string;
  stat: string;
  rows: Array<{ label: string; line: string }>;
  line: string;
}
export function roadPost(o: { title: string; subtitle: string; circuit: string; big: RoadPerson[]; small: RoadPerson[]; footnote: string; hashtag: string }): string {
  const name = (c: RoadPerson) => [c.prefix, c.name].filter(Boolean).join(' ');
  return join([
    `${o.title}${o.subtitle ? ` (${titleCase(o.subtitle)})` : ''}`,
    `${o.circuit}: who can still make it, and what they need`,
    '',
    ...o.big.flatMap((c) => [`${name(c)}${c.stat ? ` · ${c.stat}` : ''}`, ...c.rows.filter((r) => r.line).map((r) => `  ${titleCase(r.label)}: ${r.line}`), '']),
    ...o.small.filter((c) => c.line).map((c) => `${name(c)}: ${c.line}`),
    '',
    o.footnote,
    tag(o.hashtag),
  ]);
}

export function upcomingPost(s: UpcomingState): string {
  const zone = s.timezone || undefined;
  const same = !s.endAt || dayOf(s.startAt, zone) === dayOf(s.endAt, zone);
  const dates = s.dates ? titleCase(s.dates) : same ? dayOf(s.startAt, zone) : `${dayOf(s.startAt, zone)} – ${dayOf(s.endAt, zone)}`;
  const place = s.online ? 'Online' : s.place ? titleCase(s.place) : [s.city, s.state || s.countryName].filter(Boolean).join(', ');
  const shown = [...s.events].filter((e) => e.role === 'main' || e.role === 'side').sort((a, b) => a.order - b.order);
  const line = (e: (typeof shown)[number]) => `• ${e.label || e.gameName || e.name}${s.showEntrants && e.entrants ? ` (${num(e.entrants)})` : ''}${e.tourText ? ` · ${titleCase(e.tourText)}` : ''}`;
  const mains = shown.filter((e) => e.role === 'main');
  const sides = shown.filter((e) => e.role === 'side');
  const reg = s.registration?.closesAt && s.registration.closesAt > Date.now() / 1000 ? `Registration closes ${dayOf(s.registration.closesAt, zone)}` : s.registration?.closesText || '';
  const streams = [...new Set(s.channels.map((c) => c.url).filter(Boolean))];
  return join([
    `${s.title || s.name}`,
    [dates, place].filter(Boolean).join(' · '),
    '',
    ...mains.map(line),
    sides.length ? `Side games: ${sides.map((e) => e.short || e.label || e.gameName).join(', ')}` : '',
    '',
    reg,
    streams.length ? `Streams: ${streams.join(' · ')}` : '',
    s.footerLink || '',
    /^#/.test(s.footerRight || '') ? s.footerRight : '',
  ]);
}
