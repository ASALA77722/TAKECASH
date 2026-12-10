import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { onRequest } from '../functions/api/[[path]].js';
import { handleApiRequest } from '../worker/api.mjs';
import worker from '../worker/index.mjs';

function makeRequest(path, method = 'GET') {
  return new Request(`https://takecash-public-preview.pages.dev${path}`, { method });
}

async function getJson(path, method = 'GET') {
  const response = await handleApiRequest(makeRequest(path, method));
  return { response, body: await response.json() };
}

test('public ranking is fixed, deterministic and marked synthetic', async () => {
  const { response, body } = await getJson('/api/leaderboard/public');

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.equal(body.syntheticPreview, true);
  assert.equal(body.current.id, 'synthetic-preview-cycle-001');
  assert.equal(body.history.length, 0);
  assert.equal(body.rows.length, 100);
  assert.ok(body.rows.every((row, index) => row.position === index + 1));
  assert.ok(body.rows.every((row) => row.pseudonym.startsWith('SYNTHÉTIQUE ·')));
  assert.equal(body.current.validatedAds, body.rows.reduce((total, row) => total + row.validatedAds, 0));
  assert.ok(body.current.validatedAds < body.current.goalAds);
});

test('public profile and history endpoints contain no real identity or activity', async () => {
  const profile = await getJson('/api/auth/me');
  const current = await getJson('/api/leaderboard/current');
  const history = await getJson('/api/video/history?limit=200');

  assert.equal(profile.body.syntheticPreview, true);
  assert.deepEqual(profile.body.user, {
    id: 'synthetic-demo-member-001',
    pseudonym: 'SYNTHÉTIQUE · MEMBRE DÉMO',
    role: 'member',
  });
  assert.equal(Object.hasOwn(profile.body.user, 'email'), false);
  assert.equal(current.body.syntheticPreview, true);
  assert.equal(current.body.currentUser.position, 13);
  assert.equal(current.body.currentUser.pseudonym, profile.body.user.pseudonym);
  assert.deepEqual(current.body.activity, []);
  assert.equal(history.body.syntheticPreview, true);
  assert.deepEqual(history.body.attempts, []);
  assert.deepEqual(history.body.revenueEntries, []);
});

test('the Pages Function serves the same GET-only synthetic response without authentication', async () => {
  const { response, body } = await onRequest({ request: makeRequest('/api/leaderboard/public') }).then(async (response) => ({
    response,
    body: await response.json(),
  }));

  assert.equal(response.status, 200);
  assert.equal(body.syntheticPreview, true);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});

test('all API mutations and unknown or administrative routes fail closed', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const { response, body } = await getJson('/api/leaderboard/public', method);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'GET');
    assert.equal(body.error, 'read_only');
  }

  const unknown = await getJson('/api/not-enabled');
  const admin = await getJson('/api/admin/overview');
  const bare = await getJson('/api');
  assert.equal(unknown.response.status, 404);
  assert.equal(admin.response.status, 404);
  assert.equal(bare.response.status, 404);
  assert.equal(admin.body.error, 'route_disabled');
});

test('the optional Worker adapter serves public static assets and refuses non-read methods', async () => {
  const request = makeRequest('/app/classement');
  const expected = new Response('SPA shell');
  const response = await worker.fetch(request, { ASSETS: { fetch: async () => expected } });
  assert.equal(response, expected);

  const rejected = await worker.fetch(makeRequest('/app', 'POST'), {
    ASSETS: { fetch: async () => new Response('must not run') },
  });
  assert.equal(rejected.status, 405);
  assert.equal(rejected.headers.get('allow'), 'GET, HEAD');
});

test('Pages Functions run only on API routes and static assets retain security headers', () => {
  const routes = JSON.parse(readFileSync(new URL('../public/_routes.json', import.meta.url), 'utf8'));
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));

  assert.deepEqual(routes, { version: 1, include: ['/api', '/api/*'], exclude: [] });
  assert.equal(config.name, 'takecash-public-preview');
  assert.equal(config.pages_build_output_dir, './site');
  assert.equal(Object.hasOwn(config, 'd1_databases'), false);
  assert.equal(Object.hasOwn(config, 'access'), false);
  assert.equal(Object.hasOwn(config, 'vars'), false);
  assert.match(headers, /X-Robots-Tag: noindex, nofollow, noarchive/);
  assert.match(headers, /X-Content-Type-Options: nosniff/);
  assert.match(headers, /X-Frame-Options: DENY/);
  assert.match(headers, /frame-ancestors 'none'/);
  assert.match(headers, /connect-src 'self'/);
});

test('Vite isolates build variables and does not load repository .env files', () => {
  const config = readFileSync(new URL('../vite.config.mjs', import.meta.url), 'utf8');

  assert.match(config, /envDir: resolve\(demoDirectory, 'env'\)/);
  assert.match(config, /envPrefix: \[\]/);
  assert.match(config, /'import\.meta\.env\.VITE_SYNTHETIC_PREVIEW': JSON\.stringify\('true'\)/);
  assert.match(config, /allowedHosts: \['\.e2b\.app'/);
  assert.match(config, /host: '0\.0\.0\.0'/);
  assert.doesNotMatch(config, /mergeConfig|baseConfig|process\.env/);
});
