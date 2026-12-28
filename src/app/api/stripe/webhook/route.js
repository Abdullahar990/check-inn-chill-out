import { randomUUID } from 'node:crypto';
import { Fail, log, readText, reply } from '../../../../server/http';
import { webhook } from '../../../../server/payments';
import { stripe } from '../../../../server/stripe';

export const maxDuration = 30;

export async function POST(request) {
  const id = randomUUID().slice(0, 8);
  let event;
  try {
    const body = await readText(request, 512 * 1024);
    event = stripe().webhooks.constructEvent(body, request.headers.get('stripe-signature') ?? '', process.env.STRIPE_WEBHOOK_SECRET ?? '');
  } catch (error) {
    log(id, 'webhook refused', { reason: error instanceof Fail ? error.code : error.type ?? 'payments are off' });
    return reply({ code: 'bad_request', id }, 400);
  }
  try {
    await webhook(id, event);
    return reply({ received: true });
  } catch (error) {
    // Stripe sends it again later. Nothing was stored, or what was stored says what is still to be done.
    log(id, 'webhook failed', { event: event.id, type: event.type, error: error.code ?? error.type ?? error.name });
    return reply({ code: 'try_again', id }, 500);
  }
}
