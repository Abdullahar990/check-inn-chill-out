import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { stayFile } from '../src/lib/calendarFile.js';
import { MESSAGES, messageFor } from '../src/lib/messages.js';
import { filterHotels, plainPayment, readFilters, shortStay, sortHotels, tripGroup, writeFilters } from '../src/lib/view.js';

const read = (path) => readFileSync(path, 'utf8');

test('every code the server or the database can answer with has a message', () => {
  const server = ['src/server', 'src/app/api/checkout'].flatMap((dir) => readdirSync(dir).map((f) => read(`${dir}/${f}`))).join('\n');
  const sql = read('supabase/migrations/20261229000001_checkinn_payments.sql');
  const codes = new Set([...server.matchAll(/new Fail\('(\w+)'/g), ...sql.slice(sql.indexOf('function checkinn.hold_room'), sql.indexOf('function checkinn.get_booking')).matchAll(/'code', '(\w+)'/g)].map((m) => m[1]));
  assert.ok(codes.size >= 18, [...codes].join());
  // These are answers the server deals with itself, or a kind of success.
  for (const code of ['held', 'other_hold', 'key_used']) codes.delete(code);
  for (const code of codes) assert.ok(MESSAGES[code], code);
  for (const code of Object.keys(MESSAGES)) assert.match(messageFor({ code, free_at: '2027-01-01T10:00:00Z', first: '2027-01-01' }), /^[A-Z].*\.$/, code);
});

test('only an unexplained problem shows its number', () => {
  assert.match(messageFor({ code: 'unknown', id: 'ab12' }), /note this number: ab12\.$/);
  assert.match(messageFor({ code: 'something_new', id: 'ab12' }), /ab12/);
  assert.doesNotMatch(messageFor({ code: 'sold_out', id: 'ab12' }), /ab12/);
});

test('filters go into the address and come back', () => {
  const filters = { query: 'cape town', city: 'Paris', sort: 'high', max: 100, facilities: ['wifi', 'gym'] };
  assert.deepEqual(readFilters(writeFilters(filters)), filters);
  assert.equal(writeFilters(readFilters(new URLSearchParams('sort=x&max=3&has=pool,x&city=Rome&q=+'))).toString(), '');
});

test('price, facilities and sorting', () => {
  const hotels = [{ name: 'A', location: 'X', price_usd: 90, facilities: ['wifi'] }, { name: 'B', location: 'X', price_usd: 50, facilities: ['wifi', 'gym'] }];
  assert.deepEqual(filterHotels(hotels, { max: 75 }).map((h) => h.name), ['B']);
  assert.deepEqual(filterHotels(hotels, { facilities: ['wifi', 'gym'] }).map((h) => h.name), ['B']);
  assert.deepEqual(sortHotels(hotels, 'low').map((h) => h.name), ['B', 'A']);
  assert.deepEqual(sortHotels(hotels, 'suggested'), hotels);
});

test('trips are sorted into upcoming, past and cancelled', () => {
  const now = Date.parse('2027-01-10T12:00:00Z');
  const group = (status, out, until) => tripGroup({ status, check_out: out, hold_expires_at: until }, '2027-01-10', now);
  assert.equal(group('confirmed', '2027-01-11'), 'upcoming');
  assert.equal(group('confirmed', '2027-01-10'), 'past');
  assert.equal(group('held', '2027-02-01', '2027-01-10T12:01:00Z'), 'upcoming');
  assert.equal(group('held', '2027-02-01', '2027-01-10T11:59:00Z'), 'cancelled');
  assert.equal(group('expired', '2027-02-01'), 'cancelled');
  assert.equal(plainPayment('refund_failed'), 'Refund is being processed');
  assert.equal(plainPayment('unpaid'), 'Nothing was charged');
});

test('short dates name the month once', () => {
  assert.equal(shortStay('2027-01-06', '2027-01-08').replaceAll('\u00a0', ' '), 'Wed 6 to Fri 8 Jan');
  assert.equal(shortStay('2027-01-31', '2027-02-02').replaceAll('\u00a0', ' '), 'Sun 31 Jan to Tue 2 Feb');
});

test('the calendar file is valid: whole days, escaped text, short lines', () => {
  const file = stayFile({ ref: 'ABC', name: 'Inn, Bar; \\ "Ü"'.padEnd(80, 'ü'), in: '2027-01-30', out: '2027-02-01' }, new Date('2027-01-01T10:20:30.123Z'));
  assert.match(file, /DTSTART;VALUE=DATE:20270130\r\nDTEND;VALUE=DATE:20270202\r\n/); // the day of leaving is a part of it
  assert.match(file, /DTSTAMP:20270101T102030Z/);
  assert.match(file, /SUMMARY:Stay at Inn\\, Bar\\; \\\\ /);
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
});
