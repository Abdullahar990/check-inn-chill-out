import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextPath } from '../src/lib/nextPath.js';

const origin = 'https://abdullah-check-inn.vercel.app';

test('keeps paths on this site', () => {
  assert.equal(nextPath('/Details?id=1&in=2027-01-02', origin, '/'), '/Details?id=1&in=2027-01-02');
});

test('falls back for anything that could leave the site', () => {
  for (const next of [null, '', '//example.com', '/\\example.com', 'https://example.com/', 'javascript:alert(1)',
    '/.//example.com', '/%2e//example.com']) {
    assert.equal(nextPath(next, origin, '/owner'), '/owner', String(next));
  }
});
