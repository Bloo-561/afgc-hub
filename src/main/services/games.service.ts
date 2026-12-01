// src/main/services/games.service.ts
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { db } from '../db/database';
import { startgg, syncGameDetails, pendingBlockedNames, savePendingBlockedNames } from './import.service';
import { rankingsService, invalidateRankingCache } from '../rating/rankings.service';
import { addToBlockList, blockedMap, listBlocked, removeFromBlockList, BlockedItem } from './blocklist';
import type { GameRow, GameDetail, BlockResult, OkResult, StartggGameHit, GameStatus, GameLinkGroup } from '../../shared/api';

const GAME_LIST_SQL = `
  SELECT g.startgg_id AS gameId, g.name, COALESCE(g.abbr, '') AS abbr, COALESCE(g.status, 'active') AS status,
         g.logo_url AS logoUrl,
         COALESCE(ev.eventCount, 0) AS eventCount, COALESCE(ev.tournamentCount, 0) AS tournamentCount,
         COALESCE(ev.lastEventAt, NULL) AS lastEventAt,
         COALESCE(pl.playerCount, 0) AS playerCount, COALESCE(st.setCount, 0) AS setCount,
         (SELECT COUNT(*) FROM characters c WHERE c.game_id = g.startgg_id) AS characterCount,
         (SELECT canonical_startgg_id FROM game_aliases WHERE alias_startgg_id = g.startgg_id) AS aliasOf,
         (SELECT COUNT(*) FROM game_aliases WHERE canonical_startgg_id = g.startgg_id) AS aliasCount
  FROM games g
  LEFT JOIN (SELECT game_id, COUNT(*) eventCount, COUNT(DISTINCT tournament_id) tournamentCount, MAX(start_at) lastEventAt
             FROM events GROUP BY game_id) ev ON ev.game_id = g.startgg_id
  LEFT JOIN (SELECT e.game_id, COUNT(DISTINCT pr.discriminator) playerCount
             FROM player_results pr JOIN events e ON e.event_id = pr.event_id GROUP BY e.game_id) pl ON pl.game_id = g.startgg_id
  LEFT JOIN (SELECT e.game_id, COUNT(*) setCount FROM sets s JOIN events e ON e.event_id = s.event_id
             WHERE COALESCE(s.is_dq, 0) = 0 GROUP BY e.game_id) st ON st.game_id = g.startgg_id
`;

/** A block-list entry shown as a game row (nothing else about it is stored). */
const blockedRow = (b: BlockedItem): GameRow => ({
  gameId: b.id, name: b.name || `Game ${b.id}`, abbr: '', status: 'blocked', logoUrl: null,
  eventCount: 0, tournamentCount: 0, playerCount: 0, setCount: 0, lastEventAt: null,
  characterCount: 0, aliasOf: null, aliasCount: 0, blockedAt: b.blockedAt,
});

