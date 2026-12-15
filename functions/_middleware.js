/**
 * functions/_middleware.js
 *
 * Canonical host — www → apex 301 (2026-12-15 security audit fix)
 * ─────────────────────────────────────────────────────────────────────────────
 * www.bnotescoffee.com was serving the full site with HTTP 200 (duplicate
 * host, no canonical redirect). Cloudflare Pages `_redirects` cannot match
 * on hostname, so the redirect lives here: any request whose Host is the
 * www subdomain gets a 301 to the same path on the apex domain. All other
 * requests pass through untouched (nested middleware, e.g. /admin gate,
 * still runs after this).
 */

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === 'www.bnotescoffee.com') {
    url.hostname = 'bnotescoffee.com';
    return Response.redirect(url.toString(), 301);
  }
  return context.next();
}
