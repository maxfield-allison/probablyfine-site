// Run with: node --test scripts/bluesky.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  linkedSlugs,
  mapSlugsToPosts,
  overrideToUri,
  parseRemoved,
  collectReplies,
  summariseThread,
  textParts,
} from '../src/lib/bluesky.mjs';

const OWNER = 'owner.example';
const known = new Set(['alpha', 'beta']);

const feedPost = (rkey, createdAt, text, extra = {}) => ({
  post: {
    uri: `at://did:plc:owner/app.bsky.feed.post/${rkey}`,
    author: { handle: OWNER },
    record: { createdAt, text },
  },
  reason: extra.reason,
});

const reply = (rkey, handle, createdAt, text, over = {}, replies = []) => ({
  $type: 'app.bsky.feed.defs#threadViewPost',
  post: {
    uri: `at://did:plc:${handle}/app.bsky.feed.post/${rkey}`,
    author: { handle, displayName: `Name ${handle}`, ...over.author },
    record: { createdAt, text, ...over.record },
    labels: over.labels ?? [],
  },
  replies,
});

test('finds a slug in the text, a link facet and the external embed', () => {
  const post = {
    record: {
      text: 'read https://probablyfine.dev/blog/alpha?utm_source=x now',
      facets: [{ features: [{ uri: 'https://probablyfine.dev/blog/beta/' }] }],
      embed: { external: { uri: 'https://www.probablyfine.dev/blog/gamma#top' } },
    },
  };
  assert.deepEqual(linkedSlugs(post).sort(), ['alpha', 'beta', 'gamma']);
});

test('ignores tag pages, other paths and lookalike domains', () => {
  const post = {
    record: {
      text: 'https://probablyfine.dev/blog/tags/ai https://probablyfine.dev/about https://evilprobablyfine.dev/blog/alpha https://probablyfine.dev.example/blog/alpha',
    },
  };
  assert.deepEqual(linkedSlugs(post), []);
});

test('maps a slug to the earliest own post and skips reposts and other authors', () => {
  const other = feedPost('other', '2025-01-01T00:00:00Z', 'https://probablyfine.dev/blog/beta');
  other.post.author = { handle: 'someone.else' };
  const feed = [
    feedPost('late', '2026-02-01T00:00:00Z', 'https://probablyfine.dev/blog/alpha'),
    feedPost('early', '2026-01-01T00:00:00Z', 'https://probablyfine.dev/blog/alpha'),
    feedPost('repost', '2025-01-01T00:00:00Z', 'https://probablyfine.dev/blog/beta', { reason: { $type: 'reasonRepost' } }),
    other,
    feedPost('unknown', '2026-01-01T00:00:00Z', 'https://probablyfine.dev/blog/not-a-post'),
  ];
  const mapped = mapSlugsToPosts(feed, OWNER, known);
  assert.deepEqual([...mapped], [['alpha', 'at://did:plc:owner/app.bsky.feed.post/early']]);
});

test('turns a bsky.app post URL into an at:// URI and rejects anything else', () => {
  assert.equal(
    overrideToUri('https://bsky.app/profile/owner.example/post/3abc123'),
    'at://owner.example/app.bsky.feed.post/3abc123',
  );
  assert.equal(overrideToUri('https://example.com/profile/x/post/3abc'), null);
  assert.equal(overrideToUri('https://bsky.app/profile/x'), null);
});

test('drops replies whose post, author or self-label carries a label', () => {
  const thread = {
    replies: [
      reply('1', 'clean', '2026-01-02T00:00:00Z', 'ok'),
      reply('2', 'postlabel', '2026-01-02T01:00:00Z', 'x', { labels: [{ val: '!warn' }] }),
      reply('3', 'authorlabel', '2026-01-02T02:00:00Z', 'x', { author: { labels: [{ val: 'spam' }] } }),
      reply('4', 'selflabel', '2026-01-02T03:00:00Z', 'x', { record: { labels: { values: [{ val: 'porn' }] } } }),
    ],
  };
  assert.deepEqual(collectReplies(thread).map((r) => r.handle), ['clean']);
});

test('drops blocked and missing replies, and everything beneath a dropped reply', () => {
  const thread = {
    replies: [
      { $type: 'app.bsky.feed.defs#blockedPost', uri: 'at://x/y/z' },
      { $type: 'app.bsky.feed.defs#notFoundPost', uri: 'at://x/y/z' },
      reply('1', 'hidden', '2026-01-02T00:00:00Z', 'x', { labels: [{ val: '!hide' }] }, [
        reply('2', 'child', '2026-01-02T01:00:00Z', 'under a hidden reply'),
      ]),
    ],
  };
  assert.deepEqual(collectReplies(thread), []);
});

