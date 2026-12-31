import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { classify } from './lib/site-review-rules.mjs';

const RECORD = '.github/site-review.json';
const SHA = /^[0-9a-f]{40}$/;
const EMPTY_SHA = '0'.repeat(40);
const MISSING = 'Site review missing';
const CHECK_ERROR = 'Site review check could not complete.\n';

const MDX_QUOTE = /^ {0,3}> ?/;
const MDX_LIST = /^ {0,3}(?:[-+*]|\d{1,9}[.)])( {1,4}(?=\S)| (?= {4})|(?= *\r?$))/;
const MDX_HEADING = /^(?:#{1,6}(?: |$)|(?:-+|=+)$)/;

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
      // Write the failure notice to the log if the summary destination is unavailable.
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
  const blob = git(['cat-file', 'blob', current]);
  const source = withoutComments(path.endsWith('.mdx') ? withoutMdxFences(blob) : blob, path);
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

function withoutMdxFences(source) {
  const lines = source.split('\n');
  const containers = [];
  let paragraphDepth = -1;
  let fence;
  for (let index = 0; index < lines.length; index += 1) {
    const line = expandMdxTabs(lines[index]);
    const contentEnd = line.trimEnd().length;
    const { depth, offset } = continueMdxContainers(line, contentEnd, containers);
    const precedingParagraphDepth = paragraphDepth;
    paragraphDepth = -1;
    if (fence && depth === containers.length) {
      if (fence.closing.test(line.slice(offset))) {
        for (let row = fence.start; row <= index; row += 1) lines[row] = blank(lines[row]);
        fence = undefined;
      }
      continue;
    }

    // A container ended before the fence closed. Keep its content visible.
    fence = undefined;
    containers.length = depth;
    if (contentEnd === 0) continue;
    const body = openMdxContainers(line.slice(offset), containers, precedingParagraphDepth, lines[index + 1]);
    // MDX disables indented code, so a fence may have any indentation.
    const opening = /^ *(\x60{3,}|~{3,})([^\r\n]*)/.exec(body);
    if (!opening) {
      const content = body.trim();
      if (content && !MDX_HEADING.test(content)) paragraphDepth = containers.length;
      continue;
    }
    const [, marker, info] = opening;
    if (marker[0] === '\x60' && info.includes('\x60')) continue;

    const closing = new RegExp('^ *' + marker[0] + '{' + marker.length + ',} *\\r?$');
    fence = { start: index, closing };
  }
  return lines.join('\n');
}

function continueMdxContainers(line, contentEnd, containers) {
  let offset = 0;
  let depth = 0;
  for (const container of containers) {
    if (container === '>') {
      const quote = MDX_QUOTE.exec(line.slice(offset));
      if (!quote) break;
      offset += quote[0].length;
    } else if (line.startsWith(container, offset)) {
      offset += container.length;
    } else if (offset < contentEnd) {
      break;
    }
    depth += 1;
  }
  return { depth, offset };
}

function openMdxContainers(body, containers, precedingParagraphDepth, nextLine) {
  while (body) {
    const quote = MDX_QUOTE.exec(body);
    if (quote) {
      containers.push('>');
      body = body.slice(quote[0].length);
      continue;
    }
    const item = MDX_LIST.exec(body);
    if (!item) break;
    if (!item[1]) {
      // Bare markers cannot interrupt paragraphs or start an item with a blank line.
      if (precedingParagraphDepth === containers.length) break;
      const next = expandMdxTabs(nextLine ?? '').trimEnd();
      if (continueMdxContainers(next, next.length, containers).offset === next.length) break;
    }
    // An empty list marker still requires a space of padding on following lines.
    const indent = item[0].length + (item[1] ? 0 : 1);
    containers.push(' '.repeat(indent));
    body = body.slice(indent);
  }
  return body;
}

function expandMdxTabs(line) {
  let extra = 0;
  return line.replace(/\t/g, (_, offset) => {
    const width = 4 - (offset + extra) % 4;
    extra += width - 1;
    return ' '.repeat(width);
  });
}

function withoutComments(source, path) {
  // Keep line positions and honor comments that start outside the diff hunk.
  const quoted = /"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|\x60(?:\\[\s\S]|[^\x60\\])*\x60/;
  const isMdx = path.endsWith('.mdx');
  // Preserve regex literals whose character class contains a comment delimiter.
  const regexClass = /\/\[(?:\\[^\r\n]|[^\\[\]\r\n])*\]\//;
  const blockComment = isMdx ? /\/\*/ : /\/\*[\s\S]*?\*\//;
  const htmlComment = isMdx ? /<!--(?:(?!<!--)[\s\S])*?-->/ : /<!--[\s\S]*?(?:-->|$)/;
  const lineComment = isMdx ? /\/\// : /\/\/[^\r\n]*/;
  const url = /\b(?:https?|wss?):\/\/[^\s<>{}\[\]()"'\x60]+/;
  const hashComment = /\.(?:py|sh)$/.test(path) ? '|#[^\\r\\n]*' : '';
  // Match an address before a line comment, so its slashes do not hide the rest of the line.
  const pattern = new RegExp([
    '(' + quoted.source + '|' + regexClass.source + ')',
    blockComment.source, htmlComment.source, url.source, lineComment.source + hashComment,
  ].join('|'), 'g');
  if (isMdx) return withoutMdxComments(source, pattern);
  return source.replace(pattern, (token, literal) => literal ?? blank(token));
}

function withoutMdxComments(source, pattern) {
  const commentEnd = mdxCommentEnd(source);
  const parts = [];
  let start = 0;
  let match;
  while ((match = pattern.exec(source))) {
    const [token, literal] = match;
    if (literal) continue;
    if (token === '/*' || token === '//') {
      const end = commentEnd(match.index, token);
      if (end === null) continue;
      pattern.lastIndex = end;
    }
    parts.push(source.slice(start, match.index), blank(source.slice(match.index, pattern.lastIndex)));
    start = pattern.lastIndex;
  }
  parts.push(source.slice(start));
  return parts.join('');
}

function mdxCommentEnd(source) {
  const declaration = /^[ \t]*(?:export[ \t]*(?:[{*]|(?:async|class|const|default|function|let|var)\b)|import[ \t]*(?:[{*"']|[\w$]+[ \t]+from\b))/;
  // Cache the next delimiters so repeated ambiguous markers cannot rescan a suffix.
  const braces = source.matchAll(/[{}]/g);
  let nextBrace = braces.next().value;
  let lastBrace;
  let open = -1;
  let close = -1;
  let nextBlock = -1;
  let lineStart;
  let lineEnd = -1;
  let previousLineStart;
  let firstText;
  let moduleLine;

  return (start, token) => {
    const body = start + 2;
    if (open < body) open = mdxDelimiter(source, '{', body);
    if (lineEnd < start) {
      lineStart = source.lastIndexOf('\n', start) + 1;
      lineEnd = mdxDelimiter(source, '\n', start);
      previousLineStart = lineStart > 1 ? source.lastIndexOf('\n', lineStart - 2) + 1 : 0;
      const line = source.slice(lineStart, lineEnd);
      firstText = lineStart + /^[ \t]*/.exec(line)[0].length;
      moduleLine = declaration.test(line);
    }
    while (nextBrace && nextBrace.index < start) {
      lastBrace = nextBrace;
      nextBrace = braces.next().value;
    }

    if (token === '//') {
      // Prose and protocol-relative links can precede an MDX expression.
      // Keep the whole comment masked in code or on a standalone comment line.
      const standalone = start === firstText && /^[ \t]/.test(source[body] ?? '');
      if (moduleLine || lastBrace?.[0] === '{' || standalone) return lineEnd;
      return Math.min(open, lineEnd);
    }

    if (close < body) close = mdxDelimiter(source, '*/', body);
    if (close === source.length) return null;
    if (lastBrace?.[0] === '{') {
      let before = start - 1;
      while (source[before] === ' ' || source[before] === '\t') before -= 1;
      if (before === lastBrace.index) return close + 2;
      if (start === firstText && lastBrace.index >= previousLineStart
        && /^[ \t]*\r?\n[ \t]*$/.test(source.slice(lastBrace.index + 1, start))) return close + 2;
    }
    // Keep later comment openers visible and ambiguous module comments
    // from crossing an opening brace on a later line.
    const sameLine = close < lineEnd;
    if (nextBlock < body) nextBlock = mdxDelimiter(source, '/*', body);
    if (nextBlock < close) return null;
    const noOpeningBrace = close < open;
    if (moduleLine && (sameLine || noOpeningBrace)) return close + 2;
    if (lastBrace?.[0] === '{' && lastBrace.index >= lineStart) return close + 2;
    if (sameLine && noOpeningBrace && !/[\w./*-]/.test(source[start - 1] ?? '')) return close + 2;
    return null;
  };
}

function mdxDelimiter(source, delimiter, start) {
  const index = source.indexOf(delimiter, start);
  return index < 0 ? source.length : index;
}

function blank(source) {
  return source.replace(/[^\r\n]/g, ' ');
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
