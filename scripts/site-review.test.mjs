import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('./site-review.mjs', import.meta.url));
const post = 'src/content/posts/example.md';
const page = 'src/pages/colophon.astro';
const workflow = '.github/workflows/example.yml';
const record = '.github/site-review.json';
const lockfile = 'pnpm-lock.yaml';
const policy = 'security-policy.mjs';
const checkerPath = 'scripts/site-review.mjs';
const rulesPath = 'scripts/lib/site-review-rules.mjs';
const siteFile = 'src/lib/example.mjs';
const mdx = 'src/content/example.mdx';
const guarded = 'build, serving or routing file';
const guardedScript = 'guarded script or script input';
const network = 'outside or unresolved network call';
const script = '<script src="https://widgets.example.test/main.js"></script>';
const networkCall = 'await fetch("https://api.example.test/data");\n';
const buildWorkflow = 'name: Example\nrun: pnpm build\n'
  + 'run: node ' + checkerPath + '\nrun: node --test scripts/site-review.test.mjs\n';
const manifest = {
  name: 'example',
  scripts: { build: 'node scripts/build.mjs', postbuild: 'pnpm run index', index: 'node scripts/index.mjs' },
};
const template = (words) => "---\nimport Layout from '../layouts/Layout.astro';\n---\n"
  + '<Layout><p>' + words + '</p></Layout>\n';

