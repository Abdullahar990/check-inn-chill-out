'use client';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarPlus, CircleAlert, CircleCheck, CircleX, Clock, Printer } from 'lucide-react';
import Gate from '../components/Gate';
import CancelSheet from '../components/CancelSheet';
import { RefundRule, Steps } from '../components/Checkout';
import { ErrorNote, Skeleton } from '../components/States';
import { useToast } from '../components/Toast';
import { api } from '../../lib/api';
import { messageFor } from '../../lib/messages';
import { stayFile } from '../../lib/calendarFile';
import { utcToday } from '../../lib/dates';
import { plainMoney, plainPayment, plainStay, plainTime } from '../../lib/view';

// Counts by the server's clock: a wrong clock on this device does not matter.
function Countdown({ booking, onEnd }) {
    const [left, setLeft] = useState(() => Date.parse(booking.until) - Date.parse(booking.now));
    useEffect(() => {
        const end = performance.now() + Date.parse(booking.until) - Date.parse(booking.now);
        const timer = setInterval(() => {
            const now = end - performance.now();
            setLeft(now);
            if (now <= 0) { clearInterval(timer); onEnd(); }
        }, 1000);
        return () => clearInterval(timer);
    }, [booking, onEnd]);
    const seconds = Math.max(0, Math.floor(left / 1000));
    return <strong className="countdown" role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</strong>;
}

const held = (b) => b.status === 'held' && Date.parse(b.until) > Date.parse(b.now);
const refunding = (b) => ['refund_pending', 'refund_failed'].includes(b.payment);

// The heading, its icon and the explanation for every state a booking can be in.
function words(b) {
    if (held(b)) return [Clock, 'Finish your payment', 'The room is held for you, and nobody else can book it until the time runs out.'];
    if (b.status === 'confirmed') return [CircleCheck, 'You are booked', null];
    if (b.status === 'cancelled' && b.payment === 'unpaid') return [CircleX, 'Payment cancelled', 'Nothing was charged, and the room is free again.'];
    if (b.status === 'cancelled') return [CircleX, 'Booking cancelled', b.payment === 'refunded' ? 'The full amount has been sent back to the test card.' : null];
    if (b.payment === 'unpaid') return [Clock, 'Your hold has ended', 'The payment was not finished in time. Nothing was charged. You can try again with the same dates.'];
    return [CircleAlert, 'The room was gone', 'Your payment came after the hold had ended, and no other room was free. The full amount goes back to your card.'];
}

