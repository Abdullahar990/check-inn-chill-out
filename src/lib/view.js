// Pure helpers for what the screens show.
import { nights } from './dates.js';

export const CITIES = ['All', 'Cape Town', 'Sao Paulo', 'Paris'];

export const CATEGORIES = {
  house: 'Vacation homes', beach: 'Beaches', pool: 'Pools', hiking: 'Hiking',
  landmark: 'Landmarks', deals: 'Deals', food: 'Food and dining', bed: 'Accommodation',
};

export const cityOf = (hotel) => hotel.location.split(',')[0].trim();

export function filterHotels(hotels, { city = 'All', category, query = '', max = 0, facilities = [] }) {
  const words = query.trim().toLowerCase();
  return hotels.filter((h) => (city === 'All' || cityOf(h) === city)
    && (!category || h.category === category) && (!max || h.price_usd <= max) && facilities.every((f) => h.facilities.includes(f))
    && `${h.name} ${h.location}`.toLowerCase().includes(words));
}

// A date, or a number and its word, never breaks over two lines.
const NBSP = '\u00a0';

export function plainDate(iso) {
  const parts = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .formatToParts(new Date(`${iso}T00:00:00Z`));
  const get = (type) => parts.find((p) => p.type === type).value;
  return ['weekday', 'day', 'month', 'year'].map(get).join(NBSP);
}

// For narrow places: 'Wed 5 to Fri 7 Jan'
export function shortStay(checkIn, checkOut) {
  const day = (iso, month) => { const [w, d, m] = plainDate(iso).split(NBSP); return [w, d, month && m].filter(Boolean).join(NBSP); };
  return `${day(checkIn, checkIn.slice(0, 7) !== checkOut.slice(0, 7))} to ${day(checkOut, true)}`;
}

export const plainRooms = (count) => `${count}${NBSP}${count === 1 ? 'room' : 'rooms'}`;

export const plainNights = (count) => `${count}${NBSP}${count === 1 ? 'night' : 'nights'}`;

export const plainStay = (checkIn, checkOut) =>
  `${plainDate(checkIn)} to ${plainDate(checkOut)}, ${plainNights(nights(checkIn, checkOut))}`;

// A supabase reply that means the database cannot be reached, as in loadHotels.
export const isAsleep = ({ error, status }) => !!error && (status === 0 || status >= 500);

// The visitor's own clock.
export const plainTime = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export const plainMoney = (usd) => `$${usd.toLocaleString('en-US')}`;

export const SORTS = { suggested: 'Suggested', low: 'Lowest price', high: 'Highest price' };
export const PRICES = [75, 100, 150];
export const FACILITIES = { wifi: 'Wifi', spa: 'Spa', food: 'Food', telephone: 'Telephone', gym: 'Gym', kitchen: 'Kitchen' };

export const sortHotels = (hotels, sort) => (sort === 'low' || sort === 'high'
  ? hotels.toSorted((a, b) => (sort === 'low' ? 1 : -1) * (a.price_usd - b.price_usd)) : hotels);

// The filters as they stand in the address, and back. Unknown values are dropped.
export function readFilters(params) {
  const sort = params.get('sort'), city = params.get('city'), max = Number(params.get('max'));
  return {
    query: params.get('q') ?? '',
    city: CITIES.includes(city) ? city : 'All',
    sort: Object.hasOwn(SORTS, sort ?? '') ? sort : 'suggested',
    max: PRICES.includes(max) ? max : 0,
    facilities: (params.get('has') ?? '').split(',').filter((f) => Object.hasOwn(FACILITIES, f)),
  };
}
export function writeFilters({ query, city, sort, max, facilities }) {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  if (city !== 'All') params.set('city', city);
  if (sort !== 'suggested') params.set('sort', sort);
  if (max) params.set('max', max);
  if (facilities.length) params.set('has', facilities.join(','));
  return params;
}

const PAYMENTS = { paid: 'Paid with a test card', simulated: 'Demo payment, no money moved', refund_pending: 'Refund is being processed',
  refunded: 'Refunded in full', refund_failed: 'Refund is being processed' };
export const plainPayment = (payment) => PAYMENTS[payment] ?? 'Nothing was charged';

// upcoming (also being paid), past, or cancelled (also a hold that ran out)
export function tripGroup({ status, check_out: out, hold_expires_at: until }, today, now = Date.now()) {
  if (status === 'held') return Date.parse(until) > now ? 'upcoming' : 'cancelled';
  if (status !== 'confirmed') return 'cancelled';
  return out > today ? 'upcoming' : 'past';
}
