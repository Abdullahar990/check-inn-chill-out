import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { admin, close, day, endHold, guest, guests, hold, hotel, one, pay, paying, row, rpc } from './pool.mjs';

after(close);
const state = async (ref) => { const b = await row(ref); return `${b.status} ${b.payment_status}`; };
const lapse = async (b) => { await endHold(b.ref); await rpc('session_expired', null, b.ref, b.session); };

test('a payment confirms once, however often and from wherever it is reported', async () => {
  const b = await paying(await guest(), await hotel(1));
  const event = `evt_${randomUUID()}`;
  const all = await Promise.all([null, null, event, event, event, `evt_${randomUUID()}`].map((e) => pay(b, { event: e })));
  assert.ok(all.every((r) => r.code === 'confirmed' && r.action === 'none'));
  assert.equal(await state(b.ref), 'confirmed paid');
  assert.equal(await one('select count(*)::int from checkinn.stripe_events where id = $1', [event]), 1);
});

test('a wrong amount, currency or session confirms nothing, and the money goes back', async () => {
  const b = await paying(await guest(), await hotel(1));
  for (const wrong of [{ amount: 1 }, { currency: 'eur' }, { session: 'cs_test_other' }, { session: null }]) {
    assert.deepEqual(await pay(b, wrong), { code: 'mismatch', action: 'refund_intent' });
    assert.equal(await state(b.ref), 'held unpaid');
  }
});

test('events in the wrong order: expired after paid changes nothing', async () => {
  const b = await paying(await guest(), await hotel(1));
  await pay(b, { event: `evt_${randomUUID()}` });
  await rpc('session_expired', `evt_${randomUUID()}`, b.ref, b.session);
  assert.equal(await state(b.ref), 'confirmed paid');
});

test('a late payment gets the same room, or another free one', async () => {
  const where = await hotel(2), [a, other] = await guests(2);
  const b = await paying(a, where);
  await lapse(b);
  const taken = (await hold(other, where)).booking;
  assert.equal(taken.room_id, b.room_id, 'the first room is gone');
  assert.equal((await pay(b)).action, 'none');
  assert.equal(await state(b.ref), 'confirmed paid');
  assert.notEqual((await row(b.ref)).room_id, b.room_id);
});

test('a late payment without a free room is refunded in full, and a repeated event asks for the same refund', async () => {
  const where = await hotel(1), [a, other] = await guests(2);
  const b = await paying(a, where), event = `evt_${randomUUID()}`;
  await lapse(b);
  await hold(other, where);
  for (const e of [event, event, null]) {
    const r = await pay(b, { event: e });
    assert.deepEqual([r.code, r.action, r.booking.refund_attempt, r.booking.stripe_payment_intent], ['expired', 'refund', 1, b.intent]);
  }
  await rpc('refund_result', null, b.ref, 1, 're_1', 'succeeded');
  assert.equal(await state(b.ref), 'expired refunded');
  assert.equal((await pay(b, { event })).action, 'none');
});

test('money for a booking that was given up goes back', async () => {
  const who = await guest(), b = await paying(who, await hotel(1));
  await rpc('release_hold', who, b.ref);
  assert.equal((await pay(b)).action, 'refund');
  assert.equal(await state(b.ref), 'cancelled refund_pending');
});

test('giving up and paying at the same moment: a room, or the money back', async () => {
  for (let i = 0; i < 20; i++) {
    const who = await guest(), b = await paying(who, await hotel(1));
    await Promise.all(i % 2 ? [pay(b), rpc('release_hold', who, b.ref)] : [rpc('release_hold', who, b.ref), pay(b)]);
    assert.ok(['confirmed paid', 'cancelled refund_pending'].includes(await state(b.ref)), await state(b.ref));
  }
});

test('a payment for a deleted account goes back', async () => {
  const who = await guest(), b = await paying(who, await hotel(1));
  await admin.query('delete from auth.users where id = $1', [who]);
  const event = `evt_${randomUUID()}`;
  for (const e of [event, event]) assert.deepEqual(await pay(b, { event: e }), { code: 'no_booking', action: 'refund_intent' });
});

test('cancel: full refund until the day before, refused from the check-in day on', async () => {
  const where = await hotel(3), [a, b] = await guests(2);
  const today = await paying(a, where, { from: 0, to: 1 });
  await pay(today);
  assert.equal((await rpc('cancel_booking', a, today.ref)).code, 'started');
  assert.equal(await state(today.ref), 'confirmed paid');
  const tomorrow = await paying(b, where, { from: 1, to: 2 });
  await pay(tomorrow);
  const all = await Promise.all([1, 2, 3, 4].map(() => rpc('cancel_booking', b, tomorrow.ref)));
  assert.ok(all.every((r) => r.code === 'cancelled' && r.booking.refund_attempt === 1), 'four presses, one refund');
  assert.equal(await one('select checkinn.rooms_free($1, $2, $3)', [where, day(1), day(2)]), 3);
});

