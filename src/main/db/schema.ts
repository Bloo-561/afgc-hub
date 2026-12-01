// src/main/db/schema.ts
//
// The single source of truth for the database structure.
// Each migration runs once, in order, and bumps PRAGMA user_version.
// A full backup is taken automatically before any migration runs.
import { Database } from './database';
import { inferGame, isPlaceholderGameName, KnownGame } from '../services/game-inference';

export interface MigrationContext {
  db: Database;
  log: (line: string) => void;
}

export interface Migration {
  version: number;
  name: string;
  up: (ctx: MigrationContext) => Promise<void>;
}

async function columns(db: Database, table: string): Promise<string[]> {
  const rows = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  return rows.map((r) => r.name);
}

async function tableExists(db: Database, table: string): Promise<boolean> {
  return !!(await db.get(`SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?`, [table]));
}

async function ensureColumn(db: Database, table: string, column: string, definition: string) {
  const cols = await columns(db, table);
  if (!cols.includes(column)) {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

const SCORE_RE = /^(.*)\s(-?\d+)\s-\s(.*)\s(-?\d+)$/;

/** Parses start.gg display scores like "Socky 3 - Fitizen 0". */
export function parseDisplayScore(score: string | null | undefined): { dq: boolean; a: number | null; b: number | null } {
  const s = (score || '').trim();
  if (!s) return { dq: false, a: null, b: null };
  if (s.toUpperCase() === 'DQ') return { dq: true, a: null, b: null };
  const m = SCORE_RE.exec(s);
  if (!m) return { dq: false, a: null, b: null };
  const a = parseInt(m[2], 10);
  const b = parseInt(m[4], 10);
  if (a < 0 || b < 0) return { dq: true, a: null, b: null };
  return { dq: false, a, b };
}

export const CANONICAL_REGIONS = ['Africa', 'Asia', 'Europe', 'Middle East', 'North America', 'Oceania', 'South America'];

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'Baseline schema',
    async up({ db }) {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS games (
          startgg_id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          abbr TEXT,
          display_order INTEGER DEFAULT 0,
          status TEXT DEFAULT 'active',
          logo_url TEXT
        );
        CREATE TABLE IF NOT EXISTS characters (
          id INTEGER PRIMARY KEY,
          game_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          image_url TEXT,
          full_image_path TEXT,
          FOREIGN KEY (game_id) REFERENCES games(startgg_id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS tournaments (
          tournament_id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT UNIQUE,
          start_at INTEGER,
          end_at INTEGER,
          city TEXT,
          country_code TEXT,
          state TEXT,
          timezone TEXT,
          is_online INTEGER DEFAULT 0,
          num_attendees INTEGER,
          url TEXT,
          display_order INTEGER DEFAULT 0,
          finalized INTEGER DEFAULT 0,
          is_custom INTEGER DEFAULT 0,
          source_url TEXT,
          region TEXT,
          region_override TEXT
        );
        CREATE TABLE IF NOT EXISTS events (
          event_id INTEGER PRIMARY KEY,
          tournament_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          game_id INTEGER,
          num_entrants INTEGER,
          start_at INTEGER,
          is_online INTEGER DEFAULT 0,
          competition_tier TEXT,
          state TEXT,
          images TEXT,
          url TEXT,
          standings_imported INTEGER DEFAULT 0,
          is_custom INTEGER DEFAULT 0,
          FOREIGN KEY (tournament_id) REFERENCES tournaments(tournament_id) ON DELETE CASCADE,
          FOREIGN KEY (game_id) REFERENCES games(startgg_id) ON DELETE SET NULL
        );
        CREATE TABLE IF NOT EXISTS players (
          discriminator TEXT PRIMARY KEY,
          gamertag TEXT,
          prefix TEXT,
          country TEXT,
          games TEXT,
          twitter TEXT,
          bluesky TEXT,
          url TEXT,
          custom_gamertag TEXT,
          custom_prefix TEXT,
          custom_country TEXT,
          custom_pronouns TEXT,
          custom_twitter TEXT,
          custom_bluesky TEXT,
          pronouns TEXT,
          field_history TEXT,
          last_synced INTEGER
        );
        CREATE TABLE IF NOT EXISTS player_results (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          discriminator TEXT NOT NULL,
          event_id INTEGER NOT NULL,
          placement INTEGER NOT NULL,
          entrants INTEGER DEFAULT 0,
          date INTEGER,
          elo_gain INTEGER DEFAULT 0,
          entrant_id INTEGER,
          FOREIGN KEY (discriminator) REFERENCES players(discriminator) ON DELETE CASCADE,
          FOREIGN KEY (event_id) REFERENCES events(event_id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS sets (
          set_id TEXT PRIMARY KEY,
          event_id INTEGER NOT NULL,
          game_id INTEGER,
          user1_discriminator TEXT NOT NULL,
          user2_discriminator TEXT NOT NULL,
          winner_discriminator TEXT NOT NULL,
          round TEXT,
          score TEXT,
          full_round_text TEXT,
          phase_name TEXT,
          phase_group TEXT,
          FOREIGN KEY (event_id) REFERENCES events(event_id) ON DELETE CASCADE,
          FOREIGN KEY (game_id) REFERENCES games(startgg_id) ON DELETE SET NULL,
          FOREIGN KEY (user1_discriminator) REFERENCES players(discriminator) ON DELETE CASCADE,
          FOREIGN KEY (user2_discriminator) REFERENCES players(discriminator) ON DELETE CASCADE,
          FOREIGN KEY (winner_discriminator) REFERENCES players(discriminator) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS circuits (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          start_date INTEGER,
          end_date INTEGER,
          has_points INTEGER DEFAULT 0,
          display_order INTEGER DEFAULT 0,
          archived INTEGER DEFAULT 0,
          exclude_auto_qualified_from_points INTEGER DEFAULT 0,
          pin_auto_qualified_to_top INTEGER DEFAULT 1,
          qualification_limit INTEGER DEFAULT 8
        );
        CREATE TABLE IF NOT EXISTS circuit_tournaments (
          circuit_id INTEGER NOT NULL,
          event_id INTEGER NOT NULL,
          tier_name TEXT,
          display_order INTEGER DEFAULT 0,
          region TEXT,
          PRIMARY KEY (circuit_id, event_id),
          FOREIGN KEY (circuit_id) REFERENCES circuits(id) ON DELETE CASCADE,
          FOREIGN KEY (event_id) REFERENCES events(event_id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS circuit_points_config (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          circuit_id INTEGER NOT NULL,
          tier_name TEXT NOT NULL,
          tier_group TEXT,
          best_limit INTEGER DEFAULT 1,
          placement TEXT NOT NULL,
          points INTEGER DEFAULT 0,
          tier_order INTEGER DEFAULT 0,
          placement_order INTEGER DEFAULT 0,
          auto_qualify INTEGER DEFAULT 0,
          FOREIGN KEY (circuit_id) REFERENCES circuits(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS circuit_auto_qualify (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          circuit_id INTEGER NOT NULL,
          tier_group TEXT NOT NULL,
          max_placement INTEGER NOT NULL,
          cascade_to_placement INTEGER,
          FOREIGN KEY (circuit_id) REFERENCES circuits(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS circuit_region_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          circuit_id INTEGER NOT NULL,
          region_name TEXT NOT NULL,
          max_events INTEGER NOT NULL,
          tier_group TEXT NOT NULL,
          FOREIGN KEY (circuit_id) REFERENCES circuits(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS circuit_games (
          circuit_id INTEGER NOT NULL,
          game_id INTEGER NOT NULL,
          display_order INTEGER DEFAULT 0,
          PRIMARY KEY (circuit_id, game_id),
          FOREIGN KEY (circuit_id) REFERENCES circuits(id) ON DELETE CASCADE,
          FOREIGN KEY (game_id) REFERENCES games(startgg_id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS game_aliases (
          alias_startgg_id INTEGER PRIMARY KEY,
          canonical_startgg_id INTEGER NOT NULL,
          FOREIGN KEY (canonical_startgg_id) REFERENCES games(startgg_id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS player_characters (
          discriminator TEXT NOT NULL,
          game_id INTEGER NOT NULL,
          character_id INTEGER NOT NULL,
          PRIMARY KEY (discriminator, game_id, character_id),
          FOREIGN KEY (discriminator) REFERENCES players(discriminator) ON DELETE CASCADE,
          FOREIGN KEY (game_id) REFERENCES games(startgg_id) ON DELETE CASCADE,
          FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS regions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          created_at INTEGER DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS config (
          key TEXT PRIMARY KEY,
          value TEXT
        );
      `);
      // Older databases were created by several different code paths; make
      // sure every column the app relies on exists.
      const ensure: Array<[string, string, string]> = [
        ['games', 'status', "TEXT DEFAULT 'active'"],
        ['games', 'logo_url', 'TEXT'],
        ['tournaments', 'is_custom', 'INTEGER DEFAULT 0'],
        ['tournaments', 'source_url', 'TEXT'],
        ['tournaments', 'region', 'TEXT'],
        ['tournaments', 'region_override', 'TEXT'],
        ['events', 'is_custom', 'INTEGER DEFAULT 0'],
        ['players', 'custom_gamertag', 'TEXT'],
        ['circuits', 'qualification_limit', 'INTEGER DEFAULT 8'],
        ['circuit_points_config', 'auto_qualify', 'INTEGER DEFAULT 0'],
        ['circuit_auto_qualify', 'cascade_to_placement', 'INTEGER'],
      ];
      for (const [t, c, d] of ensure) await ensureColumn(db, t, c, d);
    },
  },
  {
    version: 2,
    name: 'Clean up sets: drop unplayed preview sets, flag DQs, store game scores',
    async up({ db, log }) {
      await ensureColumn(db, 'sets', 'is_dq', 'INTEGER DEFAULT 0');
      await ensureColumn(db, 'sets', 'p1_score', 'INTEGER');
      await ensureColumn(db, 'sets', 'p2_score', 'INTEGER');
      await db.tx(async () => {
        const preview = await db.run(`DELETE FROM sets WHERE set_id LIKE 'preview%'`);
        log(`Removed ${preview.changes} unplayed "preview" sets that had a fake winner`);
        const rows = await db.all<{ set_id: string; score: string }>(`SELECT set_id, score FROM sets`);
        const updates: Array<[string, number, number | null, number | null]> = [];
        let dq = 0;
        for (const r of rows) {
          const parsed = parseDisplayScore(r.score);
          if (parsed.dq) dq++;
          if (parsed.dq || parsed.a !== null) updates.push([r.set_id, parsed.dq ? 1 : 0, parsed.a, parsed.b]);
        }
        await db.exec(`CREATE TEMP TABLE set_scores (set_id TEXT PRIMARY KEY, is_dq INTEGER, a INTEGER, b INTEGER)`);
        await db.insertMany('set_scores', ['set_id', 'is_dq', 'a', 'b'], updates);
        await db.exec(`
          UPDATE sets SET is_dq = s.is_dq, p1_score = s.a, p2_score = s.b
          FROM set_scores s WHERE s.set_id = sets.set_id;
          DROP TABLE set_scores;
        `);
        log(`Flagged ${dq} DQ sets (they no longer count as wins in rankings)`);
      });
    },
  },
  {
    version: 3,
    name: 'One result per player per event',
    async up({ db, log }) {
      await db.tx(async () => {
        const r = await db.run(`
          DELETE FROM player_results
          WHERE id NOT IN (SELECT MAX(id) FROM player_results GROUP BY discriminator, event_id)
        `);
        if (r.changes) log(`Removed ${r.changes} duplicate standings rows`);
        await db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ux_player_results_player_event ON player_results(discriminator, event_id)`);
      });
    },
  },
  {
    version: 4,
    name: 'Event slugs, working start.gg links and online flags',
    async up({ db, log }) {
      await ensureColumn(db, 'events', 'slug', 'TEXT');
      await ensureColumn(db, 'tournaments', 'addr_state', 'TEXT');
      await db.tx(async () => {
        // start.gg slugs already include "tournament/", which the old code
        // prefixed again — producing broken links. Rebuild them all.
        await db.run(`
          UPDATE tournaments SET slug = 'tournament/' || slug
          WHERE COALESCE(is_custom, 0) = 0 AND slug IS NOT NULL AND slug <> '' AND slug NOT LIKE 'tournament/%' AND slug NOT LIKE 'custom_%'`);
        const fixedT = await db.run(`
          UPDATE tournaments SET url = 'https://www.start.gg/' || slug || '/details'
          WHERE COALESCE(is_custom, 0) = 0 AND slug LIKE 'tournament/%'`);
        const events = await db.all<{ event_id: number; url: string | null }>(`SELECT event_id, url FROM events WHERE COALESCE(is_custom, 0) = 0`);
        const rows: Array<[string, string, number]> = [];
        for (const e of events) {
          const m = /(tournament\/[^/?#]+\/event\/[^/?#]+)\/?(?:[?#].*)?$/.exec(e.url || '');
          if (m) rows.push([m[1], `https://www.start.gg/${m[1]}`, e.event_id]);
        }
        await db.batch(`UPDATE events SET slug = ?, url = ? WHERE event_id = ?`, rows);
        log(`Repaired start.gg links for ${fixedT.changes} tournaments and ${rows.length} events`);
        const online = await db.run(`
          UPDATE events SET is_online = 1
          WHERE COALESCE(is_online, 0) = 0
            AND tournament_id IN (SELECT tournament_id FROM tournaments WHERE is_online = 1)
        `);
        log(`Marked ${online.changes} events from online tournaments as online`);
      });
    },
  },
  {
    version: 5,
    name: 'Give custom tournaments/events their own ID space',
    async up({ db, log }) {
      // Custom events used to get "max id + 1", which collides with real
      // start.gg IDs. Custom rows now live at negative IDs.
      await db.withoutForeignKeys(async () => {
        await db.tx(async () => {
          const ts = await db.all<{ tournament_id: number }>(
            `SELECT tournament_id FROM tournaments WHERE is_custom = 1 AND tournament_id > 0 ORDER BY tournament_id`
          );
          let next = Math.min(0, (await db.get<{ m: number }>(`SELECT MIN(tournament_id) m FROM tournaments`))?.m ?? 0) - 1;
          for (const t of ts) {
            const newId = next--;
            await db.run(`UPDATE tournaments SET tournament_id = ? WHERE tournament_id = ?`, [newId, t.tournament_id]);
            await db.run(`UPDATE events SET tournament_id = ? WHERE tournament_id = ?`, [newId, t.tournament_id]);
          }
          const es = await db.all<{ event_id: number }>(
            `SELECT event_id FROM events WHERE is_custom = 1 AND event_id > 0 ORDER BY event_id`
          );
          let nextE = Math.min(0, (await db.get<{ m: number }>(`SELECT MIN(event_id) m FROM events`))?.m ?? 0) - 1;
          for (const e of es) {
            const newId = nextE--;
            for (const [table, col] of [
              ['events', 'event_id'],
              ['player_results', 'event_id'],
              ['sets', 'event_id'],
              ['circuit_tournaments', 'event_id'],
            ]) {
              await db.run(`UPDATE ${table} SET ${col} = ? WHERE ${col} = ?`, [newId, e.event_id]);
            }
          }
          if (ts.length || es.length) log(`Moved ${ts.length} custom tournaments and ${es.length} custom events to safe IDs`);
          const fk = await db.all(`PRAGMA foreign_key_check`);
          if (fk.length) throw new Error(`Foreign key check failed after ID move (${fk.length} problems)`);
        });
      });
    },
  },
  {
    version: 6,
    name: 'Game statuses, placeholder games and event game repair',
    async up({ db, log }) {
      await db.tx(async () => {
        await db.run(`UPDATE games SET status = 'active' WHERE status IS NULL OR status = ''`);
        const games = await db.all<KnownGame>(`
          SELECT g.startgg_id, g.name, g.status, COUNT(e.event_id) AS event_count
          FROM games g LEFT JOIN events e ON e.game_id = g.startgg_id
          GROUP BY g.startgg_id
        `);
        const placeholders = games.filter((g) => isPlaceholderGameName(g.name));
        for (const p of placeholders) {
          await db.run(`UPDATE games SET status = 'placeholder' WHERE startgg_id = ?`, [p.startgg_id]);
          log(`"${p.name}" is a start.gg placeholder, not a real game, so its events are now matched to games by their names`);
        }
        const ids = placeholders.map((p) => p.startgg_id);
        if (!ids.length) return;
        const events = await db.all<{ event_id: number; name: string; tname: string }>(
          `SELECT e.event_id, e.name, t.name AS tname FROM events e JOIN tournaments t USING (tournament_id)
           WHERE e.game_id IN (${ids.map(() => '?').join(',')})`,
          ids
        );
        let fixed = 0;
        const perGame = new Map<string, number>();
        for (const e of events) {
          const g = inferGame(e.name, '', games);
          if (!g) continue;
          await db.run(`UPDATE events SET game_id = ? WHERE event_id = ?`, [g.startgg_id, e.event_id]);
          await db.run(`UPDATE sets SET game_id = ? WHERE event_id = ?`, [g.startgg_id, e.event_id]);
          perGame.set(g.name, (perGame.get(g.name) || 0) + 1);
          fixed++;
        }
        if (fixed) {
          const sorted = [...perGame.entries()].sort((a, b) => b[1] - a[1]);
          const detail = sorted.slice(0, 4).map(([n, c]) => `${n.split(':')[0]} ${c}`).join(', ');
          const more = sorted.length > 4 ? ` and ${sorted.length - 4} more games` : '';
          log(`Moved ${fixed} of ${events.length} events from placeholder games to their real games (${detail}${more})`);
        }
      });
    },
  },
  {
    version: 7,
    name: 'New ratings storage',
    async up({ db, log }) {
      await db.exec(`
        DROP TABLE IF EXISTS rating_matches;
        DROP TABLE IF EXISTS ranking_snapshots;
        DROP TABLE IF EXISTS player_ratings;
        CREATE TABLE player_ratings (
          discriminator TEXT NOT NULL,
          game_id INTEGER NOT NULL,
          rating REAL NOT NULL,
          rd REAL NOT NULL,
          volatility REAL DEFAULT 0,
          last_updated INTEGER,
          matches_played INTEGER DEFAULT 0,
          wins INTEGER DEFAULT 0,
          losses INTEGER DEFAULT 0,
          events_played INTEGER DEFAULT 0,
          first_event_at INTEGER,
          last_event_at INTEGER,
          sets_last_year INTEGER DEFAULT 0,
          events_last_year INTEGER DEFAULT 0,
          xregion_sets INTEGER DEFAULT 0,
          best_placement INTEGER,
          top8_count INTEGER DEFAULT 0,
          -- country inferred from where the player competes (when start.gg has none)
          home_country TEXT,
          -- world rank roughly one month ago, for the trend arrow
          prev_rank INTEGER,
          -- monthly history: JSON [[unix, rating, rd, rank|null], ...]
          history TEXT,
          PRIMARY KEY (discriminator, game_id),
          FOREIGN KEY (discriminator) REFERENCES players(discriminator) ON DELETE CASCADE,
          FOREIGN KEY (game_id) REFERENCES games(startgg_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_player_ratings_game ON player_ratings(game_id);
      `);
      await db.run(`DELETE FROM config WHERE key = 'ratings.version'`);
      log('Ratings will be rebuilt with the new world-ranking model');
    },
  },
  {
    version: 8,
    name: 'Remove leftover and unused tables',
    async up({ db, log }) {
      const drop = ['players_backup', 'game_details', 'game_selections', 'player_socials', 'player_aliases', 'player_games', 'quick_links'];
      const dropped: string[] = [];
      for (const t of drop) {
        if (await tableExists(db, t)) {
          await db.exec(`DROP TABLE ${t}`);
          dropped.push(t);
        }
      }
      if (dropped.length) log(`Dropped unused tables: ${dropped.join(', ')} (still inside the pre-upgrade backup)`);
    },
  },
  {
    version: 9,
    name: 'Regions and indexes',
    async up({ db }) {
      for (const name of CANONICAL_REGIONS) {
        await db.run(`INSERT OR IGNORE INTO regions (name, created_at) VALUES (?, ?)`, [name, Math.floor(Date.now() / 1000)]);
      }
      await db.exec(`
        CREATE INDEX IF NOT EXISTS idx_events_tournament_id ON events(tournament_id);
        CREATE INDEX IF NOT EXISTS idx_events_game_id ON events(game_id);
        CREATE INDEX IF NOT EXISTS idx_events_start ON events(start_at);
        CREATE INDEX IF NOT EXISTS idx_tournaments_start ON tournaments(start_at);
        CREATE INDEX IF NOT EXISTS idx_player_results_event_id ON player_results(event_id);
        CREATE INDEX IF NOT EXISTS idx_player_results_discriminator ON player_results(discriminator);
        CREATE INDEX IF NOT EXISTS idx_sets_event_id ON sets(event_id);
        CREATE INDEX IF NOT EXISTS idx_sets_game_id ON sets(game_id);
        CREATE INDEX IF NOT EXISTS idx_sets_user1 ON sets(user1_discriminator);
        CREATE INDEX IF NOT EXISTS idx_sets_user2 ON sets(user2_discriminator);
        CREATE INDEX IF NOT EXISTS idx_sets_winner ON sets(winner_discriminator);
        CREATE INDEX IF NOT EXISTS idx_characters_game_id ON characters(game_id);
        CREATE INDEX IF NOT EXISTS idx_circuit_tournaments_event ON circuit_tournaments(event_id);
        CREATE INDEX IF NOT EXISTS idx_players_gamertag ON players(gamertag COLLATE NOCASE);
      `);
    },
  },
];

MIGRATIONS.push({
  version: 10,
  name: 'Tournament regions and player tag freshness',
  async up({ db, log }) {
    await ensureColumn(db, 'players', 'tag_seen_at', 'INTEGER');
    const { regionForCountry } = await import('../services/countries');
    await db.tx(async () => {
      const rows = await db.all<{ tournament_id: number; country_code: string | null }>(
        `SELECT tournament_id, country_code FROM tournaments WHERE (region IS NULL OR region = '') AND COALESCE(country_code, '') <> ''`
      );
      const updates = rows
        .map((r) => [regionForCountry(r.country_code), r.tournament_id] as [string | null, number])
        .filter((r) => r[0]);
      await db.batch(`UPDATE tournaments SET region = ? WHERE tournament_id = ?`, updates);
      if (updates.length) log(`Assigned regions to ${updates.length} tournaments from their country`);
      // Remember when each player's tag was last seen so older imports never
      // overwrite a newer tag/prefix.
      await db.run(`
        UPDATE players SET tag_seen_at = (
          SELECT MAX(COALESCE(NULLIF(e.start_at, 0), 0)) FROM player_results pr JOIN events e ON e.event_id = pr.event_id
          WHERE pr.discriminator = players.discriminator)
        WHERE tag_seen_at IS NULL`);
    });
  },
});

// Short names used on chips, tabs and exports (only filled in when empty).
export const GAME_ABBREVIATIONS: Array<[RegExp, string]> = [
  [/guilty gear\W*strive/i, 'GGST'],
  [/versus\W*rising/i, 'GBVSR'],
  [/^granblue fantasy\W*versus$/i, 'GBVS'],
  [/in-birth ii/i, 'UNI2'],
  [/late\[cl-r\]/i, 'UNICLR'],
  [/late\[st\]/i, 'UNIST'],
  [/central fiction/i, 'BBCF'],
  [/cross tag/i, 'BBTag'],
  [/type lumina/i, 'MBTL'],
  [/actress again/i, 'MBAACC'],
  [/fighterz/i, 'DBFZ'],
  [/fighting climax/i, 'DFCI'],
  [/ultimax/i, 'P4AU'],
  [/^persona 4 arena$/i, 'P4A'],
  [/skullgirls/i, 'SG2E'],
  [/xrd/i, 'Xrd'],
  [/accent core (\+r|plus r)/i, '+R'],
  [/accent core$/i, 'XX AC'],
  [/dnf duel/i, 'DNF'],
  [/hunter x hunter/i, 'HxH'],
  [/tokon/i, 'Tokon'],
  [/avatar legends/i, 'Avatar'],
  [/bleach/i, 'Bleach'],
  [/idol showdown/i, 'Idol SD'],
  [/all-star battle/i, 'ASBR'],
  [/heritage for the future/i, 'HFTF'],
  [/arcana heart/i, 'AH3'],
  [/eternal fighter zero/i, 'EFZ'],
  [/akatsuki/i, 'Akatsuki'],
  [/hisoutensoku/i, 'Soku'],
  [/hyouibana/i, 'AoCF'],
  [/immaterial/i, 'IaMP'],
  [/maxi\s*boost/i, 'MBON'],
  [/umamusume/i, 'Umamusume'],
  [/sailor moon/i, 'SMS'],
  [/kill la kill/i, 'KLK'],
  [/million arthur/i, 'MAAB'],
  [/nitroplus/i, 'NBHID'],
  [/chaos code/i, 'Chaos Code'],
  [/unlimited codes/i, 'FUC'],
  [/yatagarasu/i, 'Yatagarasu'],
  [/phantom breaker/i, 'PB Omnia'],
  [/kamen rider/i, 'Kamen Rider'],
  [/blade strangers/i, 'Blade Strangers'],
  [/asuka 120/i, 'Asuka 120%'],
  [/^catherine/i, 'Catherine'],
  [/^e'?s laf/i, "E's Laf"],
  [/sailor moon s\b/i, 'SMS'],
  [/skullgirls/i, 'SG2E'],
];

MIGRATIONS.push({
  version: 11,
  name: 'Short game names',
  async up({ db }) {
    const games = await db.all<{ startgg_id: number; name: string }>(`SELECT startgg_id, name FROM games WHERE COALESCE(abbr, '') = ''`);
    for (const g of games) {
      const hit = GAME_ABBREVIATIONS.find(([re]) => re.test(g.name));
      if (hit) await db.run(`UPDATE games SET abbr = ? WHERE startgg_id = ?`, [hit[1], g.startgg_id]);
    }
  },
});

MIGRATIONS.push({
  version: 12,
  name: 'Hashtags for posts',
  async up({ db }) {
    await ensureColumn(db, 'tournaments', 'hashtag', 'TEXT');
    await ensureColumn(db, 'circuits', 'hashtag', 'TEXT');
    await ensureColumn(db, 'circuits', 'qualify_note', 'TEXT');
  },
});

MIGRATIONS.push({
  version: 13,
  name: 'More short game names',
  async up({ db }) {
    const games = await db.all<{ startgg_id: number; name: string }>(`SELECT startgg_id, name FROM games WHERE COALESCE(abbr, '') = ''`);
    for (const g of games) {
      const hit = GAME_ABBREVIATIONS.find(([re]) => re.test(g.name));
      if (hit) await db.run(`UPDATE games SET abbr = ? WHERE startgg_id = ?`, [hit[1], g.startgg_id]);
    }
  },
});

MIGRATIONS.push({
  version: 14,
  name: 'Regional point leaders qualify',
  async up({ db }) {
    await ensureColumn(db, 'circuits', 'regional_leaders', 'INTEGER DEFAULT 0');
    // The GBVS World Tour sends the top non-qualified player of each region.
    await db.run(`UPDATE circuits SET regional_leaders = 1 WHERE name LIKE '%Granblue%World Tour%'`);
  },
});

MIGRATIONS.push({
  version: 15,
  name: 'Tour regions for players, AWT top 10, Marvel Tokon qualifiers',
  async up({ db, log }) {
    // A tour region set on a player wins over their country for leaderboards.
    await ensureColumn(db, 'players', 'custom_region', 'TEXT');
    // BlueSkyGuyBSG represents Haiti but competes in North America.
    await db.run(`UPDATE players SET custom_region = 'North America' WHERE discriminator = 'e7b43f00' AND COALESCE(custom_region, '') = ''`);

    // Graphics (Affinity v2): file name prefix and how many cells each block has.
    await ensureColumn(db, 'circuits', 'graphics_prefix', 'TEXT');
    await ensureColumn(db, 'circuits', 'graphic_slots', 'INTEGER');
    await ensureColumn(db, 'circuits', 'graphic_aq_slots', 'INTEGER');
    await db.run(`UPDATE circuits SET graphics_prefix = COALESCE(graphics_prefix, 'GBVS WT'), graphic_slots = COALESCE(graphic_slots, 16), graphic_aq_slots = COALESCE(graphic_aq_slots, 9) WHERE name LIKE '%Granblue%World Tour%'`);
    await db.run(`UPDATE circuits SET graphics_prefix = COALESCE(graphics_prefix, 'AWT GGST'), graphic_slots = COALESCE(graphic_slots, 30) WHERE name LIKE 'Arc World Tour%' AND name NOT LIKE '%Tokon%'`);

    // Arc World Tour: the top 10 on points qualify (alongside the Platinum winners).
    await db.run(`UPDATE circuits SET qualification_limit = 10 WHERE name LIKE 'Arc World Tour%' AND name NOT LIKE '%Tokon%'`);

    // Marvel Tokon finals: 8 qualifiers from 4 tournaments.
    const tokon = await db.get<{ startgg_id: number }>(`SELECT startgg_id FROM games WHERE name LIKE 'Marvel T%kon%' ORDER BY startgg_id DESC LIMIT 1`);
    const exists = await db.get<{ id: number }>(`SELECT id FROM circuits WHERE name LIKE '%Tokon%'`);
    if (tokon && !exists) {
      const awt = await db.get<{ start_date: number | null; end_date: number | null; display_order: number | null }>(
        `SELECT start_date, end_date, display_order FROM circuits WHERE name LIKE 'Arc World Tour%' LIMIT 1`
      );
      const r = await db.run(
        `INSERT INTO circuits (name, start_date, end_date, has_points, display_order, archived, qualification_limit, graphics_prefix, graphic_aq_slots)
         VALUES (?, ?, ?, 0, ?, 0, 0, 'AWT Tokon', 8)`,
        ['Arc World Tour 2026/2027 - Marvel Tokon', awt?.start_date ?? null, awt?.end_date ?? null, (awt?.display_order ?? 0) + 1]
      );
      const id = r.lastID;
      await db.run(`INSERT INTO circuit_games (circuit_id, game_id) VALUES (?, ?)`, [id, tokon.startgg_id]);
      const tiers: Array<[string, number]> = [['Top 2 qualifier', 2], ['Winner qualifier', 1]];
      let order = 0;
      for (const [tier, slots] of tiers) {
        const places = ['1st', '2nd'].slice(0, slots);
        let po = 0;
        for (const placement of places) {
          await db.run(
            `INSERT INTO circuit_points_config (circuit_id, tier_name, tier_group, best_limit, placement, points, tier_order, placement_order, auto_qualify)
             VALUES (?, ?, ?, 1, ?, 0, ?, ?, 1)`,
            [id, tier, tier, placement, order, po++]
          );
        }
        await db.run(
          `INSERT INTO circuit_auto_qualify (circuit_id, tier_group, max_placement, cascade_to_placement) VALUES (?, ?, ?, ?)`,
          [id, tier, slots, slots]
        );
        order++;
      }
      // Tokon events already in the app: EVO France (top 2) and Battle Coliseum (winner).
      const add = async (tournamentLike: string, tier: string, region: string) => {
        const ev = await db.get<{ event_id: number }>(
          `SELECT e.event_id FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
           WHERE e.game_id = ? AND t.name LIKE ? ORDER BY e.num_entrants DESC LIMIT 1`,
          [tokon.startgg_id, tournamentLike]
        );
        if (ev) await db.run(`INSERT OR IGNORE INTO circuit_tournaments (circuit_id, event_id, tier_name, region) VALUES (?, ?, ?, ?)`, [id, ev.event_id, tier, region]);
      };
      await add('EVO FRANCE%', 'Top 2 qualifier', 'Europe');
      await add('Battle Coliseum%', 'Winner qualifier', 'South America');
      await add('EVO Singapore%', 'Top 2 qualifier', 'Asia');
      await add('Frosty Faustings%', 'Top 2 qualifier', 'North America');
      log('Created the Arc World Tour - Marvel Tokon qualifier circuit');
    }
  },
});

MIGRATIONS.push({
  version: 16,
  name: 'Character teams, Tokon last chance qualifier slot',
  async up({ db }) {
    // Up to 4 characters per player per game, in order (first = main). Marvel Tokon is a team game.
    await db.run(`CREATE TABLE IF NOT EXISTS player_teams (
      discriminator TEXT NOT NULL,
      game_id INTEGER NOT NULL,
      characters TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (discriminator, game_id)
    )`);
    // Text and event for qualifier slots that no tour event fills.
    await ensureColumn(db, 'circuits', 'graphic_pad_label', 'TEXT');
    await ensureColumn(db, 'circuits', 'graphic_pad_event', 'TEXT');
    await db.run(`UPDATE circuits SET graphic_pad_label = 'Last Chance Qualifier', graphic_pad_event = 'Arc World Tour Finals' WHERE name LIKE '%Tokon%' AND COALESCE(graphic_pad_label, '') = ''`);
  },
});

MIGRATIONS.push({
  version: 17,
  name: 'Circuit logos, direct qualification for the Pro-Bending Circuit, Tokon pass-down',
  async up({ db, log }) {
    // A logo per circuit (Assets\pro tour logos), used on the Circuits page and in graphics.
    await ensureColumn(db, 'circuits', 'logo_file', 'TEXT');

    // Arc World Tour (Tokon): a spot passes down to 3rd place; past that it goes to the LCQ.
    await db.run(
      `UPDATE circuit_auto_qualify SET cascade_to_placement = 3
       WHERE COALESCE(cascade_to_placement, 0) < 3 AND circuit_id IN (SELECT id FROM circuits WHERE name LIKE '%Tokon%')`
    );

    // Pro-Bending Circuit (Avatar Legends): 7 qualifier events with 1 spot each, passed down with
    // no placement limit, plus 1 spot from the LCQ at CEO 2027. No points.
    const pb = await db.all<{ id: number }>(`SELECT id FROM circuits WHERE name LIKE '%Pro%Bending%'`);
    for (const { id } of pb) {
      const hasQualifier = await db.get(`SELECT 1 FROM circuit_auto_qualify WHERE circuit_id = ?`, [id]);
      if (!hasQualifier) {
        const order = (await db.get<{ o: number | null }>(`SELECT MAX(tier_order) AS o FROM circuit_points_config WHERE circuit_id = ?`, [id]))?.o ?? -1;
        await db.run(
          `INSERT INTO circuit_points_config (circuit_id, tier_name, tier_group, best_limit, placement, points, tier_order, placement_order, auto_qualify)
           VALUES (?, 'Qualifier', 'Qualifier', 1, '1st', 0, ?, 0, 1)`,
          [id, order + 1]
        );
        await db.run(`INSERT INTO circuit_auto_qualify (circuit_id, tier_group, max_placement, cascade_to_placement) VALUES (?, 'Qualifier', 1, 999)`, [id]);
        await db.run(`UPDATE circuit_tournaments SET tier_name = 'Qualifier' WHERE circuit_id = ? AND COALESCE(tier_name, '') = ''`, [id]);
      }
      const hasPointTiers = await db.get(`SELECT 1 FROM circuit_points_config WHERE circuit_id = ? AND points > 0`, [id]);
      if (!hasPointTiers) await db.run(`UPDATE circuits SET has_points = 0, qualification_limit = 0 WHERE id = ?`, [id]);
      await db.run(
        `UPDATE circuits SET graphic_aq_slots = COALESCE(graphic_aq_slots, 8),
           graphic_pad_label = COALESCE(NULLIF(graphic_pad_label, ''), 'Last Chance Qualifier'),
           graphic_pad_event = COALESCE(NULLIF(graphic_pad_event, ''), 'CEO 2027')
         WHERE id = ?`,
        [id]
      );
      log('Set up the Pro-Bending Circuit for direct qualification');
    }
  },
});

MIGRATIONS.push({
  version: 18,
  name: 'Block list: blocked games (and their data) leave the database',
  async up({ db, log }) {
    // Blocked games and tournaments are just an ID and a name on the block list now.
    await db.run(`CREATE TABLE IF NOT EXISTS blocklist (
      kind TEXT NOT NULL,
      startgg_id INTEGER NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      blocked_at INTEGER,
      PRIMARY KEY (kind, startgg_id)
    )`);
    const now = Math.floor(Date.now() / 1000);
    await db.run(
      `INSERT OR IGNORE INTO blocklist (kind, startgg_id, name, blocked_at)
       SELECT 'game', startgg_id, COALESCE(name, ''), ? FROM games WHERE status = 'blocked'`,
      [now]
    );
    const blocked = `SELECT startgg_id FROM games WHERE status = 'blocked'`;
    // Tournaments that only had events of blocked games go too.
    const emptied = await db.all<{ tournament_id: number }>(
      `SELECT DISTINCT tournament_id FROM events WHERE game_id IN (${blocked})`
    );
    const events = (await db.run(`DELETE FROM events WHERE game_id IN (${blocked})`)).changes;
    let tournaments = 0;
    for (const { tournament_id } of emptied) {
      tournaments += (
        await db.run(
          `DELETE FROM tournaments WHERE tournament_id = ? AND COALESCE(is_custom, 0) = 0
           AND NOT EXISTS (SELECT 1 FROM events e WHERE e.tournament_id = tournaments.tournament_id)`,
          [tournament_id]
        )
      ).changes;
    }
    await db.run(`DELETE FROM player_ratings WHERE game_id IN (${blocked})`).catch(() => undefined);
    await db.run(`DELETE FROM circuit_games WHERE game_id IN (${blocked})`);
    await db.run(`DELETE FROM game_aliases WHERE alias_startgg_id IN (${blocked}) OR canonical_startgg_id IN (${blocked})`);
    await db.run(`DELETE FROM characters WHERE game_id IN (${blocked})`);
    const games = (await db.run(`DELETE FROM games WHERE status = 'blocked'`)).changes;
    // Players who only played blocked games (and have nothing you edited by hand).
    const players = (
      await db.run(`
        DELETE FROM players
        WHERE discriminator NOT LIKE 'custom_%'
          AND COALESCE(custom_gamertag, '') = '' AND COALESCE(custom_prefix, '') = '' AND COALESCE(custom_country, '') = ''
          AND COALESCE(custom_twitter, '') = '' AND COALESCE(custom_pronouns, '') = '' AND COALESCE(custom_bluesky, '') = ''
          AND NOT EXISTS (SELECT 1 FROM player_results pr WHERE pr.discriminator = players.discriminator)
          AND NOT EXISTS (SELECT 1 FROM sets s WHERE s.user1_discriminator = players.discriminator)
          AND NOT EXISTS (SELECT 1 FROM sets s WHERE s.user2_discriminator = players.discriminator)
          AND NOT EXISTS (SELECT 1 FROM player_characters pc WHERE pc.discriminator = players.discriminator)`)
    ).changes;
    log(`Moved ${games} blocked games to the block list; removed ${events} of their events, ${tournaments} tournaments and ${players} players`);
  },
});

MIGRATIONS.push({
  version: 19,
  name: 'Side tournaments linked to their main tournament',
  async up({ db, log }) {
    // A separate start.gg tournament for a major's side events points at the major.
    await ensureColumn(db, 'tournaments', 'parent_id', 'INTEGER');
    // Set when you unlink one by hand, so it isn't linked again automatically.
    await ensureColumn(db, 'tournaments', 'parent_unlinked', 'INTEGER DEFAULT 0');
    await db.run(`CREATE INDEX IF NOT EXISTS idx_tournaments_parent ON tournaments(parent_id)`);
    const { autoLinkSideTournament } = await import('../services/side-tournaments');
    const rows = await db.all<{ tournament_id: number }>(`SELECT tournament_id FROM tournaments WHERE COALESCE(is_custom, 0) = 0`);
    let linked = 0;
    for (const r of rows) if (await autoLinkSideTournament(r.tournament_id)) linked++;
    if (linked) log(`Linked ${linked} side tournament${linked === 1 ? '' : 's'} to their main tournament`);
  },
});

MIGRATIONS.push({
  version: 20,
  name: 'Liquipedia tiers for events',
  async up({ db }) {
    // Liquipedia's page for the event (fighters wiki), its tier (1–3…) and type (Weekly, Monthly, Qualifier, Showmatch).
    await ensureColumn(db, 'events', 'lp_page', 'TEXT');
    await ensureColumn(db, 'events', 'lp_tier', 'TEXT');
    await ensureColumn(db, 'events', 'lp_tier_type', 'TEXT');
    // 'auto' = set by the Liquipedia sync; 'manual' = you set it (the sync leaves it alone).
    await ensureColumn(db, 'events', 'lp_source', 'TEXT');
    // Liquipedia's tournaments as last fetched (one row per page), for matching and later features.
    await db.exec(`
      CREATE TABLE IF NOT EXISTS lp_tournaments (
        pagename TEXT PRIMARY KEY,
        name TEXT,
        shortname TEXT,
        game TEXT,
        type TEXT,
        organizers TEXT,
        startdate TEXT,
        enddate TEXT,
        participants INTEGER,
        tier TEXT,
        tier_type TEXT,
        seriespage TEXT,
        status TEXT,
        startgg_slug TEXT,
        fetched_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_lp_tournaments_start ON lp_tournaments(startdate);
    `);
  },
});

MIGRATIONS.push({
  version: 21,
  name: 'Event tiers from bracket strength',
  async up({ db }) {
    // Worked out after each ratings rebuild (UltRank-style): entrants without DQs, points for the ranked
    // players who came (rankings as of the event's month), the score, the tier (SP … D), and a note when
    // it and Liquipedia's tier are far apart.
    await ensureColumn(db, 'events', 'tts_entrants', 'INTEGER');
    await ensureColumn(db, 'events', 'tts_points', 'INTEGER');
    await ensureColumn(db, 'events', 'tts_ranked', 'INTEGER');
    await ensureColumn(db, 'events', 'tts_score', 'INTEGER');
    await ensureColumn(db, 'events', 'tts_tier', 'TEXT');
    await ensureColumn(db, 'events', 'tts_flag', 'TEXT');
  },
});

MIGRATIONS.push({
  version: 22,
  name: 'Qualifying placements for the world rankings',
  async up({ db }) {
    // When the player last placed well enough at a tiered event to be on the world list.
    await ensureColumn(db, 'player_ratings', 'qualified_at', 'INTEGER');
  },
});

MIGRATIONS.push({
  version: 23,
  name: 'Tier and type set by hand per event',
  async up({ db }) {
    // NULL = automatic (bracket strength / Liquipedia). Type '' = a normal event.
    await ensureColumn(db, 'events', 'tier_override', 'TEXT');
    await ensureColumn(db, 'events', 'type_override', 'TEXT');
  },
});

MIGRATIONS.push({
  version: 24,
  name: 'Remove brackets that never ran',
  async up({ db }) {
    // Empty events start.gg still has as "not started" on tournaments that are over, where
    // another event of the same tournament did finish (so the data is fresh): unused
    // redemption / 0-2 brackets. Imports skip these from now on.
    await db.run(`
      DELETE FROM events WHERE event_id IN (
        SELECT e.event_id FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
        WHERE e.state = 'CREATED' AND COALESCE(e.is_custom, 0) = 0
          AND COALESCE(t.end_at, t.start_at, 0) < CAST(strftime('%s', 'now') AS INTEGER) - 86400
          AND NOT EXISTS (SELECT 1 FROM sets s WHERE s.event_id = e.event_id)
          AND NOT EXISTS (SELECT 1 FROM player_results pr WHERE pr.event_id = e.event_id)
          AND EXISTS (SELECT 1 FROM events o WHERE o.tournament_id = e.tournament_id AND o.event_id <> e.event_id AND o.state = 'COMPLETED'))`);
  },
});


MIGRATIONS.push({
  version: 25,
  name: 'Regions only on tours that use them',
  async up({ db }) {
    // Region filters, region rules and regional leaders only on tours you mark as using
    // regions: on for tours that already have region rules or regional leaders (GBVS World Tour).
    await ensureColumn(db, 'circuits', 'uses_regions', 'INTEGER DEFAULT 0');
    await db.run(
      `UPDATE circuits SET uses_regions = 1
       WHERE COALESCE(regional_leaders, 0) > 0
          OR id IN (SELECT DISTINCT circuit_id FROM circuit_region_rules)`
    );
  },
});

MIGRATIONS.push({
  version: 26,
  name: 'Pro Bending Circuit placeholder qualifiers',
  async up({ db }) {
    // The Pro Bending Circuit's qualifiers whose registration pages aren't up yet, as
    // placeholders (no standings) so they show as open spots. Skipped if the circuit isn't
    // there or a qualifier of that name is already on it. Combo Breaker and Battle Arena
    // Melbourne are TBD: their dates are guesses to correct when announced.
    const circuit = await db.get<{ id: number }>(`SELECT id FROM circuits WHERE name LIKE '%pro%bending%' ORDER BY id LIMIT 1`);
    const game = await db.get<{ id: number }>(`SELECT startgg_id AS id FROM games WHERE name LIKE 'Avatar Legends%' ORDER BY startgg_id LIMIT 1`);
    if (!circuit || !game) return;
    const list: Array<[string, number, number, string, string, string, string]> = [
      ['Holiday Matsuri 2026', 1797606000, 1797807600, '', 'FL', 'US', 'America/New_York'],
      ['EVO Brazil 2027', 1806073200, 1806274800, 'São Paulo', 'SP', 'BR', 'America/Sao_Paulo'],
      ['PAX East 2027', 1808406000, 1808694000, '', 'MA', 'US', 'America/New_York'],
      ['Combo Breaker 2027', 1811516400, 1811718000, '', 'IL', 'US', 'America/Chicago'],
      ['Battle Arena Melbourne 2027', 1812726000, 1812927600, 'Melbourne', 'VIC', 'AU', 'Australia/Melbourne'],
    ];
    const tier = (await db.get<{ t: string }>(`SELECT tier_name AS t FROM circuit_tournaments WHERE circuit_id = ? AND tier_name IS NOT NULL ORDER BY rowid LIMIT 1`, [circuit.id]))?.t || 'Qualifier';
    for (const [name, start, end, city, state, cc, tz] of list) {
      const series = name.replace(/\s+\d{4}$/, '');
      const have = await db.get(
        `SELECT 1 FROM circuit_tournaments ct JOIN events e ON e.event_id = ct.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
         WHERE ct.circuit_id = ? AND LOWER(t.name) LIKE ?`,
        [circuit.id, `%${series.toLowerCase()}%`]
      );
      if (have) continue;
      const minT = (await db.get<{ m: number | null }>(`SELECT MIN(tournament_id) AS m FROM tournaments`))?.m ?? 0;
      const minE = (await db.get<{ m: number | null }>(`SELECT MIN(event_id) AS m FROM events`))?.m ?? 0;
      const tid = Math.min(0, minT) - 1;
      const eid = Math.min(0, minE) - 1;
      await db.run(
        `INSERT INTO tournaments (tournament_id, name, slug, start_at, end_at, city, state, country_code, timezone, is_online, num_attendees, url, is_custom)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, '', 1)`,
        [tid, name, `custom_pb_${Math.abs(tid)}`, start, end, city || null, state, cc, tz]
      );
      await db.run(
        `INSERT INTO events (event_id, tournament_id, name, game_id, num_entrants, start_at, is_online, standings_imported, is_custom)
         VALUES (?, ?, 'Avatar Legends: The Fighting Game', ?, 0, ?, 0, 0, 1)`,
        [eid, tid, game.id, start]
      );
      await db.run(`INSERT INTO circuit_tournaments (circuit_id, event_id, tier_name) VALUES (?, ?, ?)`, [circuit.id, eid, tier]);
    }
  },
});

// 27: a direct-qualifying place no longer needs a token point. GBVS World Tour stored "5★ 1st = 1 point"
// only because the points editor refused 0; the winner's prize is the Finals spot.
MIGRATIONS.push({
  version: 27,
  name: 'Direct-qualifying places need no token point',
  async up({ db }) {
    await db.run(
      `UPDATE circuit_points_config SET points = 0
       WHERE points = 1 AND EXISTS (
         SELECT 1 FROM circuit_auto_qualify q
         WHERE q.circuit_id = circuit_points_config.circuit_id AND q.tier_group = circuit_points_config.tier_name
           AND circuit_points_config.placement_order < q.max_placement)`
    );
  },
});

// 28: tiebreaks and declined spots (from the Arc World Tour rulebook).
//   circuits.tiebreak           '' = ties stay ties; 'tiers' = fewest counted results, then best placement
//                               at the top tier, the next tier, and so on
//   circuits.transfer_deadline  until this date a declined or unusable direct spot passes down as the tier says,
//                               and one nobody in range can take joins the points spots (tours with points)
//                               or the Last Chance Qualifier; a spot earned after it and declined → LCQ
//   circuit_waivers             players who declined their Finals spot on a tour
MIGRATIONS.push({
  version: 28,
  name: 'Tour tiebreaks and declined spots',
  async up({ db }) {
    const cols = (await db.all<{ name: string }>(`PRAGMA table_info(circuits)`)).map((c) => c.name);
    if (!cols.includes('tiebreak')) await db.run(`ALTER TABLE circuits ADD COLUMN tiebreak TEXT`);
    if (!cols.includes('transfer_deadline')) await db.run(`ALTER TABLE circuits ADD COLUMN transfer_deadline INTEGER`);
    await db.run(`CREATE TABLE IF NOT EXISTS circuit_waivers (circuit_id INTEGER NOT NULL, discriminator TEXT NOT NULL, waived_at INTEGER, PRIMARY KEY (circuit_id, discriminator))`);
    // Arc World Tour 2026/2027 (both games): transfers until Feb 16, 2027 (end of that day, UTC); the points tour breaks ties.
    await db.run(`UPDATE circuits SET transfer_deadline = 1802822399 WHERE name LIKE 'Arc World Tour 2026%' AND transfer_deadline IS NULL`);
    await db.run(`UPDATE circuits SET tiebreak = 'tiers' WHERE name LIKE 'Arc World Tour 2026%' AND COALESCE(has_points, 0) = 1 AND COALESCE(tiebreak, '') = ''`);
  },
});

// Last, after every MIGRATIONS.push above (it used to sit before 25, which then never ran).
export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
