import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The two browser scripts are plain IIFEs, so each test runs the real file in a
// fresh context with a small fake page. The fakes record what the scripts do;
// the assertions read what a visitor would see.
const bootSource = readFileSync(new URL('../public/js/theme-boot.js', import.meta.url), 'utf8');
const siteSource = readFileSync(new URL('../public/js/theme-site.js', import.meta.url), 'utf8');

function makeStorage(seed = {}, blocked = false) {
  const values = new Map(Object.entries(seed));
  const deny = () => { if (blocked) throw new Error('storage blocked'); };
  return {
    values,
    getItem: (key) => { deny(); return values.has(key) ? values.get(key) : null; },
    setItem: (key, value) => { deny(); values.set(key, String(value)); },
    removeItem: (key) => { deny(); values.delete(key); },
  };
}

function makeClassList() {
  const names = new Set();
  return {
    names,
    add: (name) => names.add(name),
    remove: (name) => names.delete(name),
    contains: (name) => names.has(name),
    toggle(name, force) {
      const on = force === undefined ? !names.has(name) : Boolean(force);
      if (on) names.add(name); else names.delete(name);
      return on;
    },
  };
}

function makeElement() {
  const attributes = new Map();
  const handlers = new Map();
  return {
    attributes,
    classList: makeClassList(),
    style: {},
    getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
    setAttribute: (name, value) => attributes.set(name, String(value)),
    removeAttribute: (name) => attributes.delete(name),
    hasAttribute: (name) => attributes.has(name),
    addEventListener: (type, fn) => handlers.set(type, [...(handlers.get(type) ?? []), fn]),
    handlerCount: (type) => (handlers.get(type) ?? []).length,
    click() { for (const fn of handlers.get('click') ?? []) fn({}); },
  };
}

function makeEnvironment({ storage, reduced = false, readyState = 'complete' }) {
  const listeners = new Map();
  const root = makeElement();
  const document = {
    readyState,
    documentElement: root,
    page: null,
    addEventListener: (type, fn) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    querySelector(selector) {
      if (selector === 'select[data-theme-select]') return this.page.select ?? null;
      if (selector === '[data-arcology-motion]') return this.page.button ?? null;
      return null;
    },
    querySelectorAll(selector) {
      return selector === 'comentario-comments' ? this.page.widgets ?? [] : [];
    },
  };
  const context = {
    document,
    localStorage: storage,
    window: null,
    MutationObserver: class { observe() {} disconnect() {} },
  };
  context.window = {
    matchMedia: () => ({ matches: reduced }),
    ArcologyTime: null,
  };
  vm.createContext(context);
  return {
    context,
    document,
    root,
    run: (source) => vm.runInContext(source, context),
    fire(type) { for (const fn of listeners.get(type) ?? []) fn({}); },
  };
}

function makeSelect() {
  const select = makeElement();
  const text = { textContent: '' };
  select.label = { title: '', querySelector: () => text };
  select.options = [{ textContent: 'Auto' }];
  select.selectedIndex = 0;
  select.closest = () => select.label;
  select.replaceWith = (other) => { other.label = select.label; select.replacedBy = other; };
  return select;
}

function makePage({ widgets = [] } = {}) {
  const button = makeElement();
  button.setAttribute('aria-pressed', 'false');
  return { select: makeSelect(), button, widgets };
}

// A stand-in for the vendored module: it records its calls and behaves like it
// does where the site depends on it (the toggle reads storage, flips
// data-motion and aria-pressed on click).
function installModule(env, storage, { failPicker = false } = {}) {
  const calls = { mountPicker: [], mountMotionToggle: 0, apply: 0 };
  let scheme = 'dark';
  env.context.window.ArcologyTime = {
    MOTION_KEY: 'arcology-motion',
    mountPicker(select) {
      if (failPicker) throw new Error('picker failed');
      calls.mountPicker.push(select);
    },
    mountMotionToggle(button) {
      const paused = storage.getItem('arcology-motion') === 'paused';
      if (paused) env.root.setAttribute('data-motion', 'paused'); else env.root.removeAttribute('data-motion');
      button.setAttribute('aria-pressed', String(paused));
      calls.mountMotionToggle += 1;
      button.addEventListener('click', () => {
        const next = button.getAttribute('aria-pressed') !== 'true';
        button.setAttribute('aria-pressed', String(next));
        if (next) env.root.setAttribute('data-motion', 'paused'); else env.root.removeAttribute('data-motion');
        if (next) storage.setItem('arcology-motion', 'paused'); else storage.removeItem('arcology-motion');
      });
    },
    apply(root) { calls.apply += 1; root.style.colorScheme = scheme; },
  };
  return { calls, setScheme: (next) => { scheme = next; } };
}

function swapTo(env, page) {
  // Astro replaces the <html> attributes: the theme classes and attributes go.
  env.root.classList.names.clear();
  env.root.attributes.clear();
  env.root.style.colorScheme = '';
  env.document.page = page;
  env.fire('astro:after-swap');
}

// ---- theme-boot.js ---------------------------------------------------------

