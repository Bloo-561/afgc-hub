// The players list: country filter matches every spelling of a country.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { dist, scratchDir, DAY, now } = require('../helpers');
const { db } = require(dist('db/database'));
const { migrate } = require(dist('db/migrate'));
const players = require(dist('services/player.service'));

test.before(async () => {
  await db.open(path.join(scratchDir('players'), 'players.db'));
  await migrate();
  const t = now() - 5 * DAY;
  await db.exec(`
    INSERT INTO games (startgg_id, name, abbr, status) VALUES (1, 'Guilty Gear: Strive', 'GGST', 'active');
    INSERT INTO tournaments (tournament_id, name, slug, start_at, end_at) VALUES (10, 'Weekly', 'tournament/weekly', ${t}, ${t});
    INSERT INTO events (event_id, tournament_id, name, game_id, num_entrants, start_at) VALUES (100, 10, 'Strive', 1, 5, ${t});
    INSERT INTO players (discriminator, gamertag, country, custom_country) VALUES
      ('uk', 'Brit', 'United Kingdom', NULL), ('en', 'Londoner', 'England', NULL), ('sc', 'Glaswegian', 'Scotland', NULL),
      ('fr', 'Parisian', 'France', NULL), ('moved', 'Mover', 'France', 'Wales');
    INSERT INTO player_results (discriminator, event_id, placement, entrants, date) VALUES
      ('uk', 100, 1, 5, ${t}), ('en', 100, 2, 5, ${t}), ('sc', 100, 3, 5, ${t}), ('fr', 100, 4, 5, ${t}), ('moved', 100, 5, 5, ${t});
  `);
});
test.after(() => db.close());

const tags = async (country) => (await players.listPlayers({ country, sort: 'name' })).rows.map((r) => r.gamertag);

test('country filter matches every spelling, and edited countries win', async () => {
  assert.deepEqual(await tags('United Kingdom'), ['Brit', 'Glaswegian', 'Londoner', 'Mover']);
  assert.deepEqual(await tags('England'), ['Brit', 'Glaswegian', 'Londoner', 'Mover']);
  assert.deepEqual(await tags('France'), ['Parisian']);
  assert.deepEqual(await tags('Atlantis'), []);
});
