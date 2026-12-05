// Says which copy of the site served this page: the homelab origin or the
// backup copy on Cloudflare Pages. Both serve the same build. They differ only
// in what /served.json holds: nginx answers it with {"from":"homelab"} and the
// Pages copy ships public/served.json, {"from":"pages"}.
//
// The line is a [data-served-from] element that starts hidden and stays hidden
// when this script does not run, the request fails or the answer is not one of
// the two known values. A wrong or missing answer shows nothing rather than a
// guess.
//
// A static file for the same reason as read-tracker.js: an inline script would
// need a hash in the site's CSP. The request is same-origin, so connect-src
// 'self' covers it.
const LABELS = {
  homelab: 'Served from the homelab',
  pages: 'Served from the backup copy',
};
// The answer holds across client-side navigations for a minute, then is asked
// again, so a failover during a long visit shows up on a later page.
const MAX_AGE_MS = 60_000;
let asked = 0;
let answer = null;

function whoServed() {
  if (!answer || Date.now() - asked > MAX_AGE_MS) {
    asked = Date.now();
    answer = fetch('/served.json', { cache: 'no-store', credentials: 'omit' })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => (body && typeof body.from === 'string' ? body.from : null))
      .catch(() => null);
  }
  return answer;
}

async function show() {
  const el = document.querySelector('[data-served-from]');
  if (!el || !el.hidden) return;
  const from = await whoServed();
  // A navigation may have replaced the footer while the request was out; the
  // next page's own run handles the new element.
  if (!el.isConnected || !Object.hasOwn(LABELS, from)) return;
  const text = el.querySelector('[data-served-text]') ?? el;
  text.textContent = LABELS[from];
  el.dataset.servedFrom = from;
  el.hidden = false;
}

// astro:page-load fires on the first load and after each client-side
// navigation; a page that opts out of the router fires only DOMContentLoaded.
document.addEventListener('astro:page-load', show);
document.addEventListener('DOMContentLoaded', show);
