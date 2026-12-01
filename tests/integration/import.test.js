// Importing from start.gg (answered by a tiny local stand-in server):
// blocked games never come in, placeholder events find their real game,
// unplayed and DQ sets are handled, and re-importing changes nothing.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const { dist, scratchDir, DAY, now } = require('../helpers');

const T = now() - 3 * DAY;
const players = ['aaaa0001', 'aaaa0002', 'aaaa0003', 'aaaa0004'].map((d, i) => ({ d, tag: ['Ace', 'Bishop', 'Crow', 'Dash'][i] }));
const entrant = (p, id) => ({ id, name: p.tag, participants: [{ gamerTag: p.tag, prefix: '', user: { discriminator: p.d, genderPronoun: null, location: { country: 'France' }, authorizations: [] } }] });
const slot = (p, id, score) => ({ standing: { stats: { score: { value: score } } }, entrant: { id, participants: [{ gamerTag: p.tag, prefix: '', user: { discriminator: p.d } }] } });
const set = (id, a, b, winner, sa, sb, extra = {}) => ({
  id, round: 1, fullRoundText: extra.round || 'Winners Round 1', winnerId: winner,
  displayScore: extra.score ?? `${a.tag} ${sa} - ${b.tag} ${sb}`, phaseGroup: { displayIdentifier: 'A1', phase: { name: 'Pools' } },
  slots: [slot(a, 1000 + players.indexOf(a), sa), slot(b, 1000 + players.indexOf(b), sb)],
});
const [p1, p2, p3, p4] = players;
const e = (p) => 1000 + players.indexOf(p);

const EVENTS = [
  { id: 601, name: 'GGST Singles', videogame: { id: 33945, name: 'Guilty Gear: Strive' } },
  { id: 602, name: 'Smash Singles', videogame: { id: 1386, name: 'Super Smash Bros. Ultimate' } },
  { id: 603, name: 'Pokken Side Event', videogame: { id: 447, name: 'Pokkén Tournament DX' } },
  { id: 604, name: '[side] UNI2 Singles', videogame: { id: 40991, name: 'x' } },
  { id: 605, name: 'Tekken 8', videogame: { id: 49783, name: 'TEKKEN 8' } },
].map((ev) => ({ ...ev, slug: `tournament/test-weekly/event/e${ev.id}`, startAt: T, numEntrants: 4, isOnline: false, state: 'COMPLETED', competitionTier: null }));

const SETS = {
  601: [
    set('preview_601_0_1', p1, p2, null, null, null), // not played yet: must be ignored
    set('6011', p1, p2, e(p1), 2, 0),
    set('6012', p3, p4, e(p3), 2, 1),
    set('6013', p1, p3, e(p1), 3, 1, { round: 'Grand Final' }),
    set('6014', p2, p4, e(p2), 0, -1, { score: 'DQ' }),
  ],
  604: [set('6041', p2, p1, e(p2), 2, 1), set('6042', p4, p3, e(p4), 2, 0)],
};

const requests = [];
function answer(query, v) {
  const op = /query\s+(\w+)/.exec(query)?.[1];
  requests.push(op);
  if (op === 'Tournament') {
    if (v.slug !== 'tournament/test-weekly') return { tournament: null };
    return {
      tournament: {
        id: 500, name: 'Test Weekly', slug: 'tournament/test-weekly', startAt: T, endAt: T + 6 * 3600, city: 'Paris', addrState: '',
        countryCode: 'FR', timezone: 'Europe/Paris', isOnline: false, numAttendees: 4, url: '/tournament/test-weekly', events: EVENTS,
      },
    };
  }
  if (op === 'EventStandings') {
    const nodes = players.map((p, i) => ({ placement: i + 1, entrant: entrant(p, e(p)) }));
    return { event: { id: v.eventId, standings: { pageInfo: { totalPages: 1, total: 4 }, nodes: v.page === 1 ? nodes : [] } } };
  }
  if (op === 'EventSets') {
    const nodes = SETS[v.eventId] || [];
    return { event: { id: v.eventId, sets: { pageInfo: { totalPages: 1, total: nodes.length }, nodes: v.page === 1 ? nodes : [] } } };
  }
  if (op === 'Videogame') return { videogame: { id: Number(v.id), name: v.id === '33945' ? 'Guilty Gear: Strive' : 'Under Night In-Birth II Sys:Celes', images: [], characters: [{ id: Number(v.id) * 10, name: 'Sol', images: [] }] } };
  return null;
}

let server;
let svc;
let db;
let games;
const ctx = { signal: new AbortController().signal, progress() {}, log() {}, isCancelled: () => false };