test('a failed refund is kept, tried again as a new try, and old news about it is ignored', async () => {
  const who = await guest(), b = await paying(who, await hotel(1));
  await pay(b);
  await rpc('cancel_booking', who, b.ref);
  await rpc('refund_result', null, b.ref, 1, 're_1', 'succeeded');
  await rpc('refund_result', `evt_${randomUUID()}`, b.ref, 1, 're_1', 'pending');
  assert.equal(await state(b.ref), 'cancelled refunded', 'pending after succeeded is old news');
  await rpc('refund_result', `evt_${randomUUID()}`, b.ref, 1, 're_1', 'failed');
  assert.equal(await state(b.ref), 'cancelled refund_failed');
  await rpc('refund_result', `evt_${randomUUID()}`, b.ref, 1, 're_1', 'succeeded');
  assert.equal(await state(b.ref), 'cancelled refund_failed', 'failed is final');
  const again = await Promise.all([1, 2, 3].map(() => rpc('cancel_booking', who, b.ref)));
  assert.ok(again.every((r) => r.booking.refund_attempt === 2 && r.booking.action === 'refund'));
  await rpc('refund_result', `evt_${randomUUID()}`, b.ref, 1, 're_1', 'failed');
  assert.equal(await state(b.ref), 'cancelled refund_pending', 'news about try 1 does not touch try 2');
  await rpc('refund_result', null, b.ref, 2, 're_2', 'succeeded');
  assert.equal(await state(b.ref), 'cancelled refunded');
});

test('a hold without a payment page leaves no trace, and its key works again', async () => {
  const where = await hotel(1), who = await guest(), key = randomUUID();
  const { ref } = (await hold(who, where, { key })).booking;
  assert.equal(await rpc('release_hold', who, ref), null);
  assert.equal((await hold(who, where, { key })).code, 'held');
  assert.equal(await rpc('attach_session', ref, 'cs_late', 'x'), false, 'a session for a hold that is gone is not taken');
});

test('demo payment is only for a live hold without a Stripe page', async () => {
  const where = await hotel(3), [a, b, c] = await guests(3);
  const demo = (await hold(a, where)).booking;
  assert.equal((await rpc('confirm_demo', a, demo.ref)).payment_status, 'simulated');
  const real = await paying(b, where);
  assert.equal((await rpc('confirm_demo', b, real.ref)).status, 'held');
  const late = (await hold(c, where)).booking;
  await endHold(late.ref);
  assert.notEqual((await rpc('confirm_demo', c, late.ref)).status, 'confirmed');
});

test("another guest's booking is the same as none", async () => {
  const [a, b] = await guests(2);
  const mine = await paying(a, await hotel(1));
  assert.equal(await rpc('get_booking', b, mine.ref), null);
  assert.equal(await rpc('release_hold', b, mine.ref), null);
  assert.equal(await rpc('confirm_demo', b, mine.ref), null);
  assert.deepEqual(await rpc('cancel_booking', b, mine.ref), { code: 'not_found' });
  assert.deepEqual(await rpc('cancel_booking', b, 'NOSUCHREF'), { code: 'not_found' });
  assert.equal(await state(mine.ref), 'held unpaid');
});

test('the door of the server opens only with its key, and nothing behind it is open to the browser', async () => {
  const key = randomUUID(), who = await guest();
  const as = async (role, sql, args) => {
    const c = await admin.connect();
    try { await c.query(`set role ${role}`); return await c.query(sql, args); } finally { await c.query('reset role').catch(() => {}); c.release(); }
  };
  await admin.query('delete from checkinn.server_key');
  const knock = (k, call, args = {}) => as('anon', 'select checkinn.server($1, $2, $3) r', [k, call, args]);
  await assert.rejects(knock(key, 'stripe_down'), { code: '42501' }, 'no key is set yet');
  await admin.query("insert into checkinn.server_key (hash) values (sha256(convert_to($1, 'UTF8')))", [key]);
  for (const wrong of [null, '', 'x', `${key} `]) await assert.rejects(knock(wrong, 'stripe_down'), { code: '42501' });
  assert.equal((await knock(key, 'stripe_down')).rows[0].r, false);
  await assert.rejects(knock(key, 'expire_holds'), { code: '42883' });
  const b = (await knock(key, 'hold_room', { guest: who, hotel: await hotel(1), in: day(10), out: day(12), total: 200, key: randomUUID() })).rows[0].r;
  assert.equal(b.code, 'held');

  const open = ['availability', 'create_profile', 'free_near', 'held_until', 'rooms_free', 'server', 'sold_out_nights'];
  for (const role of ['anon', 'authenticated']) {
    const can = (await admin.query(`select distinct proname from pg_proc where pronamespace = 'checkinn'::regnamespace
      and has_function_privilege($1, oid, 'execute') order by 1`, [role])).rows.map((r) => r.proname);
    assert.deepEqual(can, open.filter((f) => role !== 'anon' || f !== 'create_profile'));
    for (const table of ['server_key', 'stripe_events', 'payment_state']) await assert.rejects(as(role, `select * from checkinn.${table}`), { code: '42501' });
    await assert.rejects(as(role, "update checkinn.bookings set status = 'confirmed'"), { code: '42501' });
    await assert.rejects(as(role, 'select stripe_url from checkinn.bookings'), { code: '42501' });
  }
});

