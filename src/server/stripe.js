import Stripe from 'stripe';
import { db } from './db.js';
import { log } from './http.js';

const API_VERSION = '2026-12-16.endive';
let client;

// Test keys only. With any other key, or none, there is no Stripe and the demo payment is offered.
export function stripe() {
  const key = process.env.STRIPE_SECRET_KEY ?? '';
  // rkcs_ is the kind that `stripe sandbox create` hands out.
  if (!/^(sk|rk|rkcs)_test_/.test(key) || key.includes('_live_')) {
    if (key) log('-', 'stripe key refused: not a test key');
    return null;
  }
  if (client?.key !== key) {
    // The tests bring their own Stripe. Never on Vercel.
    const fake = !process.env.VERCEL && process.env.FAKE_STRIPE_URL ? new URL(process.env.FAKE_STRIPE_URL) : null;
    client = { key, api: new Stripe(key, {
      apiVersion: API_VERSION, telemetry: false, maxNetworkRetries: 1, timeout: 4500, // two tries in 10 seconds
      ...(fake && { protocol: 'http', host: fake.hostname, port: fake.port }),
    }) };
  }
  return client.api;
}

// 'demo' when Stripe is not set up, or failed in the last ten minutes. The visitor has no say in it.
export const paymentMode = async () => (!stripe() || await db('stripe_down') ? 'demo' : 'test');

// No word on this request, so it may still be asked again as it is: Stripe cannot be reached, does not let us in, or is
// just working on the same request. Everything else is Stripe's final word on it.
export const noAnswer = (error) => error?.code === 'idempotency_key_in_use'
  || ['StripeConnectionError', 'StripeAuthenticationError', 'StripePermissionError', 'StripeRateLimitError'].includes(error?.type);
// Stripe itself does not work. A request that was wrong says nothing about the next guest's.
export const isDown = (error) => error?.code !== 'idempotency_key_in_use' && (noAnswer(error) || error?.type === 'StripeAPIError');
