// Upgrading a database made by the original app, and creating a new one.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { dist, scratchDir, DAY, now } = require('../helpers');
const { db } = require(dist('db/database'));
const { migrate, getUserVersion } = require(dist('db/migrate'));
const { LATEST_VERSION } = require(dist('db/schema'));
const { setBackupDir, listBackups } = require(dist('db/backup'));

const dir = scratchDir('migrate');
setBackupDir(path.join(dir, 'backups'));

async function seedLegacy() {
  await db.exec(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'legacy-schema.sql'), 'utf8'));
  const t = now() - 60 * DAY;
  await db.exec(`
    INSERT INTO games (startgg_id, name, status) VALUES
      (1, 'Guilty Gear: Strive', 'active'),
      (4, 'Under Night In-Birth II Sys:Celes', NULL),
      (40991, 'x', 'active');

    INSERT INTO tournaments (tournament_id, name, slug, start_at, end_at, country_code, is_online, url, is_custom) VALUES
      (100, 'Weekly 1', 'tournament/weekly-1', ${t}, ${t + DAY}, 'US', 0, 'https://www.start.gg/tournament/tournament/weekly-1', 0),
      (101, 'Netplay Night', 'netplay-night', ${t}, ${t}, NULL, 1, NULL, 0),
      (9000, 'Home Locals', 'custom_9000', ${t}, ${t}, 'FR', 0, NULL, 1);

    INSERT INTO events (event_id, tournament_id, name, game_id, num_entrants, start_at, url, is_custom) VALUES
      (1000, 100, 'UNI2 Singles', 40991, 3, ${t}, 'https://www.start.gg/tournament/tournament/weekly-1/event/uni2-singles', 0),
      (1001, 100, 'Strive Singles', 1, 3, ${t}, 'https://www.start.gg/tournament/tournament/weekly-1/event/strive-singles', 0),
      (1002, 101, 'Main Bracket', 40991, 2, ${t}, NULL, 0),
      (9001, 9000, 'Strive', 1, 3, ${t}, NULL, 1);

    INSERT INTO players (discriminator, gamertag, country) VALUES ('a', 'Alpha', 'US'), ('b', 'Bravo', 'France'), ('c', 'Charlie', NULL);

    INSERT INTO player_results (discriminator, event_id, placement, entrants, date) VALUES
      ('a', 1000, 1, 3, ${t}), ('a', 1000, 1, 3, ${t}), ('b', 1000, 2, 3, ${t}),
      ('a', 9001, 1, 3, ${t}), ('b', 9001, 2, 3, ${t});

    INSERT INTO sets (set_id, event_id, game_id, user1_discriminator, user2_discriminator, winner_discriminator, score) VALUES
      ('preview_1000_0_0', 1000, 40991, 'a', 'b', 'a', NULL),
      ('s1', 1000, 40991, 'a', 'b', 'a', 'Alpha 2 - Bravo 0'),
      ('s2', 1000, 40991, 'a', 'c', 'a', 'DQ'),
      ('s3', 1001, 1, 'b', 'c', 'b', 'Bravo 0 - Charlie -1'),
      ('s4', 9001, 1, 'a', 'b', 'a', 'Alpha 3 - Bravo 1');

    INSERT INTO circuits (id, name) VALUES (1, 'Test Tour');
    INSERT INTO circuit_tournaments (circuit_id, event_id, tier_name) VALUES (1, 9001, 'Local'), (1, 1001, 'Local');
    INSERT INTO quick_links (name, url) VALUES ('start.gg', 'https://start.gg');
  `);
}

