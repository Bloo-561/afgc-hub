// Events filed under a placeholder game ("x", "Other") are matched to the
// real game by their name.
const test = require('node:test');
const assert = require('node:assert/strict');
const { dist } = require('../helpers');
const { inferGame, isPlaceholderGameName } = require(dist('services/game-inference'));

const games = [
  { startgg_id: 1, name: 'Guilty Gear: Strive', status: 'active', event_count: 900 },
  { startgg_id: 2, name: 'Granblue Fantasy Versus: Rising', status: 'active', event_count: 300 },
  { startgg_id: 3, name: 'Granblue Fantasy Versus', status: 'active', event_count: 50 },
  { startgg_id: 4, name: 'Under Night In-Birth II Sys:Celes', status: 'active', event_count: 120 },
  { startgg_id: 5, name: 'Super Smash Bros. Ultimate', status: 'blocked', event_count: 10 },
  { startgg_id: 40991, name: 'x', status: 'placeholder', event_count: 40 },
];
const id = (g) => (g ? g.startgg_id : null);

test('matches common event names', () => {
  assert.equal(id(inferGame('UNI2 Singles', '', games)), 4);
  assert.equal(id(inferGame('Strive 1v1', '', games)), 1);
  assert.equal(id(inferGame('GGST Pools', '', games)), 1);
});

test('prefers the more specific game', () => {
  assert.equal(id(inferGame('GBVSR Main Event', '', games)), 2);
  assert.equal(id(inferGame('Granblue Fantasy Versus', '', games)), 3);
});

test('falls back to the tournament name', () => {
  assert.equal(id(inferGame('Main Event', 'Strive Weekly #12', games)), 1);
  assert.equal(id(inferGame('Main Event', 'Locals', games)), null);
});

test('never matches games that are not tracked', () => {
  const blockedUni = games.map((g) => (g.startgg_id === 4 ? { ...g, status: 'blocked' } : g));
  assert.equal(inferGame('UNI2 Singles', '', blockedUni), null);
});

test('recognises placeholder game names', () => {
  for (const name of ['x', 'X', 'Other', 'TBD', 'custom game', '']) assert.equal(isPlaceholderGameName(name), true, name);
  for (const name of ['Tekken 8', 'Guilty Gear: Strive', 'Skullgirls']) assert.equal(isPlaceholderGameName(name), false, name);
});
