// Bluesky replies under a blog post: the pure parts, shared by the refresh script
// (scripts/refresh-bluesky.mjs) and the post page.
//
// Input is Bluesky AppView JSON (app.bsky.feed.getAuthorFeed and getPostThread).
// It is untrusted: every value that reaches src/data/bluesky.json is picked out
// field by field and checked here, and nothing is copied across wholesale.

const BLOG = /^https?:\/\/(?:www\.)?probablyfine\.dev\/blog\/([a-z0-9][a-z0-9-]*)(?=[/?#]|$)/i;
const BSKY_POST_URL = /^https:\/\/bsky\.app\/profile\/([^/?#\s]+)\/post\/([a-z0-9]+)\/?$/i;
const MAX_TEXT = 3000;
const MAX_DEPTH = 2;

/** Slugs of the blog posts a feed post links to, from its text, facets and embed. */
export function linkedSlugs(post) {
  const record = post?.record ?? {};
  const urls = [record.text ?? ''];
  for (const facet of record.facets ?? []) {
    for (const feature of facet.features ?? []) urls.push(feature.uri ?? '');
  }
  urls.push(record.embed?.external?.uri ?? '', post?.embed?.external?.uri ?? '');
  const slugs = new Set();
  for (const value of urls) {
    for (const word of String(value).split(/\s+/)) {
      const slug = BLOG.exec(word.replace(/[.,;:!?)\]]+$/, ""))?.[1];
      if (slug && slug !== 'tags') slugs.add(slug.toLowerCase());
    }
  }
  return [...slugs];
}

/**
 * Map slug -> the owner's earliest own post that links to it. Reposts, other
 * authors' posts and slugs not in `knownSlugs` are left out.
 * @returns {Map<string, string>} slug -> post URI
 */
export function mapSlugsToPosts(feed, ownerHandle, knownSlugs) {
  const found = new Map();
  for (const item of feed) {
    const post = item?.post;
    if (item.reason || post?.author?.handle !== ownerHandle) continue;
    const createdAt = Date.parse(post.record?.createdAt ?? '') || Infinity;
    for (const slug of linkedSlugs(post)) {
      if (!knownSlugs.has(slug)) continue;
      if (!found.has(slug) || createdAt < found.get(slug).createdAt) {
        found.set(slug, { uri: post.uri, createdAt });
      }
    }
  }
  return new Map([...found].map(([slug, { uri }]) => [slug, uri]));
}

/** The at:// URI a `bluesky:` frontmatter override names, or null when it is not a post URL. */
export function overrideToUri(value) {
  const match = BSKY_POST_URL.exec(String(value ?? '').trim());
  return match ? `at://${match[1]}/app.bsky.feed.post/${match[2]}` : null;
}

/** The public web URL of a post. */
export function webUrl(post) {
  const rkey = String(post.uri).split('/').pop();
  return `https://bsky.app/profile/${post.author.handle}/post/${rkey}`;
}

/** True when the author or the post carries any moderation label, including self-labels. */
export function isLabelled(post) {
  const own = post?.record?.labels?.values ?? [];
  return [post?.labels, post?.author?.labels, own].some((list) => Array.isArray(list) && list.length > 0);
}

// Facet offsets are UTF-8 byte positions; convert them to string indexes.
function byteToIndex(text, bytes) {
  const encoder = new TextEncoder();
  let index = 0;
  let seen = 0;
  for (const char of text) {
    if (seen >= bytes) break;
    seen += encoder.encode(char).length;
    index += char.length;
  }
  return index;
}

/** Link ranges, as string indexes into `text`, from a record's link facets. http(s) only. */
export function linkRanges(record, text) {
  const ranges = [];
  for (const facet of record?.facets ?? []) {
    const href = (facet.features ?? []).find((f) => f.$type === 'app.bsky.richtext.facet#link')?.uri;
    if (!/^https?:\/\//i.test(href ?? '')) continue;
    const start = byteToIndex(text, facet.index?.byteStart);
    const end = byteToIndex(text, facet.index?.byteEnd);
    if (end > start) ranges.push({ start, end, href });
  }
  return ranges.sort((a, b) => a.start - b.start).filter((r, i, all) => i === 0 || r.start >= all[i - 1].end);
}

function cleanText(value) {
  // Plain text only: drop control characters except newline and tab.
  return String(value ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, MAX_TEXT);
}

function toReply(post, depth, parent) {
  const text = cleanText(post.record?.text);
  return {
    url: webUrl(post),
    handle: post.author.handle,
    displayName: cleanText(post.author.displayName).trim() || post.author.handle,
    text,
    links: text === String(post.record?.text ?? '') ? linkRanges(post.record, text) : [],
    createdAt: post.record?.createdAt ?? post.indexedAt,
    depth,
    parent,
  };
}

/**
 * Flatten a getPostThread reply tree for display. Direct replies are depth 1 and
 * everything under them depth 2, each naming the URL of the reply it answers
 * (null for a direct reply). Blocked, not-found, labelled and removed replies are
 * dropped together with everything under them. `removed` is a Set of at:// URIs.
 */
export function collectReplies(thread, removed = new Set()) {
  const out = [];
  const walk = (node, depth, parentUrl) => {
    const children = (node.replies ?? [])
      .filter((r) => r?.$type === 'app.bsky.feed.defs#threadViewPost' && r.post && !isLabelled(r.post) && !removed.has(r.post.uri))
      .sort((a, b) => Date.parse(a.post.record?.createdAt) - Date.parse(b.post.record?.createdAt));
    for (const child of children) {
      const level = Math.min(depth, MAX_DEPTH);
      const reply = toReply(child.post, level, parentUrl);
      out.push(reply);
      walk(child, depth + 1, reply.url);
    }
  };
  walk(thread, 1, null);
  return out;
}

/** The counts and replies stored for one announcement, from its getPostThread response. */
export function summariseThread(thread, removed = new Set()) {
  const post = thread.post;
  return {
    url: webUrl(post),
    likeCount: post.likeCount ?? 0,
    repostCount: post.repostCount ?? 0,
    replyCount: post.replyCount ?? 0,
    replies: collectReplies(thread, removed),
  };
}

/**
 * The Set of at:// URIs in src/data/bluesky-removed.json: replies taken off the
 * site on their author's request. A refresh rebuilds the saved copy from the
 * public thread, so without this list a reply that is still on Bluesky would
 * come back. Accepts did:plc and did:web authors; a did:web identifier is a
 * domain and carries dots. Throws on anything else, so a damaged file cannot
 * quietly stop excluding.
 */
export function parseRemoved(json) {
  const list = json?.uris;
  if (!Array.isArray(list)) throw new Error('bluesky-removed.json must be {"uris": [at:// post URIs]}');
  const canonical = /^at:\/\/did:(?:plc:[a-z0-9]+|web:[a-z0-9.%-]+)\/app\.bsky\.feed\.post\/[A-Za-z0-9._:~-]+$/;
  for (const u of list) {
    if (typeof u === 'string' && canonical.test(u)) continue;
    // A handle-based at:// URI is valid on Bluesky but stops matching when the
    // author changes handle, so it is refused here rather than stored.
    throw new Error(`bluesky-removed.json: ${JSON.stringify(u)} is not a did-based at:// post URI; record the reply's post.uri from the thread, not one built from a handle`);
  }
  return new Set(list);
}

/** Split text into plain and link parts for rendering. */
export function textParts(text, links) {
  const parts = [];
  let at = 0;
  for (const { start, end, href } of links ?? []) {
    if (start > at) parts.push({ text: text.slice(at, start) });
    parts.push({ text: text.slice(start, end), href });
    at = end;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
