// Security tests over the real API of the local database that CI starts, as the browser uses it.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { admin, close, hold, hotel, pay, paying } from './db/pool.mjs';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

async function call(token, method, path, body) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key,
      ...(token && { Authorization: `Bearer ${token}` }),
      'Content-Type': 'application/json',
      'Accept-Profile': 'checkinn',
      'Content-Profile': 'checkinn',
      Prefer: 'return=representation',
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

async function visitor(username, role) {
  const res = await fetch(`${url}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const { access_token: token, user } = await res.json();
  assert.ok(token, `anonymous sign-in failed: ${res.status}`);
  const made = await call(token, 'POST', 'rpc/create_profile', { p_username: username, p_role: role });
  assert.equal(made.status, 204);
  return { token, id: user.id };
}

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
after(close);
let alice, bob, owner, owner2, hotels;
before(async () => {
  [alice, bob, owner, owner2] = await Promise.all([
    visitor('Alice Test', 'guest'), visitor('Bob Test', 'guest'),
    visitor('Olive Test', 'owner'), visitor('Oscar Test', 'owner'),
  ]);
  hotels = (await call(null, 'GET', 'hotels?select=*&order=id')).data;
});

test('anonymous callers see only listed hotels and nothing personal', async () => {
  assert.ok(hotels.length >= 8 && hotels.every((h) => h.listed && h.owner_id === null));
  for (const table of ['profiles', 'bookings']) {
    assert.ok([401, 403].includes((await call(null, 'GET', table)).status), table);
  }
  assert.deepEqual((await call(null, 'POST', 'rpc/availability', { p_in: day(40), p_out: day(41) })).data.length, hotels.length);
  assert.ok([401, 403].includes((await call(null, 'DELETE', `hotels?id=eq.${hotels[0].id}`)).status));
});

test('a booking is private to its guest, who can read it but not change anything about it', async () => {
  const b = await paying(alice.id, await hotel(1));
  await pay(b);
  const mine = (await call(alice.token, 'GET', `bookings?ref=eq.${b.ref}&select=id,ref,status,payment_status,total_usd`)).data[0];
  assert.deepEqual([mine.status, mine.payment_status, mine.total_usd], ['confirmed', 'paid', 200]);
  for (const other of [bob, owner]) assert.deepEqual((await call(other.token, 'GET', `bookings?ref=eq.${b.ref}&select=id`)).data, []);
  // No status, price, payment state or refund can be written by anybody's browser.
  for (const who of [alice, bob]) {
    for (const change of [{ status: 'cancelled' }, { status: 'confirmed' }, { total_usd: 1 }, { payment_status: 'refunded' }, { payment_status: 'paid' }, { hold_expires_at: '2030-01-01' }]) {
      assert.equal((await call(who.token, 'PATCH', `bookings?ref=eq.${b.ref}`, change)).status, 403, JSON.stringify(change));
    }
    assert.equal((await call(who.token, 'DELETE', `bookings?ref=eq.${b.ref}`)).status, 403);
  }
  assert.equal((await call(alice.token, 'POST', 'bookings', { room_id: 1, guest_name: 'x', check_in: day(1), check_out: day(2), total_usd: 1 })).status, 403);
  // What belongs to Stripe is for the server only.
  for (const column of ['stripe_url', 'stripe_session_id', 'stripe_payment_intent', 'stripe_refund_id', 'idempotency_key', '*']) {
    assert.equal((await call(alice.token, 'GET', `bookings?select=${column}`)).status, 403, column);
  }
});

test("the server's functions are closed to every browser", async () => {
  const b = await paying(bob.id, await hotel(1));
  const calls = {
    hold_room: { p_guest: alice.id, p_hotel: 1, p_in: day(1), p_out: day(2), p_expected: 113, p_key: alice.id },
    get_booking: { p_guest: bob.id, p_ref: b.ref }, release_hold: { p_guest: bob.id, p_ref: b.ref }, confirm_demo: { p_guest: bob.id, p_ref: b.ref },
    attach_session: { p_ref: b.ref, p_session: 'x', p_url: 'x' }, cancel_booking: { p_guest: bob.id, p_ref: b.ref },
    settle_payment: { p_event: null, p_ref: b.ref, p_session: b.session, p_intent: 'pi', p_amount: b.amount_cents, p_currency: 'usd' },
    session_expired: { p_event: null, p_ref: b.ref, p_session: b.session }, refund_result: { p_event: null, p_ref: b.ref, p_attempt: 1, p_refund: 'x', p_status: 'succeeded' },
    ask_stripe: { p_ref: b.ref }, next_refund: {}, stripe_down: {}, report_stripe_down: {}, expire_holds: {}, server: { p_key: 'guess', p_call: 'get_booking', p: { guest: bob.id, ref: b.ref } },
  };
  for (const who of [null, alice, bob]) {
    for (const [name, args] of Object.entries(calls)) assert.ok([401, 403].includes((await call(who?.token, 'POST', `rpc/${name}`, args)).status), name);
    for (const table of ['server_key', 'stripe_events', 'payment_state']) assert.ok([401, 403].includes((await call(who?.token, 'GET', table)).status), table);
  }
  assert.equal((await call(alice.token, 'POST', 'rpc/book_hotel', { p_hotel: 1, p_in: day(1), p_out: day(2) })).status, 404, 'the old way around the payment is gone');
});

test('everybody can see what is free, and nobody who is staying', async () => {
  const where = await hotel(1);
  const stay = { p_hotel: Number(where), p_in: day(10), p_out: day(12) };
  assert.equal((await call(null, 'POST', 'rpc/rooms_free', stay)).data, 1);
  await hold(bob.id, where).then((r) => assert.ok(['held', 'other_hold'].includes(r.code)));
  await admin.query("update checkinn.bookings set status = 'cancelled' where guest_id = $1 and status = 'held'", [bob.id]);
  assert.equal((await hold(bob.id, where)).code, 'held');
  assert.equal((await call(null, 'POST', 'rpc/rooms_free', stay)).data, 0);
  assert.ok(Date.parse((await call(null, 'POST', 'rpc/held_until', stay)).data) > Date.now());
  assert.deepEqual((await call(null, 'POST', 'rpc/sold_out_nights', { p_hotel: Number(where), p_from: day(9), p_to: day(13) })).data, [day(10), day(11)]);
  assert.deepEqual((await call(null, 'POST', 'rpc/free_near', stay)).data.toSorted(), [day(7), day(8), day(12)]);
});

test('only owners add hotels, which stay private and unlisted', async () => {
  const hotel = { name: 'Test Inn', location: 'Lahore, Pakistan', price_usd: 50, room_count: 2 };
  assert.equal((await call(alice.token, 'POST', 'hotels', hotel)).status, 403);
  assert.equal((await call(owner.token, 'POST', 'hotels', { ...hotel, listed: true })).status, 403);
  assert.equal((await call(owner.token, 'POST', 'hotels', { ...hotel, owner_id: owner2.id })).status, 403);
  assert.equal((await call(owner.token, 'POST', 'hotels', { ...hotel, price_usd: -1 })).status, 400);
  const mine = (await call(owner.token, 'POST', 'hotels', hotel)).data[0];
  assert.equal((await call(owner.token, 'GET', `rooms?hotel_id=eq.${mine.id}`)).data.length, 2);
  for (const other of [null, bob.token, owner2.token]) {
    assert.deepEqual((await call(other, 'GET', `hotels?id=eq.${mine.id}`)).data, []);
  }
  assert.equal((await hold(bob.id, mine.id)).code, 'no_hotel');
  assert.equal((await call(bob.token, 'POST', 'rpc/rooms_free', { p_hotel: mine.id, p_in: day(1), p_out: day(2) })).data, 0);
  assert.deepEqual((await call(owner2.token, 'DELETE', `hotels?id=eq.${mine.id}`)).data, []);
  assert.deepEqual((await call(owner.token, 'PATCH', `hotels?id=eq.${hotels[0].id}`, { price_usd: 1 })).data, []);
  assert.equal((await call(owner.token, 'DELETE', `hotels?id=eq.${mine.id}`)).data.length, 1);
});

test('roles cannot be changed, and an owner sees stays at their own hotel', async () => {
  assert.equal((await call(alice.token, 'PATCH', `profiles?id=eq.${alice.id}`, { role: 'owner' })).status, 403);
  await call(alice.token, 'POST', 'rpc/create_profile', { p_username: 'Alice Two', p_role: 'owner' });
  assert.equal((await call(alice.token, 'GET', 'profiles')).data[0].role, 'guest');
  assert.equal((await call(owner.token, 'GET', 'bookings?select=guest_name')).data[0].guest_name, 'Sample guest');
});

test('the hotel limit holds under parallel requests, and an owner cannot delete a hotel with a paid stay', async () => {
  const inn = { name: 'Test Inn', location: 'Lahore, Pakistan', price_usd: 50, room_count: 1 };
  await Promise.all(Array.from({ length: 15 }, () => call(owner2.token, 'POST', 'hotels', inn)));
  const mine = (await call(owner2.token, 'GET', `hotels?owner_id=eq.${owner2.id}&name=eq.Test Inn`)).data;
  assert.equal(mine.length, 9, 'ten with the sample hotel');
  await pay(await paying(owner2.id, mine[0].id, { total: 100 }));
  const refused = await call(owner2.token, 'DELETE', `hotels?id=eq.${mine[0].id}`);
  assert.deepEqual([refused.status, refused.data.code, refused.data.details], [400, 'P0001', 'has_stays']);
  assert.equal((await call(owner2.token, 'PATCH', `hotels?id=eq.${mine[0].id}`, { bookable: false })).data[0].bookable, false);
  assert.equal((await call(owner2.token, 'DELETE', `hotels?id=eq.${mine[1].id}`)).data.length, 1);
});
