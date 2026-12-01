// Side tournaments (a major's side events on their own start.gg page) show as part of the major.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { dist, scratchDir, DAY, now } = require('../helpers');
const { db } = require(dist('db/database'));
const { migrate } = require(dist('db/migrate'));
const side = require(dist('services/side-tournaments'));
const tournaments = require(dist('services/tournament.service'));

test.before(async () => {
  await db.open(path.join(scratchDir('sides'), 'sides.db'));
  await migrate();
  const t = now() - 10 * DAY;
  await db.exec(`
    INSERT INTO games (startgg_id, name, abbr, status) VALUES (1, 'Guilty Gear: Strive', 'GGST', 'active'), (2, 'Avatar Legends', 'AVATAR', 'active');
    INSERT INTO tournaments (tournament_id, name, slug, start_at, end_at, finalized) VALUES
      (10, 'Battle Coliseum 2026', 'tournament/battle-coliseum-2026', ${t}, ${t + 2 * DAY}, 1),
      (11, 'Sides - Battle Coliseum 2026', 'tournament/sides-battle-coliseum-2026', ${t}, ${t + 2 * DAY}, 1),
      (12, 'Frosty Faustings XIX', 'tournament/frosty-faustings-xix', ${t}, ${t}, 1);
    INSERT INTO events (event_id, tournament_id, name, game_id, num_entrants, start_at) VALUES
      (100, 10, 'GGST', 1, 200, ${t}), (110, 11, 'Avatar Legends', 2, 14, ${t}), (120, 12, 'GGST', 1, 300, ${t});
  `);
});
test.after(() => db.close());

test('reads the main tournament out of a side tournament name or slug', () => {
  assert.deepEqual(side.sideBaseNames('Sides - Battle Coliseum 2026', 'tournament/sides-battle-coliseum-2026'), ['battle coliseum 2026']);
  assert.deepEqual(side.sideBaseNames('Side Events @ CEO 2026'), ['ceo 2026']);
  assert.deepEqual(side.sideBaseNames('Battle Coliseum 2026', 'tournament/battle-coliseum-2026'), []);
});

test('links a side tournament to its main one automatically', async () => {
  assert.deepEqual(await side.autoLinkSideTournament(11), { id: 10, name: 'Battle Coliseum 2026' });
  assert.equal(await side.autoLinkSideTournament(12), null, 'not a side tournament');
});

test('the main tournament shows the side events; the list shows one tournament', async () => {
  const d = await tournaments.getTournament(10);
  assert.deepEqual(d.events.map((e) => e.eventId), [100, 110]);
  assert.equal(d.events[1].fromTournament.id, 11);
  assert.deepEqual(d.sides.map((x) => x.id), [11]);
  const list = await tournaments.listTournaments({});
  assert.deepEqual(list.rows.map((r) => r.tournamentId).sort(), [10, 12]);
  const bc = list.rows.find((r) => r.tournamentId === 10);
  assert.equal(bc.eventCount, 2);
  assert.deepEqual([...bc.games].sort(), ['AVATAR', 'GGST']);
  assert.equal((await tournaments.getTournament(11)).parent.id, 10);
});

test('unlinking stands it alone and keeps it from being linked again', async () => {
  await tournaments.linkTournament(11, null);
  assert.equal((await tournaments.listTournaments({})).rows.length, 3);
  assert.equal(await side.autoLinkSideTournament(11), null);
  const r = await tournaments.linkTournament(11, 10);
  assert.equal(r.ok, true);
  assert.equal((await tournaments.getTournament(10)).sides.length, 1);
});

test('deleting the main tournament leaves the side tournament on its own', async () => {
  await tournaments.removeTournament(10);
  assert.equal((await db.get(`SELECT parent_id FROM tournaments WHERE tournament_id = 11`)).parent_id, null);
});

test('linking from the main tournament still makes the community one the side', async () => {
  const t = now() - 400 * DAY;
  await db.exec(`
    INSERT INTO tournaments (tournament_id, name, slug, start_at, end_at, finalized) VALUES
      (20, 'CEO 2023', 'tournament/ceo-2023', ${t}, ${t + 2 * DAY}, 1),
      (21, 'CEO 2023 Community Tournaments', 'tournament/ceo-2023-community-tournaments', ${t}, ${t + 2 * DAY}, 1);
    INSERT INTO events (event_id, tournament_id, name, game_id, num_entrants, start_at) VALUES (200, 20, 'GGST', 1, 500, ${t}), (210, 21, 'UNI2', 1, 40, ${t});
  `);
  // The Side brackets view suggests it the right way round.
  const before = await tournaments.sideBrackets();
  assert.deepEqual(before.suggestions.map((x) => [x.main.id, x.side.id]), [[20, 21]]);
  // Picked from CEO 2023's page ("part of" the community one): the roles are swapped.
  const r = await tournaments.linkTournament(20, 21);
  assert.equal(r.ok, true);
  assert.equal((await db.get(`SELECT parent_id FROM tournaments WHERE tournament_id = 21`)).parent_id, 20);
  assert.equal((await db.get(`SELECT parent_id FROM tournaments WHERE tournament_id = 20`)).parent_id, null);
  const after = await tournaments.sideBrackets();
  assert.ok(after.linked.some((g) => g.main.id === 20 && g.sides.map((s) => s.id).join() === '21'));
});

test('swap makes the side tournament the main one', async () => {
  await tournaments.swapMain(21);
  assert.equal((await db.get(`SELECT parent_id FROM tournaments WHERE tournament_id = 20`)).parent_id, 21);
  assert.equal((await db.get(`SELECT parent_id FROM tournaments WHERE tournament_id = 21`)).parent_id, null);
  await tournaments.swapMain(20);
  assert.equal((await db.get(`SELECT parent_id FROM tournaments WHERE tournament_id = 21`)).parent_id, 20);
});

test('an exact link keeps the roles you picked', async () => {
  await tournaments.linkTournament(21, null);
  await tournaments.linkTournament(20, 21, true);
  assert.equal((await db.get(`SELECT parent_id FROM tournaments WHERE tournament_id = 20`)).parent_id, 21);
});
