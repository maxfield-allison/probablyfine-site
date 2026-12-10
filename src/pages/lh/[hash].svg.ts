import type { APIRoute, GetStaticPaths } from 'astro';
import { artHash, artSvg } from '../../lib/living-header-art';

// The living header's long paths, as one same-origin file. The name carries a
// hash of the content, so a changed scene gets a new URL; see
// src/lib/living-header-art.ts for why they live here and not in each page.
export const getStaticPaths = (() => [{ params: { hash: artHash } }]) satisfies GetStaticPaths;

export const GET: APIRoute = () =>
  new Response(artSvg, { headers: { 'Content-Type': 'image/svg+xml' } });
