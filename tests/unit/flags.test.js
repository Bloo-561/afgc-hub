// Country flags for Top 8 graphics (files) and posts (emoji).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { dist } = require('../helpers');
const { flagFileName, flagEmoji, lookupFlags } = require(dist('services/flags'));
const { COUNTRIES } = require(dist('services/countries'));

const FLAGS = path.join(__dirname, '..', '..', 'resources', 'flags');

test('picks the right file for names, codes and aliases', () => {
  assert.equal(flagFileName('Israel'), 'Israel.png');
  assert.equal(flagFileName('US'), 'United-States.png');
  assert.equal(flagFileName('South Korea'), 'South-Korea.png');
  assert.equal(flagFileName('Ivory Coast'), 'Cote-dIvoire.png');
  assert.equal(flagFileName('England'), 'England.png');
  assert.equal(flagFileName('Scotland'), 'Scotland.png');
  assert.equal(flagFileName('United Kingdom'), 'United-Kingdom.png');
  assert.equal(flagFileName(''), 'Unknown.png');
  assert.equal(flagFileName('Atlantis'), 'Unknown.png');
});

test('every country has a flag picture in the app', () => {
  const missing = COUNTRIES.filter((c) => c.region && !fs.existsSync(path.join(FLAGS, flagFileName(c.code))));
  assert.deepEqual(missing.map((c) => c.name), []);
});

test('makes flag emoji', () => {
  assert.equal(flagEmoji('Japan'), '🇯🇵');
  assert.equal(flagEmoji('United States'), '🇺🇸');
  assert.equal(flagEmoji('Saudi Arabia'), '🇸🇦');
  assert.equal(flagEmoji('England'), '🏴󠁧󠁢󠁥󠁮󠁧󠁿');
  assert.equal(flagEmoji(''), '');
});

test('looks files up in folders in order, falling back to Unknown', () => {
  const [il, none] = lookupFlags(['Israel', 'Atlantis'], ['/does/not/exist', FLAGS]);
  assert.equal(il.path, path.join(FLAGS, 'Israel.png'));
  assert.equal(il.emoji, '🇮🇱');
  assert.equal(none.file, 'Unknown.png');
  assert.equal(none.emoji, '');
});
