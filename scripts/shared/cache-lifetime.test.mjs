import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Evaluates the cache map in the generated nginx.conf the way nginx does: an
// exact string first (ignoring case), then the regexes in file order, then the
// default. nginx matches $uri, which never includes the ?v= query.
const conf = readFileSync(new URL('../../nginx.conf', import.meta.url), 'utf8');
const block = conf.match(/^ *map \$uri \$cache_control \{\n([\s\S]*?)^ *\}/m)[1];
const entries = [...block.matchAll(/^ *(?!#)(\S+) +"([^"]*)";$/gm)].map(([, key, value]) => ({ key, value }));

function cacheControl(uri) {
  const exact = entries.find(({ key }) => key.toLowerCase() === uri.toLowerCase());
  if (exact) return exact.value;
  const match = entries.find(({ key }) => {
    if (!key.startsWith('~')) return false;
    const ignoreCase = key.startsWith('~*');
    return new RegExp(key.slice(ignoreCase ? 2 : 1), ignoreCase ? 'i' : '').test(uri);
  });
  return (match ?? entries.find(({ key }) => key === 'default')).value;
}

const YEAR = 'public, max-age=31536000, immutable';
const SHORT = 'public, max-age=300';
const WEEK = 'public, max-age=604800';

const cases = [
  ['a hashed script is immutable', '/_astro/page.9pYLC08D.js', YEAR],
  ['a hashed stylesheet is immutable', '/_astro/Layout.DGRy7Ahx.css', YEAR],
  ['the theme script has a short lifetime', '/arcology-time/arcology-time.js', SHORT],
  ['a fixed-name stylesheet has a short lifetime', '/js/fjord.css', SHORT],
  ['a fixed-name font is kept a week', '/fonts/inter-latin.woff2', WEEK],
  ['an image in the build output is kept a week', '/_astro/photo.DnVMCC4n.webp', WEEK],
  ['an image is kept a week', '/favicon.svg', WEEK],
  ['a Pagefind script is kept an hour', '/pagefind/pagefind.js', 'public, max-age=3600'],
  ['a page is revalidated', '/about.html', 'public, max-age=0, must-revalidate'],
  ['served.json is never stored', '/served.json', 'no-store'],
  ['served.json matches in any case', '/SERVED.JSON', 'no-store'],
];

for (const [name, uri, expected] of cases) {
  test(name, () => assert.equal(cacheControl(uri), expected));
}
