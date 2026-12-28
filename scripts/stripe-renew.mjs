// npm run stripe:renew : a new anonymous Stripe sandbox, because its keys stop after 7 days.
// Run it by hand. It needs the Stripe, Vercel and Supabase command lines, all signed in, and Google Chrome.
//   --keys   only make the sandbox and save its keys (before a first deploy)
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Stripe from 'stripe';
import { SITE, redeploy, run, save, sql } from './setup.mjs';

// A settings folder of its own: a Stripe login that is already on this computer is left alone.
const folder = mkdtempSync(join(tmpdir(), 'stripe-'));
let made;
try {
  const text = run('stripe', ['sandbox', 'create', '--from-git', '--non-interactive', '--config', join(folder, 'config.toml')]);
  made = JSON.parse(text.slice(text.indexOf('{\n'), text.lastIndexOf('}') + 1));
} catch {
  throw new Error('Stripe did not make a sandbox. Try `stripe sandbox create --help`.'); // its own words may contain a key
} finally {
  rmSync(folder, { recursive: true, force: true });
}
if (!/^(sk|rk|rkcs)_test_/.test(made.secret_key) || made.secret_key.includes('_live_')) throw new Error('That is not a test key. Nothing was saved.');

const stripe = new Stripe(made.secret_key, { apiVersion: '2026-12-16.endive', telemetry: false });
const hook = await stripe.webhookEndpoints.create({
  url: `${SITE}/api/stripe/webhook`, api_version: '2026-12-16.endive',
  enabled_events: ['checkout.session.completed', 'checkout.session.expired', 'refund.created', 'refund.updated', 'refund.failed'],
});
save('STRIPE_SECRET_KEY', made.secret_key);
save('STRIPE_WEBHOOK_SECRET', hook.secret);
sql("update checkinn.payment_state set pages = 0, pages_since = now(), stripe_down_until = '-infinity' where only_row"); // a new sandbox, a new allowance
console.log(`The sandbox works until ${made.expires_at}. Write that date into NEEDS_ME.md.`);

if (!process.argv.includes('--keys')) {
  redeploy();
  const { open, book } = await import('./sandbox.mjs');
  const visit = await open();
  await book(visit, 'renewed');
  await visit.close();
  console.log('A test payment went through on the live site.');
}
