// Refresh src/data/bluesky.json: the Bluesky post that announced each blog post,
// and the replies to it. Builds read the committed file and never touch the
// network, and a visitor's browser never contacts Bluesky.
//
//   pnpm bluesky:refresh [--dry-run]
//
// The script reads Bluesky's public, unauthenticated AppView API. The only
// values it sends are the owner's public handle and post identifiers, under a
// neutral User-Agent, with no login, token or contact address.
//
//   1. getAuthorFeed (paged, at most MAX_POSTS posts) finds the owner's own
//      posts that link to https://probablyfine.dev/blog/<slug>. A repost does
//      not count; when several posts link a slug the earliest wins.
//   2. A post can pin its announcement with `bluesky: <post URL>` in its
//      frontmatter, which replaces the feed match for that slug.
//   3. getPostThread collects the replies. Replies from labelled accounts or
//      with labelled posts, and blocked or missing ones, are dropped, and so are
//      the ones listed in src/data/bluesky-removed.json (removed on request).
//
// Any request that still fails after its retries exits 1 and leaves the data
// file as it was. The file is rewritten only when its content changed.

import { readFile, readdir, writeFile } from 'node:fs/promises';
import { mapSlugsToPosts, overrideToUri, parseRemoved, summariseThread } from '../src/lib/bluesky.mjs';

const API = 'https://public.api.bsky.app/xrpc/';
const OWNER = 'maxfieldallison.com';
const USER_AGENT = 'site-build';
const PAGE_SIZE = 100;
const MAX_POSTS = 500;
const THREAD_DEPTH = 6;
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 3;
const POSTS_DIR = new URL('../src/content/posts/', import.meta.url);
const DATA_FILE = new URL('../src/data/bluesky.json', import.meta.url);
const REMOVED_FILE = new URL('../src/data/bluesky-removed.json', import.meta.url);

const dryRun = process.argv.includes('--dry-run');

// 429 and 5xx are the transient answers of a read-only GET, which is safe to repeat.
async function getJson(method, params) {
  const url = `${API}${method}?${new URLSearchParams(params)}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.ok) return await res.json();
      if (res.status !== 429 && res.status < 500) throw new Error(`${method} answered ${res.status}`);
      throw Object.assign(new Error(`${method} answered ${res.status}`), { transient: true });
    } catch (err) {
      const transient = err.transient || err.name === 'TimeoutError' || err instanceof TypeError;
      if (!transient || attempt === MAX_ATTEMPTS) throw new Error(`${method} failed: ${err.message}`);
      await new Promise((done) => setTimeout(done, 1000 * 2 ** attempt * (0.5 + Math.random())));
    }
  }
}

async function fetchOwnFeed() {
  const feed = [];
  let cursor;
  while (feed.length < MAX_POSTS) {
    const page = await getJson('app.bsky.feed.getAuthorFeed', {
      actor: OWNER,
      limit: PAGE_SIZE,
      ...(cursor && { cursor }),
    });
    feed.push(...(page.feed ?? []));
    cursor = page.cursor;
    if (!cursor || !page.feed?.length) break;
  }
  return feed.slice(0, MAX_POSTS);
}

// slug -> the `bluesky:` frontmatter value, or null, for every post file.
async function readPosts() {
  const posts = new Map();
  for (const name of await readdir(POSTS_DIR)) {
    if (!/\.mdx?$/.test(name)) continue;
    const source = await readFile(new URL(name, POSTS_DIR), 'utf8');
    const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
    const pinned = frontmatter.match(/^bluesky:\s*["']?([^"'\s]+)["']?\s*$/m)?.[1] ?? null;
    posts.set(name.replace(/\.mdx?$/, ''), pinned);
  }
  return posts;
}

async function buildData() {
  const posts = await readPosts();
  const removed = parseRemoved(JSON.parse(await readFile(REMOVED_FILE, 'utf8')));
  const mapped = mapSlugsToPosts(await fetchOwnFeed(), OWNER, new Set(posts.keys()));
  for (const [slug, pinned] of posts) {
    if (!pinned) continue;
    const uri = overrideToUri(pinned);
    if (!uri) throw new Error(`${slug}: bluesky frontmatter is not a bsky.app post URL`);
    mapped.set(slug, uri);
  }
  const data = {};
  for (const slug of [...mapped.keys()].sort()) {
    const { thread } = await getJson('app.bsky.feed.getPostThread', {
      uri: mapped.get(slug),
      depth: THREAD_DEPTH,
    });
    if (thread?.$type !== 'app.bsky.feed.defs#threadViewPost') {
      throw new Error(`${slug}: the announcement is not readable`);
    }
    data[slug] = summariseThread(thread, removed);
  }
  return data;
}

const read = async () => JSON.parse(await readFile(DATA_FILE, 'utf8').catch(() => '{"posts":{}}'));

try {
  const posts = await buildData();
  const previous = await read();
  const changed = JSON.stringify(previous.posts) !== JSON.stringify(posts);
  const replies = Object.values(posts).reduce((sum, p) => sum + p.replies.length, 0);
  console.log(`${Object.keys(posts).length} posts mapped, ${replies} replies kept${changed ? '' : ' (no change)'}`);
  if (changed && !dryRun) {
    const fetchedAt = new Date().toISOString().slice(0, 10);
    await writeFile(DATA_FILE, JSON.stringify({ fetchedAt, posts }, null, 2) + '\n');
  }
} catch (err) {
  console.error(`bluesky refresh: ${err.message}`);
  process.exit(1);
}
