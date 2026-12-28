import { isDate } from '../../../lib/dates';
import { Fail, guestRoute, readJson } from '../../../server/http';
import { checkout } from '../../../server/payments';
import { origin } from '../../../server/origin';

export const maxDuration = 30;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const whole = (n) => Number.isSafeInteger(n) && n > 0 && n < 1e9;

export const POST = guestRoute(async ({ id, guest, request }) => {
  const { hotel, in: from, out: to, total, key, mode } = await readJson(request);
  if (!whole(hotel) || !whole(total) || !isDate(from) || !isDate(to) || typeof key !== 'string' || !UUID.test(key)) throw new Fail('bad_request', 400);
  return checkout(id, guest, { hotel, in: from, out: to, total, key }, mode, origin(request));
});
