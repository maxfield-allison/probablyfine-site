// Geometry for the Whimsical theme's living header, shared by the component
// that draws it (src/components/LivingHeader.astro) and the endpoint that
// serves its heavy paths (src/pages/lh/[hash].svg.ts).
//
// The scene is computed here at build time from fixed numbers and a seeded
// generator, so every build draws the same scene.
//
// The long paths (forest, stars, ripples, aurora, snow, leaves, windows) are
// about two thirds of the markup and used to ride in every page's HTML,
// though only Whimsical ever shows them. They now live in one same-origin
// file the browser caches, and the component references each with
// <use href>. See SHAPES below for what that costs the stylesheet.

import { createHash } from 'node:crypto';

export const W = 1440;
export const H = 220;
export const WATER = 176; // the fjord's surface

// mulberry32: a small seeded generator, so stars and trees are scattered
// the same way on every build.
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const n = (v: number) => Math.round(v * 10) / 10;
type Pt = [number, number];
export const line = (pts: Pt[]) => 'M' + pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L');
// A ridge closed down to the water, so its fill hides what stands behind it.
export const ridge = (pts: Pt[]) => `${line(pts)}L${W} ${H}L0 ${H}Z`;

// Far range: glaciated peaks.
export const far: Pt[] = [
  [0, 112], [52, 92], [96, 104], [150, 66], [196, 90], [238, 78], [300, 46], [352, 82], [404, 70],
  [462, 100], [520, 84], [582, 56], [636, 80], [690, 68], [752, 36], [812, 76], [872, 62], [930, 94],
  [990, 70], [1052, 42], [1112, 82], [1172, 68], [1232, 98], [1292, 58], [1352, 86], [1404, 72], [1440, 80],
];
// Snowfields: a cap under each peak, its lower edge jagged like a snow line.
function caps(pts: Pt[], depth: number): string {
  let d = '';
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const [lx, ly] = pts[i - 1];
    const [rx, ry] = pts[i + 1];
    if (py >= ly || py >= ry) continue;
    const a: Pt = [px + (lx - px) * 0.4, py + (ly - py) * 0.4];
    const b: Pt = [px + (rx - px) * 0.4, py + (ry - py) * 0.4];
    const k = Math.min(depth, (Math.min(ly, ry) - py) * 0.5);
    d += line([a, [px - 6, py + k * 0.7], [px - 1, py + k * 0.45], [px + 4, py + k * 0.8], b]);
    d += line([[px - 2, py + 3], [px - 8, py + k * 0.95]]); // an ice tongue down the face
  }
  return d;
}
// Mid range: lower, rounder shoulders, cut by the fjord.
export const mid: Pt[] = [
  [0, 150], [70, 128], [130, 138], [196, 112], [262, 134], [318, 120], [378, 142], [430, 132],
  [1060, 136], [1120, 118], [1186, 130], [1250, 110], [1318, 132], [1384, 122], [1440, 134],
];
// The forested ridge the Arcology stands on.
export const hill: Pt[] = [
  [360, WATER], [420, 166], [470, 156], [520, 151], [1010, 150], [1060, 156], [1120, 166], [1200, WATER],
];

// Conifers: layered tiers, one path for the whole forest, written with
// relative steps to keep the page light. h is the height.
function tree(x: number, y: number, h: number): string {
  const w = h * 0.38;
  const steps: Pt[] = [
    [w * 0.5, h * 0.42], [-w * 0.22, 0], [w * 0.5, h * 0.34], [-w * 0.28, 0], [w * 0.5, h * 0.24],
    [-w * 2, 0], [w * 0.5, -h * 0.24], [-w * 0.28, 0], [w * 0.5, -h * 0.34], [-w * 0.22, 0],
  ];
  return `M${n(x)} ${n(y - h)}l` + steps.map(([dx, dy]) => `${n(dx)} ${n(dy)}`).join(' ') + 'z';
}
const rand = seeded(61207100);
let forest = '';
// The near shore below the ridge, and the slopes either side of the buildings.
for (let x = 372; x < 1196; x += 13 + rand() * 9) {
  if (x > 552 && x < 1004) continue; // the buildings' footprint stays clear
  const top = x < 520 ? 166 - (x - 372) * 0.1 : 160 + (x - 1004) * 0.08;
  forest += tree(x, Math.min(WATER, top + 6 + rand() * 6), 14 + rand() * 12);
}
for (let x = 548; x < 1010; x += 11 + rand() * 8) forest += tree(x, 176 - rand() * 6, 10 + rand() * 9);
// Far shores, left and right, small with distance.
for (let x = 8; x < 352; x += 9 + rand() * 8) forest += tree(x, 168 + rand() * 6, 7 + rand() * 7);
for (let x = 1210; x < W; x += 9 + rand() * 8) forest += tree(x, 168 + rand() * 6, 7 + rand() * 7);

