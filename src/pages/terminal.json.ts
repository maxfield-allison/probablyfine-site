import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { argoApplications, cephRawTiB, proxmoxNodes, talosNodes } from '../data/facts';
import { focus } from '../data/now';
import { listed } from '../lib/posts';

// The data /js/terminal.js reads, built at build time into one small
// same-origin file: the sections `ls` lists, every post (newest first, with
// its date), the /now items, and the lab figures `uptime` quotes with the date
// each was last checked, and the stylised rack `rack` draws. Nothing here is
// fetched live.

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

// The rack, top to bottom, as the units `rack` draws. Compute units come from the
// published Proxmox inventory, so they cannot drift from the Labs page; the rest
// repeat what Labs and "A tour of the rack" already say about the core switch
// and storage. Roles and specs only: no hostnames, addresses or serials, and
// the order is for the picture, not the real positions. The OPNsense HA pair are
// virtual machines, not rack units, and the site data does not say which nodes
// host them, so they are a note under the drawing rather than two units in it.
const BLANK = { kind: 'blank' };
const unit = (name: string, role: string, specs: string[]) => ({ kind: 'unit', name, role, specs });
const compute = (index: number) => {
  const n = proxmoxNodes.value[index];
  return unit(n.name, n.role, [
    `${n.cpu}, ${n.cores}c/${n.threads}t`,
    `${n.ramGB} GB${n.ecc ? ' ECC' : ''}`,
    n.gpu,
  ]);
};
const RACK = [
  BLANK,
  unit('Core switch', '10GbE core', ['Brocade ICX6610', 'jumbo frames']),
  BLANK,
  compute(2),
  compute(3),
  compute(4),
  compute(1),
  compute(5),
  compute(0),
  unit('Storage', 'Ceph across the nodes', ['HDD bulk, NVMe fast pool', 'Optane metadata', 'Proxmox Backup Server']),
  BLANK,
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
    rack: RACK,
    rackNote: 'firewall: OPNsense HA pair, as VMs',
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
