// Dates are 'YYYY-MM-DD' calendar strings, as <input type="date"> gives them.
// Arithmetic is done in UTC so daylight saving never changes a night count.
export const MAX_NIGHTS = 14;
const DAY = 864e5;
const utc = (iso) => Date.parse(`${iso}T00:00:00Z`);

export function today(now = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export const addDays = (iso, days) => new Date(utc(iso) + days * DAY).toISOString().slice(0, 10);

export const nights = (checkIn, checkOut) => Math.round((utc(checkOut) - utc(checkIn)) / DAY) || 0;

export const totalPrice = (price, checkIn, checkOut) => price * nights(checkIn, checkOut);

// Mirrors the limits in checkinn.book_hotel. Returns '' when the stay is fine.
export function stayError(checkIn, checkOut, now = today()) {
  if (!checkIn || !checkOut) return 'Choose a check-in and a check-out date.';
  const count = nights(checkIn, checkOut);
  if (checkIn < now || checkIn > addDays(now, 365) || count < 1 || count > MAX_NIGHTS) {
    return `Choose a stay of 1 to ${MAX_NIGHTS} nights, starting today or later.`;
  }
  return '';
}
