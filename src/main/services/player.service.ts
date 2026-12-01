// src/main/services/player.service.ts
import { db } from '../db/database';
import { startgg } from './import.service';
import { rankingsService, invalidateRankingCache } from '../rating/rankings.service';
import { playerVisible } from './visibility';
import { findCountry } from './countries';
import type { PlayerQuery, PlayerPage, PlayerProfile, PlayerPatch, OkResult, PlayerListRow } from '../../shared/api';

const OVERRIDE_COLUMNS: Record<keyof PlayerPatch, string> = {
  gamertag: 'custom_gamertag',
  prefix: 'custom_prefix',
  country: 'custom_country',
  pronouns: 'custom_pronouns',
  twitter: 'custom_twitter',
  bluesky: 'custom_bluesky',
};

const DISPLAY = `
  COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, p.discriminator) AS d_tag,
  COALESCE(NULLIF(p.custom_prefix, ''), p.prefix, '') AS d_prefix,
  COALESCE(NULLIF(p.custom_country, ''), p.country, '') AS d_country,
  COALESCE(NULLIF(p.custom_twitter, ''), p.twitter, '') AS d_twitter
`;

export async function listPlayers(q: PlayerQuery): Promise<PlayerPage> {
  // Players who only ever played blocked games stay hidden.
  const where: string[] = [playerVisible('p')];
  const args: any[] = [];
  if (q.search?.trim()) {
    const like = `%${q.search.trim()}%`;
    where.push(`(p.gamertag LIKE ? OR p.custom_gamertag LIKE ? OR p.prefix LIKE ? OR p.custom_prefix LIKE ? OR p.discriminator = ?)`);
    args.push(like, like, like, like, q.search.trim());
  }
  if (q.country) {
    // start.gg writes some countries several ways ("United Kingdom", "England",
    // "Scotland"…), so match every spelling of the same country.
    const target = findCountry(q.country)?.code;
    const spellings = target
      ? (await db.all<{ c: string }>(`SELECT DISTINCT COALESCE(NULLIF(custom_country, ''), country, '') AS c FROM players`))
          .map((r) => r.c)
          .filter((c) => c && findCountry(c)?.code === target)
      : [];
    if (spellings.length) {
      where.push(`COALESCE(NULLIF(p.custom_country, ''), p.country, '') IN (${spellings.map(() => '?').join(',')})`);
      args.push(...spellings);
    } else {
      where.push(`LOWER(COALESCE(NULLIF(p.custom_country, ''), p.country, '')) = LOWER(?)`);
      args.push(q.country);
    }
  }
  if (q.gameId) {
    where.push(`p.discriminator IN (SELECT pr.discriminator FROM player_results pr JOIN events e ON e.event_id = pr.event_id
                 WHERE e.game_id = ? OR e.game_id IN (SELECT alias_startgg_id FROM game_aliases WHERE canonical_startgg_id = ?))`);
    args.push(q.gameId, q.gameId);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.get<{ n: number }>(`SELECT COUNT(*) n FROM players p ${whereSql}`, args))!.n;
  const pageSize = Math.max(1, Math.min(200, q.pageSize || 50));
  const page = Math.max(1, q.page || 1);
  const sort = q.sort || 'recent';
  const order =
    sort === 'name'
      ? `d_tag COLLATE NOCASE`
      : sort === 'events'
        ? `events DESC, d_tag COLLATE NOCASE`
        : `last_event DESC NULLS LAST, d_tag COLLATE NOCASE`;
  const rows = await db.all<any>(
    `SELECT p.discriminator, ${DISPLAY},
            (COALESCE(p.custom_gamertag, '') || COALESCE(p.custom_prefix, '') || COALESCE(p.custom_country, '') || COALESCE(p.custom_twitter, '')) <> '' AS has_custom,
            COALESCE(agg.events, 0) AS events, agg.last_event
     FROM players p
     LEFT JOIN (SELECT pr.discriminator, COUNT(*) AS events, MAX(pr.date) AS last_event
                FROM player_results pr JOIN events e ON e.event_id = pr.event_id LEFT JOIN games g ON g.startgg_id = e.game_id
                WHERE COALESCE(g.status, 'active') <> 'blocked' GROUP BY pr.discriminator) agg
       ON agg.discriminator = p.discriminator
     ${whereSql}
     ORDER BY ${order}
     LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize]
  );
  const discs = rows.map((r) => r.discriminator);
  const games = new Map<string, string[]>();
  if (discs.length) {
    const g = await db.all<{ d: string; name: string }>(
      `SELECT DISTINCT pr.discriminator d, COALESCE(NULLIF(g.abbr, ''), g.name) AS name
       FROM player_results pr JOIN events e ON e.event_id = pr.event_id JOIN games g ON g.startgg_id = e.game_id
       WHERE g.status = 'active' AND pr.discriminator IN (${discs.map(() => '?').join(',')})`,
      discs
    );
    for (const r of g) games.set(r.d, [...(games.get(r.d) || []), r.name]);
  }
  const out: PlayerListRow[] = rows.map((r) => ({
    discriminator: r.discriminator,
    gamertag: r.d_tag,
    prefix: r.d_prefix,
    country: r.d_country,
    twitter: r.d_twitter,
    events: r.events,
    lastEventAt: r.last_event ?? null,
    games: games.get(r.discriminator) || [],
    hasCustom: !!r.has_custom,
    isCustom: String(r.discriminator).startsWith('custom_'),
  }));
  return { rows: out, total };
}

export async function playerProfile(discriminator: string): Promise<PlayerProfile | null> {
  const p = await db.get<any>(`SELECT * FROM players WHERE discriminator = ?`, [discriminator]);
  if (!p) return null;
  const ratingRows = await db.all<any>(
    `SELECT pr.game_id, g.name AS game_name FROM player_ratings pr JOIN games g ON g.startgg_id = pr.game_id
     WHERE pr.discriminator = ? AND g.status = 'active' ORDER BY pr.matches_played DESC`,
    [discriminator]
  );
  const ratings: PlayerProfile['ratings'] = [];
  for (const r of ratingRows) {
    const page = await rankingsService.list({ gameId: r.game_id, includeUnranked: true, pageSize: 100000 });
    const me = page.rows.find((x) => x.discriminator === discriminator);
    if (!me) continue;
    ratings.push({
      gameId: r.game_id,
      gameName: r.game_name,
      rating: me.rating,
      rd: me.rd,
      score: me.score,
      worldRank: me.worldRank,
      sets: me.sets,
      wins: me.wins,
      losses: me.losses,
      lastEventAt: me.lastEventAt,
    });
  }
  const results = await db.all<any>(
    `SELECT pr.event_id AS eventId, t.tournament_id AS tournamentId, e.name AS eventName, t.name AS tournamentName,
            g.name AS gameName, pr.placement, COALESCE(NULLIF(e.num_entrants, 0), pr.entrants) AS entrants,
            COALESCE(NULLIF(e.start_at, 0), t.start_at) AS date
     FROM player_results pr JOIN events e ON e.event_id = pr.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
     LEFT JOIN games g ON g.startgg_id = e.game_id
     WHERE pr.discriminator = ? AND COALESCE(g.status, 'active') <> 'blocked'
     ORDER BY date DESC LIMIT 60`,
    [discriminator]
  );
  const characters = await db.all<any>(
    `SELECT pc.game_id AS gameId, g.name AS gameName, c.id AS characterId, c.name, c.image_url AS imageUrl
     FROM player_characters pc JOIN characters c ON c.id = pc.character_id JOIN games g ON g.startgg_id = pc.game_id
     WHERE pc.discriminator = ? ORDER BY g.name`,
    [discriminator]
  );
  const pick = (custom: string | null, base: string | null) => (custom && custom.trim() ? custom : base || '');
  const isCustom = discriminator.startsWith('custom_');
  return {
    discriminator,
    gamertag: pick(p.custom_gamertag, p.gamertag) || discriminator,
    prefix: pick(p.custom_prefix, p.prefix),
    country: pick(p.custom_country, p.country),
    pronouns: pick(p.custom_pronouns, p.pronouns),
    twitter: pick(p.custom_twitter, p.twitter),
    bluesky: pick(p.custom_bluesky, p.bluesky),
    source: {
      gamertag: p.gamertag || '',
      prefix: p.prefix || '',
      country: p.country || '',
      pronouns: p.pronouns || '',
      twitter: p.twitter || '',
      bluesky: p.bluesky || '',
    },
    overrides: {
      gamertag: p.custom_gamertag || '',
      prefix: p.custom_prefix || '',
      country: p.custom_country || '',
      pronouns: p.custom_pronouns || '',
      twitter: p.custom_twitter || '',
      bluesky: p.custom_bluesky || '',
    },
    lastSynced: p.last_synced ?? null,
    isCustom,
    // Players without a start.gg account are keyed by their tag; only real
    // discriminators (8 hex chars) have a profile page.
    startggUrl: !isCustom && /^[0-9a-f]{8}$/i.test(discriminator) ? `https://www.start.gg/user/${discriminator}` : null,
    ratings,
    results,
    characters,
  };
}

