'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { AsleepNote, ErrorNote, Note } from './States';
import { api, paymentMode, stayKey } from '../../lib/api';
import { messageFor } from '../../lib/messages';
import { supabase } from '../../lib/supabase';
import { ASLEEP_NOTE, loadHotels } from '../../lib/hotels';
import { useLoad } from '../../lib/useLoad';
import { addDays, nights, stayError, totalPrice } from '../../lib/dates';
import { openSheet, replaceSheet } from '../../lib/sheetHistory';
import { cityOf, plainDate, plainMoney, plainNights } from '../../lib/view';

const STEPS = ['Dates', 'Review', 'Pay', 'Done'];
export function Steps({ now }) {
    return (
        <ol className="steps" aria-label="Booking steps">
            {STEPS.map((step, i) => <li key={step} aria-current={step === now ? 'step' : undefined} className={i < STEPS.indexOf(now) ? 'past' : undefined}>{step}</li>)}
        </ol>
    );
}

export const RefundRule = ({ checkIn }) => (
    <p>Full refund until {plainDate(addDays(checkIn, -1))}. From the check-in day on, a stay cannot be cancelled or refunded. Days are counted in UTC.</p>
);

// Two ways on when there is no room: the nearest free dates here, and other hotels in the same city or of the same kind.
export function Offers({ hotel, checkIn, checkOut, onDates }) {
    const load = useCallback(async () => {
        const [near, free, all] = await Promise.all([
            supabase.rpc('free_near', { p_hotel: hotel.id, p_in: checkIn, p_out: checkOut }),
            supabase.rpc('availability', { p_in: checkIn, p_out: checkOut }), loadHotels()]);
        const open = new Set((free.data ?? []).filter((h) => h.free > 0).map((h) => h.hotel_id));
        const like = (h) => (cityOf(h) === cityOf(hotel) ? 0 : 1);
        return {
            dates: (near.data ?? []).toSorted(),
            hotels: all.asleep ? [] : all.hotels.filter((h) => h.id !== hotel.id && open.has(h.id) && (like(h) === 0 || h.category === hotel.category))
                .toSorted((a, b) => like(a) - like(b)).slice(0, 3),
        };
    }, [hotel, checkIn, checkOut]);
    const [offers] = useLoad(load);
    if (!offers) return <p className="sheet-copy" role="status">Looking for free dates...</p>;
    const length = nights(checkIn, checkOut);
    return (
        <div className="offers">
            {offers.dates.length > 0 && (
                <section aria-label="Nearest free dates">
                    <h3>Free here for {plainNights(length)}</h3>
                    {offers.dates.map((day) => <button key={day} type="button" className="btn btn-plain" onClick={() => onDates(day, addDays(day, length))}>{plainDate(day)}<span className="sr-only"> to {plainDate(addDays(day, length))}</span></button>)}
                </section>
            )}
            {offers.hotels.length > 0 && (
                <section aria-label="Similar hotels">
                    <h3>Free on your dates</h3>
                    {offers.hotels.map((h) => <button key={h.id} type="button" className="btn btn-plain" onClick={() => openSheet(`/Details?id=${h.id}&in=${checkIn}&out=${checkOut}`)}>{h.name}, {plainMoney(h.price_usd)} a night</button>)}
                </section>
            )}
        </div>
    );
}

