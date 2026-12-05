import { getCollection } from 'astro:content';
import { buildJsonFeed } from '../lib/jsonFeed';

// Same posts, same order and the same draft exclusion as rss.xml.
export async function GET(context) {
  const posts = (await getCollection('posts', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime(),
  );
  return new Response(JSON.stringify(buildJsonFeed(posts, context.site), null, 2), {
    headers: { 'Content-Type': 'application/feed+json; charset=utf-8' },
  });
}
