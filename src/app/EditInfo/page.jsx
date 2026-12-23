"use client";
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import styles from '../CSS/editinfo.module.css';
import Userdetails from '../components/Userdetails';
import Gate from '../components/Gate';
import { useAuth } from '../components/AuthProvider';
import { supabase, errorText } from '../../lib/supabase';

function EditForm() {
    const router = useRouter();
    const { session, profile, refresh } = useAuth();
    const [username, setUsername] = useState(profile.username);
    const [error, setError] = useState('');

    const save = async (e) => {
        e.preventDefault();
        if (username.trim().length < 3) {
            setError('Username must be at least 3 characters.');
            return;
        }
        const { error: failed } = await supabase.from('profiles').update({ username: username.trim() }).eq('id', session.user.id);
        if (failed) {
            setError(errorText(failed));
            return;
        }
        await refresh();
        router.push('/UserInfo');
    };

    return (
        <form onSubmit={save}>
            <div className={styles.header}>
                <Userdetails />
                <button type="submit" className={styles.saveButton}>
                    Save Info
                    <svg aria-hidden="true" className={styles.downloadIcon} width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                </button>
            </div>

            <div className={styles.formContainer}>
                <h1 className={styles.formTitle}>Edit User Info</h1>
                {error && <p className="note" role="alert">{error}</p>}
                <div className={styles.formGroup}>
                    <label htmlFor="username" className={styles.label}>Username</label>
                    <input id="username" type="text" className={styles.input} value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={40} />
                </div>
                <p><Link href="/UserInfo">Back without saving</Link></p>
            </div>
        </form>
    );
}

export default function EditInfo() {
    return (
        <main className={styles.container}>
            <Gate>
                <EditForm />
            </Gate>
        </main>
    );
}
