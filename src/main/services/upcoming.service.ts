// src/main/services/upcoming.service.ts
//
// Upcoming Event graphic. Reads a tournament (plus optional side-event /
// community tournaments) from start.gg, sorts its events into what the
// graphic shows, and remembers your edits per tournament. The picture itself
// is drawn in the window (src/renderer/upcoming/build.ts); this file supplies
// the data, the pictures it embeds, and writes the finished files.
import { blockedMap } from './blocklist';
import { EVENTS_EXPORTS, eventFolder } from './exports';
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { app, nativeImage } from 'electron';
import crypto from 'crypto';
import { db } from '../db/database';
import { log } from '../logger';
import { startgg } from './import.service';
import { tournamentSlugFrom, StartggError } from '../startgg/client';
import { UPCOMING_TOURNAMENT } from '../startgg/queries';
import { GRAPHICS_ASSETS, characterImageFile, characterNamesWithArt, circuitLogoFile, movedAsset } from './circuit.service';
import { findCountry } from './countries';
import { flagFileName } from './flags';
import { getSecret } from '../settings';
import { lastChampions } from './liquipedia-champions';
import type { UpcomingChannel, UpcomingEvent, UpcomingExportPage, UpcomingRecent, UpcomingRole, UpcomingScope, UpcomingState, UpcomingStatics, UpcomingTour, WeekendSettings } from '../../shared/upcoming';

const ROOT = path.dirname(GRAPHICS_ASSETS); // ...\Pictures\AFGC 2026 v2
const GAME_LOGOS = path.join(GRAPHICS_ASSETS, 'game logos');
const EVENT_LOGOS = path.join(GRAPHICS_ASSETS, 'event logos');
const TOURNAMENT_LOGOS = path.join(GRAPHICS_ASSETS, 'tournament logos');
export const UPCOMING_EXPORTS = EVENTS_EXPORTS;
const IMG_RE = /\.(png|jpe?g|webp|svg)$/i;

/* ───────────── known games: logo file, short name, display name ───────────── */

interface KnownGame {
  re: RegExp;
  logo: string;
  short: string;
  label: string;
}

// Checked in order; the first match wins.
const KNOWN: KnownGame[] = [
  { re: /guilty gear.*strive/i, logo: 'GGST', short: 'GGST', label: 'GUILTY GEAR -STRIVE-' },
  { re: /xrd/i, logo: 'Rev2', short: 'XRD REV 2', label: 'GUILTY GEAR XRD REV 2' },
  { re: /accent core|xx.*\+\s*r|\bac\s*\+\s*r/i, logo: 'GGAC+R', short: 'XX AC+R', label: 'GUILTY GEAR XX AC+R' },
  { re: /granblue.*rising/i, logo: 'GBVSR', short: 'GBVSR', label: 'GRANBLUE FANTASY VERSUS: RISING' },
  { re: /granblue/i, logo: 'GBVS', short: 'GBVS', label: 'GRANBLUE FANTASY VERSUS' },
  { re: /t[oōô]kon/i, logo: 'TOKON', short: 'MARVEL TŌKON', label: 'MARVEL TŌKON: FIGHTING SOULS' },
  { re: /central fiction/i, logo: 'BBCF', short: 'BBCF', label: 'BLAZBLUE: CENTRAL FICTION' },
  { re: /cross tag/i, logo: 'BBTAG', short: 'BBTAG', label: 'BLAZBLUE: CROSS TAG BATTLE' },
  { re: /dragon ?ball fighter ?z/i, logo: 'DBFZ', short: 'DBFZ', label: 'DRAGON BALL FIGHTERZ' },
  { re: /current code|\baacc\b/i, logo: 'MBAACC', short: 'MBAACC', label: 'MELTY BLOOD AACC' },
  { re: /type lumina/i, logo: 'MBTL', short: 'MBTL', label: 'MELTY BLOOD: TYPE LUMINA' },
  { re: /persona 4 arena/i, logo: 'P4AU', short: 'P4AU', label: 'PERSONA 4 ARENA ULTIMAX' },
  { re: /skullgirls/i, logo: 'SG2ND', short: 'SKULLGIRLS', label: 'SKULLGIRLS 2ND ENCORE' },
  { re: /under night.*(\bii\b|sys|celes)/i, logo: 'UNI2', short: 'UNI2', label: 'UNDER NIGHT IN-BIRTH II' },
  { re: /under night/i, logo: 'UNIST', short: 'UNIST', label: 'UNDER NIGHT IN-BIRTH EXE:LATE[ST]' },
  { re: /avatar legends/i, logo: 'Avatar Legends', short: 'AVATAR LEGENDS', label: 'AVATAR LEGENDS' },
  { re: /arcana heart/i, logo: 'AH3LMSSX', short: 'ARCANA HEART 3', label: 'ARCANA HEART 3 LMSS XTEND' },
  { re: /chaos code/i, logo: 'CCNSC', short: 'CHAOS CODE', label: 'CHAOS CODE' },
  { re: /fighting climax|dengeki/i, logo: 'DFCI', short: 'DFCI', label: 'DENGEKI BUNKO: FIGHTING CLIMAX IGNITION' },
  { re: /dnf duel/i, logo: 'DNFD', short: 'DNF DUEL', label: 'DNF DUEL' },
  { re: /hunter.?x.?hunter/i, logo: 'HXHNI', short: 'HXH NEN X IMPACT', label: 'HUNTER×HUNTER NEN×IMPACT' },
  { re: /idol showdown/i, logo: 'IS', short: 'IDOL SHOWDOWN', label: 'IDOL SHOWDOWN' },
  { re: /kill la kill/i, logo: 'KLKIF', short: 'KILL LA KILL IF', label: 'KILL LA KILL -IF-' },
  { re: /sailor moon/i, logo: 'SMS', short: 'SAILOR MOON S', label: 'SAILOR MOON S' },
  { re: /gundam/i, logo: 'MBON', short: 'GUNDAM EXVS', label: 'GUNDAM EXTREME VS. MAXIBOOST ON' },
];

