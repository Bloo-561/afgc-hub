// src/main/rating/rankings.service.ts
import { db } from '../db/database';
import { getRegionForCountry } from '../services/region-mapping';
import { RatingProblem, RatedSet, RATING_PARAMS, setBaseWeight, toRating, toRd, rankScore, winProbability } from './model';
import { assignTiers, qualifies, rankPoints, tierWeight } from './tiers';
import type {
  RankingQuery,
  RankingPage,
  RankingRow,
  PlayerRatingDetail,
  HeadToHead,
  SeedRow,
  RatedGame,
  TopPlayersByGame,
} from '../../shared/api';

const DAY = 86400;
const SNAPSHOT_MONTHS = 24;
export const DEFAULT_ACTIVE_DAYS = 365;
export const DEFAULT_MIN_SETS = 10;

interface CachedGame {
  computedAt: number;
  rows: RankingRow[];
  prevRanks: Map<string, number>;
}

const cache = new Map<number, CachedGame>();
export function invalidateRankingCache(gameId?: number) {
  if (gameId === undefined) cache.clear();
  else cache.delete(gameId);
}

const now = () => Math.floor(Date.now() / 1000);

/** Canonical game + every start.gg alias ID that means the same game. */
export async function gameFamily(gameId: number): Promise<number[]> {
  const canon = await db.get<{ c: number }>(`SELECT canonical_startgg_id c FROM game_aliases WHERE alias_startgg_id = ?`, [gameId]);
  const root = canon?.c ?? gameId;
  const aliases = await db.all<{ a: number }>(`SELECT alias_startgg_id a FROM game_aliases WHERE canonical_startgg_id = ?`, [root]);
  return [root, ...aliases.map((r) => r.a)];
}

function monthStarts(fromTs: number, count: number): number[] {
  const d = new Date(fromTs * 1000);
  const out: number[] = [];
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth();
  for (let i = 0; i < count; i++) {
    out.unshift(Math.floor(Date.UTC(y, m, 1) / 1000));
    m--;
    if (m < 0) {
      m = 11;
      y--;
    }
  }
  return out;
}

interface PlayerAgg {
  wins: number;
  losses: number;
  events: Set<number>;
  first: number;
  last: number;
  setsYear: number;
  eventsYear: Set<number>;
  xregion: number;
  /** times of every set, sorted later — used for snapshot eligibility */
  times: number[];
}

export class RankingsService {
  /** Recomputes one game (and its aliases). Returns rated player count. */
  async recomputeGame(gameId: number, signal?: AbortSignal): Promise<{ players: number; sets: number; ms: number }> {
    const t0 = Date.now();
    const checkCancelled = () => {
      if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { kind: 'cancelled' });
    };
    const family = await gameFamily(gameId);
    const root = family[0];
    const ph = family.map(() => '?').join(',');

    const events = await db.all<{ event_id: number; time: number; entrants: number; online: number; tier: string | null; tier_type: string | null }>(
      `SELECT e.event_id, COALESCE(e.tier_override, e.tts_tier) AS tier, COALESCE(e.type_override, e.lp_tier_type) AS tier_type,
              COALESCE(NULLIF(e.start_at, 0), t.start_at, 0) AS time,
              COALESCE(NULLIF(e.num_entrants, 0), (SELECT COUNT(*) FROM player_results pr WHERE pr.event_id = e.event_id), 0) AS entrants,
              MAX(COALESCE(e.is_online, 0), COALESCE(t.is_online, 0)) AS online
       FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
       WHERE e.game_id IN (${ph})`,
      family
    );
    const eventInfo = new Map(events.map((e) => [e.event_id, e]));

    const rawSets = await db.all<{
      event_id: number;
      u1: string;
      u2: string;
      w: string;
      rt: string | null;
      a: number | null;
      b: number | null;
    }>(
      `SELECT s.event_id, s.user1_discriminator u1, s.user2_discriminator u2, s.winner_discriminator w,
              s.full_round_text rt, s.p1_score a, s.p2_score b
       FROM sets s JOIN events e ON e.event_id = s.event_id
       WHERE e.game_id IN (${ph}) AND COALESCE(s.is_dq, 0) = 0
         AND s.user1_discriminator <> s.user2_discriminator
         AND s.winner_discriminator IN (s.user1_discriminator, s.user2_discriminator)`,
      family
    );

    const countryRows = await db.all<{ d: string; c: string }>(
      `SELECT p.discriminator d, COALESCE(NULLIF(p.custom_country, ''), p.country, '') c
       FROM players p WHERE p.discriminator IN (
         SELECT s.user1_discriminator FROM sets s JOIN events e ON e.event_id = s.event_id WHERE e.game_id IN (${ph})
         UNION SELECT s.user2_discriminator FROM sets s JOIN events e ON e.event_id = s.event_id WHERE e.game_id IN (${ph}))`,
      [...family, ...family]
    );
    const regionOf = new Map<string, string | null>(countryRows.map((r) => [r.d, getRegionForCountry(r.c)]));

