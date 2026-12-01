// Blocked games never show up: not in lists, counts or search.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { dist, scratchDir, DAY, now } = require('../helpers');
const { db } = require(dist('db/database'));
const { migrate } = require(dist('db/migrate'));
const games = require(dist('services/games.service'));
const players = require(dist('services/player.service'));
const tournaments = require(dist('services/tournament.service'));
const dashboard = require(dist('services/dashboard.service'));

const A = 1; // stays tracked
const B = 2; // gets blocked

test.before(async () => {
  await db.open(path.join(scratchDir('block'), 'block.db'));
  await migrate();
  const t = now() - 10 * DAY;
  await db.exec(`
    INSERT INTO games (startgg_id, name, abbr, status) VALUES (${A}, 'Guilty Gear: Strive', 'GGST', 'active'), (${B}, 'Some Other Game', 'SOG', 'active');
    INSERT INTO tournaments (tournament_id, name, slug, start_at, end_at, finalized) VALUES
      (10, 'Mixed Major', 'tournament/mixed', ${t}, ${t}, 1),
      (11, 'Other Game Only', 'tournament/other-only', ${t}, ${t}, 1);
    INSERT INTO events (event_id, tournament_id, name, game_id, num_entrants, start_at) VALUES
      (100, 10, 'Strive', ${A}, 2, ${t}), (101, 10, 'SOG', ${B}, 2, ${t}), (110, 11, 'SOG', ${B}, 2, ${t});
    INSERT INTO players (discriminator, gamertag) VALUES ('both', 'Both Games'), ('only-b', 'Only Other');
    INSERT INTO player_results (discriminator, event_id, placement, entrants, date) VALUES
      ('both', 100, 1, 2, ${t}), ('both', 101, 1, 2, ${t}), ('only-b', 101, 2, 2, ${t}), ('only-b', 110, 1, 2, ${t}), ('both', 110, 2, 2, ${t});
    INSERT INTO sets (set_id, event_id, game_id, user1_discriminator, user2_discriminator, winner_discriminator) VALUES
      ('s1', 101, ${B}, 'both', 'only-b', 'both'), ('s2', 110, ${B}, 'both', 'only-b', 'only-b');
  `);
});
test.after(() => db.close());

const names = (rows, key) => rows.map((r) => r[key]).sort();

test('everything shows while the game is tracked', async () => {
  assert.deepEqual(names((await tournaments.listTournaments({})).rows, 'name'), ['Mixed Major', 'Other Game Only']);
  assert.equal((await players.listPlayers({})).total, 2);
});

test('blocking moves the game to the block list and removes its data', async () => {
  const r = await games.setGameStatus([B], 'blocked');
  assert.equal(r.deletedEvents, 2);
  assert.deepEqual((await db.all(`SELECT event_id FROM events`)).map((e) => e.event_id), [100]);
  assert.deepEqual((await db.all(`SELECT tournament_id FROM tournaments`)).map((t) => t.tournament_id), [10], 'a tournament left empty goes too');
  assert.deepEqual((await db.all(`SELECT discriminator FROM players`)).map((p) => p.discriminator), ['both']);
  assert.equal((await db.get(`SELECT COUNT(*) n FROM sets`)).n, 0);
  assert.ok(!(await db.get(`SELECT 1 FROM games WHERE startgg_id = ${B}`)), 'no game row is kept');
  assert.deepEqual(await db.get(`SELECT name FROM blocklist WHERE kind = 'game' AND startgg_id = ${B}`), { name: 'Some Other Game' });

  const list = await tournaments.listTournaments({});
  assert.deepEqual(names(list.rows, 'name'), ['Mixed Major']);
  assert.deepEqual(list.rows[0].games, ['GGST']);
  assert.deepEqual(await dashboard.search('Only Other'), []);
  const { counts } = await dashboard.overview();
  assert.deepEqual([counts.tournaments, counts.events, counts.players, counts.sets], [1, 1, 1, 0]);

  // The Games page still lists it, on the block list.
  const row = (await games.listGames()).find((g) => g.gameId === B);
  assert.equal(row.status, 'blocked');
  assert.equal((await games.gameDetail(B)).status, 'blocked');
});

test('unblocking takes it off the list and gives it a game row again', async () => {
  await games.setGameStatus([B], 'active');
  assert.ok(!(await db.get(`SELECT 1 FROM blocklist WHERE startgg_id = ${B}`)));
  assert.deepEqual(await db.get(`SELECT name, status FROM games WHERE startgg_id = ${B}`), { name: 'Some Other Game', status: 'active' });
});

test('a new game can be blocked before anything is imported', async () => {
  await games.decideNewGame(77, 'Battle Craze', 'block');
  assert.ok(!(await db.get(`SELECT 1 FROM games WHERE startgg_id = 77`)));
  assert.ok(await db.get(`SELECT 1 FROM blocklist WHERE kind = 'game' AND startgg_id = 77`));
  await games.decideNewGame(77, 'Battle Craze', 'track');
  assert.equal((await db.get(`SELECT status FROM games WHERE startgg_id = 77`)).status, 'active');
});

test('blocking a tournament removes it and keeps it out', async () => {
  const r = await games.blockTournament(10, 'Mixed Major');
  assert.equal(r.ok, true);
  assert.ok(!(await db.get(`SELECT 1 FROM tournaments WHERE tournament_id = 10`)));
  assert.deepEqual((await games.blockedTournaments()).map((t) => t.id), [10]);
  await games.unblockTournament(10);
  assert.deepEqual(await games.blockedTournaments(), []);
});
