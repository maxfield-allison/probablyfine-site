import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { argoApplications, cephRawTiB, talosNodes } from '../data/facts';
import { focus } from '../data/now';
import { listed } from '../lib/posts';

// The data /js/terminal.js reads, built at build time into one small
// same-origin file: the sections `ls` lists, every post (newest first, with
// its date), the /now items, and the lab figures `uptime` quotes with the date
// each was last checked. Nothing here is fetched live.

const SECTIONS = [
  { name: 'blog', path: '/blog' },
  { name: 'social', path: '/social' },
  { name: 'software', path: '/software' },
  { name: 'labs', path: '/labs' },
  { name: 'now', path: '/now' },
  { name: 'arcade', path: '/arcade' },
  { name: 'pets', path: '/pets' },
  { name: 'ai', path: '/ai' },
  { name: 'search', path: '/search' },
];

export const GET: APIRoute = async () => {
  const posts = (await getCollection('posts', listed)).sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime(),
  );
  const body = {
    sections: SECTIONS,
    posts: posts.map((post) => ({
      slug: post.id,
      title: post.data.title,
      date: post.data.date.toISOString().slice(0, 10),
    })),
    now: focus.map(({ label, heading }) => ({ label, heading })),
    facts: {
      nodes: { value: talosNodes.value, verified: talosNodes.verified },
      apps: { value: argoApplications.value, verified: argoApplications.verified },
      tib: { value: cephRawTiB.value, verified: cephRawTiB.verified },
    },
  };
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
