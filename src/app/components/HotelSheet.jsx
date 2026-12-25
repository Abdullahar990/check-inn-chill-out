'use client';
import { useCallback, useState } from 'react';
import Image from 'next/image';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, Coffee, CookingPot, Dumbbell, MapPin, Phone, Sparkles, Wifi } from 'lucide-react';
import Sheet from './Sheet';
import Gate from './Gate';
import { useAuth } from './AuthProvider';
import { useToast } from './Toast';
import { AsleepNote, ErrorNote } from './States';
import { supabase, errorText } from '../../lib/supabase';
import { ASLEEP_NOTE, loadHotels } from '../../lib/hotels';
import { useLoad } from '../../lib/useLoad';
import { MAX_NIGHTS, addDays, firstNight, isDate, nights, stayError, totalPrice } from '../../lib/dates';
import { closeSheet, openSheet, replaceSheet } from '../../lib/sheetHistory';
import { plainDate, plainNights, plainRooms } from '../../lib/view';
import { photoFor } from '../../data/photos';

const FACILITIES = {
    wifi: ['Wifi', Wifi], spa: ['Spa', Sparkles], food: ['Food', Coffee],
    telephone: ['Telephone', Phone], gym: ['Gym', Dumbbell], kitchen: ['Kitchen', CookingPot],
};

function Booking({ hotel, asleep }) {
    const params = useSearchParams();
    const router = useRouter();
    const { ready, session } = useAuth();
    const first = firstNight();
    const fromUrl = (key, fallback) => (isDate(params.get(key)) ? params.get(key) : fallback);
    const [checkIn, setCheckIn] = useState(() => fromUrl('in', addDays(first, 1)));
    const [checkOut, setCheckOut] = useState(() => fromUrl('out', addDays(first, 2)));
    const from = isDate(checkIn) ? checkIn : first;
    const invalid = stayError(checkIn, checkOut);

    const load = useCallback(async () => (invalid || asleep ? {} : supabase
        .rpc('rooms_free', { p_hotel: hotel.id, p_in: checkIn, p_out: checkOut })), [hotel.id, asleep, invalid, checkIn, checkOut]);
    const [free] = useLoad(load);

    // The chosen dates stay in the URL, so the link can be shared.
    const choose = (a, b) => {
        setCheckIn(a);
        setCheckOut(b);
        if (isDate(a) && isDate(b)) replaceSheet(`/Details?id=${hotel.id}&in=${a}&out=${b}`);
    };

    const reserve = () => {
        const stay = `id=${hotel.id}&in=${checkIn}&out=${checkOut}`;
        if (session) openSheet(`/Payment?${stay}`);
        else router.push(`/signup?next=${encodeURIComponent(`/Details?${stay}`)}`);
    };

    return (
        <>
            <div className="fields">
                <label>Check-in
                    <input type="date" value={checkIn} min={first} max={addDays(first, 365)} onChange={(e) => choose(e.target.value, checkOut)} />
                </label>
                <label>Check-out
                    <input type="date" value={checkOut} min={addDays(from, 1)} max={addDays(from, MAX_NIGHTS)} onChange={(e) => choose(checkIn, e.target.value)} />
                </label>
            </div>
            {/* A sleeping database is already reported above. */}
            {(invalid || !asleep) && (
                <div className="quote" role="status">
                    {invalid || (!free ? 'Checking free rooms...'
                        : free.error ? errorText(free.error)
                            : <><span>{free.data} of {plainRooms(hotel.room_count)} free</span><strong>{plainNights(nights(checkIn, checkOut))}, total ${totalPrice(hotel.price_usd, checkIn, checkOut)}</strong></>)}
                </div>
            )}
            <div className="sheet-actions">
                <button type="button" className="btn btn-primary" onClick={reserve} disabled={!ready || asleep || !!invalid || !free?.data}>Reserve</button>
            </div>
        </>
    );
}

