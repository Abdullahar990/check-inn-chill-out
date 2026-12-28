import { guestRoute } from '../../../../../server/http';
import { refresh } from '../../../../../server/payments';

export const maxDuration = 30;
export const POST = guestRoute(({ id, guest, params }) => refresh(id, guest, params.ref));
