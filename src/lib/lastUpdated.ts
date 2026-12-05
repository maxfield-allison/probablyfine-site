// When a post's source file last changed, read from git at build time.
//
// The content layer only knows the date the author wrote in the frontmatter. The
// repository knows when the file was last touched, so a post that was fixed or
// extended after it went out can say so. Everything here is best effort: the
// build must produce the same pages whether or not history is available, so every
// failure returns null and the post simply shows no "Updated" line.
import { execFileSync } from 'node:child_process';

export const HISTORY_BASE = 'https://github.com/maxfield-allison/probablyfine-site/commits/main/';

const DAY_MS = 24 * 60 * 60 * 1000;

function git(args: string[], cwd: string): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 10_000,
    }).trim();
  } catch {
    // No git binary, not a checkout, or git refused the directory (as in a
    // container build whose context carries no .git). All mean "no history".
    return null;
  }
}

/**
 * The committer date of the last commit that touched `path`, or null when the
 * history cannot answer. A shallow clone is treated as unable to answer: its
 * oldest commit is a stand-in for everything before it, so every file would
 * appear to have been changed on that day.
 */
export function lastCommitDate(path: string, cwd: string = process.cwd()): Date | null {
  if (git(['rev-parse', '--is-shallow-repository'], cwd) !== 'false') return null;
  const iso = git(['log', '-1', '--format=%cI', '--', path], cwd);
  if (!iso) return null;
  const when = new Date(iso);
  return Number.isNaN(when.getTime()) ? null : when;
}

/**
 * The date to show as "Updated", or null when the post should not claim one:
 * no history, or the last change is less than a calendar day (UTC) after the
 * publish date.
 */
export function updatedDate(published: Date, lastCommit: Date | null): Date | null {
  if (!lastCommit) return null;
  const publishedDay = Math.floor(published.getTime() / DAY_MS);
  const updatedDay = Math.floor(lastCommit.getTime() / DAY_MS);
  return updatedDay - publishedDay >= 1 ? lastCommit : null;
}

/** The public commit history of one source file. */
export function historyUrl(path: string): string {
  return HISTORY_BASE + path.split('/').map(encodeURIComponent).join('/');
}
