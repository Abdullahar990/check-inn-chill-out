// Where Stripe sends the guest back to. On Vercel it comes from Vercel, not from a header the visitor can write.
export function origin(request) {
  const { VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL } = process.env;
  const host = VERCEL_ENV === 'production' ? VERCEL_PROJECT_PRODUCTION_URL : VERCEL_URL;
  return host ? `https://${host}` : `http://${request.headers.get('host')}`;
}
