import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handleApiRequest } from '../worker/api.mjs';
import worker from '../worker/index.mjs';

function makeRequest(path, method = 'GET') {
  return new Request(`https://takecash-public-preview.workers.dev${path}`, { method });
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

test('public profile and history endpoints expose no account identity or activity', async () => {
  const profile = await getJson('/api/auth/me');
  const current = await getJson('/api/leaderboard/current');
  const history = await getJson('/api/video/history?limit=200');

  assert.equal(profile.body.syntheticPreview, true);
  assert.equal(profile.body.user, null);
  assert.equal(current.body.syntheticPreview, true);
  assert.equal(current.body.currentUser, null);
  assert.deepEqual(current.body.activity, []);
  assert.equal(history.body.syntheticPreview, true);
  assert.deepEqual(history.body.attempts, []);
  assert.deepEqual(history.body.revenueEntries, []);
});

test('the Worker serves its fixed GET-only synthetic API without authentication', async () => {
  const response = await worker.fetch(makeRequest('/api/leaderboard/public'), {
    ASSETS: { fetch: async () => { throw new Error('API must not fall through to static assets'); } },
  });
  const body = await response.json();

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

test('Worker adapter serves static assets and rejects non-read methods', async () => {
  const expected = new Response('SPA shell');
  const response = await worker.fetch(makeRequest('/app/classement'), {
    ASSETS: { fetch: async () => expected },
  });
  assert.equal(response, expected);

  const rejected = await worker.fetch(makeRequest('/app', 'POST'), {
    ASSETS: { fetch: async () => new Response('must not run') },
  });
  assert.equal(rejected.status, 405);
  assert.equal(rejected.headers.get('allow'), 'GET, HEAD');
});

test('Worker configuration invokes compute only for API routes and keeps static security headers', () => {
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));

  assert.equal(config.name, 'takecash-public-preview');
  assert.equal(config.main, './worker/index.mjs');
  assert.equal(config.compatibility_date, '2026-12-08');
  assert.equal(config.assets.directory, './site');
  assert.equal(config.assets.binding, 'ASSETS');
  assert.equal(config.assets.not_found_handling, 'single-page-application');
  assert.deepEqual(config.assets.run_worker_first, ['/api', '/api/*']);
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

test('Cloudflare static assets include the dashboard hero image required by the shared UI', () => {
  assert.equal(existsSync(new URL('../public/assets/takecash-hero-orbit-cutout.webp', import.meta.url)), true);
});

test('Cloudflare npm builds use the synchronized repository-root manifest and lockfile', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8'));
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

  assert.equal(lock.lockfileVersion, 3);
  assert.equal(lock.name, manifest.name);
  assert.equal(lock.version, manifest.version);
  assert.deepEqual(lock.packages[''].dependencies, manifest.dependencies);
  assert.deepEqual(lock.packages[''].devDependencies, manifest.devDependencies);
  assert.deepEqual(lock.packages[''].engines, manifest.engines);
  assert.equal(existsSync(new URL('../package.json', import.meta.url)), false);
  assert.equal(existsSync(new URL('../package-lock.json', import.meta.url)), false);
  assert.equal(manifest.scripts['build:cloudflare'], 'tsc -b && vite build --config cloudflare-demo/vite.config.mjs');
  assert.equal(manifest.scripts['build:cloudflare-pages'], 'tsc -b && vite build --config cloudflare-demo/pages/vite.config.mjs');
  assert.match(readme, /répertoire de travail doit être la racine du dépôt/);
  assert.match(readme, /npm ci --prefix \.\. && npm run build:cloudflare --prefix \.\./);
  assert.match(readme, /npm ci --prefix \.\.\/\.\. && npm run build:cloudflare-pages --prefix \.\.\/\.\./);
  assert.match(readme, /cloudflare-demo\/pages\/site/);
});