function known(gameName: string): KnownGame | null {
  return KNOWN.find((k) => k.re.test(gameName)) || null;
}

let logoFolderCache: { at: number; files: string[] } | null = null;
function gameLogoFiles(): string[] {
  if (logoFolderCache && Date.now() - logoFolderCache.at < 5000) return logoFolderCache.files;
  let files: string[] = [];
  try {
    files = fs.readdirSync(GAME_LOGOS).filter((f) => IMG_RE.test(f));
  } catch {
    files = [];
  }
  logoFolderCache = { at: Date.now(), files };
  return files;
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(IMG_RE, '')
    .split(/[^a-z0-9+]+/)
    .filter((w) => w && !['logo', 'the', 'png', 'image', 'white', 'allmode', 'darkmode'].includes(w));

/** Logo for a game from Assets\game logos: known file name, then its short name, then word match. */
export function findGameLogo(gameName: string, abbr: string): string {
  const files = gameLogoFiles();
  const byStem = new Map(files.map((f) => [f.replace(IMG_RE, '').toLowerCase(), f]));
  const k = known(gameName);
  for (const stem of [k?.logo, abbr, k?.short].filter(Boolean) as string[]) {
    const f = byStem.get(stem.toLowerCase());
    if (f) return path.join(GAME_LOGOS, f);
  }
  const have = new Set(words(gameName));
  let best: { f: string; n: number } | null = null;
  for (const f of files) {
    const lw = words(f);
    if (lw.length && lw.every((w) => have.has(w)) && (!best || lw.length > best.n)) best = { f, n: lw.length };
  }
  return best ? path.join(GAME_LOGOS, best.f) : '';
}

/** Tournament logo in Assets\tournament logos or \event logos (every word of the file name in the tournament name). */
function findEventLogo(name: string, slug: string): string {
  const GENERIC = new Set(['allmode', 'darkmode', 'lightmode', 'logo', 'fff', 'white', 'black', 'image', 'untitled']);
  const w = (s: string) =>
    s
      .toLowerCase()
      .replace(IMG_RE, '')
      .split(/[^a-z0-9]+/)
      .map((x) => x.replace(/20\d\d$/, ''))
      .filter((x) => x && !/^\d+$/.test(x) && !GENERIC.has(x));
  const have = new Set([...w(name), ...w(slug)]);
  let best: { p: string; n: number } | null = null;
  for (const folder of [EVENT_LOGOS, TOURNAMENT_LOGOS]) {
    let files: string[] = [];
    try {
      files = fs.readdirSync(folder).filter((f) => IMG_RE.test(f) && !/\.svg$/i.test(f));
    } catch {
      continue;
    }
    for (const f of files) {
      if (f.replace(IMG_RE, '').toLowerCase() === slug.toLowerCase()) return path.join(folder, f);
      const lw = w(f);
      if (lw.length && lw.every((x) => have.has(x)) && (!best || lw.length > best.n)) best = { p: path.join(folder, f), n: lw.length };
    }
  }
  return best ? best.p : '';
}

/** Saves the start.gg profile picture to Assets\event logos when you have no logo of your own. */
async function downloadEventLogo(slug: string, images: any[]): Promise<string> {
  const img = (images || []).find((i: any) => i?.type === 'profile') || (images || [])[0];
  if (!img?.url) return '';
  try {
    const res = await axios.get(img.url, { responseType: 'arraybuffer', timeout: 20_000 });
    const ext = /png/i.test(String(res.headers['content-type'] || img.url)) ? 'png' : 'jpg';
    fs.mkdirSync(EVENT_LOGOS, { recursive: true });
    const file = path.join(EVENT_LOGOS, `${slug}.${ext}`);
    fs.writeFileSync(file, Buffer.from(res.data));
    return file;
  } catch (err) {
    log(`Upcoming: couldn't download the logo for ${slug}: ${(err as Error)?.message || err}`);
    return '';
  }
}

/* ───────────── classification ───────────── */

interface GameInfo {
  status: string;
  abbr: string;
  name: string;
}

async function gameInfo(): Promise<Map<number, GameInfo>> {
  const rows = await db.all<{ id: number; name: string; abbr: string; status: string }>(
    `SELECT startgg_id AS id, name, COALESCE(abbr, '') AS abbr, COALESCE(status, 'active') AS status FROM games`
  );
  const aliases = await db.all<{ a: number; c: number }>(`SELECT alias_startgg_id AS a, canonical_startgg_id AS c FROM game_aliases`).catch(() => []);
  const map = new Map(rows.map((r) => [r.id, { status: r.status, abbr: r.abbr, name: r.name }]));
  // Games on the block list (they have no row in games).
  for (const [id, b] of await blockedMap('game')) if (!map.has(id)) map.set(id, { status: 'blocked', abbr: '', name: b.name });
  for (const { a, c } of aliases) {
    const canon = map.get(c);
    if (canon && !map.has(a)) map.set(a, canon);
  }
  return map;
}

const TEAM_RE = /\b(2v2|3v3|5v5|waseda|teams?|doubles|duos|crew|squad|tag team)\b/i;

/** Tour badge from the event's name, e.g. "[AWT 26-27 Gold Event]" or "[GBVS World Tour 4★ Star Event]". */
function tourFromName(name: string): { tour: UpcomingTour; tourText: string; stake: string } | null {
  if (/\bawt\b|arc world tour/i.test(name)) {
    const tier = /(platinum\s*\+|platinum|gold\s*\+|gold|silver|bronze)/i.exec(name)?.[1] || '';
    const t = tier.replace(/\s+/g, '').toUpperCase();
    return { tour: 'awt', tourText: `ARC WORLD TOUR${t ? ` · ${t} EVENT` : ''}`, stake: /platinum/i.test(t) ? 'WINNER QUALIFIES FOR THE ARC WORLD TOUR FINALS' : '' };
  }
  if (/gbvs\s*world tour|gbvswt|granblue.*world tour/i.test(name)) {
    const stars = /(\d)\s*(★|star)/i.exec(name)?.[1];
    return { tour: 'gbvs', tourText: `GBVS WORLD TOUR${stars ? ` · ${stars}★ EVENT` : ''}`, stake: stars === '5' ? 'WINNER QUALIFIES FOR THE GBVS CYGAMES CUP' : '' };
  }
  return null;
}

/** Tour badge from the app's circuits, for events you already imported and added to one. */
async function toursFromCircuits(eventIds: number[]): Promise<Map<number, { tour: UpcomingTour; tourText: string; stake: string }>> {
  const out = new Map<number, { tour: UpcomingTour; tourText: string; stake: string }>();
  if (!eventIds.length) return out;
  const rows = await db.all<{ event_id: number; tier_name: string; cid: number; cname: string }>(
    `SELECT ct.event_id, ct.tier_name, c.id AS cid, c.name AS cname FROM circuit_tournaments ct JOIN circuits c ON c.id = ct.circuit_id
     WHERE ct.event_id IN (${eventIds.map(() => '?').join(',')})`,
    eventIds
  ).catch(() => []);
  for (const r of rows) {
    const tour: UpcomingTour = /arc world tour|\bawt\b/i.test(r.cname) ? 'awt' : /granblue|gbvs/i.test(r.cname) ? 'gbvs' : 'other';
    const tourName = tour === 'awt' ? 'ARC WORLD TOUR' : tour === 'gbvs' ? 'GBVS WORLD TOUR' : r.cname.toUpperCase();
    const tier = (r.tier_name || '').trim();
    const tierText = !tier ? '' : /qualif/i.test(tier) ? 'QUALIFIER' : `${tier.toUpperCase()}${/event$/i.test(tier) ? '' : ' EVENT'}`;
    const rule = await db.get<{ m: number }>(
      `SELECT MAX(aq.max_placement) AS m FROM circuit_auto_qualify aq WHERE aq.circuit_id = ? AND aq.tier_group IN (
         SELECT COALESCE(NULLIF(tier_group, ''), tier_name) FROM circuit_points_config WHERE circuit_id = ? AND tier_name = ? UNION SELECT ?)`,
      [r.cid, r.cid, tier, tier]
    ).catch(() => undefined);
    const m = Number(rule?.m) || 0;
    const finals = tour === 'awt' ? 'THE ARC WORLD TOUR FINALS' : tour === 'gbvs' ? 'THE GBVS CYGAMES CUP' : 'THE FINALS';
    out.set(r.event_id, { tour, tourText: tierText ? `${tourName} · ${tierText}` : tourName, stake: m === 1 ? `WINNER QUALIFIES FOR ${finals}` : m > 1 ? `TOP ${m} QUALIFY FOR ${finals}` : '' });
  }
  return out;
}

/* ───────────── start.gg ───────────── */

async function fetchTournament(slug: string): Promise<any> {
  const client = await startgg();
  try {
    const d = await client.request<{ tournament: any }>(UPCOMING_TOURNAMENT, { slug });
    if (!d.tournament) throw new StartggError(`start.gg has no tournament "${slug}".`, 'notfound');
    return d.tournament;
  } catch (err) {
    if (!(err instanceof StartggError) || err.kind !== 'graphql') throw err;
    // An optional field was rejected: fall back to the import query.
    log(`Upcoming: full tournament query failed (${err.message}); using the basic one`);
    const t = await client.tournament(slug);
    if (!t) throw new StartggError(`start.gg has no tournament "${slug}".`, 'notfound');
    return t;
  }
}

/** "HeadstomperTV2" → ["Headstomper", "TV2"]. */
const tokens = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1$2').split(/[\s_\-.]+/).filter(Boolean);
const GENERIC_TOKENS = /^(team|official|the|tv|eu|na|us|uk|jp|fgc|gaming|esports|live|stream|channel)$/i;

function channelsFrom(t: any): UpcomingChannel[] {
  const raw: Array<{ name: string; src: string }> = [];
  for (const s of t?.streams || []) {
    const name = String(s?.streamName || '').trim();
    if (name && !raw.some((c) => c.name.toLowerCase() === name.toLowerCase())) raw.push({ name, src: String(s?.streamSource || '').toUpperCase() });
  }
  return raw.map(({ name, src }) => {
    const tk = tokens(name);
    // Channels that share a first word ("HeadstomperTV", "HeadstomperTV2") are told apart by the rest ("TV", "TV2").
    const shared = tk.length > 1 && raw.some((o) => o.name !== name && tokens(o.name)[0]?.toLowerCase() === tk[0].toLowerCase());
    const label = shared ? tk.slice(1).join('') : tk.filter((x) => !GENERIC_TOKENS.test(x)).sort((a, b) => b.length - a.length)[0] || name;
    return { key: name, label: label.toUpperCase().slice(0, 10), url: src === 'YOUTUBE' ? `youtube.com/@${name}` : `twitch.tv/${name}` };
  });
}

const placeOf = (t: any, countryName: string) => {
  if (t?.isOnline) return 'ONLINE';
  const city = String(t?.city || '').trim();
  const cc = String(t?.countryCode || '').toUpperCase();
  const st = String(t?.addrState || '').trim();
  const second = ['US', 'CA', 'AU'].includes(cc) && st && st.length <= 3 ? st : countryName;
  return [city, second].filter(Boolean).join(', ').toUpperCase();
};

/**
 * Time zones for a new event: UTC for everyone, then the 2-3 regions with the most viewers that the
 * venue's own time doesn't already cover (North America east and west, Europe, Japan/Korea).
 */
function defaultZones(local: string, countryCode: string): string[] {
  const region = local.split('/')[0];
  const americas = region === 'America' || ['US', 'CA', 'MX', 'BR', 'AR', 'CL', 'PE', 'CO'].includes(countryCode);
  const asia = region === 'Asia' || region === 'Australia' || region === 'Pacific';
  const westUS = /Los_Angeles|Vancouver|Tijuana|Phoenix|Denver|Edmonton|Boise/.test(local);
  let picks: string[];
  // In the Americas the other US coast is added (ET + PT cover North America; Central is skipped).
  if (americas) picks = [westUS ? 'America/New_York' : 'America/Los_Angeles', 'Europe/Paris', 'Asia/Tokyo'];
  else if (asia) picks = ['America/Los_Angeles', 'America/New_York', 'Europe/Paris'];
  else picks = ['America/New_York', 'America/Los_Angeles', 'Asia/Tokyo']; // Europe, Africa, Middle East
  return ['UTC', ...picks.filter((z) => z !== local)].filter((z) => z !== local && !(local === 'Etc/UTC' && z === 'UTC'));
}

/* ───────────── state ───────────── */

const KEY = (slug: string) => `upcoming.${slug}`;

/** Old saves had "team" and "community" games: they are side games now. */
const asRole = (r: unknown): UpcomingRole => (r === 'main' || r === 'hidden' ? r : 'side');

async function readState(slug: string): Promise<UpcomingState | null> {
  const row = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = ?`, [KEY(slug)]);
  if (!row) return null;
  try {
    const s = JSON.parse(row.value) as UpcomingState;
    s.events = (s.events || []).map((e) => ({ ...e, role: asRole(e.role), autoRole: e.autoRole ? asRole(e.autoRole) : e.autoRole }));
    return s;
  } catch {
    return null;
  }
}

export async function saveUpcoming(state: UpcomingState): Promise<{ savedAt: number }> {
  if (!state?.slug) throw new Error('Nothing to save');
  const savedAt = Math.floor(Date.now() / 1000);
  await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`, [KEY(state.slug), JSON.stringify({ ...state, savedAt })]);
  return { savedAt };
}

