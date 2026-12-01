// The world rating model: a time-weighted Bradley–Terry fit.
const test = require('node:test');
const assert = require('node:assert/strict');
const { dist, DAY } = require('../helpers');
const M = require(dist('rating/model'));

const T0 = 1_750_000_000;

/** n sets where `w` beats `l`, all at time t. */
const sets = (w, l, n, t = T0, weight = 1) => Array.from({ length: n }, () => ({ winner: w, loser: l, time: t, weight }));

async function fit(all, refTime = T0 + DAY) {
  const p = new M.RatingProblem(all);
  const r = await p.fit(refTime);
  const at = (d) => {
    const i = p.index.get(d);
    return { theta: r.theta[i], se: r.se[i], seen: r.seen[i], rating: M.toRating(r.theta[i]), rd: M.toRd(r.se[i]) };
  };
  return { p, r, at };
}

test('rating scale matches Elo conventions', () => {
  assert.equal(M.toRating(0), 1500);
  assert.equal(M.winProbability(1500, 1500), 0.5);
  assert.ok(Math.abs(M.winProbability(1900, 1500) - 10 / 11) < 1e-9, '400 points means 10:1 odds');
  assert.ok(Math.abs(M.winProbability(1620, 1480) + M.winProbability(1480, 1620) - 1) < 1e-12);
});

test('set weights stay in range', () => {
  assert.equal(M.sizeWeight(0), 1);
  assert.ok(Math.abs(M.sizeWeight(16) - 0.8) < 1e-9);
  assert.ok(Math.abs(M.sizeWeight(512) - 1.2) < 1e-9);
  assert.ok(M.sizeWeight(64) > M.sizeWeight(32));
  const lo = M.setBaseWeight({ entrants: 2, online: true, roundText: 'Round 1', scoreA: 3, scoreB: 2, crossRegion: false });
  const hi = M.setBaseWeight({ entrants: 4096, online: false, roundText: 'Grand Final', scoreA: 3, scoreB: 0, crossRegion: true });
  assert.ok(lo >= M.RATING_PARAMS.minWeight && hi <= M.RATING_PARAMS.maxWeight);
  assert.ok(hi > lo);
});

test('orders a chain of results', async () => {
  const { at } = await fit([...sets('A', 'B', 7), ...sets('B', 'A', 3), ...sets('B', 'C', 7), ...sets('C', 'B', 3), ...sets('A', 'C', 8), ...sets('C', 'A', 2)]);
  assert.ok(at('A').theta > at('B').theta);
  assert.ok(at('B').theta > at('C').theta);
});

test('recent results outweigh old ones', async () => {
  const old = T0 - 5 * 365 * DAY;
  const { at } = await fit([...sets('B', 'A', 10, old), ...sets('A', 'B', 10, T0 - 30 * DAY)]);
  assert.ok(at('A').theta > at('B').theta);
});

test('ignores sets played after the reference time', async () => {
  const { r } = await fit(sets('A', 'B', 10, T0 + 10 * DAY), T0);
  assert.deepEqual([...r.theta], [0, 0]);
  assert.deepEqual([...r.seen], [0, 0]);
});

test('a lucky single win does not outrank a proven record', async () => {
  // X beat the same opponent once; Y went 30–10 against them.
  const { at } = await fit([...sets('X', 'F', 1), ...sets('Y', 'F', 30), ...sets('F', 'Y', 10)]);
  assert.ok(at('X').rd > at('Y').rd * 2, 'one set leaves a lot of uncertainty');
  assert.ok(M.rankScore(at('Y').rating, at('Y').rd) > M.rankScore(at('X').rating, at('X').rd));
});

test('connects separate scenes through travellers', async () => {
  // Two regions; their champions met at a major and the EU champ won.
  const all = [
    ...sets('na1', 'na2', 8), ...sets('na2', 'na1', 2),
    ...sets('eu1', 'eu2', 8), ...sets('eu2', 'eu1', 2),
    ...sets('eu1', 'na1', 6), ...sets('na1', 'eu1', 4),
  ];
  const { at } = await fit(all);
  assert.ok(at('eu1').theta > at('na1').theta);
  // eu2 never played NA, but inherits its scene's strength.
  assert.ok(at('eu2').theta > at('na2').theta);
});
