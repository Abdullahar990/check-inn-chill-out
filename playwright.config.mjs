import { base } from './tests/playwright.base.mjs';

// Needs `npm run build` first. Every test but the @db journeys answers Supabase itself.
// The picture tour runs only when TOUR names a folder.
export default base({ port: 3410, command: 'npm start -- -p 3410', testIgnore: process.env.TOUR ? [] : ['**/tour.spec.mjs'] });
