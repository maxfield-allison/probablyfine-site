// Check the actual documents a crawler sees, including static HTML outside Astro.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const versionedCards = new Set([
  '/og/colophon.png',
  '/og/chronochasm-record.png',
  '/og/dos-player.png',
  '/og/zeroday-playtest.png',
]);

const metaTags = /<meta\s+[^>]*>/gi;
const schemaScripts = /<script\b[^>]*\btype="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;

function readMeta(head, page) {
  const meta = new Map();
  for (const [tag] of head.matchAll(metaTags)) {
    const key = tag.match(/(?:property|name)="((?:og|twitter):[^"]+)"/i)?.[1];
    if (!key) continue;
    assert.ok(!meta.has(key), page + ' duplicates ' + key);
    const value = tag.match(/content="([^"]+)"/)?.[1];
    assert.ok(value?.trim(), page + ' has empty ' + key);
    meta.set(key, value);
  }
  return meta;
}

function isBlogPost(meta) {
  return meta.get('og:type') === 'article' && new URL(meta.get('og:url')).pathname.startsWith('/blog/');
}

// The portfolio and unchanged page cards keep their existing cache keys.
export function needsVersion(meta, image) {
  return isBlogPost(meta) || versionedCards.has(image.pathname);
}

function cardVersion(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function checkCardVersion(image, bytes, page) {
  assert.deepEqual(image.searchParams.getAll('v'), [cardVersion(bytes)],
    page + ' image version must match the PNG content hash');
}

// Stamp rendered heads so static and Astro pages use the bytes copied into dist.
export function stampCardHead(head, image, bytes) {
  const versioned = new URL(image);
  versioned.searchParams.set('v', cardVersion(bytes));
  const previous = image.href.replaceAll('&', '&amp;');
  const replacement = versioned.href.replaceAll('&', '&amp;');

  return head.replace(metaTags, tag => {
    if (!/(?:property|name)="(?:og|twitter):image"/i.test(tag)) return tag;
    return tag.replace(`content="${previous}"`, `content="${replacement}"`);
  }).replace(schemaScripts, (script, json) => {
    const schema = JSON.parse(json);
    if (schema['@type'] !== 'BlogPosting' || schema.image !== image.href) return script;
    schema.image = versioned.href;
    return script.replace(json, () => JSON.stringify(schema));
  });
}

async function checkSharePage({ head, meta, page, image }, { images, sharp }) {
  const canonical = head.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  assert.ok(canonical?.startsWith('https://'), page + ' needs a public canonical URL');
  assert.equal(meta.get('og:url'), canonical, page);
  assert.ok(meta.get('og:type'), page);
  for (const field of ['title', 'description', 'image', 'image:alt']) {
    assert.ok(meta.get('og:' + field), page + ' needs og:' + field);
    assert.equal(meta.get('twitter:' + field), meta.get('og:' + field), page + ' ' + field);
  }
  const pageUrl = new URL(canonical);
  assert.equal(image.origin, pageUrl.origin, page);
  if (needsVersion(meta, image)) {
    checkCardVersion(image, await readFile(join('dist', image.pathname)), page);
  }
  if (isBlogPost(meta)) {
    const schemas = Array.from(head.matchAll(schemaScripts), ([, json]) => JSON.parse(json));
    const post = schemas.find(schema => schema['@type'] === 'BlogPosting');
    assert.equal(post?.image, image.href, page + ' BlogPosting image');
  }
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

async function main(mode) {
  const stampVersions = mode === '--stamp-card-versions';
  assert.ok(!mode || stampVersions, 'Unknown share page mode: ' + mode);
  const pages = (await readdir('dist', { recursive: true })).filter(path => path.endsWith('.html'));
  assert.ok(pages.length, 'No pages built');
  const images = new Map();
  const sharp = stampVersions ? null : (await import('sharp')).default;

  for (const page of pages) {
    const file = join('dist', page);
    const html = await readFile(file, 'utf8');
    const head = html.split('</head>')[0];
    const meta = readMeta(head, page);
    const imageUrl = meta.get('og:image');
    assert.ok(imageUrl, page + ' needs og:image');
    const image = new URL(imageUrl.replaceAll('&amp;', '&'));
    if (stampVersions) {
      if (!needsVersion(meta, image)) continue;
      const bytes = await readFile(join('dist', image.pathname));
      const stamped = stampCardHead(head, image, bytes);
      if (stamped !== head) await writeFile(file, stamped + html.slice(head.length));
      continue;
    }
    await checkSharePage({ head, meta, page, image }, { images, sharp });
  }
  console.log((stampVersions ? 'Stamped card versions' : 'Verified share metadata and images') +
    ' across ' + pages.length + ' pages');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main(process.argv[2]);
}