export async function recentUpcoming(): Promise<UpcomingRecent[]> {
  const rows = await db.all<{ value: string }>(`SELECT value FROM config WHERE key LIKE 'upcoming.%'`);
  const out: UpcomingRecent[] = [];
  for (const r of rows) {
    try {
      const s = JSON.parse(r.value) as UpcomingState;
      out.push({ slug: s.slug, title: s.title || s.name, startAt: s.startAt, savedAt: s.savedAt || 0 });
    } catch {
      /* skip */
    }
  }
  return out.sort((a, b) => b.savedAt - a.savedAt).slice(0, 12);
}

const WEEKEND_KEY = 'weekend.current';
/** The This Weekend graphic's settings (title, tournaments and their size). */
export async function getWeekend(): Promise<WeekendSettings | null> {
  const row = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = ?`, [WEEKEND_KEY]);
  if (!row) return null;
  try {
    return JSON.parse(row.value) as WeekendSettings;
  } catch {
    return null;
  }
}
export async function saveWeekend(settings: WeekendSettings): Promise<void> {
  await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`, [WEEKEND_KEY, JSON.stringify(settings)]);
}

export async function forgetUpcoming(slug: string): Promise<void> {
  await db.run(`DELETE FROM config WHERE key = ?`, [KEY(slug)]);
}

