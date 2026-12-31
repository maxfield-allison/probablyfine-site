import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const workflows = new URL('../../.github/workflows/', import.meta.url);
const workflow = readFileSync(new URL('deploy.yml', workflows), 'utf8');
const executableYaml = workflow.replace(/^\s*#.*$/gm, '');
// These checks use the shared workflow's block layout and need no YAML dependency.
const jobs = executableYaml.split(/^jobs:\s*$/m)[1].split(/^  (?=\S)/m).slice(1);
const token = /\$\{\{[^}]*\bsecrets\b[^}]*\bCLOUDFLARE_API_TOKEN\b[^}]*\}\}/g;
const publish = jobs.find((job) => job.match(token)) ?? '';

test('only the Pages publish step receives the Cloudflare token', () => {
  assert.match(publish, /^pages-publish:/);
  assert.equal(executableYaml.match(token)?.length, 1);
  assert.match(publish, /\n      - name: Publish to Cloudflare Pages\n        env:\n          CLOUDFLARE_API_TOKEN: /);
});

test('the publisher runs only the locked install, static verification, and deploy, in that order', () => {
  const actions = [...publish.matchAll(/^ {6}(?:- | {2})uses: ([\w/-]+)@/gm)].map((match) => match[1]);
  assert.deepEqual(actions, ['actions/checkout', 'actions/setup-node', 'actions/download-artifact']);
  assert.doesNotMatch(publish, /^ *(?:- )?shell *:/m);
  const commands = [...publish.matchAll(/^ {6}(?:- | {2})run:[ \t]*(.*)$/gm)].map((match) => match[1]);
  assert.deepEqual(commands, [
    'npm ci --ignore-scripts --no-audit --no-fund',
    'bash ./verify-static.sh "$RUNNER_TEMP/pages-dist"',
    './node_modules/.bin/wrangler pages deploy "$RUNNER_TEMP/pages-dist" --project-name="$PAGES_PROJECT" --branch=main --commit-dirty=true',
  ]);
  assert.deepEqual(publish.match(/^ *working-directory:.*$/gm), [
    '        working-directory: scripts/pages-publish',
  ]);
});

test('the shared workflows use the GitHub repository name for their deployment and mirror targets', () => {
  const mirror = readFileSync(new URL('sync-to-gitlab.yml', workflows), 'utf8');
  assert.match(publish, /^          PAGES_PROJECT: \$\{\{ github\.event\.repository\.name \}\}$/m);
  const image = 'ghcr\\.io/[a-z0-9-]+/\\$\\{\\{ github\\.event\\.repository\\.name \\}\\}';
  assert.match(workflow, new RegExp(`^            ${image}:latest\\n            ${image}:\\$\\{\\{ github\\.sha \\}\\}$`, 'm'));
  assert.match(mirror, /^          GITLAB_PROJECT_PATH: probablyfine\/\$\{\{ github\.event\.repository\.name \}\}$/m);
  assert.match(mirror, /^          url="https:\/\/\$\{GITLAB_HOST\}\/\$\{GITLAB_PROJECT_PATH\}\.git"$/m);
});

test('the publisher verifies the artifact from runner temp with package caching disabled', () => {
  const steps = publish.split(/^ {6}- /m).slice(1);
  const download = steps.findIndex((step) => /uses: actions\/download-artifact@/.test(step));
  const verify = steps.findIndex((step) => step.startsWith('name: Verify static Pages assets\n'));
  assert.ok(download >= 0 && download < verify, 'download must precede static verification');
  assert.match(steps[download], /^          path: \$\{\{ runner\.temp \}\}\/pages-dist$/m);
  assert.deepEqual(publish.match(/^ *\b(?:cache|package-manager-cache) *:.*$/gm), [
    '          package-manager-cache: false',
  ]);
});

test('the container image checkout does not persist Git credentials', () => {
  const image = jobs.find((job) => job.startsWith('image:')) ?? '';
  assert.match(image, /^      - uses: actions\/checkout@[^\n]+\n        with:\n          persist-credentials: false$/m);
});

test('every workflow action uses a full commit SHA with a version comment', () => {
  const files = readdirSync(workflows).filter((name) => /\.ya?ml$/.test(name));
  assert.ok(files.length, 'missing workflows');
  for (const file of files) {
    const yaml = readFileSync(new URL(file, workflows), 'utf8');
    for (const [action] of yaml.matchAll(/^ *(?:- +)?uses *:.*$/gm)) {
      assert.match(action.trim(), /^(?:- )?uses: [\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, file);
    }
  }
});

test('the publisher manifest pins the same Wrangler version as the lock file', () => {
  const publisher = new URL('../pages-publish/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('package.json', publisher), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('package-lock.json', publisher), 'utf8'));
  const version = manifest.dependencies.wrangler;
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(lock.packages[''].dependencies.wrangler, version);
  assert.equal(lock.packages['node_modules/wrangler'].version, version);
  assert.match(lock.packages['node_modules/wrangler'].integrity, /^sha512-/);
});

test('Dependabot updates the publisher from outside .github, where it cannot open npm pull requests', () => {
  const dependabot = readFileSync(new URL('../../.github/dependabot.yml', import.meta.url), 'utf8');
  const npm = [...dependabot.matchAll(/^  - package-ecosystem: npm\n    directory: "(.*)"$/gm)].map((match) => match[1]);
  assert.ok(npm.includes('/scripts/pages-publish'));
  assert.deepEqual(npm.filter((directory) => directory.startsWith('/.github')), []);
});