test('Stripe is asked about a booking every three seconds at most, and 40 times in all', async () => {
  const b = await paying(await guest(), await hotel(1));
  const all = await Promise.all(Array.from({ length: 10 }, () => rpc('ask_stripe', b.ref)));
  assert.equal(all.filter(Boolean).length, 1);
  await admin.query("update checkinn.bookings set stripe_asked_at = now() - interval '4 seconds' where ref = $1", [b.ref]);
  assert.equal(await rpc('ask_stripe', b.ref), true);
  await admin.query("update checkinn.bookings set stripe_asked_at = null, stripe_asks = 40 where ref = $1", [b.ref]);
  assert.equal(await rpc('ask_stripe', b.ref), false);
});

test('a refund that waits is handed out once every five minutes', async () => {
  const who = await guest(), b = await paying(who, await hotel(1));
  await pay(b);
  await rpc('cancel_booking', who, b.ref);
  const wait = () => admin.query("update checkinn.bookings set stripe_asked_at = now() - interval '6 minutes' where ref = $1", [b.ref]);
  await admin.query("update checkinn.bookings set stripe_asked_at = now() where payment_status like 'refund_%'");
  assert.equal(await rpc('next_refund'), null);
  await wait();
  const all = await Promise.all([1, 2, 3].map(() => rpc('next_refund')));
  assert.deepEqual(all.filter(Boolean).map((r) => r.ref), [b.ref]);
  await rpc('refund_result', null, b.ref, 1, 're', 'succeeded');
  await wait();
  assert.equal(await rpc('next_refund'), null);
});

test('200 payment pages in three days are the most, then it is demo payments', async () => {
  await admin.query('update checkinn.payment_state set pages = 199, pages_since = now()');
  assert.equal(await rpc('stripe_down'), false);
  await paying(await guest(), await hotel(1));
  assert.equal(await rpc('stripe_down'), true);
  await admin.query("update checkinn.payment_state set pages_since = now() - interval '73 hours'");
  assert.equal(await rpc('stripe_down'), false);
  await paying(await guest(), await hotel(1));
  assert.equal(await one('select pages from checkinn.payment_state'), 1);
});

test('after a failure Stripe is left alone for a while', async () => {
  assert.equal(await rpc('stripe_down'), false);
  await rpc('report_stripe_down');
  assert.equal(await rpc('stripe_down'), true);
  await admin.query("update checkinn.payment_state set stripe_down_until = '-infinity'");
});

test('a hotel with paid, running or coming stays is kept; without them it goes; an account always goes, with all of it', async () => {
  const owner = await guest('Owner');
  const make = () => one(`insert into checkinn.hotels (owner_id, name, location, price_usd, room_count) values ($1, 'Own Inn', 'Testville', 100, 1) returning id`, [owner]);
  const drop = (id) => admin.query('delete from checkinn.hotels where id = $1', [id]);
  const [free, paid, gaveUp] = [await make(), await make(), await make()];
  await drop(free);
  const b = await paying(owner, paid);
  await assert.rejects(drop(paid), { code: 'P0001' }, 'being paid');
  await pay(b);
  await assert.rejects(drop(paid), { code: 'P0001' }, 'paid');
  await rpc('cancel_booking', owner, b.ref);
  await assert.rejects(drop(paid), { code: 'P0001' }, 'refund not done');
  await rpc('refund_result', null, b.ref, 1, 're', 'succeeded');
  await drop(paid);
  const c = await paying(owner, gaveUp);
  await pay(c);
  await admin.query('update checkinn.hotels set bookable = false where id = $1', [gaveUp]);
  assert.equal((await hold(owner, gaveUp, { from: 30, to: 31 })).code, 'not_bookable');
  assert.equal(await state(c.ref), 'confirmed paid', 'stays that exist go on');
  await admin.query('delete from auth.users where id = $1', [owner]);
  assert.equal(await row(c.ref), undefined);
});

test('a hotel deleted while a guest is booking it: a refusal on one side, never a lost booking', async () => {
  for (let i = 0; i < 10; i++) {
    const owner = await guest('Owner');
    const id = await one(`insert into checkinn.hotels (owner_id, name, location, price_usd, room_count) values ($1, 'Own Inn', 'Testville', 100, 1) returning id`, [owner]);
    const [held, gone] = await Promise.allSettled([hold(owner, id), admin.query('delete from checkinn.hotels where id = $1', [id])]);
    assert.equal(held.status, 'fulfilled');
    assert.equal(held.value.code === 'held', gone.status === 'rejected', `${held.value.code} ${gone.status}`);
  }
});
