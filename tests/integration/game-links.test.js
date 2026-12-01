// Suggested links between listings of the same game or series.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { dist, scratchDir } = require('../helpers');
const { db } = require(dist('db/database'));
const { migrate } = require(dist('db/migrate'));
const games = require(dist('services/games.service'));

test('suggests same-series listings and keeps different games apart', async () => {
  await db.open(path.join(scratchDir('links'), 'links.db'));
  await migrate();
  await db.exec(`
    INSERT INTO games (startgg_id, name, status) VALUES
      (32, 'Skullgirls: 2nd Encore', 'active'), (10420, 'Skullgirls', 'active'),
      (50203, 'Under Night In-Birth II Sys:Celes', 'active'), (33870, 'Under Night In-Birth Exe:Late[cl-r]', 'active'),
      (22107, 'Granblue Fantasy: Versus', 'active'), (48548, 'Granblue Fantasy Versus: Rising', 'active'),
      (75362, 'Hunter x Hunter Nen x Impact', 'active'), (83836, 'Hunter x Hunter: Nen x Impact', 'active');
  `);
  await db.exec(`UPDATE games SET abbr = CASE startgg_id WHEN 32 THEN 'SG2E' WHEN 10420 THEN 'SG2E' WHEN 50203 THEN 'UNI2' WHEN 33870 THEN 'UNICLR'
    WHEN 22107 THEN 'GBVS' WHEN 48548 THEN 'GBVSR' ELSE '' END`);
  const groups = await games.linkSuggestions();
  const sets = groups.map((g) => [g.canonical.gameId, ...g.others.map((o) => o.gameId)].sort((a, b) => a - b));
  assert.deepEqual(sets.sort(), [[32, 10420], [75362, 83836]].sort());

  await games.linkGroups(groups.map((g) => ({ canonicalId: g.canonical.gameId, aliasIds: g.others.map((o) => o.gameId) })));
  assert.equal((await db.all(`SELECT * FROM game_aliases`)).length, 2);
  assert.deepEqual(await games.linkSuggestions(), []);
  await db.close();
});
