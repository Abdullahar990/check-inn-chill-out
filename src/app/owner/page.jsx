"use client";
import { useCallback, useState } from 'react';
import Image from 'next/image';
import styles from '../CSS/owner.module.css';
import UserDetails from '../components/Userdetails';
import UserRoles from '../components/UserRoles';
import UserButton from '../components/UserButton';
import Gate from '../components/Gate';
import { useAuth } from '../components/AuthProvider';
import { supabase, errorText } from '../../lib/supabase';
import { useLoad } from '../../lib/useLoad';

function HotelCard({ hotel, stays, onChange }) {
    const [editing, setEditing] = useState(false);
    const [name, setName] = useState(hotel.name);
    const [price, setPrice] = useState(hotel.price_usd);
    const [error, setError] = useState('');

    const finish = ({ error: failed }) => {
        setError(failed ? errorText(failed) : '');
        if (!failed) {
            setEditing(false);
            onChange();
        }
    };
    const save = async (e) => {
        e.preventDefault();
        finish(await supabase.from('hotels').update({ name: name.trim(), price_usd: Number(price) }).eq('id', hotel.id));
    };
    const remove = async () => {
        if (!window.confirm(`Delete ${hotel.name} and its stays?`)) return;
        finish(await supabase.from('hotels').delete().eq('id', hotel.id));
    };

    return (
        <div className={styles.commentCard}>
            <div className={styles.commentImage}>
                <Image src={hotel.image} alt={`Demo photo for ${hotel.name}`} fill sizes="(max-width: 768px) 100vw, 1300px" />
            </div>
            <div className={styles.commentContent}>
                {editing ? (
                    <form onSubmit={save} className="row">
                        <label>Name <input value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={80} /></label>
                        <label>Price per night (USD) <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} required min={1} max={10000} step={1} /></label>
                        <button type="submit" className="btn">Save</button>
                        <button type="button" className="btn" onClick={() => setEditing(false)}>Discard</button>
                    </form>
                ) : (
                    <>
                        <h2 className={styles.commentTitle}>{hotel.name}</h2>
                        <p className={styles.commentText}>{hotel.location}, ${hotel.price_usd} night, {hotel.room_count} rooms</p>
                        <div className="row">
                            <button className="btn" onClick={() => { setName(hotel.name); setPrice(hotel.price_usd); setEditing(true); }}>Edit</button>
                            <button className="btn btn-danger" onClick={remove}>Delete</button>
                        </div>
                    </>
                )}
                {error && <p className="note" role="alert">{error}</p>}
                <h3 className={styles.commentTitle}>Stays</h3>
                {stays.length === 0 && <p className={styles.commentText}>No stays yet.</p>}
                <ul className={styles.commentText}>
                    {stays.map((stay) => (
                        <li key={stay.id}>
                            {stay.guest_name}, room {stay.rooms.number}, {stay.check_in} to {stay.check_out}, ${stay.total_usd}, {stay.status}
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}

function Hotels() {
    const userId = useAuth().session.user.id;
    const load = useCallback(async () => {
        const [hotels, stays] = await Promise.all([
            supabase.from('hotels').select('*').eq('owner_id', userId).order('id'),
            supabase.from('bookings')
                .select('id, guest_name, check_in, check_out, total_usd, status, rooms!inner(number, hotel_id, hotels!inner(owner_id))')
                .eq('rooms.hotels.owner_id', userId).order('check_in'),
        ]);
        return { hotels: hotels.data, stays: stays.data, error: hotels.error || stays.error };
    }, [userId]);
    const [result, reload] = useLoad(load);

    // Keep the list on screen while it reloads after an edit.
    if (!result) return <p className="note" role="status">Loading your hotels...</p>;
    if (result.error) return <p className="note" role="alert">{errorText(result.error)}</p>;

    return (
        <div className={styles.commentsContainer}>
            {result.hotels.length === 0 && <p className="note">You have no hotels yet. Use Add Hotel to make one.</p>}
            {result.hotels.map((hotel) => (
                <HotelCard key={hotel.id} hotel={hotel} onChange={reload}
                    stays={result.stays.filter((stay) => stay.rooms.hotel_id === hotel.id)} />
            ))}
        </div>
    );
}

export default function Owner() {
    return (
        <main className={styles.userInfoContainer}>
            <Gate owner>
                <div className={styles.userHeader}>
                    <UserDetails />
                    <UserButton content="Add Hotel" href="/AddHotel" />
                </div>
                <UserRoles role="owner" />
                <Hotels />
            </Gate>
        </main>
    );
}
