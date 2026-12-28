// Everything that can go wrong around a payment, as the visitor sees it. The rules themselves are tested in tests/api and tests/db.
import { expectAccessible, expectLayout } from '../checks.mjs';
import { expect, payNow, setDates, sheet, start, stay, test } from './fixtures.mjs';

// The browser logs every refused request; these tests ask for them.
test.use({ allow: /Failed to load resource|^(400|401|404|409|500|503) http|NetworkError|access control|ERR_FAILED|Cross-Origin Request Blocked/i });
const d = stay();
const review = async (page, id = 3) => { await start(page); await page.goto(`/Payment?id=${id}&in=${d.in}&out=${d.out}`); await expect(sheet(page)).toContainText('Test payment.'); };
const pay = (page) => sheet(page).getByRole('button', { name: /^(Pay \$|Try again)/ }).click();
const problem = (page) => sheet(page).getByRole('alert');
const guest = (db) => [...db.profiles.keys()][0];
const checkouts = (db) => db.calls.filter((c) => c.path === 'checkout');
// Each of these screens has to be sound in both colours.
async function sound(page) {
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await expectLayout(page);
    await expectAccessible(page);
  }
}
const inAnHour = () => new Date(Date.now() + 20 * 60e3).toISOString();
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

test('the last room is being paid by someone else: when it may be free, other dates, other hotels', async ({ page, db }) => {
  await review(page);
  const until = inAnHour();
  for (let i = 0; i < 2; i++) db.book(null, 3, d.in, d.out, { status: 'held', payment_status: 'unpaid', hold_expires_at: until });
  await pay(page);
  await expect(problem(page)).toHaveText(`Someone is paying for the last room. It may be free again at ${clock(until)}.`);
  await expect(sheet(page).getByRole('region', { name: 'Nearest free dates' }).getByRole('button')).toHaveCount(3);
  await expect(sheet(page).getByRole('region', { name: 'Similar hotels' })).toContainText('Canal Kitchen Stay');
  await sound(page);
  await sheet(page).getByRole('region', { name: 'Nearest free dates' }).getByRole('button').first().click();
  await expect(sheet(page)).toContainText('2 of 2 rooms free');
});

test('sold out in this moment: the same two offers', async ({ page, db }) => {
  await review(page);
  for (let i = 0; i < 2; i++) db.book(null, 3, d.in, d.out);
  await pay(page);
  await expect(problem(page)).toHaveText('These dates have just sold out.');
  await sheet(page).getByRole('button', { name: /^Canal Kitchen Stay/ }).click();
  await expect(sheet(page).getByRole('heading', { name: 'Canal Kitchen Stay' })).toBeVisible();
  await expect(page).toHaveURL(`/Details?id=7&in=${d.in}&out=${d.out}`);
});

test('the hotel page says it too, before anybody tries', async ({ page, db }) => {
  for (let i = 0; i < 2; i++) db.hold(null, 3, d.in, d.out);
  await page.goto(`/Details?id=3&in=${d.in}&out=${d.out}`);
  await expect(sheet(page)).toContainText('Someone is paying for the last room. It may be free again at');
  await expect(sheet(page).getByRole('button', { name: 'Reserve' })).toHaveCount(0);
});

test('Enter twice and a double click: one booking, one payment', async ({ page, db }) => {
  await review(page);
  await sheet(page).getByRole('button', { name: /^Pay \$/ }).dblclick();
  await expect(page.getByRole('heading', { name: 'Fake payment page' })).toBeVisible();
  expect(new Set(checkouts(db).map((c) => c.body.key)).size).toBe(1);
  expect(db.bookings).toHaveLength(1);
});

test('the connection breaks: the truth, and the same key on the next try', async ({ page, db }) => {
  await review(page);
  db.fail(/api\/checkout/, 'abort', 1);
  const keys = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/checkout')) keys.push(r.postDataJSON().key); });
  await pay(page);
  await expect(problem(page)).toContainText('you will not get a second booking or be charged twice');
  await pay(page);
  await expect(page.getByRole('heading', { name: 'Fake payment page' })).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
});

