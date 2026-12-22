// Exercise the hidden terminal in a real browser against a built, local
// candidate (`astro preview`). Only probablyfine.dev has the terminal.
//
//   CHROMIUM_PATH=/path/to/chrome SITE_ORIGIN=http://127.0.0.1:4321 node scripts/check-terminal.mjs
//
// `astro preview` does not send the site's security headers, so this adds the
// Content-Security-Policy from public/_headers to every document it loads and
// fails on any violation or console error: the terminal has to work under
// script-src 'self' and connect-src 'self'. upgrade-insecure-requests is left
// out because the candidate is served over plain http.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { name } = JSON.parse(
  await readFile(new URL('../package.json', import.meta.url), 'utf8'),
);
const portfolio = name === 'personal-site';
const { chromium } = await import(portfolio ? 'playwright-core' : 'playwright');
const origin =
  process.env.SITE_ORIGIN || `http://127.0.0.1:${portfolio ? 8798 : 8797}`;
const browserPath = process.env.CHROMIUM_PATH;
if (!browserPath)
  throw Error('Set CHROMIUM_PATH to an installed Chromium executable.');

const headers = await readFile(new URL('../public/_headers', import.meta.url), 'utf8');
const csp = headers
  .match(/^\s+Content-Security-Policy: (.+)$/m)?.[1]
  .split(';')
  .map((part) => part.trim())
  .filter((part) => part && part !== 'upgrade-insecure-requests')
  .join('; ');
assert.ok(csp?.includes("script-src 'self'"), 'no CSP found in public/_headers');

const data = await (await fetch(origin + '/terminal.json')).json();
assert.ok(data.posts.length > 0, 'terminal.json lists no posts');
const latest = data.posts.slice(0, 10);
const themeKey = 'arcology-theme';

const browser = await chromium.launch({
  executablePath: browserPath,
  args: ['--no-sandbox'],
});

async function newPage(options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    ...options,
  });
  // Analytics, comments and other hosts are not part of the terminal.
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname.startsWith('/pf-insights')) {
      return route.fulfill({
        status: 200,
        contentType: route.request().resourceType() === 'script' ? 'application/javascript' : 'text/plain',
        body: '',
      });
    }
    if (route.request().resourceType() === 'document') {
      const response = await route.fetch();
      return route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': csp },
      });
    }
    return route.continue();
  });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push('page error: ' + error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push('console error: ' + message.text());
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error('CSP violation: ' + event.violatedDirective + ' ' + event.blockedURI);
    });
  });
  return { context, page, problems };
}

const term = (page) => page.locator('dialog.terminal');
const typed = (page) => page.locator('#terminal-input');
const text = (page) => page.locator('.terminal-log').innerText();
async function run(page, command) {
  await typed(page).fill(command);
  await page.keyboard.press('Enter');
}
// A soft navigation changes the URL before the new page is in place; wait for
// the router to finish before sending keys to it.
async function arrived(page, path) {
  await page.waitForURL('**' + path);
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-astro-transition'));
}
async function check(label, runCheck) {
  await runCheck();
  console.log('PASS ' + label);
}

