// Real parallel connections to the throwaway database that CI starts from supabase/migrations.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:54322/postgres';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(url).hostname), 'these tests change data: local databases only');
pg.types.setTypeParser(1082, (date) => date); // dates stay 'YYYY-MM-DD'

export const admin = new pg.Pool({ connectionString: url, max: 5 });
export const server = new pg.Pool({ connectionString: url, max: 25, options: '-c role=checkinn_server' });
export const close = () => Promise.all([admin.end(), server.end()]);

export const one = async (sql, args, pool = admin) => Object.values((await pool.query(sql, args)).rows[0] ?? {})[0];
export const row = async (ref) => (await admin.query('select * from checkinn.bookings where ref = $1', [ref])).rows[0];
export const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

// Calls a function as the server's role. Like the server, it tries again when Postgres asks for it.
export async function rpc(name, ...args) {
  for (let left = 3; ; left--) {
    try {
      return await one(`select checkinn.${name}(${args.map((_, i) => `$${i + 1}`).join(', ')})`, args, server);
    } catch (error) {
      if (!left || !['40P01', '40001', '23505'].includes(error.code)) throw error;
    }
  }
}

export async function guest(name = 'Test Guest') {
  const id = randomUUID();
  await admin.query('insert into auth.users (id, is_anonymous) values ($1, true)', [id]);
  await admin.query("insert into checkinn.profiles (id, username, role) values ($1, $2, 'guest')", [id, name]);
  return id;
}
export const guests = (n) => Promise.all(Array.from({ length: n }, (_, i) => guest(`Guest ${i}`)));

// A new public hotel for every test, so tests cannot get in each other's way.
export const hotel = (rooms = 1, price = 100) => one(`insert into checkinn.hotels (owner_id, listed, name, location, price_usd, room_count)
  values (null, true, 'Test Hotel', 'Testville', $1, $2) returning id`, [price, rooms]);

export const hold = (who, where, { from = 10, to = 12, total = (to - from) * 100, key = randomUUID() } = {}) =>
  rpc('hold_room', who, where, day(from), day(to), total, key);

// A booking whose guest is on the payment page.
export async function paying(who, where, stay) {
  const { code, booking } = await hold(who, where, stay);
  assert.equal(code, 'held');
  const session = `cs_test_${booking.ref}`;
  assert.equal(await rpc('attach_session', booking.ref, session, 'https://pay.example'), true);
  return { ...booking, session, intent: `pi_${booking.ref}` };
}
export const pay = (b, { event = null, amount = b.amount_cents, currency = 'usd', session = b.session, intent = b.intent } = {}) =>
  rpc('settle_payment', event, b.ref, session, intent, amount, currency);
export const endHold = (ref) => admin.query("update checkinn.bookings set hold_expires_at = now() - interval '1 second' where ref = $1", [ref]);