export async function updatePlayer(discriminator: string, patch: PlayerPatch): Promise<PlayerProfile | null> {
  const sets: string[] = [];
  const args: any[] = [];
  for (const [key, col] of Object.entries(OVERRIDE_COLUMNS) as Array<[keyof PlayerPatch, string]>) {
    if (!(key in patch)) continue;
    const v = patch[key];
    sets.push(`${col} = ?`);
    args.push(v && String(v).trim() ? String(v).trim() : null);
  }
  if (sets.length) await db.run(`UPDATE players SET ${sets.join(', ')} WHERE discriminator = ?`, [...args, discriminator]);
  invalidateRankingCache();
  return playerProfile(discriminator);
}

export async function clearOverrides(discriminator: string): Promise<PlayerProfile | null> {
  await db.run(
    `UPDATE players SET custom_gamertag = NULL, custom_prefix = NULL, custom_country = NULL, custom_pronouns = NULL,
       custom_twitter = NULL, custom_bluesky = NULL WHERE discriminator = ?`,
    [discriminator]
  );
  invalidateRankingCache();
  return playerProfile(discriminator);
}

/**
 * Folds `source` into `target`. Handles every case that used to make merges
 * fail: shared events, sets between the two accounts, duplicate ratings.
 */
export async function mergePlayers(source: string, target: string): Promise<OkResult & { affectedGames?: number[] }> {
  if (source === target) return { ok: false, message: 'Pick two different players' };
  const [a, b] = await Promise.all([
    db.get<any>(`SELECT * FROM players WHERE discriminator = ?`, [source]),
    db.get<any>(`SELECT * FROM players WHERE discriminator = ?`, [target]),
  ]);
  if (!a || !b) return { ok: false, message: 'Player not found' };
  const games = (
    await db.all<{ g: number }>(
      `SELECT DISTINCT e.game_id g FROM player_results pr JOIN events e ON e.event_id = pr.event_id WHERE pr.discriminator IN (?, ?)`,
      [source, target]
    )
  ).map((r) => r.g);
  await db.tx(async () => {
    // Standings: where both played the same event, keep the better placement.
    await db.run(
      `DELETE FROM player_results WHERE discriminator = ? AND event_id IN (
         SELECT s.event_id FROM player_results s JOIN player_results t ON t.event_id = s.event_id AND t.discriminator = ?
         WHERE s.discriminator = ? AND s.placement >= t.placement)`,
      [source, target, source]
    );
    await db.run(
      `DELETE FROM player_results WHERE discriminator = ? AND event_id IN (SELECT event_id FROM player_results WHERE discriminator = ?)`,
      [target, source]
    );
    await db.run(`UPDATE player_results SET discriminator = ? WHERE discriminator = ?`, [target, source]);
    // Sets between the two accounts would become "vs themselves": drop them.
    await db.run(
      `DELETE FROM sets WHERE (user1_discriminator = ? AND user2_discriminator = ?) OR (user1_discriminator = ? AND user2_discriminator = ?)`,
      [source, target, target, source]
    );
    await db.run(`UPDATE sets SET user1_discriminator = ? WHERE user1_discriminator = ?`, [target, source]);
    await db.run(`UPDATE sets SET user2_discriminator = ? WHERE user2_discriminator = ?`, [target, source]);
    await db.run(`UPDATE sets SET winner_discriminator = ? WHERE winner_discriminator = ?`, [target, source]);
    await db.run(`INSERT OR IGNORE INTO player_characters (discriminator, game_id, character_id) SELECT ?, game_id, character_id FROM player_characters WHERE discriminator = ?`, [target, source]);
    await db.run(`DELETE FROM player_characters WHERE discriminator = ?`, [source]);
    await db.run(`DELETE FROM player_ratings WHERE discriminator = ?`, [source]);
    // Keep manual fixes from the old account when the target has none.
    for (const col of ['custom_gamertag', 'custom_prefix', 'custom_country', 'custom_pronouns', 'custom_twitter', 'custom_bluesky', 'twitter', 'country']) {
      if (!b[col] && a[col]) await db.run(`UPDATE players SET ${col} = ? WHERE discriminator = ?`, [a[col], target]);
    }
    await db.run(`DELETE FROM players WHERE discriminator = ?`, [source]);
  });
  invalidateRankingCache();
  return { ok: true, message: `Merged ${a.gamertag || source} into ${b.gamertag || target}`, affectedGames: games };
}

