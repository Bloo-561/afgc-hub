// src/main/services/liquipedia-tiers.ts
//
// Liquipedia tiers for your events (Settings → "Get tiers from Liquipedia").
//
// Liquipedia's fighters wiki has one page per game per event
// ("Headstomper/2026/GBVSR") with a tier (1, 2, 3 …) and a type (Weekly,
// Monthly, Qualifier, Showmatch). This fetches those pages (fighters wiki
// only), keeps them in lp_tournaments, and matches each one to your events:
//   1. a start.gg link anywhere in the Liquipedia record (exact), else
//   2. dates that overlap (±2 days) + a similar name, then the game.
// Liquipedia's game codes are learned from the confident matches (a page that
// matches a tournament where only one of your games was played).
// Events you've set by hand (lp_source = 'manual') are never changed.
import axios from 'axios';
import { db } from '../db/database';
import { normName } from './side-tournaments';
import { invalidateRankingCache } from '../rating/rankings.service';

const BASE = 'https://api.liquipedia.net/api/v3';
const PAGE = 1000;
/** Pause between calls; Liquipedia asks API users to go easy. */
const GAP_MS = 2500;
/** Side tournaments and side brackets (matched only to Liquipedia pages about side events). */
const SIDE_RE = /community (showcase|tournaments?|events?|brackets?)|side ?(events?|tournaments?|brackets?)|vortex gallery|\bsides?\b|\bextras?\b/i;
const SIDE_EVENT_RE = /community|side|amateur|redemption|ladder|crew|team|2v2|3v3|doubles|rookie|beginner|casual|low tier|showcase|exhibition|pot ?bonus|side ?event/i;

/** From a month before your oldest event (set per run). */
let SINCE = '2021-12-01';
const DAY = 86400;

interface LpTournament {
  pagename: string;
  name: string;
  shortname?: string;
  tickername?: string;
  game: string;
  type?: string;
  organizers?: string;
  startdate: string;
  enddate: string;
  participantsnumber?: number;
  liquipediatier?: string;
  liquipediatiertype?: string;
  seriespage?: string;
  status?: string;
  extradata?: unknown;
}

export interface TierSyncResult {
  fetched: number;
  matched: number;
  /** Your events with Liquipedia's tier. */
  eventsWithTier: number;
  /** Events Liquipedia doesn't have, with a tier worked out from the bracket. */
  guessed: GuessResult;
  /** Liquipedia game code → your game, as learned. */
  games: Array<{ code: string; game: string | null; pages: number }>;
  /** A sample of Liquipedia pages in your date range that didn't match any event (to check by hand). */
  unmatched: Array<{ pagename: string; name: string; date: string; tier: string; type: string }>;
  calls: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const toTs = (d: string) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? Math.floor(Date.parse(`${d.slice(0, 10)}T12:00:00Z`) / 1000) : 0);

async function fetchAll(apiKey: string, onCall: () => void): Promise<LpTournament[]> {
  const out: LpTournament[] = [];
  for (let offset = 0; offset < 50000; offset += PAGE) {
    const res = await axios.get(`${BASE}/tournament`, {
      params: {
        wiki: 'fighters',
        conditions: `[[startdate::>${SINCE}]]`,
        query: 'pagename,name,shortname,tickername,game,type,organizers,startdate,enddate,participantsnumber,liquipediatier,liquipediatiertype,seriespage,status,extradata',
        order: 'startdate ASC',
        limit: PAGE,
        offset,
      },
      headers: { Authorization: `Apikey ${apiKey}`, 'Accept-Encoding': 'gzip', 'User-Agent': 'AFGC-Hub (desktop app)' },
      timeout: 60000,
      validateStatus: () => true,
    });
    onCall();
    const body = res.data;
    if (res.status === 429) throw new Error('Liquipedia asked us to slow down. Try again in a while.');
    if (res.status >= 400 || body?.error) {
      const msg = Array.isArray(body?.error) ? body.error.join('; ') : body?.error || res.statusText;
      throw new Error(`Liquipedia said: ${msg || res.status}`);
    }
    const page: LpTournament[] = Array.isArray(body?.result) ? body.result : [];
    out.push(...page);
    if (page.length < PAGE) break;
    await sleep(GAP_MS);
  }
  // Duplicates can come back (Liquipedia's note): one per page.
  const seen = new Map<string, LpTournament>();
  for (const t of out) if (t.pagename) seen.set(t.pagename, t);
  return [...seen.values()];
}

