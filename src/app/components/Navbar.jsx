'use client';
import styles from '../components_css/Navbar.module.css'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from './AuthProvider'

export default function Navbar() {
    const router = useRouter();
    const { profile } = useAuth();

    const search = (e) => {
        e.preventDefault();
        router.push(`/?q=${encodeURIComponent(new FormData(e.currentTarget).get('q'))}`);
    };

    return (
        <header className={styles.header}>
            <Link href="/" className={styles.logo}>
                <Image src="/image.png" alt="Check INN, Chill Out home" width={80} height={80} />
            </Link>
            <form className={styles.searchBox} role="search" onSubmit={search}>
                <input type="search" name="q" aria-label="Search hotels" placeholder="Search hotels" className={styles.searchInput} />
                <button type="submit" className={styles.searchButton} aria-label="Search">
                    <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
                        <path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z" />
                    </svg>
                </button>
            </form>
            <Link href={profile ? '/UserInfo' : '/signup'} className={styles.userInfo}>
                <span className={styles.text}>{profile ? profile.username : 'Start demo'}</span>
                <span className={styles.userAvatar}>
                    <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                        <circle cx="12" cy="7" r="4"></circle>
                    </svg>
                </span>
            </Link>
        </header>
    )
}