test('the price has changed: old and new total, and only the new one is paid', async ({ page, db }) => {
  await review(page);
  db.hotels.find((h) => h.id === 3).price_usd = 60;
  await pay(page);
  await expect(problem(page)).toContainText('The price has changed');
  await expect(sheet(page).locator('dd.sum')).toHaveText('$104 $120');
  await expect(sheet(page)).toContainText('$60 for 2 nights');
  await sound(page);
  await sheet(page).getByRole('button', { name: 'Pay $120' }).click();
  await expect(page.getByRole('heading', { name: 'Fake payment page' })).toBeVisible();
  expect(checkouts(db).map((c) => c.body.total)).toEqual([104, 120]);
});

test('the page was open overnight: refused, with the next valid dates', async ({ page, db }) => {
  await review(page);
  const first = stay(1).in;
  db.refuse('bad_dates', { first });
  await pay(page);
  await expect(problem(page)).toContainText('Choose a stay of 1 to 14 nights, starting');
  await sheet(page).getByRole('button', { name: 'Choose new dates' }).click();
  await expect(page).toHaveURL(new RegExp(`/Details\\?id=3&in=${first}`));
  await expect(sheet(page).getByRole('button', { name: 'Reserve' })).toBeEnabled();
});

test('leaving the payment page by its link: nothing charged, the room is free, the dates are kept', async ({ page, db }) => {
  await review(page);
  await pay(page);
  await page.getByRole('link', { name: 'Back to the shop' }).click();
  await expect(page.getByRole('heading', { name: 'Payment cancelled' })).toBeVisible();
  await expect(page.getByText('Nothing was charged, and the room is free again.')).toBeVisible();
  await expect(page).toHaveURL(/\/Booking\?ref=[0-9A-F]{12}$/);
  await sound(page);
  await page.getByRole('button', { name: 'Try again with these dates' }).click();
  await expect(page).toHaveURL(`/Details?id=3&in=${d.in}&out=${d.out}`);
  // Wanting the same stay again is a new booking, so the old key is not enough.
  db.refuse('key_used');
  await sheet(page).getByRole('button', { name: 'Reserve' }).click();
  await pay(page);
  await expect(page.getByRole('heading', { name: 'Fake payment page' })).toBeVisible();
  const [, before, fresh] = checkouts(db).map((c) => c.body.key);
  expect(before).not.toBe(fresh);
});

test('the tab was closed or Back pressed: Trips offers to finish the payment', async ({ page }) => {
  await review(page);
  await pay(page);
  await expect(page.getByRole('heading', { name: 'Fake payment page' })).toBeVisible();
  await page.goBack();
  await expect(sheet(page).getByRole('button', { name: /^Pay \$/ })).toBeEnabled();
  await page.goto('/UserInfo');
  await expect(page.locator('.trip')).toContainText('Not paid yet, held until');
  await page.getByRole('link', { name: /Finish payment/ }).click();
  await expect(page.getByRole('heading', { name: 'Finish your payment' })).toBeVisible();
  await expect(page.locator('.countdown')).toHaveText(/^3[45]:\d\d$/);
  await sound(page);
  await page.getByRole('link', { name: 'Finish payment' }).click();
  await page.getByRole('link', { name: 'Pay now' }).click();
  await expect(page.getByRole('heading', { name: 'You are booked' })).toBeVisible();
  await expect(page.locator('.steps [aria-current]')).toHaveText('Done');
});

test('the hold ends on screen, by the time of the server', async ({ page, db }) => {
  await start(page);
  db.hold(guest(db), 3, d.in, d.out, 0.06);
  await page.goto(`/Booking?ref=${db.bookings.at(-1).ref}`);
  await expect(page.getByRole('heading', { name: 'Your hold has ended' })).toBeVisible();
  await expect(page.getByText('Nothing was charged. You can try again with the same dates.')).toBeVisible();
  await sound(page);
  await page.getByRole('button', { name: 'Try again with these dates' }).click();
  await expect(page).toHaveURL(`/Details?id=3&in=${d.in}&out=${d.out}`);
});

