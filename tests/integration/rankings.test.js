// End to end: sets in the database → world rankings.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { dist, scratchDir, DAY, now } = require('../helpers');
const { db } = require(dist('db/database'));
const { migrate } = require(dist('db/migrate'));
const { rankingsService } = require(dist('rating/rankings.service'));

const GAME = 1;
let setNo = 0;

async function addSets(eventId, winner, loser, n, extra = {}) {
  const rows = Array.from({ length: n }, () => [
    `s${++setNo}`, eventId, GAME, winner, loser, winner, extra.dq ? 1 : 0, extra.dq ? null : 2, extra.dq ? null : 1,
  ]);
  await db.insertMany(
    'sets',
    ['set_id', 'event_id', 'game_id', 'user1_discriminator', 'user2_discriminator', 'winner_discriminator', 'is_dq', 'p1_score', 'p2_score'],
    rows
  );
}

test.before(async () => {
  await db.open(path.join(scratchDir('rank'), 'rank.db'));
  await migrate();
  const t = now() - 20 * DAY;
  await db.exec(`
    INSERT INTO games (startgg_id, name, abbr, status) VALUES (${GAME}, 'Guilty Gear: Strive', 'GGST', 'active');
    INSERT INTO tournaments (tournament_id, name, slug, start_at, end_at, country_code) VALUES
      (10, 'Spring Major', 'tournament/spring-major', ${t}, ${t + DAY}, 'JP');
    INSERT INTO events (event_id, tournament_id, name, game_id, num_entrants, start_at) VALUES (20, 10, 'Strive', ${GAME}, 64, ${t});
    INSERT INTO players (discriminator, gamertag, country) VALUES
      ('a', 'Ace', 'JP'), ('b', 'Bishop', 'US'), ('c', 'Crow', 'FR'), ('d', 'Dash', NULL), ('n', 'Newcomer', 'JP');
    INSERT INTO player_results (discriminator, event_id, placement, entrants, date) VALUES
      ('a', 20, 1, 64, ${t}), ('b', 20, 2, 64, ${t}), ('c', 20, 3, 64, ${t}), ('d', 20, 4, 64, ${t}), ('n', 20, 33, 64, ${t});
  `);
  await addSets(20, 'a', 'b', 8);
  await addSets(20, 'b', 'a', 2);
  await addSets(20, 'b', 'c', 8);
  await addSets(20, 'c', 'b', 2);
  await addSets(20, 'c', 'd', 8);
  await addSets(20, 'd', 'c', 2);
  // Disqualifications are not wins: these must not lift Dash.
  await addSets(20, 'd', 'a', 20, { dq: true });
  // One lucky set is not enough to be ranked.
  await addSets(20, 'n', 'd', 1);
});
test.after(() => db.close());

test('ranks players by results, ignoring DQs', async () => {
  const res = await rankingsService.recomputeGame(GAME);
  assert.equal(res.players, 5);
  assert.equal(res.sets, 31, 'the 20 DQ sets are left out');

  const page = await rankingsService.list({ gameId: GAME, minSets: 5 });
  assert.deepEqual(page.rows.map((r) => r.gamertag), ['Ace', 'Bishop', 'Crow', 'Dash']);
  assert.deepEqual(page.rows.map((r) => r.worldRank), [1, 2, 3, 4]);
  const dash = page.rows.find((r) => r.gamertag === 'Dash');
  assert.equal(dash.wins, 2);
  assert.equal(dash.losses, 9);
  assert.equal(page.rows[0].bestPlacement, 1);
});

test('filters never change world ranks', async () => {
  const page = await rankingsService.list({ gameId: GAME, minSets: 5, region: 'Europe' });
  assert.equal(page.rows.length, 1);
  assert.equal(page.rows[0].gamertag, 'Crow');
  assert.equal(page.rows[0].worldRank, 3);
  assert.equal(page.rows[0].regionRank, 1);
});

test('players without a country get one from where they compete', async () => {
  const page = await rankingsService.list({ gameId: GAME, minSets: 5 });
  const dash = page.rows.find((r) => r.gamertag === 'Dash');
  assert.equal(dash.homeCountry, 'JP');
  assert.equal(dash.region, 'Asia');
  assert.equal(dash.regionInferred, true);
});

test('unranked players can be shown on request', async () => {
  const page = await rankingsService.list({ gameId: GAME, minSets: 5, includeUnranked: true });
  const newcomer = page.rows.find((r) => r.gamertag === 'Newcomer');
  assert.ok(newcomer);
  assert.equal(newcomer.worldRank, null);
  assert.equal(newcomer.eligible, false);
});

test('seeds an entrant list by rating', async () => {
  const seeded = await rankingsService.seed(GAME, [
    { discriminator: 'd', gamertag: 'Dash' },
    { discriminator: 'zz', gamertag: 'Unknown Player' },
    { discriminator: 'a', gamertag: 'Ace' },
    { discriminator: 'c', gamertag: 'Crow' },
  ]);
  assert.deepEqual(seeded.map((s) => s.gamertag), ['Ace', 'Crow', 'Dash', 'Unknown Player']);
});
