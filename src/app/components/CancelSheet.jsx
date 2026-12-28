import { ConfirmSheet } from './Sheet';
import { RefundRule } from './Checkout';
import { plainMoney, plainStay } from '../../lib/view';

export default function CancelSheet({ stay, onConfirm, onClose }) {
    return (
        <ConfirmSheet title="Cancel this booking?" action="Cancel booking" onConfirm={onConfirm} onClose={onClose}>
            <p><strong>{stay.name}</strong></p>
            <p>{plainStay(stay.in, stay.out)}</p>
            <p>{stay.payment === 'paid' ? `You get the full ${plainMoney(stay.total)} back.` : 'This was a demo payment, so there is nothing to pay back.'}</p>
            <RefundRule checkIn={stay.in} />
        </ConfirmSheet>
    );
}
