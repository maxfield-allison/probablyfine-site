// Check the actual documents a crawler sees, including static HTML outside Astro.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import sharp from 'sharp';

const pages = (await readdir('dist', { recursive: true })).filter(path => path.endsWith('.html'));
assert.ok(pages.length, 'No pages built');
const images = new Map();
for (const page of pages) {
  const html = await readFile('dist/' + page, 'utf8');
  const head = html.split('</head>')[0];
  const meta = new Map();
  for (const [tag] of head.matchAll(/<meta\s+[^>]*>/gi)) {
    const key = tag.match(/(?:property|name)="((?:og|twitter):[^"]+)"/i)?.[1];
    if (!key) continue;
    assert.ok(!meta.has(key), page + ' duplicates ' + key);
    const value = tag.match(/content="([^"]+)"/)?.[1];
    assert.ok(value?.trim(), page + ' has empty ' + key);
    meta.set(key, value);
  }
  const canonical = head.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  assert.ok(canonical?.startsWith('https://'), page + ' needs a public canonical URL');
  assert.equal(meta.get('og:url'), canonical, page);
  assert.ok(meta.get('og:type'), page);
  for (const field of ['title', 'description', 'image', 'image:alt']) {
    assert.ok(meta.get('og:' + field), page + ' needs og:' + field);
    assert.equal(meta.get('twitter:' + field), meta.get('og:' + field), page + ' ' + field);
  }
  const image = new URL(meta.get('og:image'));
  assert.equal(image.origin, new URL(canonical).origin, page);
  // Retired URLs carry the destination's card, even for bots that ignore refresh.
  if (!head.includes('http-equiv="refresh"')) {
    assert.ok(!images.has(image.pathname), page + ' reuses the card from ' + images.get(image.pathname));
    images.set(image.pathname, page);
  }
  const file = sharp('dist' + image.pathname);
  const { width, height, format } = await file.metadata();
  assert.ok(['png', 'jpeg'].includes(format), page);
  assert.equal(width, 1200, page);
  assert.ok(height === 630 || height === width, page);
  assert.equal(meta.get('twitter:card'), width === height ? 'summary' : 'summary_large_image', page);
  assert.equal(meta.get('og:image:width'), String(width), page);
  assert.equal(meta.get('og:image:height'), String(height), page);
  await file.resize(1, 1).toBuffer();
}
console.log('Verified share metadata and images on ' + pages.length + ' pages');
