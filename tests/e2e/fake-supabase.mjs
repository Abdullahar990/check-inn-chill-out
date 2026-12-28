// A small in-memory Supabase, and this app's own /api, for tests of the screens without a server.
// The real /api with a real database is tested in tests/api and tests/e2e/pay.spec.mjs.
import { sampleHotels } from '../../src/data/sampleHotels.js';
import { addDays, nights } from '../../src/lib/dates.js';

export const LONG_HOTEL = 'LlanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogochGrandSpaAndResortHotel'.padEnd(80, 'x').slice(0, 80);
export const LONG_NAME = 'Maximilian_Featherstonehaugh_the_fortie4';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const problem = (message) => ({ status: 400, body: { code: 'P0001', message } });
const denied = { status: 401, body: { code: '42501', message: 'permission denied' } };

export function fakeSupabase({ longHotel = false } = {}) {
  const db = {
    hotels: sampleHotels.map((h) => ({ ...h, owner_id: null, listed: true, bookable: true })),
    profiles: new Map(),
    bookings: [],
    payments: 'test', // 'demo' when Stripe is down, 'off' when nothing answers
    now: () => Date.now(),
    calls: [], // every POST to /api, with its body
  };
  let next = 100;
  if (longHotel) db.hotels.push({ ...db.hotels[0], id: next++, name: LONG_HOTEL });

  const hotel = (id) => db.hotels.find((h) => h.id === Number(id));
  const sees = (user, h) => h && (h.listed || h.owner_id === user);
  const live = (b) => b.status === 'held' && Date.parse(b.hold_expires_at) > db.now();
  const taken = (hotelId, from, to) => db.bookings.filter((b) => b.hotel_id === hotelId && (b.status === 'confirmed' || live(b))
    && b.check_in < to && from < b.check_out);

  db.book = (guest, hotelId, from, to, more = {}) => {
    const h = hotel(hotelId);
    const used = new Set(taken(h.id, from, to).map((b) => b.room));
    const room = Array.from({ length: h.room_count }, (_, i) => i + 1).find((n) => !used.has(n));
    if (!room) return null;
    const row = { id: next++, guest_id: guest, guest_name: db.profiles.get(guest)?.username ?? 'Sample guest', hotel_id: h.id, room,
      check_in: from, check_out: to, total_usd: h.price_usd * nights(from, to), status: 'confirmed',
      ref: `ABCDEF${String(next).padStart(6, '0')}`, payment_status: 'simulated', hold_expires_at: null, ...more };
    db.bookings.push(row);
    return row.id;
  };

  // Somebody else is paying for a room.
  db.hold = (guest, hotelId, from, to, minutes = 35) => db.book(guest, hotelId, from, to,
    { status: 'held', payment_status: 'unpaid', hold_expires_at: new Date(db.now() + minutes * 60e3).toISOString() });

  const session = (id) => {
    const exp = Math.floor(Date.now() / 1000) + 10 * 365 * 86400;
    const user = { id, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: '2027-01-01T00:00:00Z' };
    return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp, role: 'authenticated' })}.sig`,
      token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'fake', user };
  };

  const rpc = {
    create_profile(user, { p_username, p_role }) {
      if (!user) return denied;
      if (db.profiles.has(user)) return { status: 204 };
      db.profiles.set(user, { id: user, username: p_username.trim(), role: p_role });
      if (p_role === 'owner') {
        const sample = { id: next++, owner_id: user, listed: false, name: 'Sample Garden Inn', location: 'Lahore, Pakistan', category: 'pool',
          price_usd: 65, room_count: 3, bookable: true, facilities: ['wifi', 'food'], image: '/pool-night.png' };
        db.hotels.push(sample);
        // Dated from the real day, like the database; screenshot tests overwrite it.
        const today = new Date().toISOString().slice(0, 10);
        db.book(null, sample.id, addDays(today, 3), addDays(today, 5));
      }
      return { status: 204 };
    },
    rooms_free(user, { p_hotel, p_in, p_out }) {
      const h = hotel(p_hotel);
      return { body: sees(user, h) ? h.room_count - taken(h.id, p_in, p_out).length : 0 };
    },
    availability(user, { p_in, p_out }) {
      return { body: db.hotels.filter((h) => sees(user, h)).map((h) => ({ hotel_id: h.id, free: h.room_count - taken(h.id, p_in, p_out).length })) };
    },
    sold_out_nights(user, { p_hotel, p_from, p_to }) {
      const gone = [];
      for (let day = p_from; day <= p_to; day = addDays(day, 1)) if (taken(p_hotel, day, addDays(day, 1)).length >= hotel(p_hotel).room_count) gone.push(day);
      return { body: gone };
    },
    free_near(user, { p_hotel, p_in, p_out }) {
      const today = new Date(db.now()).toISOString().slice(0, 10);
      const near = [1, -1, 2, -2, 3, -3, 4, 5].filter((k) => addDays(p_in, k) >= today
        && taken(p_hotel, addDays(p_in, k), addDays(p_out, k)).length < hotel(p_hotel).room_count);
      return { body: near.slice(0, 3).map((k) => addDays(p_in, k)) };
    },
    held_until(user, { p_hotel, p_in, p_out }) {
      const until = taken(p_hotel, p_in, p_out).filter(live).map((b) => b.hold_expires_at).sort()[0];
      return { body: until ?? null };
    },
  };

  // The app's own server. `db.refuse` lines up answers that a test wants instead.
  const refusals = [];
  db.refuse = (code, extra = {}, status = 409) => refusals.push({ status, body: { code, id: 'test1234', ...extra } });
  const no = (code, status = 409, extra = {}) => ({ status, body: { code, id: 'test1234', ...extra } });
  const own = (user, ref) => db.bookings.find((b) => b.ref === ref && b.guest_id === user);
  const shown = (b) => ({ ref: b.ref, status: b.status, payment: b.payment_status, hotel: b.hotel_id, name: hotel(b.hotel_id).name, room: b.room,
    in: b.check_in, out: b.check_out, total: b.total_usd, until: b.hold_expires_at, now: new Date(db.now()).toISOString(),
    ...(b.status === 'held' && { url: `/fake-pay?ref=${b.ref}` }) });
  const api = {
    checkout(user, body) {
      const stay = [body.hotel, body.in, body.out];
      const same = (b) => b.guest_id === user && b.hotel_id === body.hotel && b.check_in === body.in && b.check_out === body.out;
      const total = hotel(body.hotel).price_usd * nights(body.in, body.out);
      const again = db.bookings.find((b) => same(b) && live(b));
      if (again) return { body: { ref: again.ref, url: `/fake-pay?ref=${again.ref}` } };
      if (db.payments === 'demo' && body.mode !== 'demo') return no('demo_offered');
      if (total !== body.total) return no('price_changed', 409, { total });
      if (db.bookings.some((b) => same(b) && b.status === 'confirmed')) return no('already_booked');
      const until = rpc.held_until(user, { p_hotel: body.hotel, p_in: body.in, p_out: body.out }).body;
      const id = db.payments === 'demo' ? db.book(user, ...stay) : db.hold(user, ...stay);
      if (!id) return until ? no('last_room_held', 409, { free_at: until }) : no('sold_out');
      const { ref } = db.bookings.find((b) => b.id === id);
      return { body: db.payments === 'demo' ? { ref, done: true } : { ref, url: `/fake-pay?ref=${ref}` } };
    },
    confirm: (user, b) => { if (b.status === 'held' && !live(b)) b.status = 'expired'; return { body: shown(b) }; },
    release: (user, b) => { if (b.status === 'held') b.status = 'cancelled'; return { body: shown(b) }; },
    cancel(user, b) {
      if (b.status === 'confirmed') Object.assign(b, { status: 'cancelled', payment_status: b.payment_status === 'paid' ? db.refund ?? 'refunded' : b.payment_status });
      return { body: shown(b) };
    },
  };
  // The payment page: another site in real life, two links here.
  const payPage = (ref) => `<!doctype html><html lang="en"><title>Pay</title><main><h1>Fake payment page</h1>
    <a href="/fake-pay?ref=${ref}&paid=1">Pay now</a> <a href="/Booking?ref=${ref}&left=1">Back to the shop</a></main></html>`;

  const eq = (params, key) => params.get(key)?.replace(/^eq\./, '');
  const match = (params, row) => [...params].every(([key, value]) => !value.startsWith('eq.') || !(key in row) || String(row[key]) === value.slice(3));

  const tables = {
    profiles(method, params, body, user) {
      const own = db.profiles.get(user);
      if (!user) return denied;
      if (method === 'GET') return { body: own ? [{ username: own.username, role: own.role }] : [] };
      Object.assign(own, body);
      return { status: 204 };
    },
    hotels(method, params, body, user) {
      if (method === 'GET') return { body: db.hotels.filter((h) => sees(user, h) && match(params, h)) };
      if (method === 'POST') {
        if (db.profiles.get(user)?.role !== 'owner') return denied;
        if (db.hotels.filter((h) => h.owner_id === user).length >= 10) return problem('You can add up to 10 hotels in this demo.');
        db.hotels.push({ ...body, id: next++, owner_id: user, listed: false, bookable: true });
        return { status: 201 };
      }
      const mine = db.hotels.filter((h) => h.owner_id === user && match(params, h));
      if (method === 'PATCH') mine.forEach((h) => Object.assign(h, body));
      else {
        if (db.bookings.some((b) => b.payment_status === 'paid' && mine.some((h) => h.id === b.hotel_id))) {
          return { status: 400, body: { code: 'P0001', details: 'has_stays', message: 'This hotel has stays that are paid or still to come, so it cannot be deleted. Stop taking bookings instead.' } };
        }
        db.hotels = db.hotels.filter((h) => !mine.includes(h));
        db.bookings = db.bookings.filter((b) => !mine.some((h) => h.id === b.hotel_id));
      }
      return { status: 204 };
    },
    bookings(method, params, body, user) {
      if (!user) return denied;
      if (method !== 'GET') return denied; // stays change through /api only
      const owner = eq(params, 'rooms.hotels.owner_id');
      const rows = db.bookings.filter((b) => (owner ? hotel(b.hotel_id).owner_id === user : b.guest_id === user))
        .sort((a, b) => a.check_in.localeCompare(b.check_in));
      return { body: rows.map((b) => {
        const h = hotel(b.hotel_id);
        return { id: b.id, guest_name: b.guest_name, check_in: b.check_in, check_out: b.check_out, total_usd: b.total_usd, status: b.status, ref: b.ref, payment_status: b.payment_status, hold_expires_at: b.hold_expires_at,
          rooms: { number: b.room, hotel_id: h.id, hotels: { id: h.id, name: h.name, location: h.location, image: h.image, owner_id: h.owner_id } } };
      }) };
    },
  };

  // Rules that make matching requests fail: { match: /path/, how: 'abort' | 'hang' | status, times }
  const faults = [];
  db.fail = (match, how, times = Infinity) => faults.push({ match, how, times });
  db.heal = () => faults.splice(0);

  async function answerApi(route) {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice(5);
    const fault = faults.find((f) => f.times > 0 && f.match.test(`api/${path}`));
    if (fault) {
      fault.times--;
      if (fault.how === 'hang') return;
      return fault.how === 'abort' ? route.abort() : route.fulfill({ status: fault.how, json: { code: 'unknown', id: 'test1234' } });
    }
    if (path === 'health') return route.fulfill({ json: { ok: db.payments !== 'off', payments: db.payments } });
    const token = request.headers().authorization?.split('.')[1];
    const user = token && JSON.parse(Buffer.from(token, 'base64url')).sub;
    const body = JSON.parse(request.postData() || '{}');
    db.calls.push({ path, body });
    let reply = refusals.shift();
    if (!reply && !db.profiles.has(user)) reply = no('signed_out', 401);
    if (!reply && path === 'checkout') reply = api.checkout(user, body);
    if (!reply) {
      const [, ref, what] = path.split('/');
      const b = own(user, ref);
      reply = b ? api[what](user, b) : no('not_found', 404);
    }
    return route.fulfill({ status: reply.status ?? 200, json: reply.body });
  }
  const answerPay = (route) => {
    const params = new URL(route.request().url()).searchParams;
    const b = db.bookings.find((x) => x.ref === params.get('ref'));
    if (!params.has('paid')) return route.fulfill({ contentType: 'text/html', body: payPage(b.ref) });
    if (!db.lateWebhook) Object.assign(b, { status: 'confirmed', payment_status: 'paid' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace('/Booking?ref=${b.ref}&back=1')</script>` });
  };

  const answerSupabase = async (route) => {
    const request = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    const path = url.pathname.replace(/^.*\/(rest|auth)\/v1\//, '$1/');
    const fault = faults.find((f) => f.times > 0 && f.match.test(path + url.search));
    if (fault) {
      fault.times--;
      if (fault.how === 'abort') return route.abort();
      if (fault.how === 'hang') return; // never answered
      return route.fulfill({ status: fault.how, headers: cors, json: { message: 'broken' } });
    }
    const token = request.headers().authorization?.split('.')[1];
    const user = token ? JSON.parse(Buffer.from(token, 'base64url')).sub : undefined;
    const body = request.postData() ? JSON.parse(request.postData()) : {};
    let reply;
    if (path === 'auth/signup') reply = { body: session(`00000000-0000-4000-8000-${String(next++).padStart(12, '0')}`) };
    else if (path.startsWith('auth/')) reply = { status: 204 };
    else if (path.startsWith('rest/rpc/')) reply = rpc[path.slice(9)](user, body);
    else reply = tables[path.slice(5)](request.method(), url.searchParams, body, user);
    const { status = 200, body: json } = reply;
    return route.fulfill({ status, headers: cors, ...(json !== undefined && { json }) });
  };

  db.install = async (page) => {
    await page.route(/\/(rest|auth)\/v1\//, answerSupabase);
    await page.route(/\/api\//, answerApi);
    await page.route(/\/fake-pay\?/, answerPay);
  };

  return db;
}
