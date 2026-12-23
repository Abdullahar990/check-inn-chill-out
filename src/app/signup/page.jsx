'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ErrorNote } from '../components/States';
import { useAuth } from '../components/AuthProvider';
import { errorText } from '../../lib/supabase';
import { nextPath } from '../../lib/nextPath';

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
        const next = new URLSearchParams(window.location.search).get('next');
        router.push(nextPath(next, window.location.origin, role === 'owner' ? '/owner' : '/'));
    };

    return (
        <main className="page wrap narrow">
            <h1>Start a demo</h1>
            {profile && !busy ? (
                <section className="panel">
                    <p>You are signed in as {profile.username} ({profile.role}).</p>
                    <div className="links">
                        <Link className="btn btn-primary" href="/">Browse hotels</Link>
                        <button type="button" className="btn btn-plain" onClick={signOut}>Sign out to start again</button>
                    </div>
                </section>
            ) : (
                <form className="panel" onSubmit={handleSubmit}>
                    {error && <ErrorNote>{error}</ErrorNote>}
                    <label className="field">Username
                        <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={40} autoComplete="off" />
                    </label>
                    <label className="field">Role
                        <select value={role} onChange={(e) => setRole(e.target.value)}>
                            <option value="guest">Guest: book hotels</option>
                            <option value="owner">Owner: manage hotels</option>
                        </select>
                    </label>
                    <p className="muted">No email or password. This demo account is deleted after 24 hours.</p>
                    <button type="submit" disabled={!ready || busy} className="btn btn-primary">
                        {busy ? 'Starting...' : 'Start demo'}
                    </button>
                    <p className="links"><Link href="/">Browse hotels without an account</Link></p>
                </form>
            )}
        </main>
    );
};

export default Signup;
