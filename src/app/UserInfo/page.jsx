"use client";
import { useCallback, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import styles from '../CSS/userinfo.module.css';
import UserDetails from '../components/Userdetails';
import UserRoles from '../components/UserRoles';
import UserButton from '../components/UserButton';
import Gate from '../components/Gate';
import { useAuth } from '../components/AuthProvider';
import { supabase, errorText } from '../../lib/supabase';
import { useLoad } from '../../lib/useLoad';

function Bookings() {
    const userId = useAuth().session.user.id;
    const load = useCallback(async () => supabase.from('bookings')
        .select('id, check_in, check_out, total_usd, status, rooms(number, hotels(id, name, location, image))')
        .eq('guest_id', userId).order('check_in'), [userId]);
    const [result, reload] = useLoad(load);
    const [error, setError] = useState('');

    const cancel = async (id) => {
        if (!window.confirm('Cancel this booking?')) return;
        const { error: failed } = await supabase.from('bookings').update({ status: 'cancelled' }).eq('id', id);
        setError(failed ? errorText(failed) : '');
        reload();
    };

    if (!result) return <p className="note" role="status">Loading bookings...</p>;
    if (result.error) return <p className="note" role="alert">{errorText(result.error)}</p>;

    return (
        <div className={styles.commentsContainer}>
            {error && <p className="note" role="alert">{error}</p>}
            {result.data.length === 0 && <p className="note">No bookings yet. <Link href="/">Browse hotels</Link></p>}
            {result.data.map((booking) => {
                const hotel = booking.rooms.hotels;
                return (
                    <div key={booking.id} className={styles.commentCard}>
                        <div className={styles.commentImage}>
                            <Image src={hotel.image} alt={`Demo photo for ${hotel.name}`} fill sizes="(max-width: 768px) 100vw, 30vw" />
                        </div>
                        <div className={styles.commentContent}>
                            <h2 className={styles.commentTitle}><Link href={`/Details?id=${hotel.id}`}>{hotel.name}</Link></h2>
                            <p className={styles.commentText}>
                                {hotel.location}, room {booking.rooms.number}<br />
                                {booking.check_in} to {booking.check_out}, ${booking.total_usd}<br />
                                Status: {booking.status}
                            </p>
                            {booking.status === 'confirmed' && (
                                <button className="btn btn-danger" onClick={() => cancel(booking.id)}>Cancel booking</button>
                            )}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

export default function UserInfo() {
    return (
        <main className={styles.userInfoContainer}>
            <Gate>
                <div className={styles.userHeader}>
                    <UserDetails />
                    <UserButton content="Edit Info" href="/EditInfo" />
                </div>
                <UserRoles role="guest" />
                <Bookings />
            </Gate>
        </main>
    );
}
