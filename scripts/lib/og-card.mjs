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

// Cards share the site's rack rails and dot field. The SVG renderer uses
// the build container's system fonts because it cannot load site webfonts.
const SANS = "'DejaVu Sans', 'Liberation Sans', sans-serif";
const MONO = "'DejaVu Sans Mono', 'Liberation Mono', monospace";

function rail(x) {
  const units = Array.from({ length: 13 }, (_, i) =>
    `<rect x="${x + 5}" y="${30 + i * 46}" width="6" height="6" rx="1" fill="#2b3540"/>`).join('');
  return `<rect x="${x}" y="0" width="16" height="630" fill="#0d1218"/><rect x="${x}" y="0" width="1" height="630" fill="#1c242d"/><rect x="${x + 15}" y="0" width="1" height="630" fill="#1c242d"/>${units}`;
}

const MAX_TITLE_WIDTH = 900;

function fitTitleSize(lines, preferredSize) {
  // Upper bounds on glyph advances for the installed fonts, before negative tracking.
  const widths = lines.map(line => Array.from(line).reduce((width, char) => {
    if (/[MWmw@%]|[^\x20-\x7e]/u.test(char)) return width + 1.25;
    if (/[ a-z0-9]/.test(char)) return width + 0.75;
    return width + 0.95;
  }, 0));
  return Math.min(preferredSize, Math.floor(MAX_TITLE_WIDTH / Math.max(...widths)));
}

export function renderCardSvg({ title, command = '', meta = '', type }) {
  const lines = wrap(title, 22);
  if (!lines.length || lines.length > 4 || lines.some(line => line.length > 26)) {
    throw Error('Review the share card layout for ' + title);
  }
  const preferredSize = [74, 66, 56, 48][lines.length - 1];
  const size = fitTitleSize(lines, preferredSize);
  const lineHeight = preferredSize * 1.12;
  const startY = lines.length === 4 ? 222 : 268 + (lines.length === 1 ? 40 : lines.length === 2 ? 14 : 0);
  const footerMeta = type === 'reference' ? '' : meta;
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
  ${cardHeader(type, command, meta)}
  ${titleText}
  ${footerMeta ? `<text x="150" y="452" font-family="${MONO}" font-size="20" fill="#8b98a5">${escapeXml(footerMeta)}</text>` : ''}
  <circle cx="122" cy="556" r="6" fill="#3fb950"/>
  <circle cx="122" cy="556" r="11" fill="#3fb950" fill-opacity="0.2"/>
  <text x="144" y="564" font-family="${MONO}" font-size="24" fill="#8b98a5">probably<tspan fill="#3fb950">fine</tspan>.dev</text>
</svg>`;
}

function cardHeader(type, command, meta) {
  switch (type) {
    case 'article':
      return `<rect x="111" y="97" width="978" height="58" rx="5" fill="#131a21"/>
  <rect x="111" y="154" width="978" height="1" fill="#232d37"/>
  <text x="150" y="134" font-family="${MONO}" font-size="22" fill="#3fb950">$</text>
  <text x="176" y="134" font-family="${MONO}" font-size="22" fill="#c9d1d9">${escapeXml(command)}</text>`;
    case 'reference':
      return `<text x="150" y="134" font-family="${MONO}" font-size="20" fill="#8b98a5">${escapeXml(meta)}</text>`;
    case 'play':
      return '<path d="M111 104h978" stroke="#3fb950" stroke-width="6"/>';
    default:
      throw Error('Unknown share card type: ' + type);
  }
}