test('back before the webhook: "Confirming your payment", then the result', async ({ page, db }) => {
  await review(page);
  await pay(page);
  db.lateWebhook = true;
  await page.getByRole('link', { name: 'Pay now' }).click();
  await expect(page.getByRole('heading', { name: 'Confirming your payment' })).toBeVisible();
  await expect.poll(() => db.calls.some((c) => c.path.endsWith('/confirm'))).toBe(true);
  Object.assign(db.bookings.at(-1), { status: 'confirmed', payment_status: 'paid' });
  await expect(page.getByRole('heading', { name: 'You are booked' })).toBeVisible();
});

test('paid too late and no room: refunded, and told plainly', async ({ page, db }) => {
  await start(page);
  db.book(guest(db), 3, d.in, d.out, { status: 'expired', payment_status: 'refunded' });
  await page.goto(`/Booking?ref=${db.bookings.at(-1).ref}`);
  await expect(page.getByRole('heading', { name: 'The room was gone' })).toBeVisible();
  await expect(page.getByText('The full amount goes back to your card.')).toBeVisible();
  await expect(page.locator('.facts')).toContainText('Refunded in full');
  await sound(page);
});

test('a refund that does not work yet: shown as being processed, and asked for again', async ({ page, db }) => {
  await review(page);
  await payNow(page);
  db.refund = 'refund_failed';
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await sheet(page).getByRole('button', { name: 'Cancel booking' }).click();
  await expect(page.getByRole('heading', { name: 'Booking cancelled' })).toBeVisible();
  await expect(page.locator('.facts')).toContainText('Refund is being processed');
  const before = db.calls.length;
  await page.goto('/UserInfo');
  await expect(page.locator('.trip')).toContainText('Refund is being processed');
  await expect.poll(() => db.calls.slice(before).filter((c) => c.path.endsWith('/confirm')).length).toBe(1);
});

test('the check-in day has come: no cancel button, and a refusal is explained', async ({ page, db }) => {
  await start(page);
  db.book(guest(db), 2, stay(0).in, stay(0, 2).out, { payment_status: 'paid' });
  await page.goto('/UserInfo');
  await expect(page.locator('.trip')).toContainText('Confirmed');
  await expect(page.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0);
  db.book(guest(db), 3, d.in, d.out, { payment_status: 'paid' });
  await page.reload();
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  db.refuse('started');
  await sheet(page).getByRole('button', { name: 'Cancel booking' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'can no longer be cancelled' })).toBeVisible();
});

test('the demo account has ended: a new one, and the dates are kept', async ({ page, db }) => {
  await review(page);
  db.profiles.clear();
  await pay(page);
  await expect(page).toHaveURL(`/signup?next=${encodeURIComponent(`/Payment?id=3&in=${d.in}&out=${d.out}`)}`);
  await page.getByLabel('Username').fill('Second Guest');
  await page.getByRole('button', { name: 'Start demo' }).click();
  await expect(page).toHaveURL(`/Payment?id=3&in=${d.in}&out=${d.out}`);
  await payNow(page);
});

test('Stripe is not available: a demo payment, labelled as one, only after the guest has seen it', async ({ page, db }) => {
  await review(page);
  db.payments = 'demo';
  await pay(page);
  await expect(problem(page)).toContainText('this is a demo payment. No card is needed.');
  await expect(sheet(page)).toContainText('Demo payment, no card needed.');
  await expect(sheet(page)).not.toContainText('4242');
  expect(db.bookings).toHaveLength(0);
  await sound(page);
  await sheet(page).getByRole('button', { name: 'Book with demo payment, $104' }).click();
  await expect(page.getByRole('heading', { name: 'You are booked' })).toBeVisible();
  await expect(page.locator('.facts')).toContainText('Demo payment, no money moved');
});

