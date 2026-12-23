"use client";
import { Suspense, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import styles from '../CSS/home.module.css';
import Categorybar from './Categorybar';
import Navbar from './Navbar';
import { useAuth } from './AuthProvider';
import { ASLEEP_NOTE, loadHotels } from '../../lib/hotels';
import { useLoad } from '../../lib/useLoad';

function Grid({ category }) {
    const userId = useAuth().session?.user.id;
    const search = (useSearchParams().get('q') ?? '').trim().toLowerCase();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when the account changes
    const load = useCallback(() => loadHotels(), [userId]);
    const [result, reload] = useLoad(load);

    if (!result) return <p className="note" role="status">Loading hotels...</p>;
    if (result.failed) {
        return (
            <div className="note" role="alert">
                <p>The hotels could not be loaded.</p>
                <button className="btn" onClick={reload}>Try again</button>
            </div>
        );
    }
    const hotels = result.hotels.filter((h) =>
        (!category || h.category === category) && `${h.name} ${h.location}`.toLowerCase().includes(search));

    return (
        <>
            {result.asleep && <p className="note" role="status">{ASLEEP_NOTE}</p>}
            {hotels.length === 0 && (
                <p className="note">No hotels match. <Link href="/">Show all hotels</Link></p>
            )}
            <div className={styles.destinationsGrid}>
                {hotels.map((hotel) => (
                    <div key={hotel.id} className={styles.destinationCard}>
                        <div className={styles.cardImage}>
                            <Image src={hotel.image} alt={`Demo photo for ${hotel.name}`} fill sizes="(max-width: 768px) 100vw, 400px" />
                        </div>
                        <div className={styles.cardContent}>
                            <h2 className={styles.location}>{hotel.name}</h2>
                            <p className={styles.price}>{hotel.location}</p>
                            <p className={styles.price}>${hotel.price_usd} night</p>
                            {hotel.owner_id && <p>Visible only to your account</p>}
                            <Link className={styles.viewDetail} href={`/Details?id=${hotel.id}`} aria-label={`View details of ${hotel.name}`}>
                                <span className={styles.viewContent}>View Details</span>
                            </Link>
                        </div>
                    </div>
                ))}
            </div>
        </>
    );
}

export default function HotelList({ category }) {
    return (
        <main className={styles.container}>
            <Navbar />
            <h1 className="sr-only">Hotels</h1>
            <Categorybar />
            <Suspense>
                <Grid category={category} />
            </Suspense>
        </main>
    );
}
