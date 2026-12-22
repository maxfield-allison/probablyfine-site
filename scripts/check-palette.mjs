// Exercise the command palette in a real browser against a built, local
// candidate (`astro preview`). Shared by probablyfine.dev and maxfieldallison.com.
//
//   CHROMIUM_PATH=/path/to/chrome SITE_ORIGIN=http://127.0.0.1:4321 node scripts/check-palette.mjs
//
// `astro preview` does not send the site's security headers, so this adds the
// Content-Security-Policy from public/_headers to every document it loads and
// fails on any violation or console error: the palette has to work under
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

const data = await (await fetch(origin + '/palette.json')).json();
const target = data.items.find((item) => item.k === 'Post' || item.k === 'Project');
assert.ok(target, 'palette.json lists no post or project');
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
  // Analytics, comments and other hosts are not part of the palette.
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

const palette = (page) => page.locator('dialog.palette');
const options = (page) => palette(page).locator('[role="option"]');
const selectedId = (page) => page.locator('#palette-input').getAttribute('aria-activedescendant');
// A soft navigation changes the URL before the new page is in place; wait for
// the router to finish before sending keys to it.
async function arrived(page, path) {
  await page.waitForURL('**' + path);
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-astro-transition'));
}
async function check(label, run) {
  await run();
  console.log('PASS ' + label);
}

