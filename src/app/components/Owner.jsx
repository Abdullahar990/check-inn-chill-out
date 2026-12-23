'use client';
import { useCallback, useState } from 'react';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import Gate from './Gate';
import Sheet, { ConfirmSheet } from './Sheet';
import { AsleepNote, ErrorNote, Note, Skeleton } from './States';
import { useToast } from './Toast';
import { useAuth } from './AuthProvider';
import { supabase, errorText } from '../../lib/supabase';
import { useLoad } from '../../lib/useLoad';
import { closeSheet, openSheet } from '../../lib/sheetHistory';
import { CATEGORIES, isAsleep, plainStay } from '../../lib/view';
import { photoFor } from '../../data/photos';

const FACILITIES = { wifi: 'Wifi', spa: 'Spa', food: 'Food', telephone: 'Telephone', gym: 'Gym', kitchen: 'Kitchen' };
const PHOTOS = ['/Capetown.png', '/Saopaulo.png', '/Paris.png', '/pool-night.png'];

function AddSheet({ onSaved, onClose }) {
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const save = async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setBusy(true);
        const { error: failed } = await supabase.from('hotels').insert({
            name: form.get('name').trim(),
            location: form.get('location').trim(),
            category: form.get('category'),
            price_usd: Number(form.get('price')),
            room_count: Number(form.get('rooms')),
            facilities: form.getAll('facilities'),
            image: form.get('image'),
        });
        if (failed) {
            setError(errorText(failed));
            setBusy(false);
            return;
        }
        onSaved();
    };

    return (
        <Sheet title="Add a hotel" onClose={onClose}>
            <form className="sheet-form" onSubmit={save}>
                <p>Hotels you add are visible only to this demo account.</p>
                <label className="field">Hotel name<input name="name" required minLength={3} maxLength={80} data-focus /></label>
                <label className="field">Location<input name="location" placeholder="City, country" required minLength={3} maxLength={80} /></label>
                <label className="field">Type
                    <select name="category">
                        {Object.entries(CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                </label>
                <div className="fields">
                    <label>Price per night (USD)<input name="price" type="number" inputMode="numeric" required min={1} max={10000} step={1} /></label>
                    <label>Rooms<input name="rooms" type="number" inputMode="numeric" required min={1} max={50} step={1} /></label>
                </div>
                <fieldset>
                    <legend>Facilities</legend>
                    <div className="checks">
                        {Object.entries(FACILITIES).map(([key, label]) => (
                            <label key={key}><input type="checkbox" name="facilities" value={key} />{label}</label>
                        ))}
                    </div>
                </fieldset>
                <fieldset>
                    <legend>Photo</legend>
                    <div className="photo-choice">
                        {PHOTOS.map((src, i) => (
                            <label key={src}>
                                <input type="radio" name="image" value={src} defaultChecked={i === 0} />
                                <Image src={src} alt={`Demo photo ${i + 1}`} width={240} height={180} />
                            </label>
                        ))}
                    </div>
                </fieldset>
                {error && <ErrorNote>{error}</ErrorNote>}
                <div className="sheet-actions">
                    <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Add hotel'}</button>
                </div>
            </form>
        </Sheet>
    );
}

function EditSheet({ hotel, onSaved, onClose }) {
    const [name, setName] = useState(hotel.name);
    const [price, setPrice] = useState(hotel.price_usd);
    const [error, setError] = useState('');

    const save = async (e) => {
        e.preventDefault();
        const { error: failed } = await supabase.from('hotels').update({ name: name.trim(), price_usd: Number(price) }).eq('id', hotel.id);
        if (failed) setError(errorText(failed));
        else onSaved();
    };

    return (
        <Sheet title="Edit hotel" onClose={onClose}>
            <form className="sheet-form" onSubmit={save}>
                <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={80} data-focus /></label>
                <label className="field">Price per night (USD)<input type="number" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} required min={1} max={10000} step={1} /></label>
                {error && <ErrorNote>{error}</ErrorNote>}
                <div className="sheet-actions">
                    <button type="button" className="btn btn-plain" onClick={onClose}>Discard</button>
                    <button type="submit" className="btn btn-primary">Save</button>
                </div>
            </form>
        </Sheet>
    );
}