    const nowTs = now();
    const yearAgo = nowTs - 365 * DAY;
    const agg = new Map<string, PlayerAgg>();
    const getAgg = (d: string) => {
      let a = agg.get(d);
      if (!a) {
        a = { wins: 0, losses: 0, events: new Set(), first: Infinity, last: 0, setsYear: 0, eventsYear: new Set(), xregion: 0, times: [] };
        agg.set(d, a);
      }
      return a;
    };

    const rated: RatedSet[] = [];
    const recurring: boolean[] = [];
    for (const s of rawSets) {
      const ev = eventInfo.get(s.event_id);
      if (!ev || !ev.time) continue;
      const loser = s.w === s.u1 ? s.u2 : s.u1;
      const r1 = regionOf.get(s.w);
      const r2 = regionOf.get(loser);
      const cross = !!(r1 && r2 && r1 !== r2);
      // The event's tier from bracket strength, and Liquipedia's type (weeklies count less, exhibitions not at all).
      const tierW = tierWeight(ev.tier, ev.tier_type);
      if (tierW <= 0) continue;
      rated.push({
        winner: s.w,
        loser,
        time: ev.time,
        weight: setBaseWeight({ entrants: ev.entrants, online: !!ev.online, roundText: s.rt, scoreA: s.a, scoreB: s.b, crossRegion: cross }) * tierW,
      });
      recurring.push(/weekly|monthly/i.test(String(ev.tier_type ?? '')));
      for (const [d, won] of [
        [s.w, true],
        [loser, false],
      ] as Array<[string, boolean]>) {
        const a = getAgg(d);
        if (won) a.wins++;
        else a.losses++;
        a.events.add(s.event_id);
        a.first = Math.min(a.first, ev.time);
        a.last = Math.max(a.last, ev.time);
        if (ev.time >= yearAgo) {
          a.setsYear++;
          a.eventsYear.add(s.event_id);
        }
        if (cross) a.xregion++;
        a.times.push(ev.time);
      }
    }

    dampenRepeats(rated, recurring);
    checkCancelled();
    const problem = new RatingProblem(rated);
    const current = await problem.fit(nowTs + 1);
    checkCancelled();

    // Placements from standings (for "best finish" and top-8 counts)
    const placements = await db.all<{ d: string; best: number; top8: number }>(
      `SELECT pr.discriminator d, MIN(pr.placement) best, SUM(CASE WHEN pr.placement <= 8 THEN 1 ELSE 0 END) top8
       FROM player_results pr JOIN events e ON e.event_id = pr.event_id
       WHERE e.game_id IN (${ph}) GROUP BY pr.discriminator`,
      family
    );
    const placementOf = new Map(placements.map((p) => [p.d, p]));

    const rows: unknown[][] = [];
    problem.players.forEach((d, i) => {
      if (!current.seen[i]) return;
      const a = agg.get(d)!;
      const pl = placementOf.get(d);
      rows.push([
        d,
        root,
        toRating(current.theta[i]),
        toRd(current.se[i]),
        0,
        nowTs,
        a.wins + a.losses,
        a.wins,
        a.losses,
        a.events.size,
        a.first === Infinity ? null : a.first,
        a.last || null,
        a.setsYear,
        a.eventsYear.size,
        a.xregion,
        pl?.best ?? null,
        pl?.top8 ?? 0,
      ]);
    });

    // Where does each player actually compete? Used as their home region
    // when start.gg has no country for them.
    const homeRows = await db.all<{ d: string; cc: string; n: number }>(
      `SELECT pr.discriminator d, UPPER(t.country_code) cc,
              SUM(CASE WHEN COALESCE(e.num_entrants, 0) < 128 THEN 4 ELSE 1 END) n
       FROM player_results pr JOIN events e ON e.event_id = pr.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
       WHERE e.game_id IN (${ph}) AND COALESCE(t.is_online, 0) = 0 AND COALESCE(e.is_online, 0) = 0
         AND COALESCE(t.country_code, '') <> ''
       GROUP BY pr.discriminator, UPPER(t.country_code)`,
      family
    );
    const home = new Map<string, { cc: string; n: number }>();
    for (const h of homeRows) {
      const cur = home.get(h.d);
      if (!cur || h.n > cur.n) home.set(h.d, { cc: h.cc, n: h.n });
    }

