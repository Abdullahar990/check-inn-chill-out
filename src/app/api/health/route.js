import { reply } from '../../../server/http';
import { paymentMode } from '../../../server/stripe';

export const dynamic = 'force-dynamic';

// Also tells the payment step which kind of payment it will be. No keys, versions or addresses.
export async function GET() {
  try {
    return reply({ ok: true, payments: await paymentMode() });
  } catch {
    return reply({ ok: false, payments: 'off' }, 503);
  }
}
