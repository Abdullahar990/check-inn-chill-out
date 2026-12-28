import { guestRoute } from '../../../../../server/http';
import { release } from '../../../../../server/payments';

export const maxDuration = 30;
export const POST = guestRoute(({ id, guest, params }) => release(id, guest, params.ref));