export async function refreshPlayer(discriminator: string, signal?: AbortSignal): Promise<OkResult> {
  if (discriminator.startsWith('custom_')) return { ok: false, message: 'Custom players have no start.gg profile' };
  const client = await startgg();
  const user = await client.user(discriminator, { signal });
  if (!user) return { ok: false, message: 'start.gg has no profile for this player' };
  const twitter = (user.authorizations || []).find((a: any) => ['TWITTER', 'X'].includes(String(a?.type || '').toUpperCase()))?.externalUsername || '';
  await db.run(
    `UPDATE players SET gamertag = COALESCE(NULLIF(?, ''), gamertag), prefix = ?, country = COALESCE(NULLIF(?, ''), country),
       pronouns = COALESCE(NULLIF(?, ''), pronouns), twitter = COALESCE(NULLIF(?, ''), twitter),
       last_synced = ?, tag_seen_at = MAX(COALESCE(tag_seen_at, 0), ?)
     WHERE discriminator = ?`,
    [
      user.player?.gamerTag || '',
      user.player?.prefix || '',
      user.location?.country || '',
      user.genderPronoun || '',
      twitter,
      Math.floor(Date.now() / 1000),
      Math.floor(Date.now() / 1000),
      discriminator,
    ]
  );
  invalidateRankingCache();
  return { ok: true, message: `Updated ${user.player?.gamerTag || discriminator} from start.gg` };
}