try {
  const { context, page, problems } = await newPage();
  await page.goto(origin + '/', { waitUntil: 'networkidle' });

  await check('Every theme keeps one full panorama directly below navigation', async () => {
    const original = page.viewportSize();
    const picker = page.locator('select[data-theme-select]');
    const saved = await picker.inputValue();
    for (const [width, height] of [[390, 144], [1440, 202], [1920, 226]]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ['light', 'twilight', 'dark', 'oled', 'whimsical', 'auto']) {
        await picker.selectOption(theme, { force: true });
        const scene = page.locator('[data-fjord]:visible, .living-header:visible');
        assert.equal(await scene.count(), 1, theme);
        const box = await scene.boundingBox();
        const nav = await page.locator('header').first().boundingBox();
        assert.equal(Math.round(box.y), Math.round(nav.y + nav.height), theme);
        assert.equal(Math.round(box.height), height, theme);
        assert.equal(Math.round(box.width), width, theme);
        assert.ok((await page.locator('h1').first().boundingBox()).y >= box.y + box.height, theme);
      }
    }
    await page.setViewportSize(original);
    await picker.selectOption(saved, { force: true });
  });

  await check('The trigger is revealed, named, and shows its shortcut as text', async () => {
    const trigger = page.locator('[data-palette-open]').first();
    await trigger.waitFor({ state: 'visible' });
    assert.equal(await trigger.getAttribute('aria-label'), 'Jump to a page or action');
    assert.match(await trigger.locator('[data-palette-hint]').textContent(), /^(Ctrl|Cmd) K$/);
    assert.equal(await trigger.getAttribute('aria-haspopup'), 'dialog');
  });

  await check('Ctrl+K opens a modal combobox over a listbox, focus in the input', async () => {
    await page.evaluate(() => (window.canary = 'same-document'));
    await page.keyboard.press('Control+k');
    await palette(page).waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'palette-input');
    const input = page.locator('#palette-input');
    assert.equal(await input.getAttribute('role'), 'combobox');
    assert.equal(await input.getAttribute('aria-controls'), 'palette-list');
    assert.equal(await page.locator('#palette-list').getAttribute('role'), 'listbox');
    assert.ok((await options(page).count()) > 0, 'no rows with nothing typed');
    assert.equal(await page.evaluate(() => document.querySelector('dialog.palette').matches(':modal')), true);
  });

  await check('Typing ranks a title match first; Up and Down move the active row', async () => {
    await page.locator('#palette-input').fill(target.t);
    const first = options(page).first();
    assert.equal((await first.locator('.palette-title').textContent()).trim(), target.t);
    assert.equal(await first.getAttribute('aria-selected'), 'true');
    await page.locator('#palette-input').fill('');
    assert.equal(await selectedId(page), 'palette-option-0');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    assert.equal(await selectedId(page), 'palette-option-2');
    assert.equal(await options(page).nth(2).getAttribute('aria-selected'), 'true');
    assert.equal(await options(page).nth(0).getAttribute('aria-selected'), 'false');
    await page.keyboard.press('ArrowUp');
    assert.equal(await selectedId(page), 'palette-option-1');
  });

  await check('Enter follows the chosen row through the site router', async () => {
    await page.locator('#palette-input').fill(target.t);
    await page.keyboard.press('Enter');
    await arrived(page, target.u);
    assert.equal(await palette(page).count() === 0 || !(await palette(page).evaluate((d) => d.open)), true);
    // A post or project page is a soft navigation, so the document survives.
    assert.equal(await page.evaluate(() => window.canary), 'same-document');
    // Swapping in a fresh header must redraw even if the clock hasn't changed.
    const sky = page.locator('[data-fjord] [data-light]');
    assert.equal(await sky.count(), 1);
    assert.equal(await sky.getAttribute('data-light'), await page.locator('html').getAttribute('data-phase'));
  });

  await check('Escape closes it and focus returns to the element that had it', async () => {
    const link = page.locator('nav[aria-label="Primary"] a').first();
    await link.focus();
    await page.keyboard.press('Control+k');
    await palette(page).waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await palette(page).waitFor({ state: 'hidden' });
    await page.waitForFunction(
      () => document.activeElement === document.querySelector('nav[aria-label="Primary"] a'),
    );
  });

  await check('A queued close preserves focus moved to the theme selector', async () => {
    await page.keyboard.press('Control+k');
    await palette(page).waitFor({ state: 'visible' });
    const keptFocus = await page.evaluate(() => new Promise((resolve) => {
      const dialog = document.querySelector('dialog.palette');
      const select = document.querySelector('select[data-theme-select]');
      dialog.addEventListener('close', () => resolve(document.activeElement === select), { once: true });
      dialog.close();
      select.focus();
    }));
    assert.equal(keptFocus, true);
  });

  await check('The trigger button opens it with Enter, and Escape returns focus to the button', async () => {
    const trigger = page.locator('[data-palette-open]').first();
    await trigger.focus();
    await page.keyboard.press('Enter');
    await palette(page).waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await palette(page).waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.hasAttribute('data-palette-open'));
  });

  await check('"/" opens it outside a text field and types a slash inside one', async () => {
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('/');
    await palette(page).waitFor({ state: 'visible' });
    assert.equal(await page.locator('#palette-input').inputValue(), '', 'the opening slash was typed');
    await page.keyboard.press('/');
    assert.equal(await page.locator('#palette-input').inputValue(), '/');
    await page.keyboard.press('Escape');
    await palette(page).waitFor({ state: 'hidden' });
    // Opened from the page body, focus goes to the trigger once the dialog's
    // close event fires; wait for that before moving focus elsewhere.
    await page.waitForFunction(() => document.activeElement?.hasAttribute('data-palette-open'));
    await page.evaluate(() => {
      const field = document.createElement('input');
      field.id = 'palette-test-field';
      document.body.append(field);
      field.focus();
    });
    await page.keyboard.press('/');
    assert.equal(await page.locator('#palette-test-field').inputValue(), '/');
    assert.equal(await palette(page).evaluate((d) => d.open), false);
    await page.evaluate(() => document.getElementById('palette-test-field').remove());
  });

  await check('Focus stays inside while open', async () => {
    await page.keyboard.press('Control+k');
    await palette(page).waitFor({ state: 'visible' });
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => !!document.activeElement.closest('dialog.palette')), true);
    }
    await page.keyboard.press('Escape');
  });

  await check('A query with no match shows the empty state, and clicking a row follows it', async () => {
    // Start from the home page: following a row to the page already showing
    // would not be a navigation, and the router would answer late.
    await page.goto(origin + '/', { waitUntil: 'networkidle' });
    await page.keyboard.press('Control+k');
    await page.locator('#palette-input').fill('zzzqqqxx');
    if (data.search) {
      assert.equal(await options(page).count(), 1, 'only the search action should remain');
    } else {
      assert.equal(await options(page).count(), 0);
      await page.locator('.palette-empty').waitFor({ state: 'visible' });
      assert.match(await page.locator('.palette-empty').textContent(), /Nothing matches/);
    }
    await page.locator('#palette-input').fill(target.t);
    await options(page).first().click();
    await arrived(page, target.u);
  });

  await check('Switching theme uses the site selector and its own storage', async () => {
    await page.keyboard.press('Control+k');
    await page.locator('#palette-input').fill('switch theme to light');
    const row = options(page).first();
    assert.match(await row.textContent(), /Switch theme to Light/);
    await page.keyboard.press('Enter');
    await palette(page).waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), themeKey), 'light');
    assert.equal(await page.locator('select[data-theme-select]').first().inputValue(), 'light');
    await page.keyboard.press('Control+k');
    await page.locator('#palette-input').fill('oled');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'oled');
  });

  await check('The link to the other site is offered', async () => {
    await page.keyboard.press('Control+k');
    await page.locator('#palette-input').fill('go to');
    const row = options(page).first();
    assert.equal(await row.getAttribute('href'), data.other.url);
    await page.keyboard.press('Escape');
  });

  if (data.search) {
    await check('"Search the site" opens the search page with the query, kept out of the URL', async () => {
      await page.goto(origin + '/', { waitUntil: 'networkidle' });
      await page.keyboard.press('Control+k');
      await page.locator('#palette-input').fill('dns');
      const last = options(page).last();
      assert.match(await last.textContent(), /Search the site for .dns./);
      await last.click();
      await arrived(page, '/search');
      assert.equal(new URL(page.url()).search, '');
      assert.equal(new URL(page.url()).hash, '');
      await page.waitForFunction(() => document.getElementById('search-input')?.value === 'dns');
      await page.waitForFunction(() => document.querySelectorAll('.search-hit').length > 0);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('palette-query')), null);
    });
  }

  await check('No console errors, page errors or CSP violations', async () => {
    assert.deepEqual(problems, []);
  });
  await context.close();

  // Reduced motion: the panel does not animate.
  {
    const quiet = await newPage({ reducedMotion: 'reduce' });
    await quiet.page.goto(origin + '/', { waitUntil: 'networkidle' });
    await quiet.page.keyboard.press('Control+k');
    await palette(quiet.page).waitFor({ state: 'visible' });
    await check('Reduced motion: no entrance animation', async () => {
      const names = await quiet.page.evaluate(() => {
        const panel = document.querySelector('.palette-panel');
        return [getComputedStyle(panel).animationName, getComputedStyle(document.querySelector('dialog.palette'), '::backdrop').animationName];
      });
      assert.deepEqual(names, ['none', 'none']);
    });
    assert.deepEqual(quiet.problems, []);
    await quiet.context.close();
  }

  // Without script the trigger stays hidden, so nothing dead is shown.
  {
    const plain = await newPage({ javaScriptEnabled: false });
    await plain.page.goto(origin + '/', { waitUntil: 'load' });
    await check('Script off: the trigger is not shown', async () => {
      const trigger = plain.page.locator('[data-palette-open]').first();
      assert.equal(await trigger.isVisible(), false);
      assert.equal(await trigger.evaluate((node) => node.hidden), true);
    });
    await plain.context.close();
  }
} finally {
  await browser.close();
}
