'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Briefcase, Hotel, House, Search, SlidersHorizontal, User } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { initRefraction } from '../../kit/glass.js';
import { setTheme, watchTheme } from '../../lib/theme';
import { CATEGORIES } from '../../lib/view';
import { isSheetPath } from '@/lib/sheetHistory';

const SECTIONS = { '/UserInfo': 'trips', '/Booking': 'trips', '/EditInfo': 'account', '/owner': 'hotels', '/AddHotel': 'hotels', '/signup': 'account' };

function DisplayMenu({ buttonRef, open, onClose }) {
    const ref = useRef(null);
    const router = useRouter();
    const pathname = usePathname();
    const dark = useSyncExternalStore(watchTheme, () => document.documentElement.dataset.theme === 'dark', () => false);
    const category = pathname.startsWith('/home/') ? pathname.slice(6) : '';

    useEffect(() => {
        if (!open) return;
        ref.current.querySelector('input').focus();
        const outside = (e) => { if (!ref.current.contains(e.target) && !buttonRef.current.contains(e.target)) onClose(); };
        const escape = (e) => {
            if (e.key !== 'Escape') return;
            onClose();
            buttonRef.current.focus();
        };
        document.addEventListener('pointerdown', outside);
        document.addEventListener('focusin', outside);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('pointerdown', outside);
            document.removeEventListener('focusin', outside);
            document.removeEventListener('keydown', escape);
        };
    }, [open, onClose, buttonRef]);

    return (
        <div ref={ref} id="display-menu" className="menu glass" data-refract hidden={!open}>
            <label className="row">Dark appearance
                <input className="switch" type="checkbox" role="switch" checked={dark} onChange={(e) => setTheme(e.target.checked)} />
            </label>
            <label className="row">Type of stay
                <select value={category} onChange={(e) => { onClose(); router.push(e.target.value ? `/home/${e.target.value}` : '/'); }}>
                    <option value="">All types</option>
                    {Object.entries(CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
            </label>
            <a className="row" href="https://github.com/Abdullahar990/check-inn-chill-out/blob/main/CREDITS.md">Photo credits</a>
        </div>
    );
}

// The floating bar, its menu (a sibling, so glass is never inside glass) and the phone tab bar.
export default function Chrome() {
    const pathname = usePathname();
    const { profile } = useAuth();
    const [menu, setMenu] = useState(false);
    const [seenPath, setSeenPath] = useState(pathname);
    const button = useRef(null);
    const owner = profile?.role === 'owner';
    const section = SECTIONS[pathname] ?? (pathname === '/' || pathname.startsWith('/home') || isSheetPath(pathname) ? 'stays' : ''); // '' on an unknown address
    const current = (name) => (section === name ? 'page' : undefined);
    const closeMenu = useState(() => () => setMenu(false))[0];

    if (seenPath !== pathname) {
        setSeenPath(pathname);
        setMenu(false);
    }

    useEffect(() => initRefraction(), []);

    return (
        <>
            <div className="top-wrap">
                <header className="top glass" data-refract>
                    <Link href="/" className="brand"><House className="icon" aria-hidden="true" />Check INN</Link>
                    <nav className="top-links" aria-label="Main">
                        <Link className="btn btn-bar" href="/" aria-current={current('stays')}>Stays</Link>
                        <Link className="btn btn-bar" href="/UserInfo" aria-current={current('trips')}>Trips</Link>
                        {owner && <Link className="btn btn-bar" href="/owner" aria-current={current('hotels')}>Hotels</Link>}
                    </nav>
                    <button ref={button} type="button" className="icon-btn" aria-label="Display options" aria-expanded={menu} aria-controls="display-menu" onClick={() => setMenu((open) => !open)}>
                        <SlidersHorizontal className="icon" aria-hidden="true" />
                    </button>
                    {profile
                        ? <Link className="btn btn-bar account" href="/EditInfo" aria-current={current('account')}><User className="icon" aria-hidden="true" /><span>{profile.username}</span></Link>
                        : <Link className="btn btn-primary" href="/signup">Start demo</Link>}
                </header>
                <DisplayMenu buttonRef={button} open={menu} onClose={closeMenu} />
            </div>
            <nav className="tabs glass" data-refract aria-label="Main">
                <Link href="/" aria-current={current('stays')}><Search className="icon" aria-hidden="true" />Stays</Link>
                <Link href="/UserInfo" aria-current={current('trips')}><Briefcase className="icon" aria-hidden="true" />Trips</Link>
                {owner && <Link href="/owner" aria-current={current('hotels')}><Hotel className="icon" aria-hidden="true" />Hotels</Link>}
                <Link href={profile ? '/EditInfo' : '/signup'} aria-current={current('account')}><User className="icon" aria-hidden="true" />Account</Link>
            </nav>
        </>
    );
}
