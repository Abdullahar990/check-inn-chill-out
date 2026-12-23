"use client";
import { Suspense, useCallback, useState } from 'react';
import { MapPin, Coffee, Wifi, Phone, Sparkles, Dumbbell, CookingPot } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import styles from '../CSS/details.module.css';
import Navbar from '../components/Navbar';
import Gallery from '../components/GalleryImage';
import { useAuth } from '../components/AuthProvider';
import { supabase, errorText } from '../../lib/supabase';
import { ASLEEP_NOTE, loadHotels } from '../../lib/hotels';
import { useLoad } from '../../lib/useLoad';
import { MAX_NIGHTS, addDays, nights, stayError, today, totalPrice } from '../../lib/dates';

const FACILITIES = {
    wifi: ['Wifi', Wifi], spa: ['Spa', Sparkles], food: ['Food', Coffee],
    telephone: ['Telephone', Phone], gym: ['Gym', Dumbbell], kitchen: ['Kitchen', CookingPot],
};
const PHOTOS = ['/Capetown.png', '/Saopaulo.png', '/Paris.png', '/pool-night.png'];

function Booking({ hotel, asleep }) {
    const params = useSearchParams();
    const router = useRouter();
    const { ready, session } = useAuth();
    const [checkIn, setCheckIn] = useState(() => params.get('in') || addDays(today(), 1));
    const [checkOut, setCheckOut] = useState(() => params.get('out') || addDays(today(), 2));
    const invalid = stayError(checkIn, checkOut);

    const load = useCallback(async () => (invalid || asleep ? {} : supabase
        .rpc('rooms_free', { p_hotel: hotel.id, p_in: checkIn, p_out: checkOut })), [hotel.id, asleep, invalid, checkIn, checkOut]);
    const [free] = useLoad(load);

    const reserve = () => {
        const stay = `id=${hotel.id}&in=${checkIn}&out=${checkOut}`;
        router.push(session ? `/Payment?${stay}` : `/signup?next=${encodeURIComponent(`/Details?${stay}`)}`);
    };

    return (
        <div className={styles.bookingCard}>
            <div className={styles.dateSelection}>
                <label className={styles.dateBox}>
                    <span className={styles.dateLabel}>CHECK-IN</span>
                    <input type="date" className={styles.dateValue} value={checkIn} min={today()} max={addDays(today(), 365)} onChange={(e) => setCheckIn(e.target.value)} />
                </label>
                <label className={styles.dateBox}>
                    <span className={styles.dateLabel}>CHECK-OUT</span>
                    <input type="date" className={styles.dateValue} value={checkOut} min={addDays(checkIn || today(), 1)} max={addDays(checkIn || today(), MAX_NIGHTS)} onChange={(e) => setCheckOut(e.target.value)} />
                </label>
            </div>

            <div className={styles.propertyDetails}>
                <div className={styles.headingPriceRow}>
                    <h2 className={styles.propertyDetailsHeading}>What this place offers</h2>
                    <div className={styles.price}>${hotel.price_usd} night</div>
                </div>
                <div className={styles.amenities}>
                    {hotel.facilities.map((key) => {
                        const [label, Icon] = FACILITIES[key];
                        return (
                            <div key={key} className={styles.amenity}>
                                <Icon size={18} aria-hidden="true" />
                                <span>{label}</span>
                            </div>
                        );
                    })}
                </div>
                <div className={styles.specifications} role="status">
                    {invalid || (asleep ? ASLEEP_NOTE
                        : !free ? 'Checking free rooms...'
                            : free.error ? errorText(free.error)
                                : `${free.data} of ${hotel.room_count} rooms free. ${nights(checkIn, checkOut)} night(s), total $${totalPrice(hotel.price_usd, checkIn, checkOut)}.`)}
                </div>
            </div>
            <button className={styles.reserveButton} onClick={reserve} disabled={!ready || asleep || !!invalid || !free?.data}>Reserve</button>
        </div>
    );
}

function Hotel() {
    const id = useSearchParams().get('id') ?? '';
    const userId = useAuth().session?.user.id;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when the account changes
    const load = useCallback(() => loadHotels(id), [id, userId]);
    const [result, reload] = useLoad(load);

    if (!result) return <p className="note" role="status">Loading hotel...</p>;
    if (result.failed) {
        return (
            <div className="note" role="alert">
                <p>The hotel could not be loaded.</p>
                <button className="btn" onClick={reload}>Try again</button>
            </div>
        );
    }
    const hotel = result.hotels[0];
    if (!hotel) return <p className="note">Hotel not found. <Link href="/">Back to hotels</Link></p>;

    return (
        <>
            {result.asleep && <p className="note" role="status">{ASLEEP_NOTE}</p>}
            <div className={styles.content}>
                <div className={styles.mainImageContainer}>
                    <Image src={hotel.image} alt={`Demo photo for ${hotel.name}`} className={styles.mainImage} fill sizes="(max-width: 768px) 100vw, 600px" priority />
                </div>

                <div className={styles.galleryContainer}>
                    <div className={styles.galleryGrid}>
                        {PHOTOS.map((src, i) => <Gallery key={src} src={src} alt={`Demo gallery photo ${i + 1}`} />)}
                    </div>
                </div>

                <div className={styles.detailsContainer}>
                    <div className={styles.leftColumn}>
                        <div className={styles.locationBar}>
                            <MapPin className={styles.locationIcon} aria-hidden="true" />
                            <div>
                                <h1 className={styles.locationText}>{hotel.name}</h1>
                                <p>{hotel.location}</p>
                                <p>{hotel.room_count} rooms</p>
                            </div>
                        </div>
                    </div>
                </div>
                <div className={styles.rightColumn}>
                    <Booking key={hotel.id} hotel={hotel} asleep={result.asleep} />
                </div>
            </div>
        </>
    );
}

export default function Details() {
    return (
        <main className={styles.container}>
            <Navbar />
            <Suspense>
                <Hotel />
            </Suspense>
        </main>
    );
}
