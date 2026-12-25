'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CircleCheck, CircleX } from 'lucide-react';
import Gate from '../components/Gate';
import { ConfirmSheet } from '../components/Sheet';
import { AsleepNote, ErrorNote, Note, Skeleton } from '../components/States';
import { useToast } from '../components/Toast';
import { useAuth } from '../components/AuthProvider';
import { supabase, errorText } from '../../lib/supabase';
import { useLoad } from '../../lib/useLoad';
import { openSheet } from '../../lib/sheetHistory';
import { cityOf, isAsleep, plainStay } from '../../lib/view';
import { photoFor } from '../../data/photos';

function Trip({ booking, onCancel }) {
    const hotel = booking.rooms.hotels;
    const photo = photoFor(hotel);
    const confirmed = booking.status === 'confirmed';
    const Status = confirmed ? CircleCheck : CircleX;
    const href = `/Details?id=${hotel.id}`;
    const open = (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        openSheet(href);
    };
    return (
        <li className="row-card trip">
            <span className="card-photo">
                <Image src={photo.src} alt={photo.alt} fill sizes="(max-width: 760px) 100vw, 320px" />
            </span>
            <div className="row-body">
                <h2><a href={href} onClick={open}>{hotel.name}</a></h2>
                <span className="place">{cityOf(hotel)}, room {booking.rooms.number}</span>
                <span>{plainStay(booking.check_in, booking.check_out)}</span>
                <span className="price">${booking.total_usd} in total</span>
                <span className="status"><Status className="icon" aria-hidden="true" />{confirmed ? 'Confirmed' : 'Cancelled'}</span>
                {confirmed && <button type="button" className="btn btn-plain" onClick={onCancel}>Cancel booking</button>}
            </div>
        </li>
    );
}

function Bookings() {
    const userId = useAuth().session.user.id;
    const toast = useToast();
    const load = useCallback(async () => supabase.from('bookings')
        .select('id, check_in, check_out, total_usd, status, rooms(number, hotels(id, name, location, image, owner_id))')
        .eq('guest_id', userId).order('check_in').abortSignal(AbortSignal.timeout(7000)), [userId]);
    const [result, reload] = useLoad(load);
    // A sheet over this page can add a booking, so the list is read again when the visitor comes back from one.
    const path = usePathname(), last = useRef(path);
    useEffect(() => {
        if (path === last.current) return;
        last.current = path;
        if (path === '/UserInfo') reload();
    }, [path, reload]);
    const [error, setError] = useState('');
    const [cancelling, setCancelling] = useState(null);

    const cancel = async () => {
        const { error: failed } = await supabase.from('bookings').update({ status: 'cancelled' }).eq('id', cancelling.id);
        setError(failed ? errorText(failed) : '');
        if (!failed) toast('Booking cancelled.');
        setCancelling(null);
        reload();
    };

    if (!result) return <Skeleton label="Loading your trips..." rows />;
    if (result.error) {
        const Problem = isAsleep(result) ? AsleepNote : ErrorNote;
        return (
            <Problem>
                <p>{isAsleep(result) ? 'The live database is asleep, so your trips cannot be shown.' : errorText(result.error)}</p>
                <button type="button" className="btn btn-plain" onClick={reload}>Try again</button>
            </Problem>
        );
    }

    return (
        <>
            {error && <ErrorNote>{error}</ErrorNote>}
            {result.data.length === 0 && (
                <Note title="No trips yet">
                    <p>Hotels you book appear here.</p>
                    <Link className="btn btn-primary" href="/">Browse hotels</Link>
                </Note>
            )}
            <ul className="row-list">
                {result.data.map((booking) => <Trip key={booking.id} booking={booking} onCancel={() => setCancelling(booking)} />)}
            </ul>
            {cancelling && (
                <ConfirmSheet title="Cancel this booking?" action="Cancel booking" onConfirm={cancel} onClose={() => setCancelling(null)}>
                    <p>{cancelling.rooms.hotels.name}</p>
                    <p>{plainStay(cancelling.check_in, cancelling.check_out)}</p>
                </ConfirmSheet>
            )}
        </>
    );
}

export default function UserInfo() {
    return (
        <main className="page wrap">
            <h1>Your trips</h1>
            <Gate>
                <Bookings />
            </Gate>
        </main>
    );
}
