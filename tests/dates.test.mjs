import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.TZ = 'Europe/London';
const { today, addDays, nights, stayError, totalPrice, isDate, firstNight } = await import('../src/lib/dates.js');

test('nights counts calendar days', () => {
  assert.equal(nights('2027-01-01', '2027-01-02'), 1);
  assert.equal(nights('2027-01-01', '2027-01-01'), 0);
  assert.equal(nights('', '2027-01-01'), 0);
  assert.equal(totalPrice(80, '2027-01-01', '2027-01-04'), 240);
});

test('today is the local date, not the UTC date', () => {
  // 23:30 UTC on 30 June is already 1 July in London (summer time).
  assert.equal(today(new Date('2027-06-30T23:30:00Z')), '2027-07-01');
  assert.equal(today(new Date(2027, 0, 5, 0, 5)), '2027-01-05');
});

test('stays are 1 to 14 nights, from today to a year ahead', () => {
  const now = '2027-01-10';
  assert.equal(stayError('2027-01-10', '2027-01-24', now), '');
  for (const [a, b] of [['2027-01-10', '2027-01-25'], ['2027-01-09', '2027-01-11'], ['2027-01-12', '2027-01-12'],
    ['2027-01-12', '2027-01-11'], ['', '2027-01-11'], ['2028-01-11', '2028-01-12']]) {
    assert.ok(stayError(a, b, now), `${a}..${b}`);
  }
});

test('works across a month end and a DST change', () => {
  assert.equal(addDays('2027-01-31', 1), '2027-02-01');
  assert.equal(nights('2027-01-30', '2027-02-02'), 3);
  assert.equal(addDays('2027-03-27', 2), '2027-03-29');
  assert.equal(nights('2027-03-27', '2027-03-29'), 2);
  assert.equal(nights('2027-10-30', '2027-11-01'), 2);
});

test('only real YYYY-MM-DD dates are accepted', () => {
  assert.ok(isDate('2028-02-29'));
  for (const bad of ['abc', '', null, '2026-02-31', '2027-02-29', '2027-13-01', '2027-1-1', '275760-01-01']) {
    assert.ok(!isDate(bad), String(bad));
    assert.ok(stayError(bad, '2027-03-05', '2027-01-10'), String(bad));
  }
});

test('the first night is the later of the local day and the UTC day', () => {
  const at = (tz, iso) => { process.env.TZ = tz; return firstNight(new Date(iso)); };
  assert.equal(at('America/Los_Angeles', '2027-01-11T03:00:00Z'), '2027-01-11'); // still the 10th locally
  assert.equal(at('Asia/Karachi', '2027-01-10T21:00:00Z'), '2027-01-11'); // already the 11th locally
  process.env.TZ = 'Europe/London';
});
