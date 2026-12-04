// Publish the approved page cards alongside the generated post cards.
import { cp } from 'node:fs/promises';

const source = new URL('../src/assets/og-cards/', import.meta.url);
const target = new URL('../public/og/', import.meta.url);

await cp(source, target, { recursive: true });
