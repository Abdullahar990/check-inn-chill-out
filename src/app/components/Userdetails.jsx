'use client';
import Link from 'next/link'
import { useAuth } from './AuthProvider'
import styles from '../components_css/userdetails.module.css'

export default function Userdetails() {
    const { profile, signOut } = useAuth();
    return (
        <>
            <div className={styles.userProfile}>
                <div className={styles.userAvatar}>
                    <div className={styles.avatarIcon}>
                        <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                            <circle cx="12" cy="7" r="4"></circle>
                        </svg>
                    </div>
                </div>
                <div className={styles.userDetails}>
                    <p className={styles.userName}>{profile?.username}</p>
                    <span className={styles.userId}>{profile?.role === 'owner' ? 'Owner' : 'Guest'} demo account</span>
                    <div className="row">
                        <Link href="/">Browse hotels</Link>
                        <button type="button" className="btn" onClick={signOut}>Sign out</button>
                    </div>
                </div>
            </div>
        </>
    )
}
