'use client';
import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams, usePathname, useSearchParams } from 'next/navigation';
import { ListFilter, Search, X } from 'lucide-react';
import Calendar from './Calendar';
import Sheet from './Sheet';
import { AsleepNote, ErrorNote, Note, Skeleton } from './States';
import { ASLEEP_NOTE, loadHotels } from '../../lib/hotels';
import { useLoad } from '../../lib/useLoad';
import { addDays, firstNight, nights, stayError } from '../../lib/dates';
import { supabase } from '../../lib/supabase';
import { isSheetPath, openSheet } from '../../lib/sheetHistory';
import { CATEGORIES, CITIES, FACILITIES, PRICES, SORTS, cityOf, filterHotels, plainMoney, plainNights, readFilters, shortStay, sortHotels, writeFilters } from '../../lib/view';
import { hero, photoFor } from '../../data/photos';

// The address is read on its own, so the rest of the page is still prerendered.
function FromUrl({ onFilters }) {
    const params = useSearchParams().toString();
    const sheet = isSheetPath(usePathname());
    useEffect(() => { if (!sheet) onFilters(readFilters(new URLSearchParams(params))); }, [params, sheet, onFilters]);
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

function Card({ hotel, stay, count, free, only }) {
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
                <span className="price">{plainMoney(hotel.price_usd)} a night</span>
                <span className="place">{cityOf(hotel)}</span>
                {/* Always there, so the cards keep their height when the answer comes. */}
                <span className="total">{count > 0 && <>{plainMoney(hotel.price_usd * count)} for {plainNights(count)}{free === 1 && <b>, 1{'\u00a0'}room left</b>}{free === 0 && <b>, sold out</b>}</>}</span>
                {hotel.owner_id && <span className="place">Visible only to your account</span>}
            </span>
        </a>
    );
}

function DatesSheet({ dates, onChange, onClose }) {
    const invalid = stayError(dates.in, dates.out);
    return (
        <Sheet title="Your dates" onClose={onClose}>
            <Calendar checkIn={dates.in} checkOut={dates.out} onChange={(a, b) => onChange({ in: a, out: b })} />
            <div className="sheet-actions"><button type="button" className="btn btn-primary" disabled={!!invalid} onClick={onClose}>{invalid ? 'Choose both days' : 'Use these dates'}</button></div>
        </Sheet>
    );
}

function FilterSheet({ filters, onChange, onClose, matches }) {
    const toggle = (key) => onChange({ facilities: filters.facilities.includes(key) ? filters.facilities.filter((f) => f !== key) : [...filters.facilities, key] });
    return (
        <Sheet title="Filters" onClose={onClose}>
            <div className="sheet-form">
                <label className="field">Price per night
                    <select value={filters.max} onChange={(e) => onChange({ max: Number(e.target.value) })}>
                        <option value={0}>Any price</option>
                        {PRICES.map((price) => <option key={price} value={price}>Up to ${price}</option>)}
                    </select>
                </label>
                <fieldset>
                    <legend>Facilities</legend>
                    <div className="checks">
                        {Object.entries(FACILITIES).map(([key, label]) => <label key={key}><input type="checkbox" checked={filters.facilities.includes(key)} onChange={() => toggle(key)} />{label}</label>)}
                    </div>
                </fieldset>
                <div className="sheet-actions">
                    <button type="button" className="btn btn-plain" onClick={() => onChange({ max: 0, facilities: [] })}>Clear</button>
                    <button type="button" className="btn btn-primary" onClick={onClose}>Show {matches} {matches === 1 ? 'hotel' : 'hotels'}</button>
                </div>
            </div>
        </Sheet>
    );
}

const NO_FILTERS = readFilters(new URLSearchParams());

