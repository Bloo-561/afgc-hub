// src/main/services/visibility.ts
//
// SQL conditions that keep blocked games out of every list, count and search.
// Blocked games' data may still be in the database (blocking without
// deleting), so anything shown to the user goes through these.

/** True when the player has at least one result in a game that is not blocked. */
export const playerVisible = (alias = 'p') => `EXISTS (
  SELECT 1 FROM player_results vr JOIN events ve ON ve.event_id = vr.event_id
  LEFT JOIN games vg ON vg.startgg_id = ve.game_id
  WHERE vr.discriminator = ${alias}.discriminator AND COALESCE(vg.status, 'active') <> 'blocked')`;

/**
 * True for custom tournaments, upcoming tournaments with no events yet, and
 * tournaments with at least one event of a game that is not blocked.
 */
export const tournamentVisible = (alias = 't') => `(
  COALESCE(${alias}.is_custom, 0) = 1
  OR (COALESCE(${alias}.start_at, 0) > CAST(strftime('%s', 'now') AS INTEGER)
      AND NOT EXISTS (SELECT 1 FROM events ve WHERE ve.tournament_id = ${alias}.tournament_id))
  OR EXISTS (SELECT 1 FROM events ve LEFT JOIN games vg ON vg.startgg_id = ve.game_id
             WHERE ve.tournament_id = ${alias}.tournament_id AND COALESCE(vg.status, 'active') <> 'blocked'))`;

/** Counts shown on Home and in the sidebar: played sets only, nothing from blocked games. */
export const VISIBLE_COUNTS_SQL = `
  SELECT (SELECT COUNT(*) FROM tournaments t WHERE ${tournamentVisible('t')}) AS tournaments,
         (SELECT COUNT(*) FROM events e LEFT JOIN games g ON g.startgg_id = e.game_id WHERE COALESCE(g.status, 'active') <> 'blocked') AS events,
         (SELECT COUNT(*) FROM players p WHERE ${playerVisible('p')}) AS players,
         (SELECT COUNT(*) FROM sets s JOIN events e ON e.event_id = s.event_id LEFT JOIN games g ON g.startgg_id = e.game_id
           WHERE COALESCE(s.is_dq, 0) = 0 AND COALESCE(g.status, 'active') <> 'blocked') AS sets,
         (SELECT COUNT(*) FROM games WHERE status = 'active') AS games`;
