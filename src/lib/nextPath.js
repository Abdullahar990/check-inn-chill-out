// Only paths on this site, so ?next= cannot send a visitor elsewhere.
export function nextPath(next, origin, fallback) {
  if (!next || !URL.canParse(next, origin)) return fallback;
  const url = new URL(next, origin);
  // A pathname like //example.com (from /.//example.com) would leave the site when followed.
  if (url.origin !== origin || url.pathname.startsWith('//')) return fallback;
  return url.pathname + url.search;
}