// The review step: what it costs, the rules, and one main button.
export default function Checkout({ hotel, asleep }) {
    const params = useSearchParams();
    const router = useRouter();
    const checkIn = params.get('in') ?? '', checkOut = params.get('out') ?? '';
    const invalid = stayError(checkIn, checkOut);
    const shown = totalPrice(hotel.price_usd, checkIn, checkOut);
    const [total, setTotal] = useState(shown);
    const [mode, setMode] = useState('');
    const [problem, setProblem] = useState(null);
    const [busy, setBusy] = useState(false);
    const count = nights(checkIn, checkOut);

    useEffect(() => {
        let live = true;
        paymentMode().then((m) => live && setMode(m));
        // Back from the payment page, the browser may show this page as it was left: busy.
        const back = (e) => { if (e.persisted) setBusy(false); };
        window.addEventListener('pageshow', back);
        return () => { live = false; window.removeEventListener('pageshow', back); };
    }, []);

    const dates = (a, b) => replaceSheet(`/Details?id=${hotel.id}&in=${a}&out=${b}`);
    const change = () => {
        if (window.history.state?.sheet > 1) window.history.back();
        else dates(checkIn, checkOut);
    };
    const back = <button type="button" className="btn btn-plain" onClick={change}><ChevronLeft className="icon" aria-hidden="true" />Change dates</button>;

    if (invalid) return <div className="sheet-copy"><p role="alert">{invalid}</p>{back}</div>;

    const pay = async () => {
        setBusy(true);
        setProblem(null);
        const stay = `${hotel.id}:${checkIn}:${checkOut}`;
        const ask = (key) => api('checkout', { hotel: hotel.id, in: checkIn, out: checkOut, total, key, mode });
        let answer = await ask(stayKey(stay));
        // This stay was booked, given up or timed out before. Wanting it again is a new booking.
        if (answer.code === 'key_used') answer = await ask(stayKey(stay, true));
        if (answer.url) { window.location.assign(answer.url); return; }
        if (answer.done) { router.replace(`/Booking?ref=${answer.ref}`); return; }
        if (answer.code === 'price_changed') setTotal(answer.total);
        if (answer.code === 'demo_offered') setMode('demo');
        if (answer.code === 'card_needed') setMode('test');
        setProblem(answer);
        setBusy(false);
    };

    const noRoom = ['last_room_held', 'sold_out'].includes(problem?.code);
    const wrongDates = problem?.code === 'bad_dates';
    return (
        <>
            <Steps now="Review" />
            <dl className="summary">
                <dt>Check-in</dt><dd>{plainDate(checkIn)}</dd>
                <dt>Check-out</dt><dd>{plainDate(checkOut)}</dd>
                <dt>{plainMoney(total / count)} for {plainNights(count)}</dt><dd>{plainMoney(total)}</dd>
                <dt>Taxes and fees</dt><dd>None</dd>
                <dt className="sum">Total</dt><dd className="sum">{problem?.code === 'price_changed' && <><s>{plainMoney(shown)}</s> </>}{plainMoney(total)}</dd>
            </dl>
            <div className="sheet-copy">
                <RefundRule checkIn={checkIn} />
                {asleep && <AsleepNote>{ASLEEP_NOTE}</AsleepNote>}
                {problem && <ErrorNote>{messageFor(problem)}</ErrorNote>}
                {!asleep && mode === 'test' && !noRoom && (
                    <Note><p><strong>Test payment.</strong> Use <span className="nowrap">4242 4242 4242 4242</span>, any future date and any CVC. Never enter a real card.</p></Note>
                )}
                {!asleep && mode === 'demo' && !noRoom && <Note><p><strong>Demo payment, no card needed.</strong> Nothing is charged, and nobody asks for a card.</p></Note>}
                {!asleep && mode === 'off' && !problem && <Note><p>Payments are not answering right now. You can still try.</p></Note>}
            </div>
            {noRoom && <Offers hotel={hotel} checkIn={checkIn} checkOut={checkOut} onDates={dates} />}
            <div className="sheet-actions">
                {wrongDates ? <button type="button" className="btn btn-primary" onClick={() => { const day = problem.first ?? addDays(checkIn, 1); dates(day, addDays(day, count)); }}>Choose new dates</button> : back}
                {problem?.code === 'already_booked' && <a className="btn btn-primary" href="/UserInfo">Your trips</a>}
                {!wrongDates && problem?.code !== 'already_booked' && (
                    <button type="button" className="btn btn-primary" onClick={pay} disabled={busy || asleep || !mode} aria-busy={busy}>
                        {busy ? 'Holding your room...' : noRoom ? 'Try again' : mode === 'demo' ? `Book with demo payment, ${plainMoney(total)}` : `Pay ${plainMoney(total)}`}
                    </button>
                )}
            </div>
        </>
    );
}
