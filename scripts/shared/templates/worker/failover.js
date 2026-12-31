/**
 * Origin failover Worker for %{domain}.
 *
 * K8s homelab is the primary origin. If it is unreachable or returns a 5xx,
 * fall back to the Cloudflare Pages mirror. The two origins can serve different
 * static builds during a rollout.
 *
 * Bound to the apex + www via routes in wrangler.toml. Configure the two
 * origins with vars PRIMARY_ORIGIN and FALLBACK_ORIGIN.
 *
 * Shared with the other site: rendered from probablyfine-site's
 * scripts/shared/templates/. Edit the template there, not this file.
 */

const TIMEOUT_MS = 3000;
const RETRY_LIVING_HEADER_404 = '%{retryLivingHeader404}' === 'true';
const LIVING_HEADER_SPRITE = /^\/lh\/[a-f0-9]{10}\.svg$/;

async function fetchWithTimeout(url, request, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: 'manual',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function servedByMirror(response) {
  const out = new Response(response.body, response);
  out.headers.set('X-Served-By', 'pages-fallback');
  return out;
}

async function recoverMissingSprite(fallback, request, primaryResponse) {
  try {
    const mirror = await fetchWithTimeout(fallback, request, TIMEOUT_MS);
    if (mirror.ok || mirror.status === 304) return servedByMirror(mirror);
  } catch (_) {
    // The primary 404 is still usable if the mirror is unavailable.
  }
  return primaryResponse;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const primary = `https://${env.PRIMARY_ORIGIN}${url.pathname}${url.search}`;
    const fallback = `https://${env.FALLBACK_ORIGIN}${url.pathname}${url.search}`;

    // Try the K8s origin first.
    try {
      const res = await fetchWithTimeout(primary, request, TIMEOUT_MS);
      // Mirror HTML can reference a newer sprite than the primary has.
      if (RETRY_LIVING_HEADER_404 && res.status === 404 &&
          (request.method === 'GET' || request.method === 'HEAD') &&
          LIVING_HEADER_SPRITE.test(url.pathname)) {
        return recoverMissingSprite(fallback, request, res);
      }
      if (res.status < 500) {
        return res;
      }
    } catch (_) {
      // network error / timeout -> fall through to mirror
    }

    // Primary down or 5xx: serve from the Pages mirror.
    const mirror = await fetch(fallback, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: 'manual',
    });
    return servedByMirror(mirror);
  },
};