    // Monthly snapshots → per-player history (compact), last month's rank, and each month's
    // ranking for the event tiers (back to the first set; the history charts keep 24 months).
    for (const a of agg.values()) a.times.sort((x, y) => x - y);
    const firstSet = rated.reduce((m, r) => Math.min(m, r.time), nowTs);
    const span = Math.ceil((nowTs - firstSet) / (30.44 * DAY)) + 2;
    const months = monthStarts(nowTs, Math.min(120, Math.max(SNAPSHOT_MONTHS, span)));
    const chartFrom = months[Math.max(0, months.length - SNAPSHOT_MONTHS)];
    const monthRanks = new Map<number, { ranks: Map<string, number>; ranked: number }>();
    // Qualifying placements (times, sorted) from the tiers as they stand: a player is on a month's
    // world list only with one in the year before it.
    const qualifyingTimes = async () => {
      const qr = await db.all<{ d: string; placement: number; n: number; tier: string | null; type: string | null; t: number }>(
        `SELECT pr.discriminator d, pr.placement, COALESCE(e.tts_entrants, e.num_entrants, 0) n, COALESCE(e.tier_override, e.tts_tier) tier, COALESCE(e.type_override, e.lp_tier_type) type,
                COALESCE(NULLIF(e.start_at, 0), t.start_at, 0) t
         FROM player_results pr JOIN events e ON e.event_id = pr.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
         WHERE e.game_id IN (${ph})`,
        family
      );
      const out = new Map<string, number[]>();
      for (const r of qr) {
        if (!r.t || !qualifies(r.placement, r.n, r.tier, r.type)) continue;
        if (!out.has(r.d)) out.set(r.d, []);
        out.get(r.d)!.push(r.t);
      }
      for (const l of out.values()) l.sort((a, b) => a - b);
      return out;
    };
    const qualTimes = await qualifyingTimes();
    const qualifiedBy = (d: string, at: number) => {
      const l = qualTimes.get(d);
      if (!l) return false;
      const k = countBefore(l, at);
      return k > 0 && at - l[k - 1] <= DEFAULT_ACTIVE_DAYS * DAY;
    };
    const prevAt = [...months].reverse().find((m) => m <= nowTs - 25 * DAY) ?? null;
    const historyOf = new Map<number, Array<[number, number, number, number | null]>>();
    const prevRankOf = new Map<number, number>();
    let warm: Float64Array | undefined;
    for (const at of months) {
      checkCancelled();
      const fit = await problem.fit(at, warm);
      warm = fit.theta;
      const scored: Array<{ i: number; rating: number; rd: number; score: number; eligible: boolean }> = [];
      problem.players.forEach((d, i) => {
        if (!fit.seen[i]) return;
        const a = agg.get(d)!;
        if (a.wins + a.losses < 5) return; // no chart for tiny samples
        const before = countBefore(a.times, at);
        if (before < 3) return;
        const lastBefore = a.times[before - 1];
        if (at - lastBefore > 730 * DAY) return;
        const rating = toRating(fit.theta[i]);
        const rd = toRd(fit.se[i]);
        scored.push({ i, rating, rd, score: rankScore(rating, rd), eligible: before >= DEFAULT_MIN_SETS && at - lastBefore <= DEFAULT_ACTIVE_DAYS * DAY && qualifiedBy(d, at) });
      });
      scored.sort((x, y) => y.score - x.score);
      let rank = 0;
      const ranks = new Map<string, number>();
      for (const sc of scored) {
        const r = sc.eligible ? ++rank : null;
        if (r != null) ranks.set(problem.players[sc.i], r);
        if (at < chartFrom) continue;
        let h = historyOf.get(sc.i);
        if (!h) historyOf.set(sc.i, (h = []));
        h.push([at, Math.round(sc.rating), Math.round(sc.rd), r]);
        if (at === prevAt && r != null) prevRankOf.set(sc.i, r);
      }
      monthRanks.set(at, { ranks, ranked: rank });
    }