test('flattens to two levels, naming each reply\'s parent, oldest first', () => {
  const thread = {
    replies: [
      reply('b', 'second', '2026-01-03T00:00:00Z', 'later'),
      reply('a', 'first', '2026-01-02T00:00:00Z', 'earlier', {}, [
        reply('c', 'child', '2026-01-02T01:00:00Z', 'child', {}, [
          reply('d', 'grandchild', '2026-01-02T02:00:00Z', 'grandchild'),
        ]),
      ]),
    ],
  };
  const out = collectReplies(thread);
  assert.deepEqual(out.map((r) => [r.handle, r.depth]), [
    ['first', 1], ['child', 2], ['grandchild', 2], ['second', 1],
  ]);
  assert.equal(out[0].parent, null);
  assert.equal(out[1].parent, 'https://bsky.app/profile/first/post/a');
  assert.equal(out[2].parent, 'https://bsky.app/profile/child/post/c');
});

test('converts link facets from UTF-8 byte offsets to text indexes and keeps http(s) only', () => {
  const text = 'né see this';
  const bytes = new TextEncoder().encode('né see ').length;
  const link = (byteStart, byteEnd, uri) => ({
    index: { byteStart, byteEnd },
    features: [{ $type: 'app.bsky.richtext.facet#link', uri }],
  });
  const thread = {
    replies: [
      reply('1', 'who', '2026-01-02T00:00:00Z', text, {
        record: { facets: [link(bytes, bytes + 4, 'https://example.com/a'), link(0, 2, 'javascript:alert(1)')] },
      }),
    ],
  };
  const [r] = collectReplies(thread);
  assert.deepEqual(r.links, [{ start: 7, end: 11, href: 'https://example.com/a' }]);
  assert.deepEqual(textParts(r.text, r.links), [
    { text: 'né see ' },
    { text: 'this', href: 'https://example.com/a' },
  ]);
});

test('keeps the counts and falls back to the handle when there is no display name', () => {
  const thread = {
    post: { uri: 'at://did:plc:owner/app.bsky.feed.post/ann', author: { handle: OWNER }, likeCount: 3, repostCount: 1, replyCount: 1 },
    replies: [reply('1', 'bare', '2026-01-02T00:00:00Z', 'hi', { author: { displayName: '' } })],
  };
  const summary = summariseThread(thread);
  assert.equal(summary.url, `https://bsky.app/profile/${OWNER}/post/ann`);
  assert.deepEqual([summary.likeCount, summary.repostCount, summary.replyCount], [3, 1, 1]);
  assert.equal(summary.replies[0].displayName, 'bare');
});

test('a reply removed on request stays out of every later refresh while it is still on Bluesky', () => {
  const removed = parseRemoved({ uris: ['at://did:plc:gone/app.bsky.feed.post/2'] });
  const announcement = {
    post: { uri: 'at://did:plc:owner/app.bsky.feed.post/a', author: { handle: OWNER }, likeCount: 0, repostCount: 0, replyCount: 2 },
    replies: [
      reply('1', 'kept', '2026-01-02T00:00:00Z', 'stays'),
      reply('2', 'gone', '2026-01-02T01:00:00Z', 'taken off at the author\'s request'),
    ],
  };
  const firstRefresh = summariseThread(announcement, removed).replies.map((r) => r.handle);
  const laterRefresh = summariseThread(announcement, removed).replies.map((r) => r.handle);
  assert.deepEqual(firstRefresh, ['kept']);
  assert.deepEqual(laterRefresh, ['kept']);
  assert.deepEqual(summariseThread(announcement).replies.map((r) => r.handle), ['kept', 'gone']);
});

test('refuses a removal list that is not a list of at:// post URIs', () => {
  assert.equal(parseRemoved({ uris: [] }).size, 0);
  const web = 'at://did:web:replies.example.org/app.bsky.feed.post/3kq2abc';
  assert.ok(parseRemoved({ uris: [web] }).has(web));
  assert.throws(() => parseRemoved({ uris: ['at://did:web:bad host/app.bsky.feed.post/x'] }));
  assert.throws(() => parseRemoved({}));
  assert.throws(() => parseRemoved({ uris: ['https://bsky.app/profile/x/post/y'] }));
  assert.throws(() => parseRemoved({ uris: [42] }));
  assert.throws(() => parseRemoved({ uris: ['at://someone.bsky.social/app.bsky.feed.post/3kq2abc'] }), /did-based/);
});
