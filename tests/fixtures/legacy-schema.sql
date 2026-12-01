-- Tables exactly as the original app (before the overhaul) created them.
-- Used by tests/integration/migrations.test.js to check the upgrade path.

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
  source_url TEXT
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

CREATE TABLE IF NOT EXISTS player_ratings (
  discriminator TEXT NOT NULL,
  game_id INTEGER NOT NULL,
  rating REAL DEFAULT 1500.0,
  rd REAL DEFAULT 350.0,
  volatility REAL DEFAULT 0.06,
  last_updated INTEGER,
  PRIMARY KEY (discriminator, game_id),
  FOREIGN KEY (discriminator) REFERENCES players(discriminator) ON DELETE CASCADE,
  FOREIGN KEY (game_id) REFERENCES games(startgg_id) ON DELETE CASCADE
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

CREATE TABLE IF NOT EXISTS player_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discriminator TEXT NOT NULL,
  gamer_tag TEXT NOT NULL,
  last_seen INTEGER,
  FOREIGN KEY (discriminator) REFERENCES players(discriminator) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS player_socials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discriminator TEXT NOT NULL,
  platform TEXT NOT NULL,
  username TEXT NOT NULL,
  url TEXT,
  FOREIGN KEY (discriminator) REFERENCES players(discriminator) ON DELETE CASCADE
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

CREATE TABLE IF NOT EXISTS player_games (
  discriminator TEXT NOT NULL,
  game_id INTEGER NOT NULL,
  last_played INTEGER,
  PRIMARY KEY (discriminator, game_id),
  FOREIGN KEY (discriminator) REFERENCES players(discriminator) ON DELETE CASCADE,
  FOREIGN KEY (game_id) REFERENCES games(startgg_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS game_details (
  id TEXT PRIMARY KEY,
  set_id TEXT NOT NULL,
  game_number INTEGER NOT NULL,
  winner_id TEXT,
  stage TEXT,
  FOREIGN KEY (set_id) REFERENCES sets(set_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS game_selections (
  game_id TEXT NOT NULL,
  discriminator TEXT NOT NULL,
  character_id INTEGER NOT NULL,
  PRIMARY KEY (game_id, discriminator, character_id),
  FOREIGN KEY (game_id) REFERENCES game_details(id) ON DELETE CASCADE,
  FOREIGN KEY (discriminator) REFERENCES players(discriminator) ON DELETE CASCADE,
  FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS quick_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  category TEXT DEFAULT 'General',
  position INTEGER DEFAULT 0
);

