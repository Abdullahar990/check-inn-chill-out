// Security tests against the real demo database. Uses only the public key:
//   NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=... npm run test:rls
import assert from 'node:assert/strict';
import { test, before } from 'node:test';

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
const book = (who, hotel, from, to) =>
  call(who?.token, 'POST', 'rpc/book_hotel', { p_hotel: hotel, p_in: day(from), p_out: day(to) });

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
  assert.ok([401, 403].includes((await book(null, hotels[0].id, 40, 41)).status));
  assert.ok([401, 403].includes((await call(null, 'DELETE', `hotels?id=eq.${hotels[0].id}`)).status));
});

test('a booking is private to its guest, who can only cancel it', async () => {
  const id = (await book(alice, hotels[0].id, 40, 42)).data;
  assert.ok(Number.isInteger(id));
  assert.equal((await call(alice.token, 'GET', `bookings?id=eq.${id}`)).data[0].total_usd, hotels[0].price_usd * 2);
  for (const other of [bob, owner]) {
    assert.deepEqual((await call(other.token, 'GET', `bookings?id=eq.${id}`)).data, []);
    assert.deepEqual((await call(other.token, 'PATCH', `bookings?id=eq.${id}`, { status: 'cancelled' })).data, []);
  }
  assert.equal((await call(alice.token, 'PATCH', `bookings?id=eq.${id}`, { total_usd: 1 })).status, 403);
  assert.equal((await call(alice.token, 'PATCH', `bookings?id=eq.${id}`, { status: 'cancelled' })).data[0].status, 'cancelled');
  assert.equal((await call(alice.token, 'PATCH', `bookings?id=eq.${id}`, { status: 'confirmed' })).status, 403);
  assert.equal((await call(alice.token, 'POST', 'bookings', { room_id: 1, guest_name: 'x', check_in: day(1), check_out: day(2), total_usd: 1 })).status, 403);
});

test('simultaneous requests cannot double-book the last rooms', async () => {
  const hotel = hotels.find((h) => h.room_count === 2);
  const start = 60 + Math.floor(Math.random() * 250);
  const results = await Promise.all(
    [alice, bob, alice, bob, alice, bob].map((who) => book(who, hotel.id, start, start + 2)));
  assert.equal(results.filter((r) => r.status === 200).length, 2);
  assert.ok(results.filter((r) => r.status !== 200).every((r) => r.data.message === 'No rooms left for these dates.'));
  assert.equal((await call(null, 'POST', 'rpc/rooms_free', { p_hotel: hotel.id, p_in: day(start), p_out: day(start + 1) })).data, 0);
  assert.equal((await call(null, 'POST', 'rpc/rooms_free', { p_hotel: hotel.id, p_in: day(start + 2), p_out: day(start + 3) })).data, 2);
});

test('bad dates are rejected', async () => {
  for (const [a, b] of [[-3, 1], [5, 5], [6, 5], [1, 20], [500, 501]]) {
    assert.equal((await book(alice, hotels[0].id, a, b)).status, 400, `${a}..${b}`);
  }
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
  assert.equal((await book(bob, mine.id, 1, 2)).status, 400);
  assert.deepEqual((await call(owner2.token, 'DELETE', `hotels?id=eq.${mine.id}`)).data, []);
  assert.deepEqual((await call(owner.token, 'PATCH', `hotels?id=eq.${hotels[0].id}`, { price_usd: 1 })).data, []);
  assert.equal((await call(owner.token, 'DELETE', `hotels?id=eq.${mine.id}`)).data.length, 1);
});

test('roles cannot be changed, and an owner sees stays at their own hotel', async () => {
  assert.equal((await call(alice.token, 'PATCH', `profiles?id=eq.${alice.id}`, { role: 'owner' })).status, 403);
  await call(alice.token, 'POST', 'rpc/create_profile', { p_username: 'Alice Two', p_role: 'owner' });
  assert.equal((await call(alice.token, 'GET', 'profiles')).data[0].role, 'guest');
  assert.equal((await call(owner.token, 'GET', 'bookings')).data[0].guest_name, 'Sample guest');
});

test('booking and hotel limits hold under parallel requests', async () => {
  await Promise.all(Array.from({ length: 15 }, (_, i) => book(bob, hotels[3].id, 100 + i * 3, 101 + i * 3)));
  assert.equal((await call(bob.token, 'GET', 'bookings?status=eq.confirmed')).data.length, 5);
  const hotel = { name: 'Test Inn', location: 'Lahore, Pakistan', price_usd: 50, room_count: 1 };
  await Promise.all(Array.from({ length: 15 }, () => call(owner2.token, 'POST', 'hotels', hotel)));
  assert.equal((await call(owner2.token, 'GET', `hotels?owner_id=eq.${owner2.id}`)).data.length, 10);
});
