import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  { db: { schema: 'checkinn' } },
);

// P0001 messages are written for users. Without a code the request never got an answer.
export const errorText = (error) => {
  if (error?.code === 'P0001') return error.message;
  if (!error?.code) return 'The connection broke, so this may not have been saved. Reload the page to see how it stands.';
  return 'The database refused this. Reload the page and try again.';
};