/**
 * Loads a tournament for the editor. With a saved version and no refresh,
 * returns that. Otherwise reads start.gg and keeps every choice you made
 * (roles, names, tours, tags, logos, schedule) for events it already knew.
 */
export async function loadUpcoming(input: string, opts: { refresh?: boolean; sources?: string[] } = {}): Promise<UpcomingState> {
  const slug = tournamentSlugFrom(input || '');
  if (!slug) throw new Error('Paste a start.gg tournament link.');
  const saved = await readState(slug);
  if (saved && !opts.refresh && !opts.sources) return saved;

  const sources = [...new Set((opts.sources ?? saved?.sources ?? []).map((s) => tournamentSlugFrom(s) || '').filter((s) => s && s !== slug))];
  const main = await fetchTournament(slug);
  const extras: any[] = [];
  for (const s of sources) {
    try {
      extras.push(await fetchTournament(s));
    } catch (err) {
      log(`Upcoming: couldn't read ${s}: ${(err as Error)?.message || err}`);
    }
  }

  const games = await gameInfo();
  const allEvents = [
    ...(main.events || []).map((e: any) => ({ e, src: slug, extra: false })),
    ...extras.flatMap((t) =>
      (t.events || []).map((e: any) => ({ e, src: String(t.slug || '').replace(/^tournament\//, ''), extra: true, sideTournament: /side event/i.test(String(t.name || '')) }))
    ),
  ] as Array<{ e: any; src: string; extra: boolean; sideTournament?: boolean }>;
  const ids = allEvents.map((x) => Number(x.e.id)).filter(Boolean);
  const circuitTours = await toursFromCircuits(ids);
  // "MAIN EVENT: ..." naming: only those are main, the rest are side events.
  const namedMain = allEvents.some((x) => !x.extra && /main event/i.test(x.e.name || ''));
  const prevByKey = new Map((saved?.events || []).map((e) => [e.key, e]));

  const events: UpcomingEvent[] = allEvents.map(({ e, src, extra, sideTournament }, i) => {
    const gameId = e.videogame?.id != null ? Number(e.videogame.id) : null;
    const gameName = String(e.videogame?.name || '');
    const g = gameId != null ? games.get(gameId) : undefined;
    const scope: UpcomingScope = g ? (g.status === 'active' ? 'anime' : g.status === 'blocked' ? 'other' : 'unknown') : 'unknown';
    const teams = Number(e.type) === 5 || Number(e.teamRosterSize?.maxPlayers) > 1 || TEAM_RE.test(e.name || '');
    const isMain = !extra && !/side event|community|amateur|redemption|ladder|casual/i.test(e.name || '') && (!namedMain || /main event/i.test(e.name || ''));
    const k = known(gameName || e.name || '');
    const fromName = tourFromName(e.name || '');
    const fromCircuit = circuitTours.get(Number(e.id));
    const tour = fromCircuit || fromName;
    // Team events and community brackets are side games.
    const autoRole: UpcomingRole = !teams && !extra && isMain ? 'main' : 'side';
    const fresh: UpcomingEvent = {
      key: String(e.id),
      eventId: Number(e.id),
      source: src,
      name: String(e.name || ''),
      gameId,
      gameName,
      scope,
      teams,
      entrants: Number(e.numEntrants) || 0,
      startAt: Number(e.startAt) || null,
      // Only games you track as anime go on automatically; the rest wait in the hidden list.
      role: scope === 'anime' ? autoRole : 'hidden',
      autoRole,
      order: i,
      label: k?.label || gameName.toUpperCase() || String(e.name || '').toUpperCase(),
      short: k?.short || g?.abbr?.toUpperCase() || gameName.toUpperCase(),
      logo: findGameLogo(gameName || e.name || '', g?.abbr || ''),
      tour: tour?.tour || '',
      tourText: tour?.tourText || '',
      stake: tour?.stake || '',
      tag: '',
    };
    const prev = prevByKey.get(fresh.key);
    if (!prev) return fresh;
    // Keep your edits; refresh what start.gg owns. A game that was hidden only because
    // you didn't track it yet comes on once you track it on the Games page.
    const role = prev.role === 'hidden' && prev.scope !== 'anime' && scope === 'anime' ? autoRole : prev.role;
    return { ...prev, role, autoRole, name: fresh.name, gameId, gameName, scope, teams, entrants: fresh.entrants, startAt: fresh.startAt, source: src, logo: prev.logo && fs.existsSync(prev.logo) ? prev.logo : fresh.logo };
  });
  // Hand-added rows survive a refresh too.
  for (const prev of saved?.events || []) if (prev.key.startsWith('custom-')) events.push(prev);
  events.sort((a, b) => a.order - b.order);

  const countryName = findCountry(main.countryCode)?.name || '';
  const timezone = String(main.timezone || saved?.timezone || 'UTC');
  let logo = saved?.logo && fs.existsSync(movedAsset(saved.logo)) ? movedAsset(saved.logo) : findEventLogo(String(main.name || ''), slug);
  if (!logo) logo = await downloadEventLogo(slug, main.images);

  const freshChannels = channelsFrom(main);
  const channels = saved?.channels?.length
    ? [...saved.channels, ...freshChannels.filter((c) => !saved.channels.some((s) => s.key.toLowerCase() === c.key.toLowerCase()))]
    : freshChannels;

  const state: UpcomingState = {
    version: 1,
    slug,
    sources,
    tournamentId: Number(main.id) || 0,
    name: String(main.name || slug),
    title: saved?.title || String(main.name || slug).toUpperCase(),
    kicker: saved?.kicker || 'UPCOMING EVENT',
    startAt: Number(main.startAt) || 0,
    endAt: Number(main.endAt) || Number(main.startAt) || 0,
    timezone,
    city: String(main.city || ''),
    state: String(main.addrState || ''),
    countryCode: String(main.countryCode || ''),
    countryName,
    online: !!main.isOnline,
    dates: saved?.dates || '',
    place: saved?.place || placeOf(main, countryName),
    logo,
    footerLink: saved?.footerLink || `start.gg/${slug}`,
    footerRight: saved?.footerRight ?? (main.hashtag ? `#${String(main.hashtag).replace(/^#/, '')}` : ''),
    entrantsAsOf: Math.floor(Date.now() / 1000),
    showEntrants: saved?.showEntrants ?? true,
    registration: {
      show: saved?.registration?.show ?? Number(main.registrationClosesAt) * 1000 > Date.now(),
      closesAt: Number(main.registrationClosesAt) || saved?.registration?.closesAt || null,
      closesText: saved?.registration?.closesText || '',
      lines: saved?.registration?.lines || [],
    },
    teamTitle: saved?.teamTitle || 'TEAM EVENTS',
    communityTitle: saved?.communityTitle || 'COMMUNITY BRACKETS',
    communityExtra: saved?.communityExtra || '',
    communityNote: saved?.communityNote || '',
    channels,
    schedule: saved?.schedule || [],
    zones: saved?.zones?.length ? saved.zones : defaultZones(timezone, String(main.countryCode || '')),
    scheduleNote: saved?.scheduleNote || 'SUBJECT TO CHANGE',
    // Your look choices survive a refresh from start.gg.
    ...(saved?.scheduleStyle ? { scheduleStyle: saved.scheduleStyle } : {}),
    ...(saved?.timelineFill ? { timelineFill: saved.timelineFill } : {}),
    ...(saved?.blockMark ? { blockMark: saved.blockMark } : {}),
    ...(saved?.scheduleArt !== undefined ? { scheduleArt: saved.scheduleArt } : {}),
    ...(saved?.artStyle ? { artStyle: saved.artStyle } : {}),
    ...(saved?.background ? { background: saved.background, backgroundOpacity: saved.backgroundOpacity, matchBackground: saved.matchBackground } : {}),
    ...(saved?.mainTitle ? { mainTitle: saved.mainTitle } : {}),
    ...(saved?.sideTitle ? { sideTitle: saved.sideTitle } : {}),
    events,
    savedAt: 0,
  };
  await saveUpcoming(state);
  return state;
}

/* ───────────── pictures for the graphic ───────────── */

const imageCache = new Map<string, { mtime: number; url: string }>();

/** Shrinks a big PNG/JPG, trims empty transparent edges, and returns it as a data: URL. */
let artCacheDir: string | null = null;
function artCacheFile(key: string): string {
  try {
    artCacheDir ??= path.join(app.getPath('userData'), 'art-cache');
    return path.join(artCacheDir, `${crypto.createHash('sha1').update(key).digest('hex')}.png`);
  } catch {
    return '';
  }
}

export function imageDataUrl(file: string, maxW = 800, trim = true): string {
  if (!file) return '';
  file = movedAsset(file); // saved under the old v2 folder
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    return '';
  }
  const key = `${file}|${maxW}|${trim ? 1 : 0}`;
  const hit = imageCache.get(key);
  if (hit && hit.mtime === stat.mtimeMs) return hit.url;
  // Shrinking and trimming a big picture is the slow part, so the result is also kept on disk
  // (app data \ art-cache) and reused after a restart for as long as the source file hasn't changed.
  const shrinkable = /\.(png|jpe?g)$/i.test(file) && stat.size > 150_000;
  const disk = shrinkable ? artCacheFile(`${key}|${stat.mtimeMs}|${stat.size}`) : '';
  if (disk) {
    try {
      const saved = fs.readFileSync(disk);
      if (saved.length) {
        const cached = `data:image/png;base64,${saved.toString('base64')}`;
        imageCache.set(key, { mtime: stat.mtimeMs, url: cached });
        return cached;
      }
    } catch {
      /* not cached yet */
    }
  }
  let url = '';
  try {
    if (/\.(png|jpe?g)$/i.test(file)) {
      let img = nativeImage.createFromPath(file);
      if (!img.isEmpty()) {
        // Huge files (a 9600 px logo) are first shrunk to twice the target so trimming stays quick.
        let { width, height } = img.getSize();
        if (width > maxW * 2 || height > maxW * 2) {
          img = width >= height ? img.resize({ width: maxW * 2, quality: 'best' }) : img.resize({ height: maxW * 2, quality: 'best' });
          ({ width, height } = img.getSize());
        }
        // Trim fully transparent borders so logos fill their boxes.
        const bmp = img.toBitmap(); // BGRA
        let x0 = width, y0 = height, x1 = -1, y1 = -1;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (bmp[(y * width + x) * 4 + 3] > 12) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
          }
        }
        if (trim && x1 >= x0 && y1 >= y0 && (x0 > 2 || y0 > 2 || x1 < width - 3 || y1 < height - 3)) {
          img = img.crop({ x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 });
        }
        // Then down to the target, measured after trimming so the logo itself keeps its detail.
        ({ width, height } = img.getSize());
        if (width > maxW || height > maxW) {
          img = width >= height ? img.resize({ width: maxW, quality: 'best' }) : img.resize({ height: maxW, quality: 'best' });
        }
        url = img.toDataURL();
        if (disk) {
          try {
            fs.mkdirSync(path.dirname(disk), { recursive: true });
            fs.writeFileSync(disk, img.toPNG());
          } catch {
            /* the cache is only a shortcut */
          }
        }
      }
    }
    if (!url) {
      const ext = (path.extname(file).slice(1) || 'png').toLowerCase();
      const mime = ext === 'jpg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : `image/${ext}`;
      url = `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
    }
  } catch (err) {
    log(`Upcoming: couldn't read ${file}: ${(err as Error)?.message || err}`);
    url = '';
  }
  imageCache.set(key, { mtime: stat.mtimeMs, url });
  return url;
}

export async function upcomingAssets(paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const p of [...new Set(paths || [])]) if (p) out[p] = imageDataUrl(p);
  return out;
}

const ZONE_FLAGS = ['United-States.png', 'European-Union.png', 'United-Kingdom.png', 'Japan.png', 'South-Korea.png', 'Australia.png', 'Brazil.png', 'Mexico.png'];

/** Twitch / YouTube / Kick logos for the stream key: Assets\platform logos\<Name>.png (any case, png/jpg/webp). */
function platformLogos(): Partial<Record<'twitch' | 'youtube' | 'kick', string>> {
  const out: Partial<Record<'twitch' | 'youtube' | 'kick', string>> = {};
  const files: string[] = [];
  for (const sub of ['stream assets', 'platform logos']) {
    try {
      for (const n of fs.readdirSync(path.join(GRAPHICS_ASSETS, sub))) files.push(path.join(GRAPHICS_ASSETS, sub, n));
    } catch {
      /* folder not there */
    }
  }
  for (const key of ['twitch', 'youtube', 'kick'] as const) {
    const f = files.find((n) => /\.(png|jpe?g|webp|svg)$/i.test(n) && path.basename(n).toLowerCase().replace(/[^a-z]/g, '').startsWith(key));
    if (f) out[key] = imageDataUrl(f, 300);
  }
  return out;
}

function fontsCss(): string {
  const dir = path.join(ROOT, 'Font');
  const faces: Array<[string, string, number]> = [
    ['Montserrat', 'Montserrat/static/Montserrat-Black.ttf', 900],
    ['Montserrat', 'Montserrat/static/Montserrat-ExtraBold.ttf', 800],
    ['Montserrat', 'Montserrat/static/Montserrat-Bold.ttf', 700],
    ['Montserrat', 'Montserrat/static/Montserrat-SemiBold.ttf', 600],
    ['Roboto Slab', 'Roboto_Slab/static/RobotoSlab-Bold.ttf', 700],
  ];
  const css: string[] = [];
  for (const [family, file, weight] of faces) {
    try {
      const b64 = fs.readFileSync(path.join(dir, file)).toString('base64');
      css.push(`@font-face{font-family:'${family}';font-weight:${weight};font-style:normal;src:url(data:font/ttf;base64,${b64}) format('truetype');}`);
    } catch {
      /* not there: the installed font (or a fallback) is used */
    }
  }
  return css.join('\n');
}

/**
 * A featured character for games where you didn't pick one: the game's most-played
 * character among your players (that has art), so the schedule art isn't empty.
 */
export async function upcomingAutoFeatured(list: Array<{ key: string; gameId: number | null; gameName: string }>): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const g of list || []) {
    if (!g?.key || !g.gameName) continue;
    const rows = await db
      .all<{ name: string }>(
        g.gameId
          ? `SELECT c.name FROM player_characters pc JOIN characters c ON c.id = pc.character_id WHERE pc.game_id = ? GROUP BY c.id ORDER BY COUNT(*) DESC, c.name LIMIT 25`
          : `SELECT c.name FROM player_characters pc JOIN characters c ON c.id = pc.character_id JOIN games ga ON ga.startgg_id = pc.game_id WHERE ga.name = ? GROUP BY c.id ORDER BY COUNT(*) DESC, c.name LIMIT 25`,
        [g.gameId ?? g.gameName]
      )
      .catch(() => []);
    let pick = rows.map((r) => r.name).find((n) => !!characterImageFile(g.gameName, n));
    if (!pick) {
      // Nobody's characters recorded yet: the first character you have art for.
      const all = await db
        .all<{ name: string }>(
          g.gameId ? `SELECT name FROM characters WHERE game_id = ? ORDER BY name` : `SELECT c.name FROM characters c JOIN games ga ON ga.startgg_id = c.game_id WHERE ga.name = ? ORDER BY c.name`,
          [g.gameId ?? g.gameName]
        )
        .catch(() => []);
      pick = all.map((r) => r.name).find((n) => !!characterImageFile(g.gameName, n));
    }
    // No characters in the database for this game at all: the first one you have art for.
    if (!pick) pick = characterNamesWithArt(g.gameName).sort((a, b) => a.localeCompare(b)).find((n) => !!characterImageFile(g.gameName, n));
    if (pick) out[g.key] = pick;
  }
  return out;
}

