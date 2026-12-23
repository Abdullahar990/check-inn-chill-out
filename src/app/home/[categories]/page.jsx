"use client";
import { useParams } from 'next/navigation';
import HotelList from '../../components/HotelList';

export default function Category() {
    return <HotelList category={useParams().categories} />;
}