function Result({ reference, back, left }) {
    const router = useRouter();
    const toast = useToast();
    const [answer, setAnswer] = useState(null);
    const [waiting, setWaiting] = useState(back);
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const once = useRef(false);

    const ask = useCallback(async (what) => {
        // Nothing but a reference may get into the address that is asked.
        const next = /^[0-9A-F]{12}$/.test(reference) ? await api(`bookings/${reference}/${what}`) : { failed: true, code: 'not_found' };
        // What is on screen stays there when a later question gets no answer.
        setAnswer((old) => (next.failed && old && !old.failed ? { ...old, problem: next } : next));
        return next;
    }, [reference]);
    const check = useCallback(() => ask('confirm'), [ask]);

    useEffect(() => {
        if (once.current) return;
        once.current = true;
        (async () => {
            let next = await ask(left ? 'release' : 'confirm');
            // A shared or reloaded address must not give anything up again.
            if (left) window.history.replaceState(window.history.state, '', `/Booking?ref=${reference}`);
            // Straight from paying: ask again every 4 seconds, for a minute at most.
            for (let i = 0; back && i < 15 && (next.failed ? next.code === 'offline' || next.code === 'asleep' : next.status === 'held'); i++) {
                await new Promise((done) => setTimeout(done, 4000));
                next = await ask('confirm');
            }
            setWaiting(false);
        })();
    }, [ask, back, left, reference]);

    if (waiting && (!answer || answer.failed || answer.status === 'held')) {
        return <><h1>Confirming your payment</h1><section className="panel" role="status"><p>This takes a few seconds. You can leave this page: the booking will be in your trips.</p></section></>;
    }
    if (!answer) return <><h1>Your booking</h1><Skeleton label="Loading your booking..." count={1} rows /></>;
    if (answer.failed) {
        return (
            <>
                <h1>{answer.code === 'not_found' ? 'Not found' : 'Your booking'}</h1>
                <ErrorNote>
                    <p>{messageFor(answer)}</p>
                    <p className="links">
                        {answer.code !== 'not_found' && <button type="button" className="btn btn-primary" onClick={check}>Try again</button>}
                        <Link className="btn btn-plain" href="/UserInfo">Your trips</Link>
                    </p>
                </ErrorNote>
            </>
        );
    }

    const b = answer;
    const [Icon, title, text] = words(b);
    const booked = b.status === 'confirmed', open = held(b);
    const act = async (what, done) => {
        setBusy(true);
        const next = await ask(what);
        setBusy(false);
        setAsking(false);
        if (!next.failed && next.status === 'cancelled') toast(done);
    };
    const save = () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([stayFile(b)], { type: 'text/calendar' }));
        link.download = `check-inn-${b.ref}.ics`;
        link.click();
        URL.revokeObjectURL(link.href);
    };

    return (
        <>
            <h1>{title}</h1>
            {(open || booked) && <Steps now={booked ? 'Done' : 'Pay'} />}
            <section className="panel booking">
                {b.problem && <ErrorNote>{messageFor(b.problem)}</ErrorNote>}
                {text && <p>{text}</p>}
                {open && <p className="held-for">Held for <Countdown booking={b} onEnd={check} /> more, until {plainTime(b.until)}.</p>}
                <h2><Icon className="icon" aria-hidden="true" />{b.name}</h2>
                <dl className="facts">
                    <dt>Reference</dt><dd>{b.ref}</dd>
                    <dt>Stay</dt><dd>{plainStay(b.in, b.out)}</dd>
                    {booked && <><dt>Room</dt><dd>{b.room}</dd></>}
                    <dt>Amount</dt><dd>{plainMoney(b.total)}</dd>
                    <dt>Payment</dt><dd>{open ? 'Not paid yet' : plainPayment(b.payment)}</dd>
                </dl>
                {refunding(b) && <p>Refund is being processed. The stay is cancelled either way, and this page shows when the money is back.</p>}
                {(open || (booked && utcToday() < b.in)) && <RefundRule checkIn={b.in} />}
                <div className="links no-print">
                    {open && b.url && <a className="btn btn-primary" href={b.url}>Finish payment</a>}
                    {open && <button type="button" className="btn btn-plain" disabled={busy} onClick={() => act('release', 'The room is free again.')}>Give up the room</button>}
                    {booked && <button type="button" className="btn btn-primary" onClick={save}><CalendarPlus className="icon" aria-hidden="true" />Add to calendar</button>}
                    {booked && <button type="button" className="btn btn-plain" onClick={() => window.print()}><Printer className="icon" aria-hidden="true" />Print</button>}
                    {booked && utcToday() < b.in && <button type="button" className="btn btn-plain" onClick={() => setAsking(true)}>Cancel booking</button>}
                    {!open && !booked && <button type="button" className="btn btn-primary" onClick={() => router.push(`/Details?id=${b.hotel}&in=${b.in}&out=${b.out}`)}>{b.payment === 'unpaid' ? 'Try again with these dates' : 'See the hotel again'}</button>}
                    <Link className="btn btn-plain" href="/UserInfo">Your trips</Link>
                </div>
            </section>
            {asking && <CancelSheet stay={{ name: b.name, in: b.in, out: b.out, total: b.total, payment: b.payment }} onConfirm={() => act('cancel', 'Booking cancelled.')} onClose={() => setAsking(false)} />}
        </>
    );
}

function FromUrl() {
    const params = useSearchParams();
    const reference = params.get('ref') ?? '';
    // Read once: the address is tidied up while the page is open.
    const [how] = useState(() => ({ back: params.has('back'), left: params.has('left') }));
    return <Result key={reference} reference={reference} {...how} />;
}

export default function Page() {
    return (
        <main className="page wrap narrow">
            <Gate><Suspense><FromUrl /></Suspense></Gate>
        </main>
    );
}