function boot(seed, options = {}) {
  const storage = makeStorage(seed, options.blocked);
  const env = makeEnvironment({ storage, reduced: options.reduced });
  env.run(bootSource);
  return { storage, env };
}

test('boot carries an old whimsical choice to Twilight and keeps no copy of the old value', () => {
  const { storage } = boot({ 'pf-theme': 'whimsical' });

  assert.deepEqual([...storage.values.entries()], [['arcology-theme', 'twilight']]);
});

test('boot drops an old value it does not recognise and keeps no copy', () => {
  const { storage } = boot({ 'pf-theme': 'neon' });

  assert.equal(storage.values.size, 0);
});

test('boot leaves a choice already made under the new key alone', () => {
  const { storage } = boot({ 'pf-theme': 'light', 'arcology-theme': 'oled' });

  assert.deepEqual([...storage.values.entries()], [['arcology-theme', 'oled']]);
});

test('boot does not reveal the theme controls itself', () => {
  const { env } = boot({});

  assert.equal(env.root.classList.contains('theme-ready'), false);
});

test('boot enables entrance animation only when motion is welcome', () => {
  assert.equal(boot({}).env.root.classList.contains('motion-ready'), true);
  assert.equal(boot({ 'arcology-motion': 'paused' }).env.root.classList.contains('motion-ready'), false);
  assert.equal(boot({}, { reduced: true }).env.root.classList.contains('motion-ready'), false);
});

test('boot runs on Auto without error when storage is blocked', () => {
  const { env } = boot({}, { blocked: true });

  assert.equal(env.root.classList.contains('motion-ready'), true);
});

// ---- theme-site.js ---------------------------------------------------------

function site({ seed = {}, readyState = 'complete', failPicker = false, reduced = false } = {}) {
  const storage = makeStorage(seed);
  const env = makeEnvironment({ storage, readyState, reduced });
  const module = installModule(env, storage, { failPicker });
  env.document.page = makePage();
  env.root.classList.add('motion-ready');
  env.run(siteSource);
  return { storage, env, module, firstPage: env.document.page };
}

test('controls stay hidden until the page mounts them', () => {
  const { env } = site({ readyState: 'loading' });

  assert.equal(env.root.classList.contains('theme-ready'), false);
  env.fire('DOMContentLoaded');
  assert.equal(env.root.classList.contains('theme-ready'), true);
});

test('controls appear with the saved Pause state and handlers already in place', () => {
  const { env, firstPage } = site({ seed: { 'arcology-motion': 'paused' } });

  assert.equal(env.root.classList.contains('theme-ready'), true);
  assert.equal(firstPage.button.getAttribute('aria-pressed'), 'true');
  assert.equal(firstPage.button.handlerCount('click'), 2);
  assert.equal(firstPage.select.handlerCount('change'), 1);
});

test('controls stay hidden when mounting the picker fails', () => {
  const { env } = site({ readyState: 'loading', failPicker: true });

  assert.throws(() => env.fire('DOMContentLoaded'), /picker failed/);
  assert.equal(env.root.classList.contains('theme-ready'), false);
  // Astro's own page-load follows; the failed mount is retried, not skipped.
  assert.throws(() => env.fire('astro:page-load'), /picker failed/);
  assert.equal(env.root.classList.contains('theme-ready'), false);
});

test('controls come back with the new page after a router swap, before page-load', () => {
  const { env } = site({ seed: { 'arcology-motion': 'paused' } });
  const next = makePage();

  swapTo(env, next);

  assert.equal(env.root.classList.contains('theme-ready'), true);
  assert.equal(next.button.getAttribute('aria-pressed'), 'true');
  assert.equal(env.root.getAttribute('data-motion'), 'paused');
});

test('the module is given one picker for the visit and each new page receives that same select', () => {
  const { env, module, firstPage } = site();
  const second = makePage();
  const third = makePage();

  swapTo(env, second);
  env.fire('astro:page-load');
  swapTo(env, third);
  env.fire('astro:page-load');

  assert.deepEqual(module.calls.mountPicker, [firstPage.select]);
  assert.equal(second.select.replacedBy, firstPage.select);
  assert.equal(third.select.replacedBy, firstPage.select);
  assert.equal(module.calls.mountMotionToggle, 3);
});

test('releasing Pause motion brings entrance animation back', () => {
  const { env, firstPage } = site();
  assert.equal(env.root.classList.contains('motion-ready'), true);

  firstPage.button.click();
  assert.equal(env.root.classList.contains('motion-ready'), false);
  firstPage.button.click();

  assert.equal(env.root.classList.contains('motion-ready'), true);
});

test('releasing Pause motion leaves entrance animation off when the system asks for reduced motion', () => {
  const { env, firstPage } = site({ reduced: true });

  firstPage.button.click();
  firstPage.button.click();

  assert.equal(env.root.classList.contains('motion-ready'), false);
});

test('a router swap sets the comment widget scheme even when the theme did not change', () => {
  const { env, module } = site();
  module.setScheme('light');
  const next = makePage({ widgets: [makeElement()] });
  next.widgets[0].setAttribute('theme', 'dark');

  swapTo(env, next);

  assert.equal(next.widgets[0].getAttribute('theme'), 'light');
});
