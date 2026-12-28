// Where Stripe sends the guest back to. The live site has one address. A preview has several, and the guest's account
// is only known on the one they are using; Vercel answers no request for a host that is not the project's.
export function origin(request) {
  const { VERCEL, VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL } = process.env;
  if (VERCEL_ENV === 'production') return `https://${VERCEL_PROJECT_PRODUCTION_URL}`;
  return `${VERCEL ? 'https' : 'http'}://${request.headers.get('host')}`;
}
