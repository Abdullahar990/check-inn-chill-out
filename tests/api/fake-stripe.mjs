// A small Stripe for the tests: sessions, refunds, a payment page, idempotency keys and signed webhooks.
// GitHub never uses the real sandbox, because its requests are counted.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import Stripe from 'stripe';

export const WEBHOOK_SECRET = 'whsec_fake';
const id = (kind) => `${kind}_test_${randomBytes(8).toString('hex')}`;
const sdk = new Stripe('sk_test_fake');

// 'metadata[ref]=x&line_items[0][quantity]=1' to nested objects
function parse(text) {
  const out = {};
  for (const [path, value] of new URLSearchParams(text)) {
    const keys = path.replaceAll(']', '').split('[');
    keys.reduce((at, key, i) => (at[key] ??= i === keys.length - 1 ? value : {}), out);
  }
  return out;
}

export function fakeStripe({ port, webhookUrl }) {
  const fake = {
    sessions: new Map(), refunds: [], keys: new Map(), requests: [], events: [],
    down: false, // 'error' answers 500, 'hang' never answers, 'auth' refuses the key
    webhooks: true, refundStatus: 'succeeded', refundDelay: 0,
    refuse: null, // a code: the next requests are wrong in Stripe's eyes
  };
  const error = (status, type, code, message = code) => ({ status, body: { error: { type, code, message } } });

  fake.event = (type, object, extra = {}) => ({ id: id('evt'), object: 'event', type, livemode: false, api_version: '2026-12-16.endive',
    created: Math.floor(Date.now() / 1000), data: { object: structuredClone(object) }, ...extra });
  fake.send = (event, { secret = WEBHOOK_SECRET, signature } = {}) => {
    const payload = JSON.stringify(event);
    fake.events.push(event);
    return fetch(webhookUrl, { method: 'POST', body: payload, headers: { 'Content-Type': 'application/json',
      'Stripe-Signature': signature ?? sdk.webhooks.generateTestHeaderString({ payload, secret }) } });
  };
  // As at Stripe, the guest is sent back once the webhook has answered.
  const tell = async (type, object) => { if (fake.webhooks) await fake.send(fake.event(type, object)).catch(() => {}); };

  fake.pay = async (sessionId) => {
    const s = fake.sessions.get(sessionId);
    if (s.status !== 'open') return false;
    Object.assign(s, { status: 'complete', payment_status: 'paid', payment_intent: id('pi') });
    await tell('checkout.session.completed', s);
    return true;
  };

  const page = (s, note = '') => `<!doctype html><html lang="en"><title>Fake Stripe</title><main><h1>Pay $${s.amount_total / 100}</h1>
    <p role="status">${note}</p><form method="post"><button name="do" value="pay">Pay</button><button name="do" value="decline">Pay with a declined card</button></form>
    <a href="${s.cancel_url}">Back to the shop</a></main></html>`;

  async function answer(method, path, body, query) {
    let m;
    if (method === 'POST' && path === '/v1/checkout/sessions') {
      if (fake.refuse) return error(400, 'invalid_request_error', fake.refuse);
      const life = body.expires_at - Date.now() / 1000;
      if (life < 1800 || life > 86400) return error(400, 'invalid_request_error', 'expires_at');
      const { price_data: price } = body.line_items[0];
      const s = { id: id('cs'), object: 'checkout.session', status: 'open', payment_status: 'unpaid', payment_intent: null, livemode: false,
        amount_total: Number(price.unit_amount), currency: price.currency, metadata: body.metadata, success_url: body.success_url,
        cancel_url: body.cancel_url, expires_at: Number(body.expires_at) };
      s.url = `http://127.0.0.1:${port}/pay/${s.id}`;
      fake.sessions.set(s.id, s);
      return { body: s };
    }
    if ((m = path.match(/^\/v1\/checkout\/sessions\/(\w+)(\/expire)?$/))) {
      const s = fake.sessions.get(m[1]);
      if (!s) return error(404, 'invalid_request_error', 'resource_missing');
      if (m[2]) {
        if (s.status !== 'open') return error(400, 'invalid_request_error', undefined, 'Only Checkout Sessions with a status in ["open"] can be expired.');
        s.status = 'expired';
        tell('checkout.session.expired', s);
      }
      return { body: s };
    }
    if (method === 'POST' && path === '/v1/refunds') {
      if (fake.refundDelay) await new Promise((done) => setTimeout(done, fake.refundDelay));
      if (![...fake.sessions.values()].some((s) => s.payment_intent === body.payment_intent)) return error(404, 'invalid_request_error', 'resource_missing');
      if (fake.refunds.some((r) => r.payment_intent === body.payment_intent && r.status !== 'failed')) return error(400, 'invalid_request_error', 'charge_already_refunded');
      const r = { id: id('re'), object: 'refund', status: fake.refundStatus, payment_intent: body.payment_intent, metadata: body.metadata ?? {} };
      fake.refunds.push(r);
      tell('refund.created', r);
      return { body: r };
    }
    if ((m = path.match(/^\/v1\/refunds\/(\w+)$/))) return { body: fake.refunds.find((r) => r.id === m[1]) };
    if (path === '/v1/refunds') return { body: { object: 'list', data: fake.refunds.filter((r) => r.payment_intent === query.get('payment_intent')).reverse() } };
    return error(404, 'invalid_request_error', 'unknown_path');
  }

  const server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const url = new URL(request.url, 'http://fake');
    const send = (status, body, type = 'application/json') => { response.writeHead(status, { 'Content-Type': type }); response.end(type === 'application/json' ? JSON.stringify(body) : body); };

    const pay = url.pathname.match(/^\/pay\/(\w+)$/);
    if (pay) {
      const s = fake.sessions.get(pay[1]);
      if (s.status !== 'open') return send(410, '<!doctype html><title>Fake Stripe</title><h1>This page has expired</h1>', 'text/html');
      if (request.method === 'GET') return send(200, page(s), 'text/html');
      if (parse(text).do === 'decline') return send(200, page(s, 'Your card was declined.'), 'text/html');
      await fake.pay(s.id);
      response.writeHead(303, { Location: s.success_url });
      return response.end();
    }

    const key = request.headers['idempotency-key'];
    fake.requests.push({ method: request.method, path: url.pathname, key });
    if (fake.down === 'hang') return;
    if (fake.down === 'error') return send(500, error(500, 'api_error').body);
    if (fake.down === 'auth') return send(401, error(401, 'invalid_request_error', 'api_key_expired').body);
    if (!request.headers.authorization?.startsWith('Bearer sk_test_')) return send(401, error(401, 'invalid_request_error').body);
    const stored = request.method === 'POST' && key && fake.keys.get(key);
    if (stored && stored.text !== text) return send(400, error(400, 'idempotency_error', 'idempotency_error').body);
    if (stored?.running) return send(409, error(409, 'idempotency_error', 'idempotency_key_in_use').body);
    if (stored) return send(stored.status, stored.body);
    if (key) fake.keys.set(key, { text, running: true });
    await new Promise((done) => setTimeout(done, 30));
    const { status = 200, body } = await answer(request.method, url.pathname, parse(text), url.searchParams);
    const copy = structuredClone(body);
    if (key) fake.keys.set(key, { text, status, body: copy });
    send(status, copy);
  });
  fake.start = () => new Promise((done) => server.listen(port, '127.0.0.1', done));
  fake.stop = () => { server.closeAllConnections(); return new Promise((done) => server.close(done)); };
  return fake;
}
