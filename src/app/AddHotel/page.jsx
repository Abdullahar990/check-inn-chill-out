"use client";
import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import styles from '../CSS/addhotel.module.css';
import Userdetails from '../components/Userdetails';
import Gate from '../components/Gate';
import { supabase, errorText } from '../../lib/supabase';

const CATEGORIES = ['house', 'beach', 'pool', 'hiking', 'landmark', 'deals', 'food', 'bed'];
const FACILITIES = ['wifi', 'spa', 'food', 'telephone', 'gym', 'kitchen'];
const PHOTOS = ['/Capetown.png', '/Saopaulo.png', '/Paris.png', '/pool-night.png'];

function HotelForm() {
    const router = useRouter();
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
        router.push('/owner');
    };

    return (
        <form onSubmit={save}>
            <div className={styles.header}>
                <Userdetails />
                <button type="submit" disabled={busy} className={styles.saveButton}>
                    Save Info
                    <svg aria-hidden="true" className={styles.downloadIcon} width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                </button>
            </div>

            <div className={styles.formContainer}>
                <h1 className={styles.formTitle}>Add Hotel Info</h1>
                <p>Hotels you add are visible only to this demo account.</p>
                {error && <p className="note" role="alert">{error}</p>}

                <div className={styles.formGroup}>
                    <label className={styles.label} htmlFor="name">Hotel Name</label>
                    <input id="name" name="name" className={styles.input} placeholder="Enter hotel name" required minLength={3} maxLength={80} />
                </div>
                <div className={styles.formGroup}>
                    <label className={styles.label} htmlFor="location">Location</label>
                    <input id="location" name="location" className={styles.input} placeholder="Enter hotel location" required minLength={3} maxLength={80} />
                </div>
                <div className={styles.formGroup}>
                    <label className={styles.label} htmlFor="category">Category</label>
                    <select id="category" name="category" className={styles.input}>
                        {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                </div>
                <div className={styles.formGroup}>
                    <label className={styles.label} htmlFor="price">Price per night (USD)</label>
                    <input id="price" name="price" type="number" className={styles.input} placeholder="Enter price per night" required min={1} max={10000} step={1} />
                </div>
                <div className={styles.formGroup}>
                    <label className={styles.label} htmlFor="rooms">Rooms</label>
                    <input id="rooms" name="rooms" type="number" className={styles.input} placeholder="Number of rooms available" required min={1} max={50} step={1} />
                </div>

                <fieldset className={styles.formGroup}>
                    <legend className={styles.label}>Facilities provided?</legend>
                    <div className={styles.facilitiesGrid}>
                        {FACILITIES.map((facility) => (
                            <label key={facility} className={styles.facilityOption}>
                                <input type="checkbox" name="facilities" value={facility} className={styles.checkbox} />
                                <span className={styles.facilityName}>{facility.toUpperCase()}</span>
                            </label>
                        ))}
                    </div>
                </fieldset>

                <fieldset className={styles.formGroup}>
                    <legend className={styles.label}>Photo</legend>
                    <div className={styles.imagesGrid}>
                        {PHOTOS.map((src, i) => (
                            <label key={src} className={styles.imagePreview}>
                                <input type="radio" name="image" value={src} defaultChecked={i === 0} />
                                <Image src={src} alt={`Demo photo ${i + 1}`} width={240} height={200} className={styles.previewImage} />
                            </label>
                        ))}
                    </div>
                </fieldset>
                <p><Link href="/owner">Back to your hotels</Link></p>
            </div>
        </form>
    );
}

export default function AddHotel() {
    return (
        <main className={styles.container}>
            <Gate owner>
                <HotelForm />
            </Gate>
        </main>
    );
}
