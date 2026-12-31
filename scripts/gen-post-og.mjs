// Generate a per-post OG social card for every blog post.
//   src/content/posts/<slug>.md (title) -> public/og/<slug>.png (1200x630)
// Runs automatically as a prebuild step; also `pnpm og:posts`.
//
// Output is a build artifact (public/og/ is gitignored), so new posts get a
// card automatically on the next build with no committed binaries.
import sharp from 'sharp';
import { readdir, readFile, mkdir, rm } from 'node:fs/promises';
import { isDraft, showDrafts } from './lib/drafts.mjs';
import { renderCardSvg } from './lib/og-card.mjs';

const POSTS_DIR = 'src/content/posts';
const OUT_DIR = 'public/og';

// Minimal frontmatter reader: pull the `title:` value from the top block.
function frontmatter(md) {
  const m = md.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

const files = (await readdir(POSTS_DIR)).filter((f) => f.endsWith('.md') || f.endsWith('.mdx'));
await mkdir(OUT_DIR, { recursive: true });

for (const f of files) {
  const md = await readFile(`${POSTS_DIR}/${f}`, 'utf8');
  const { title, date, tags } = frontmatter(md);
  if (!title) continue;
  const slug = f.replace(/\.(md|mdx)$/, '');
  // A draft gets no card: public/og/ is copied into dist/ whole, so a card
  // written here is served in production even though the post is not. Remove
  // any card an earlier build left behind for the same reason.
  if (isDraft(md) && !showDrafts) {
    await rm(`${OUT_DIR}/${slug}.png`, { force: true });
    continue;
  }
  const firstTag = (tags ?? '').match(/"([^"]+)"/)?.[1];
  const meta = [date, firstTag && '#' + firstTag].filter(Boolean).join('  ·  ');
  const svg = renderCardSvg({ type: 'article', title, command: `cat ./blog/${slug}.md`, meta });
  await sharp(Buffer.from(svg)).png().toFile(`${OUT_DIR}/${slug}.png`);
  console.log('og:', slug);
}

// These pages have no Markdown post to supply a title.
for (const [slug, type, title, meta] of [
  ['colophon', 'reference', 'Colophon', 'How both sites are built and served.'],
  ['chronochasm-record', 'reference', 'Chronochasm', 'The record'],
  ['dos-player', 'play', 'DOS game player', 'ProbablyFine arcade'],
  ['zeroday-playtest', 'play', 'ZERO/DAY', 'Playtest v8'],
]) {
  const svg = renderCardSvg({ type, title, meta });
  await sharp(Buffer.from(svg)).png().toFile(`${OUT_DIR}/${slug}.png`);
}
