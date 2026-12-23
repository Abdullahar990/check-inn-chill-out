'use client';
import styles from '../components_css/Category_bar.module.css';
import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';

export default function Categorybar() {
    const categoryIcons = [
        { id: 1, name: 'bed', src: '/bed.png', alt: 'Accommodation' },
        { id: 2, name: 'landmark', src: '/landmark.png', alt: 'Landmarks' },
        { id: 3, name: 'beach', src: '/beach.png', alt: 'Beaches' },
        { id: 4, name: 'food', src: '/food.png', alt: 'Food & Dining' },
        { id: 5, name: 'house', src: '/house.png', alt: 'Vacation Homes' },
        { id: 6, name: 'pool', src: '/pool.png', alt: 'Pools' },
        { id: 7, name: 'hiking', src: '/hiking.png', alt: 'Hiking' },
        { id: 8, name: 'deals', src: '/deals.png', alt: 'Special Deals' }
    ];

    const selectedCategory = useParams().categories;
    return (
        <nav className={styles.categoryBar} aria-label="Hotel categories">
            <div className={styles.categoryScroll}>
                {categoryIcons.map((icon) => {
                    const active = selectedCategory === icon.name;
                    return (
                        // Choosing the active category again clears the filter.
                        <Link key={icon.id} href={active ? '/' : `/home/${icon.name}`} title={icon.alt} aria-current={active ? 'page' : undefined}
                            className={`${styles.categoryItem} ${active ? styles.active : ''}`}>
                            <Image src={icon.src} alt={icon.alt} width={24} height={24} className={styles.categoryIcon} />
                        </Link>
                    );
                })}
            </div>
        </nav>
    );
}
