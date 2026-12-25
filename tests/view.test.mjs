import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { cityOf, filterHotels, plainDate, plainRooms, plainStay } from '../src/lib/view.js';
import { byPath, hero, photoFor, photos } from '../src/data/photos.js';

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
  // ~ stands for a space that never breaks
  const shown = (text) => text.replaceAll('\u00a0', '~');
  assert.equal(shown(plainDate('2027-01-01')), 'Fri~1~Jan~2027');
  assert.equal(shown(plainStay('2027-01-01', '2027-01-02')), 'Fri~1~Jan~2027 to Sat~2~Jan~2027, 1~night');
  assert.match(shown(plainStay('2026-12-30', '2027-01-02')), /, 3~nights$/);
});

test('seeded hotels use the photo map, visitor hotels their own image', () => {
  assert.equal(photoFor(hotels[0]), photos['Table View House']);
  // Database image paths are kept, and shown as the new photos.
  assert.equal(photoFor(hotels[2]), photos['Night Pool Hotel']);
  // A visitor cannot borrow a seeded hotel's photo by copying its name.
  assert.equal(photoFor({ name: 'Table View House', owner_id: 'u', image: '/Paris.png' }), photos['Rive Studio']);
  for (const path of ['/Capetown.png', '/Saopaulo.png', '/Paris.png', '/pool-night.png']) assert.ok(existsSync(`public${byPath[path].src}`), path);
  for (const { src, alt } of [...Object.values(photos), hero]) assert.ok(alt && existsSync(`public${src}`), src);
  assert.equal(Object.keys(photos).length, 8);
});

test('one room is not "1 rooms"', () => {
  assert.equal(plainRooms(1), '1\u00a0room');
  assert.equal(plainRooms(0), '0\u00a0rooms');
  assert.equal(plainRooms(3), '3\u00a0rooms');
});