function HotelRow({ hotel, stays, onEdit, onDelete }) {
    const photo = photoFor(hotel);
    return (
        <li className="row-card">
            <span className="card-photo">
                <Image src={photo.src} alt={photo.alt} fill sizes="(max-width: 700px) 100vw, 320px" />
            </span>
            <div className="row-body">
                <h2>{hotel.name}</h2>
                <p className="muted">{hotel.location}, ${hotel.price_usd} a night, {hotel.room_count} rooms</p>
                <div className="links">
                    <button type="button" className="btn btn-plain" onClick={onEdit}><Pencil className="icon" aria-hidden="true" />Edit<span className="sr-only"> {hotel.name}</span></button>
                    <button type="button" className="btn btn-plain" onClick={onDelete}><Trash2 className="icon" aria-hidden="true" />Delete<span className="sr-only"> {hotel.name}</span></button>
                </div>
                <h3>Stays</h3>
                {stays.length === 0 && <p className="muted">No stays yet.</p>}
                <ul className="stay-list">
                    {stays.map((stay) => (
                        <li key={stay.id}>
                            <strong>{stay.guest_name}</strong>, room {stay.rooms.number}. {plainStay(stay.check_in, stay.check_out)}, ${stay.total_usd}, {stay.status}.
                        </li>
                    ))}
                </ul>
            </div>
        </li>
    );
}

function Hotels() {
    const userId = useAuth().session.user.id;
    const router = useRouter();
    const toast = useToast();
    const adding = usePathname() === '/AddHotel';
    const [editing, setEditing] = useState(null);
    const [deleting, setDeleting] = useState(null);
    const [error, setError] = useState('');
    const load = useCallback(async () => {
        const signal = AbortSignal.timeout(7000);
        const [hotels, stays] = await Promise.all([
            supabase.from('hotels').select('*').eq('owner_id', userId).order('id').abortSignal(signal),
            supabase.from('bookings')
                .select('id, guest_name, check_in, check_out, total_usd, status, rooms!inner(number, hotel_id, hotels!inner(owner_id))')
                .eq('rooms.hotels.owner_id', userId).order('check_in').abortSignal(signal),
        ]);
        const bad = hotels.error ? hotels : stays;
        return { hotels: hotels.data, stays: stays.data, error: bad.error, status: bad.status };
    }, [userId]);
    const [result, reload] = useLoad(load);

    const saved = (message) => {
        setEditing(null);
        toast(message);
        reload();
    };
    const remove = async () => {
        const { error: failed } = await supabase.from('hotels').delete().eq('id', deleting.id);
        setError(failed ? errorText(failed) : '');
        setDeleting(null);
        if (!failed) saved('Hotel deleted.');
    };

    // The list stays on screen while it reloads after a change.
    const content = () => {
        if (!result) return <Skeleton label="Loading your hotels..." />;
        if (result.error) {
            const Problem = isAsleep(result) ? AsleepNote : ErrorNote;
            return (
                <Problem>
                    <p>{isAsleep(result) ? 'The live database is asleep, so your hotels cannot be shown.' : errorText(result.error)}</p>
                    <button type="button" className="btn btn-plain" onClick={reload}>Try again</button>
                </Problem>
            );
        }
        if (result.hotels.length === 0) return <Note title="No hotels yet"><p>Use Add hotel to make one.</p></Note>;
        return (
            <ul className="row-list">
                {result.hotels.map((hotel) => (
                    <HotelRow key={hotel.id} hotel={hotel} onEdit={() => setEditing(hotel)} onDelete={() => setDeleting(hotel)}
                        stays={result.stays.filter((stay) => stay.rooms.hotel_id === hotel.id)} />
                ))}
            </ul>
        );
    };

    return (
        <>
            <button type="button" className="btn btn-primary add" onClick={() => openSheet('/AddHotel')}><Plus className="icon" aria-hidden="true" />Add hotel</button>
            {error && <ErrorNote>{error}</ErrorNote>}
            {content()}
            {adding && (
                <AddSheet onClose={() => closeSheet(router, '/owner')}
                    onSaved={() => { saved('Hotel added.'); closeSheet(router, '/owner'); }} />
            )}
            {editing && <EditSheet hotel={editing} onClose={() => setEditing(null)} onSaved={() => saved('Changes saved.')} />}
            {deleting && (
                <ConfirmSheet title="Delete this hotel?" action="Delete hotel" onConfirm={remove} onClose={() => setDeleting(null)}>
                    <p>{deleting.name}</p>
                    <p>Its stays are deleted with it.</p>
                </ConfirmSheet>
            )}
        </>
    );
}

export default function Owner() {
    return (
        <main className="page wrap">
            <h1>Your hotels</h1>
            <Gate owner>
                <Hotels />
            </Gate>
        </main>
    );
}
