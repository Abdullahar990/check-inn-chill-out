// Dates are 'YYYY-MM-DD' calendar strings, as <input type="date"> gives them.
// Arithmetic is done in UTC so daylight saving never changes a night count.
export const MAX_NIGHTS = 14;
const DAY = 864e5;
const utc = (iso) => Date.parse(`${iso}T00:00:00Z`);

export function today(now = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export const isDate = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(utc(iso)) && addDays(iso, 0) === iso;

// The database checks against the UTC date, which can be a day ahead of the local one.
export function firstNight(now = new Date()) {
  const local = today(now);
  const inUtc = utcToday(now);
  return local > inUtc ? local : inUtc;
}

// Refunds and check-in days follow the UTC date everywhere, as the database does.
export const utcToday = (now = new Date()) => now.toISOString().slice(0, 10);

export const addDays = (iso, days) => new Date(utc(iso) + days * DAY).toISOString().slice(0, 10);

export const nights = (checkIn, checkOut) => Math.round((utc(checkOut) - utc(checkIn)) / DAY) || 0;

export const totalPrice = (price, checkIn, checkOut) => price * nights(checkIn, checkOut);

// Mirrors the limits in checkinn.hold_room. Returns '' when the stay is fine.
export function stayError(checkIn, checkOut, now = firstNight()) {
  if (!isDate(checkIn) || !isDate(checkOut)) return 'Choose a check-in and a check-out date.';
  const count = nights(checkIn, checkOut);
  if (checkIn < now || checkIn > addDays(now, 365) || count < 1 || count > MAX_NIGHTS) {
    return `Choose a stay of 1 to ${MAX_NIGHTS} nights, starting today or later.`;
  }
  return '';
}