test('upgrades a database made by the original app', async () => {
  await db.open(path.join(dir, 'legacy.db'));
  await seedLegacy();
  assert.equal(await getUserVersion(), 0);

  const report = await migrate();
  assert.ok(report, 'a report is returned');
  assert.equal(report.from, 0);
  assert.equal(report.to, LATEST_VERSION);
  assert.equal(await getUserVersion(), LATEST_VERSION);
  assert.ok(report.backupFile && fs.existsSync(report.backupFile), 'backed up before upgrading');
  assert.equal(listBackups().length, 1);

  // Sets: fake preview sets gone, DQs flagged, game scores stored.
  const sets = await db.all(`SELECT set_id, is_dq, p1_score, p2_score, game_id, event_id FROM sets ORDER BY set_id`);
  assert.ok(!sets.some((s) => s.set_id.startsWith('preview')));
  const byId = Object.fromEntries(sets.map((s) => [s.set_id, s]));
  assert.deepEqual([byId.s1.is_dq, byId.s1.p1_score, byId.s1.p2_score], [0, 2, 0]);
  assert.equal(byId.s2.is_dq, 1);
  assert.equal(byId.s3.is_dq, 1);

  // One result per player per event.
  assert.equal((await db.get(`SELECT COUNT(*) n FROM player_results WHERE discriminator = 'a' AND event_id = 1000`)).n, 1);

  // Working start.gg links.
  const t100 = await db.get(`SELECT slug, url, region FROM tournaments WHERE tournament_id = 100`);
  assert.equal(t100.slug, 'tournament/weekly-1');
  assert.equal(t100.url, 'https://www.start.gg/tournament/weekly-1/details');
  assert.equal(t100.region, 'North America');
  assert.equal((await db.get(`SELECT slug FROM tournaments WHERE tournament_id = 101`)).slug, 'tournament/netplay-night');
  const e1001 = await db.get(`SELECT slug, url FROM events WHERE event_id = 1001`);
  assert.equal(e1001.slug, 'tournament/weekly-1/event/strive-singles');
  assert.equal(e1001.url, 'https://www.start.gg/tournament/weekly-1/event/strive-singles');

  // Events of online tournaments are online.
  assert.equal((await db.get(`SELECT is_online FROM events WHERE event_id = 1002`)).is_online, 1);

  // Custom tournaments/events moved to negative IDs, with everything that points at them.
  const custom = await db.get(`SELECT tournament_id FROM tournaments WHERE name = 'Home Locals'`);
  assert.ok(custom.tournament_id < 0);
  const customEvent = await db.get(`SELECT event_id, tournament_id FROM events WHERE name = 'Strive' AND is_custom = 1`);
  assert.ok(customEvent.event_id < 0);
  assert.equal(customEvent.tournament_id, custom.tournament_id);
  assert.equal(byId.s4.event_id, customEvent.event_id);
  assert.equal((await db.get(`SELECT COUNT(*) n FROM player_results WHERE event_id = ?`, [customEvent.event_id])).n, 2);
  assert.equal((await db.get(`SELECT COUNT(*) n FROM circuit_tournaments WHERE event_id = ?`, [customEvent.event_id])).n, 1);
  assert.deepEqual(await db.all(`PRAGMA foreign_key_check`), []);

  // The placeholder "x" game is no longer a game; its UNI2 event found its real game.
  assert.equal((await db.get(`SELECT status FROM games WHERE startgg_id = 40991`)).status, 'placeholder');
  assert.equal((await db.get(`SELECT game_id FROM events WHERE event_id = 1000`)).game_id, 4);
  assert.equal(byId.s1.game_id, 4);
  assert.equal((await db.get(`SELECT game_id FROM events WHERE event_id = 1002`)).game_id, 40991, 'unknown names stay put');

  // Games got their short names and a status.
  const games = Object.fromEntries((await db.all(`SELECT startgg_id, abbr, status FROM games`)).map((g) => [g.startgg_id, g]));
  assert.equal(games[1].abbr, 'GGST');
  assert.equal(games[4].abbr, 'UNI2');
  assert.equal(games[4].status, 'active');

  // Old tables cleaned up, new ones in place.
  const tables = (await db.all(`SELECT name FROM sqlite_master WHERE type = 'table'`)).map((r) => r.name);
  assert.ok(!tables.includes('quick_links'));
  assert.ok(tables.includes('config') && tables.includes('regions'));
  const ratingCols = (await db.all(`PRAGMA table_info(player_ratings)`)).map((c) => c.name);
  assert.ok(ratingCols.includes('history') && ratingCols.includes('prev_rank'));
  assert.equal((await db.get(`SELECT COUNT(*) n FROM regions`)).n, 7);

  // Running again changes nothing.
  assert.equal(await migrate(), null);
  await db.close();
});

test('creates a new database from scratch', async () => {
  await db.open(path.join(dir, 'fresh.db'));
  const report = await migrate();
  assert.equal(report.from, 0);
  assert.equal(report.backupFile, null, 'nothing to back up');
  assert.equal(await getUserVersion(), LATEST_VERSION);
  for (const table of ['games', 'tournaments', 'events', 'players', 'player_results', 'sets', 'player_ratings', 'circuits', 'config']) {
    assert.ok(await db.get(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [table]), table);
  }
  await db.close();
});
