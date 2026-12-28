import { supabase } from './supabase';

// Asks our own server. The answer has `failed` and a `code` (see messages.js) when it did not work.
export async function api(path, body = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  let answer;
  try {
    const res = await fetch(`/api/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(28_000),
    });
    answer = { ...(await res.json()), ...(!res.ok && { failed: true }) };
  } catch {
    return { failed: true, code: 'offline' };
  }
  // The account is gone. Signing out here makes Gate ask for a new one, with this page and its dates as the way back.
  if (answer.code === 'signed_out') await supabase.auth.signOut({ scope: 'local' });
  return answer;
}

// 'test' (Stripe with test cards) or 'demo' (no card). The server decides; this only says what to show.
export async function paymentMode() {
  try {
    return (await (await fetch('/api/health', { signal: AbortSignal.timeout(8000) })).json()).payments;
  } catch {
    return 'off';
  }
}

// One key for one stay, kept in this tab, so pressing Pay again after a broken connection is the same booking.
export function stayKey(stay, fresh = false) {
  const name = `stay:${stay}`;
  try {
    const old = !fresh && sessionStorage.getItem(name);
    if (old) return old;
    const key = crypto.randomUUID();
    sessionStorage.setItem(name, key);
    return key;
  } catch {
    return crypto.randomUUID(); // private mode: the database still allows one hold per guest
  }
}