/**
 * Default featured characters, picked once per game (you change them after):
 *   1. the character last edition's champion won that game with (Liquipedia), else
 *   2. the game's most-played character among your players (or the first with art).
 */
export async function upcomingDefaultFeatured(
  t: { name: string; startAt: number | null },
  list: Array<{ key: string; gameId: number | null; gameName: string; short: string }>
): Promise<Record<string, { character: string; note: string }>> {
  const out: Record<string, { character: string; note: string }> = {};
  const games = (list || []).filter((g) => g?.key && g.gameName);
  if (!games.length) return out;
  try {
    const key = (await getSecret('liquipedia')) || '';
    if (key) {
      const champs = await lastChampions(key, { name: t.name, startAt: t.startAt, games });
      for (const [k, c] of Object.entries(champs)) out[k] = { character: c.character, note: `${c.player || 'The champion'} won ${c.edition} with them, per Liquipedia` };
    }
  } catch (err) {
    log(`Default featured: ${(err as Error)?.message || err}`);
  }
  const rest = games.filter((g) => !out[g.key]);
  if (rest.length) for (const [k, c] of Object.entries(await upcomingAutoFeatured(rest))) out[k] = { character: c, note: 'the most played' };
  return out;
}

/** The anime games you track, for the "Add a game" box. */
export async function upcomingGameList(): Promise<Array<{ id: number; name: string; abbr: string }>> {
  const rows = await db.all<{ id: number; name: string; abbr: string }>(
    `SELECT startgg_id AS id, name, COALESCE(abbr, '') AS abbr FROM games WHERE COALESCE(status, 'active') = 'active' ORDER BY name COLLATE NOCASE`
  );
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name || ''), abbr: String(r.abbr || '') })).filter((r) => r.name);
}

