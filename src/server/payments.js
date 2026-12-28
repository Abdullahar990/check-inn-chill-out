// The way of a payment. The database decides about rooms and states; this file only talks to Stripe in between.
import { plainNights } from '../lib/view.js';
import { nights } from '../lib/dates.js';
import { db } from './db.js';
import { Fail, log } from './http.js';
import { isDown, noAnswer, paymentMode, stripe } from './stripe.js';

const APP = 'checkinn';

export const toGuest = (b) => ({
  ref: b.ref, status: b.status, payment: b.payment_status, hotel: b.hotel_id, name: b.hotel_name, room: b.room_number,
  in: b.check_in, out: b.check_out, total: b.total_usd, until: b.hold_expires_at, now: new Date().toISOString(),
  ...(b.status === 'held' && { url: b.stripe_url }),
});

export async function find(guest, ref) {
  const b = /^[0-9A-F]{12}$/.test(ref) && await db('get_booking', { guest, ref });
  if (!b) throw new Fail('not_found', 404);
  return b;
}

async function openSession(b, origin) {
  const session = await stripe().checkout.sessions.create({
    mode: 'payment',
    allowed_payment_method_types: ['card'],
    submit_type: 'book',
    line_items: [{ quantity: 1, price_data: { currency: b.currency, unit_amount: b.amount_cents,
      product_data: { name: b.hotel_name, description: `${b.check_in} to ${b.check_out}, ${plainNights(nights(b.check_in, b.check_out))}. Made-up hotel, test payment.` } } }],
    client_reference_id: b.ref,
    metadata: { app: APP, ref: b.ref },
    payment_intent_data: { metadata: { app: APP, ref: b.ref } },
    // Four minutes before the hold ends, and never less than Stripe's shortest life of 30 minutes.
    expires_at: Math.floor(Date.parse(b.hold_expires_at) / 1000) - 240,
    success_url: `${origin}/Booking?ref=${b.ref}&back=1`,
    cancel_url: `${origin}/Booking?ref=${b.ref}&left=1`,
  }, { idempotencyKey: `checkout-${b.ref}` });
  if (!await db('attach_session', { ref: b.ref, session: session.id, url: session.url })) {
    await stripe().checkout.sessions.expire(session.id).catch(() => {});
    throw new Fail('hold_over');
  }
  return session.url;
}

// The same request is running twice, and the other one is just making the payment page.
async function otherUrl(guest, ref) {
  for (let i = 0; i < 10; i++) {
    await new Promise((done) => setTimeout(done, 500));
    const b = await db('get_booking', { guest, ref });
    if (b?.stripe_url) return b.stripe_url;
  }
  throw new Fail('try_later', 503);
}

export async function checkout(id, guest, stay, seen, origin) {
  const mode = await paymentMode();
  // The guest has to see that it is a demo payment before it counts as one.
  if (mode === 'demo' && seen !== 'demo') throw new Fail('demo_offered');
  // And nobody who was promised a demo payment lands on a page that asks for a card.
  if (mode === 'test' && seen === 'demo') throw new Fail('card_needed');
  const hold = () => db('hold_room', { guest, ...stay });
  let r = await hold();
  if (r.code === 'other_hold') {
    await giveUp(id, guest, r.booking);
    r = await hold();
  }
  if (r.code === 'confirmed') return { ref: r.booking.ref, done: true };
  if (r.code !== 'held') throw new Fail(r.code, r.code === 'signed_out' ? 401 : 409, { total: r.total, free_at: r.free_at, first: r.first, ref: r.ref });
  // A hold that never got its payment page, from a request that broke off. Too old for a new page, so it starts again.
  if (!r.booking.stripe_url && Date.parse(r.booking.hold_expires_at) - Date.now() < 34.5 * 60e3) {
    await db('release_hold', { guest, ref: r.booking.ref });
    r = await hold();
    if (r.code !== 'held') throw new Fail('try_later', 503);
  }
  const b = r.booking;
  if (b.stripe_url) return { ref: b.ref, url: b.stripe_url };
  if (mode === 'demo') {
    const done = await db('confirm_demo', { guest, ref: b.ref });
    if (done?.status !== 'confirmed') throw new Fail('hold_over');
    return { ref: b.ref, done: true };
  }
  try {
    return { ref: b.ref, url: await openSession(b, origin) };
  } catch (error) {
    if (error instanceof Fail) throw error;
    if (error.code === 'idempotency_key_in_use') return { ref: b.ref, url: await otherUrl(guest, b.ref) };
    log(id, 'no payment page', { type: error.type ?? error.name, reason: error.code });
    await db('release_hold', { guest, ref: b.ref });
    if (!isDown(error)) throw new Fail('unknown', 500);
    await db('report_stripe_down');
    throw new Fail('demo_offered');
  }
}

// Sends the whole amount back. The key makes a repeated request the same refund.
async function refund(id, b) {
  const metadata = { app: APP, ref: b.ref, attempt: String(b.refund_attempt) };
  const note = (refundId, status) => db('refund_result', { event: null, ref: b.ref, attempt: b.refund_attempt, refund: refundId, status });
  try {
    const made = await stripe().refunds.create({ payment_intent: b.stripe_payment_intent, metadata }, { idempotencyKey: `refund-${b.ref}-${b.refund_attempt}` });
    await note(made.id, made.status);
  } catch (error) {
    if (error.code === 'charge_already_refunded') {
      const [made] = (await stripe().refunds.list({ payment_intent: b.stripe_payment_intent, limit: 1 })).data;
      return note(made.id, made.status);
    }
    log(id, 'refund did not work', { ref: b.ref, type: error.type, reason: error.code });
    if (!error.type || noAnswer(error)) throw error; // stays refund_pending, and the same refund is asked for again
    await note(null, 'failed');
  }
}