function Confirm({ hotel, asleep }) {
    const params = useSearchParams();
    const router = useRouter();
    const toast = useToast();
    const checkIn = params.get('in') ?? '';
    const checkOut = params.get('out') ?? '';
    const invalid = stayError(checkIn, checkOut);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const change = () => {
        if (window.history.state?.sheet > 1) window.history.back();
        else replaceSheet(`/Details?id=${hotel.id}&in=${checkIn}&out=${checkOut}`);
    };
    const back = <button type="button" className="btn btn-plain" onClick={change}><ChevronLeft className="icon" aria-hidden="true" />Change dates</button>;

    if (invalid) return <div className="sheet-copy"><p role="alert">{invalid}</p>{back}</div>;

    const confirmBooking = async () => {
        setBusy(true);
        setError('');
        const { error: failed } = await supabase.rpc('book_hotel', { p_hotel: hotel.id, p_in: checkIn, p_out: checkOut });
        if (failed) {
            setError(errorText(failed));
            setBusy(false);
            return;
        }
        toast('Booked. It is in your trips.');
        router.replace('/UserInfo');
    };

    return (
        <>
            <dl className="summary">
                <dt>Check-in</dt><dd>{plainDate(checkIn)}</dd>
                <dt>Check-out</dt><dd>{plainDate(checkOut)}</dd>
                <dt>Nights</dt><dd>{nights(checkIn, checkOut)}</dd>
                <dt>Total</dt><dd>${totalPrice(hotel.price_usd, checkIn, checkOut)}</dd>
            </dl>
            <div className="sheet-copy">
                <p>Simulated payment. No card details are asked for or stored.</p>
                {asleep && <AsleepNote>{ASLEEP_NOTE}</AsleepNote>}
                {error && <ErrorNote>{error}</ErrorNote>}
            </div>
            <div className="sheet-actions">
                {back}
                <button type="button" className="btn btn-primary" onClick={confirmBooking} disabled={busy || asleep}>
                    {busy ? 'Booking...' : 'Confirm booking (no payment)'}
                </button>
            </div>
        </>
    );
}

function HotelView({ id, confirming }) {
    const router = useRouter();
    const load = useCallback(() => loadHotels(id), [id]);
    const [result, reload] = useLoad(load);
    const hotel = result?.hotels?.[0];
    const photo = hotel && photoFor(hotel);
    const close = () => closeSheet(router, '/');

    const title = hotel ? (confirming ? 'Confirm your stay' : hotel.name)
        : !result ? 'Loading hotel...' : result.failed ? 'The hotel could not be loaded' : 'Hotel not found';

    return (
        <Sheet title={title} onClose={close}>
            {!result && <div className="skeleton" aria-hidden="true" />}
            {result?.failed && <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={reload}>Try again</button></div>}
            {result && !result.failed && !hotel && <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={close}>Back to hotels</button></div>}
            {hotel && !confirming && (
                <>
                    <div className="sheet-photo"><Image src={photo.src} alt={photo.alt} fill sizes="(max-width: 600px) 100vw, 536px" /></div>
                    <div className="sheet-copy">
                        <p><MapPin className="icon" aria-hidden="true" />{hotel.location}</p>
                        <p>${hotel.price_usd} a night</p>
                        <ul className="facilities" aria-label="What this place offers">
                            {hotel.facilities.map((key) => {
                                const [label, Icon] = FACILITIES[key];
                                return <li key={key}><Icon className="icon" aria-hidden="true" />{label}</li>;
                            })}
                        </ul>
                        {result.asleep && <AsleepNote>{ASLEEP_NOTE}</AsleepNote>}
                    </div>
                    <Booking key={hotel.id} hotel={hotel} asleep={result.asleep} />
                </>
            )}
            {hotel && confirming && (
                <>
                    <div className="sheet-copy"><p><strong>{hotel.name}</strong></p><p>{hotel.location}</p></div>
                    <Gate><Confirm hotel={hotel} asleep={result.asleep} /></Gate>
                </>
            )}
        </Sheet>
    );
}

// The URL drives the sheet: /Details?id= shows a hotel, /Payment?id=&in=&out= confirms a stay.
export default function HotelSheet() {
    const pathname = usePathname();
    const id = useSearchParams().get('id') ?? '';
    if (pathname !== '/Details' && pathname !== '/Payment') return null;
    return <HotelView key={id} id={id} confirming={pathname === '/Payment'} />;
}
