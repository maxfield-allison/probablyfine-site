import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { classify } from './lib/site-review-rules.mjs';

const RECORD = '.github/site-review.json';
const SHA = /^[0-9a-f]{40}$/;
const EMPTY_SHA = '0'.repeat(40);
const MISSING = 'Site review missing';
const CHECK_ERROR = 'Site review check could not complete.\n';

run();

function run() {
  const enforce = process.env.SITE_REVIEW_ENFORCE ?? 'false';
  try {
    if (enforce !== 'false' && enforce !== 'true') throw new Error('Invalid mode');

    const [target, head, merged = head] = readRevisions();
    const base = git(['merge-base', target, head]).trim();
    const reviewed = readReview(target);
    const changed = readChanges(base, head);
    const unreviewed = reviewed
      ? new Set(fields(git(['diff', '--name-only', '-z', '--no-renames', reviewed, merged, '--'])))
      : null;
    const pending = changed.filter(({ path }) => !unreviewed || unreviewed.has(path) || path === RECORD);
    const missing = pending.flatMap(({ path, ...entry }) => {
      const reason = classify(path, entry, addedLines);
      return reason ? [{ path, reason }] : [];
    }).sort((a, b) => a.path.localeCompare(b.path, 'en'));

    writeSummary(reviewed, missing);
    if (enforce === 'true' && missing.length) process.exitCode = 1;
  } catch {
    // Git diagnostics can contain contributor-supplied data.
    try {
      writeOutput(CHECK_ERROR);
    } catch {
      // Preserve the report in the log if the summary destination is unavailable.
      process.stdout.write(CHECK_ERROR);
    }
    if (enforce !== 'false') process.exitCode = 2;
  }
}

function readRevisions() {
  const args = process.argv.slice(2);
  if (args.length > 0) {
    if (args.length !== 2 || !args.every((arg) => SHA.test(arg))) throw new Error('Expected full commit IDs');
    return args;
  }

  // The pull request merge can use a newer target than the event payload.
  const merged = process.env.GITHUB_SHA ?? '';
  if (!SHA.test(merged)) throw new Error('Expected the pull request merge commit');
  const [commit, ...parents] = git(['rev-list', '--parents', '-1', merged]).trim().split(' ');
  if (commit !== merged || parents.length !== 2 || !parents.every((parent) => SHA.test(parent))) {
    throw new Error('Expected the pull request merge commit');
  }
  return [...parents, merged];
}

function readReview(target) {
  const entry = git(['ls-tree', target, '--', RECORD]);
  const match = /^100644 blob ([0-9a-f]{40})\t/.exec(entry);
  if (!match) return null;

  const value = git(['cat-file', 'blob', match[1]]);
  let record;
  try {
    record = JSON.parse(value);
  } catch {
    return null;
  }
  if (!record || typeof record !== 'object' || Object.keys(record).length !== 2
    || typeof record.commit !== 'string' || !SHA.test(record.commit)
    || !isDate(record.date)) return null;

  // A candidate cannot grant its own approval by editing the record or
  // supplying a commit that has never been on the target branch.
  if (!isAncestor(record.commit, target)) return null;
  return record.commit;
}

function isDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  return new Date(date).toJSON()?.slice(0, 10) === date;
}

function isAncestor(commit, target) {
  const type = git(['cat-file', '-t', commit], { absentStatus: 128 })?.trim();
  if (type !== 'commit') return false;
  return git(['merge-base', '--is-ancestor', commit, target], { absentStatus: 1 }) !== null;
}

function readChanges(base, head) {
  const diff = fields(git([
    'diff', '--raw', '--no-abbrev', '-z', '--find-renames', '--no-ext-diff', '--no-textconv', base, head, '--',
  ]));
  const changes = [];
  for (let index = 0; index < diff.length;) {
    const [, , oldHash, newHash, status] = diff[index++].split(' ');
    const old = oldHash !== EMPTY_SHA ? oldHash : null;
    const current = newHash !== EMPTY_SHA ? newHash : null;
    const path = diff[index++];
    if (status.startsWith('R')) {
      const destination = diff[index++];
      changes.push({ path, old, current: null });
      changes.push({ path: destination, old: null, current, renamed: { path, old } });
    } else {
      changes.push({ path, old, current });
    }
  }
  return changes;
}

function addedLines(old, current, path) {
  if (old === current) return '';
  const source = withoutComments(git(['cat-file', 'blob', current]), path);
  if (!old) return source;

  const diff = git(['diff', '--unified=0', '--no-ext-diff', '--no-textconv', old, current, '--']);
  const lines = source.split('\n');
  const added = [];
  let position = -1;
  for (const line of diff.split('\n')) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      position = Number(hunk[1]) - 1;
      added.push(';');
    } else if (position >= 0 && line.startsWith('+')) {
      added.push(lines[position++]);
    } else if (position >= 0 && line.startsWith(' ')) {
      position += 1;
    }
  }
  return added.join('\n');
}

function withoutComments(source, path) {
  // Keep line positions and honor comments that start outside the diff hunk.
  const quotedOrComment = /"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|\x60(?:\\[\s\S]|[^\x60\\])*\x60|\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|<!--[\s\S]*?(?:-->|$)/g;
  const tokens = /\.(?:py|sh)$/.test(path) ? new RegExp(quotedOrComment.source + '|#[^\\r\\n]*', 'g') : quotedOrComment;
  return source.replace(tokens, (token) => /^["'\x60]/.test(token)
    ? token : token.replace(/[^\r\n]/g, ' '));
}

function fields(text) {
  return text ? text.slice(0, -1).split('\0') : [];
}

function git(args, { absentStatus } = {}) {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (absentStatus && result.status === absentStatus) return null;
  if (result.error || result.status !== 0) throw new Error('Could not read Git history');
  return result.stdout;
}

function writeSummary(reviewed, missing) {
  const lines = [];
  if (!reviewed) lines.push('No valid review record found.', '');
  if (missing.length) {
    lines.push('### ' + MISSING, '');
    for (const { path, reason } of missing) lines.push('- <code>' + escapePath(path) + '</code> (' + reason + ')');
  } else {
    lines.push('No changed files require site review.');
  }
  writeOutput(lines.join('\n') + '\n');
}

function writeOutput(summary) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  else process.stdout.write(summary);
}

function escapePath(path) {
  return path.replace(/[^\p{L}\p{N} ._/-]/gu, (character) => {
    const codePoint = character.codePointAt(0).toString(16);
    if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(character)) return '\\u{' + codePoint + '}';
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[character] ?? '&#x' + codePoint + ';';
  });
}
