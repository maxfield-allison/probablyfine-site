import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { games } from '../data/arcade';
import { publishedSocial } from '../lib/social';
import { collectTags } from '../lib/posts';

// The list /js/palette.js searches: every page, post, note, game and tag, built
// at build time into one small same-origin file. Each item is { t: title,
// u: path, k: kind, g: extra words the search also reads }. Drafts and posts
// not yet due are left out by the same rules the pages themselves use.

type Item = { t: string; u: string; k: string; g?: string[] };

// The fixed pages, in the order the empty palette lists them. A page added
// under src/pages must be added here too: the check below fails the build when
// the two lists disagree, so a new page cannot be missing from the palette.
const PAGES: Record<string, Omit<Item, 'u'>> = {
  '/': { t: 'Home', k: 'Page', g: ['start', 'front page'] },
  '/blog': { t: 'Writing', k: 'Page', g: ['blog', 'articles', 'posts'] },
  '/blog/tags': { t: 'Tags', k: 'Page', g: ['topics', 'subjects'] },
  '/social': { t: 'Social notes', k: 'Page', g: ['short posts'] },
  '/search': { t: 'Search', k: 'Page', g: ['find'] },
  '/software': { t: 'Products', k: 'Page', g: ['software', 'dnsweaver', 'releases'] },
  '/integrations': { t: 'Integrations', k: 'Page', g: ['private connections'] },
  '/integrations/haliphron-backups': { t: 'Backups integration', k: 'Page', g: ['haliphron'] },
  '/integrations/haliphron-calendar-sync': { t: 'Calendar Sync integration', k: 'Page', g: ['haliphron'] },
  '/integrations/haliphron-google-actions': { t: 'Google Actions integration', k: 'Page', g: ['haliphron'] },
  '/integrations/haliphron-google-read': { t: 'Google Read integration', k: 'Page', g: ['haliphron'] },
  '/integrations/privacy': { t: 'Integrations privacy', k: 'Page', g: ['private connections'] },
  '/integrations/terms': { t: 'Integrations terms', k: 'Page', g: ['private connections'] },
  '/labs': { t: 'The lab', k: 'Page', g: ['homelab', 'hardware', 'kubernetes'] },
  '/now': { t: 'Now', k: 'Page', g: ['focus', 'current'] },
  '/arcade': { t: 'Arcade', k: 'Page', g: ['games', 'play'] },
  '/chronochasm': { t: 'Chronochasm', k: 'Page', g: ['record', 'timeline'] },
  '/pets': { t: 'Animals', k: 'Page', g: ['pets', 'photographs'] },
  '/ai': { t: 'Where AI enters the work', k: 'Page', g: ['ai policy', 'disclosure'] },
  '/accessibility': { t: 'Accessibility', k: 'Page', g: ['a11y'] },
  '/privacy': { t: 'Privacy', k: 'Page', g: ['analytics', 'cookies'] },
  '/colophon': { t: 'Colophon', k: 'Page', g: ['built with', 'hosting', 'stack'] },
  '/support': { t: 'Support', k: 'Page', g: ['sponsor', 'donate'] },
};

// Routes the page tree really contains: .astro files without a dynamic
// segment, minus the 404 page. Dynamic routes come from the collections below.
function builtRoutes(): string[] {
  const root = join(process.cwd(), 'src/pages');
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.astro') && !path.includes('[')) {
        const route = '/' + relative(root, path).replace(/\.astro$/, '').replace(/(^|\/)index$/, '');
        // Prototype pages are unlinked and noindex on purpose, so the palette
        // neither lists them nor requires them to be listed.
        if (route !== '/404' && !route.startsWith('/prototypes/')) found.push(route.replace(/\/$/, '') || '/');
      }
    }
  };
  walk(root);
  return found;
}

function checkPageList() {
  const built = new Set(builtRoutes());
  const listed = new Set(Object.keys(PAGES));
  const missing = [...built].filter((route) => !listed.has(route));
  const stale = [...listed].filter((route) => !built.has(route));
  if (missing.length || stale.length) {
    throw new Error(
      `palette.json: PAGES in src/pages/palette.json.ts disagrees with src/pages. ` +
        `Add: ${missing.join(', ') || 'nothing'}. Remove: ${stale.join(', ') || 'nothing'}.`,
    );
  }
}

// The two MacCube disc pages are listed inline in their route file.
const DISCS: Item[] = [
  { t: 'MacCube Volume 1', u: '/arcade/discs/arcade-games', k: 'Game', g: ['macintosh', 'disc', 'shareware'] },
  { t: 'MacCube Volume 2', u: '/arcade/discs/adventure-games', k: 'Game', g: ['macintosh', 'disc', 'shareware'] },
];

export const GET: APIRoute = async () => {
  checkPageList();

  const posts = (await getCollection('posts', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime(),
  );
  const social = (await getCollection('social', publishedSocial)).sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime(),
  );

  const items: Item[] = [
    ...Object.entries(PAGES).map(([u, page]) => ({ ...page, u })),
    ...posts.map((post) => ({ t: post.data.title, u: `/blog/${post.id}`, k: 'Post', g: post.data.tags })),
    ...social.map((note) => ({ t: note.data.title, u: `/social/${note.id}`, k: 'Social note', g: note.data.tags })),
    ...games.map((game) => ({
      t: game.subtitle ? `${game.title}: ${game.subtitle}` : game.title,
      u: `/arcade/${game.slug}`,
      k: 'Game',
      g: [game.platform, game.year],
    })),
    ...DISCS,
    ...collectTags(posts).map(({ tag, slug }) => ({ t: tag, u: `/blog/tags/${slug}`, k: 'Tag', g: ['topic'] })),
  ];

  const body = {
    site: 'probablyfine.dev',
    search: '/search',
    other: { title: 'maxfieldallison.com', url: 'https://maxfieldallison.com/' },
    items,
  };
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
