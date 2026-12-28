'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CircleCheck, CircleX, Clock } from 'lucide-react';
import CancelSheet from '../components/CancelSheet';
import Gate from '../components/Gate';
import { AsleepNote, ErrorNote, Note, Skeleton } from '../components/States';
import { useToast } from '../components/Toast';
import { useAuth } from '../components/AuthProvider';
import { api } from '../../lib/api';
import { messageFor } from '../../lib/messages';
import { supabase, errorText } from '../../lib/supabase';
import { utcToday } from '../../lib/dates';
import { useLoad } from '../../lib/useLoad';
import { openSheet } from '../../lib/sheetHistory';
import { cityOf, isAsleep, plainMoney, plainPayment, plainStay, plainTime, tripGroup } from '../../lib/view';
import { photoFor } from '../../data/photos';

const GROUPS = { upcoming: 'Upcoming', past: 'Past', cancelled: 'Cancelled' };

function Trip({ booking, onCancel }) {
    const hotel = booking.rooms.hotels;
    const photo = photoFor(hotel);
    const { status, payment_status: payment } = booking;
    const live = tripGroup(booking, utcToday()) === 'upcoming';
    const paying = status === 'held' && live;
    const [Status, label] = paying ? [Clock, `Not paid yet, held until ${plainTime(booking.hold_expires_at)}`]
        : status === 'confirmed' ? [CircleCheck, 'Confirmed'] : [CircleX, status === 'cancelled' ? 'Cancelled' : 'Hold ended'];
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
                <h3><a href={href} onClick={open}>{hotel.name}</a></h3>
                <span className="place">{cityOf(hotel)}, room {booking.rooms.number}</span>
                <span>{plainStay(booking.check_in, booking.check_out)}</span>
                <span className="price">{plainMoney(booking.total_usd)} in total</span>
                <span className="status"><Status className="icon" aria-hidden="true" />{label}</span>
                {!paying && <span className="place">{plainPayment(payment)}</span>}
                <div className="links">
                    <Link className={`btn ${paying ? 'btn-primary' : 'btn-plain'}`} href={`/Booking?ref=${booking.ref}`}>{paying ? 'Finish payment' : 'Details'}<span className="sr-only">, {hotel.name}</span></Link>
                    {status === 'confirmed' && utcToday() < booking.check_in && <button type="button" className="btn btn-plain" onClick={onCancel}>Cancel booking</button>}
                </div>
            </div>
        </li>
    );
}

function Bookings() {
    const userId = useAuth().session.user.id;
    const toast = useToast();
    const load = useCallback(async () => supabase.from('bookings')
        .select('id, ref, check_in, check_out, total_usd, status, payment_status, hold_expires_at, rooms(number, hotels(id, name, location, image, owner_id))')
        .eq('guest_id', userId).order('check_in').abortSignal(AbortSignal.timeout(7000)), [userId]);
    const [result, reload] = useLoad(load);
    // A sheet over this page can add a booking, so the list is read again when the visitor comes back from one.
    const path = usePathname(), last = useRef(path);
    useEffect(() => {
        if (path === last.current) return;
        last.current = path;
        if (path === '/UserInfo') reload();
    }, [path, reload]);
    const [problem, setProblem] = useState(null);
    const [cancelling, setCancelling] = useState(null);

    // A refund that did not go out is asked for once more, once per visit to this page.
    const asked = useRef(false);
    useEffect(() => {
        const waiting = result?.data?.filter((b) => ['refund_pending', 'refund_failed'].includes(b.payment_status)) ?? [];
        if (asked.current || !waiting.length) return;
        asked.current = true;
        Promise.all(waiting.map((b) => api(`bookings/${b.ref}/cancel`))).then(reload);
    }, [result, reload]);

    const cancel = async () => {
        const answer = await api(`bookings/${cancelling.ref}/cancel`);
        setProblem(answer.failed ? answer : null);
        if (!answer.failed) toast(answer.payment === 'refunded' ? 'Cancelled and refunded.' : 'Booking cancelled.');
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
            {problem && <ErrorNote>{messageFor(problem)}</ErrorNote>}
            {result.data.length === 0 && (
                <Note title="No trips yet">
                    <p>Hotels you book appear here.</p>
                    <Link className="btn btn-primary" href="/">Browse hotels</Link>
                </Note>
            )}
            {Object.entries(GROUPS).map(([group, title]) => {
                const trips = result.data.filter((b) => tripGroup(b, utcToday()) === group);
                return trips.length > 0 && (
                    <section key={group} className="group" aria-label={title}>
                        <h2>{title}</h2>
                        <ul className="row-list">
                            {trips.map((booking) => <Trip key={booking.id} booking={booking} onCancel={() => setCancelling(booking)} />)}
                        </ul>
                    </section>
                );
            })}
            {cancelling && (
                <CancelSheet onConfirm={cancel} onClose={() => setCancelling(null)}
                    stay={{ name: cancelling.rooms.hotels.name, in: cancelling.check_in, out: cancelling.check_out, total: cancelling.total_usd, payment: cancelling.payment_status }} />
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