// The Arcology: the concrete tower with its fins and crown, the long
// bronze-and-glass hall with a glass band, and the cantilever at its end.
export const tower = { x: 566, y: 58, w: 40, base: 151 };
export const hall = { x: 606, y: 116, w: 372, base: 150 };
export let fins = '';
for (let x = tower.x + 5; x < tower.x + tower.w; x += 5) fins += `M${x} ${tower.y + 8}V${tower.base - 4}`;
export let mullions = '';
for (let x = hall.x + 10; x < hall.x + hall.w + 30; x += 12) mullions += `M${x} ${hall.y + 9}V${hall.y + 21}`;
// Windows: lit at dusk and after dark, some left dark.
const windowRand = seeded(70);
const windows: { x: number; y: number; w: number; h: number; on: boolean }[] = [];
for (let row = 0; row < 9; row++) {
  for (let col = 0; col < 3; col++) {
    windows.push({ x: tower.x + 7 + col * 10, y: tower.y + 14 + row * 9, w: 6, h: 4, on: windowRand() > 0.35 });
  }
}
for (let x = hall.x + 14; x < hall.x + hall.w + 24; x += 24) {
  windows.push({ x, y: hall.y + 11, w: 16, h: 8, on: windowRand() > 0.3 });
}
const lit = windows.filter((w) => w.on);
export const rect = (w: { x: number; y: number; w: number; h: number }) => `M${n(w.x)} ${n(w.y)}h${w.w}v${w.h}h-${w.w}Z`;
const windowPath = windows.map(rect).join('');
const litPath = lit.slice(1).map(rect).join('');
export const flicker = lit[0];
// Their reflections in the water, as short dashes under the hall.
const reflections = lit
  .filter((w) => w.y > hall.y)
  .map((w) => `M${n(w.x + 2)} ${WATER + 6}h${w.w - 4}M${n(w.x + 4)} ${WATER + 13}h${w.w - 8}`)
  .join('');

// Stars in three groups that twinkle out of step, more of them at night.
const starRand = seeded(18);
const stars: string[] = ['', '', ''];
for (let i = 0; i < 90; i++) {
  const x = starRand() * W;
  const y = 6 + starRand() * 96;
  stars[i % 3] += `M${n(x)} ${n(y)}h0.01`;
}
export const brightStars = [[212, 22], [940, 18], [1340, 30], [690, 12], [420, 30]]
  .map(([x, y]) => `M${x - 3} ${y}h6M${x} ${y - 3}v6`)
  .join('');

// Aurora: curtains of short vertical strokes hanging from two slow waves.
function curtain(x0: number, x1: number, y0: number, amp: number, len: number): string {
  let d = '';
  for (let x = x0; x <= x1; x += 5) {
    const t = (x - x0) / (x1 - x0);
    const y = y0 + Math.sin(t * Math.PI * 2.2) * amp;
    const l = len * (0.45 + 0.55 * Math.sin(t * Math.PI));
    d += `M${x} ${n(y)}v${n(l)}`;
  }
  return d;
}
const aurora = [curtain(120, 640, 44, 12, 34), curtain(360, 900, 30, 9, 26)];

// The water: long dashes that shimmer by turns.
const waterRand = seeded(5);
const ripples: string[] = ['', ''];
for (let y = WATER + 5, i = 0; y < H; y += 7, i++) {
  for (let x = waterRand() * 60; x < W; x += 40 + waterRand() * 90) {
    ripples[i % 2] += `M${n(x)} ${y}h${n(10 + waterRand() * 34)}`;
  }
}

