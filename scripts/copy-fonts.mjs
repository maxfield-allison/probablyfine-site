// Copy the self-hosted webfonts out of node_modules into public/fonts/.
//
// Why not just `import '@fontsource-variable/inter'`? That pulls in @font-face
// rules for every subset (cyrillic, greek, vietnamese, ...) and emits all of
// their .woff2 files into dist. Browsers only ever download latin for this
// site's content, so the rest is dead weight in the container image. Copying
// the latin files by hand gives us one file per face, stable URLs we can <link
// rel="preload">, and full control over font-display.
//
// Output is a build artifact (public/fonts/ is gitignored), so no binaries are
// committed. Runs automatically before `dev` and `build`; also `pnpm fonts`.
//
// CACHING: these output names carry no content hash or package version, so
// nginx.conf serves them for a week without `immutable` (see the cache map
// there). After a dependency update a client can hold the old file that long.
// If you swap a face or change a subset, change the output filename too (and
// the matching @font-face src + <link rel="preload"> in the layout).
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const OUT_DIR = 'public/fonts';

// The faces come from package.json: every @fontsource-variable/<name>
// dependency contributes its latin variable-weight roman face, copied as
// <name>-latin.woff2. This script is shared by both sites (see
// scripts/shared/README.md), and reading the list from the dependencies is
// what lets one copy serve a site with two faces and a site with three. Adding
// a face is adding the dependency.
//
// Roman only: the designs use italic only on annotation text, and a synthetic
// oblique is a better trade than doubling the font payload. Revisit if italic
// emphasis in prose looks wrong.
const PREFIX = '@fontsource-variable/';
const { dependencies = {} } = JSON.parse(await readFile('package.json', 'utf8'));
const FONTS = Object.keys(dependencies)
  .filter((pkg) => pkg.startsWith(PREFIX))
  .sort()
  .map((pkg) => {
    const name = pkg.slice(PREFIX.length);
    return { pkg, file: `${name}-latin-wght-normal.woff2`, out: `${name}-latin.woff2` };
  });
if (!FONTS.length) throw new Error(`fonts: no ${PREFIX}* dependencies in package.json`);

await mkdir(OUT_DIR, { recursive: true });

let total = 0;
for (const font of FONTS) {
  // Resolve through package.json so this doesn't hard-code a node_modules
  // layout (pnpm nests differently from npm).
  const pkgJson = require.resolve(`${font.pkg}/package.json`);
  const src = new URL(`./files/${font.file}`, `file://${pkgJson}`).pathname;
  const dest = `${OUT_DIR}/${font.out}`;
  await copyFile(src, dest);
  const { size } = await stat(dest);
  total += size;
  console.log(`fonts: ${font.out} (${(size / 1024).toFixed(1)} KB)`);
}
console.log(`fonts: ${FONTS.length} files, ${(total / 1024).toFixed(1)} KB total`);
