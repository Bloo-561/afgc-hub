// src/main/services/import.service.ts
//
// Everything that pulls data from start.gg into the local database.
import { autoLinkSideTournament } from './side-tournaments';
import { addToBlockList, blockedMap, isBlocked, removeFromBlockList } from './blocklist';
import { db } from '../db/database';
import { StartggClient, StartggError, tournamentSlugFrom, eventSlugFrom } from '../startgg/client';
import { getSecret, getSettings } from '../settings';
import { inferGame, isPlaceholderGameName, KnownGame } from './game-inference';
import { regionForCountry } from './countries';
import { rankingsService } from '../rating/rankings.service';
import type { JobContext } from '../jobs';
import type {
  ImportPreview,
  ImportPreviewEvent,
  DiscoverQuery,
  DiscoverResult,
  DiscoverTournament,
  ImportRequest,
  SeedResult,
  SeedRow,
  SeedEntrant,
  GameStatus,
} from '../../shared/api';

const now = () => Math.floor(Date.now() / 1000);
const DAY = 86400;

export async function startgg(): Promise<StartggClient> {
  return new StartggClient(await getSecret('startgg'));
}

export function tournamentUrl(slug: string | null | undefined): string | null {
  if (!slug || slug.startsWith('custom_')) return null;
  const s = slug.startsWith('tournament/') ? slug : `tournament/${slug}`;
  return `https://www.start.gg/${s}/details`;
}

export function eventUrl(eventSlug: string | null | undefined): string | null {
  if (!eventSlug) return null;
  return `https://www.start.gg/${eventSlug}`;
}

/* ───────────── game status helpers ───────────── */

/**
 * Lower-cased names of games blocked in the old version's import dialog that
 * have not been seen on start.gg since. The first time one shows up it is
 * stored as a normal blocked game (by ID) and leaves this list.
 */
const BLOCKED_NAMES_KEY = 'games.blockedNames';

export async function pendingBlockedNames(): Promise<Set<string>> {
  const row = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = ?`, [BLOCKED_NAMES_KEY]);
  try {
    return new Set((JSON.parse(row?.value || '[]') as string[]).map((n) => String(n).trim().toLowerCase()).filter(Boolean));
  } catch {
    return new Set();
  }
}

export async function savePendingBlockedNames(names: Set<string>) {
  if (names.size) await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`, [BLOCKED_NAMES_KEY, JSON.stringify([...names].sort())]);
  else await db.run(`DELETE FROM config WHERE key = ?`, [BLOCKED_NAMES_KEY]);
}

/** Turns a name-only block (from the old version) into a block-list entry now that we know its ID. */
async function rememberBlocked(r: ResolvedGame, names: Set<string>, games: Map<number, KnownGame>) {
  if (!r.byName || r.gameId == null) return; // already on the block list by ID
  await addToBlockList('game', [{ id: r.gameId, name: r.gameName || '' }]);
  games.delete(r.gameId);
  if (names.delete(String(r.gameName || '').toLowerCase())) await savePendingBlockedNames(names);
}

async function knownGames(): Promise<KnownGame[]> {
  return db.all<KnownGame>(
    `SELECT g.startgg_id, g.name, COALESCE(g.status, 'active') AS status, COUNT(e.event_id) AS event_count
     FROM games g LEFT JOIN events e ON e.game_id = g.startgg_id GROUP BY g.startgg_id`
  );
}

interface ResolvedGame {
  /** Game ID to store the event under (null = cannot import). */
  gameId: number | null;
  gameName: string | null;
  status: GameStatus | 'new';
  blocked: boolean;
  /** Matched by name because start.gg gave no usable game. */
  inferred: boolean;
  /** Blocked through the old version's name list (not stored as a game yet). */
  byName?: boolean;
}

