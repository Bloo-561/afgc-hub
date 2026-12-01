// src/main/services/tournament.service.ts
import { db } from '../db/database';
import { addToBlockList } from './blocklist';
import { tournamentUrl, eventUrl } from './import.service';
import { familyIds, findMainTournament, looksLikeSide } from './side-tournaments';
import type { SideBracketsOverview, TournamentCard, TournamentDetail, TournamentList, TournamentQuery, EventRow, StandingRow, SetRow, OkResult } from '../../shared/api';

const now = () => Math.floor(Date.now() / 1000);

/** Hours after the scheduled end before an unfinished tournament counts as "needs results". */
const LIVE_GRACE = 12 * 3600;

export function tournamentStatus(t: { start_at: number | null; end_at: number | null; finalized: number | null; is_custom?: number | null }): TournamentCard['status'] {
  const n = now();
  if (t.finalized) return 'complete';
  const start = t.start_at || 0;
  const end = t.end_at || start;
  if (start > n) return 'upcoming';
  if (end + LIVE_GRACE >= n) return 'live';
  // Hand-entered tournaments have nothing to pull from start.gg once they're over,
  // and "Update results" skips them, so they'd otherwise need results forever.
  if (t.is_custom) return 'complete';
  return 'needs-results';
}

export function displayRegion(t: { region_override?: string | null; is_online?: number | null; region?: string | null }): string {
  if (t.region_override) return t.region_override;
  if (t.is_online) return 'Online';
  return t.region || 'Unassigned';
}

const CARD_SQL = `
  SELECT t.*,
         (SELECT COUNT(*) FROM events e WHERE e.tournament_id = t.tournament_id) AS total_events,
         (SELECT COUNT(*) FROM events e LEFT JOIN games g ON g.startgg_id = e.game_id
           WHERE e.tournament_id = t.tournament_id AND COALESCE(g.status, 'active') <> 'blocked') AS event_count,
         (SELECT GROUP_CONCAT(name, '|') FROM (
            SELECT DISTINCT COALESCE(NULLIF(g.abbr, ''), g.name) AS name FROM events e JOIN games g ON g.startgg_id = e.game_id
            WHERE e.tournament_id = t.tournament_id AND COALESCE(g.status, 'active') = 'active')) AS game_names
  FROM tournaments t
`;

export function toCard(t: any): TournamentCard {
  return {
    tournamentId: t.tournament_id,
    name: t.name,
    slug: t.slug ?? null,
    startAt: t.start_at ?? null,
    endAt: t.end_at ?? null,
    city: t.city || null,
    countryCode: t.country_code || null,
    isOnline: !!t.is_online,
    attendees: t.num_attendees ?? null,
    url: t.is_custom ? t.source_url || null : tournamentUrl(t.slug),
    finalized: !!t.finalized,
    isCustom: !!t.is_custom,
    region: displayRegion(t),
    eventCount: t.event_count ?? 0,
    games: t.game_names ? String(t.game_names).split('|') : [],
    status: tournamentStatus(t),
    sideTournaments: t.side_count || 0,
  };
}

