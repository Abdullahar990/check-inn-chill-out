# Check INN, Chill Out

A hotel booking demo built with Next.js (App Router) and Supabase. The hotels are made up; there are no real bookings or payments.

Live: https://abdullah-check-inn.vercel.app

![Grid of made-up hotels with photos, prices and a city filter](docs/screenshot.jpg)

## What you can do

- Search by place and dates, filter by city or type of stay, and open a hotel without an account. Every hotel sheet has its own link.
- Switch between light and dark; it follows the system until you choose.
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

Checks: `npm run lint`, `npm test`, `npm run build`.

## Browser tests

`npm run build && npm run test:e2e` runs Playwright in the installed Chrome. Supabase is answered by `tests/e2e/fake-supabase.mjs`, so no database is touched. GitHub Actions also runs Firefox, WebKit, Lighthouse and two real journeys against a throwaway Supabase built from `supabase/migrations` (`supabase/config.toml` is only for that).

Screenshot baselines are made on GitHub: run the Tests workflow with `update_screens`, look at the pictures in the report, and commit `tests/e2e/screens/`.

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
- No photo upload: hotels visitors add use one of four bundled images. Photos are listed in `src/data/photos.js` and credited in [CREDITS.md](CREDITS.md).
- Hotels you add are visible only to your demo account.