function resolveGame(
  ev: any,
  tournamentName: string,
  games: Map<number, KnownGame>,
  gameList: KnownGame[],
  blockedNames: Set<string> = new Set(),
  blockedGames: Map<number, unknown> = new Map()
): ResolvedGame {
  const vg = ev.videogame;
  if (vg?.id && blockedGames.has(Number(vg.id))) {
    return { gameId: Number(vg.id), gameName: vg.name, status: 'blocked', blocked: true, inferred: false };
  }
  const known = vg?.id ? games.get(Number(vg.id)) : undefined;
  const placeholder = !vg?.id || known?.status === 'placeholder' || (!known && isPlaceholderGameName(vg?.name));
  if (placeholder) {
    const g = inferGame(ev.name || '', tournamentName, gameList);
    if (g) return { gameId: g.startgg_id, gameName: g.name, status: g.status as GameStatus, blocked: false, inferred: true };
    return { gameId: null, gameName: vg?.name || null, status: 'placeholder', blocked: false, inferred: false };
  }
  if (!known) {
    if (blockedNames.has(String(vg.name || '').trim().toLowerCase())) {
      return { gameId: Number(vg.id), gameName: vg.name, status: 'blocked', blocked: true, inferred: false, byName: true };
    }
    return { gameId: Number(vg.id), gameName: vg.name, status: 'new', blocked: false, inferred: false };
  }
  return { gameId: known.startgg_id, gameName: known.name, status: known.status as GameStatus, blocked: known.status === 'blocked', inferred: false };
}

/* ───────────── preview ───────────── */

export async function previewTournament(input: string): Promise<ImportPreview> {
  const slug = tournamentSlugFrom(input);
  if (!slug) throw new Error('That does not look like a start.gg tournament link.');
  const client = await startgg();
  const t = await client.tournament(`tournament/${slug}`);
  if (!t) throw new StartggError(`start.gg has no tournament called "${slug}".`, 'notfound');

  const gameList = await knownGames();
  const games = new Map(gameList.map((g) => [g.startgg_id, g]));
  const existingEvents = new Set(
    (await db.all<{ event_id: number }>(`SELECT event_id FROM events WHERE tournament_id = ?`, [t.id])).map((r) => r.event_id)
  );
  const existingT = await db.get(`SELECT 1 FROM tournaments WHERE tournament_id = ?`, [t.id]);

  const blockedNames = await pendingBlockedNames();
  const blockedGames = await blockedMap('game');
  const tournamentBlocked = await isBlocked('tournament', Number(t.id));
  let hiddenBlocked = 0;
  const events: ImportPreviewEvent[] = [];
  const newGames = new Map<number, { gameId: number; name: string; status: 'new' | 'pending'; events: number }>();
  for (const e of tournamentBlocked ? [] : t.events || []) {
    const r = resolveGame(e, t.name, games, gameList, blockedNames, blockedGames);
    if (r.blocked) {
      await rememberBlocked(r, blockedNames, games);
      hiddenBlocked++; // blocked games never show up
      continue;
    }
    const importable = r.gameId != null;
    if (importable && !r.inferred && (r.status === 'new' || r.status === 'pending')) {
      const g = newGames.get(r.gameId!) || { gameId: r.gameId!, name: r.gameName || `Game ${r.gameId}`, status: r.status, events: 0 };
      g.events++;
      newGames.set(r.gameId!, g);
    }
    events.push({
      id: Number(e.id),
      name: e.name,
      slug: e.slug || '',
      gameId: e.videogame?.id ? Number(e.videogame.id) : null,
      gameName: e.videogame?.name || 'Unknown game',
      gameStatus: r.status,
      resolvedGameId: r.gameId,
      resolvedGameName: r.gameName,
      entrants: e.numEntrants ?? null,
      startAt: e.startAt ?? null,
      state: e.state ?? null,
      isOnline: !!e.isOnline,
      alreadyImported: existingEvents.has(Number(e.id)),
      selected: importable && (r.status === 'active' || existingEvents.has(Number(e.id))),
      blocked: false,
    });
  }
  return {
    tournament: {
      id: Number(t.id),
      name: t.name,
      slug: t.slug,
      startAt: t.startAt ?? null,
      endAt: t.endAt ?? null,
      city: t.city ?? null,
      countryCode: t.countryCode ?? null,
      isOnline: !!t.isOnline,
      attendees: t.numAttendees ?? null,
      url: tournamentUrl(t.slug) || '',
      alreadyImported: !!existingT,
      blocked: tournamentBlocked,
    },
    events,
    hiddenBlocked,
    newGames: [...newGames.values()],
  };
}