export default function Home() {
    const category = useParams().categories;
    const load = useCallback(() => loadHotels(), []);
    const [result, reload] = useLoad(load);
    const [filters, setFilters] = useState(NO_FILTERS);
    const [where, setWhere] = useState('');
    const [picked, setPicked] = useState({});
    const [open, setOpen] = useState('');
    const fromUrl = useCallback((next) => { setFilters(next); setWhere(next.query); }, []);

    // Empty on the server: the date is the visitor's, not the build's.
    const first = useSyncExternalStore(() => () => {}, () => firstNight(), () => '');
    const checkIn = picked.in ?? (first && addDays(first, 1));
    const checkOut = picked.out ?? (first && addDays(first, 2));
    const invalid = first ? stayError(checkIn, checkOut) : '';
    const fine = first && !invalid;
    const stay = fine ? `&in=${checkIn}&out=${checkOut}` : '';

    // How many rooms are free on these dates. Without an answer the cards say nothing about it.
    const loadFree = useCallback(async () => (fine
        ? (await supabase.rpc('availability', { p_in: checkIn, p_out: checkOut })).data ?? [] : []), [fine, checkIn, checkOut]);
    const [free] = useLoad(loadFree);

    // Every filter stands in the address, so a search can be shared and Back keeps it.
    const change = (part) => {
        const next = { ...filters, ...part };
        setFilters(next);
        const params = writeFilters(next).toString();
        window.history.replaceState(null, '', window.location.pathname + (params && `?${params}`));
    };
    const search = (e) => {
        e.preventDefault();
        change({ query: where });
        document.getElementById('stays').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    const clear = () => { setFilters(NO_FILTERS); setWhere(''); };
    const hotels = result?.hotels ? sortHotels(filterHotels(result.hotels, { ...filters, category }), filters.sort) : [];
    const active = filters.facilities.length + (filters.max ? 1 : 0);

    return (
        <main className="home">
            <Suspense><FromUrl onFilters={fromUrl} /></Suspense>
            <section className="hero">
                <Image className="hero-photo" style={{ objectPosition: hero.position }} src={hero.src} alt={hero.alt} fill sizes="100vw" preload />
                <div className="wrap">
                    <h1>Pick a city, book a room</h1>
                    <p>Browse made-up hotels, book one with a test payment and cancel it, or start as an owner and manage your own.</p>
                    <form className="search glass" data-refract role="search" onSubmit={search}>
                        <label>Where
                            <input type="search" name="q" placeholder="City or hotel" autoComplete="off" value={where} onChange={(e) => setWhere(e.target.value)} />
                        </label>
                        <button type="button" className="search-dates" aria-haspopup="dialog" disabled={!first} onClick={() => setOpen('dates')}>Dates
                            <span>{fine ? shortStay(checkIn, checkOut) : 'Choose your dates'}</span>
                        </button>
                        <button type="submit" className="btn btn-primary"><Search className="icon" aria-hidden="true" />Search</button>
                    </form>
                </div>
            </section>
            <section className="stays wrap" id="stays">
                <h2>Places to stay</h2>
                <div className="city-bar"><CityPicker city={filters.city} onPick={(city) => change({ city })} /></div>
                <div className="refine">
                    <button type="button" className="btn btn-plain" aria-haspopup="dialog" onClick={() => setOpen('filters')}><ListFilter className="icon" aria-hidden="true" />Filters{active > 0 && ` (${active})`}</button>
                    <label>Sort by
                        <select value={filters.sort} onChange={(e) => change({ sort: e.target.value })}>
                            {Object.entries(SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                        </select>
                    </label>
                </div>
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
                    {hotels.map((hotel) => <Card key={hotel.id} hotel={hotel} stay={stay} only={hotels.length === 1}
                        count={fine ? nights(checkIn, checkOut) : 0} free={free?.find((f) => f.hotel_id === hotel.id)?.free} />)}
                </div>
            </section>
            {open === 'dates' && <DatesSheet dates={{ in: checkIn, out: checkOut }} onChange={setPicked} onClose={() => { if (invalid) setPicked({}); setOpen(''); }} />}
            {open === 'filters' && <FilterSheet filters={filters} onChange={change} matches={hotels.length} onClose={() => setOpen('')} />}
        </main>
    );
}
