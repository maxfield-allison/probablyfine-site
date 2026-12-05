// The blog as a JSON Feed 1.1 (https://www.jsonfeed.org/version/1.1/), beside rss.xml.
// A pure function over the posts the endpoint selects, so the shape can be tested
// without the content layer.

export interface FeedPost {
  id: string;
  data: {
    title: string;
    description: string;
    date: Date;
    updated?: Date;
    tags?: string[];
  };
}

export const FEED_TITLE = 'ProbablyFine';
export const FEED_DESCRIPTION = "Homelab and SRE engineering write-ups. It's probably fine.";
const AUTHOR_NAME = 'Maxfield Allison';

/** `posts` arrive already filtered and sorted, exactly as rss.xml receives them. */
export function buildJsonFeed(posts: FeedPost[], site: URL) {
  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: FEED_TITLE,
    description: FEED_DESCRIPTION,
    home_page_url: new URL('/', site).href,
    feed_url: new URL('/feed.json', site).href,
    language: 'en',
    authors: [{ name: AUTHOR_NAME }],
    items: posts.map((post) => {
      const url = new URL(`/blog/${post.id}`, site).href;
      return {
        id: url,
        url,
        title: post.data.title,
        // The feed carries the description only, as rss.xml does; the post is one click away.
        summary: post.data.description,
        content_text: post.data.description,
        date_published: post.data.date.toISOString(),
        ...(post.data.updated && { date_modified: post.data.updated.toISOString() }),
        tags: post.data.tags ?? [],
      };
    }),
  };
}
