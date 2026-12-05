import { defineCollection, z } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { AI_ROLES } from './lib/aiRole';

// Blog posts. One Markdown/MDX file per post in src/content/posts/.
// This is the canonical source the site renders the blog index and post pages from.
const posts = defineCollection({
  loader: glob({ base: './src/content/posts', pattern: '*.{md,mdx}' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    // Set when a post changes in a way a reader should know about. Shown as "Updated".
    updated: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
    // What a model actually did on this post. See src/lib/aiRole.ts and /blog/how-i-use-ai.
    // Replaced a boolean that was true on every post and therefore said nothing.
    aiRole: z.enum(AI_ROLES).default('none'),
    draft: z.boolean().default(false),
    // A run of posts meant to be read in order. Posts that share the same
    // `series` string are linked as parts; `seriesOrder` is the part number.
    // Without it a part is numbered by its place in date order.
    series: z.string().min(1).optional(),
    seriesOrder: z.number().int().positive().optional(),
    // Pins the Bluesky post that announces this one, for scripts/refresh-bluesky.mjs,
    // when the automatic match by link picks the wrong post or none.
    bluesky: z.string().url().regex(/^https:\/\/bsky\.app\/profile\/[^/]+\/post\/[a-z0-9]+$/).optional(),
    // Post genre. Absent on ordinary posts. `tutorial` adds the header chip and
    // enables the "what you end up with" panel below.
    genre: z.enum(['tutorial']).optional(),
    // Tutorial finish line: one sentence saying what the reader will have, and
    // the command whose output proves it. Rendered after the post header.
    outcome: z
      .object({
        summary: z.string(),
        command: z.string(),
        // Where the command runs, shown in the session bar like a fence's host=.
        host: z.string().optional(),
      })
      .optional(),
  }).refine((data) => data.updated === undefined || data.updated >= data.date, {
    message: 'updated cannot be earlier than date',
    path: ['updated'],
  }).refine((data) => data.seriesOrder === undefined || data.series !== undefined, {
    message: 'seriesOrder needs a series',
    path: ['seriesOrder'],
  }),
});

const social = defineCollection({
  loader: file('./src/data/social.json'),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    draft: z.boolean().default(true),
    caption: z.string(),
    tags: z.array(z.string()).default([]),
    image: z.object({
      src: z.string().startsWith('/images/social/'),
      alt: z.string().min(1),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }).optional(),
    processNote: z.string().min(1),
  }),
});

export const collections = { posts, social };
