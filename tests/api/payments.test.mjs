// The whole way of a payment: the built app, a real local database and a fake Stripe. Never the live ones.
// Run after `npm run build` with a local Supabase:  npm run test:api
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { admin, close, day, endHold, hotel, row } from '../db/pool.mjs';
import { fakeStripe, WEBHOOK_SECRET } from './fake-stripe.mjs';

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL, apikey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
assert.match(supabase, /^http:\/\/(127\.0\.0\.1|localhost):/, 'local databases only');
const PORT = 3107, STRIPE = 3108, base = `http://127.0.0.1:${PORT}`;
const stripe = fakeStripe({ port: STRIPE, webhookUrl: `${base}/api/stripe/webhook` });
const serverKey = randomUUID();
let app, output = '', ann, bob, cat;

async function visitor(name) {
  const res = await fetch(`${supabase}/auth/v1/signup`, { method: 'POST', headers: { apikey, 'Content-Type': 'application/json' }, body: '{}' });
  const { access_token: token, user } = await res.json();
  assert.ok(token, `anonymous sign-in failed: ${res.status}`);
  await admin.query("insert into checkinn.profiles (id, username, role) values ($1, $2, 'guest')", [user.id, name]);
  return { token, id: user.id };
}
async function post(who, path, body) {
  const res = await fetch(`${base}/api/${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body ?? {}),
    headers: { 'Content-Type': 'application/json', ...(who && { Authorization: `Bearer ${who.token}` }) } });
  return { status: res.status, ...(await res.json()) };
}
const stay = (where, more = {}) => ({ hotel: Number(where), in: day(10), out: day(12), total: 200, key: randomUUID(), mode: 'test', ...more });
const checkout = (who, where, more) => post(who, 'checkout', stay(where, more));
const act = async (who, ref, what) => {
  // Stripe is asked every three seconds at most. The tests do not wait for that, but for the one about it.
  await admin.query('update checkinn.bookings set stripe_asked_at = null where ref = $1', [ref]);
  return post(who, `bookings/${ref}/${what}`);
};
const sessionOf = async (ref) => (await row(ref)).stripe_session_id;
const state = async (ref) => { const b = await row(ref); return b && `${b.status} ${b.payment_status}`; };
const made = () => stripe.requests.filter((r) => r.method === 'POST' && r.path === '/v1/checkout/sessions');
const until = async (check, what) => { for (let i = 0; i < 60; i++) { if (await check()) return; await new Promise((d) => setTimeout(d, 50)); } assert.fail(`never happened: ${what}`); };
// A paid booking, from the API to the webhook.
async function booked(who, more) {
  const { ref } = await checkout(who, await hotel(1), more);
  await stripe.pay(await sessionOf(ref));
  assert.equal(await state(ref), 'confirmed paid');
  return ref;
}

function startApp(env = {}) {
  output = '';
  app = spawn('npx', ['next', 'start', '-p', String(PORT), '-H', '127.0.0.1'], { detached: true, env: { ...process.env, VERCEL: '', CHECKINN_SERVER_KEY: serverKey,
    STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET, FAKE_STRIPE_URL: `http://127.0.0.1:${STRIPE}`, ...env } });
  for (const stream of [app.stdout, app.stderr]) stream.on('data', (text) => { output += text; });
  return until(async () => (await fetch(`${base}/api/health`).catch(() => null))?.ok, 'the app answers');
}
const stopApp = () => new Promise((done) => { app.once('exit', done); process.kill(-app.pid); });
const stripeUp = () => admin.query("update checkinn.payment_state set stripe_down_until = '-infinity'");

before(async () => {
  await admin.query("insert into checkinn.server_key (hash) values (sha256(convert_to($1, 'UTF8'))) on conflict (only_row) do update set hash = excluded.hash", [serverKey]);
  await stripe.start();
  await startApp();
  [ann, bob, cat] = await Promise.all([visitor('Ann'), visitor('Bob'), visitor('Cat')]);
});
after(async () => { await stopApp(); await stripe.stop(); await close(); });
beforeEach(async () => {
  Object.assign(stripe, { down: false, webhooks: true, refundStatus: 'succeeded', refundDelay: 0, refuse: null });
  await stripeUp();
  // Every test starts with guests who have no bookings.
  await admin.query('delete from checkinn.bookings where guest_id = any($1)', [[ann, bob, cat].map((v) => v.id)]);
  await admin.query('update checkinn.profiles set holds_started = 0');
});

test('pay: hold, payment page, webhook, booking', async () => {
  const r = await checkout(ann, await hotel(1));
  assert.match(r.url, /\/pay\/cs_test_/);
  const held = await row(r.ref);
  const session = stripe.sessions.get(held.stripe_session_id);
  assert.equal(session.amount_total, 20000);
  assert.equal(Math.round((+held.hold_expires_at - session.expires_at * 1000) / 60e3), 4, 'the hold outlives the payment page');
  assert.equal(session.success_url, `${base}/Booking?ref=${r.ref}&back=1`);
  await stripe.pay(session.id);
  assert.equal(await state(r.ref), 'confirmed paid');
});

test('two guests, last room, same second: one payment page, one clear answer', async () => {
  const where = await hotel(1);
  const results = await Promise.all([checkout(ann, where), checkout(bob, where)]);
  assert.equal(results.filter((r) => r.url).length, 1);
  const other = results.find((r) => !r.url);
  assert.equal(other.code, 'last_room_held');
  assert.ok(Date.parse(other.free_at) > Date.now());
});

test('five requests with one key, and one from a second tab: one booking, one session', async () => {
  const where = await hotel(3), body = stay(where), before = stripe.sessions.size;
  const results = await Promise.all(Array.from({ length: 5 }, () => post(ann, 'checkout', body)));
  assert.equal(new Set(results.map((r) => r.url)).size, 1, JSON.stringify(results));
  assert.equal((await checkout(ann, where)).url, results[0].url);
  assert.equal(stripe.sessions.size - before, 1);
  await stripe.pay(await sessionOf(results[0].ref));
  assert.deepEqual(await post(ann, 'checkout', body), { status: 200, ref: results[0].ref, done: true });
  assert.equal((await checkout(ann, where)).code, 'already_booked');
});

test('a hold whose request broke off is replaced, not stuck', async () => {
  const where = await hotel(1), body = stay(where);
  const old = (await admin.query('select checkinn.hold_room($1, $2, $3, $4, $5, $6) r', [ann.id, where, body.in, body.out, body.total, body.key])).rows[0].r.booking;
  await admin.query("update checkinn.bookings set hold_expires_at = now() + interval '20 minutes' where ref = $1", [old.ref]);
  assert.ok((await post(ann, 'checkout', body)).url);
});

test('a changed price is shown first', async () => {
  const where = await hotel(1, 120);
  const r = await checkout(ann, where);
  assert.deepEqual([r.status, r.code, r.total], [409, 'price_changed', 240]);
  assert.ok((await checkout(ann, where, { total: 240 })).url);
});

test('bad requests are refused with a fixed code, before anything happens', async () => {
  const where = await hotel(1), before = made().length;
  for (const bad of [{ in: 'x' }, { in: '2027-02-31' }, { total: -1 }, { total: 1.5 }, { total: '200' }, { hotel: null }, { key: 'abc' }, { key: undefined }, { key: [randomUUID()] }, { in: [day(10)] }]) {
    assert.deepEqual((({ status, code }) => [status, code])(await checkout(ann, where, bad)), [400, 'bad_request'], JSON.stringify(bad));
  }
  assert.equal((await post(ann, 'checkout', '{')).code, 'bad_request');
  assert.equal((await post(ann, 'checkout', 'null')).code, 'bad_request');
  assert.equal((await post(ann, 'checkout', JSON.stringify({ x: 'x'.repeat(3000) }))).status, 413);
  assert.deepEqual((({ code, first }) => [code, first])(await checkout(ann, where, { in: day(-2), out: day(1), total: 300 })), ['bad_dates', day(0)]);
  assert.equal(made().length, before);
});

test('without a valid sign-in nothing works', async () => {
  const ref = await booked(ann);
  for (const who of [null, { token: 'x' }, { token: apikey }]) {
    assert.deepEqual((({ status, code }) => [status, code])(await checkout(who, await hotel(1))), [401, 'signed_out']);
    for (const what of ['confirm', 'release', 'cancel']) assert.equal((await act(who, ref, what)).status, 401);
  }
  assert.equal(await state(ref), 'confirmed paid');
});

test("someone else's booking is the same as a missing one", async () => {
  const { ref } = await checkout(ann, await hotel(1));
  for (const what of ['confirm', 'release', 'cancel']) {
    for (const wanted of [ref, 'ABCDEF012345', 'x']) {
      const { status, code } = await act(bob, wanted, what);
      assert.deepEqual([status, code], [404, 'not_found'], `${what} ${wanted}`);
    }
  }
  assert.equal(await state(ref), 'held unpaid');
});

test('the return page settles the payment when the webhook never comes, and a late webhook changes nothing', async () => {
  stripe.webhooks = false;
  const { ref } = await checkout(ann, await hotel(1));
  assert.deepEqual((({ status, payment }) => [status, payment])(await act(ann, ref, 'confirm')), ['held', 'unpaid'], 'the address alone proves nothing');
  await stripe.pay(await sessionOf(ref));
  assert.equal(await state(ref), 'held unpaid');
  const r = await act(ann, ref, 'confirm');
  assert.deepEqual([r.status, r.payment, r.url], ['confirmed', 'paid', undefined]);
  assert.equal((await stripe.send(stripe.event('checkout.session.completed', stripe.sessions.get(await sessionOf(ref))))).status, 200);
  assert.equal(await state(ref), 'confirmed paid');
});

test('webhook: wrong or missing signature, changed body', async () => {
  const { ref } = await checkout(ann, await hotel(1));
  const session = { ...stripe.sessions.get(await sessionOf(ref)), payment_status: 'paid', payment_intent: 'pi_test_x' };
  const event = stripe.event('checkout.session.completed', session);
  assert.equal((await stripe.send(event, { secret: 'whsec_other' })).status, 400);
  assert.equal((await stripe.send(event, { signature: '' })).status, 400);
  assert.equal((await stripe.send(event, { signature: 't=1,v1=00' })).status, 400);
  assert.equal(await state(ref), 'held unpaid');
});

test('webhook: repeated and out of order', async () => {
  stripe.webhooks = false;
  const { ref } = await checkout(ann, await hotel(1));
  const id = await sessionOf(ref);
  await stripe.pay(id);
  const paid = stripe.event('checkout.session.completed', stripe.sessions.get(id));
  for (const status of await Promise.all([paid, paid, paid].map((e) => stripe.send(e).then((r) => r.status)))) assert.equal(status, 200);
  assert.equal((await stripe.send(stripe.event('checkout.session.expired', stripe.sessions.get(id)))).status, 200);
  assert.equal(await state(ref), 'confirmed paid');
  assert.equal(stripe.refunds.filter((r) => r.metadata.ref === ref).length, 0);
});

test('webhook: a live event, an unpaid one, one of another app and an unknown kind change nothing', async () => {
  const { ref } = await checkout(ann, await hotel(1));
  const session = { ...stripe.sessions.get(await sessionOf(ref)), payment_status: 'paid', payment_intent: 'pi_test_y' };
  for (const event of [stripe.event('checkout.session.completed', session, { livemode: true }),
    stripe.event('checkout.session.completed', { ...session, payment_status: 'unpaid' }),
    stripe.event('checkout.session.completed', { ...session, metadata: {} }), stripe.event('customer.created', { id: 'cus_1' })]) {
    assert.equal((await stripe.send(event)).status, 200);
  }
  assert.equal(await state(ref), 'held unpaid');
});

test('webhook: a wrong amount confirms nothing and goes back', async () => {
  stripe.webhooks = false;
  const { ref } = await checkout(ann, await hotel(1));
  const session = stripe.sessions.get(await sessionOf(ref));
  await stripe.pay(session.id);
  assert.equal((await stripe.send(stripe.event('checkout.session.completed', { ...session, amount_total: 1 }))).status, 200);
  assert.equal(await state(ref), 'held unpaid');
  assert.ok(stripe.refunds.some((r) => r.payment_intent === session.payment_intent));
});

test('late payment: another room if there is one, else the money back and the truth', async () => {
  stripe.webhooks = false;
  for (const rooms of [2, 1]) {
    const where = await hotel(rooms);
    const { ref } = await checkout(ann, where);
    const id = await sessionOf(ref);
    await endHold(ref);
    assert.ok((await checkout(bob, where)).url, 'the room went to the next guest');
    await stripe.pay(id);
    const r = await act(ann, ref, 'confirm');
    assert.deepEqual([r.status, r.payment], rooms === 2 ? ['confirmed', 'paid'] : ['expired', 'refunded']);
    assert.equal(stripe.refunds.filter((x) => x.metadata.ref === ref).length, rooms === 2 ? 0 : 1);
  }
});

test('a payment for a deleted account is refunded, and Stripe hears 200', async () => {
  stripe.webhooks = false;
  const gone = await visitor('Gone');
  const { ref } = await checkout(gone, await hotel(1));
  const id = await sessionOf(ref);
  await stripe.pay(id);
  await admin.query('delete from auth.users where id = $1', [gone.id]);
  const event = stripe.event('checkout.session.completed', stripe.sessions.get(id));
  for (let i = 0; i < 2; i++) assert.equal((await stripe.send(event)).status, 200);
  assert.equal(stripe.refunds.filter((r) => r.payment_intent === stripe.sessions.get(id).payment_intent).length, 1);
  assert.equal((await checkout(gone, await hotel(1))).code, 'signed_out');
});

test('giving up closes the payment page first and frees the room at once', async () => {
  const where = await hotel(1);
  const { ref } = await checkout(ann, where);
  const id = await sessionOf(ref);
  assert.equal((await act(ann, ref, 'release')).status, 'cancelled');
  assert.equal(stripe.sessions.get(id).status, 'expired');
  assert.ok((await checkout(bob, where)).url);
});

test('giving up after paying: the stay is booked, and nothing is thrown away', async () => {
  stripe.webhooks = false;
  const { ref } = await checkout(ann, await hotel(1));
  await stripe.pay(await sessionOf(ref));
  const r = await act(ann, ref, 'release');
  assert.deepEqual([r.status, r.payment], ['confirmed', 'paid']);
});

test('other dates: the first payment page closes, the second opens', async () => {
  const where = await hotel(1);
  const first = await checkout(ann, where);
  const id = await sessionOf(first.ref);
  const second = await checkout(ann, where, { in: day(11), out: day(13) });
  assert.ok(second.url);
  assert.equal(stripe.sessions.get(id).status, 'expired');
  assert.equal(await state(first.ref), 'cancelled unpaid');
});

test('cancel twice at once: one refund', async () => {
  const ref = await booked(ann);
  const results = await Promise.all([act(ann, ref, 'cancel'), act(ann, ref, 'cancel'), act(ann, ref, 'cancel')]);
  assert.ok(results.every((r) => r.status === 'cancelled'), JSON.stringify(results));
  await until(async () => await state(ref) === 'cancelled refunded', 'refunded');
  assert.equal(stripe.refunds.filter((r) => r.metadata.ref === ref).length, 1);
});

test('cancel while the payment goes through: a stay or a refund, never both', async () => {
  for (let i = 0; i < 5; i++) {
    const { ref } = await checkout(ann, await hotel(1));
    const id = await sessionOf(ref);
    await Promise.all([stripe.pay(id), act(ann, ref, 'release')]);
    await act(ann, ref, 'confirm');
    const refunds = stripe.refunds.filter((r) => r.metadata.ref === ref).length;
    const paid = stripe.sessions.get(id).payment_status === 'paid';
    assert.ok(({ 'confirmed paid': paid && !refunds, 'cancelled refunded': paid && refunds === 1, 'cancelled unpaid': !paid })[await state(ref)], `${await state(ref)} paid ${paid} refunds ${refunds}`);
    await admin.query('delete from checkinn.bookings where guest_id = $1', [ann.id]);
  }
});

test('from the check-in day on a stay is not cancelled', async () => {
  const ref = await booked(ann, { in: day(0), out: day(2) });
  assert.deepEqual((({ status, code }) => [status, code])(await act(ann, ref, 'cancel')), [409, 'started']);
  assert.equal(await state(ref), 'confirmed paid');
});

test('a refund that fails is kept and tried again safely', async () => {
  const ref = await booked(ann);
  stripe.refundStatus = 'failed';
  assert.equal((await act(ann, ref, 'cancel')).payment, 'refund_failed');
  stripe.refundStatus = 'pending';
  assert.equal((await act(ann, ref, 'cancel')).payment, 'refund_pending');
  const again = stripe.refunds.at(-1);
  await stripe.send(stripe.event('refund.updated', { ...again, status: 'succeeded' }));
  assert.equal(await state(ref), 'cancelled refunded');
  await stripe.send(stripe.event('refund.updated', { ...again, status: 'pending' }));
  assert.equal(await state(ref), 'cancelled refunded');
  assert.equal(stripe.refunds.filter((r) => r.metadata.ref === ref).length, 2);
});

test('Stripe does not answer a refund: the stay is cancelled, the refund waits and goes out later', async () => {
  const ref = await booked(ann);
  stripe.down = 'auth';
  assert.equal((await act(ann, ref, 'cancel')).payment, 'refund_pending');
  stripe.down = false;
  assert.equal((await act(ann, ref, 'confirm')).payment, 'refunded');
  assert.equal(stripe.refunds.filter((r) => r.metadata.ref === ref).length, 1);
});

test('a temporary failure asks Stripe to send the event again, and then the refund is made', async () => {
  stripe.webhooks = false;
  const where = await hotel(1);
  const { ref } = await checkout(ann, where);
  const id = await sessionOf(ref);
  await endHold(ref);
  await checkout(bob, where);
  await stripe.pay(id);
  const event = stripe.event('checkout.session.completed', stripe.sessions.get(id));
  stripe.down = 'auth';
  assert.equal((await stripe.send(event)).status, 500);
  assert.equal(await state(ref), 'expired refund_pending');
  stripe.down = false;
  assert.equal((await stripe.send(event)).status, 200);
  assert.equal(await state(ref), 'expired refunded');
});

test('nobody can use up the requests at Stripe by asking about one booking', async () => {
  const { ref } = await checkout(ann, await hotel(1));
  const asked = () => stripe.requests.filter((r) => r.method === 'GET').length;
  let before = asked();
  for (let i = 0; i < 20; i++) await post(ann, `bookings/${ref}/confirm`);
  assert.equal(asked() - before, 1);
  await act(ann, ref, 'release');
  before = asked();
  for (let i = 0; i < 5; i++) assert.equal((await act(ann, ref, 'confirm')).status, 'cancelled');
  assert.equal(asked(), before, 'a closed page is not asked about again');
  const other = await booked(ann);
  Object.assign(stripe, { refundStatus: 'pending', webhooks: false });
  await act(ann, other, 'cancel');
  const all = stripe.requests.length;
  for (let i = 0; i < 20; i++) await post(ann, `bookings/${other}/cancel`);
  assert.ok(stripe.requests.length - all <= 1);
});

test('a request that Stripe finds wrong is the problem of one guest, not of all', async () => {
  stripe.refuse = 'parameter_invalid';
  const r = await checkout(ann, await hotel(1));
  assert.deepEqual([r.status, r.code], [500, 'unknown']);
  assert.equal((await admin.query('select 1 from checkinn.bookings where guest_id = $1', [ann.id])).rowCount, 0, 'the room is free again');
  stripe.refuse = null;
  assert.ok((await checkout(bob, await hotel(1))).url);
});

test('a slow refund that is asked for twice ends as refunded', async () => {
  const ref = await booked(ann);
  stripe.refundDelay = 2500;
  const first = act(ann, ref, 'cancel');
  await new Promise((done) => setTimeout(done, 200));
  const second = await act(ann, ref, 'cancel');
  assert.equal(second.payment, 'refund_pending');
  assert.equal((await first).payment, 'refunded');
  assert.equal(await state(ref), 'cancelled refunded');
  assert.equal(stripe.refunds.filter((r) => r.metadata.ref === ref).length, 1);
});

test('a waiting refund goes out although its guest never comes back', async () => {
  const ref = await booked(ann);
  stripe.down = 'auth';
  await act(ann, ref, 'cancel');
  stripe.down = false;
  await admin.query("update checkinn.bookings set stripe_asked_at = now() - interval '6 minutes' where ref = $1", [ref]);
  await fetch(`${base}/api/health`);
  await until(async () => await state(ref) === 'cancelled refunded', 'refunded');
});

test('a refund whose news got lost is asked about', async () => {
  const ref = await booked(ann);
  Object.assign(stripe, { refundStatus: 'pending', webhooks: false });
  assert.equal((await act(ann, ref, 'cancel')).payment, 'refund_pending');
  stripe.refunds.at(-1).status = 'succeeded';
  assert.equal((await act(ann, ref, 'confirm')).payment, 'refunded');
});

for (const down of ['error', 'auth', 'hang']) {
  test(`Stripe is down (${down}): the room is free again and the demo payment is offered, by the server only`, async () => {
    const where = await hotel(1), before = made().length;
    // The visitor cannot ask for it while Stripe works.
    assert.equal((await checkout(bob, where, { mode: 'demo' })).code, 'card_needed');
    assert.equal((await admin.query("select 1 from checkinn.bookings where guest_id = $1", [bob.id])).rowCount, 0);
    stripe.down = down;
    const started = Date.now();
    const r = await checkout(ann, where);
    assert.deepEqual([r.status, r.code], [409, 'demo_offered']);
    assert.ok(Date.now() - started < 11_000, 'within ten seconds');
    assert.equal((await admin.query("select 1 from checkinn.bookings where guest_id = $1 and status = 'held'", [ann.id])).rowCount, 0);
    assert.deepEqual(await (await fetch(`${base}/api/health`)).json(), { ok: true, payments: 'demo' });
    const calls = made().length;
    assert.ok(calls > before);
    assert.equal((await checkout(ann, where)).code, 'demo_offered', 'the guest has to agree to a demo payment');
    const done = await checkout(ann, where, { mode: 'demo' });
    assert.equal(done.done, true);
    assert.equal(await state(done.ref), 'confirmed simulated');
    assert.equal(made().length, calls, 'Stripe is left alone');
    assert.deepEqual((({ status, payment }) => [status, payment])(await act(ann, done.ref, 'cancel')), ['cancelled', 'simulated']);
  });
}

test('no answer gives away an internal, and every problem has an id', async () => {
  const r = await act(bob, 'ABCDEF012345', 'cancel');
  assert.deepEqual(Object.keys(r).sort(), ['code', 'id', 'status']);
  const { ref } = await checkout(ann, await hotel(1));
  const shown = await act(ann, ref, 'confirm');
  assert.deepEqual(Object.keys(shown).sort(), ['hotel', 'in', 'name', 'now', 'out', 'payment', 'ref', 'room', 'status', 'total', 'until', 'url']);
  for (const secret of [serverKey, 'sk_test_fake', WEBHOOK_SECRET, ann.token, ann.id, 'Ann']) assert.ok(!output.includes(secret), 'nothing private in the logs');
});

test('a live key, or none, never starts a payment', async () => {
  for (const key of ['sk_live_abc', 'sk_test__live_x', 'rk_live_1', '']) {
    await stopApp();
    const before = stripe.requests.length;
    await startApp({ STRIPE_SECRET_KEY: key });
    assert.equal((await checkout(cat, await hotel(1))).code, 'demo_offered', key);
    assert.equal(stripe.requests.length, before);
  }
});
