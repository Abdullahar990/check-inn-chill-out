import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cityOf, filterHotels, plainDate, plainStay } from '../src/lib/view.js';
import { photoFor, photos } from '../src/data/photos.js';

const hotels = [
  { name: 'Table View House', location: 'Cape Town, South Africa', category: 'house', owner_id: null },
  { name: 'Rive Studio', location: 'Paris, France', category: 'deals', owner_id: null },
  { name: 'My Inn', location: 'Lahore, Pakistan', category: 'pool', owner_id: 'u', image: '/pool-night.png' },
];
const names = (f) => filterHotels(hotels, f).map((h) => h.name);

test('hotels filter by city, type and words', () => {
  assert.deepEqual(names({}), ['Table View House', 'Rive Studio', 'My Inn']);
  assert.deepEqual(names({ city: 'Paris' }), ['Rive Studio']);
  assert.deepEqual(names({ city: 'All', category: 'pool' }), ['My Inn']);
  assert.deepEqual(names({ query: '  cape ' }), ['Table View House']);
  assert.deepEqual(names({ city: 'Paris', query: 'cape' }), []);
});

test('the city is the first part of the location', () => {
  assert.equal(cityOf(hotels[0]), 'Cape Town');
  assert.equal(cityOf({ location: 'Lahore' }), 'Lahore');
});

test('dates read in plain words, on any time zone', () => {
  process.env.TZ = 'America/Los_Angeles';
  assert.equal(plainDate('2027-01-01'), 'Fri 1 Jan 2027');
  assert.equal(plainStay('2027-01-01', '2027-01-02'), 'Fri 1 Jan 2027 to Sat 2 Jan 2027, 1 night');
  assert.match(plainStay('2026-12-30', '2027-01-02'), /, 3 nights$/);
});

test('seeded hotels use the photo map, visitor hotels their own image', () => {
  assert.equal(photoFor(hotels[0]), photos['Table View House']);
  assert.deepEqual(photoFor(hotels[2]), { src: '/pool-night.png', alt: 'Demo photo for My Inn' });
  // A visitor cannot borrow a seeded hotel's photo by copying its name.
  assert.equal(photoFor({ name: 'Rive Studio', owner_id: 'u', image: '/Paris.png' }).alt, 'Demo photo for Rive Studio');
  assert.equal(Object.keys(photos).length, 8);
});
