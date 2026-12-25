'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from './AuthProvider';
import { ErrorNote, Note, Skeleton } from './States';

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

    if (!ready || !session) return <Skeleton label="Loading..." count={1} />;
    if (!profile) return <ErrorNote>We could not load your account. Reload the page to try again.</ErrorNote>;
    if (owner && profile.role !== 'owner') {
        return (
            <Note>
                <p>This page is for owner accounts. You are signed in as a guest.</p>
                <p className="links"><Link className="btn btn-primary" href="/">Back to hotels</Link><Link className="btn btn-plain" href="/UserInfo">Your trips</Link></p>
            </Note>
        );
    }
    return children;
}
