'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import Gate from '../components/Gate';
import { ErrorNote } from '../components/States';
import { useToast } from '../components/Toast';
import { useAuth } from '../components/AuthProvider';
import { supabase, errorText } from '../../lib/supabase';

function Account() {
    const router = useRouter();
    const toast = useToast();
    const { session, profile, refresh, signOut } = useAuth();
    const [username, setUsername] = useState(profile.username);
    const [error, setError] = useState('');
    const owner = profile.role === 'owner';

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
        toast('Name saved.');
        router.push('/UserInfo');
    };

    return (
        <>
            <section className="panel">
                <h2>{profile.username}</h2>
                <p className="muted">{owner ? 'Owner' : 'Guest'} demo account. It is deleted after 24 hours.</p>
                <div className="links">
                    <Link className="btn btn-plain" href="/UserInfo">Your trips</Link>
                    {owner && <Link className="btn btn-plain" href="/owner">Your hotels</Link>}
                    <button type="button" className="btn btn-plain" onClick={signOut}><LogOut className="icon" aria-hidden="true" />Sign out</button>
                </div>
            </section>
            <form className="panel" onSubmit={save}>
                <h2>Change your name</h2>
                {error && <ErrorNote>{error}</ErrorNote>}
                <label className="field">Username
                    <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={40} autoComplete="off" />
                </label>
                <button type="submit" className="btn btn-primary">Save name</button>
            </form>
        </>
    );
}

export default function EditInfo() {
    return (
        <main className="page wrap narrow">
            <h1>Account</h1>
            <Gate>
                <Account />
            </Gate>
        </main>
    );
}
