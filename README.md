# Check INN, Chill Out

A hotel booking demo built with Next.js (App Router), Supabase and Stripe Checkout. The hotels are made up and the payments are **test payments only**: no real card is ever charged.

Live: https://abdullah-check-inn.vercel.app

![Made-up hotels with photos, prices for the chosen dates and filters](docs/screenshot.jpg)

## What you can do

- Search by place and dates; filter by city, type, price and facilities; sort by price. Every search and every hotel has its own link.
- Choose dates in a calendar that marks sold-out days, by mouse, touch or keyboard.
- Start a demo account with a username: **guest** (book, pay with a test card, cancel, get a refund) or **owner** (add and edit hotels, see tonight's guests, upcoming stays and income).
- Pay on Stripe's own page with the test card `4242 4242 4242 4242`, any future date and any CVC. When the test account at Stripe is not available, the server offers a demo payment without a card instead, and says so.

## How a booking stays safe

- **One room, one guest.** A Postgres exclusion constraint refuses two stays that overlap in one room, whether paid for or still being paid. The room is held for 35 minutes, and the payment page closes after 31.
- **One click, one booking.** Every booking carries a key. Pressing twice, a second tab or a retry after a lost connection gives the same booking and the same payment page.
- **The server decides.** The browser can read its own bookings but cannot write a price, a status or a payment state. The app's server has no key to the whole database: it opens one function, `checkinn.server`, with a key of its own.
- **Stripe is asked, not trusted from the address.** The webhook and the return page run the same function, in any order and any number of times. Amount, currency, session and booking must match.
- **Nobody pays without a room.** A payment that arrives too late gets another free room, or is refunded in full.
- **Refunds.** Full refund until the day before check-in. From the check-in day (UTC) on, a stay cannot be cancelled.

## Run it

Needs Node 26. Create `.env.local` with your Supabase project's values:

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
CHECKINN_SERVER_KEY=      # a long random text
STRIPE_SECRET_KEY=        # a test key; without one the demo payment is offered
STRIPE_WEBHOOK_SECRET=
```

Apply `supabase/migrations/` to the project, expose the `checkinn` schema in the API settings and enable anonymous sign-ins. Store the hash of the server key: `insert into checkinn.server_key (hash) values (sha256('your key'));`. Then:

```bash
npm install
npm run dev
```

Checks: `npm run lint`, `npm test`, `npm run build`.

## Tests

| Command | What it tests |
| --- | --- |
| `npm test` | dates, filters, messages, the calendar file |
| `npm run test:db` | the rules in the database over many real connections at once: 20 guests for the last room, a hold that ends while another guest books |
| `npm run test:api` | the built app with a real local database and a fake Stripe: webhooks, late payments, refunds, Stripe down |
| `npm run test:rls` | what a browser may read and write |
| `npm run test:e2e` | the screens, in the installed Chrome, with a fake server; with a local Supabase also two guests who want the same room |
| `npm run sandbox` | five payments on the live site against the real Stripe sandbox; run by hand only |

The database tests need a local Supabase and refuse any other. GitHub Actions starts one from `supabase/migrations`, and also runs Firefox, WebKit and Lighthouse. It never uses the real Stripe sandbox. Screenshot baselines are made on GitHub: run the Tests workflow with `update_screens`, look at the pictures in the report, and commit `tests/e2e/screens/`.

## Keys

`npm run stripe:renew` makes a new Stripe sandbox (its keys stop after 7 days), saves the keys on Vercel, sets the webhook, redeploys and makes one test payment. `npm run server-key` changes the server's key to the database. Both are run by hand.

## Database

Everything is in the `checkinn` schema, with Row Level Security on every table.

| Table | Holds |
| --- | --- |
| `profiles` | username and role of a demo account |
| `hotels` | seeded public hotels, plus private hotels added by owners |
| `rooms` | numbered rooms of each hotel |
| `bookings` | stays: `held`, `confirmed`, `expired` or `cancelled`, and apart from that the state of the payment |
| `stripe_events`, `payment_state`, `server_key` | for the server only |

## Limits

- Demo accounts and their data are deleted after 24 hours: an hourly cron job in `supabase/migrations` removes anonymous accounts older than that.
- Test payments only. The Stripe account is an anonymous sandbox.
- No photo upload: hotels visitors add use one of four bundled images. Photos are listed in `src/data/photos.js` and credited in [CREDITS.md](CREDITS.md).
- Hotels you add are visible only to your demo account.

## What a real business would still need

A live Stripe account in a supported country, real accounts with email, receipts and tax rules, paid hosting with backups, and monitoring.
