import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  { db: { schema: 'checkinn' } },
);

// P0001 messages are written for users; anything else stays generic.
export const errorText = (error) =>
  error?.code === 'P0001' ? error.message : 'Something went wrong. Please try again later.';