const cases = [
  ['a post only', { [post]: 'New prose.' }, []],
  ['an image only', { 'public/images/example.png': Buffer.from('89504e470d0a1a0a', 'hex') }, []],
  ['wording in a page', { [page]: template('Revised wording.') }, []],
  ['a component edit', { 'src/components/Example.astro': '<p>New component</p>' }, []],
  ['a style edit', { 'public/js/example.css': '.example { color: red; }' }, []],
  ['a new page', { 'src/pages/example.astro': '<p>A new page</p>' }, []],
  ['a workflow edit', { [workflow]: 'name: Updated\n' }, [[workflow, guarded]]],
  ['a lockfile edit', { [lockfile]: 'lockfileVersion: 10\n' }, [[lockfile, guarded]]],
  ['a security policy edit', { [policy]: 'export default {};\n' }, [[policy, guarded]]],
  ['a Pages worker file', { 'public/_worker.js': 'export {};\n' }, [['public/_worker.js', guarded]]],
  ['a Pages worker directory entry', { 'public/_worker.js/index.js': 'export {};\n' },
    [['public/_worker.js/index.js', guarded]]],
  ['a renamed guarded file', { [workflow]: null, '.github/workflows/renamed.yml': buildWorkflow },
    [[workflow, guarded], ['.github/workflows/renamed.yml', guarded]]],
  ['a rename out of a guarded path', { [workflow]: null, 'docs/example.txt': buildWorkflow },
    [[workflow, guarded]]],
  ['a deleted guarded file', { [workflow]: null }, [[workflow, guarded]]],
  ['an unknown top-level file', { 'extra.js': 'export {};' }, [['extra.js', 'unknown path']]],
  ['a top-level text file', { 'extra.txt': 'Example.' }, []],
  ['a Markdown post containing a script tag', { [post]: 'New prose.\n\n' + script }, []],
  ['an ordinary outside link in a post', { [post]: '[Example](https://links.example.test/)' }, []],
  ['an edit to the check itself', { [checkerPath]: 'export {};\n' }, [[checkerPath, guardedScript]]],
  ['an edit to the check rules imported by the workflow script', { [rulesPath]: 'export const revised = true;\n' },
    [[rulesPath, guardedScript]]],
  ['a new MDX post', { 'src/content/posts/example.mdx': '# Example' }, []],
  ['a new SVG image', { 'public/images/example.svg': '<svg/>' }, []],
  ['a fenced MDX example with a shorter fence inside it', {
    [mdx]: '# Example\r\n\x60\x60\x60\x60js\r\n\x60\x60\x60\r\n' + networkCall
      + '\x60\x60\x60\x60\r\n',
  }, []],
  ['a fenced MDX example inside a bullet list item', {
    [mdx]: '# Example\n\n- \x60\x60\x60js\n  ' + networkCall + '  \x60\x60\x60\n',
  }, []],
  ['a fenced MDX example inside an ordered list item', {
    [mdx]: '# Example\n\n12) ~~~js\n    ' + networkCall + '    ~~~~\n',
  }, []],
  ['an unclosed MDX fence followed by code', {
    [mdx]: '# Example\n\n~~~text\nExample.\n\n'
      + '{await fetch("https://api.example.test/data")}\n',
  }, [[mdx, network]]],
  ['an unclosed HTML comment in MDX followed by code', {
    [mdx]: '# Example\n\n<!-- Example.\n\n{await fetch("https://api.example.test/data")}\n',
  }, [[mdx, network]]],
  ['an unclosed HTML comment in MDX followed by code and a closed HTML comment', {
    [mdx]: '# Example\n\n<!-- Example.\n\n{await fetch("https://api.example.test/data")}\n\n<!-- Note. -->\n',
  }, [[mdx, network]]],
  ['a closed HTML comment in MDX', {
    [mdx]: '# Example\n\n<!--\n' + networkCall + '-->\n',
  }, []],
  ['an MDX prose wildcard followed by code and an MDX comment', {
    [mdx]: 'See /blog/* pages for examples.\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n'
      + '{/* process.env.EXAMPLE */}\n',
  }, [[mdx, network]]],
  ['an MDX relative prose wildcard followed by code and an MDX comment', {
    [mdx]: 'See content/* pages for examples.\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n{/* Note. */}\n',
  }, [[mdx, network]]],
  ['a bare MDX prose comment marker followed by code and an MDX comment', {
    [mdx]: 'A comment begins with /* in JavaScript.\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n{ /* Note. */ }\n',
  }, [[mdx, network]]],
  ['a standalone MDX expression comment', {
    [mdx]: '# Example\n\n{/*\n' + networkCall + '*/}\n',
  }, []],
  ['MDX code after an expression comment containing line and block comment markers', {
    [mdx]: '{/* a // b /* process.env.EXAMPLE */} {await fetch("https://api.example.test/data")}\n',
  }, [[mdx, network]]],
  ['a bare MDX prose comment marker followed by code and an inline expression comment', {
    [mdx]: 'A comment begins with /* in JavaScript.\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n{value/* Note. */}\n',
  }, [[mdx, network]]],
  ['an inline MDX comment adjacent to an identifier', {
    [mdx]: '# Example\n\n{value/* { value: process.env.EXAMPLE } */}\n',
  }, []],
  ['added MDX code after an existing fenced sample', {
    [mdx]: '# Example\n  ~~~js\nprocess.env.EXAMPLE;\n  ~~~~\n\n'
      + '{await fetch("https://api.example.test/data")}\n',
  }, [[mdx, network]]],
  ['MDX prose globs followed by code and a comment', {
    [mdx]: 'Look in src/**/*.md or src/*.md for examples.\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n'
      + '{/* process.env.EXAMPLE */}\n',
  }, [[mdx, network]]],
  ['MDX prose globs with an environment read between them', {
    [mdx]: 'See src/*.md.\n\nexport const key = process.env.EXAMPLE;\n\nMore in lib/**/*.js.\n',
  }, [[mdx, 'process environment']]],
  ['an MDX fence indented by a tab under a list item', {
    [mdx]: '- Example\n\n\t~~~js\n\t' + networkCall + '\t~~~\n',
  }, []],
  ['an unclosed MDX list fence followed by code and a closed fence', {
    [mdx]: '- Example\n\n  ~~~js\n  example();\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n~~~js\nexample();\n~~~\n',
  }, [[mdx, network]]],
  ['an unclosed tab-indented MDX list fence followed by code and a closed fence', {
    [mdx]: '- Example\n\n\t~~~js\n\texample();\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n~~~js\nprocess.env.EXAMPLE;\n~~~\n',
  }, [[mdx, network]]],
  ['an unclosed MDX list fence after dedenting from a nested item', {
    [mdx]: '- Example\n  - Nested example\n\n  ~~~js\n  example();\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n~~~js\nprocess.env.EXAMPLE;\n~~~\n',
  }, [[mdx, network]]],
  ['an MDX fence inside nested list items', {
    [mdx]: '- Example\n  - Nested example\n    - ~~~js\n      ' + networkCall + '      ~~~\n',
  }, []],
  ['an MDX fence inside a quote', {
    [mdx]: '> ~~~js\n> ' + networkCall + '> ~~~\n',
  }, []],
  ['an MDX fence inside a quoted list item', {
    [mdx]: '- > ~~~js\n  > ' + networkCall + '  > ~~~\n',
  }, []],
  ['MDX code between fences inside a quoted list item', {
    [mdx]: '- > ~~~js\n  > ~~~\n  > {await fetch("https://api.example.test/data")}\n  > ~~~js\n  > ~~~\n',
  }, [[mdx, network]]],
  ['an MDX fence continuing an empty bullet on the next line', {
    [mdx]: '-\n  ~~~js\n  ' + networkCall + '  ~~~\n',
  }, []],
  ['MDX code after an unclosed list fence under an empty bullet', {
    [mdx]: '-\n  ~~~js\n  example();\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n~~~js\nprocess.env.EXAMPLE;\n~~~\n',
  }, [[mdx, network]]],
  ['MDX code after a setext heading and a closed fence', {
    [mdx]: 'Title\n-\n  ~~~js\nexample\n  ~~~\n'
      + '{await fetch("https://api.example.test/data")}\n~~~js\nx\n~~~\n',
  }, [[mdx, network]]],
  ['MDX code after an empty bullet, a blank line and a closed fence', {
    [mdx]: '-\n\n  ~~~js\nexample\n  ~~~\n'
      + '{await fetch("https://api.example.test/data")}\n~~~js\nx\n~~~\n',
  }, [[mdx, network]]],
  ['MDX code after a fence closed with four leading spaces', {
    [mdx]: '~~~js\nprocess.env.EXAMPLE;\n    ~~~\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n~~~js\nx\n~~~\n',
  }, [[mdx, network]]],
  ['an unclosed MDX quote fence followed by code and a second quote', {
    [mdx]: '> ~~~js\n> example();\n\n'
      + '{await fetch("https://api.example.test/data")}\n\n> ~~~js\n> process.env.EXAMPLE;\n> ~~~\n',
  }, [[mdx, network]]],
  ['an MDX comment containing a brace after a line break in an expression', {
    [mdx]: '{\n  /* { value: process.env.EXAMPLE } */\n}\n',
  }, []],
  ['an MDX module comment containing a brace', {
    [mdx]: 'export const value = 1; /* { value: process.env.EXAMPLE } */\n',
  }, []],
  ['a multiline MDX module comment containing a review term', {
    [mdx]: 'export const value = 1; /*\nprocess.env.EXAMPLE;\n*/\n',
  }, []],
  ['an MDX environment read between an exported regex and an expression comment', {
    [mdx]: 'export const special = /[/*]/;\nexport const key = process.env.KEY;\n{/* done */}\n',
  }, [[mdx, 'process environment']]],
  ['an MDX environment read between an exported regex and a module comment', {
    [mdx]: 'export const special = /[/*]/;\nexport const key = process.env.KEY;\n'
      + 'export const n = 1; /* done */\n',
  }, [[mdx, 'process environment']]],
  ['an MDX environment read between exported regexes containing comment delimiters', {
    [mdx]: 'export const a = /[/*]/;\nexport const key = process.env.KEY;\n'
      + 'export const b = /[*/]/;\n',
  }, [[mdx, 'process environment']]],
  ['an MDX prose double slash followed by an expression', {
    [mdx]: 'A line comment begins with // in JavaScript. {await fetch("https://api.example.test/data")}\n',
  }, [[mdx, network]]],
  ['an MDX protocol-relative URL followed by an expression', {
    [mdx]: '[Example](//links.example.test/process.env.IGNORED) {await fetch("https://api.example.test/data")}\n',
  }, [[mdx, network]]],
  ['an MDX module line comment containing a braced review term', {
    [mdx]: 'export const value = 1; // { value: process.env.EXAMPLE }\n',
  }, []],
  ['an MDX expression line comment containing a braced review term', {
    [mdx]: '{1 // { value: process.env.EXAMPLE }\n}\n',
  }, []],
  ['an MDX URL followed by an expression on the same line', {
    [mdx]: '[Example](https://links.example.test/) {await fetch("https://api.example.test/data")}\n',
  }, [[mdx, network]]],
  ['an MDX URL with a glob followed by an expression on the same line', {
    [mdx]: '[Example](https://links.example.test/src/*.md) {await fetch("https://api.example.test/data")}\n',
  }, [[mdx, network]]],
  ['an MDX URL containing a review term in its path', {
    [mdx]: 'See https://example.test/process.env.EXAMPLE for details.\n',
  }, []],
  ['an unclosed block comment marker in MDX prose followed by code', {
    [mdx]: 'A comment begins with /* in JavaScript.\n\n'
      + '{await fetch("https://api.example.test/data")}\n',
  }, [[mdx, network]]],
  ['a local edit to page code', { [page]: template('{Astro.url.pathname}') }, []],
  ['a source file with a new outside network call', { [siteFile]: 'export {};\n' + networkCall },
    [[siteFile, network]]],
  ['a new network call through a variable', { [siteFile]: 'await fetch(endpoint);\n' },
    [[siteFile, network]]],
  ['a new network call using a relative path and variable origin', {
    [siteFile]: 'await fetch(new URL("/data", origin));\n',
  }, [[siteFile, network]]],
  ['a new network call through a template expression', {
    [siteFile]: 'await fetch(\x60/data/\x24{item}\x60);\n',
  }, [[siteFile, network]]],
  ['a network call already present on an unchanged line', {
    'src/lib/existing.mjs': networkCall + 'export const revised = true;\n',
  }, []],
  ['a source file with a new relative network call', { [siteFile]: 'await fetch("/data", options);\n' }, []],
  ['a browser beacon with a relative address', { [siteFile]: 'navigator.sendBeacon("/metrics", data);\n' }, []],
  ['a source file with a new literal same-site call', {
    [siteFile]: 'await fetch("https://probablyfine.dev/data");\n',
  }, []],
  ['a source file with a new call to the same site on www', {
    [siteFile]: 'await fetch("https://www.probablyfine.dev/data");\n',
  }, []],
  ['a source file with a new call to the sister site', {
    [siteFile]: 'await fetch("https://maxfieldallison.com/data");\n',
  }, [[siteFile, network]]],
  ['a source file that launches a process using an existing import', {
    'src/lib/process.mjs': 'import { spawn } from "node:child_process";\nspawn("example");\n',
  }, [['src/lib/process.mjs', 'process launch']]],
  ['a new read of the process environment', { [siteFile]: 'const value = process.env.EXAMPLE;\n' },
    [[siteFile, 'process environment']]],
  ['a bracket read of the process environment', { [siteFile]: 'const value = process["env"].EXAMPLE;\n' },
    [[siteFile, 'process environment']]],
  ['an optional bracket read of the process environment', { [siteFile]: "const value = process?.['env'].EXAMPLE;\n" },
    [[siteFile, 'process environment']]],
  ['a new read of the build environment', { [siteFile]: 'const value = import.meta.env.EXAMPLE;\n' },
    [[siteFile, 'process environment']]],
  ['ordinary process properties and module metadata', {
    [siteFile]: 'const value = [process["version"], import.meta.url];\n',
  }, []],
  ['an environment read in a JavaScript private field', {
    [siteFile]: 'class Example {\n  #setting = process.env.EXAMPLE;\n}\n',
  }, [[siteFile, 'process environment']]],
  ['a new eval call', { [siteFile]: 'export const value = eval(expression);\n' }, [[siteFile, 'dynamic code']]],
  ['a new Function constructor', { [siteFile]: 'export const value = new Function(expression);\n' },
    [[siteFile, 'dynamic code']]],
  ['ordinary regular expression method calls', { [siteFile]: '/example/.exec(input);\nRegExp . exec(input);\n' }, []],
  ['a page with a plain-text address before code on the same line', {
    'src/pages/example.astro': '<p>See https://links.example.test/ now</p>{await fetch("https://api.example.test/data")}\n',
  }, [['src/pages/example.astro', network]]],
  ['a script with an environment read after a regex containing a comment opener', {
    [siteFile]: 'const marks = /[/*]/;\nexport const key = process.env.EXAMPLE;\nconst count = 1; /* done */\n',
  }, [[siteFile, 'process environment']]],
  ['a script comment containing an address and review terms', {
    [siteFile]: 'export {}; // See https://links.example.test/ and eval(expression)\n',
  }, []],
  ['a new file with review terms only in comments', {
    'src/lib/commented.mjs': 'export {}; // process.env.EXAMPLE and eval(expression)\n'
      + '/* Example code:\nconst value = require("node:dns/promises");\nnew Function(expression);\n*/\n',
  }, []],
  ['an added line inside a comment that starts before the diff', {
    'src/lib/comment.mjs': '/* Example code:\nimport dns from "node:dns/promises";\n'
      + 'process.env.EXAMPLE;\n*/\nexport {};\n',
  }, []],
  ['a standalone script contacting an outside service', { 'scripts/refresh.mjs': networkCall },
    [['scripts/refresh.mjs', guardedScript]]],
  ['the named hand-run local checks', {
    'scripts/arcade/smoke.mjs': 'export {};\n',
    'scripts/check-palette.mjs': 'export {};\n',
    'scripts/check-terminal.mjs': 'export {};\n',
    'scripts/null-article-smoke.mjs': 'export {};\n',
    'scripts/responsive-smoke.mjs': 'export {};\n',
  }, []],
  ['manual shared sync documentation and manifest', {
    'scripts/shared/README.md': 'Example shared sync notes.\n',
    'scripts/shared/manifest.json': '{}\n',
  }, []],
  ['an unlisted script with a local preview origin', {
    'scripts/check-preview.mjs': 'await fetch("http://127.0.0.1:8080");\n',
  }, [['scripts/check-preview.mjs', guardedScript]]],
  ['a test run by a workflow test command', { 'scripts/site-review.test.mjs': 'export {};\n' }, []],
  ['a package dependency change', { 'package.json': JSON.stringify({ ...manifest, dependencies: { example: '1.0.0' } }) },
    [['package.json', 'package configuration']]],
  ['a hand-run package script and its local file', {
    'package.json': JSON.stringify({ ...manifest, scripts: { ...manifest.scripts, manual: 'node scripts/check-palette.mjs' } }),
    'scripts/check-palette.mjs': 'export {};\n',
  }, [['package.json', 'package configuration']]],
  ['a file the previous workflow ran', { [workflow]: 'name: Updated\n', [checkerPath]: null },
    [[workflow, guarded], [checkerPath, guardedScript]]],
  ['a server template read by the build', {
    'scripts/shared/nginx.conf.template': 'server {}',
  }, [['scripts/shared/nginx.conf.template', guardedScript]]],
];

