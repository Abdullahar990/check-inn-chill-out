import { guestRoute } from '../../../../../server/http';
import { cancel } from '../../../../../server/payments';

export const maxDuration = 30;
export const POST = guestRoute(({ id, guest, params }) => cancel(id, guest, params.ref));