/* ───────────── import ───────────── */

interface ImportOutcome {
  tournamentId: number;
  tournamentName: string;
  importedEvents: number;
  skipped: string[];
  affectedGames: number[];
  finalized: boolean;
}

/** "#EVOFrance26" from "EVOFrance26", "#EVOFrance26" or " #evo… "; null when empty. */
export function normalizeHashtag(tag: unknown): string | null {
  const s = String(tag ?? '').trim().replace(/^#+/, '').replace(/\s+/g, '');
  return s ? `#${s}` : null;
}

async function upsertTournament(t: any) {
  const region = regionForCountry(t.countryCode);
  await db.run(
    `INSERT INTO tournaments (tournament_id, name, slug, start_at, end_at, city, country_code, addr_state, timezone, is_online, num_attendees, url, region, hashtag, is_custom)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
     ON CONFLICT(tournament_id) DO UPDATE SET
       name = excluded.name, slug = excluded.slug, start_at = excluded.start_at, end_at = excluded.end_at,
       city = excluded.city, country_code = excluded.country_code, addr_state = excluded.addr_state,
       timezone = excluded.timezone, is_online = excluded.is_online, num_attendees = excluded.num_attendees,
       url = excluded.url, region = COALESCE(excluded.region, tournaments.region),
       hashtag = COALESCE(NULLIF(tournaments.hashtag, ''), excluded.hashtag)`,
    [
      Number(t.id),
      t.name,
      t.slug,
      t.startAt ?? null,
      t.endAt ?? null,
      t.city || '',
      t.countryCode || '',
      t.addrState || '',
      t.timezone || '',
      t.isOnline ? 1 : 0,
      t.numAttendees ?? 0,
      tournamentUrl(t.slug),
      region,
      normalizeHashtag(t.hashtag),
    ]
  );
}

async function ensureGameRow(gameId: number, name: string, client: StartggClient, ctx?: JobContext) {
  const existing = await db.get<{ status: string; chars: number }>(
    `SELECT COALESCE(status, 'active') status, (SELECT COUNT(*) FROM characters c WHERE c.game_id = g.startgg_id) chars
     FROM games g WHERE startgg_id = ?`,
    [gameId]
  );
  if (!existing) {
    await db.run(`INSERT INTO games (startgg_id, name, abbr, display_order, status) VALUES (?, ?, '', 0, 'pending')`, [gameId, name]);
    ctx?.log(`New game "${name}" added for review (Games → Needs review)`);
    return;
  }
  if (existing.status === 'active' && existing.chars === 0) {
    try {
      await syncGameDetails(gameId, client, ctx?.signal);
    } catch {
      /* characters are optional */
    }
  }
}

/** Updates a game's name, logo and characters without ever deleting characters. */
export async function syncGameDetails(gameId: number, client: StartggClient, signal?: AbortSignal) {
  const vg = await client.videogame(gameId, { signal });
  if (!vg) return { characters: 0, logo: null as string | null };
  const images: any[] = vg.images || [];
  const logo = (images.find((i) => i.type === 'logo') || images.find((i) => i.type === 'icon') || images.find((i) => i.type === 'banner') || images[0])?.url || null;
  await db.run(`UPDATE games SET name = ?, logo_url = COALESCE(?, logo_url) WHERE startgg_id = ?`, [vg.name, logo, gameId]);
  const chars: any[] = vg.characters || [];
  await db.insertMany(
    'characters',
    ['id', 'game_id', 'name', 'image_url'],
    chars.map((c) => [Number(c.id), gameId, c.name, (c.images || []).find((i: any) => i.type === 'icon')?.url || (c.images || [])[0]?.url || '']),
    'INSERT',
    'ON CONFLICT(id) DO UPDATE SET name = excluded.name, image_url = excluded.image_url, game_id = excluded.game_id'
  );
  return { characters: chars.length, logo };
}

function participantKey(p: any): string {
  return (p?.user?.discriminator || p?.gamerTag || '').trim();
}

const PLAYER_UPSERT = `ON CONFLICT(discriminator) DO UPDATE SET
  gamertag = CASE WHEN excluded.gamertag <> '' AND COALESCE(excluded.tag_seen_at, 0) >= COALESCE(players.tag_seen_at, 0) THEN excluded.gamertag ELSE players.gamertag END,
  prefix = CASE WHEN COALESCE(excluded.tag_seen_at, 0) >= COALESCE(players.tag_seen_at, 0) THEN excluded.prefix ELSE players.prefix END,
  country = CASE WHEN COALESCE(excluded.country, '') <> '' THEN excluded.country ELSE players.country END,
  pronouns = CASE WHEN COALESCE(excluded.pronouns, '') <> '' THEN excluded.pronouns ELSE players.pronouns END,
  twitter = CASE WHEN COALESCE(excluded.twitter, '') <> '' THEN excluded.twitter ELSE players.twitter END,
  tag_seen_at = MAX(COALESCE(players.tag_seen_at, 0), COALESCE(excluded.tag_seen_at, 0))`;

async function importEvent(
  client: StartggClient,
  t: any,
  ev: any,
  game: ResolvedGame,
  ctx: JobContext,
  label: string
): Promise<{ standings: number; sets: number; dq: number }> {
  const eventId = Number(ev.id);
  const date = ev.startAt || t.startAt || null;
  const existing = await db.get<{ game_id: number | null }>(`SELECT game_id FROM events WHERE event_id = ?`, [eventId]);
  // Respect a manual game choice when start.gg gives no usable game.
  const gameId = game.inferred && existing?.game_id ? existing.game_id : game.gameId!;

  await db.run(
    `INSERT INTO events (event_id, tournament_id, name, slug, game_id, num_entrants, start_at, is_online, state, competition_tier, url, is_custom)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
     ON CONFLICT(event_id) DO UPDATE SET
       tournament_id = excluded.tournament_id, name = excluded.name, slug = excluded.slug, game_id = excluded.game_id,
       num_entrants = COALESCE(excluded.num_entrants, events.num_entrants), start_at = excluded.start_at,
       is_online = excluded.is_online, state = excluded.state,
       competition_tier = COALESCE(events.competition_tier, excluded.competition_tier), url = excluded.url`,
    [
      eventId,
      Number(t.id),
      ev.name,
      ev.slug || null,
      gameId,
      ev.numEntrants ?? null,
      date,
      ev.isOnline || t.isOnline ? 1 : 0,
      ev.state || null,
      ev.competitionTier ?? null,
      eventUrl(ev.slug),
    ]
  );

  // Standings
  ctx.log(`${label}: standings…`);
  const standings = await client.eventStandings(eventId, (p, total) => ctx.log(`${label}: standings page ${p}/${total}`), ctx.signal);
  const playerRows = new Map<string, any[]>();
  const results = new Map<string, any[]>();
  for (const s of standings) {
    const part = s.entrant?.participants?.[0];
    const d = participantKey(part);
    if (!d) continue;
    const user = part.user || {};
    const twitter = (user.authorizations || []).find((a: any) => ['TWITTER', 'X'].includes(String(a?.type || '').toUpperCase()))?.externalUsername || '';
    playerRows.set(d, [d, part.gamerTag || d, part.prefix || '', user.location?.country || '', user.genderPronoun || '', twitter, date]);
    const prev = results.get(d);
    if (!prev || s.placement < prev[2]) results.set(d, [d, eventId, s.placement ?? 9999, ev.numEntrants ?? standings.length, date, s.entrant?.id ?? null]);
  }

  // Sets
  ctx.log(`${label}: sets…`);
  const rawSets = await client.eventSets(eventId, (p, total) => ctx.log(`${label}: sets page ${p}/${total}`), ctx.signal);
  const setRows: any[][] = [];
  let dq = 0;
  for (const s of rawSets) {
    const id = String(s.id);
    if (id.startsWith('preview') || !s.winnerId) continue; // not played yet
    const [a, b] = s.slots || [];
    const pa = a?.entrant?.participants?.[0];
    const pb = b?.entrant?.participants?.[0];
    const d1 = participantKey(pa);
    const d2 = participantKey(pb);
    if (!d1 || !d2 || d1 === d2) continue;
    const winner = String(a.entrant.id) === String(s.winnerId) ? d1 : String(b.entrant.id) === String(s.winnerId) ? d2 : null;
    if (!winner) continue;
    const sa = a?.standing?.stats?.score?.value;
    const sb = b?.standing?.stats?.score?.value;
    const isDq = String(s.displayScore || '').trim().toUpperCase() === 'DQ' || sa === -1 || sb === -1;
    if (isDq) dq++;
    for (const [d, p] of [
      [d1, pa],
      [d2, pb],
    ] as Array<[string, any]>) {
      if (!playerRows.has(d)) playerRows.set(d, [d, p?.gamerTag || d, p?.prefix || '', '', '', '', date]);
    }
    setRows.push([
      id,
      eventId,
      gameId,
      d1,
      d2,
      winner,
      String(s.round ?? ''),
      s.displayScore || '',
      s.fullRoundText || '',
      s.phaseGroup?.phase?.name || '',
      s.phaseGroup?.displayIdentifier || '',
      isDq ? 1 : 0,
      isDq || sa == null ? null : sa,
      isDq || sb == null ? null : sb,
    ]);
  }

  await db.tx(async () => {
    await db.insertMany(
      'players',
      ['discriminator', 'gamertag', 'prefix', 'country', 'pronouns', 'twitter', 'tag_seen_at'],
      [...playerRows.values()],
      'INSERT',
      PLAYER_UPSERT
    );
    if (results.size) {
      await db.run(`DELETE FROM player_results WHERE event_id = ?`, [eventId]);
      await db.insertMany('player_results', ['discriminator', 'event_id', 'placement', 'entrants', 'date', 'entrant_id'], [...results.values()]);
    }
    await db.run(`DELETE FROM sets WHERE event_id = ?`, [eventId]);
    await db.insertMany(
      'sets',
      [
        'set_id', 'event_id', 'game_id', 'user1_discriminator', 'user2_discriminator', 'winner_discriminator', 'round', 'score',
        'full_round_text', 'phase_name', 'phase_group', 'is_dq', 'p1_score', 'p2_score',
      ],
      setRows,
      'INSERT OR REPLACE'
    );
    await db.run(
      `UPDATE events SET standings_imported = ?, num_entrants = COALESCE(NULLIF(num_entrants, 0), ?) WHERE event_id = ?`,
      [results.size ? 1 : 0, results.size || null, eventId]
    );
  });
  return { standings: results.size, sets: setRows.length, dq };
}

/**
 * Imports (or refreshes) one tournament. `eventIds` empty = every importable
 * event of tracked games. Blocked games are always skipped.
 */
export async function importTournament(req: ImportRequest, ctx: JobContext, client?: StartggClient): Promise<ImportOutcome> {
  client = client || (await startgg());
  const slug = tournamentSlugFrom(req.slug) || req.slug;
  const t = await client.tournament(slug.startsWith('tournament/') ? slug : `tournament/${slug}`, { signal: ctx.signal });
  if (!t) throw new StartggError(`Tournament "${slug}" was not found on start.gg`, 'notfound');
  if (await isBlocked('tournament', Number(t.id))) {
    ctx.log(`Skipped ${t.name}: it is on your block list`);
    return { tournamentId: Number(t.id), tournamentName: t.name, importedEvents: 0, skipped: [`${t.name} is on your block list`], affectedGames: [], finalized: false };
  }
  await upsertTournament(t);
  const main = await autoLinkSideTournament(Number(t.id));
  if (main) ctx.log(`${t.name} holds side events, so it is now part of ${main.name}`);

  const gameList = await knownGames();
  const games = new Map(gameList.map((g) => [g.startgg_id, g]));
  const blockedNames = await pendingBlockedNames();
  const blockedGames = await blockedMap('game');
  const wanted = new Set(req.eventIds.map(Number));
  const skipped: string[] = [];
  const affected = new Set<number>();
  const todo: Array<{ ev: any; game: ResolvedGame }> = [];
  const deletedEvents = await blockedMap('event');
  // Picked by hand from this tournament's events: you want them back.
  const unDelete = [...wanted].filter((id) => deletedEvents.has(id));
  if (unDelete.length) await removeFromBlockList('event', unDelete);
  const over = ((t.endAt || t.startAt || 0) as number) + DAY < now();
  for (const ev of t.events || []) {
    const id = Number(ev.id);
    if (deletedEvents.has(id) && !wanted.has(id)) continue; // you deleted it
    // A bracket that never started on a tournament that's over (an unused redemption /
    // 0-2 bracket, say): nothing to import, and an empty one would just need deleting.
    if (over && ev.state === 'CREATED') {
      const had = await db.get<{ n: number }>(
        `SELECT (SELECT COUNT(*) FROM sets WHERE event_id = ?) + (SELECT COUNT(*) FROM player_results WHERE event_id = ?) n`,
        [id, id]
      );
      if (!had?.n) await db.run(`DELETE FROM events WHERE event_id = ? AND COALESCE(is_custom, 0) = 0`, [id]);
      ctx.log(`Skipped ${t.name} › ${ev.name}: it never started on start.gg`);
      continue;
    }
    const game = resolveGame(ev, t.name, games, gameList, blockedNames, blockedGames);
    if (game.blocked) {
      await rememberBlocked(game, blockedNames, games);
      continue; // never import blocked games
    }
    if (wanted.size && !wanted.has(id)) continue;
    if (game.gameId == null) {
      skipped.push(`${ev.name} (couldn't tell which game it is)`);
      continue;
    }
    if (!wanted.size && game.status !== 'active') continue;
    todo.push({ ev, game });
  }

  let imported = 0;
  for (let i = 0; i < todo.length; i++) {
    const { ev, game } = todo[i];
    if (ctx.isCancelled()) break;
    if (game.status === 'new') await ensureGameRow(game.gameId!, game.gameName || `Game ${game.gameId}`, client, ctx);
    else if (game.status === 'active') await ensureGameRow(game.gameId!, game.gameName || '', client, ctx);
    const label = `${t.name} › ${ev.name}`;
    try {
      const r = await importEvent(client, t, ev, game, ctx, label);
      imported++;
      affected.add(game.gameId!);
      ctx.log(`✓ ${label}: ${r.standings} placings, ${r.sets} sets${r.dq ? ` (${r.dq} DQs)` : ''}`);
    } catch (err: any) {
      if (err?.kind === 'cancelled') throw err;
      skipped.push(`${ev.name}: ${err?.message || err}`);
      ctx.log(`✖ ${label}: ${err?.message || err}`);
    }
  }

  // Finalize once start.gg says everything is over.
  let finalized = false;
  const settings = await getSettings();
  if (settings.autoFinalize) {
    const events = await db.all<{ state: string | null; standings_imported: number }>(
      `SELECT state, standings_imported FROM events WHERE tournament_id = ?`,
      [Number(t.id)]
    );
    const allDone = events.length > 0 && events.every((e) => e.state === 'COMPLETED' && e.standings_imported);
    if (allDone && (t.endAt || 0) < now()) {
      await db.run(`UPDATE tournaments SET finalized = 1 WHERE tournament_id = ?`, [Number(t.id)]);
      finalized = true;
    }
  }
  return { tournamentId: Number(t.id), tournamentName: t.name, importedEvents: imported, skipped, affectedGames: [...affected], finalized };
}

export async function importMany(requests: ImportRequest[], ctx: JobContext) {
  const client = await startgg();
  const affected = new Set<number>();
  const outcomes: ImportOutcome[] = [];
  for (let i = 0; i < requests.length; i++) {
    if (ctx.isCancelled()) break;
    ctx.progress(i, requests.length, `Tournament ${i + 1} of ${requests.length}`);
    try {
      const o = await importTournament(requests[i], ctx, client);
      outcomes.push(o);
      o.affectedGames.forEach((g) => affected.add(g));
      ctx.log(`✓ ${o.tournamentName}: ${o.importedEvents} event(s)${o.finalized ? ', finalized' : ''}`);
      for (const s of o.skipped) ctx.log(`  skipped ${s}`);
    } catch (err: any) {
      if (err?.kind === 'cancelled' || err?.kind === 'notoken' || err?.kind === 'auth') throw err;
      ctx.log(`✖ ${requests[i].slug}: ${err?.message || err}`);
    }
  }
  ctx.progress(requests.length, requests.length, `Imported ${outcomes.length} tournament(s)`);
  return { outcomes, affectedGames: [...affected] };
}

/** Refreshes tournaments that are live or finished but not finalized yet. */
export async function updateUnfinished(ctx: JobContext) {
  const rows = await db.all<{ tournament_id: number; slug: string }>(
    `SELECT tournament_id, slug FROM tournaments
     WHERE COALESCE(finalized, 0) = 0 AND COALESCE(is_custom, 0) = 0 AND slug LIKE 'tournament/%'
       AND COALESCE(start_at, 0) <= ? ORDER BY start_at`,
    [now() + 6 * 3600]
  );
  if (!rows.length) {
    ctx.log('Everything is up to date.');
    return { outcomes: [], affectedGames: [] };
  }
  const requests: ImportRequest[] = [];
  for (const r of rows) {
    const events = await db.all<{ event_id: number }>(
      `SELECT e.event_id FROM events e LEFT JOIN games g ON g.startgg_id = e.game_id
       WHERE e.tournament_id = ? AND COALESCE(g.status, 'active') <> 'blocked'`,
      [r.tournament_id]
    );
    if (events.length) requests.push({ slug: r.slug, eventIds: events.map((e) => e.event_id) });
  }
  return importMany(requests, ctx);
}

/**
 * What a circuit needs re-pulled from start.gg: every tour event that has
 * started and isn't finalized on our side, or has no results yet. Grouped by tournament.
 */
export async function circuitRefreshRequests(circuitId: number): Promise<ImportRequest[]> {
  const rows = await db.all<{ slug: string; event_id: number }>(
    `SELECT t.slug, e.event_id
     FROM circuit_tournaments ct
     JOIN events e ON e.event_id = ct.event_id
     JOIN tournaments t ON t.tournament_id = e.tournament_id
     WHERE ct.circuit_id = ? AND e.event_id > 0 AND COALESCE(t.is_custom, 0) = 0 AND t.slug LIKE 'tournament/%'
       AND COALESCE(t.start_at, e.start_at, 0) <= ?
       AND (COALESCE(t.finalized, 0) = 0
            OR NOT EXISTS (SELECT 1 FROM player_results pr WHERE pr.event_id = e.event_id))`,
    [circuitId, now() + 6 * 3600]
  );
  const bySlug = new Map<string, number[]>();
  for (const r of rows) bySlug.set(r.slug, [...(bySlug.get(r.slug) || []), r.event_id]);
  return [...bySlug].map(([slug, eventIds]) => ({ slug, eventIds }));
}

/* ───────────── discovery ───────────── */

export async function discover(q: DiscoverQuery, ctx?: { signal?: AbortSignal }): Promise<DiscoverResult> {
  const client = await startgg();
  const settings = await getSettings();
  const tracked = await db.all<{ startgg_id: number; name: string }>(
    `SELECT startgg_id, name FROM games WHERE status = 'active'`
  );
  const aliasRows = await db.all<{ alias_startgg_id: number; canonical_startgg_id: number }>(`SELECT * FROM game_aliases`);
  let ids = (q.gameIds?.length ? q.gameIds : tracked.map((g) => g.startgg_id)).map(Number);
  // Include alias IDs so e.g. both start.gg entries for a game are searched.
  for (const a of aliasRows) if (ids.includes(a.canonical_startgg_id) && !ids.includes(a.alias_startgg_id)) ids.push(a.alias_startgg_id);
  const blocked = new Set((await blockedMap('game')).keys());
  const blockedTournaments = await blockedMap('tournament');
  ids = ids.filter((id) => !blocked.has(id));
  if (!ids.length) return { tournaments: [], scannedPages: 0, hiddenBlocked: 0 };

  const minEntrants = q.minEntrants ?? settings.discoverMinEntrants;
  const includeOnline = q.includeOnline ?? settings.discoverIncludeOnline;
  let pages = 0;
  // start.gg rejects very long ID lists less often in chunks.
  const raw: any[] = [];
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    const found = await client.discover({ afterDate: q.from, beforeDate: q.to, videogameIds: chunk }, () => pages++, ctx?.signal);
    raw.push(...found);
  }
  const seen = new Map<number, any>();
  for (const t of raw) seen.set(Number(t.id), t);

  const existingT = new Set((await db.all<{ tournament_id: number }>(`SELECT tournament_id FROM tournaments`)).map((r) => r.tournament_id));
  const existingE = new Set((await db.all<{ event_id: number }>(`SELECT event_id FROM events`)).map((r) => r.event_id));
  const idSet = new Set(ids);
  let hiddenBlocked = 0;
  const tournaments: DiscoverTournament[] = [];
  for (const t of seen.values()) {
    if (blockedTournaments.has(Number(t.id))) {
      hiddenBlocked += (t.events || []).length;
      continue;
    }
    if (!includeOnline && t.isOnline) continue;
    const events = (t.events || [])
      .filter((e: any) => {
        const gid = Number(e.videogame?.id);
        if (blocked.has(gid)) {
          hiddenBlocked++;
          return false;
        }
        if (!idSet.has(gid)) return false;
        if (!includeOnline && e.isOnline) return false;
        // Upcoming events often have no entrant count yet; keep them.
        return e.numEntrants == null || e.numEntrants >= minEntrants;
      })
      .map((e: any) => ({
        id: Number(e.id),
        name: e.name,
        gameId: Number(e.videogame.id),
        gameName: e.videogame.name,
        entrants: e.numEntrants ?? null,
        alreadyImported: existingE.has(Number(e.id)),
        state: e.state ?? null,
      }));
    if (!events.length) continue;
    tournaments.push({
      id: Number(t.id),
      name: t.name,
      slug: t.slug,
      startAt: t.startAt ?? null,
      endAt: t.endAt ?? null,
      city: t.city ?? null,
      countryCode: t.countryCode ?? null,
      isOnline: !!t.isOnline,
      attendees: t.numAttendees ?? null,
      alreadyImported: existingT.has(Number(t.id)),
      events,
    });
  }
  tournaments.sort((a, b) => (a.startAt || 0) - (b.startAt || 0));
  return { tournaments, scannedPages: pages, hiddenBlocked };
}

