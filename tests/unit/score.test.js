// Display scores come from start.gg as "<tag> <n> - <tag> <n>" or "DQ".
const test = require('node:test');
const assert = require('node:assert/strict');
const { dist } = require('../helpers');
const { parseDisplayScore } = require(dist('db/schema'));

test('reads a normal score', () => {
  assert.deepEqual(parseDisplayScore('Socky 3 - Fitizen 0'), { dq: false, a: 3, b: 0 });
});

test('handles tags with spaces, digits and hyphens', () => {
  assert.deepEqual(parseDisplayScore('Player With Spaces 2 - Other Guy 3'), { dq: false, a: 2, b: 3 });
  assert.deepEqual(parseDisplayScore('P1 2 - P2 3'), { dq: false, a: 2, b: 3 });
  assert.deepEqual(parseDisplayScore('Daigo 2 2 - Tokido 1'), { dq: false, a: 2, b: 1 });
  assert.deepEqual(parseDisplayScore('Tag 3 - Name - Hyphen 1'), { dq: false, a: 3, b: 1 });
});

test('flags DQs', () => {
  assert.equal(parseDisplayScore('DQ').dq, true);
  assert.equal(parseDisplayScore('dq').dq, true);
  assert.equal(parseDisplayScore('Alpha -1 - Beta 0').dq, true);
  assert.equal(parseDisplayScore('Alpha 0 - Beta -1').dq, true);
});

test('returns nulls for empty or unreadable scores', () => {
  assert.deepEqual(parseDisplayScore(''), { dq: false, a: null, b: null });
  assert.deepEqual(parseDisplayScore(null), { dq: false, a: null, b: null });
  assert.deepEqual(parseDisplayScore('W - L'), { dq: false, a: null, b: null });
});
