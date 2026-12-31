import assert from 'node:assert/strict';
import test from 'node:test';
import { renderCardSvg } from './lib/og-card.mjs';

test('article cards keep the complete wrapped headline and post metadata', () => {
  const svg = renderCardSvg({
    type: 'article',
    title: 'If your post could have been written by anyone, it was written by no one',
    command: 'cat ./blog/written-by-no-one.md',
    meta: '2026-08-11  ·  #ai',
  });

  assert.match(svg, /width="1200" height="630"/);
  assert.match(svg, />If your post could<\/text>/);
  assert.match(svg, />have been written by<\/text>/);
  assert.match(svg, />anyone, it was written<\/text>/);
  assert.match(svg, />by no one<\/text>/);
  assert.match(svg, />cat \.\/blog\/written-by-no-one\.md<\/text>/);
  assert.match(svg, />2026-08-11  ·  #ai<\/text>/);
});

test('wide title glyphs use a smaller size within the card', () => {
  const svg = renderCardSvg({ type: 'article', title: 'WWWWWWWWWWWWWWWWWWWWWW' });

  assert.match(svg, /font-size="32"[^>]*>WWWWWWWWWWWWWWWWWWWWWW<\/text>/);
});

test('titles, commands and metadata are escaped as SVG text', () => {
  const svg = renderCardSvg({
    type: 'article',
    title: 'A "quote" & <a>',
    command: 'cat ./blog/a&b.md',
    meta: "it's <ready>",
  });

  assert.match(svg, />A &quot;quote&quot; &amp; &lt;a&gt;<\/text>/);
  assert.match(svg, />cat \.\/blog\/a&amp;b\.md<\/text>/);
  assert.match(svg, />it&apos;s &lt;ready&gt;<\/text>/);
});

test('reference cards keep the existing title and label without a command prompt', () => {
  const svg = renderCardSvg({ type: 'reference', title: 'Chronochasm', meta: 'The record' });

  assert.match(svg, />Chronochasm<\/text>/);
  assert.match(svg, /y="134"[^>]*>The record<\/text>/);
  assert.doesNotMatch(svg, />\$<\/text>|M111 104h978/);
});

test('play cards use the Arcade rule and keep the existing title and label', () => {
  const svg = renderCardSvg({ type: 'play', title: 'DOS game player', meta: 'ProbablyFine arcade' });

  assert.match(svg, /M111 104h978/);
  assert.match(svg, />DOS game player<\/text>/);
  assert.match(svg, />ProbablyFine arcade<\/text>/);
  assert.doesNotMatch(svg, />\$<\/text>/);
});