export async function listTournaments(q: TournamentQuery = {}): Promise<TournamentList> {
  // Side tournaments are folded into their main tournament: its counts and games include theirs.
  const raw = await db.all<any>(`${CARD_SQL} ORDER BY t.start_at DESC`);
  const byId = new Map(raw.map((r) => [r.tournament_id, r]));
  for (const r of raw) {
    const parent = r.parent_id ? byId.get(r.parent_id) : null;
    if (!parent) continue;
    r._folded = true;
    parent.event_count = (parent.event_count || 0) + (r.event_count || 0);
    parent.total_events = (parent.total_events || 0) + (r.total_events || 0);
    const games = new Set([...(parent.game_names ? String(parent.game_names).split('|') : []), ...(r.game_names ? String(r.game_names).split('|') : [])]);
    parent.game_names = [...games].join('|') || null;
    parent.side_count = (parent.side_count || 0) + 1;
  }
  // Hide tournaments whose every event belongs to a blocked game. Upcoming
  // tournaments with no events yet still show.
  const all = raw
    .filter((r) => !r._folded)
    .filter((r) => r.event_count > 0 || r.is_custom || r.total_events === 0)
    .map(toCard)
    .filter((t) => t.eventCount > 0 || t.isCustom || t.status === 'upcoming');
  const counts: Record<string, number> = { all: all.length, upcoming: 0, live: 0, 'needs-results': 0, complete: 0, custom: 0 };
  for (const t of all) {
    counts[t.status]++;
    if (t.isCustom) counts.custom++;
  }
  let rows = all;
  if (q.status && q.status !== 'all') rows = q.status === 'custom' ? rows.filter((t) => t.isCustom) : rows.filter((t) => t.status === q.status);
  if (q.region && q.region !== 'all') rows = rows.filter((t) => t.region === q.region);
  if (q.year) rows = rows.filter((t) => t.startAt && new Date(t.startAt * 1000).getFullYear() === q.year);
  if (q.gameId) {
    // Include events filed under an alias of the game (e.g. a second start.gg entry for it).
    const ids = new Set(
      (
        await db.all<{ tournament_id: number }>(
          `SELECT DISTINCT COALESCE(t.parent_id, e.tournament_id) AS tournament_id FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
            WHERE e.game_id = ? OR e.game_id IN (SELECT alias_startgg_id FROM game_aliases WHERE canonical_startgg_id = ?)`,
          [q.gameId, q.gameId]
        )
      ).map((r) => r.tournament_id)
    );
    rows = rows.filter((t) => ids.has(t.tournamentId));
  }
  if (q.search?.trim()) {
    const s = q.search.trim().toLowerCase();
    rows = rows.filter((t) => t.name.toLowerCase().includes(s) || (t.city || '').toLowerCase().includes(s));
  }
  const regionMap = new Map<string, number>();
  for (const t of all) regionMap.set(t.region || 'Unassigned', (regionMap.get(t.region || 'Unassigned') || 0) + 1);
  const years = [...new Set(all.filter((t) => t.startAt).map((t) => new Date(t.startAt! * 1000).getFullYear()))].sort((a, b) => b - a);
  return {
    rows,
    counts,
    regions: [...regionMap.entries()].map(([region, count]) => ({ region, count })).sort((a, b) => b.count - a.count),
    years,
  };
}