for (const [name, changes, expected] of cases) {
  test(name, (t) => {
    const repo = fixture(t);
    const head = repo.commit(changes);
    const result = repo.check(repo.base, head);
    assert.equal(result.status, 0);
    assert.equal(result.stdout, summary(false, expected));
  });
}

test('reports system module imports in several common forms', (t) => {
  const repo = fixture(t);
  const imports = [
    'import { spawn as launch } from "child_process";',
    'import * as socket from "node:net";',
    'import "http";',
    'import {\n  request as requestExample,\n} from "node:https";',
    'const transport = require("http2");',
    'const lookup = await import("node:dns/promises");',
    'const secureTransport = require("node:tls");',
    'import proc from "node:process";\nconst value = proc.env.EXAMPLE;',
    'import { env as settings } from "process";\nconst value = settings.EXAMPLE;',
    'const { env: settings } = require("node:process");\nconst value = settings.EXAMPLE;',
    'const proc = await import("process");\nconst value = proc.env.EXAMPLE;',
    'import { runInNewContext as run } from "node:vm";',
    'const vm = require("vm");',
  ];
  const changes = Object.fromEntries(imports.map((statement, index) =>
    ['src/lib/import-' + String(index).padStart(2, '0') + '.mjs', statement + '\n']));
  const result = repo.check(repo.base, repo.commit(changes));
  assert.equal(result.status, 0);
  assert.equal(result.stdout, summary(false, Object.keys(changes).map((path) => [path, 'system module import'])));
});

