// Run with: node --test scripts/json-feed.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildJsonFeed } from '../src/lib/jsonFeed.ts';

const site = new URL('https://example.test');
const post = (id, data) => ({
  id,
  data: { title: `T ${id}`, description: `D ${id}`, date: new Date('2026-09-01'), tags: ['a'], ...data },
});

test('carries the JSON Feed 1.1 fields every reader requires', () => {
  const feed = buildJsonFeed([post('one')], site);
  assert.equal(feed.version, 'https://jsonfeed.org/version/1.1');
  assert.equal(feed.title, 'ProbablyFine');
  assert.equal(feed.home_page_url, 'https://example.test/');
  assert.equal(feed.feed_url, 'https://example.test/feed.json');
  assert.deepEqual(feed.authors, [{ name: 'Maxfield Allison' }]);
  const [item] = feed.items;
  assert.equal(item.id, 'https://example.test/blog/one');
  assert.equal(item.url, 'https://example.test/blog/one');
  assert.equal(item.title, 'T one');
  assert.equal(item.summary, 'D one');
  assert.equal(item.content_text, 'D one');
  assert.equal(item.date_published, '2026-09-01T00:00:00.000Z');
  assert.deepEqual(item.tags, ['a']);
});

test('keeps the order it is given', () => {
  const feed = buildJsonFeed([post('new'), post('old')], site);
  assert.deepEqual(feed.items.map((i) => i.title), ['T new', 'T old']);
});

test('sets date_modified only for a post with an updated date', () => {
  const feed = buildJsonFeed([post('edited', { updated: new Date('2026-10-01') }), post('plain')], site);
  assert.equal(feed.items[0].date_modified, '2026-10-01T00:00:00.000Z');
  assert.equal('date_modified' in feed.items[1], false);
});

test('serialises to JSON that parses back unchanged', () => {
  const feed = buildJsonFeed([post('one')], site);
  assert.deepEqual(JSON.parse(JSON.stringify(feed)), feed);
});
