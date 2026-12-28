import { Fail } from './http.js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const apikey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const AGAIN = ['40P01', '40001', '23505']; // deadlock, serialization, two holds at once: trying again is the answer

async function ask(path, options) {
  try {
    return await fetch(`${url}${path}`, { ...options, cache: 'no-store', signal: AbortSignal.timeout(8000) });
  } catch {
    throw new Fail('asleep', 503);
  }
}

// Calls checkinn.server, the one database function that only this server can open.
export async function db(call, args = {}) {
  for (let left = 3; ; left--) {
    const res = await ask('/rest/v1/rpc/server', {
      method: 'POST',
      headers: { apikey, 'Content-Type': 'application/json', 'Content-Profile': 'checkinn' },
      body: JSON.stringify({ p_key: process.env.CHECKINN_SERVER_KEY ?? '', p_call: call, p: args }),
    });
    const body = await res.json().catch(() => null);
    if (res.ok) return body;
    if (left && AGAIN.includes(body?.code)) continue;
    if (res.status >= 500) throw new Fail('asleep', 503);
    throw Object.assign(new Error('database refused'), { name: 'DbError', code: body?.code });
  }
}

// The guest behind a browser's token, asked from Supabase, so a deleted account is out at once.
export async function getGuest(token) {
  const res = await ask('/auth/v1/user', { headers: { apikey, Authorization: `Bearer ${token}` } });
  if (res.ok) return (await res.json()).id;
  // Only a clear no signs the guest out: an anonymous account cannot be signed in again.
  if (res.status === 401 || res.status === 403) return null;
  throw new Fail('asleep', 503);
}