export async function getTournament(id: number): Promise<TournamentDetail | null> {
  const t = await db.get<any>(`${CARD_SQL} WHERE t.tournament_id = ?`, [id]);
  if (!t) return null;
  // A side tournament's events are listed with its main tournament's.
  const family = await familyIds(id);
  const ph = family.map(() => '?').join(',');
  const sides = await db.all<{ tournament_id: number; name: string; slug: string | null }>(
    `SELECT tournament_id, name, slug FROM tournaments WHERE parent_id = ? ORDER BY start_at, name`,
    [id]
  );
  const sideName = new Map(sides.map((x) => [x.tournament_id, x.name]));
  const parent = t.parent_id ? await db.get<{ tournament_id: number; name: string }>(`SELECT tournament_id, name FROM tournaments WHERE tournament_id = ?`, [t.parent_id]) : null;
  const suggestion = !parent && !sides.length && !t.is_custom ? await findMainTournament(id) : null;
  // A main tournament: a nearby tournament that looks like its side events.
  let suggestedSide: { id: number; name: string } | null = null;
  if (!parent && !suggestion && !t.is_custom) {
    const near = await db.all<{ tournament_id: number; name: string; slug: string | null }>(
      `SELECT tournament_id, name, slug FROM tournaments
       WHERE tournament_id <> ? AND parent_id IS NULL AND COALESCE(parent_unlinked, 0) = 0 AND COALESCE(is_custom, 0) = 0
         AND (? IS NULL OR start_at IS NULL OR ABS(start_at - ?) <= 14 * 86400)`,
      [id, t.start_at ?? null, t.start_at ?? null]
    );
    for (const n of near) {
      if (!looksLikeSide(n.name, n.slug)) continue;
      if ((await findMainTournament(n.tournament_id))?.id === id) {
        suggestedSide = { id: n.tournament_id, name: n.name };
        break;
      }
    }
  }
  const events = await db.all<any>(
    `SELECT e.*, g.name AS game_name, COALESCE(g.status, 'active') AS game_status,
            (SELECT COUNT(*) FROM player_results pr WHERE pr.event_id = e.event_id) AS standings_count,
            (SELECT COUNT(*) FROM sets s WHERE s.event_id = e.event_id AND COALESCE(s.is_dq, 0) = 0) AS sets_count,
            (SELECT COUNT(*) FROM sets s WHERE s.event_id = e.event_id AND s.is_dq = 1) AS dq_count,
            (SELECT pr.discriminator FROM player_results pr WHERE pr.event_id = e.event_id AND pr.placement = 1 LIMIT 1) AS winner_disc,
            (SELECT COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag) FROM player_results pr JOIN players p ON p.discriminator = pr.discriminator
              WHERE pr.event_id = e.event_id AND pr.placement = 1 LIMIT 1) AS winner_tag
     FROM events e LEFT JOIN games g ON g.startgg_id = e.game_id
     WHERE e.tournament_id IN (${ph}) AND COALESCE(g.status, 'active') <> 'blocked'
     ORDER BY CASE WHEN e.tournament_id = ? THEN 0 ELSE 1 END, COALESCE(e.num_entrants, 0) DESC, e.name`,
    [...family, id]
  );
  const circuits = await db.all<any>(
    `SELECT ct.event_id, c.id, c.name, ct.tier_name, ct.region FROM circuit_tournaments ct JOIN circuits c ON c.id = ct.circuit_id
     WHERE ct.event_id IN (SELECT event_id FROM events WHERE tournament_id IN (${ph}))`,
    family
  );
  const rows: EventRow[] = events.map((e) => ({
    eventId: e.event_id,
    tournamentId: e.tournament_id,
    name: e.name,
    slug: e.slug ?? null,
    gameId: e.game_id ?? null,
    gameName: e.game_name ?? null,
    gameStatus: e.game_status ?? null,
    entrants: e.num_entrants ?? null,
    startAt: e.start_at ?? null,
    isOnline: !!e.is_online,
    isCustom: !!e.is_custom,
    url: e.is_custom ? null : eventUrl(e.slug),
    standingsCount: e.standings_count,
    setsCount: e.sets_count,
    dqCount: e.dq_count,
    circuits: circuits.filter((c) => c.event_id === e.event_id).map((c) => ({ circuitId: c.id, name: c.name, tier: c.tier_name, region: c.region })),
    winner: e.winner_disc ? { discriminator: e.winner_disc, gamertag: e.winner_tag || e.winner_disc } : null,
    fromTournament: e.tournament_id !== id ? { id: e.tournament_id, name: sideName.get(e.tournament_id) || '' } : null,
    tier: e.tier_override ?? e.tts_tier ?? null,
    computedTier: e.tts_tier ?? null,
    tierManual: e.tier_override != null,
    tierType: e.type_override ?? e.lp_tier_type ?? null,
    typeManual: e.type_override != null,
    lpTier: e.lp_source === 'auto' && e.lp_tier ? String(e.lp_tier) : null,
    tierNote: e.tts_flag ?? null,
  }));
  return {
    ...toCard({ ...t, event_count: rows.length, side_count: sides.length }),
    timezone: t.timezone || null,
    events: rows,
    parent: parent ? { id: parent.tournament_id, name: parent.name } : null,
    sides: sides.map((x) => ({ id: x.tournament_id, name: x.name, slug: x.slug })),
    suggestedParent: suggestion,
    suggestedSide,
  };
}

/**
 * Makes a tournament part of another (its side events), or stands it on its own again (parentId null).
 * Unless `exact`, the two swap roles when only the one picked as main looks like side events
 * (e.g. linking CEO 2026 to "CEO 2026 Community Tournaments" makes the community one the side).
 */
