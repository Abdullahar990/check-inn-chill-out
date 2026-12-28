'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);
const signedOut = { ready: true, session: null, profile: null };

export default function AuthProvider({ children }) {
    const router = useRouter();
    const pathname = usePathname();
    const [state, setState] = useState({ ready: false, session: null, profile: null });

    const refresh = useCallback(async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
            setState(signedOut);
            return null;
        }
        const { data, error } = await supabase.from('profiles').select('username, role')
            .eq('id', session.user.id).abortSignal(AbortSignal.timeout(8000)).maybeSingle();
        if (!data && !error) {
            // The account was deleted after 24 hours but the browser still holds its session.
            await supabase.auth.signOut({ scope: 'local' });
            setState(signedOut);
            // Back to the same page and dates once there is a new account.
            const here = window.location.pathname + window.location.search;
            router.replace(here === '/' || here.startsWith('/signup') ? '/signup' : `/signup?next=${encodeURIComponent(here)}`);
            return null;
        }
        setState((old) => ({ ready: true, session, profile: data ?? old.profile }));
        return data;
    }, [router]);

    // Checked again on every page change, so a deleted account is noticed.
    useEffect(() => {
        const check = async () => { await refresh(); };
        check();
    }, [refresh, pathname]);

    useEffect(() => {
        const { data } = supabase.auth.onAuthStateChange((event) => {
            if (event === 'SIGNED_OUT') setState(signedOut);
        });
        return () => data.subscription.unsubscribe();
    }, []);

    // Resolves to an error, or null when the demo account is ready.
    const start = async (username, role) => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
            const { error } = await supabase.auth.signInAnonymously();
            if (error) return error;
        }
        const { error } = await supabase.rpc('create_profile', { p_username: username, p_role: role });
        if (error) return error;
        return (await refresh()) ? null : new Error('profile not loaded');
    };

    // A full page load drops every piece of the old account from memory.
    const signOut = async () => {
        await supabase.auth.signOut({ scope: 'local' });
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign('/');
    };

    return <AuthContext.Provider value={{ ...state, start, signOut, refresh }}>{children}</AuthContext.Provider>;
}