/* ───────────── seeding ───────────── */

export async function seedEvent(input: string): Promise<SeedResult> {
  const slug = eventSlugFrom(input);
  if (!slug) throw new Error('Paste a start.gg event link, e.g. start.gg/tournament/<name>/event/<event>.');
  const client = await startgg();
  const { event, entrants } = await client.eventEntrants(slug);
  const gameId = event?.videogame?.id ? Number(event.videogame.id) : null;
  const list = entrants
    .map((n: any) => n.participants?.[0])
    .filter(Boolean)
    .map((p: any) => ({
      discriminator: participantKey(p),
      gamertag: p.gamerTag || '',
      prefix: p.prefix || '',
      state: p.user?.location?.state || '',
      country: p.user?.location?.country || '',
    }))
    .filter((p: any) => p.discriminator);
  let rows: SeedRow[] = list.map((p: SeedEntrant, i: number) => ({
    seed: i + 1,
    discriminator: p.discriminator,
    gamertag: p.gamertag,
    prefix: p.prefix || '',
    country: p.country || '',
    state: p.state || '',
    rating: null,
    rd: null,
    score: null,
    worldRank: null,
    sets: 0,
  }));
  if (gameId) {
    const canon = await db.get<{ c: number }>(`SELECT canonical_startgg_id c FROM game_aliases WHERE alias_startgg_id = ?`, [gameId]);
    rows = await rankingsService.seed(canon?.c ?? gameId, list);
  }
  return { eventName: event?.name || '', tournamentName: event?.tournament?.name || '', gameId, gameName: event?.videogame?.name || null, rows };
}