test('uses the target record and reports an edit to that record', (t) => {
  const repo = fixture(t);
  const head = repo.commit({ [record]: JSON.stringify({ commit: repo.base, date: '2026-01-02' }) });
  const result = repo.check(repo.base, head);
  assert.equal(result.stdout, summary(false, [[record, guarded]]));
});

test('reports findings when the target has the empty review template', (t) => {
  const repo = fixture(t);
  const target = repo.commit({ [record]: '{"commit":null,"date":null}\n' });
  const head = repo.commit({ [policy]: 'export default {};\n' });
  const result = repo.check(target, head);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, summary(false, [[policy, guarded]]));
});

test('passes a guarded path restored to its reviewed state', (t) => {
  const repo = fixture(t);
  const target = repo.commit({
    [lockfile]: 'lockfileVersion: 10\n',
    [record]: JSON.stringify({ commit: repo.base, date: '2026-01-02' }),
  });
  const head = repo.commit({ [lockfile]: 'lockfileVersion: 9\n' });
  const result = repo.check(target, head, 'true');
  assert.equal(result.status, 0);
  assert.equal(result.stdout, summary(true, []));
});

test('does not carry forward an invalid review record', (t) => {
  const repo = fixture(t);
  const target = repo.commit({
    [record]: JSON.stringify({ commit: 'f'.repeat(40), date: '2026-01-02' }),
  });
  const result = repo.check(target, repo.commit({ [lockfile]: 'lockfileVersion: 10\n' }));
  assert.equal(result.stdout, summary(false, [[lockfile, guarded]]));
});

