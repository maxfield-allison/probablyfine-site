// Generate a per-post OG social card for every blog post.
//   src/content/posts/<slug>.md (title) -> public/og/<slug>.png (1200x630)
// Runs automatically as a prebuild step; also `pnpm og:posts`.
//
// Output is a build artifact (public/og/ is gitignored), so new posts get a
// card automatically on the next build with no committed binaries.
import sharp from 'sharp';
import { readdir, readFile, mkdir, rm } from 'node:fs/promises';
import { isDraft, showDrafts } from './lib/drafts.mjs';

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

// Keep the whole headline. A fourth line uses a smaller size above the date.
function wrap(text, maxChars) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars && line) {
      lines.push(line.trim());
      line = w;
    } else {
      line = (line + ' ' + w).trim();
    }
  }
  if (line) lines.push(line.trim());
  return lines;
}

function escapeXml(s) {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
}

// The card follows the site: a terminal window on the lab's dot field, with
// a rack rail at each edge. The title bar says what was run; the title is the
// output. Fonts are the ones fontconfig can see in the build container
// (ttf-dejavu); librsvg cannot load the site's webfonts.
const SANS = "'DejaVu Sans', 'Liberation Sans', sans-serif";
const MONO = "'DejaVu Sans Mono', 'Liberation Mono', monospace";

function rail(x) {
  const units = Array.from({ length: 13 }, (_, i) =>
    `<rect x="${x + 5}" y="${30 + i * 46}" width="6" height="6" rx="1" fill="#2b3540"/>`).join('');
  return `<rect x="${x}" y="0" width="16" height="630" fill="#0d1218"/><rect x="${x}" y="0" width="1" height="630" fill="#1c242d"/><rect x="${x + 15}" y="0" width="1" height="630" fill="#1c242d"/>${units}`;
}

function svg(title, command, meta = '') {
  // Widths are set for DejaVu Sans Bold, about 0.63em a character, inside a
  // 900px text box.
  const lines = wrap(title, 22);
  if (lines.length > 4 || lines.some(line => line.length > 26)) {
    throw Error('Review the share card layout for ' + title);
  }
  const size = lines.length === 1 ? 74 : lines.length === 2 ? 66 : lines.length === 3 ? 56 : 48;
  const lineHeight = size * 1.12;
  const startY = lines.length === 4 ? 222 : 268 + (lines.length === 1 ? 40 : lines.length === 2 ? 14 : 0);
  const titleText = lines
    .map((l, i) => `<text x="150" y="${startY + i * lineHeight}" font-family="${SANS}" font-size="${size}" font-weight="700" letter-spacing="-1.5" fill="#e6edf3">${escapeXml(l)}</text>`)
    .join('\n  ');
  return `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="cells" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="12" cy="12" r="1.3" fill="#5b6773"/>
    </pattern>
    <linearGradient id="edge" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#fff" stop-opacity="0.55"/>
      <stop offset="0.3" stop-color="#fff" stop-opacity="0"/>
      <stop offset="0.7" stop-color="#fff" stop-opacity="0"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0.55"/>
    </linearGradient>
    <mask id="edges"><rect width="1200" height="630" fill="url(#edge)"/></mask>
  </defs>
  <rect width="1200" height="630" fill="#0a0e12"/>
  <rect width="1200" height="630" fill="url(#cells)" mask="url(#edges)"/>
  ${rail(24)}
  ${rail(1160)}
  <rect x="110" y="96" width="980" height="400" rx="6" fill="#0f151b" stroke="#232d37" stroke-width="2"/>
  <rect x="111" y="97" width="978" height="58" rx="5" fill="#131a21"/>
  <rect x="111" y="154" width="978" height="1" fill="#232d37"/>
  <text x="150" y="134" font-family="${MONO}" font-size="22" fill="#3fb950">$</text>
  <text x="176" y="134" font-family="${MONO}" font-size="22" fill="#c9d1d9">${escapeXml(command)}</text>
  ${titleText}
  ${meta ? `<text x="150" y="452" font-family="${MONO}" font-size="20" fill="#8b98a5">${escapeXml(meta)}</text>` : ''}
  <circle cx="122" cy="556" r="6" fill="#3fb950"/>
  <circle cx="122" cy="556" r="11" fill="#3fb950" fill-opacity="0.2"/>
  <text x="144" y="564" font-family="${MONO}" font-size="24" fill="#8b98a5">probably<tspan fill="#3fb950">fine</tspan>.dev</text>
</svg>`;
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
  await sharp(Buffer.from(svg(title, `cat ./blog/${slug}.md`, meta))).png().toFile(`${OUT_DIR}/${slug}.png`);
  console.log('og:', slug);
}

// These pages have no Markdown post to supply a title.
for (const [slug, title, label] of [
  ['colophon', 'Colophon', 'How both sites are built and served.'],
  ['chronochasm-record', 'Chronochasm', 'The record'],
  ['dos-player', 'DOS game player', 'ProbablyFine arcade'],
  ['zeroday-playtest', 'ZERO/DAY', 'Playtest v8'],
]) {
  await sharp(Buffer.from(svg(title, 'probablyfine.dev', label))).png().toFile(`${OUT_DIR}/${slug}.png`);
}
