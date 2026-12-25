// Pure helpers for what the screens show.
import { nights } from './dates.js';

export const CITIES = ['All', 'Cape Town', 'Sao Paulo', 'Paris'];

export const CATEGORIES = {
  house: 'Vacation homes', beach: 'Beaches', pool: 'Pools', hiking: 'Hiking',
  landmark: 'Landmarks', deals: 'Deals', food: 'Food and dining', bed: 'Accommodation',
};

export const cityOf = (hotel) => hotel.location.split(',')[0].trim();

export function filterHotels(hotels, { city = 'All', category, query = '' }) {
  const words = query.trim().toLowerCase();
  return hotels.filter((h) => (city === 'All' || cityOf(h) === city)
    && (!category || h.category === category)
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

export const plainRooms = (count) => `${count}${NBSP}${count === 1 ? 'room' : 'rooms'}`;

export const plainNights = (count) => `${count}${NBSP}${count === 1 ? 'night' : 'nights'}`;

export const plainStay = (checkIn, checkOut) =>
  `${plainDate(checkIn)} to ${plainDate(checkOut)}, ${plainNights(nights(checkIn, checkOut))}`;

// A supabase reply that means the database cannot be reached, as in loadHotels.
export const isAsleep = ({ error, status }) => !!error && (status === 0 || status >= 500);
