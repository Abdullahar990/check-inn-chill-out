'use client';
import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams, usePathname, useSearchParams } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { AsleepNote, ErrorNote, Note, Skeleton } from './States';
import { ASLEEP_NOTE, loadHotels } from '../../lib/hotels';
import { useLoad } from '../../lib/useLoad';
import { MAX_NIGHTS, addDays, firstNight, isDate, stayError } from '../../lib/dates';
import { isSheetPath, openSheet } from '../../lib/sheetHistory';
import { CATEGORIES, CITIES, cityOf, filterHotels } from '../../lib/view';
import { hero, photoFor } from '../../data/photos';

// ?q= is read on its own, so the rest of the page is still prerendered.
function FromUrl({ onQuery }) {
    const q = useSearchParams().get('q') ?? '';
    const pathname = usePathname();
    const sheet = isSheetPath(pathname);
    useEffect(() => { if (!sheet) onQuery(q); }, [q, sheet, onQuery]);
    return null;
}

// Moves the white thumb under the pressed city.
function CityPicker({ city, onPick }) {
    const ref = useRef(null);
    useEffect(() => {
        const group = ref.current;
        const place = () => {
            const pressed = group.querySelector('[aria-pressed="true"]');
            group.style.setProperty('--x', `${pressed.offsetLeft}px`);
            group.style.setProperty('--w', `${pressed.offsetWidth}px`);
        };
        place();
        const watcher = new ResizeObserver(place);
        group.querySelectorAll('button').forEach((b) => watcher.observe(b));
        return () => watcher.disconnect();
    }, [city]);
    return (
        <div ref={ref} className="segmented glass" data-refract role="group" aria-label="City">
            <span className="thumb" />
            {CITIES.map((name) => <button key={name} type="button" aria-pressed={city === name} onClick={() => onPick(name)}>{name}</button>)}
        </div>
    );
}

function Card({ hotel, stay, only }) {
    const photo = photoFor(hotel);
    const href = `/Details?id=${hotel.id}${stay}`;
    // A plain click opens the sheet over this page; other clicks open the link as usual.
    const open = (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        openSheet(href);
    };
    return (
        <a className="card" href={href} onClick={open}>
            <span className="card-photo">
                <Image src={photo.src} alt={photo.alt} fill sizes={only ? '(max-width: 679px) 100vw, 600px' : '(max-width: 679px) 100vw, (max-width: 959px) 50vw, (max-width: 1239px) 33vw, 282px'} />
            </span>
            <span className="card-body">
                <strong>{hotel.name}</strong>
                <span className="price">${hotel.price_usd} a night</span>
                <span className="place">{cityOf(hotel)}</span>
                {hotel.owner_id && <span className="place">Visible only to your account</span>}
            </span>
        </a>
    );
}

export default function Home() {
    const category = useParams().categories;
    const load = useCallback(() => loadHotels(), []);
    const [result, reload] = useLoad(load);
    const [city, setCity] = useState('All');
    const [query, setQuery] = useState('');
    const [where, setWhere] = useState('');
    const [picked, setPicked] = useState({});
    const fromUrl = useCallback((q) => { setQuery(q); setWhere(q); }, []);

    // Empty on the server: the date is the visitor's, not the build's.
    const first = useSyncExternalStore(() => () => {}, () => firstNight(), () => '');
    const checkIn = picked.in ?? (first && addDays(first, 1));
    const checkOut = picked.out ?? (first && addDays(first, 2));
    const from = isDate(checkIn) ? checkIn : first;
    const invalid = first ? stayError(checkIn, checkOut) : '';
    const stay = first && !invalid ? `&in=${checkIn}&out=${checkOut}` : '';

    const search = (e) => {
        e.preventDefault();
        setQuery(where);
        const q = where.trim();
        window.history.replaceState(null, '', q ? `${window.location.pathname}?q=${encodeURIComponent(q)}` : window.location.pathname);
        document.getElementById('stays').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    const clear = () => { setCity('All'); setQuery(''); setWhere(''); };
    const hotels = result?.hotels ? filterHotels(result.hotels, { city, category, query }) : [];

    return (
        <main className="home">
            <Suspense><FromUrl onQuery={fromUrl} /></Suspense>
            <section className="hero">
                <Image className="hero-photo" style={{ objectPosition: hero.position }} src={hero.src} alt={hero.alt} fill sizes="100vw" preload />
                <div className="wrap">
                    <h1>Pick a city, book a room</h1>
                    <p>Browse made-up hotels, book one and cancel it, or start as an owner and manage your own.</p>
                    <form className="search glass" data-refract role="search" onSubmit={search}>
                        <label>Where
                            <input type="search" name="q" placeholder="City or hotel" autoComplete="off" value={where} onChange={(e) => setWhere(e.target.value)} />
                        </label>
                        <label>Check-in
                            <input type="date" value={checkIn} min={first} max={first && addDays(first, 365)} onChange={(e) => setPicked({ in: e.target.value, out: checkOut })} />
                        </label>
                        <label>Check-out
                            <input type="date" value={checkOut} min={from && addDays(from, 1)} max={from && addDays(from, MAX_NIGHTS)} onChange={(e) => setPicked({ in: checkIn, out: e.target.value })} />
                        </label>
                        <button type="submit" className="btn btn-primary"><Search className="icon" aria-hidden="true" />Search</button>
                    </form>
                    <p className="hero-error" role="status">{invalid}</p>
                </div>
            </section>

            <section className="stays wrap" id="stays">
                <h2>Places to stay</h2>
                <div className="city-bar"><CityPicker city={city} onPick={setCity} /></div>
                {category && (
                    <p className="filter">
                        <Link className="btn btn-plain" href="/">Type: {CATEGORIES[category] ?? category}<X className="icon" aria-hidden="true" /><span className="sr-only">, remove filter</span></Link>
                    </p>
                )}
                {!result && <Skeleton label="Loading hotels..." count={12} />}
                {result?.asleep && <AsleepNote>{ASLEEP_NOTE}</AsleepNote>}
                {result?.failed && (
                    <ErrorNote>
                        <p>The hotels could not be loaded.</p>
                        <button type="button" className="btn btn-plain" onClick={reload}>Try again</button>
                    </ErrorNote>
                )}
                {result && !result.failed && hotels.length === 0 && (
                    <Note title="No stays match">
                        <p>Try another city or clear your filters.</p>
                        <Link className="btn btn-plain" href="/" onClick={clear}>Clear filters</Link>
                    </Note>
                )}
                <div className="grid">
                    {hotels.map((hotel) => <Card key={hotel.id} hotel={hotel} stay={stay} only={hotels.length === 1} />)}
                </div>
            </section>
        </main>
    );
}