test('ignores unrelated changes already on the target branch', (t) => {
  const repo = fixture(t);
  const target = repo.commit({ [lockfile]: 'lockfileVersion: 10\n' });
  const head = repo.commit({ [post]: 'New prose.' });
  const result = repo.check(target, head, 'true');
  assert.equal(result.status, 0);
  assert.equal(result.stdout, summary(false, []));
});

test('compares a diverged pull request with its merge base', (t) => {
  const repo = fixture(t);
  const candidate = repo.commit({ [post]: 'New prose.' });
  const target = repo.commit({ [workflow]: 'name: Updated\n' });
  const sibling = repo.git(['commit-tree', target + '^{tree}', '-p', repo.base, '-m', 'Target']);
  const result = repo.check(sibling, candidate, 'true');
  assert.equal(result.status, 0);
  assert.equal(result.stdout, summary(false, []));
});

test('uses the merge target and merged file when the event base is stale', (t) => {
  const repo = fixture(t);
  const fork = repo.commit({ [lockfile]: 'Unreviewed fork state\n' });
  const mergeTree = repo.git(['rev-parse', fork + '^{tree}']);
  const target = repo.commit({
    [record]: JSON.stringify({ commit: repo.base, date: '2026-01-02' }),
  });
  const approvedTree = repo.git(['rev-parse', repo.base + '^{tree}']);
  const head = repo.git(['commit-tree', approvedTree, '-p', fork, '-m', 'Restore the reviewed file']);
  const merged = repo.git(['commit-tree', mergeTree, '-p', target, '-p', head, '-m', 'Merge pull request']);
  const event = join(repo.cwd, 'event.json');
  writeFileSync(event, JSON.stringify({ pull_request: { base: { sha: repo.base }, head: { sha: head } } }));
  const result = repo.check(undefined, undefined, 'true', { GITHUB_EVENT_PATH: event, GITHUB_SHA: merged });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, summary(true, [[lockfile, guarded]]));
});

