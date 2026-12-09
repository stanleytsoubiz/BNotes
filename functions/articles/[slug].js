// functions/articles/[slug].js
// Frontmatter stripper for /articles/* pages
// Fixed: avoid returning already-consumed Response body (Error 1101)
export async function onRequestGet(context) {
  try {
    const { request, params, env } = context;
    const slug = String(params.slug || '').replace(/\.html$/, '');

    // Permanently removed articles (no successor): serve a real 410 Gone.
    // _redirects cannot express 410 (Cloudflare Pages supports only 3xx
    // redirects and 200 rewrites there), so the status is returned here.
    // solo-brewing-valentines: removed 2026-12-09 per article-disposition
    // review (GSC last-3-months 0 clicks / 27 impressions, gate passed).
    // world-coffee-weekly-vol1: removed 2026-12-09 per article-disposition
    // review (GSC last-3-months 1 click / 61 impressions; Stanley approved
    // removal 2026-12-09 — a single click is not a traffic asset).
    const GONE_SLUGS = new Set(['solo-brewing-valentines', 'world-coffee-weekly-vol1']);
    if (GONE_SLUGS.has(slug)) {
      return new Response('410 Gone — this article has been permanently removed.', {
        status: 410,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    const assetUrl = new URL(request.url);
    assetUrl.pathname = `/articles/${slug}.html`;
    assetUrl.search = '';

    let response = env.ASSETS
      ? await env.ASSETS.fetch(new Request(assetUrl.toString(), {
          method: 'GET',
          headers: { Accept: 'text/html,*/*' },
        }))
      : await context.next();

    // Legacy-slug aliases: _redirects declares 301s for retired/merged
    // article slugs, but ASSETS.fetch follows redirects internally, so an
    // old slug would otherwise return the canonical page as 200 under the
    // old URL and the declared 301 would never reach the client. If the
    // asset layer resolved this request to a path that is neither the
    // requested URL nor the backing .html file, an alias redirect was
    // followed: surface a real permanent redirect to the canonical path.
    // (The asset layer also normalises the .html file to its extensionless
    // serving path; that alone must not trigger a redirect when the client
    // already asked for the extensionless URL. Retired slugs with no
    // successor resolve to a 404, handled below, not a redirect, so their
    // proper-404 behaviour is unaffected.)
    if (response.status !== 404 && response.url) {
      const finalPath = new URL(response.url).pathname;
      const requestedPath = new URL(request.url).pathname;
      if (finalPath !== assetUrl.pathname && finalPath !== requestedPath) {
        return Response.redirect(response.url, 301);
      }
    }

    if (response.status === 404) {
      response = await context.next();
    }

    const ct = response.headers.get('Content-Type') || '';
    if (!ct.includes('text/html')) return response;

    let text = await response.text();
    if (!text && env.ASSETS) {
      const retry = await env.ASSETS.fetch(assetUrl.toString());
      const retryCt = retry.headers.get('Content-Type') || '';
      if (retry.ok && retryCt.includes('text/html')) {
        response = retry;
        text = await retry.text();
      }
    }

    if (!text) {
      response = await context.next();
      text = await response.text();
    }

    // Strip YAML frontmatter if present
    let cleaned = text.replace(/^---[\r\n][\s\S]*?[\r\n]---[\r\n]/, '');

    // Always reconstruct Response
    // original body is already consumed by response.text()
    const h = new Headers(response.headers);
    h.set('Content-Type', 'text/html; charset=utf-8');
    h.delete('Content-Length');
    return new Response(cleaned, { status: response.status, headers: h });
  } catch (err) {
    // Fallback: let Cloudflare serve the file directly
    return new Response('Internal Error', { status: 500 });
  }
}