export async function linkTournament(id: number, parentId: number | null, exact = false): Promise<OkResult> {
  if (parentId == null) {
    await db.run(`UPDATE tournaments SET parent_id = NULL, parent_unlinked = 1 WHERE tournament_id = ?`, [id]);
    return { ok: true, message: 'Now its own tournament again' };
  }
  let sideId = Number(id);
  let mainId = Number(parentId);
  if (sideId === mainId) return { ok: false, message: 'A tournament can’t be part of itself.' };
  const get = (x: number) => db.get<{ name: string; slug: string | null; parent_id: number | null }>(`SELECT name, slug, parent_id FROM tournaments WHERE tournament_id = ?`, [x]);
  let side = await get(sideId);
  let main = await get(mainId);
  if (!side || !main) return { ok: false, message: 'That tournament isn’t in your database.' };
  let swapped = false;
  if (!exact && looksLikeSide(main.name, main.slug) && !looksLikeSide(side.name, side.slug)) {
    [sideId, mainId] = [mainId, sideId];
    [side, main] = [main, side];
    swapped = true;
  }
  // A main tournament that is itself someone's side: use the top one.
  if (main.parent_id) {
    const top = await get(main.parent_id);
    if (top) {
      mainId = main.parent_id;
      main = top;
    }
  }
  if (mainId === sideId) return { ok: false, message: 'Those two are already linked.' };
  await db.tx(async () => {
    // The side tournament's own side tournaments move up to the main one.
    await db.run(`UPDATE tournaments SET parent_id = ? WHERE parent_id = ?`, [mainId, sideId]);
    await db.run(`UPDATE tournaments SET parent_id = ?, parent_unlinked = 0 WHERE tournament_id = ?`, [mainId, sideId]);
    await db.run(`UPDATE tournaments SET parent_id = NULL WHERE tournament_id = ?`, [mainId]);
  });
  return { ok: true, message: `${side.name} is now part of ${main.name}${swapped ? ' (it looked like the side events, so it became the side)' : ''}` };
}

/** Swaps roles: the side tournament becomes the main one, and the old main one (and its other sides) its sides. */
export async function swapMain(sideId: number): Promise<OkResult> {
  const side = await db.get<{ name: string; parent_id: number | null }>(`SELECT name, parent_id FROM tournaments WHERE tournament_id = ?`, [sideId]);
  if (!side?.parent_id) return { ok: false, message: 'That tournament isn’t linked to a main tournament.' };
  const oldMain = side.parent_id;
  await db.tx(async () => {
    await db.run(`UPDATE tournaments SET parent_id = ? WHERE parent_id = ? AND tournament_id <> ?`, [sideId, oldMain, sideId]);
    await db.run(`UPDATE tournaments SET parent_id = NULL WHERE tournament_id = ?`, [sideId]);
    await db.run(`UPDATE tournaments SET parent_id = ?, parent_unlinked = 0 WHERE tournament_id = ?`, [sideId, oldMain]);
  });
  return { ok: true, message: `${side.name} is now the main tournament` };
}

/** Hides a suggested link for good (the tournament isn't the side events of that one). */
export async function dismissSideSuggestion(id: number): Promise<OkResult> {
  await db.run(`UPDATE tournaments SET parent_unlinked = 1 WHERE tournament_id = ?`, [id]);
  return { ok: true, message: 'Suggestion hidden' };
}

