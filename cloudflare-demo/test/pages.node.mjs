import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { onRequest } from '../pages/functions/api/[[path]].js';
import pagesViteConfig from '../pages/vite.config.mjs';
import workerViteConfig from '../vite.config.mjs';

function makeRequest(path, method = 'GET') {
  return new Request(`https://takecash.pages.dev${path}`, { method });
}

async function getJson(path, method = 'GET') {
  const response = await onRequest({ request: makeRequest(path, method) });
  return { response, body: await response.json() };
}

test('Pages Function delegates to the same fixed, synthetic GET-only API', async () => {
  const { response, body } = await getJson('/api/leaderboard/public');

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(body.syntheticPreview, true);
  assert.equal(body.rows.length, 100);
  assert.ok(body.rows.every((row) => row.pseudonym.startsWith('SYNTHÉTIQUE ·')));

  const profile = await getJson('/api/auth/me');
  const current = await getJson('/api/leaderboard/current');
  const history = await getJson('/api/video/history');
  assert.deepEqual(profile.body.user, null);
  assert.deepEqual(current.body.currentUser, null);
  assert.deepEqual(current.body.activity, []);
  assert.deepEqual(history.body.attempts, []);
  assert.deepEqual(history.body.revenueEntries, []);
});

test('Pages API rejects writes and unlisted routes just like the Worker handler', async () => {
  for (const method of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    const { response, body } = await getJson('/api/leaderboard/public', method);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'GET');
    assert.equal(body.error, 'read_only');
  }

  const { response, body } = await getJson('/api/admin/overview');
  assert.equal(response.status, 404);
  assert.equal(body.error, 'route_disabled');
});

test('Pages config is isolated, free of bindings, and builds to a distinct output directory', () => {
  const config = JSON.parse(readFileSync(new URL('../pages/wrangler.jsonc', import.meta.url), 'utf8'));
  const pagesOutput = fileURLToPath(new URL('../pages/site', import.meta.url));
  const workerOutput = fileURLToPath(new URL('../site', import.meta.url));

  assert.equal(config.name, 'takecash');
  assert.equal(config.compatibility_date, '2026-12-08');
  assert.equal(config.pages_build_output_dir, './site');
  assert.equal(Object.hasOwn(config, 'main'), false);
  assert.equal(Object.hasOwn(config, 'assets'), false);
  assert.equal(Object.hasOwn(config, 'vars'), false);
  assert.equal(Object.hasOwn(config, 'd1_databases'), false);
  assert.equal(pagesViteConfig.build.outDir, pagesOutput);
  assert.equal(workerViteConfig.build.outDir, workerOutput);
  assert.notEqual(pagesViteConfig.build.outDir, workerViteConfig.build.outDir);
  assert.equal(pagesViteConfig.envDir, workerViteConfig.envDir);
  assert.deepEqual(pagesViteConfig.envPrefix, []);
  assert.equal(pagesViteConfig.build.assetsInlineLimit, 0);
  assert.equal(workerViteConfig.build.assetsInlineLimit, undefined);

  const functionSource = readFileSync(new URL('../pages/functions/api/[[path]].js', import.meta.url), 'utf8');
  assert.match(functionSource, /\.\.\/\.\.\/\.\.\/worker\/api\.mjs/);
  assert.doesNotMatch(functionSource, /server\//);
});
