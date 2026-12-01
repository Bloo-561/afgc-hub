const test = require('node:test');
const assert = require('node:assert/strict');
const { dist } = require('../helpers');
const { tournamentSlugFrom, eventSlugFrom } = require(dist('startgg/client'));

test('reads tournament slugs from links and bare slugs', () => {
  assert.equal(tournamentSlugFrom('https://www.start.gg/tournament/evo-2026/event/ggst/overview'), 'evo-2026');
  assert.equal(tournamentSlugFrom('start.gg/tournament/Evo-2026/details'), 'evo-2026');
  assert.equal(tournamentSlugFrom('  evo-2026  '), 'evo-2026');
  assert.equal(tournamentSlugFrom('https://www.start.gg/tournament/evo-2026?tab=events'), 'evo-2026');
  assert.equal(tournamentSlugFrom('not a slug!'), null);
});

test('reads event slugs from any event page', () => {
  assert.equal(
    eventSlugFrom('https://www.start.gg/tournament/evo-2026/event/guilty-gear-strive/brackets/123/456'),
    'tournament/evo-2026/event/guilty-gear-strive'
  );
  assert.equal(eventSlugFrom('https://www.start.gg/tournament/evo-2026/events/ggst'), 'tournament/evo-2026/event/ggst');
  assert.equal(eventSlugFrom('https://www.start.gg/tournament/evo-2026'), null);
});
