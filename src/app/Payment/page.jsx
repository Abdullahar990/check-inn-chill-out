"use client";
import { Suspense, useCallback, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import styles from '../CSS/payment.module.css';
import Navbar from '../components/Navbar';
import Gate from '../components/Gate';
import { supabase, errorText } from '../../lib/supabase';
import { ASLEEP_NOTE, loadHotels } from '../../lib/hotels';
import { useLoad } from '../../lib/useLoad';
import { nights, stayError, totalPrice } from '../../lib/dates';

function Summary() {
    const params = useSearchParams();
    const router = useRouter();
    const id = params.get('id') ?? '';
    const checkIn = params.get('in') ?? '';
    const checkOut = params.get('out') ?? '';
    const load = useCallback(() => loadHotels(id), [id]);
    const [result] = useLoad(load);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    if (!result) return <p className="note" role="status">Loading...</p>;
    if (result.failed) return <p className="note" role="alert">The hotel could not be loaded. Reload the page to try again.</p>;
    const hotel = result.hotels[0];
    const invalid = stayError(checkIn, checkOut);
    if (!hotel || invalid) {
        return <p className="note">{hotel ? invalid : 'Hotel not found.'} <Link href={hotel ? `/Details?id=${hotel.id}` : '/'}>Go back</Link></p>;
    }

    const confirmBooking = async () => {
        setBusy(true);
        setError('');
        const { error: failed } = await supabase.rpc('book_hotel', { p_hotel: hotel.id, p_in: checkIn, p_out: checkOut });
        if (failed) {
            setError(errorText(failed));
            setBusy(false);
            return;
        }
        router.push('/UserInfo');
    };

    return (
        <div className={styles.formInnerContainer}>
            <dl className={styles.summary}>
                <dt>Hotel</dt><dd>{hotel.name}, {hotel.location}</dd>
                <dt>Check-in</dt><dd>{checkIn}</dd>
                <dt>Check-out</dt><dd>{checkOut}</dd>
                <dt>Nights</dt><dd>{nights(checkIn, checkOut)}</dd>
                <dt>Total</dt><dd>${totalPrice(hotel.price_usd, checkIn, checkOut)}</dd>
            </dl>
            <p className="note">Simulated payment. No card details are asked for or stored.</p>
            {result.asleep && <p className="note" role="status">{ASLEEP_NOTE}</p>}
            {error && <p className="note" role="alert">{error}</p>}
            <button type="button" className={styles.doneButton} onClick={confirmBooking} disabled={busy || result.asleep}>
                {busy ? 'Booking...' : 'Confirm booking (no payment)'}
            </button>
            <p><Link className={styles.changeDates} href={`/Details?id=${hotel.id}&in=${checkIn}&out=${checkOut}`}>Change dates</Link></p>
        </div>
    );
}

export default function Payment() {
    return (
        <>
            <Navbar />
            <main className={styles.container}>
                <div className={styles.paymentContainer}>
                    <h1 className={styles.title}>Confirm your stay</h1>
                    <div className={styles.formContainer}>
                        <Gate>
                            <Suspense>
                                <Summary />
                            </Suspense>
                        </Gate>
                    </div>
                </div>
            </main>
        </>
    );
}
