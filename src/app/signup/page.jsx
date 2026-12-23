'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import styles from '../CSS/signup.module.css';
import { useAuth } from '../components/AuthProvider';
import { errorText } from '../../lib/supabase';

// Only paths on this site, so ?next= cannot send a visitor elsewhere.
const nextPath = (fallback) => {
    const next = new URLSearchParams(window.location.search).get('next');
    if (!next) return fallback;
    const url = new URL(next, window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search : fallback;
};

const Signup = () => {
    const { ready, profile, start, signOut } = useAuth();
    const router = useRouter();
    const [username, setUsername] = useState('');
    const [role, setRole] = useState('guest');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (username.trim().length < 3) {
            setError('Username must be at least 3 characters.');
            return;
        }
        setBusy(true);
        setError('');
        const failed = await start(username.trim(), role);
        if (failed) {
            setError(errorText(failed));
            setBusy(false);
            return;
        }
        router.push(nextPath(role === 'owner' ? '/owner' : '/'));
    };

    return (
        <main className={styles.container}>
            <div className={styles.formCard}>
                <div className={styles.logoContainer}>
                    <div className={styles.logo}>
                        <Image src="/image.png" alt="Check INN, Chill Out logo" width={180} height={180} priority />
                    </div>
                    <h1 className={styles.title}>Start a demo</h1>
                </div>

                {profile && !busy ? (
                    <div className={styles.loginLink}>
                        <div>
                            <p>You are signed in as {profile.username} ({profile.role}).</p>
                            <p><Link href="/">Browse hotels</Link></p>
                            <button type="button" className={styles.signupButton} onClick={signOut}>Sign out to start again</button>
                        </div>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit}>
                        {error && <div className={styles.formError} role="alert">{error}</div>}

                        <div className={styles.formGroup}>
                            <label htmlFor="username">Username</label>
                            <input type="text" id="username" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={40} autoComplete="off" />
                        </div>

                        <div className={styles.formGroup}>
                            <label htmlFor="role">Role</label>
                            <select id="role" value={role} onChange={(e) => setRole(e.target.value)}>
                                <option value="guest">Guest: book hotels</option>
                                <option value="owner">Owner: manage hotels</option>
                            </select>
                        </div>

                        <p className={styles.loginLink}>No email or password. This demo account is deleted after 24 hours.</p>

                        <button type="submit" disabled={!ready || busy} className={styles.signupButton}>
                            {busy ? 'Starting...' : 'Start demo'}
                        </button>
                        <p className={styles.loginLink}><Link href="/">Browse hotels without an account</Link></p>
                    </form>
                )}
            </div>
        </main>
    );
};

export default Signup;