// Falling things loop by moving a field twice the band's height down by one
// band; the still frame (motion off) is the field where it was drawn.
function field(seed: number, count: number, mark: (x: number, y: number) => string): string {
  const r = seeded(seed);
  let d = '';
  for (let i = 0; i < count; i++) {
    const x = r() * W;
    const y = r() * H;
    d += mark(x, y) + mark(x, y - H);
  }
  return d;
}
const snow = field(12, 70, (x, y) => `M${n(x)} ${n(y)}h0.01`);
const leaves = field(9, 26, (x, y) => `M${n(x)} ${n(y)}l3 -2l2 3z`);

// Birches for autumn and summer: white trunks with marks, then a crown.
const birchXs = [330, 452, 1040, 1150, 1262];
export const birchTrunks = birchXs.map((x) => `M${x} ${WATER - 2}V${WATER - 34}M${x - 1} ${WATER - 12}h2M${x} ${WATER - 22}h2`).join('');
const birchCrowns = birchXs
  .map((x) => {
    const r = seeded(x);
    let d = '';
    for (let i = 0; i < 14; i++) d += `M${n(x - 9 + r() * 18)} ${n(WATER - 44 + r() * 18)}h0.01`;
    return d;
  })
  .join('');

// A flag on a mast above the tower: the first day of each season flies its own.
export const mast = `M${tower.x + 20} ${tower.y - 2}V${tower.y - 30}`;
export const flag = `M${tower.x + 20} ${tower.y - 30}h26v15h-26`;
export const fx = tower.x + 33;
export const fy = tower.y - 22.5;

// The paths served from the shared file instead of inlined. Each is drawn with
// <use class=... href=...> where the inline <path> used to be, so the page
// stylesheet still styles and animates it: a <use> inherits fill, stroke,
// stroke-width, opacity and display from its own matched rules, and the path
// it instances inherits them from the <use>. A page selector cannot reach into
// the instance, so every rule that named `path` for one of these also names
// `use` (src/styles/global.css, "Living header"). vector-effect is the one
// presentation property that does not inherit, so the file sets it on each path.
const SHAPES = {
  forest,
  'stars-a': stars[0],
  'stars-b': stars[1],
  'stars-c': stars[2],
  'aurora-a': aurora[0],
  'aurora-b': aurora[1],
  'ripples-a': ripples[0],
  'ripples-b': ripples[1],
  snow,
  leaves,
  crowns: birchCrowns,
  'caps-far': caps(far, 22),
  'caps-winter': caps(far, 40),
  panes: windowPath,
  lit: litPath,
  reflect: reflections,
};

export const artSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '">' +
  Object.entries(SHAPES)
    .map(([id, d]) => `<path id="lh-${id}" vector-effect="non-scaling-stroke" d="${d}"/>`)
    .join('') +
  '</svg>\n';

// The file name carries a hash of its content, so a changed scene gets a new
// URL and a visitor never pairs new markup with a cached old file.
export const artHash = hashSvg(artSvg);
export const retainedArtHash = 'c5f50cb112';

function hashSvg(svg: string) {
  return createHash('sha256').update(svg).digest('hex').slice(0, 10);
}

/** Emit the current sprite and, when different, the sprite in the previous release. */
export function getArtSpritePaths(currentSvg: string, retainedSvg: string) {
  const actualRetainedHash = hashSvg(retainedSvg);
  if (actualRetainedHash !== retainedArtHash) {
    throw new Error(`Retained living header sprite hashes to ${actualRetainedHash}, expected ${retainedArtHash}`);
  }

  const currentHash = hashSvg(currentSvg);
  if (currentHash === retainedArtHash && currentSvg !== retainedSvg) {
    throw new Error(`Different living header sprites share the hash ${currentHash}`);
  }

  const paths = [{ params: { hash: currentHash }, props: { svg: currentSvg } }];
  if (currentHash !== retainedArtHash) {
    paths.push({ params: { hash: retainedArtHash }, props: { svg: retainedSvg } });
  }
  return paths;
}

/** The href of one shared shape, for <use>. */
export const art = Object.fromEntries(
  Object.keys(SHAPES).map((id) => [id, `/lh/${artHash}.svg#lh-${id}`]),
) as Record<keyof typeof SHAPES, string>;
