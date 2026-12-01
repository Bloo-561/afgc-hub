// src/main/ipc/legacy.ts
//
// The old channel names still used by the Circuits and Top 8 screens.
// They are thin adapters over the new services; nothing here talks to
// start.gg and nothing overwrites start.gg data with typed-in values
// (edits become manual overrides instead).
import { ipcMain, shell } from 'electron';
import { db } from '../db/database';
import { invalidateRankingCache } from '../rating/rankings.service';

export function registerLegacyHandlers() {
  // ── players ──
  ipcMain.handle('player:search', async (_e, query: string) => {
    const like = `%${String(query || '').trim()}%`;
    return db.all(
      `SELECT p.discriminator, COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, p.discriminator) AS gamertag,
              COALESCE(NULLIF(p.custom_prefix, ''), p.prefix, '') AS prefix,
              COALESCE(NULLIF(p.custom_country, ''), p.country, '') AS country,
              (SELECT MAX(date) FROM player_results pr WHERE pr.discriminator = p.discriminator) AS last
       FROM players p
       WHERE p.gamertag LIKE ? OR p.custom_gamertag LIKE ? OR p.prefix LIKE ? OR p.discriminator LIKE ?
       ORDER BY (LOWER(COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag)) = LOWER(?)) DESC, last DESC
       LIMIT 50`,
      [like, like, like, like, String(query || '').trim()]
    );
  });

  ipcMain.handle('player:get', async (_e, discriminator: string) => {
    return db.get(
      `SELECT p.*, COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, p.discriminator) AS gamertag,
              COALESCE(NULLIF(p.custom_prefix, ''), p.prefix, '') AS prefix,
              COALESCE(NULLIF(p.custom_country, ''), p.country, '') AS country,
              COALESCE(NULLIF(p.custom_twitter, ''), p.twitter, '') AS twitter
       FROM players p WHERE p.discriminator = ?`,
      [discriminator]
    );
  });

  ipcMain.handle('player:createCustom', async (_e, data: { discriminator: string; gamertag: string }) => {
    const exists = await db.get(`SELECT 1 FROM players WHERE discriminator = ?`, [data.discriminator]);
    if (exists) return { success: false };
    await db.run(`INSERT INTO players (discriminator, gamertag, last_synced) VALUES (?, ?, ?)`, [
      data.discriminator,
      data.gamertag,
      Math.floor(Date.now() / 1000),
    ]);
    return { success: true };
  });

  // Edits from the circuit export screen become overrides.
  ipcMain.handle('player:update', async (_e, discriminator: string, data: Record<string, unknown>) => {
    const map: Record<string, string> = {
      prefix: 'custom_prefix',
      custom_prefix: 'custom_prefix',
      gamertag: 'custom_gamertag',
      custom_gamertag: 'custom_gamertag',
      country: 'custom_country',
      custom_country: 'custom_country',
      twitter: 'custom_twitter',
      custom_twitter: 'custom_twitter',
      pronouns: 'custom_pronouns',
      custom_pronouns: 'custom_pronouns',
    };
    const cols = new Map<string, unknown>();
    for (const [k, v] of Object.entries(data || {})) if (map[k]) cols.set(map[k], v);
    if (!cols.size) return null;
    const sets = [...cols.keys()].map((c) => `${c} = ?`).join(', ');
    const vals = [...cols.values()].map((v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim()));
    await db.run(`UPDATE players SET ${sets} WHERE discriminator = ?`, [...vals, discriminator]);
    invalidateRankingCache();
    return db.get(`SELECT * FROM players WHERE discriminator = ?`, [discriminator]);
  });

  ipcMain.handle('player:saveCharacter', async (_e, discriminator: string, gameId: number, characterName: string) => {
    const ch = await db.get<{ id: number }>(`SELECT id FROM characters WHERE game_id = ? AND name = ? LIMIT 1`, [gameId, characterName]);
    await db.tx(async () => {
      await db.run(`DELETE FROM player_characters WHERE discriminator = ? AND game_id = ?`, [discriminator, gameId]);
      if (ch) await db.run(`INSERT INTO player_characters (discriminator, game_id, character_id) VALUES (?, ?, ?)`, [discriminator, gameId, ch.id]);
    });
    return { success: !!ch };
  });

  ipcMain.handle('player:getCharacter', async (_e, discriminator: string, gameId: number) => {
    const r = await db.get<{ name: string }>(
      `SELECT c.name FROM player_characters pc JOIN characters c ON c.id = pc.character_id WHERE pc.discriminator = ? AND pc.game_id = ?`,
      [discriminator, gameId]
    );
    return r?.name || null;
  });

  // ── tournaments ──
  ipcMain.handle('tournament:getAll', async (_e, params?: { search?: string; limit?: number }) => {
    const args: unknown[] = [];
    let where = '';
    if (params?.search) {
      where = 'WHERE t.name LIKE ?';
      args.push(`%${params.search}%`);
    }
    args.push(params?.limit || 100000);
    return db.all(
      `SELECT t.*, (SELECT COUNT(*) FROM events e LEFT JOIN games g ON g.startgg_id = e.game_id
                     WHERE (e.tournament_id = t.tournament_id OR e.tournament_id IN (SELECT k.tournament_id FROM tournaments k WHERE k.parent_id = t.tournament_id))
                       AND COALESCE(g.status, 'active') <> 'blocked') AS event_count
       FROM tournaments t ${where ? `${where} AND` : 'WHERE'} (t.parent_id IS NULL OR NOT EXISTS (SELECT 1 FROM tournaments p WHERE p.tournament_id = t.parent_id))
       ORDER BY t.start_at DESC LIMIT ?`,
      args as any
    );
  });

  ipcMain.handle('tournament:get', async (_e, id: number) => {
    const t = await db.get(`SELECT * FROM tournaments WHERE tournament_id = ?`, [id]);
    if (!t) return null;
    const events = await db.all(
      `SELECT e.*, g.name AS game_name FROM events e LEFT JOIN games g ON g.startgg_id = e.game_id
       WHERE (e.tournament_id = ? OR e.tournament_id IN (SELECT tournament_id FROM tournaments WHERE parent_id = ?))
         AND COALESCE(g.status, 'active') <> 'blocked'
       ORDER BY CASE WHEN e.tournament_id = ? THEN 0 ELSE 1 END, COALESCE(e.num_entrants, 0) DESC`,
      [id, id, id]
    );
    return { ...t, events, event_count: events.length };
  });

  const activeGames = () =>
    db.all(
      `SELECT g.*, (SELECT COUNT(*) FROM events e WHERE e.game_id = g.startgg_id) AS event_count
       FROM games g WHERE g.status = 'active' ORDER BY g.name COLLATE NOCASE`
    );
  ipcMain.handle('tournament:getActiveGames', activeGames);
  ipcMain.handle('tournament:getGames', activeGames);

  ipcMain.handle('tournament:getCustomEventPlayers', async (_e, eventId: number) => {
    return db.all(
      `SELECT pr.discriminator, COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, pr.discriminator) AS gamertag,
              COALESCE(NULLIF(p.custom_prefix, ''), p.prefix, '') AS prefix,
              COALESCE(NULLIF(p.custom_country, ''), p.country, '') AS country, pr.placement
       FROM player_results pr LEFT JOIN players p ON p.discriminator = pr.discriminator
       WHERE pr.event_id = ? ORDER BY pr.placement, pr.discriminator`,
      [eventId]
    );
  });

  ipcMain.handle(
    'tournament:updateCustomEventStandings',
    async (_e, params: { eventId: number; players: Array<{ discriminator: string; gamertag: string; placement: number }> }) => {
      const { eventId, players } = params;
      const ev = await db.get<{ is_custom: number; start_at: number }>(`SELECT is_custom, start_at FROM events WHERE event_id = ?`, [eventId]);
      if (!ev) return { success: false, message: 'Event not found' };
      if (!ev.is_custom) return { success: false, message: 'Only custom events can be edited here' };
      if (!players?.length) return { success: false, message: 'At least one player is required' };
      await db.tx(async () => {
        await db.run(`DELETE FROM player_results WHERE event_id = ?`, [eventId]);
        for (const p of players) {
          await db.run(`INSERT OR IGNORE INTO players (discriminator, gamertag, last_synced) VALUES (?, ?, ?)`, [
            p.discriminator,
            p.gamertag,
            Math.floor(Date.now() / 1000),
          ]);
          await db.run(`INSERT OR REPLACE INTO player_results (discriminator, event_id, placement, entrants, date) VALUES (?, ?, ?, ?, ?)`, [
            p.discriminator,
            eventId,
            p.placement,
            players.length,
            ev.start_at || Math.floor(Date.now() / 1000),
          ]);
        }
        // A placeholder that now has standings counts as played.
        await db.run(`UPDATE events SET num_entrants = ?, standings_imported = 1 WHERE event_id = ?`, [players.length, eventId]);
      });
      return { success: true, message: `Standings updated (${players.length} players)` };
    }
  );

  // ── misc ──
  ipcMain.handle('utils:openExternal', async (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url.replace('tournament/tournament/', 'tournament/'));
    return { success: true };
  });
}