for (const [enforce, expectedStatus] of [['false', 0], ['true', 1]]) {
  test('uses the PR merge commit and writes the same summary in mode ' + enforce, (t) => {
    const repo = fixture(t);
    const head = repo.commit({ [policy]: 'export default {};\n' });
    const merged = repo.git(['commit-tree', head + '^{tree}', '-p', repo.base, '-p', head, '-m', 'Merge pull request']);
    const jobSummary = join(repo.cwd, 'summary.md');
    const result = repo.check(undefined, undefined, enforce, {
      GITHUB_SHA: merged, GITHUB_STEP_SUMMARY: jobSummary,
    });
    assert.equal(result.status, expectedStatus);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, '');
    assert.equal(readFileSync(jobSummary, 'utf8'), summary(false, [[policy, guarded]]));
  });
}

for (const [enforce, expectedStatus] of [['false', 0], ['true', 2]]) {
  test('summarizes a Git error without diagnostics in mode ' + enforce, (t) => {
    const repo = fixture(t);
    const jobSummary = join(repo.cwd, 'summary.md');
    const result = repo.check(undefined, undefined, enforce, {
      GITHUB_SHA: '0'.repeat(40), GITHUB_STEP_SUMMARY: jobSummary,
    });
    assert.equal(result.status, expectedStatus);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, '');
    assert.equal(readFileSync(jobSummary, 'utf8'), 'Site review check could not complete.\n');
  });
}