test("someone else's reference and a missing one: the same answer", async ({ page, db }) => {
  await start(page);
  db.book('somebody', 3, d.in, d.out);
  for (const ref of [db.bookings.at(-1).ref, 'NOSUCHBOOKIN', '']) {
    await page.goto(`/Booking?ref=${ref}`);
    await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible();
    await expect(page.getByText('There is no booking with this reference in your account.')).toBeVisible();
  }
  await sound(page);
});

test('an unknown error has a number and a way on', async ({ page, db }) => {
  await start(page);
  db.fail(/api\/bookings/, 500, 1);
  db.book(guest(db), 3, d.in, d.out);
  await page.goto(`/Booking?ref=${db.bookings.at(-1).ref}`);
  await expect(page.getByRole('main')).toContainText('note this number: test1234');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'You are booked' })).toBeVisible();
});

test('the database is asleep: sample data, and payments are off', async ({ page, db }) => {
  await start(page);
  db.fail(/rest\/hotels/, 503);
  await page.goto(`/Payment?id=3&in=${d.in}&out=${d.out}`);
  await expect(sheet(page)).toContainText('Booking is off.');
  await expect(sheet(page).getByRole('button', { name: /^Pay/ })).toBeDisabled();
});

test('other answers of the server are explained and lead on', async ({ page, db }) => {
  await review(page);
  for (const [code, words] of [['limit', 'You have 5 bookings'], ['too_many', 'Start a new demo account'], ['asleep', 'nothing was changed'], ['try_later', 'You will not be charged twice'], ['not_bookable', 'not taking bookings']]) {
    db.refuse(code);
    await pay(page);
    await expect(problem(page)).toContainText(words);
  }
  db.refuse('already_booked', { ref: 'ABCDEF000001' });
  await pay(page);
  await expect(problem(page)).toContainText('You have already booked this stay.');
  await sheet(page).getByRole('link', { name: 'Your trips' }).click();
  await expect(page).toHaveURL('/UserInfo');
});

test('owner: a hotel with paid stays is not deleted, and stops taking bookings instead', async ({ page, db }) => {
  await start(page, { role: 'owner' });
  const mine = db.hotels.at(-1);
  db.book(null, mine.id, d.in, d.out, { payment_status: 'paid' });
  db.book(null, mine.id, stay(0).in, stay(0, 2).out);
  await page.goto('/owner');
  const row = page.locator('.row-card');
  await expect(row.locator('.facts')).toHaveText(/Test payments\$130Demo payments\$260/);
  await expect(row).toContainText('Staying tonight');
  await row.getByRole('button', { name: /^Delete/ }).click();
  await sheet(page).getByRole('button', { name: 'Delete hotel' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'cannot be deleted' })).toBeVisible();
  await sound(page);
  await page.getByRole('alert').getByRole('button', { name: 'Stop taking bookings' }).click();
  await expect(row).toContainText('Not taking bookings.');
  await row.getByRole('button', { name: /^Take bookings again/ }).click();
  await expect(row).not.toContainText('Not taking bookings.');
});

test('trips: upcoming, past and cancelled, each with its payment', async ({ page, db }) => {
  await start(page);
  db.book(guest(db), 2, d.in, d.out, { payment_status: 'paid' });
  db.book(guest(db), 5, stay(-6).in, stay(-4).in);
  db.book(guest(db), 7, d.in, d.out, { status: 'cancelled', payment_status: 'refunded' });
  await page.goto('/UserInfo');
  for (const [name, words] of [['Upcoming', 'Paid with a test card'], ['Past', 'Demo payment, no money moved'], ['Cancelled', 'Refunded in full']]) {
    await expect(page.getByRole('region', { name })).toContainText(words);
    await expect(page.getByRole('region', { name }).locator('.trip')).toHaveCount(1);
  }
});

test('dates can be typed, and a stay over a sold-out night cannot be chosen', async ({ page, db }) => {
  for (let i = 0; i < 2; i++) db.book(null, 3, d.in, d.out);
  await page.goto(`/Details?id=3&in=${stay(8).in}&out=${stay(9).in}`);
  await setDates(page, { in: stay(9).in, out: stay(13).in });
  await expect(sheet(page)).toContainText('No room is free on these dates.');
});