    // Event tiers: entrants without DQ-only players, and points for the ranked players who came
    // (the ranking at the start of the event's month, built only from earlier sets).
    const attendRows = await db.all<{ event_id: number; d: string }>(
      `SELECT pr.event_id, pr.discriminator d FROM player_results pr JOIN events e ON e.event_id = pr.event_id WHERE e.game_id IN (${ph})`,
      family
    );
    const dqRows = await db.all<{ event_id: number; d: string; dq: number }>(
      `SELECT s.event_id, s.user1_discriminator d, COALESCE(s.is_dq, 0) dq FROM sets s JOIN events e ON e.event_id = s.event_id WHERE e.game_id IN (${ph})
       UNION ALL
       SELECT s.event_id, s.user2_discriminator d, COALESCE(s.is_dq, 0) dq FROM sets s JOIN events e ON e.event_id = s.event_id WHERE e.game_id IN (${ph})`,
      [...family, ...family]
    );
    const attendees = new Map<number, Set<string>>();
    for (const r of attendRows) {
      if (!attendees.has(r.event_id)) attendees.set(r.event_id, new Set());
      attendees.get(r.event_id)!.add(r.d);
    }
    const playedReal = new Map<number, Set<string>>();
    const dqOnly = new Map<number, Set<string>>();
    for (const r of dqRows) {
      if (!r.d) continue;
      const m = r.dq ? dqOnly : playedReal;
      if (!m.has(r.event_id)) m.set(r.event_id, new Set());
      m.get(r.event_id)!.add(r.d);
    }
    const monthOf = (t: number) => {
      let best: number | null = null;
      for (const m of months) if (m <= t) best = m;
      return best;
    };
    const ttsRows: Array<[number, number, number, number]> = [];
    for (const ev of events) {
      const people = attendees.get(ev.event_id) || new Set([...(playedReal.get(ev.event_id) || []), ...(dqOnly.get(ev.event_id) || [])]);
      const real = playedReal.get(ev.event_id) || new Set<string>();
      let n = 0;
      for (const d of people) if (real.has(d) || !dqOnly.get(ev.event_id)?.has(d)) n++;
      const at = ev.time ? monthOf(ev.time) : null;
      const snap = at != null ? monthRanks.get(at) : undefined;
      let pts = 0;
      let rankedCame = 0;
      if (snap) {
        for (const d of people) {
          if (dqOnly.get(ev.event_id)?.has(d) && !real.has(d)) continue;
          const r = snap.ranks.get(d);
          if (r == null) continue;
          const v = rankPoints(r, snap.ranked);
          if (v > 0) {
            pts += v;
            rankedCame++;
          }
        }
      }
      ttsRows.push([n, pts, rankedCame, ev.event_id]);
    }
    for (const row of rows as any[][]) {
      const i = problem.index.get(row[0] as string)!;
      row.push(home.get(row[0] as string)?.cc ?? null, prevRankOf.get(i) ?? null, historyOf.has(i) ? JSON.stringify(historyOf.get(i)) : null);
    }