/** "Headstomper/2026/GBVSR" → ["headstomper 2026", "headstomper 2026 gbvsr"]; plus name and shortname. */
function namesOf(t: LpTournament): string[] {
  const parts = t.pagename.replace(/_/g, ' ').split('/');
  const list = [t.name, t.shortname, t.tickername, parts.join(' '), parts.slice(0, -1).join(' ')].filter(Boolean) as string[];
  return [...new Set(list.map((s) => normName(s)).filter(Boolean))];
}
const STOP = new Set(['the', 'tournament', 'presents', 'presented', 'by', 'at', 'of', 'and', 'x', 'vs', 'online', 'offline', 'pc', 'ps4', 'ps5', 'edition']);
const tokens = (s: string) => new Set(s.split(' ').filter((w) => w && !STOP.has(w)));
/** Share of the shorter name's words found in the other (numbers like "9" or "2026" must agree). */
function similarity(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  const numsA = [...A].filter((w) => /^\d+$/.test(w));
  const numsB = [...B].filter((w) => /^\d+$/.test(w));
  // "#9" vs "#10", "2025" vs "2026": a different number is a different event.
  if (numsA.length && numsB.length && !numsA.some((n) => numsB.includes(n))) return 0;
  let hit = 0;
  for (const w of A) if (B.has(w)) hit++;
  return hit / Math.min(A.size, B.size);
}
const startggSlugIn = (t: LpTournament): string => {
  const m = /start\.gg\/(?:tournament\/)?([a-z0-9-]+)/i.exec(JSON.stringify(t.extradata || '')) || /smash\.gg\/(?:tournament\/)?([a-z0-9-]+)/i.exec(JSON.stringify(t.extradata || ''));
  return m ? m[1].toLowerCase() : '';
};

interface OurTournament {
  tournament_id: number;
  name: string;
  slug: string | null;
  start_at: number;
  end_at: number;
  /** A side tournament (linked to a main one, or named like "Community Showcase at …"). */
  side: boolean;
  events: Array<{ event_id: number; game_id: number | null; name: string; source: string | null; entrants: number }>;
}

/**
 * Liquipedia game codes for your games, so a game doesn't depend on being learned
 * (games mostly played at multi-game majors were never learned before).
 */
const CODE_HINTS: Array<[string, RegExp]> = [
  ['ggst', /guilty gear\W*strive/i],
  ['gbvsr', /versus\W*rising/i],
  ['gbvs', /^granblue fantasy\W*versus$/i],
  ['bbcf', /central fiction/i],
  ['bbctb', /cross tag/i],
  ['uni2', /in-birth ii/i],
  ['uniclr', /late\[cl-r\]/i],
  ['unist', /late\[st\]/i],
  ['mbtl', /type lumina/i],
  ['mbaacc', /actress again/i],
  ['dbfz', /fighterz/i],
  ['ggxrd', /xrd/i],
  ['skullgirls', /skullgirls/i],
  ['p4a', /^persona 4 arena$/i],
  ['p4au', /ultimax/i],
  ['tokon', /tokon/i],
  ['dnf', /dnf duel/i],
  ['dfci', /fighting climax/i],
];