/** Everything for the Side brackets view: linked tournaments, likely pairs, and every tournament to pick from. */
export async function sideBrackets(): Promise<SideBracketsOverview> {
  const rows = await db.all<any>(
    `SELECT t.tournament_id AS id, t.name, t.slug, t.start_at AS startAt, t.parent_id AS parentId, COALESCE(t.parent_unlinked, 0) AS unlinked,
            COALESCE(t.is_custom, 0) AS isCustom,
            (SELECT COUNT(*) FROM events e LEFT JOIN games g ON g.startgg_id = e.game_id
              WHERE e.tournament_id = t.tournament_id AND COALESCE(g.status, 'active') <> 'blocked') AS events
     FROM tournaments t ORDER BY t.start_at DESC`
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const brief = (r: any) => ({ id: r.id, name: r.name, startAt: r.startAt ?? null, events: r.events || 0 });
  const groups = new Map<number, { main: ReturnType<typeof brief>; sides: Array<ReturnType<typeof brief>> }>();
  for (const r of rows) {
    const m = r.parentId ? byId.get(r.parentId) : null;
    if (!m) continue;
    const g = groups.get(m.id) || { main: brief(m), sides: [] };
    g.sides.push(brief(r));
    groups.set(m.id, g);
  }
  const suggestions: SideBracketsOverview['suggestions'] = [];
  for (const r of rows) {
    if (r.parentId || r.unlinked || r.isCustom || groups.has(r.id) || !looksLikeSide(r.name, r.slug)) continue;
    const m = await findMainTournament(r.id);
    if (m && byId.get(m.id)) suggestions.push({ side: brief(r), main: brief(byId.get(m.id)) });
  }
  return {
    linked: [...groups.values()].sort((a, b) => (b.main.startAt || 0) - (a.main.startAt || 0)),
    suggestions,
    tournaments: rows.filter((r) => !r.isCustom).map((r) => ({ id: r.id, name: r.name, startAt: r.startAt ?? null })),
  };
}

/** Tournaments within two weeks of this one, to pick its main tournament from. */
export async function linkCandidates(id: number): Promise<Array<{ id: number; name: string; startAt: number | null }>> {
  const t = await db.get<{ start_at: number | null }>(`SELECT start_at FROM tournaments WHERE tournament_id = ?`, [id]);
  return db.all(
    `SELECT tournament_id AS id, name, start_at AS startAt FROM tournaments
     WHERE tournament_id <> ? AND parent_id IS NULL
       AND (? IS NULL OR start_at IS NULL OR ABS(start_at - ?) <= 14 * 86400)
     ORDER BY ABS(COALESCE(start_at, 0) - COALESCE(?, 0)), name LIMIT 60`,
    [id, t?.start_at ?? null, t?.start_at ?? null, t?.start_at ?? null]
  );
}

export async function eventStandings(eventId: number): Promise<StandingRow[]> {
  return db.all<StandingRow>(
    `SELECT pr.placement, pr.discriminator,
            COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, pr.discriminator) AS gamertag,
            COALESCE(NULLIF(p.custom_prefix, ''), p.prefix, '') AS prefix,
            COALESCE(NULLIF(p.custom_country, ''), p.country, '') AS country,
            COALESCE(NULLIF(p.custom_twitter, ''), p.twitter, '') AS twitter,
            (SELECT COUNT(*) FROM sets s WHERE s.event_id = pr.event_id AND s.winner_discriminator = pr.discriminator AND COALESCE(s.is_dq, 0) = 0) AS wins,
            (SELECT COUNT(*) FROM sets s WHERE s.event_id = pr.event_id AND (s.user1_discriminator = pr.discriminator OR s.user2_discriminator = pr.discriminator)
               AND s.winner_discriminator <> pr.discriminator AND COALESCE(s.is_dq, 0) = 0) AS losses
     FROM player_results pr LEFT JOIN players p ON p.discriminator = pr.discriminator
     WHERE pr.event_id = ? ORDER BY pr.placement, gamertag COLLATE NOCASE`,
    [eventId]
  );
}

export async function eventSets(eventId: number): Promise<SetRow[]> {
  const rows = await db.all<any>(
    `SELECT s.*, COALESCE(NULLIF(p1.custom_gamertag, ''), p1.gamertag, s.user1_discriminator) AS t1,
            COALESCE(NULLIF(p2.custom_gamertag, ''), p2.gamertag, s.user2_discriminator) AS t2
     FROM sets s LEFT JOIN players p1 ON p1.discriminator = s.user1_discriminator
     LEFT JOIN players p2 ON p2.discriminator = s.user2_discriminator
     WHERE s.event_id = ?`,
    [eventId]
  );
  const order = (r: any) => {
    const n = parseInt(r.round, 10);
    return Number.isFinite(n) ? (n > 0 ? n * 2 : -n * 2 + 1) : 0;
  };
  rows.sort((a, b) => (a.phase_name || '').localeCompare(b.phase_name || '') || order(a) - order(b));
  return rows.map((r) => ({
    setId: r.set_id,
    round: r.full_round_text || '',
    phase: r.phase_name || '',
    phaseGroup: r.phase_group || '',
    score: r.score || '',
    isDq: !!r.is_dq,
    winner: r.winner_discriminator,
    p1: { discriminator: r.user1_discriminator, gamertag: r.t1, score: r.p1_score },
    p2: { discriminator: r.user2_discriminator, gamertag: r.t2, score: r.p2_score },
  }));
}

export async function setFinalized(id: number, finalized: boolean): Promise<OkResult> {
  await db.run(`UPDATE tournaments SET finalized = ? WHERE tournament_id = ?`, [finalized ? 1 : 0, id]);
  return { ok: true, message: finalized ? 'Marked as final' : 'Reopened' };
}

export async function setRegion(id: number, region: string | null): Promise<OkResult> {
  await db.run(`UPDATE tournaments SET region_override = ? WHERE tournament_id = ?`, [region || null, id]);
  return { ok: true, message: region ? `Region set to ${region}` : 'Region reset to automatic' };
}

export async function removeTournament(id: number): Promise<OkResult> {
  const t = await db.get<{ name: string }>(`SELECT name FROM tournaments WHERE tournament_id = ?`, [id]);
  await db.run(`UPDATE tournaments SET parent_id = NULL WHERE parent_id = ?`, [id]); // its side tournaments stand alone
  await db.run(`DELETE FROM tournaments WHERE tournament_id = ?`, [id]);
  return { ok: true, message: `Deleted ${t?.name || 'tournament'}` };
}

export async function removeEvent(eventId: number): Promise<OkResult> {
  const e = await db.get<{ name: string; is_custom: number; tname: string }>(
    `SELECT e.name, COALESCE(e.is_custom, 0) is_custom, t.name tname FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id WHERE e.event_id = ?`,
    [eventId]
  );
  await db.run(`DELETE FROM events WHERE event_id = ?`, [eventId]);
  // Remember it, so a refresh or an organizer follow doesn't bring it back
  // (importing that event by link on purpose still works and forgets this).
  if (e && !e.is_custom && eventId > 0) await addToBlockList('event', [{ id: eventId, name: `${e.tname} › ${e.name}` }]);
  return { ok: true, message: 'Event deleted' };
}

const TIERS = ['SP', 'P+', 'P', 'S+', 'S', 'A+', 'A', 'B+', 'B', 'C', 'D', '—'];
const TYPES = ['', 'Weekly', 'Monthly', 'Showmatch'];

/**
 * Tier and type set by hand (tournament window → Set tier). null = automatic again
 * (bracket strength for the tier, Liquipedia or the follow for the type). Returns the
 * event's game so the caller can rebuild its ratings.
 */
export async function setEventTier(eventId: number, tier: string | null, type: string | null): Promise<OkResult & { gameId: number | null }> {
  if (tier != null && !TIERS.includes(tier)) throw new Error(`Unknown tier ${tier}`);
  if (type != null && !TYPES.includes(type)) throw new Error(`Unknown type ${type}`);
  const e = await db.get<{ game_id: number | null }>(`SELECT game_id FROM events WHERE event_id = ?`, [eventId]);
  if (!e) throw new Error('Event not found');
  await db.run(`UPDATE events SET tier_override = ?, type_override = ? WHERE event_id = ?`, [tier, type, eventId]);
  return { ok: true, message: tier == null && type == null ? 'Tier back to automatic' : 'Tier saved', gameId: e.game_id };
}

export async function setEventGame(eventId: number, gameId: number): Promise<OkResult> {
  await db.tx(async () => {
    await db.run(`UPDATE events SET game_id = ? WHERE event_id = ?`, [gameId, eventId]);
    await db.run(`UPDATE sets SET game_id = ? WHERE event_id = ?`, [gameId, eventId]);
  });
  return { ok: true, message: 'Game updated' };
}