test('writes the fixed notice to stdout if the summary is unavailable in report mode', (t) => {
  const repo = fixture(t);
  const result = repo.check(repo.base, repo.base, 'false', { GITHUB_STEP_SUMMARY: repo.cwd });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'Site review check could not complete.\n');
  assert.equal(result.stderr, '');
});

test('escapes changed filenames in the public summary', (t) => {
  const repo = fixture(t);
  const result = repo.check(repo.base, repo.commit({ 'draft<old>\nname.js': 'Example' }));
  assert.equal(result.stdout, summary(false, [['draft&lt;old&gt;\\u{a}name.js', 'unknown path']]));
});

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'site-review-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git(['init', '-q']);
  git(['config', 'user.name', 'Fixture']);
  git(['config', 'user.email', 'fixture@example.test']);

  function commit(changes) {
    const paths = Object.keys(changes);
    for (const [path, contents] of Object.entries(changes)) {
      const file = join(cwd, path);
      if (contents === null) {
        rmSync(file);
      } else {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, contents);
      }
    }
    git(['add', '--', ...paths]);
    git(['commit', '-q', '-m', 'Fixture', '--', ...paths]);
    return git(['rev-parse', 'HEAD']);
  }

  const base = commit({
    [post]: 'Initial prose.',
    [page]: template('Initial wording.'),
    [workflow]: buildWorkflow,
    [lockfile]: 'lockfileVersion: 9\n',
    [checkerPath]: "import './lib/site-review-rules.mjs';\n",
    [rulesPath]: 'export {};\n',
    [siteFile]: 'export {};\n',
    [mdx]: '# Example\n  ~~~js\n  ~~~~\n',
    'src/lib/existing.mjs': networkCall,
    'src/lib/process.mjs': 'import { spawn } from "node:child_process";\n',
    'src/lib/comment.mjs': '/* Example code:\n*/\nexport {};\n',
    'package.json': JSON.stringify(manifest),
    'scripts/build.mjs': "import './shared/headers.mjs';\n",
    'scripts/shared/headers.mjs': "const template = join(HERE, 'nginx.conf.template');\n",
  });

  function check(target, head, enforce = 'false', env = {}) {
    const args = target ? [target, head] : [];
    return spawnSync(process.execPath, [checker, ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_SHA: '', GITHUB_STEP_SUMMARY: '', SITE_REVIEW_ENFORCE: enforce, ...env },
    });
  }
  return { cwd, git, commit, base, check };
}

function summary(reviewed, missing) {
  const status = reviewed ? '' : 'No valid review record found.\n\n';
  if (!missing.length) return status + 'No changed files require site review.\n';
  return status + '### Site review missing\n\n' + missing
    .map(([path, reason]) => '- <code>' + path + '</code> (' + reason + ')\n').join('');
}
