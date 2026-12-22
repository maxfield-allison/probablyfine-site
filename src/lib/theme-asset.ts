import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// These scripts must keep their loading order, so they are served directly
// from public/. Give each version its own URL in long-lived browser caches.
export function themeAsset(path: string): string {
  const bytes = readFileSync(join(process.cwd(), 'public', path));
  const version = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  return `${path}?v=${version}`;
}
