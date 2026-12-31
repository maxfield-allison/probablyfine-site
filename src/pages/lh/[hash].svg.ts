import type { APIRoute, GetStaticPaths } from 'astro';
import { artSvg, getArtSpritePaths } from '../../lib/living-header-art';
import retainedSvg from '../../lib/living-header-previous.svg?raw';

// The living header's long paths, as one same-origin file. The name carries a
// hash of the content, so a changed scene gets a new URL; see
// src/lib/living-header-art.ts for why they live here and not in each page.
// On an art change, copy the outgoing release's dist/lh/<hash>.svg byte for
// byte over living-header-previous.svg and set retainedArtHash to that hash.
// Keep this copy through releases with the same art.
export const getStaticPaths = (() => getArtSpritePaths(artSvg, retainedSvg)) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response(props.svg, { headers: { 'Content-Type': 'image/svg+xml' } });