export async function playersToRefresh(scope: 'ranked' | 'stale' | 'all'): Promise<string[]> {
  const monthAgo = Math.floor(Date.now() / 1000) - 30 * 86400;
  const twoYears = Math.floor(Date.now() / 1000) - 730 * 86400;
  const ranked = `SELECT DISTINCT discriminator FROM player_ratings WHERE matches_played >= 10 AND last_event_at >= ${twoYears}`;
  const sql =
    scope === 'all'
      ? `SELECT discriminator FROM players WHERE discriminator NOT LIKE 'custom_%' ORDER BY COALESCE(last_synced, 0)`
      : scope === 'ranked'
        ? `SELECT discriminator FROM players WHERE discriminator IN (${ranked}) ORDER BY COALESCE(last_synced, 0)`
        : `SELECT discriminator FROM players WHERE discriminator IN (${ranked}) AND COALESCE(last_synced, 0) < ${monthAgo} ORDER BY COALESCE(last_synced, 0)`;
  return (await db.all<{ discriminator: string }>(sql)).map((r) => r.discriminator).filter((d) => /^[0-9a-f]{8}$/i.test(d));
}

export async function setMain(discriminator: string, gameId: number, characterId: number | null): Promise<OkResult> {
  await db.tx(async () => {
    await db.run(`DELETE FROM player_characters WHERE discriminator = ? AND game_id = ?`, [discriminator, gameId]);
    if (characterId) await db.run(`INSERT INTO player_characters (discriminator, game_id, character_id) VALUES (?, ?, ?)`, [discriminator, gameId, characterId]);
  });
  return { ok: true, message: characterId ? 'Main saved' : 'Main cleared' };
}