try {
  const { context, page, problems } = await newPage();
  await page.goto(origin + '/', { waitUntil: 'networkidle' });

  await check('Backtick opens a modal dialog with a polite log and one input', async () => {
    await page.evaluate(() => (window.canary = 'same-document'));
    await page.keyboard.press('`');
    await term(page).waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'terminal-input');
    assert.equal(await page.evaluate(() => document.querySelector('dialog.terminal').matches(':modal')), true);
    assert.equal(await page.locator('.terminal-log').getAttribute('aria-live'), 'polite');
    assert.equal(await term(page).locator('input').count(), 1);
    assert.match(await page.locator('.terminal-prompt').textContent(), /^visitor@probablyfine:~\$$/);
  });

  await check('help lists the commands', async () => {
    await run(page, 'help');
    const out = await text(page);
    for (const word of ['ls', 'open', 'rack', 'theme', 'uptime', 'whoami', 'history', 'clear', 'exit']) {
      assert.ok(out.includes(word), 'help does not mention ' + word);
    }
  });

  await check('ls lists the sections; ls posts lists the latest ten with dates', async () => {
    await run(page, 'ls');
    assert.ok((await text(page)).includes('blog'));
    await page.evaluate(() => document.querySelector('.terminal-log').replaceChildren());
    await run(page, 'ls posts');
    const rows = page.locator('.terminal-post');
    await rows.first().waitFor();
    assert.equal(await rows.count(), latest.length);
    assert.match(await rows.first().innerText(), new RegExp(latest[0].date));
    assert.equal(await rows.first().locator('a').getAttribute('href'), '/blog/' + latest[0].slug);
  });

  await check('cat now, uptime, whoami and an unknown command answer', async () => {
    await run(page, 'cat now');
    await page.locator('.terminal-now').first().waitFor();
    await run(page, 'uptime');
    await page.getByText('Argo apps').waitFor();
    assert.match(await text(page), /\d+ Talos nodes \(\d{4}-\d\d-\d\d\)/);
    await run(page, 'whoami');
    await run(page, 'frobnicate');
    assert.ok((await text(page)).includes('command not found: frobnicate — try help'));
  });

  await check('Up recalls history; history lists it; Tab completes', async () => {
    await page.keyboard.press('ArrowUp');
    assert.equal(await typed(page).inputValue(), 'frobnicate');
    await page.keyboard.press('ArrowDown');
    assert.equal(await typed(page).inputValue(), '');
    await run(page, 'history');
    assert.match(await text(page), /\s1\s+help/);
    await typed(page).fill('his');
    await page.keyboard.press('Tab');
    assert.equal(await typed(page).inputValue(), 'history ');
    await typed(page).fill('open ' + latest[0].slug.slice(0, 6));
    await page.keyboard.press('Tab');
    assert.ok((await typed(page).inputValue()).startsWith('open ' + latest[0].slug.slice(0, 6)));
    await typed(page).fill('');
  });

  await check('rack draws an aligned front view from the data, with dated figures and no identifiers', async () => {
    const units = data.rack.filter((unit) => unit.kind === 'unit');
    assert.equal(units.filter((unit) => /^Node \d\d$/.test(unit.name)).length, 6, 'the rack lists six compute nodes');
    assert.ok(units.some((unit) => /switch/i.test(unit.name)), 'the rack lists a core switch');
    assert.equal(units.filter((unit) => /firewall|opnsense/i.test(unit.name)).length, 0, 'the firewalls are VMs, so no rack unit is one');
    assert.equal(data.rackNote, 'firewall: OPNsense HA pair, as VMs', 'the rack data carries the firewall note');
    assert.ok(units.some((unit) => unit.name === 'Storage'), 'the rack lists storage');
    assert.ok(data.rack.some((unit) => unit.kind === 'blank'), 'the rack has blanking panels');
    await page.evaluate(() => document.querySelector('.terminal-log').replaceChildren());
    await run(page, 'rack');
    const drawing = page.locator('.terminal-log .terminal-pre');
    await drawing.waitFor();
    const rows = (await drawing.textContent()).split('\n');
    assert.ok(rows[0].startsWith('┌') && rows.at(-1).startsWith('└'), 'the drawing is a closed box');
    assert.equal(new Set(rows.map((row) => [...row].length)).size, 1, 'every row of the drawing is the same width');
    for (const unit of units) {
      assert.ok(rows.some((row) => row.includes(unit.name)), 'the drawing lacks ' + unit.name);
      for (const spec of unit.specs) {
        assert.ok(rows.join(' ').replace(/\s*│\s*/g, ' ').includes(spec.split(' ')[0]), 'the drawing lacks the spec ' + spec);
      }
    }
    assert.equal(rows.filter((row) => row.includes('blanking panel')).length, data.rack.filter((unit) => unit.kind === 'blank').length);
    assert.equal(await drawing.getAttribute('role'), 'img');
    assert.match(await drawing.getAttribute('aria-label'), /^Front view of the rack, top to bottom: /);
    const out = await text(page);
    assert.ok(out.includes(data.rackNote), 'the rack output lacks the firewall note');
    assert.match(out, /\d+ Talos nodes \(\d{4}-\d\d-\d\d\) · \d+ Argo apps \(\d{4}-\d\d-\d\d\) · \d+ TiB of Ceph, raw \(\d{4}-\d\d-\d\d\)/);
    assert.doesNotMatch(out, /\b(?:\d{1,3}\.){3}\d{1,3}\b|\bpve-\d|\.local\.|vmid/i, 'the rack output names a host, address or VMID');
    assert.equal(await page.locator('.terminal-log .terminal-pre a, .terminal-log .terminal-pre *').count(), 0, 'rack output is plain text');
    await page.evaluate(() => document.querySelector('.terminal-log').replaceChildren());
  });

  await check('theme lists names and switches the site theme through its selector', async () => {
    await run(page, 'theme');
    assert.ok((await text(page)).includes('Light'));
    await run(page, 'theme light');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), themeKey), 'light');
    await run(page, 'theme dark');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  });

  await check('clear empties the log', async () => {
    await run(page, 'clear');
    assert.equal((await page.locator('.terminal-log > *').count()), 0);
  });

  await check('Esc closes the dialog and focus returns to the page control that had it', async () => {
    await page.keyboard.press('Escape');
    await term(page).waitFor({ state: 'hidden' });
    await page.evaluate(() => document.querySelector('main').focus());
    await page.keyboard.press('`');
    await term(page).waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await term(page).waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content');
  });

  await check('exit closes the dialog and returns focus to the palette trigger', async () => {
    const trigger = page.locator('[data-palette-open]').first();
    await trigger.focus();
    await page.keyboard.press('`');
    await term(page).waitFor({ state: 'visible' });
    await run(page, 'exit');
    await term(page).waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement.hasAttribute('data-palette-open')), true);
  });

  await check('A queued close keeps focus on a control focused after the terminal closed', async () => {
    await page.locator('main').focus();
    await page.keyboard.press('`');
    await term(page).waitFor({ state: 'visible' });
    const keptFocus = await page.evaluate(() => new Promise((resolve) => {
      const dialog = document.querySelector('dialog.terminal');
      const trigger = document.querySelector('[data-palette-open]');
      dialog.addEventListener('close', () => resolve(document.activeElement === trigger), { once: true });
      dialog.close();
      trigger.focus();
    }));
    assert.equal(keptFocus, true);
  });

  await check('Backtick typed in a text field does not open the terminal', async () => {
    await page.keyboard.press('Control+k');
    await page.locator('dialog.palette').waitFor({ state: 'visible' });
    await page.keyboard.type('`');
    assert.equal(await term(page).isVisible(), false);
    assert.equal(await page.locator('#palette-input').inputValue(), '`');
  });

  await check('The palette offers Open terminal, and it opens', async () => {
    await page.locator('#palette-input').fill('terminal');
    const row = page.locator('dialog.palette [role="option"]').first();
    assert.equal((await row.locator('.palette-title').textContent()).trim(), 'Open terminal');
    await page.keyboard.press('Enter');
    await term(page).waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'terminal-input');
    assert.equal(await page.locator('dialog.palette').isVisible(), false);
  });

  await check('open 1 navigates through the router to the newest post', async () => {
    await run(page, 'open 1');
    await arrived(page, '/blog/' + latest[0].slug);
    assert.equal(await page.evaluate(() => window.canary), 'same-document');
    assert.equal(await term(page).isVisible(), false);
  });

  await check('open <section> navigates, and an unknown target is reported', async () => {
    await page.keyboard.press('`');
    await term(page).waitFor({ state: 'visible' });
    await run(page, 'open nowhere');
    assert.ok((await text(page)).includes('open: nowhere: not found'));
    await run(page, 'open now');
    await arrived(page, '/now');
  });

  assert.deepEqual(problems, [], 'console, page or CSP errors:\n' + problems.join('\n'));
  await context.close();

  // Phone width: the dialog fits and the input is on screen.
  {
    const phone = await newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await phone.page.goto(origin + '/', { waitUntil: 'networkidle' });
    await phone.page.evaluate(() => window.pfTerminal.open());
    await run(phone.page, 'rack');
    await phone.page.locator('.terminal-rack').waitFor();
    await check('Phone: the terminal fits the screen', async () => {
      const box = await phone.page.locator('.terminal-panel').boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844);
      assert.equal(await phone.page.evaluate(() => document.documentElement.scrollWidth <= 390), true);
      // The rack drawing is the widest thing the terminal prints: all of it on screen, no sideways scroll.
      assert.equal(await phone.page.evaluate(() => {
        const log = document.querySelector('.terminal-log');
        return log.scrollWidth <= log.clientWidth;
      }), true, 'the rack drawing overflows the log at phone width');
    });
    assert.deepEqual(phone.problems, []);
    await phone.context.close();
  }

  // Reduced motion: no entrance animation.
  {
    const quiet = await newPage({ reducedMotion: 'reduce' });
    await quiet.page.goto(origin + '/', { waitUntil: 'networkidle' });
    await quiet.page.keyboard.press('`');
    await quiet.page.locator('dialog.terminal').waitFor({ state: 'visible' });
    await check('Reduced motion: no entrance animation', async () => {
      const names = await quiet.page.evaluate(() => [
        getComputedStyle(document.querySelector('.terminal-panel')).animationName,
        getComputedStyle(document.querySelector('dialog.terminal'), '::backdrop').animationName,
      ]);
      assert.deepEqual(names, ['none', 'none']);
    });
    assert.deepEqual(quiet.problems, []);
    await quiet.context.close();
  }

  // Without script nothing is rendered.
  {
    const plain = await newPage({ javaScriptEnabled: false });
    await plain.page.goto(origin + '/', { waitUntil: 'load' });
    await check('Script off: no terminal in the page', async () => {
      assert.equal(await plain.page.locator('dialog.terminal').count(), 0);
    });
    await plain.context.close();
  }
} finally {
  await browser.close();
}
