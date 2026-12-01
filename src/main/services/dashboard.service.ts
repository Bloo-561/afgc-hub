// src/main/services/dashboard.service.ts
import { db } from '../db/database';
import { getSecret } from '../settings';
import { listTournaments } from './tournament.service';
import { rankingsService } from '../rating/rankings.service';
import { VISIBLE_COUNTS_SQL, playerVisible, tournamentVisible } from './visibility';
import type { DashboardData, AttentionItem, RecentResult, SearchHit, WeekDigest, DigestEvent } from '../../shared/api';
import { flagEmoji } from './flags';
import { winProbability } from '../rating/model';

const now = () => Math.floor(Date.now() / 1000);

export async function overview(): Promise<DashboardData> {
  const n = now();
  const c = (await db.get<any>(VISIBLE_COUNTS_SQL))!;
  const counts = { tournaments: c.tournaments, events: c.events, players: c.players, sets: c.sets, trackedGames: c.games };

  const list = await listTournaments({});
  const live = list.rows.filter((t) => t.status === 'live').sort((a, b) => (a.startAt || 0) - (b.startAt || 0));
  const upcoming = list.rows
    .filter((t) => t.status === 'upcoming' && (t.startAt || 0) <= n + 45 * 86400)
    .sort((a, b) => (a.startAt || 0) - (b.startAt || 0))
    .slice(0, 8);
  const needsResults = list.rows.filter((t) => t.status === 'needs-results').sort((a, b) => (b.endAt || 0) - (a.endAt || 0));

  const attention: AttentionItem[] = [];
  if (!(await getSecret('startgg'))) {
    attention.push({ kind: 'no-token', title: 'Add your start.gg token', detail: 'Imports and updates need a start.gg API token.', count: 1 });
  }
  if (needsResults.length) {
    attention.push({
      kind: 'needs-results',
      title: `${needsResults.length} tournament${needsResults.length > 1 ? 's' : ''} need final results`,
      detail: needsResults.slice(0, 3).map((t) => t.name).join(', '),
      count: needsResults.length,
      tournamentIds: needsResults.map((t) => t.tournamentId),
    });
  }
  const pending = await db.get<{ n: number }>(`SELECT COUNT(*) n FROM games WHERE status = 'pending'`);
  if (pending?.n) {
    attention.push({ kind: 'pending-games', title: `${pending.n} new game${pending.n > 1 ? 's' : ''} to review`, detail: 'Track them or block them for good.', count: pending.n });
  }
  const missing = await db.get<{ n: number }>(`
    SELECT COUNT(*) n FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
    LEFT JOIN games g ON g.startgg_id = e.game_id
    WHERE COALESCE(e.standings_imported, 0) = 0 AND COALESCE(e.is_custom, 0) = 0 AND COALESCE(g.status, 'active') = 'active'
      AND COALESCE(t.end_at, t.start_at, 0) < ?`, [n]);
  if (missing?.n) {
    attention.push({ kind: 'missing-standings', title: `${missing.n} finished event${missing.n > 1 ? 's' : ''} without standings`, detail: 'Refresh them to pull results from start.gg.', count: missing.n });
  }
  const unassigned = await db.get<{ n: number }>(`
    SELECT COUNT(*) n FROM events e LEFT JOIN games g ON g.startgg_id = e.game_id
    WHERE e.game_id IS NULL OR e.game_id = 0 OR g.status = 'placeholder'`);
  if (unassigned?.n) {
    attention.push({ kind: 'unassigned-events', title: `${unassigned.n} event${unassigned.n > 1 ? 's' : ''} with an unknown game`, detail: 'Pick the right game for them in the tournament view.', count: unassigned.n });
  }
  const status = await rankingsService.status();
  const lastData = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = 'data.lastImportAt'`);
  if (status.needsRebuild || (lastData && status.computedAt && Number(lastData.value) > status.computedAt)) {
    attention.push({ kind: 'ratings-stale', title: 'Rankings are out of date', detail: status.needsRebuild ? 'The rating model was upgraded — rebuild once.' : 'New results arrived since the last rebuild.', count: 1 });
  }

  const recent = await db.all<any>(`
    SELECT e.event_id, e.name AS event_name, t.name AS tournament_name, t.tournament_id, g.name AS game_name,
           COALESCE(NULLIF(e.start_at, 0), t.start_at) AS date, e.num_entrants,
           pr.discriminator, COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, pr.discriminator) AS gamertag,
           COALESCE(NULLIF(p.custom_prefix, ''), p.prefix, '') AS prefix, COALESCE(NULLIF(p.custom_country, ''), p.country, '') AS country
    FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
    JOIN games g ON g.startgg_id = e.game_id AND g.status = 'active'
    JOIN player_results pr ON pr.event_id = e.event_id AND pr.placement = 1
    LEFT JOIN players p ON p.discriminator = pr.discriminator
    WHERE COALESCE(NULLIF(e.start_at, 0), t.start_at) <= ?
    ORDER BY date DESC, e.num_entrants DESC LIMIT 10`, [n]);
  const recentResults: RecentResult[] = recent.map((r) => ({
    eventId: r.event_id,
    eventName: r.event_name,
    tournamentName: r.tournament_name,
    tournamentId: r.tournament_id,
    gameName: r.game_name,
    date: r.date,
    entrants: r.num_entrants,
    winner: { discriminator: r.discriminator, gamertag: r.gamertag, prefix: r.prefix, country: r.country },
  }));

  return { counts, live, upcoming, needsResults: needsResults.slice(0, 10), attention, recentResults, ratingsComputedAt: status.computedAt, calendar: [] };
}

const ORD = (n: number) => (n === 1 ? '🥇' : n === 2 ? '🥈' : n === 3 ? '🥉' : `${n}.`);

/**
 * The week's results for Home: every event that finished in [from, to) with its top 3
 * (weeklies and monthlies just the winner), the week's biggest upsets by world rating,
 * and a ready-to-post text with flag emoji.
 */
export async function weekDigest(from: number, to: number): Promise<WeekDigest> {
  const evs = await db.all<any>(
    `SELECT e.event_id, e.name event, t.tournament_id, t.name tournament, COALESCE(NULLIF(g.abbr, ''), g.name) game, e.game_id,
            COALESCE(NULLIF(e.start_at, 0), t.start_at) date, COALESCE(e.num_entrants, 0) entrants,
            COALESCE(e.tier_override, e.tts_tier) tier, COALESCE(e.type_override, e.lp_tier_type) type,
            MAX(COALESCE(e.is_online, 0), COALESCE(t.is_online, 0)) online, COALESCE(e.tts_score, 0) score
     FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
     JOIN games g ON g.startgg_id = e.game_id AND g.status = 'active'
     WHERE COALESCE(NULLIF(e.start_at, 0), t.start_at) >= ? AND COALESCE(NULLIF(e.start_at, 0), t.start_at) < ?
       AND EXISTS (SELECT 1 FROM player_results pr WHERE pr.event_id = e.event_id)
       AND ${tournamentVisible('t')}`,
    [from, to]
  );
  const ids = evs.map((e) => e.event_id);
  const top = ids.length
    ? await db.all<any>(
        `SELECT pr.event_id, pr.placement, pr.discriminator, COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, pr.discriminator) tag,
                COALESCE(NULLIF(p.custom_prefix, ''), p.prefix, '') prefix, COALESCE(NULLIF(p.custom_country, ''), p.country, '') country
         FROM player_results pr LEFT JOIN players p ON p.discriminator = pr.discriminator
         WHERE pr.event_id IN (${ids.map(() => '?').join(',')}) AND pr.placement <= 3 ORDER BY pr.placement`,
        ids
      )
    : [];
  const recurring = (t: string | null) => /weekly|monthly/i.test(String(t ?? ''));
  const events: DigestEvent[] = evs
    .filter((e) => !/show ?match|exhibition/i.test(String(e.type ?? '')))
    .map((e) => ({
      eventId: e.event_id,
      tournamentId: e.tournament_id,
      tournament: e.tournament,
      event: e.event,
      game: e.game,
      date: e.date,
      entrants: e.entrants,
      tier: e.tier ?? null,
      type: e.type ?? null,
      online: !!e.online,
      recurring: recurring(e.type),
      top: top
        .filter((p) => p.event_id === e.event_id && (!recurring(e.type) || p.placement === 1))
        .slice(0, 3)
        .map((p) => ({ placement: p.placement, discriminator: p.discriminator, gamertag: p.tag, prefix: p.prefix, country: p.country })),
      score: e.score,
    }))
    .sort((a, b) => Number(a.recurring) - Number(b.recurring) || b.score - a.score || b.entrants - a.entrants);

  // Upsets: the winner's chance by current world ratings (same game family) under 30%.
  const aliasRows = await db.all<{ a: number; c: number }>(`SELECT alias_startgg_id a, canonical_startgg_id c FROM game_aliases`);
  const canon = new Map(aliasRows.map((r) => [r.a, r.c]));
  const upsets: WeekDigest['upsets'] = [];
  const majorIds = evs.filter((e) => !recurring(e.type)).map((e) => e.event_id);
  if (majorIds.length) {
    const sets = await db.all<any>(
      `SELECT s.event_id, s.winner_discriminator w, CASE WHEN s.winner_discriminator = s.user1_discriminator THEN s.user2_discriminator ELSE s.user1_discriminator END l,
              s.full_round_text rnd, s.p1_score a, s.p2_score b, e.game_id
       FROM sets s JOIN events e ON e.event_id = s.event_id
       WHERE s.event_id IN (${majorIds.map(() => '?').join(',')}) AND COALESCE(s.is_dq, 0) = 0`,
      majorIds
    );
    const discs = [...new Set(sets.flatMap((s) => [s.w, s.l]))];
    const ratings = new Map<string, number>();
    for (let i = 0; i < discs.length; i += 500) {
      const chunk = discs.slice(i, i + 500);
      for (const r of await db.all<any>(
        `SELECT discriminator d, game_id g, rating, rd FROM player_ratings WHERE discriminator IN (${chunk.map(() => '?').join(',')})`,
        chunk
      ))
        if (r.rd < 150) ratings.set(`${r.d}|${r.g}`, r.rating);
    }
    const names = new Map<string, { tag: string; prefix: string; country: string }>();
    for (let i = 0; i < discs.length; i += 500) {
      const chunk = discs.slice(i, i + 500);
      for (const p of await db.all<any>(
        `SELECT discriminator d, COALESCE(NULLIF(custom_gamertag, ''), gamertag, discriminator) tag, COALESCE(NULLIF(custom_prefix, ''), prefix, '') prefix,
                COALESCE(NULLIF(custom_country, ''), country, '') country FROM players WHERE discriminator IN (${chunk.map(() => '?').join(',')})`,
        chunk
      ))
        names.set(p.d, { tag: p.tag, prefix: p.prefix, country: p.country });
    }
    const evById = new Map(events.map((e) => [e.eventId, e]));
    for (const s of sets) {
      const g = canon.get(s.game_id) ?? s.game_id;
      const rw = ratings.get(`${s.w}|${g}`);
      const rl = ratings.get(`${s.l}|${g}`);
      if (rw == null || rl == null) continue;
      const p = winProbability(rw, rl);
      if (p >= 0.3) continue;
      const ev = evById.get(s.event_id);
      if (!ev) continue;
      const W = names.get(s.w);
      const L = names.get(s.l);
      const score = s.a != null && s.b != null ? `${Math.max(s.a, s.b)}-${Math.min(s.a, s.b)}` : '';
      upsets.push({
        eventId: s.event_id,
        tournamentId: ev.tournamentId,
        game: ev.game,
        tournament: ev.tournament,
        round: s.rnd || '',
        score,
        chance: p,
        winner: { discriminator: s.w, gamertag: W?.tag || s.w, prefix: W?.prefix || '', country: W?.country || '' },
        loser: { discriminator: s.l, gamertag: L?.tag || s.l, prefix: L?.prefix || '', country: L?.country || '' },
      });
    }
    upsets.sort((a, b) => a.chance - b.chance);
    upsets.splice(8);
  }

  // The post.
  const fmt = (ts: number) => new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const name = (p: { gamertag: string; country: string }) => `${flagEmoji(p.country) ? flagEmoji(p.country) + ' ' : ''}${p.gamertag}`;
  const lines: string[] = [`AFGC results, ${fmt(from)} – ${fmt(to - 1)}`];
  const majors = events.filter((e) => !e.recurring);
  const weeklies = events.filter((e) => e.recurring);
  for (const e of majors.slice(0, 12)) {
    lines.push('', `${e.game} · ${e.tournament}${e.entrants ? ` (${e.entrants})` : ''}`);
    for (const p of e.top) lines.push(`${ORD(p.placement)} ${name(p)}`);
  }
  if (weeklies.length) {
    lines.push('', 'Weeklies');
    for (const e of weeklies.slice(0, 15)) if (e.top[0]) lines.push(`${e.game} ${e.tournament}: ${name(e.top[0])}${e.entrants ? ` (${e.entrants})` : ''}`);
  }
  if (upsets.length) {
    lines.push('', 'Upsets');
    for (const u of upsets.slice(0, 5)) lines.push(`${name(u.winner)} over ${name(u.loser)}${u.score ? ` ${u.score}` : ''} (${u.game}, ${u.tournament})`);
  }
  return { from, to, events, upsets, post: lines.join('\n') };
}

export async function search(query: string): Promise<SearchHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const like = `%${q}%`;
  const players = await db.all<any>(
    `SELECT p.discriminator, COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, p.discriminator) AS tag,
            COALESCE(NULLIF(p.custom_prefix, ''), p.prefix, '') AS prefix, COALESCE(NULLIF(p.custom_country, ''), p.country, '') AS country,
            (SELECT MAX(date) FROM player_results pr WHERE pr.discriminator = p.discriminator) AS last
     FROM players p
     WHERE (p.gamertag LIKE ? OR p.custom_gamertag LIKE ? OR p.prefix LIKE ?) AND ${playerVisible('p')}
     ORDER BY (LOWER(COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag)) = LOWER(?)) DESC, last DESC LIMIT 8`,
    [like, like, like, q]
  );
  const tournaments = await db.all<any>(
    `SELECT t.tournament_id, t.name, t.start_at, t.city FROM tournaments t WHERE t.name LIKE ? AND ${tournamentVisible('t')} ORDER BY t.start_at DESC LIMIT 6`,
    [like]
  );
  const games = await db.all<any>(
    `SELECT startgg_id, name, abbr FROM games WHERE status IN ('active', 'pending') AND (name LIKE ? OR abbr LIKE ?) LIMIT 4`,
    [like, like]
  );
  const fmt = (ts: number | null) => (ts ? new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '');
  return [
    ...players.map((p) => ({ kind: 'player' as const, id: p.discriminator, title: (p.prefix ? `${p.prefix} | ` : '') + p.tag, subtitle: [p.country, p.last ? `last seen ${fmt(p.last)}` : ''].filter(Boolean).join(', ') })),
    ...tournaments.map((t) => ({ kind: 'tournament' as const, id: String(t.tournament_id), title: t.name, subtitle: [fmt(t.start_at), t.city].filter(Boolean).join(', ') })),
    ...games.map((g) => ({ kind: 'game' as const, id: String(g.startgg_id), title: g.name, subtitle: g.abbr || 'Game' })),
  ];
}