/**
 * A game added by hand (one that isn't a bracket on the tournament's start.gg page):
 * named, shortened and given its logo the same way a start.gg event is.
 */
export async function upcomingNewGame(slug: string, name: string, order: number): Promise<UpcomingEvent> {
  const typed = String(name || '').trim();
  if (!typed) throw new Error('Type the game’s name.');
  const list = await upcomingGameList();
  const lc = typed.toLowerCase();
  const g = list.find((x) => x.name.toLowerCase() === lc || (x.abbr && x.abbr.toLowerCase() === lc));
  const gameName = g?.name || typed;
  const k = known(gameName);
  return {
    key: `custom-${Date.now()}`,
    eventId: null,
    source: slug,
    name: 'Added by you',
    gameId: g?.id ?? null,
    gameName,
    scope: 'anime',
    teams: false,
    entrants: 0,
    startAt: null,
    role: 'main',
    autoRole: 'main',
    order,
    label: k?.label || gameName.toUpperCase(),
    short: k?.short || g?.abbr?.toUpperCase() || gameName.toUpperCase(),
    logo: findGameLogo(gameName, g?.abbr || ''),
    tour: '',
    tourText: '',
    stake: '',
    tag: '',
  };
}

let staticsCache: UpcomingStatics | null = null;
export async function upcomingStatics(countryCode?: string): Promise<UpcomingStatics> {
  const flagsDir = path.join(GRAPHICS_ASSETS, 'flags');
  const venueFile = countryCode ? flagFileName(countryCode) : '';
  if (!staticsCache) {
    const flags: Record<string, string> = {};
    for (const f of ZONE_FLAGS) flags[f] = imageDataUrl(path.join(flagsDir, f), 128);
    staticsCache = {
      afgcLogo: imageDataUrl(path.join(GRAPHICS_ASSETS, 'afgcnews', 'Untitled-1.png'), 600),
      platformLogos: platformLogos(),
      awtLogo: imageDataUrl(path.join(GRAPHICS_ASSETS, 'pro tour logos', 'AWT 26-27 Logo.png'), 300),
      gbvsLogo: imageDataUrl(path.join(GRAPHICS_ASSETS, 'pro tour logos', 'GBVSWT_Logo_White.png'), 500),
      texture: imageDataUrl(path.join(GRAPHICS_ASSETS, 'backgrounds', 'bg_l_structure.png'), 1920),
      flags,
      venueFlag: '',
      fontsCss: fontsCss(),
      gameLogos: [],
      exportsFolder: UPCOMING_EXPORTS,
    };
    // Any tour with a logo (not only the Arc and Granblue tours).
    const tourLogos: Record<string, string> = {};
    for (const c of await db.all<{ name: string; logo_file: string | null }>('SELECT name, logo_file FROM circuits').catch(() => [])) {
      const f = circuitLogoFile(c);
      if (f) tourLogos[String(c.name || '').toUpperCase()] = imageDataUrl(f, 500);
    }
    staticsCache.tourLogos = tourLogos;
  }
  return {
    ...staticsCache,
    venueFlag: venueFile ? imageDataUrl(path.join(flagsDir, venueFile), 128) : '',
    gameLogos: gameLogoFiles().map((f) => ({ path: path.join(GAME_LOGOS, f), name: f.replace(IMG_RE, '') })),
  };
}

