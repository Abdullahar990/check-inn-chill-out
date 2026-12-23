import { sampleHotels } from '../data/sampleHotels';
import { supabase } from './supabase';

// All visible hotels, or the one with `id`. Falls back to sample data if the database cannot be reached.
export async function loadHotels(id) {
    if (id !== undefined && !/^\d{1,15}$/.test(id)) return { hotels: [] };
    let query = supabase.from('hotels').select('*').order('id');
    if (id !== undefined) query = query.eq('id', id);
    // 7 s leaves room for the page itself within 8 s.
    // A race, not an abort signal: it also covers a token refresh that hangs before the request.
    const timeout = new Promise((resolve) => setTimeout(resolve, 7000, { error: true, status: 0 }));
    const { data, error, status } = await Promise.race([query, timeout]);
    if (!error) return { hotels: data };
    if (status === 0 || status >= 500) {
        return { hotels: sampleHotels.filter((h) => id === undefined || h.id === Number(id)), asleep: true };
    }
    return { hotels: [], failed: true };
}

export const ASLEEP_NOTE = 'The live database is asleep, so this is sample data. Booking is off.';
