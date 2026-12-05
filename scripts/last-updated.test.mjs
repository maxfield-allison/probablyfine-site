// Run with: node --test scripts/last-updated.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { historyUrl, lastCommitDate, updatedDate } from '../src/lib/lastUpdated.ts';

const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' };
const run = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'ignore', env: gitEnv });

function commit(cwd, file, text, isoDate) {
  writeFileSync(join(cwd, file), text);
  run(cwd, 'add', file);
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-m', text],
    { cwd, stdio: 'ignore', env: { ...gitEnv, GIT_COMMITTER_DATE: isoDate, GIT_AUTHOR_DATE: isoDate } },
  );
}

function repoWithThreeCommits() {
  const dir = mkdtempSync(join(tmpdir(), 'last-updated-'));
  run(dir, 'init', '-q');
  mkdirSync(join(dir, 'posts'));
  commit(dir, 'posts/a.md', 'first', '2026-08-01T12:00:00Z');
  commit(dir, 'posts/b.md', 'other', '2026-09-01T12:00:00Z');
  commit(dir, 'posts/a.md', 'second', '2026-09-20T12:00:00Z');
  return dir;
}

test('returns the date of the last commit that touched the file', () => {
  const dir = repoWithThreeCommits();
  assert.equal(lastCommitDate('posts/a.md', dir)?.toISOString(), '2026-09-20T12:00:00.000Z');
  assert.equal(lastCommitDate('posts/b.md', dir)?.toISOString(), '2026-09-01T12:00:00.000Z');
});

test('returns null for a file git has never seen', () => {
  const dir = repoWithThreeCommits();
  writeFileSync(join(dir, 'posts/new.md'), 'untracked');
  assert.equal(lastCommitDate('posts/new.md', dir), null);
});

test('returns null in a shallow clone, where every file would look edited on the boundary commit', () => {
  const origin = repoWithThreeCommits();
  const clone = mkdtempSync(join(tmpdir(), 'last-updated-shallow-'));
  run(clone, 'clone', '-q', '--depth', '1', `file://${origin}`, '.');
  assert.equal(lastCommitDate('posts/b.md', clone), null);
});

test('returns null outside a git checkout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'last-updated-none-'));
  assert.equal(lastCommitDate('posts/a.md', dir), null);
});

test('shows no update when the last change is on the publish day', () => {
  assert.equal(updatedDate(new Date('2026-09-01'), new Date('2026-09-01T23:59:00Z')), null);
});

test('shows the update from one calendar day after publication', () => {
  const when = new Date('2026-09-02T00:01:00Z');
  assert.equal(updatedDate(new Date('2026-09-01'), when), when);
});

test('shows no update without history', () => {
  assert.equal(updatedDate(new Date('2026-09-01'), null), null);
});

test('links to the public history of the file, encoding each path segment', () => {
  assert.equal(
    historyUrl('src/content/posts/a b.md'),
    'https://github.com/maxfield-allison/probablyfine-site/commits/main/src/content/posts/a%20b.md',
  );
});
