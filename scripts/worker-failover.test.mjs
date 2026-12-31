import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import worker from '../worker/failover.js';

const env = { PRIMARY_ORIGIN: 'primary.example', FALLBACK_ORIGIN: 'mirror.example' };
const sprite = '/lh/c5f50cb112.svg';

test('the unrendered Worker template parses as JavaScript', () => {
  const template = fileURLToPath(new URL('./shared/templates/worker/failover.js', import.meta.url));

  execFileSync(process.execPath, ['--check', template], { timeout: 5000 });
});

function stubOrigins(t, primary, mirror) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method]);
    const origin = new URL(url).hostname;
    if (origin === env.PRIMARY_ORIGIN) return primary();
    assert.equal(origin, env.FALLBACK_ORIGIN);
    return mirror();
  });
  return calls;
}

const missing = () => new Response(null, { status: 404, headers: { 'X-Origin': 'primary' } });
const unavailable = () => { throw new TypeError('simulated connection failure'); };

for (const method of ['GET', 'HEAD']) {
  test(`retries a missing hashed sprite on the mirror with ${method}`, async (t) => {
    const body = method === 'GET' ? '<svg/>' : null;
    const calls = stubOrigins(t, missing, () => new Response(body));
    const path = `${sprite}?revision=one`;

    const response = await worker.fetch(new Request(`https://site.example${path}`, { method }), env);

    assert.deepEqual(calls, [[`https://primary.example${path}`, method], [`https://mirror.example${path}`, method]]);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('X-Served-By'), 'pages-fallback');
    assert.equal(await response.text(), body ?? '');
  });
}

test('serves the mirror response when it validates a cached sprite', async (t) => {
  const calls = stubOrigins(t, missing, () => new Response(null, { status: 304 }));
  const request = new Request(`https://site.example${sprite}`, { headers: { 'If-None-Match': '"sprite"' } });

  const response = await worker.fetch(request, env);

  assert.equal(calls.length, 2);
  assert.equal(response.status, 304);
  assert.equal(response.headers.get('X-Served-By'), 'pages-fallback');
});

for (const [path, method] of [
  ['/missing-page', 'GET'], ['/lh/C5F50CB112.svg', 'GET'], ['/lh/c5f50cb11.svg', 'GET'],
  [`${sprite}/`, 'GET'], [sprite, 'POST'],
]) {
  test(`preserves the primary 404 for ${method} ${path}`, async (t) => {
    const calls = stubOrigins(t, missing, unavailable);

    const response = await worker.fetch(new Request(`https://site.example${path}`, { method }), env);

    assert.deepEqual(calls, [[`https://primary.example${path}`, method]]);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('X-Origin'), 'primary');
  });
}

for (const [name, mirror] of [['missing', missing], ['unreachable', unavailable]]) {
  test(`preserves the primary 404 when the mirror is ${name}`, async (t) => {
    const calls = stubOrigins(t, missing, mirror);

    const response = await worker.fetch(new Request(`https://site.example${sprite}`), env);

    assert.equal(calls.length, 2);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('X-Served-By'), null);
    assert.equal(response.headers.get('X-Origin'), 'primary');
  });
}

for (const [name, primary] of [
  ['returns a 503', () => new Response(null, { status: 503 })], ['is unreachable', unavailable],
]) {
  test(`keeps existing failover on ordinary paths when primary ${name}`, async (t) => {
    const calls = stubOrigins(t, primary, () => new Response('mirror page'));

    const response = await worker.fetch(new Request('https://site.example/about'), env);

    assert.deepEqual(calls, [['https://primary.example/about', 'GET'], ['https://mirror.example/about', 'GET']]);
    assert.equal(response.headers.get('X-Served-By'), 'pages-fallback');
    assert.equal(await response.text(), 'mirror page');
  });
}