export async function syncLiquipediaTiers(apiKey: string): Promise<TierSyncResult> {
  if (!apiKey) throw new Error('Add your Liquipedia API key first (Settings → Liquipedia API key).');
  const oldest = await db.get<{ t: number }>(`SELECT MIN(start_at) t FROM tournaments WHERE COALESCE(is_custom, 0) = 0 AND COALESCE(start_at, 0) > 0`);
  SINCE = oldest?.t ? new Date((oldest.t - 31 * DAY) * 1000).toISOString().slice(0, 10) : '2021-12-01';
  let calls = 0;
  const lp = await fetchAll(apiKey, () => calls++);
  const now = Math.floor(Date.now() / 1000);

  // Keep what Liquipedia has (for upcoming events and later features).
  await db.insertMany(
    'lp_tournaments',
    ['pagename', 'name', 'shortname', 'game', 'type', 'organizers', 'startdate', 'enddate', 'participants', 'tier', 'tier_type', 'seriespage', 'status', 'startgg_slug', 'fetched_at'],
    lp.map((t) => [
      t.pagename,
      t.name || '',
      t.shortname || '',
      t.game || '',
      t.type || '',
      typeof t.organizers === 'string' ? t.organizers : JSON.stringify(t.organizers || ''),
      t.startdate || '',
      t.enddate || '',
      Number(t.participantsnumber) || 0,
      String(t.liquipediatier ?? ''),
      t.liquipediatiertype || '',
      t.seriespage || '',
      t.status || '',
      startggSlugIn(t),
      now,
    ]),
    'INSERT OR REPLACE'
  );

  // Your tournaments with their events.
  const rows = await db.all<{ tournament_id: number; name: string; slug: string | null; start_at: number; end_at: number; parent: number | null; event_id: number | null; game_id: number | null; ename: string | null; source: string | null; entrants: number }>(
    `SELECT t.tournament_id, t.name, t.slug, COALESCE(t.start_at, 0) start_at, COALESCE(NULLIF(t.end_at, 0), t.start_at, 0) end_at, t.parent_id parent,
            e.event_id, e.game_id, e.name ename, e.lp_source source, COALESCE(e.num_entrants, 0) entrants
     FROM tournaments t LEFT JOIN events e ON e.tournament_id = t.tournament_id
     WHERE COALESCE(t.is_custom, 0) = 0 AND COALESCE(t.start_at, 0) > 0`
  );
  const ours = new Map<number, OurTournament>();
  for (const r of rows) {
    let t = ours.get(r.tournament_id);
    if (!t) {
      t = { tournament_id: r.tournament_id, name: r.name, slug: (r.slug || '').replace(/^tournament\//, '').toLowerCase(), start_at: r.start_at, end_at: Math.max(r.start_at, r.end_at), side: r.parent != null || SIDE_RE.test(r.name), events: [] };
      ours.set(r.tournament_id, t);
    }
    if (r.event_id) t.events.push({ event_id: r.event_id, game_id: r.game_id, name: r.ename || '', source: r.source, entrants: r.entrants });
  }
  const bySlug = new Map([...ours.values()].filter((t) => t.slug).map((t) => [t.slug as string, t]));
  const ourNames = new Map([...ours.values()].map((t) => [t.tournament_id, normName(t.name)]));
  // Canonical game ids (aliases point to one game).
  const aliasRows = await db.all<{ a: number; c: number }>(`SELECT alias_startgg_id a, canonical_startgg_id c FROM game_aliases`);
  const canon = new Map(aliasRows.map((r) => [r.a, r.c]));
  const canonical = (g: number | null) => (g == null ? null : canon.get(g) ?? g);

  // 1) Each Liquipedia page → your tournament.
  const tMatch = new Map<string, { t: OurTournament; score: number }>();
  const sorted = [...ours.values()].sort((a, b) => a.start_at - b.start_at);
  for (const p of lp) {
    const slug = startggSlugIn(p);
    if (slug && bySlug.has(slug)) {
      tMatch.set(p.pagename, { t: bySlug.get(slug)!, score: 2 });
      continue;
    }
    const s = toTs(p.startdate);
    const e = Math.max(s, toTs(p.enddate) || s);
    if (!s) continue;
    const names = namesOf(p);
    // A side tournament ("Community Showcase at Evo", "Vortex Gallery at Frosty Faustings") only
    // matches a Liquipedia page that's about side events too, never the main event's page.
    const lpSide = SIDE_RE.test(`${p.name} ${p.pagename}`);
    let best: { t: OurTournament; score: number } | null = null;
    for (const t of sorted) {
      if (t.start_at > e + 2 * DAY + DAY) break;
      if (t.end_at + 2 * DAY < s - DAY) continue;
      if (t.side && !lpSide) continue;
      const on = ourNames.get(t.tournament_id) || '';
      const score = Math.max(...names.map((n) => similarity(n, on)));
      if (score >= 0.75 && (!best || score > best.score)) best = { t, score };
    }
    if (best) tMatch.set(p.pagename, best);
  }

  // 2) Liquipedia game codes → your games: the known codes first, then learned from the matches.
  // A page matched to a tournament with several of your games votes 1/n for each of them; over many
  // majors the right game adds up (the others are different every time).
  const codeToGame = new Map<string, number>();
  const ourGames = await db.all<{ startgg_id: number; name: string }>(`SELECT startgg_id, name FROM games WHERE COALESCE(status, 'active') <> 'blocked'`);
  const lpCodes = new Set(lp.map((p) => p.game).filter(Boolean));
  for (const [code, re] of CODE_HINTS) {
    if (!lpCodes.has(code)) continue;
    const g = ourGames.find((x) => re.test(x.name));
    if (g) codeToGame.set(code, canonical(g.startgg_id) as number);
  }
  const votes = new Map<string, Map<number, number>>();
  for (const p of lp) {
    const m = tMatch.get(p.pagename);
    if (!m || !p.game || codeToGame.has(p.game)) continue;
    const games = [...new Set(m.t.events.map((ev) => canonical(ev.game_id)).filter((g): g is number => g != null))];
    if (!games.length) continue;
    const v = votes.get(p.game) || new Map<number, number>();
    for (const g of games) v.set(g, (v.get(g) || 0) + 1 / games.length);
    votes.set(p.game, v);
  }
  const taken = new Set(codeToGame.values());
  for (const [code, v] of votes) {
    const total = [...v.values()].reduce((n, x) => n + x, 0);
    const [g, n] = [...v.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n >= 1.5 && n / total >= 0.5 && !taken.has(g)) codeToGame.set(code, g);
  }

  // 3) Each matched page → the event of that game in the tournament.
  const updates: Array<[string, string, string, number]> = [];
  const used = new Set<number>();
  let matched = 0;
  for (const p of lp) {
    const m = tMatch.get(p.pagename);
    if (!m) continue;
    const want = codeToGame.get(p.game);
    let evs = m.t.events.filter((ev) => want != null && canonical(ev.game_id) === want);
    // Game not learned yet: a tournament with a single event can only be that one.
    if (!evs.length && m.t.events.length === 1 && want == null) evs = m.t.events;
    // Several events of the same game (main bracket + side events): side-looking ones only for a
    // side-looking Liquipedia page; of the rest, the biggest bracket is the main event.
    if (evs.length > 1 || (evs.length === 1 && SIDE_EVENT_RE.test(evs[0].name))) {
      const lpSideEv = SIDE_EVENT_RE.test(`${p.name} ${p.pagename}`);
      const keep = evs.filter((ev) => lpSideEv || !SIDE_EVENT_RE.test(ev.name));
      evs = keep.length ? [keep.sort((a, b) => b.entrants - a.entrants)[0]] : [];
    }
    if (!evs.length) continue;
    matched++;
    for (const ev of evs) {
      if (ev.source === 'manual' || used.has(ev.event_id)) continue;
      used.add(ev.event_id);
      updates.push([p.pagename, String(p.liquipediatier ?? ''), p.liquipediatiertype || '', ev.event_id]);
    }
  }
  await db.batch(`UPDATE events SET lp_page = ?, lp_tier = ?, lp_tier_type = ?, lp_source = 'auto' WHERE event_id = ? AND COALESCE(lp_source, '') <> 'manual'`, updates);
  if (updates.length) {
    invalidateRankingCache();
    // New weights: the world rating is rebuilt in full next time it runs.
    await db.run(`DELETE FROM config WHERE key = 'ratings.version'`);
  }

  // 4) Events Liquipedia doesn't have: a tier worked out from the bracket itself.
  const guessed = await guessTiers();
  const withTier = await db.get<{ n: number }>(`SELECT COUNT(*) n FROM events WHERE lp_source = 'auto'`);
  const gameNames = await db.all<{ startgg_id: number; name: string }>(`SELECT startgg_id, name FROM games`);
  const gname = new Map(gameNames.map((g) => [g.startgg_id, g.name]));
  const counts = new Map<string, number>();
  for (const p of lp) counts.set(p.game || '?', (counts.get(p.game || '?') || 0) + 1);
  // Only games you track count as "missed" (pages of other games are expected not to match).
  const tracked = new Set(codeToGame.keys());
  const lastOurs = Math.max(0, ...[...ours.values()].map((t) => t.end_at));
  const unmatched = lp
    .filter((p) => tracked.has(p.game) && !tMatch.has(p.pagename) && toTs(p.startdate) && toTs(p.startdate) <= lastOurs && !/^-1$/.test(String(p.liquipediatier ?? '')))
    .sort((a, b) => Number(a.liquipediatier || 9) - Number(b.liquipediatier || 9))
    .slice(0, 40)
    .map((p) => ({ pagename: p.pagename, name: p.name, date: p.startdate, tier: String(p.liquipediatier ?? ''), type: p.liquipediatiertype || '' }));
  return {
    fetched: lp.length,
    matched,
    eventsWithTier: withTier?.n || 0,
    guessed,
    games: [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([code, pages]) => ({ code, pages, game: codeToGame.has(code) ? gname.get(codeToGame.get(code)!) || null : null })),
    unmatched,
    calls,
  };
}


/* ───────────── events Liquipedia doesn't have ───────────── */

export interface GuessResult {
  events: number;
  weekly: number;
  monthly: number;
  byTier: Record<string, number>;
}

/** "TNS BlazBlue Central Fiction #9 (PC)" → "tns blazblue central fiction pc" (the series without its number). */
const seriesName = (name: string) =>
  normName(String(name || '').replace(/#\s*\d+|\b(?:vol(?:ume)?|ep(?:isode)?|week|wk|season|s)\.?\s*\d+\b|\b[ivxlc]+\b|\b\d+\b/gi, ' ').replace(/\b(weekly|weeklies|bi ?weekly|monthly|bi ?monthly)\b/gi, ' '));

/**
 * Weekly / Monthly for every event Liquipedia doesn't have (or you haven't set): the same series
 * (name without its number) run 3+ times for the game, usually ≤16 days apart (weekly or
 * bi-weekly) or ≤45 (monthly); or "weekly"/"monthly" in the name. The tier itself comes from
 * bracket strength after each ratings rebuild (rating/tiers.ts).
 */
export async function guessTiers(): Promise<GuessResult> {
  const rows = await db.all<{ event_id: number; game_id: number | null; tname: string; ename: string; start_at: number; entrants: number; online: number; source: string | null }>(
    `SELECT e.event_id, e.game_id, t.name tname, e.name ename, COALESCE(NULLIF(e.start_at, 0), t.start_at, 0) start_at,
            COALESCE(NULLIF(e.num_entrants, 0), (SELECT COUNT(*) FROM player_results pr WHERE pr.event_id = e.event_id), 0) entrants,
            MAX(COALESCE(e.is_online, 0), COALESCE(t.is_online, 0)) online, e.lp_source source
     FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
     WHERE COALESCE(t.is_custom, 0) = 0`
  );
  const aliasRows = await db.all<{ a: number; c: number }>(`SELECT alias_startgg_id a, canonical_startgg_id c FROM game_aliases`);
  const canon = new Map(aliasRows.map((r) => [r.a, r.c]));
  const gameOf = (g: number | null) => (g == null ? -1 : canon.get(g) ?? g);

  // Series cadence per game.
  const series = new Map<string, number[]>();
  for (const r of rows) {
    const key = `${gameOf(r.game_id)}|${seriesName(r.tname)}`;
    if (!seriesName(r.tname)) continue;
    const list = series.get(key) || [];
    list.push(r.start_at);
    series.set(key, list);
  }
  const cadence = new Map<string, 'Weekly' | 'Monthly' | ''>();
  for (const [key, times] of series) {
    if (times.length < 3) continue;
    const t = [...new Set(times)].sort((a, b) => a - b);
    const gaps = t.slice(1).map((x, i) => (x - t[i]) / DAY).sort((a, b) => a - b);
    if (!gaps.length) continue;
    const median = gaps[Math.floor(gaps.length / 2)];
    cadence.set(key, median <= 16 ? 'Weekly' : median <= 45 ? 'Monthly' : '');
  }

  const out: GuessResult = { events: 0, weekly: 0, monthly: 0, byTier: {} };
  const updates: Array<[string, string, number]> = [];
  for (const r of rows) {
    if (r.source === 'auto' || r.source === 'manual') continue;
    const name = `${r.tname} ${r.ename}`;
    const kw = /\bweekl(y|ies)\b|\bbi-?weekly\b/i.test(name) ? 'Weekly' : /\bmonthly\b/i.test(name) ? 'Monthly' : '';
    const type = kw || cadence.get(`${gameOf(r.game_id)}|${seriesName(r.tname)}`) || '';
    // The tier itself comes from bracket strength (rating/tiers.ts) after each ratings rebuild;
    // here only Weekly / Monthly, for events Liquipedia doesn't have.
    updates.push(['', type, r.event_id]);
    out.events++;
    if (type === 'Weekly') out.weekly++;
    if (type === 'Monthly') out.monthly++;
  }
  await db.batch(`UPDATE events SET lp_tier = ?, lp_tier_type = ?, lp_page = NULL, lp_source = 'guess' WHERE event_id = ? AND COALESCE(lp_source, '') NOT IN ('auto', 'manual')`, updates);
  await db.run(`DELETE FROM config WHERE key = 'ratings.version'`);
  return out;
}
