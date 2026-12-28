import { base } from './tests/playwright.base.mjs';

// Needs `npm run build` first. Every test but the @db journeys answers Supabase itself.
// The picture tour runs only when TOUR names a folder.
// pay.spec.mjs brings its own Stripe and puts this key into the local database.
const env = { CHECKINN_SERVER_KEY: 'browser-tests', STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: 'whsec_fake', FAKE_STRIPE_URL: 'http://127.0.0.1:3411' };

export default base({ port: 3410, env, command: 'npm start -- -p 3410', testIgnore: process.env.TOUR ? [] : ['**/tour.spec.mjs'] });
