const test = require('node:test');
const assert = require('node:assert/strict');
const { dist } = require('../helpers');
const { COUNTRIES, REGIONS, findCountry, regionForCountry, countryCode } = require(dist('services/countries'));

test('finds countries by code, name and alias', () => {
  for (const v of ['US', 'us', 'United States', 'USA', 'United States of America']) assert.equal(countryCode(v), 'US', v);
  assert.equal(countryCode('England'), 'GB');
  assert.equal(countryCode('Korea'), 'KR');
  assert.equal(countryCode('Puerto Rico'), 'PR');
  assert.equal(findCountry('jp').name, 'Japan');
});

test('assigns AFGC regions', () => {
  assert.equal(regionForCountry('Japan'), 'Asia');
  assert.equal(regionForCountry('Mexico'), 'North America');
  assert.equal(regionForCountry('Haiti'), 'South America'); // Caribbean counts as LATAM
  assert.equal(regionForCountry('Senegal'), 'Africa');
  assert.equal(regionForCountry('UAE'), 'Middle East');
  assert.equal(regionForCountry('Australia'), 'Oceania');
  assert.equal(regionForCountry('France'), 'Europe');
});

test('unknown values give null', () => {
  assert.equal(findCountry('Atlantis'), null);
  assert.equal(regionForCountry(''), null);
  assert.equal(countryCode(null), null);
});

test('the table is consistent', () => {
  const codes = new Set();
  for (const c of COUNTRIES) {
    assert.match(c.code, /^[A-Z]{2}$/, c.name);
    assert.ok(!codes.has(c.code), `duplicate code ${c.code}`);
    codes.add(c.code);
    assert.ok(c.region === null || REGIONS.includes(c.region), `${c.name} has region ${c.region}`);
  }
  assert.ok(COUNTRIES.length > 200);
});