/* ───────────── export ───────────── */

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Upcoming event';

/** Saved in the event's own folder (Exports\Events\2026\2026-11-07 Headstomper 2026\Upcoming Event.png), next to its Top 8 graphics. */
export async function exportUpcoming(title: string, pages: UpcomingExportPage[], startAt?: number | null, timezone?: string | null): Promise<{ folder: string; files: string[] }> {
  const folder = eventFolder(title, startAt, timezone);
  fs.mkdirSync(folder, { recursive: true });
  const files: string[] = [];
  for (const p of pages || []) {
    // "Headstomper 2026 - Schedule 2" -> "Upcoming Event - Schedule 2"
    const rest = p.name.startsWith(title) ? p.name.slice(title.length) : p.name.includes(' - ') ? p.name.slice(p.name.indexOf(' - ')) : '';
    const base = path.join(folder, safeName(`Upcoming Event${rest}`));
    if (p.png) {
      const b64 = p.png.replace(/^data:image\/png;base64,/, '');
      fs.writeFileSync(`${base}.png`, Buffer.from(b64, 'base64'));
      files.push(`${base}.png`);
    }
    if (p.svg) {
      fs.writeFileSync(`${base}.svg`, p.svg, 'utf8');
      files.push(`${base}.svg`);
    }
  }
  return { folder, files };
}
