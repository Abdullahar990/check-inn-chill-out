import Link from 'next/link';
import styles from '../components_css/userroles.module.css';

const TABS = [['guest', 'Guest', '/UserInfo'], ['owner', 'Owner', '/owner']];

export default function UserRoles({ role }) {
    return (
        <nav className={styles.userRoles} aria-label="Account pages">
            {TABS.map(([key, label, href]) => (
                <Link key={key} href={href} aria-current={role === key ? 'page' : undefined}
                    className={`${styles.roleTab} ${role === key ? styles.activeTab : ''}`}>
                    {label}
                </Link>
            ))}
        </nav>
    );
}