test.before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const { query, variables } = JSON.parse(body);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ data: answer(query, variables || {}) }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  // Must be set before the start.gg client module loads.
  process.env.AFGC_STARTGG_URL = `http://127.0.0.1:${server.address().port}/`;
  ({ db } = require(dist('db/database')));
  svc = require(dist('services/import.service'));
  games = require(dist('services/games.service'));
  const { migrate } = require(dist('db/migrate'));
  const { setSecret } = require(dist('settings'));

  await db.open(path.join(scratchDir('import'), 'import.db'));
  await migrate();
  await db.exec(`
    INSERT INTO games (startgg_id, name, abbr, status) VALUES
      (33945, 'Guilty Gear: Strive', 'GGST', 'active'),
      (50203, 'Under Night In-Birth II Sys:Celes', 'UNI2', 'active'),
      (40991, 'x', '', 'placeholder');
    INSERT INTO blocklist (kind, startgg_id, name) VALUES ('game', 1386, 'Super Smash Bros. Ultimate');
  `);
  await setSecret('startgg', 'test-token');
});

test.after(async () => {
  await db.close();
  server.close();
});

test('the old name-based block list joins the real one', async () => {
  const newlyBlocked = await games.adoptLegacyBlockedNames(['Pokkén Tournament DX', 'super smash bros. ultimate']);
  assert.equal(newlyBlocked, 0, 'Smash was already blocked by ID');
  assert.deepEqual([...(await svc.pendingBlockedNames())], ['pokkén tournament dx']);
});

test('preview hides blocked games and resolves placeholder events', async () => {
  const preview = await svc.previewTournament('https://www.start.gg/tournament/test-weekly/details');
  assert.equal(preview.hiddenBlocked, 2);
  const byId = Object.fromEntries(preview.events.map((ev) => [ev.id, ev]));
  assert.deepEqual(Object.keys(byId).map(Number).sort(), [601, 604, 605]);
  assert.equal(byId[601].selected, true);
  assert.equal(byId[604].resolvedGameId, 50203, '"x" event named UNI2 belongs to UNI2');
  assert.equal(byId[604].selected, true);
  assert.equal(byId[605].gameStatus, 'new');
  assert.equal(byId[605].selected, false, 'new games are not imported unless chosen');
  // Once seen, the name-only block becomes a block-list entry (no game row).
  assert.ok(await db.get(`SELECT 1 FROM blocklist WHERE kind = 'game' AND startgg_id = 447`));
  assert.ok(!(await db.get(`SELECT 1 FROM games WHERE startgg_id = 447`)));
  assert.equal((await svc.pendingBlockedNames()).size, 0);
  // The new game is offered for a decision before importing.
  assert.equal(preview.newGames.length, 1);
  assert.equal(preview.newGames[0].gameId, byId[605].resolvedGameId);
  assert.equal(preview.newGames[0].status, 'new');
});

test('import brings in tracked games only and handles DQs and unplayed sets', async () => {
  const out = await svc.importTournament({ slug: 'tournament/test-weekly', eventIds: [] }, ctx);
  assert.equal(out.importedEvents, 2);
  assert.equal(out.finalized, true);
  const events = (await db.all(`SELECT event_id, game_id FROM events ORDER BY event_id`)).map((r) => [r.event_id, r.game_id]);
  assert.deepEqual(events, [[601, 33945], [604, 50203]]);
  const sets = await db.all(`SELECT set_id, is_dq, p1_score, p2_score FROM sets WHERE event_id = 601 ORDER BY set_id`);
  assert.deepEqual(sets.map((s) => s.set_id), ['6011', '6012', '6013', '6014']);
  assert.equal(sets.find((s) => s.set_id === '6014').is_dq, 1);
  assert.deepEqual([sets[0].p1_score, sets[0].p2_score], [2, 0]);
  assert.equal((await db.get(`SELECT COUNT(*) n FROM player_results WHERE event_id = 601`)).n, 4);
  assert.equal((await db.get(`SELECT country FROM players WHERE discriminator = 'aaaa0001'`)).country, 'France');
});

test('importing again changes nothing', async () => {
  const count = async () => db.get(`SELECT (SELECT COUNT(*) FROM sets) s, (SELECT COUNT(*) FROM player_results) r, (SELECT COUNT(*) FROM players) p, (SELECT COUNT(*) FROM events) e`);
  const before = await count();
  await svc.importTournament({ slug: 'tournament/test-weekly', eventIds: [601, 602, 603, 604] }, ctx);
  assert.deepEqual(await count(), before);
});
