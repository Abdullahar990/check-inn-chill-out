'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from './AuthProvider';

// Renders children only for a demo account (and, with `owner`, only for owners).
export default function Gate({ owner = false, children }) {
    const { ready, session, profile } = useAuth();
    const router = useRouter();

    useEffect(() => {
        if (ready && !session) {
            const here = window.location.pathname + window.location.search;
            router.replace(`/signup?next=${encodeURIComponent(here)}`);
        }
    }, [ready, session, router]);

    if (!ready || !session) return <p className="note" role="status">Loading...</p>;
    if (!profile) return <p className="note" role="alert">We could not load your account. Reload the page to try again.</p>;
    if (owner && profile.role !== 'owner') {
        return (
            <div className="note">
                <p>This page is for owner accounts. You are signed in as a guest.</p>
                <p><Link href="/">Back to hotels</Link> or <Link href="/UserInfo">your bookings</Link></p>
            </div>
        );
    }
    return children;
}
