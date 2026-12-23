// A small in-memory Supabase that answers the calls this app makes, for tests without a server.
import { sampleHotels } from '../../src/data/sampleHotels.js';
import { addDays, nights } from '../../src/lib/dates.js';

export const LONG_HOTEL = 'LlanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogochGrandSpaAndResortHotel'.padEnd(80, 'x').slice(0, 80);
export const LONG_NAME = 'Maximilian_Featherstonehaugh_the_fortie4';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const problem = (message) => ({ status: 400, body: { code: 'P0001', message } });
const denied = { status: 401, body: { code: '42501', message: 'permission denied' } };

export function fakeSupabase({ longHotel = false } = {}) {
  const db = {
    hotels: sampleHotels.map((h) => ({ ...h, owner_id: null, listed: true })),
    profiles: new Map(),
    bookings: [],
  };
  let next = 100;
  if (longHotel) db.hotels.push({ ...db.hotels[0], id: next++, name: LONG_HOTEL });

  const hotel = (id) => db.hotels.find((h) => h.id === Number(id));
  const sees = (user, h) => h && (h.listed || h.owner_id === user);
  const taken = (hotelId, from, to) => db.bookings.filter((b) => b.hotel_id === hotelId && b.status === 'confirmed'
    && b.check_in < to && from < b.check_out);

  db.book = (guest, hotelId, from, to) => {
    const h = hotel(hotelId);
    const used = new Set(taken(h.id, from, to).map((b) => b.room));
    const room = Array.from({ length: h.room_count }, (_, i) => i + 1).find((n) => !used.has(n));
    if (!room) return null;
    const row = { id: next++, guest_id: guest, guest_name: db.profiles.get(guest)?.username ?? 'Sample guest', hotel_id: h.id, room,
      check_in: from, check_out: to, total_usd: h.price_usd * nights(from, to), status: 'confirmed' };
    db.bookings.push(row);
    return row.id;
  };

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
          price_usd: 65, room_count: 3, facilities: ['wifi', 'food'], image: '/pool-night.png' };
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
    book_hotel(user, { p_hotel, p_in, p_out }) {
      if (!db.profiles.has(user)) return denied;
      if (!sees(user, hotel(p_hotel))) return problem('This hotel is not available.');
      const id = db.book(user, p_hotel, p_in, p_out);
      return id ? { body: id } : problem('No rooms left for these dates.');
    },
  };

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
        db.hotels.push({ ...body, id: next++, owner_id: user, listed: false });
        return { status: 201 };
      }
      const mine = db.hotels.filter((h) => h.owner_id === user && match(params, h));
      if (method === 'PATCH') mine.forEach((h) => Object.assign(h, body));
      else {
        db.hotels = db.hotels.filter((h) => !mine.includes(h));
        db.bookings = db.bookings.filter((b) => !mine.some((h) => h.id === b.hotel_id));
      }
      return { status: 204 };
    },
    bookings(method, params, body, user) {
      if (!user) return denied;
      if (method === 'PATCH') {
        db.bookings.filter((b) => b.guest_id === user && match(params, b)).forEach((b) => Object.assign(b, body));
        return { status: 204 };
      }
      const owner = eq(params, 'rooms.hotels.owner_id');
      const rows = db.bookings.filter((b) => (owner ? hotel(b.hotel_id).owner_id === user : b.guest_id === user))
        .sort((a, b) => a.check_in.localeCompare(b.check_in));
      return { body: rows.map((b) => {
        const h = hotel(b.hotel_id);
        return { id: b.id, guest_name: b.guest_name, check_in: b.check_in, check_out: b.check_out, total_usd: b.total_usd, status: b.status,
          rooms: { number: b.room, hotel_id: h.id, hotels: { id: h.id, name: h.name, location: h.location, image: h.image, owner_id: h.owner_id } } };
      }) };
    },
  };

  // Rules that make matching requests fail: { match: /path/, how: 'abort' | 'hang' | status, times }
  const faults = [];
  db.fail = (match, how, times = Infinity) => faults.push({ match, how, times });
  db.heal = () => faults.splice(0);

  db.install = (page) => page.route(/\/(rest|auth)\/v1\//, async (route) => {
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
  });

  return db;
}
