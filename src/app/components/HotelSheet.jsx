'use client';
import { useCallback, useRef, useState } from 'react';
import Image from 'next/image';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays, ChevronLeft, ChevronRight, Coffee, CookingPot, Dumbbell, MapPin, Phone, Sparkles, Wifi } from 'lucide-react';
import Sheet from './Sheet';
import Gate from './Gate';
import { useAuth } from './AuthProvider';
import Calendar from './Calendar';
import Checkout, { Offers } from './Checkout';
import { AsleepNote } from './States';
import { supabase, errorText } from '../../lib/supabase';
import { ASLEEP_NOTE, loadHotels } from '../../lib/hotels';
import { useLoad } from '../../lib/useLoad';
import { addDays, firstNight, isDate, nights, stayError, totalPrice } from '../../lib/dates';
import { closeSheet, openSheet, replaceSheet } from '../../lib/sheetHistory';
import { messageFor } from '../../lib/messages';
import { plainMoney, plainNights, plainRooms, shortStay } from '../../lib/view';
import { photosFor } from '../../data/photos';

const FACILITIES = {
    wifi: ['Wifi', Wifi], spa: ['Spa', Sparkles], food: ['Food', Coffee],
    telephone: ['Telephone', Phone], gym: ['Gym', Dumbbell], kitchen: ['Kitchen', CookingPot],
};

// The photos in a strip that scrolls sideways, by touch, keyboard or the two buttons.
function Gallery({ photos }) {
    const strip = useRef(null);
    const [at, setAt] = useState(0);
    const go = (i) => {
        const el = strip.current;
        el.scrollTo({ left: i * el.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    const many = photos.length > 1;
    return (
        <div className="gallery" role="group" aria-label="Photos">
            <div ref={strip} className="gallery-strip" tabIndex={many ? 0 : undefined} role={many ? 'region' : undefined} aria-label={many ? 'Photo strip' : undefined}
                onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
                {photos.map((photo, i) => (
                    <div key={photo.src} className="sheet-photo"><Image src={photo.src} alt={photo.alt} fill loading={i ? 'lazy' : 'eager'} sizes="(max-width: 600px) 100vw, 536px" /></div>
                ))}
            </div>
            {many && (
                <div className="gallery-bar">
                    <button type="button" className="icon-btn" aria-label="Previous photo" disabled={at === 0} onClick={() => go(at - 1)}><ChevronLeft className="icon" aria-hidden="true" /></button>
                    <span role="status">Photo {at + 1} of {photos.length}</span>
                    <button type="button" className="icon-btn" aria-label="Next photo" disabled={at === photos.length - 1} onClick={() => go(at + 1)}><ChevronRight className="icon" aria-hidden="true" /></button>
                </div>
            )}
        </div>
    );
}

function Booking({ hotel, asleep }) {
    const params = useSearchParams();
    const router = useRouter();
    const { ready, session } = useAuth();
    const first = firstNight();
    const fromUrl = (key, fallback) => (isDate(params.get(key)) ? params.get(key) : fallback);
    const [checkIn, setCheckIn] = useState(() => fromUrl('in', addDays(first, 1)));
    const [checkOut, setCheckOut] = useState(() => fromUrl('out', addDays(first, 2)));
    const invalid = stayError(checkIn, checkOut);
    const [picking, setPicking] = useState(!!invalid);

    const load = useCallback(async () => {
        if (invalid || asleep) return {};
        const stay = { p_hotel: hotel.id, p_in: checkIn, p_out: checkOut };
        const free = await supabase.rpc('rooms_free', stay);
        // Somebody may only be paying for the last room.
        const until = free.data === 0 ? (await supabase.rpc('held_until', stay)).data : null;
        return { ...free, until };
    }, [hotel.id, asleep, invalid, checkIn, checkOut]);
    const [free, reload] = useLoad(load);

    // Sold-out nights of the month on screen and the next one.
    const [month, setMonth] = useState(`${(isDate(checkIn) ? checkIn : first).slice(0, 7)}-01`);
    const loadNights = useCallback(async () => (picking && !asleep
        ? supabase.rpc('sold_out_nights', { p_hotel: hotel.id, p_from: month, p_to: addDays(month, 61) }) : {}), [hotel.id, asleep, picking, month]);
    const [nightsGone] = useLoad(loadNights);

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

    const none = free?.data === 0;
    return (
        <>
            <button type="button" className="date-button" aria-expanded={picking} onClick={() => setPicking(!picking)}>
                <CalendarDays className="icon" aria-hidden="true" />
                <span>{invalid ? 'Choose your dates' : `${shortStay(checkIn, checkOut)}, ${plainNights(nights(checkIn, checkOut))}`}</span>
                <span className="btn-like">{picking ? 'Close' : 'Change'}<span className="sr-only"> dates</span></span>
            </button>
            {picking && <Calendar checkIn={checkIn} checkOut={checkOut} onChange={choose} onMonth={setMonth} soldOut={new Set(nightsGone?.data ?? [])} />}
            {/* A sleeping database is already reported above. */}
            {(invalid || !asleep) && (
                <div className="quote" role="status">
                    {invalid || (!free ? 'Checking free rooms...'
                        : free.error ? <>{errorText(free.error)} <button type="button" className="btn btn-plain" onClick={reload}>Try again</button></>
                            : none ? (free.until ? messageFor({ code: 'last_room_held', free_at: free.until }) : 'No room is free on these dates.')
                                : <><span>{free.data} of {plainRooms(hotel.room_count)} free</span><strong>{plainNights(nights(checkIn, checkOut))}, total {plainMoney(totalPrice(hotel.price_usd, checkIn, checkOut))}</strong></>)}
                </div>
            )}
            {none && !invalid && <Offers hotel={hotel} checkIn={checkIn} checkOut={checkOut} onDates={choose} />}
            {(!none || invalid) && <div className="sheet-actions">
                <button type="button" className="btn btn-primary" onClick={reserve} disabled={!ready || asleep || !!invalid || !free?.data}>Reserve</button>
            </div>}
        </>
    );
}

function HotelView({ id, confirming }) {
    const router = useRouter();
    const load = useCallback(() => loadHotels(id), [id]);
    const [result, reload] = useLoad(load);
    const hotel = result?.hotels?.[0];
    const close = () => closeSheet(router, '/');

    const title = hotel ? (confirming ? 'Review your stay' : hotel.name)
        : !result ? 'Loading hotel...' : result.failed ? 'The hotel could not be loaded' : 'Hotel not found';

    return (
        <Sheet title={title} onClose={close}>
            {!result && <div className="skeleton" aria-hidden="true" />}
            {result?.failed && <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={reload}>Try again</button></div>}
            {result && !result.failed && !hotel && <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={close}>Back to hotels</button></div>}
            {hotel && !confirming && (
                <>
                    <Gallery key={hotel.id} photos={photosFor(hotel)} />
                    <div className="sheet-copy">
                        <p><MapPin className="icon" aria-hidden="true" />{hotel.location}</p>
                        <p>{plainMoney(hotel.price_usd)} a night</p>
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
                    <Gate><Checkout hotel={hotel} asleep={result.asleep} /></Gate>
                </>
            )}
        </Sheet>
    );
}

// The URL drives the sheet: /Details?id= shows a hotel, /Payment?id=&in=&out= reviews and pays for a stay.
export default function HotelSheet() {
    const pathname = usePathname();
    const id = useSearchParams().get('id') ?? '';
    if (pathname !== '/Details' && pathname !== '/Payment') return null;
    return <HotelView key={id} id={id} confirming={pathname === '/Payment'} />;
}