    checkCancelled(); // nothing has been written yet
    await db.tx(async () => {
      await db.run(`DELETE FROM player_ratings WHERE game_id IN (${ph})`, family);
      await db.insertMany(
        'player_ratings',
        [
          'discriminator', 'game_id', 'rating', 'rd', 'volatility', 'last_updated', 'matches_played', 'wins', 'losses',
          'events_played', 'first_event_at', 'last_event_at', 'sets_last_year', 'events_last_year', 'xregion_sets',
          'best_placement', 'top8_count', 'home_country', 'prev_rank', 'history',
        ],
        rows as any
      );
      await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`, [`ratings.computedAt.${root}`, String(nowTs)]);
    });
    await db.batch(`UPDATE events SET tts_entrants = ?, tts_points = ?, tts_ranked = ? WHERE event_id = ?`, ttsRows);
    await assignTiers();
    // Each player's latest qualifying placement, with the tiers just worked out.
    const latest = await qualifyingTimes();
    await db.batch(
      `UPDATE player_ratings SET qualified_at = ? WHERE game_id = ? AND discriminator = ?`,
      [...latest.entries()].map(([d, l]) => [l[l.length - 1], root, d])
    );
    invalidateRankingCache(root);
    return { players: rows.length, sets: rated.length, ms: Date.now() - t0 };
  }

  /** Games worth rating: tracked games that have sets. */
  async ratableGames(): Promise<Array<{ startgg_id: number; name: string }>> {
    return db.all(
      `SELECT g.startgg_id, g.name FROM games g
       WHERE g.status = 'active'
         AND g.startgg_id NOT IN (SELECT alias_startgg_id FROM game_aliases)
         AND EXISTS (SELECT 1 FROM events e JOIN sets s ON s.event_id = e.event_id
                     WHERE e.game_id = g.startgg_id
                        OR e.game_id IN (SELECT alias_startgg_id FROM game_aliases WHERE canonical_startgg_id = g.startgg_id))
       -- Busiest games first, so the rankings people look at are ready soonest.
       ORDER BY (SELECT COUNT(*) FROM events e WHERE e.game_id = g.startgg_id) DESC, g.name`
    );
  }

  async recomputeAll(
    onProgress?: (done: number, total: number, name: string) => void,
    signal?: AbortSignal
  ): Promise<{ games: number; players: number; ms: number }> {
    const t0 = Date.now();
    const games = await this.ratableGames();
    let players = 0;
    // The tiers use the rankings and the rankings use the tiers: the first rebuild with tiers
    // runs twice so both settle (after that, each rebuild uses the tiers from the one before).
    const settled = (await db.get<{ value: string }>(`SELECT value FROM config WHERE key = 'ratings.tiersSettled'`))?.value === RATING_PARAMS.version;
    const passes = settled ? 1 : 2;
    for (let p = 0; p < passes; p++) {
      players = 0;
      for (let i = 0; i < games.length; i++) {
        onProgress?.(p * games.length + i, passes * games.length, passes > 1 ? `${games[i].name} (pass ${p + 1} of 2)` : games[i].name);
        players += (await this.recomputeGame(games[i].startgg_id, signal)).players;
      }
    }
    await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES ('ratings.tiersSettled', ?)`, [RATING_PARAMS.version]);
    await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES ('ratings.version', ?)`, [RATING_PARAMS.version]);
    await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES ('ratings.computedAt', ?)`, [String(now())]);
    onProgress?.(passes * games.length, passes * games.length, 'done');
    return { games: games.length, players, ms: Date.now() - t0 };
  }

  async needsFullRebuild(): Promise<boolean> {
    const v = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = 'ratings.version'`);
    return v?.value !== RATING_PARAMS.version;
  }

  async lastComputedAt(): Promise<number | null> {
    const v = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = 'ratings.computedAt'`);
    return v ? Number(v.value) : null;
  }

  async ratedGames(): Promise<RatedGame[]> {
    return db.all<RatedGame>(
      `SELECT g.startgg_id AS gameId, g.name, COALESCE(NULLIF(g.abbr, ''), '') AS abbr, g.logo_url AS logoUrl,
              COUNT(*) AS ratedPlayers,
              SUM(CASE WHEN pr.last_event_at >= ? AND pr.matches_played >= ? THEN 1 ELSE 0 END) AS activePlayers,
              MAX(pr.last_event_at) AS lastEventAt
       FROM player_ratings pr JOIN games g ON g.startgg_id = pr.game_id
       WHERE g.status = 'active'
       GROUP BY g.startgg_id
       ORDER BY activePlayers DESC`,
      [now() - DEFAULT_ACTIVE_DAYS * DAY, DEFAULT_MIN_SETS]
    );
  }

  private async load(gameId: number): Promise<CachedGame> {
    const family = await gameFamily(gameId);
    const root = family[0];
    const hit = cache.get(root);
    if (hit) return hit;
    const computed = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = ?`, [`ratings.computedAt.${root}`]);
    const computedAt = computed ? Number(computed.value) : 0;
    const raw = await db.all<any>(
      `SELECT pr.discriminator, pr.rating, pr.rd, pr.matches_played, pr.wins, pr.losses, pr.events_played,
              pr.last_event_at, pr.sets_last_year, pr.events_last_year, pr.xregion_sets, pr.best_placement,
              pr.top8_count, pr.home_country, pr.prev_rank, pr.qualified_at,
              p.gamertag, p.custom_gamertag, p.prefix, p.custom_prefix, p.country, p.custom_country,
              COALESCE(NULLIF(p.custom_twitter, ''), p.twitter) AS twitter
       FROM player_ratings pr LEFT JOIN players p ON p.discriminator = pr.discriminator
       WHERE pr.game_id = ?`,
      [root]
    );
    const nowTs = now();
    const prevRanks = new Map<string, number>();
    const rows: RankingRow[] = raw.map((r) => {
      const country = (r.custom_country || r.country || '') as string;
      const rating = r.rating as number;
      const rd = r.rd as number;
      const knownRegion = getRegionForCountry(country);
      const inferredRegion = knownRegion ? null : getRegionForCountry(r.home_country);
      if (r.prev_rank != null) prevRanks.set(r.discriminator, r.prev_rank);
      return {
        discriminator: r.discriminator,
        gamertag: r.custom_gamertag || r.gamertag || r.discriminator,
        prefix: r.custom_prefix || r.prefix || '',
        country,
        homeCountry: r.home_country || null,
        region: knownRegion || inferredRegion,
        regionInferred: !knownRegion && !!inferredRegion,
        twitter: r.twitter || '',
        rating,
        rd,
        score: rankScore(rating, rd),
        sets: r.matches_played,
        wins: r.wins,
        losses: r.losses,
        events: r.events_played,
        lastEventAt: r.last_event_at,
        daysSinceLastEvent: r.last_event_at ? Math.floor((nowTs - r.last_event_at) / DAY) : null,
        setsLastYear: r.sets_last_year,
        eventsLastYear: r.events_last_year,
        crossRegionSets: r.xregion_sets,
        bestPlacement: r.best_placement,
        top8s: r.top8_count,
        qualifiedAt: r.qualified_at ?? null,
        worldRank: null,
        regionRank: null,
        previousRank: null,
        eligible: false,
      };
    });
    rows.sort((a, b) => b.score - a.score);

    const entry = { computedAt, rows, prevRanks };
    cache.set(root, entry);
    return entry;
  }

  async list(q: RankingQuery): Promise<RankingPage> {
    const { rows, computedAt, prevRanks } = await this.load(q.gameId);
    const activeDays = q.activeDays ?? DEFAULT_ACTIVE_DAYS;
    const minSets = q.minSets ?? DEFAULT_MIN_SETS;
    const nowTs = now();

    // World ranks are assigned among eligible players only, independent of
    // the region/country/search filters so a player's rank never changes
    // just because you filtered the table.
    let world = 0;
    const regionCounters = new Map<string, number>();
    const ranked = rows.map((r) => {
      // Enough sets, active, and a qualifying placement at a tiered event (weeklies alone don't list you).
      const qualified = r.qualifiedAt != null && (activeDays <= 0 || nowTs - r.qualifiedAt <= activeDays * DAY);
      const eligible = r.sets >= minSets && qualified && (activeDays <= 0 || (r.lastEventAt != null && nowTs - r.lastEventAt <= activeDays * DAY));
      let worldRank: number | null = null;
      let regionRank: number | null = null;
      if (eligible) {
        worldRank = ++world;
        const key = r.region || 'Unknown';
        const n = (regionCounters.get(key) || 0) + 1;
        regionCounters.set(key, n);
        regionRank = n;
      }
      return { ...r, eligible, worldRank, regionRank, previousRank: prevRanks.get(r.discriminator) ?? null };
    });

    const search = (q.search || '').trim().toLowerCase();
    let filtered = ranked.filter((r) => (q.includeUnranked ? true : r.eligible));
    if (q.region && q.region !== 'all') filtered = filtered.filter((r) => (r.region || 'Unknown') === q.region);
    if (q.country) filtered = filtered.filter((r) => r.country.toLowerCase() === q.country!.toLowerCase());
    if (search) filtered = filtered.filter((r) => r.gamertag.toLowerCase().includes(search) || r.prefix.toLowerCase().includes(search));

    const sort = q.sort || 'score';
    const cmp: Record<string, (a: RankingRow, b: RankingRow) => number> = {
      score: (a, b) => b.score - a.score,
      rating: (a, b) => b.rating - a.rating,
      sets: (a, b) => b.sets - a.sets,
      winrate: (a, b) => b.wins / Math.max(1, b.sets) - a.wins / Math.max(1, a.sets),
      recent: (a, b) => (b.lastEventAt || 0) - (a.lastEventAt || 0),
    };
    if (sort !== 'score') filtered = [...filtered].sort(cmp[sort] || cmp.score);

    const pageSize = Math.max(1, Math.min(500, q.pageSize || 50));
    const page = Math.max(1, q.page || 1);
    const regionCounts: Record<string, number> = {};
    for (const r of ranked) if (r.eligible) regionCounts[r.region || 'Unknown'] = (regionCounts[r.region || 'Unknown'] || 0) + 1;
    const countries = [...new Set(ranked.filter((r) => r.eligible && r.country).map((r) => r.country))].sort();

    return {
      rows: filtered.slice((page - 1) * pageSize, page * pageSize),
      total: filtered.length,
      eligibleTotal: world,
      ratedTotal: rows.length,
      computedAt: computedAt || null,
      regionCounts,
      countries,
      params: { activeDays, minSets, halfLifeDays: RATING_PARAMS.halfLifeDays, conservativeK: RATING_PARAMS.conservativeK },
    };
  }

  async status(): Promise<{ needsRebuild: boolean; computedAt: number | null; modelVersion: string }> {
    return { needsRebuild: await this.needsFullRebuild(), computedAt: await this.lastComputedAt(), modelVersion: RATING_PARAMS.version };
  }

  async topByGame(limit = 5, gamesLimit = 6): Promise<TopPlayersByGame[]> {
    const games = (await this.ratedGames()).filter((g) => g.activePlayers > 0).slice(0, gamesLimit);
    const out: TopPlayersByGame[] = [];
    for (const g of games) {
      const page = await this.list({ gameId: g.gameId, pageSize: limit });
      out.push({ game: g, players: page.rows });
    }
    return out;
  }

  async playerDetail(gameId: number, discriminator: string): Promise<PlayerRatingDetail | null> {
    const family = await gameFamily(gameId);
    const root = family[0];
    const ph = family.map(() => '?').join(',');
    const page = await this.list({ gameId: root, includeUnranked: true, pageSize: 100000 });
    const me = page.rows.find((r) => r.discriminator === discriminator);
    if (!me) return null;
    const byDisc = new Map(page.rows.map((r) => [r.discriminator, r]));

    const hrow = await db.get<{ history: string | null }>(`SELECT history FROM player_ratings WHERE game_id = ? AND discriminator = ?`, [root, discriminator]);
    const history: PlayerRatingDetail['history'] = [];
    try {
      for (const [at, rating, rd, rank] of JSON.parse(hrow?.history || '[]') as Array<[number, number, number, number | null]>) {
        history.push({ at, rating, rd, rank });
      }
    } catch {
      /* corrupt history is not fatal */
    }
    history.push({ at: page.computedAt || now(), rating: Math.round(me.rating), rd: Math.round(me.rd), rank: me.worldRank });

    const results = await db.all<any>(
      `SELECT pr.event_id AS eventId, pr.placement, COALESCE(NULLIF(e.num_entrants, 0), pr.entrants) AS entrants,
              COALESCE(NULLIF(e.start_at, 0), t.start_at) AS date, e.name AS eventName, t.name AS tournamentName,
              MAX(COALESCE(e.is_online, 0), COALESCE(t.is_online, 0)) AS online, t.country_code AS countryCode
       FROM player_results pr JOIN events e ON e.event_id = pr.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
       WHERE pr.discriminator = ? AND e.game_id IN (${ph})
       ORDER BY date DESC LIMIT 40`,
      [discriminator, ...family]
    );

    const sets = await db.all<any>(
      `SELECT s.set_id, s.user1_discriminator u1, s.user2_discriminator u2, s.winner_discriminator w, s.score,
              s.full_round_text AS round, COALESCE(NULLIF(e.start_at, 0), t.start_at) AS date,
              e.name AS eventName, t.name AS tournamentName, e.event_id AS eventId
       FROM sets s JOIN events e ON e.event_id = s.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
       WHERE (s.user1_discriminator = ? OR s.user2_discriminator = ?) AND e.game_id IN (${ph}) AND COALESCE(s.is_dq, 0) = 0
       ORDER BY date DESC`,
      [discriminator, discriminator, ...family]
    );

    // Names for opponents who have no rating row (e.g. undated events).
    const unknown = [...new Set(sets.map((s) => (s.u1 === discriminator ? s.u2 : s.u1)).filter((d) => !byDisc.has(d)))];
    const names = new Map<string, { gamertag: string; prefix: string; country: string }>();
    for (let i = 0; i < unknown.length; i += 500) {
      const chunk = unknown.slice(i, i + 500);
      const found = await db.all<any>(
        `SELECT discriminator, COALESCE(NULLIF(custom_gamertag, ''), gamertag, discriminator) g,
                COALESCE(NULLIF(custom_prefix, ''), prefix, '') p, COALESCE(NULLIF(custom_country, ''), country, '') c
         FROM players WHERE discriminator IN (${chunk.map(() => '?').join(',')})`,
        chunk
      );
      for (const f of found) names.set(f.discriminator, { gamertag: f.g, prefix: f.p, country: f.c });
    }
    const opponents = new Map<string, { wins: number; losses: number; last: number }>();
    const enriched = sets.map((s) => {
      const opp = s.u1 === discriminator ? s.u2 : s.u1;
      const won = s.w === discriminator;
      const o = opponents.get(opp) || { wins: 0, losses: 0, last: 0 };
      if (won) o.wins++;
      else o.losses++;
      o.last = Math.max(o.last, s.date || 0);
      opponents.set(opp, o);
      const oppRow = byDisc.get(opp);
      const fallback = names.get(opp);
      return {
        setId: s.set_id,
        date: s.date,
        eventId: s.eventId,
        eventName: s.eventName,
        tournamentName: s.tournamentName,
        round: s.round,
        score: s.score,
        won,
        opponent: {
          discriminator: opp,
          gamertag: oppRow?.gamertag || fallback?.gamertag || opp,
          prefix: oppRow?.prefix || fallback?.prefix || '',
          country: oppRow?.country || fallback?.country || '',
          rating: oppRow?.rating ?? null,
          worldRank: oppRow?.worldRank ?? null,
        },
      };
    });

    const twoYears = now() - 730 * DAY;
    const bestWins = enriched
      .filter((s) => s.won && s.date >= twoYears && s.opponent.rating != null)
      .sort((a, b) => (b.opponent.rating || 0) - (a.opponent.rating || 0))
      .filter((s, i, arr) => arr.findIndex((x) => x.opponent.discriminator === s.opponent.discriminator) === i)
      .slice(0, 8);

    const toughest = [...opponents.entries()]
      .filter(([, o]) => o.losses > 0)
      .sort((a, b) => b[1].losses - a[1].losses || a[1].wins - b[1].wins)
      .slice(0, 8)
      .map(([d, o]) => {
        const r = byDisc.get(d);
        const f = names.get(d);
        return { discriminator: d, gamertag: r?.gamertag || f?.gamertag || d, prefix: r?.prefix || f?.prefix || '', country: r?.country || f?.country || '', wins: o.wins, losses: o.losses, lastPlayed: o.last, worldRank: r?.worldRank ?? null };
      });

    const vsTop = (n: number) => {
      let w = 0;
      let l = 0;
      for (const s of enriched) {
        if (s.opponent.worldRank != null && s.opponent.worldRank <= n) {
          if (s.won) w++;
          else l++;
        }
      }
      return { wins: w, losses: l };
    };

    return {
      gameId: root,
      player: me,
      history,
      results,
      recentSets: enriched.slice(0, 30),
      bestWins,
      toughestOpponents: toughest,
      vsTop10: vsTop(10),
      vsTop50: vsTop(50),
    };
  }

  async headToHead(gameId: number, a: string, b: string): Promise<HeadToHead> {
    const family = await gameFamily(gameId);
    const ph = family.map(() => '?').join(',');
    const page = await this.list({ gameId: family[0], includeUnranked: true, pageSize: 100000 });
    const A = page.rows.find((r) => r.discriminator === a) || null;
    const B = page.rows.find((r) => r.discriminator === b) || null;
    const sets = await db.all<any>(
      `SELECT s.set_id AS setId, s.winner_discriminator AS winner, s.score, s.full_round_text AS round,
              COALESCE(NULLIF(e.start_at, 0), t.start_at) AS date, e.name AS eventName, t.name AS tournamentName, COALESCE(s.is_dq, 0) AS dq
       FROM sets s JOIN events e ON e.event_id = s.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
       WHERE e.game_id IN (${ph}) AND ((s.user1_discriminator = ? AND s.user2_discriminator = ?) OR (s.user1_discriminator = ? AND s.user2_discriminator = ?))
       ORDER BY date DESC`,
      [...family, a, b, b, a]
    );
    const played = sets.filter((s) => !s.dq);
    return {
      a: A,
      b: B,
      aWins: played.filter((s) => s.winner === a).length,
      bWins: played.filter((s) => s.winner === b).length,
      sets,
      aWinProbability: A && B ? winProbability(A.rating, B.rating) : null,
    };
  }

  /** Orders a list of entrants by rating for seeding. Unrated players go last. */
  async seed(gameId: number, entrants: Array<{ discriminator: string; gamertag: string; prefix?: string; state?: string; country?: string }>): Promise<SeedRow[]> {
    const page = await this.list({ gameId, includeUnranked: true, pageSize: 100000 });
    const byDisc = new Map(page.rows.map((r) => [r.discriminator, r]));
    const rows: SeedRow[] = entrants.map((e) => {
      const r = byDisc.get(e.discriminator);
      return {
        discriminator: e.discriminator,
        gamertag: e.gamertag || r?.gamertag || e.discriminator,
        prefix: r?.prefix || e.prefix || '',
        country: r?.country || e.country || '',
        state: e.state || '',
        rating: r?.rating ?? null,
        rd: r?.rd ?? null,
        score: r?.score ?? null,
        worldRank: r?.worldRank ?? null,
        sets: r?.sets ?? 0,
        seed: 0,
      };
    });
    rows.sort((x, y) => (y.score ?? -1e9) - (x.score ?? -1e9));
    rows.forEach((r, i) => (r.seed = i + 1));
    return rows;
  }
}

/**
 * Repeat opponents at weeklies and monthlies: the same two players meeting again and
 * again online shouldn't count as much as meeting at a major. The nth set between a
 * pair within 30 days counts 1/√n (never under half) when it was played at a weekly or
 * monthly. Sets at other events are untouched (they still count toward n).
 * Backtest with 135k sets incl. ParagOnline weeklies: no change in accuracy (−0.03 pts,
 * within noise), so this is for fairness, not prediction.
 */
function dampenRepeats(rated: RatedSet[], recurring: boolean[]) {
  const W = RATING_PARAMS.repeatWindowDays * DAY;
  const order = rated.map((_, i) => i).sort((a, b) => rated[a].time - rated[b].time);
  const seen = new Map<string, number[]>();
  for (const i of order) {
    const s = rated[i];
    const key = s.winner < s.loser ? `${s.winner}|${s.loser}` : `${s.loser}|${s.winner}`;
    const list = (seen.get(key) || []).filter((t) => s.time - t <= W);
    list.push(s.time);
    seen.set(key, list);
    if (recurring[i] && list.length > 1) s.weight *= Math.max(RATING_PARAMS.repeatFloor, 1 / Math.sqrt(list.length));
  }
}

function countBefore(sorted: number[], t: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export const rankingsService = new RankingsService();
