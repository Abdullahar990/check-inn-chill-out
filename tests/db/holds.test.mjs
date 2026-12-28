import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { admin, close, day, endHold, guest, guests, hold, hotel, one, pay, paying, row, rpc } from './pool.mjs';

after(close);
const count = (list, code) => list.filter((r) => r.code === code).length;
const booked = (where, status) => one(`select count(*)::int from checkinn.bookings b join checkinn.rooms r on r.id = b.room_id
  where r.hotel_id = $1 and b.status = $2`, [where, status]);

test('20 guests for the last room: exactly one hold, 19 clear answers', async () => {
  const where = await hotel(1);
  const results = await Promise.all((await guests(20)).map((who) => hold(who, where)));
  assert.equal(count(results, 'held'), 1);
  assert.equal(count(results, 'last_room_held'), 19);
  const until = results.find((r) => r.code === 'held').booking.hold_expires_at;
  assert.ok(results.filter((r) => r.free_at).every((r) => +new Date(r.free_at) === +new Date(until)));
  assert.ok(!JSON.stringify(results.filter((r) => r.code !== 'held')).includes('Guest'), 'nobody learns who the other guest is');
  assert.equal(await booked(where, 'held'), 1);
});

test('20 guests for 3 rooms, on overlapping dates: exactly three holds', async () => {
  const where = await hotel(3);
  const results = await Promise.all((await guests(20)).map((who, i) => hold(who, where, { from: 10 + (i % 2), to: 13 })));
  assert.equal(count(results, 'held'), 3);
});

test('the constraint alone refuses overlapping stays, also when the function is passed by', async () => {
  const where = await hotel(1);
  const who = await guest();
  await hold(who, where);
  const room = await one('select id from checkinn.rooms where hotel_id = $1', [where]);
  for (const status of ['held', 'confirmed']) {
    await assert.rejects(admin.query(`insert into checkinn.bookings (room_id, guest_name, check_in, check_out, total_usd, status, hold_expires_at)
      values ($1, 'x', $2, $3, 1, $4, now())`, [room, day(11), day(13), status]), { code: '23P01' });
  }
});

test('the same key 10 times at once is one booking', async () => {
  const where = await hotel(5), who = await guest(), key = randomUUID();
  const results = await Promise.all(Array.from({ length: 10 }, () => hold(who, where, { key })));
  assert.equal(count(results, 'held'), 10);
  assert.equal(new Set(results.map((r) => r.booking.ref)).size, 1);
  assert.equal(await booked(where, 'held'), 1);
});

test('two tabs with different keys and the same stay are one booking', async () => {
  const where = await hotel(5), who = await guest();
  const results = await Promise.all(Array.from({ length: 6 }, () => hold(who, where)));
  assert.equal(new Set(results.map((r) => r.booking.ref)).size, 1);
  const b = await paying(who, where);
  await pay(b);
  assert.deepEqual(await hold(who, where), { code: 'already_booked', ref: b.ref });
});

test('a key is good for one stay only', async () => {
  const where = await hotel(5), who = await guest(), key = randomUUID();
  await hold(who, where, { key });
  assert.equal((await hold(who, where, { key, from: 20, to: 21 })).code, 'key_used');
});

test('one live hold per guest: another stay has to end the first', async () => {
  const where = await hotel(5), who = await guest();
  const first = (await hold(who, where)).booking;
  const second = await hold(who, where, { from: 20, to: 21 });
  assert.equal(second.code, 'other_hold');
  assert.equal(second.booking.ref, first.ref);
  await rpc('release_hold', who, first.ref);
  assert.equal((await hold(who, where, { from: 20, to: 21 })).code, 'held');
});

test('one guest at 12 hotels at the same moment, ten times over: one hold each time', async () => {
  const places = await Promise.all(Array.from({ length: 12 }, () => hotel(1)));
  for (let i = 0; i < 10; i++) {
    const who = await guest();
    const results = await Promise.all(places.map((where) => hold(who, where, { from: 10 + i * 3, to: 12 + i * 3 })));
    assert.equal(count(results, 'held'), 1);
    assert.equal(count(results, 'other_hold'), 11);
  }
});

test('a changed price is shown, not charged', async () => {
  const where = await hotel(1, 100), who = await guest();
  await admin.query('update checkinn.hotels set price_usd = 120 where id = $1', [where]);
  assert.deepEqual(await hold(who, where, { total: 200 }), { code: 'price_changed', total: 240 });
  assert.equal((await hold(who, where, { total: 240 })).booking.amount_cents, 24000);
});

test('dates that passed or make no sense are refused', async () => {
  const where = await hotel(1), who = await guest();
  for (const [from, to] of [[-1, 1], [5, 5], [6, 5], [1, 16], [366, 367]]) {
    const r = await hold(who, where, { from, to });
    assert.deepEqual(r, { code: 'bad_dates', first: day(0) }, `${from}..${to}`);
  }
  assert.equal((await rpc('hold_room', who, where, null, day(2), 100, randomUUID())).code, 'bad_dates');
  assert.equal((await hold(who, 0)).code, 'no_hotel');
  assert.equal((await hold(randomUUID(), where)).code, 'signed_out');
});

test('sold out and held are told apart', async () => {
  const where = await hotel(2), [a, b, c] = await guests(3);
  const first = await paying(a, where);
  await paying(b, where);
  assert.equal((await hold(c, where)).code, 'last_room_held');
  await pay(first);
  assert.equal((await hold(c, where)).code, 'last_room_held', 'the other room is still only held');
  await pay({ ...(await row((await hold(b, where)).booking.ref)), session: `cs_test_${(await hold(b, where)).booking.ref}`, intent: 'pi_x' });
  assert.equal((await hold(c, where)).code, 'sold_out');
});