export async function listGames(): Promise<GameRow[]> {
  const rows = await db.all<GameRow>(`${GAME_LIST_SQL} ORDER BY g.name COLLATE NOCASE`);
  const have = new Set(rows.map((r) => r.gameId));
  const blocked = (await listBlocked('game')).filter((b) => !have.has(b.id)).map(blockedRow);
  return [...rows, ...blocked].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

export async function gameDetail(gameId: number): Promise<GameDetail | null> {
  const row = await db.get<GameRow>(`${GAME_LIST_SQL} WHERE g.startgg_id = ?`, [gameId]);
  if (!row) {
    const b = (await blockedMap('game')).get(Number(gameId));
    return b ? { ...blockedRow(b), characters: [], recentEvents: [], aliases: [], eventsByYear: [], topPlayers: [] } : null;
  }
  const characters = await db.all<any>(
    `SELECT id, name, image_url AS imageUrl, full_image_path AS fullImagePath FROM characters WHERE game_id = ? ORDER BY name COLLATE NOCASE`,
    [gameId]
  );
  const recentEvents = await db.all<any>(
    `SELECT e.event_id AS eventId, t.tournament_id AS tournamentId, e.name, t.name AS tournamentName,
            COALESCE(NULLIF(e.start_at, 0), t.start_at) AS startAt, e.num_entrants AS entrants
     FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
     WHERE e.game_id = ? ORDER BY startAt DESC LIMIT 12`,
    [gameId]
  );
  const aliases = await db.all<any>(
    `SELECT g.startgg_id AS gameId, g.name FROM game_aliases a JOIN games g ON g.startgg_id = a.alias_startgg_id WHERE a.canonical_startgg_id = ?`,
    [gameId]
  );
  const eventsByYear = await db.all<any>(
    `SELECT CAST(strftime('%Y', COALESCE(NULLIF(e.start_at, 0), t.start_at), 'unixepoch') AS INTEGER) AS year,
            COUNT(*) AS events, SUM(COALESCE(e.num_entrants, 0)) AS entrants
     FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
     WHERE e.game_id = ? AND COALESCE(NULLIF(e.start_at, 0), t.start_at) > 0
     GROUP BY year ORDER BY year`,
    [gameId]
  );
  let topPlayers: GameDetail['topPlayers'] = [];
  if (row.status === 'active') {
    try {
      topPlayers = (await rankingsService.list({ gameId, pageSize: 10 })).rows;
    } catch {
      topPlayers = [];
    }
  }
  return { ...row, characters, recentEvents, aliases, eventsByYear, topPlayers };
}

/** Deletes players that no longer appear anywhere (and carry no manual data). */
export async function removeOrphanPlayers(): Promise<number> {
  const r = await db.run(`
    DELETE FROM players
    WHERE discriminator NOT LIKE 'custom_%'
      AND COALESCE(custom_gamertag, '') = '' AND COALESCE(custom_prefix, '') = '' AND COALESCE(custom_country, '') = ''
      AND COALESCE(custom_twitter, '') = '' AND COALESCE(custom_pronouns, '') = '' AND COALESCE(custom_bluesky, '') = ''
      AND NOT EXISTS (SELECT 1 FROM player_results pr WHERE pr.discriminator = players.discriminator)
      AND NOT EXISTS (SELECT 1 FROM sets s WHERE s.user1_discriminator = players.discriminator)
      AND NOT EXISTS (SELECT 1 FROM sets s WHERE s.user2_discriminator = players.discriminator)
      AND NOT EXISTS (SELECT 1 FROM player_characters pc WHERE pc.discriminator = players.discriminator)
  `);
  return r.changes;
}

export async function setGameStatus(
  gameIds: number[],
  status: Exclude<GameStatus, 'placeholder'>,
  _options: { purgeData?: boolean } = {}
): Promise<BlockResult> {
  const ids = [...new Set(gameIds.map(Number))];
  if (!ids.length) return { blocked: 0, deletedEvents: 0, deletedSets: 0, deletedResults: 0, message: 'Nothing selected' };
  const n = gameIds.length;

  if (status !== 'blocked') {
    // Coming off the block list: the game gets a normal row again (its data was removed when blocked).
    const list = await blockedMap('game');
    await db.tx(async () => {
      for (const id of ids) {
        const b = list.get(id);
        if (b) await db.run(`INSERT OR IGNORE INTO games (startgg_id, name, abbr, display_order, status) VALUES (?, ?, '', 0, ?)`, [id, b.name || `Game ${id}`, status]);
      }
      await removeFromBlockList('game', ids);
      await db.run(`UPDATE games SET status = ? WHERE startgg_id IN (${ids.map(() => '?').join(',')})`, [status, ...ids]);
    });
    invalidateRankingCache();
    const verb = status === 'active' ? 'Now tracking' : 'Marked for review';
    return { blocked: 0, deletedEvents: 0, deletedSets: 0, deletedResults: 0, message: `${verb} ${n} game${n === 1 ? '' : 's'}` };
  }

  // Blocking a game also blocks every start.gg alias of it.
  const aliasRows = await db.all<{ a: number }>(
    `SELECT alias_startgg_id a FROM game_aliases WHERE canonical_startgg_id IN (${ids.map(() => '?').join(',')})`,
    ids
  );
  for (const r of aliasRows) if (!ids.includes(r.a)) ids.push(r.a);
  const names = new Map((await db.all<{ id: number; name: string }>(
    `SELECT startgg_id id, name FROM games WHERE startgg_id IN (${ids.map(() => '?').join(',')})`, ids
  )).map((r) => [r.id, r.name]));
  const purged = await purgeGames(ids);
  await addToBlockList('game', ids.map((id) => ({ id, name: names.get(id) || '' })));
  invalidateRankingCache();
  const purge = purged.deletedEvents ? ` and removed ${purged.deletedEvents} event${purged.deletedEvents === 1 ? '' : 's'} with ${purged.deletedSets} sets` : '';
  return { blocked: ids.length, ...purged, message: `Blocked ${n} game${n === 1 ? '' : 's'}${purge}` };
}

/** Removes games and everything stored for them: events, sets, standings, ratings, characters. */
async function purgeGames(ids: number[]): Promise<{ deletedEvents: number; deletedSets: number; deletedResults: number }> {
  const ph = ids.map(() => '?').join(',');
  let deletedEvents = 0;
  let deletedSets = 0;
  let deletedResults = 0;
  await db.tx(async () => {
    const touched = await db.all<{ t: number }>(`SELECT DISTINCT tournament_id t FROM events WHERE game_id IN (${ph})`, ids);
    deletedSets = (await db.get<{ n: number }>(
      `SELECT COUNT(*) n FROM sets WHERE COALESCE(is_dq, 0) = 0 AND event_id IN (SELECT event_id FROM events WHERE game_id IN (${ph}))`, ids
    ))!.n;
    deletedResults = (await db.get<{ n: number }>(`SELECT COUNT(*) n FROM player_results WHERE event_id IN (SELECT event_id FROM events WHERE game_id IN (${ph}))`, ids))!.n;
    // ON DELETE CASCADE removes the events' sets, standings and circuit links.
    deletedEvents = (await db.run(`DELETE FROM events WHERE game_id IN (${ph})`, ids)).changes;
    // Tournaments those events leave empty (upcoming tournaments with no events yet stay).
    for (const { t } of touched) {
      await db.run(
        `DELETE FROM tournaments WHERE tournament_id = ? AND COALESCE(is_custom, 0) = 0 AND NOT EXISTS (SELECT 1 FROM events e WHERE e.tournament_id = tournaments.tournament_id)`,
        [t]
      );
    }
    await db.run(`DELETE FROM player_ratings WHERE game_id IN (${ph})`, ids);
    await db.run(`DELETE FROM circuit_games WHERE game_id IN (${ph})`, ids);
    await db.run(`DELETE FROM game_aliases WHERE alias_startgg_id IN (${ph}) OR canonical_startgg_id IN (${ph})`, [...ids, ...ids]);
    await db.run(`DELETE FROM characters WHERE game_id IN (${ph})`, ids);
    await db.run(`DELETE FROM games WHERE startgg_id IN (${ph})`, ids);
  });
  await removeOrphanPlayers();
  return { deletedEvents, deletedSets, deletedResults };
}

/**
 * A game seen in an import preview that you haven't decided on: track it (it gets a game row)
 * or block it (it goes on the block list and is never imported).
 */
export async function decideNewGame(gameId: number, name: string, decision: 'track' | 'block'): Promise<OkResult> {
  const id = Number(gameId);
  if (decision === 'block') {
    const exists = await db.get(`SELECT 1 FROM games WHERE startgg_id = ?`, [id]);
    if (exists) return { ok: true, message: (await setGameStatus([id], 'blocked')).message };
    await addToBlockList('game', [{ id, name }]);
    return { ok: true, message: `Blocked ${name}` };
  }
  await removeFromBlockList('game', [id]);
  await db.run(
    `INSERT INTO games (startgg_id, name, abbr, display_order, status) VALUES (?, ?, '', 0, 'active')
     ON CONFLICT(startgg_id) DO UPDATE SET status = 'active'`,
    [id, name || `Game ${id}`]
  );
  invalidateRankingCache();
  return { ok: true, message: `Now tracking ${name}` };
}

/* ───────────── blocked tournaments ───────────── */

/** Puts a tournament on the block list and removes it (with its events) from the database. */
export async function blockTournament(tournamentId: number, name: string): Promise<OkResult> {
  const id = Number(tournamentId);
  const row = await db.get<{ name: string; is_custom: number }>(`SELECT name, COALESCE(is_custom, 0) is_custom FROM tournaments WHERE tournament_id = ?`, [id]);
  if (row?.is_custom) return { ok: false, message: 'Custom tournaments can be deleted, not blocked.' };
  await addToBlockList('tournament', [{ id, name: name || row?.name || '' }]);
  let events = 0;
  if (row) {
    await db.tx(async () => {
      events = (await db.run(`DELETE FROM events WHERE tournament_id = ?`, [id])).changes;
      await db.run(`DELETE FROM tournaments WHERE tournament_id = ?`, [id]);
    });
    await removeOrphanPlayers();
    invalidateRankingCache();
  }
  return { ok: true, message: `Blocked ${name || row?.name || 'the tournament'}${events ? ` and removed its ${events} event${events === 1 ? '' : 's'}` : ''}` };
}

export async function unblockTournament(tournamentId: number): Promise<OkResult> {
  const n = await removeFromBlockList('tournament', [Number(tournamentId)]);
  return { ok: n > 0, message: n ? 'Unblocked. Import it again to get its results.' : 'That tournament is not blocked.' };
}

export const blockedTournaments = () => listBlocked('tournament');

/**
 * The old version also kept a separate list of blocked game *names* in the
 * window's storage. Fold it into the one block list: games we already know
 * are blocked by ID now; the rest are blocked the first time they appear.
 */
export async function adoptLegacyBlockedNames(names: string[]): Promise<number> {
  const wanted = new Set(names.map((n) => String(n || '').trim().toLowerCase()).filter(Boolean));
  if (!wanted.size) return 0;
  const rows = await db.all<{ startgg_id: number; name: string; status: string }>(`SELECT startgg_id, name, COALESCE(status, 'active') status FROM games`);
  const toBlock: number[] = [];
  for (const r of rows) {
    const key = r.name.trim().toLowerCase();
    if (!wanted.has(key)) continue;
    wanted.delete(key);
    if (r.status !== 'blocked') toBlock.push(r.startgg_id);
  }
  if (toBlock.length) await setGameStatus(toBlock, 'blocked');
  // Names already on the block list need nothing more.
  for (const b of await listBlocked('game')) wanted.delete(String(b.name || '').trim().toLowerCase());
  const pending = await pendingBlockedNames();
  for (const n of wanted) pending.add(n);
  await savePendingBlockedNames(pending);
  return toBlock.length;
}

export async function updateGame(gameId: number, patch: { abbr?: string; name?: string }): Promise<OkResult> {
  if (patch.abbr !== undefined) await db.run(`UPDATE games SET abbr = ? WHERE startgg_id = ?`, [patch.abbr.trim().slice(0, 12), gameId]);
  if (patch.name !== undefined && patch.name.trim()) await db.run(`UPDATE games SET name = ? WHERE startgg_id = ?`, [patch.name.trim(), gameId]);
  invalidateRankingCache();
  return { ok: true, message: 'Saved' };
}

export async function setAlias(aliasId: number, canonicalId: number | null): Promise<OkResult> {
  if (canonicalId === null) {
    await db.run(`DELETE FROM game_aliases WHERE alias_startgg_id = ?`, [aliasId]);
    invalidateRankingCache();
    return { ok: true, message: 'Games are separate again — rebuild ratings to apply' };
  }
  if (aliasId === canonicalId) return { ok: false, message: 'A game cannot be an alias of itself' };
  const root = await db.get<{ c: number }>(`SELECT canonical_startgg_id c FROM game_aliases WHERE alias_startgg_id = ?`, [canonicalId]);
  const target = root?.c ?? canonicalId;
  await db.tx(async () => {
    await db.run(`INSERT OR REPLACE INTO game_aliases (alias_startgg_id, canonical_startgg_id) VALUES (?, ?)`, [aliasId, target]);
    // Anything that pointed at the alias now points at the canonical game.
    await db.run(`UPDATE game_aliases SET canonical_startgg_id = ? WHERE canonical_startgg_id = ?`, [target, aliasId]);
    await db.run(`DELETE FROM player_ratings WHERE game_id = ?`, [aliasId]);
  });
  invalidateRankingCache();
  return { ok: true, message: 'Merged — both start.gg games now count as one (ratings rebuild next)' };
}

/** Letters and digits only, for comparing names and short names. */
const norm = (s: string | null | undefined) => (s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');

/**
 * Tracked games that are the same game or one series under different start.gg
 * listings: same short name (SG2E, Asuka 120%, SMS…) or the same title once
 * punctuation is ignored. Different short names keep games apart, so UNICLR,
 * UNI2 and UNIST, or GBVS and GBVSR, are never suggested together.
 */
export async function linkSuggestions(): Promise<GameLinkGroup[]> {
  const rows = await db.all<{ id: number; name: string; abbr: string; events: number }>(`
    SELECT g.startgg_id id, g.name, COALESCE(g.abbr, '') abbr,
           (SELECT COUNT(*) FROM events e WHERE e.game_id = g.startgg_id) events
    FROM games g
    WHERE g.status = 'active' AND g.startgg_id NOT IN (SELECT alias_startgg_id FROM game_aliases)`);
  const parent = new Map<number, number>(rows.map((r) => [r.id, r.id]));
  const find = (x: number): number => (parent.get(x) === x ? x : find(parent.get(x)!));
  const join = (a: number, b: number) => parent.set(find(a), find(b));
  const byKey = new Map<string, number>();
  for (const r of rows) {
    for (const key of [r.abbr ? `a:${norm(r.abbr)}` : '', `n:${norm(r.name)}`]) {
      if (!key || key.length < 3) continue;
      const seen = byKey.get(key);
      if (seen === undefined) byKey.set(key, r.id);
      else join(r.id, seen);
    }
  }
  const groups = new Map<number, typeof rows>();
  for (const r of rows) groups.set(find(r.id), [...(groups.get(find(r.id)) || []), r]);
  const out: GameLinkGroup[] = [];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => b.events - a.events || a.id - b.id);
    const [main, ...others] = members;
    out.push({
      label: main.abbr || main.name,
      canonical: { gameId: main.id, name: main.name, events: main.events },
      others: others.map((o) => ({ gameId: o.id, name: o.name, events: o.events })),
    });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

export async function linkGroups(groups: Array<{ canonicalId: number; aliasIds: number[] }>): Promise<OkResult> {
  let n = 0;
  for (const g of groups) {
    for (const alias of g.aliasIds) {
      if ((await setAlias(alias, g.canonicalId)).ok) n++;
    }
  }
  return { ok: true, message: `Linked ${n} game listing${n === 1 ? '' : 's'}. Rankings are being rebuilt.` };
}

export async function searchStartggGames(query: string): Promise<StartggGameHit[]> {
  const client = await startgg();
  const hits = await client.searchVideogames(query);
  const statuses = new Map(
    (await db.all<{ startgg_id: number; status: GameStatus }>(`SELECT startgg_id, COALESCE(status, 'active') status FROM games`)).map((r) => [r.startgg_id, r.status])
  );
  return hits.map((h) => ({ id: Number(h.id), name: h.name, status: statuses.get(Number(h.id)) ?? null }));
}

export async function addGame(gameId: number, name: string): Promise<OkResult> {
  await removeFromBlockList('game', [Number(gameId)]); // adding a game you blocked takes it off the list
  const existing = await db.get<{ status: string }>(`SELECT status FROM games WHERE startgg_id = ?`, [gameId]);
  if (existing) {
    await db.run(`UPDATE games SET status = 'active' WHERE startgg_id = ?`, [gameId]);
    return { ok: true, message: `"${name}" is now tracked` };
  }
  await db.run(`INSERT INTO games (startgg_id, name, abbr, display_order, status) VALUES (?, ?, '', 0, 'active')`, [gameId, name]);
  try {
    await syncGameDetails(gameId, await startgg());
  } catch {
    /* details can be fetched later */
  }
  return { ok: true, message: `Added "${name}"` };
}

export async function refreshGame(gameId: number): Promise<OkResult> {
  const r = await syncGameDetails(gameId, await startgg());
  return { ok: true, message: `Updated: ${r.characters} characters${r.logo ? ' + logo' : ''}` };
}

export async function downloadImages(items: Array<{ url: string; filename: string }>, folder: string) {
  let success = 0;
  let failed = 0;
  const errors: string[] = [];
  fs.mkdirSync(folder, { recursive: true });
  for (const { url, filename } of items) {
    try {
      const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000 });
      const safe = filename.replace(/[<>:"/\\|?*]/g, '_').slice(0, 200);
      fs.writeFileSync(path.join(folder, safe), Buffer.from(res.data));
      success++;
    } catch (e) {
      failed++;
      errors.push(`${filename}: ${(e as Error).message}`);
    }
  }
  return { success, failed, errors };
}
