// Run with: node --test scripts/related.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { relatedPosts, seriesPosition } from '../src/lib/related.ts';

const post = (id, date, data = {}) => ({ id, data: { date: new Date(date), tags: [], ...data } });
const ids = (posts) => posts.map((p) => p.id);

test('ranks related posts by shared tags, then by recency', () => {
  const current = post('now', '2026-09-01', { tags: ['a', 'b', 'c'] });
  const all = [
    current,
    post('one-shared-new', '2026-08-30', { tags: ['a'] }),
    post('two-shared-old', '2026-01-01', { tags: ['a', 'b'] }),
    post('one-shared-old', '2026-02-01', { tags: ['c'] }),
  ];
  assert.deepEqual(ids(relatedPosts(all, current)), ['two-shared-old', 'one-shared-new', 'one-shared-old']);
});

test('returns at most three related posts', () => {
  const current = post('now', '2026-09-01', { tags: ['a'] });
  const others = ['p1', 'p2', 'p3', 'p4'].map((id, n) => post(id, `2026-08-0${n + 1}`, { tags: ['a'] }));
  assert.deepEqual(ids(relatedPosts([current, ...others], current)), ['p4', 'p3', 'p2']);
});

test('leaves out the post itself, drafts and posts that share no tag', () => {
  const current = post('now', '2026-09-01', { tags: ['a'] });
  const all = [
    current,
    post('draft', '2026-08-01', { tags: ['a'], draft: true }),
    post('unrelated', '2026-08-02', { tags: ['z'] }),
    post('untagged', '2026-08-03'),
  ];
  assert.deepEqual(relatedPosts(all, current), []);
});

test('has no series position for a post without a series', () => {
  const current = post('solo', '2026-09-01');
  assert.equal(seriesPosition([current], current), null);
});

test('numbers parts by seriesOrder and links the neighbours in that order', () => {
  const second = post('second', '2026-03-01', { series: 'S', seriesOrder: 2 });
  const first = post('first', '2026-09-01', { series: 'S', seriesOrder: 1 });
  const third = post('third', '2026-04-01', { series: 'S', seriesOrder: 3 });
  const other = post('other', '2026-05-01', { series: 'T', seriesOrder: 2 });
  const pos = seriesPosition([second, first, third, other], second);
  assert.equal(pos.name, 'S');
  assert.equal(pos.part, 2);
  assert.equal(pos.previous.id, 'first');
  assert.equal(pos.next.id, 'third');
});

test('has no previous part on the first part and no next part on the last', () => {
  const first = post('first', '2026-01-01', { series: 'S', seriesOrder: 1 });
  const last = post('last', '2026-02-01', { series: 'S', seriesOrder: 2 });
  assert.equal(seriesPosition([first, last], first).previous, null);
  assert.equal(seriesPosition([first, last], last).next, null);
});

test('numbers parts without seriesOrder by date order', () => {
  const early = post('early', '2026-01-01', { series: 'S' });
  const late = post('late', '2026-02-01', { series: 'S' });
  assert.equal(seriesPosition([late, early], late).part, 2);
  assert.equal(seriesPosition([late, early], late).previous.id, 'early');
});