test('a hold that has run out makes room for 20 new guests: exactly one gets it', async () => {
  const where = await hotel(1);
  const old = (await hold(await guest(), where)).booking;
  await endHold(old.ref);
  const results = await Promise.all((await guests(20)).map((who) => hold(who, where)));
  assert.equal(count(results, 'held'), 1);
  assert.equal((await row(old.ref)).status, 'expired');
});

test('a hold runs out while another guest is booking: never two stays, never none', async () => {
  for (let i = 0; i < 8; i++) {
    const where = await hotel(1), [a, b] = await guests(2);
    const old = (await hold(a, where)).booking;
    await admin.query("update checkinn.bookings set hold_expires_at = clock_timestamp() + interval '40 ms' where ref = $1", [old.ref]);
    let result;
    const end = Date.now() + 3000;
    do result = await hold(b, where); while (result.code !== 'held' && Date.now() < end);
    assert.equal(result.code, 'held');
    assert.equal(await booked(where, 'held'), 1);
  }
});

test('payment and the end of the hold at the same moment: the guest has the room or gets the money back', async () => {
  const seen = new Set();
  for (let i = 0; i < 25; i++) {
    const where = await hotel(1), [a, b] = await guests(2);
    const mine = await paying(a, where);
    await endHold(mine.ref);
    const [, , other] = await Promise.all([pay(mine), rpc('session_expired', null, mine.ref, mine.session), hold(b, where)]);
    const now = await row(mine.ref);
    if (now.status === 'confirmed') assert.ok(now.payment_status === 'paid' && other.code !== 'held');
    else assert.ok(now.payment_status === 'refund_pending' && other.code === 'held', JSON.stringify([now.status, now.payment_status, other.code]));
    assert.equal(await booked(where, 'confirmed') + await booked(where, 'held'), 1);
    seen.add(now.status);
  }
  assert.ok(seen.has('confirmed'));
});

test('the limits hold in parallel: 5 bookings, and holds count', async () => {
  const who = await guest(), places = await Promise.all(Array.from({ length: 12 }, () => hotel(1)));
  for (const where of places.slice(0, 4)) await pay(await paying(who, where));
  const results = await Promise.all(places.slice(4).map((where) => hold(who, where)));
  assert.equal(count(results, 'held'), 1);
  assert.equal(count(results, 'other_hold'), 7);
  const { ref } = results.find((r) => r.code === 'held').booking;
  await rpc('attach_session', ref, `cs_test_${ref}`, 'https://pay.example');
  await pay({ ...(await row(ref)), session: `cs_test_${ref}`, intent: 'pi' });
  assert.equal((await hold(who, places[11], { from: 50, to: 51 })).code, 'limit');
});

test('an account can start 15 bookings, also when they are deleted, and long names are refused', async () => {
  const where = await hotel(1), who = await guest();
  for (let i = 0; i < 15; i++) await rpc('release_hold', who, (await hold(who, where)).booking.ref);
  assert.equal(await one('select count(*)::int from checkinn.bookings where guest_id = $1', [who]), 0);
  assert.equal((await hold(who, where)).code, 'too_many');
  await assert.rejects(admin.query("update checkinn.hotels set name = 'abc' || repeat(' ', 100) where id = $1", [where]), { code: '23514' });
});

test('endless dates get no endless answer', async () => {
  const where = await hotel(1);
  for (const [a, b] of [['infinity', 'infinity'], ['-infinity', 'infinity'], ['-infinity', '-infinity'], [day(1), 'infinity'], [null, null]]) {
    assert.equal((await admin.query('select checkinn.sold_out_nights($1, $2, $3)', [where, a, b])).rowCount, 0, `${a} ${b}`);
  }
});

test('live holds count as taken, ended ones do not; the calendar and the offers agree', async () => {
  const where = await hotel(1), who = await guest();
  const free = (a, b) => one('select checkinn.rooms_free($1, $2, $3)', [where, day(a), day(b)]);
  const { ref } = (await hold(who, where)).booking;
  assert.equal(await free(10, 12), 0);
  assert.ok(await one('select checkinn.held_until($1, $2, $3)', [where, day(11), day(13)]) > new Date());
  assert.equal(await free(12, 13), 1, 'the day of leaving is free again');
  assert.equal(await one('select free from checkinn.availability($1, $2) where hotel_id = $3', [day(10), day(12), where]), 0);
  const nights = (await admin.query('select checkinn.sold_out_nights($1, $2, $3) d', [where, day(8), day(14)])).rows.map((r) => r.d);
  assert.deepEqual(nights, [day(10), day(11)]);
  const near = (await admin.query('select checkinn.free_near($1, $2, $3) d', [where, day(10), day(12)])).rows.map((r) => r.d);
  assert.deepEqual(near, [day(8), day(12), day(7)]);
  await endHold(ref);
  assert.equal(await free(10, 12), 1);
});

test('the clean-up job ends only holds that have run out', async () => {
  const where = await hotel(2), [a, b] = await guests(2);
  const [old, live] = [(await hold(a, where)).booking, (await hold(b, where)).booking];
  await endHold(old.ref);
  await admin.query('select checkinn.expire_holds()');
  assert.deepEqual([(await row(old.ref)).status, (await row(live.ref)).status], ['expired', 'held']);
  assert.equal(await one("select command from cron.job where jobname = 'checkinn-expire-holds'"), 'select checkinn.expire_holds()');
});
