import assert from 'node:assert/strict';
import test from 'node:test';
import { checkCardVersion, needsVersion, stampCardHead } from './check-share-pages.mjs';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jM7sAAAAASUVORK5CYII=',
  'base64',
);
const hash = '6d7ab55209118480b8049bde4048e4c2e2581ad47bc35b57ab9a63fd48e1bdc2';
const card = 'https://example.com/og/my-card.png';

test('only blog posts and the four generated page cards change cache keys', () => {
  const article = new Map([['og:type', 'article'], ['og:url', 'https://example.com/blog/post']]);
  assert.equal(needsVersion(article, new URL(card)), true);
  article.set('og:url', 'https://example.com/projects/example');
  assert.equal(needsVersion(article, new URL(card)), false);
  assert.equal(needsVersion(new Map(), new URL(card)), false);
  for (const name of ['colophon', 'chronochasm-record', 'dos-player', 'zeroday-playtest']) {
    assert.equal(needsVersion(new Map(), new URL('/og/' + name + '.png', card)), true);
  }
});

test('an article uses the same PNG hash in both social tags and BlogPosting', () => {
  const old = `${card}?v=5`;
  const head = `<meta property="og:image" content="${old}">
<meta name="twitter:image" content="${old}">
<meta name="description" content="${old}">
<script type="application/ld+json">{"@type":"BlogPosting","image":"${old}","headline":"Article"}</script>
<script type="application/ld+json">{"@type":"Other","image":"${old}"}</script>`;
  const versioned = `${card}?v=${hash}`;

  assert.equal(stampCardHead(head, new URL(old), png),
    `<meta property="og:image" content="${versioned}">
<meta name="twitter:image" content="${versioned}">
<meta name="description" content="${old}">
<script type="application/ld+json">{"@type":"BlogPosting","image":"${versioned}","headline":"Article"}</script>
<script type="application/ld+json">{"@type":"Other","image":"${old}"}</script>`);
});

test('an unversioned standalone card keeps its existing URL parameters', () => {
  const source = `${card}?a=1&b=2`;
  const head = `<meta property="og:image" content="${card}?a=1&amp;b=2">`;

  assert.equal(stampCardHead(head, new URL(source), png),
    `<meta property="og:image" content="${card}?a=1&amp;b=2&amp;v=${hash}">`);
});

test('a matching version validates against the PNG bytes', () => {
  checkCardVersion(new URL(`${card}?v=${hash}`), png, 'page.html');
});

test('a previously valid version fails when the card bytes change', () => {
  const changedBytes = Buffer.concat([png, Buffer.of(1)]);

  assert.throws(() => checkCardVersion(new URL(`${card}?v=${hash}`), changedBytes, 'page.html'),
    /page\.html image version must match the PNG content hash/);
});

test('an absent or legacy version fails content validation', () => {
  for (const query of ['', '?v=5']) {
    assert.throws(() => checkCardVersion(new URL(card + query), png, 'page.html'),
      /page\.html image version must match the PNG content hash/);
  }
});
