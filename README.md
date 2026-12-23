# Check INN, Chill Out

A hotel booking demo built with Next.js (App Router) and Supabase. The hotels are made up; there are no real bookings or payments.

Live: https://abdullah-check-inn.vercel.app

![List of made-up hotels with photos and prices](public/og.png)

## What you can do

- Browse and filter hotels without an account.
- Start a demo account with a username: **guest** (book and cancel stays) or **owner** (add, edit and delete hotels, see the stays at them).

## Run it

Needs Node 26. Create `.env.local` with your Supabase project's values:

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
```

Apply `supabase/migrations/` to the project, expose the `checkinn` schema in the API settings and enable anonymous sign-ins. Then:

```bash
npm install
npm run dev
```

Checks: `npm run lint`, `node --test tests/dates.test.mjs tests/nextPath.test.mjs tests/view.test.mjs`, `npm run build`.

## Database

Everything is in the `checkinn` schema, with Row Level Security on every table.

| Table | Holds |
| --- | --- |
| `profiles` | username and role of a demo account |
| `hotels` | seeded public hotels, plus private hotels added by owners |
| `rooms` | numbered rooms of each hotel |
| `bookings` | stays, `confirmed` or `cancelled` |

Booking goes through the `book_hotel` function. Double booking is blocked by a Postgres exclusion constraint: two confirmed stays cannot overlap in one room.

## RLS tests

`npm run test:rls` runs `tests/rls.test.mjs` against the project in `.env.local`, using only the public key. It creates four anonymous accounts per run, and Supabase limits anonymous sign-ins per IP address each hour.

## Limits

- Demo accounts and their data are deleted after 24 hours: an hourly cron job in `supabase/migrations` removes anonymous accounts older than that.
- Payment is simulated; no card details are asked for.
- No photo upload: hotels visitors add use one of four bundled images. Seeded hotels take their photos from `src/data/photos.js`.
- Hotels you add are visible only to your demo account.