// Money for a booking that does not exist any more, or that does not fit: straight back.
async function refundIntent(id, intent, code) {
  log(id, 'refund without booking', { intent, code });
  try {
    await stripe().refunds.create({ payment_intent: intent, metadata: { app: APP } }, { idempotencyKey: `refund-${intent}` });
  } catch (error) {
    if (error.code === 'charge_already_refunded') return;
    if (!error.type || noAnswer(error) || error.type === 'StripeAPIError') throw error;
    log(id, 'refund refused', { intent, reason: error.code });
  }
}

// The one place where a payment becomes a booking: for the webhook, the return page and a guest who gives up too late.
export async function settle(id, session, event = null) {
  if (session.livemode || session.metadata?.app !== APP || session.payment_status !== 'paid') return;
  const intent = session.payment_intent?.id ?? session.payment_intent;
  const r = await db('settle_payment', { event, ref: session.metadata.ref, session: session.id, intent, amount: session.amount_total, currency: session.currency });
  if (r.action === 'refund_intent') await refundIntent(id, intent, r.code);
  if (r.action === 'refund') await refund(id, r.booking);
}

// Brings an open refund forward: starts the next try, sends one that never went out, or asks how it is going.
async function mendRefund(id, booking) {
  let b = booking;
  if (b.payment_status === 'refund_failed') b = (await db('cancel_booking', { guest: b.guest_id, ref: b.ref })).booking;
  if (b.payment_status !== 'refund_pending') return;
  if (!b.stripe_refund_id) return refund(id, b);
  const now = await stripe().refunds.retrieve(b.stripe_refund_id);
  await db('refund_result', { event: null, ref: b.ref, attempt: b.refund_attempt, refund: now.id, status: now.status });
}

const refundOpen = (b) => ['refund_pending', 'refund_failed'].includes(b.payment_status);

// Lets every visit push one waiting refund of anybody. Nothing here may disturb the visit itself.
export async function sweep(id) {
  try {
    const b = stripe() && await db('next_refund');
    if (b) await mendRefund(id, b);
  } catch (error) {
    log(id, 'refund waits', { type: error.type ?? error.name });
  }
}

async function askSession(id, b) {
  const session = await stripe().checkout.sessions.retrieve(b.stripe_session_id);
  if (session.payment_status === 'paid') await settle(id, session);
  else if (session.status === 'expired') await db('session_expired', { event: null, ref: b.ref, session: session.id });
}

// Asks Stripe what happened, so a booking is right even when no webhook ever comes.
export async function refresh(id, guest, ref) {
  const b = await find(guest, ref);
  const open = (b.payment_status === 'unpaid' && b.stripe_url) || refundOpen(b);
  if (!open || !stripe() || !await db('ask_stripe', { ref })) return toGuest(b);
  try {
    await (refundOpen(b) ? mendRefund(id, b) : askSession(id, b));
  } catch (error) {
    if (error instanceof Fail || !error.type) throw error;
    log(id, 'could not ask stripe', { type: error.type });
  }
  return toGuest(await find(guest, ref));
}

// The payment page is closed first, then the room is free. Money that still arrives finds the booking cancelled and goes back.
async function giveUp(id, guest, b) {
  let closed = false;
  if (b.stripe_session_id && stripe()) {
    try {
      closed = (await stripe().checkout.sessions.expire(b.stripe_session_id)).status === 'expired';
    } catch (error) {
      if (!error.type) throw error;
      log(id, 'session not closed', { type: error.type });
      // Closed already, or paid in this very moment. Then the stay is booked, and cancelling it is a new decision.
      if (!noAnswer(error)) await askSession(id, b).catch((e) => { if (!e.type) throw e; });
    }
  }
  await db('release_hold', { guest, ref: b.ref });
  if (closed) await db('session_expired', { event: null, ref: b.ref, session: b.stripe_session_id });
}

export async function release(id, guest, ref) {
  const b = await find(guest, ref);
  if (b.status === 'held') await giveUp(id, guest, b);
  const now = await db('get_booking', { guest, ref });
  return now ? toGuest(now) : { ref, status: 'cancelled', payment: 'unpaid' };
}

export async function cancel(id, guest, ref) {
  const b = await find(guest, ref);
  if (b.status === 'held') return release(id, guest, ref);
  const r = await db('cancel_booking', { guest, ref });
  if (r.code === 'not_found') throw new Fail('not_found', 404);
  if (r.code === 'started') throw new Fail('started');
  // The first time at once; pressed again, not more often than Stripe may be asked.
  if (refundOpen(r.booking) && stripe() && (b.status === 'confirmed' || await db('ask_stripe', { ref }))) {
    // The stay is cancelled either way. A refund that did not go out is shown as such and asked for again.
    try { await mendRefund(id, r.booking); } catch (error) { log(id, 'refund waits', { type: error.type ?? error.name }); }
  }
  return toGuest(await find(guest, ref));
}

export async function webhook(id, event) {
  const it = event.data.object;
  if (event.livemode || it.metadata?.app !== APP) return log(id, 'event ignored', { type: event.type });
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      return settle(id, it, event.id);
    case 'checkout.session.expired':
      return db('session_expired', { event: event.id, ref: it.metadata.ref, session: it.id });
    case 'refund.created':
    case 'refund.updated':
    case 'refund.failed':
      if (!it.metadata.ref) return;
      return db('refund_result', { event: event.id, ref: it.metadata.ref, attempt: Number(it.metadata.attempt), refund: it.id, status: it.status });
    default:
      return log(id, 'event ignored', { type: event.type });
  }
}
