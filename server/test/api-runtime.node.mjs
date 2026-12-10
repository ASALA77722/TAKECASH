import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { createServer as createViteServer, loadConfigFromFile } from 'vite';
import { startApiRuntime } from '../api-runtime.mjs';

const projectRoot = process.cwd();
const viteConfigPath = path.join(projectRoot, 'vite.config.ts');

function requestWithHost(port, host) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ hostname: '127.0.0.1', port, method: 'GET', path: '/', headers: { host } }, (response) => {
      response.resume();
      response.once('end', () => resolve(response.statusCode));
    });
    request.once('error', reject);
    request.end();
  });
}

test('local API startup defaults to an ephemeral loopback listener', async (t) => {
  const runtime = await startApiRuntime({
    env: {
      NODE_ENV: 'test',
      TAKECASH_DATABASE_PATH: ':memory:',
      TAKECASH_API_PORT: '0',
    },
  });
  t.after(() => runtime.close());

  assert.equal(runtime.address.address, '127.0.0.1');
  assert.ok(runtime.address.port > 0);
  const response = await fetch(`http://127.0.0.1:${runtime.address.port}/api/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'ok');
});

test('local API startup rejects a non-loopback host outside the production CLI', async () => {
  await assert.rejects(startApiRuntime({
    env: {
      NODE_ENV: 'test',
      TAKECASH_DATABASE_PATH: ':memory:',
      TAKECASH_API_HOST: '0.0.0.0',
      TAKECASH_API_PORT: '0',
    },
  }), /Local API startup must bind to 127\.0\.0\.1/);
});

test('Vite local and Arena modes use explicit binds and a narrow Arena proxy host allowlist', async (t) => {
  const loaded = await loadConfigFromFile(
    { command: 'serve', mode: 'development' },
    viteConfigPath,
    projectRoot,
    'silent',
  );
  assert.ok(loaded);
  assert.equal(loaded.config.server.host, '127.0.0.1');
  assert.deepEqual(loaded.config.server.allowedHosts, ['.e2b.app']);
  assert.equal(loaded.config.preview.host, '127.0.0.1');
  assert.deepEqual(loaded.config.preview.allowedHosts, ['.e2b.app']);

  const scripts = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8')).scripts;
  assert.equal(scripts.dev, 'vite', 'the local development script must preserve the loopback Vite config');
  assert.match(scripts['dev:arena'], /--host 0\.0\.0\.0/);
  assert.equal(scripts.preview, 'vite preview', 'the local preview script must preserve the loopback Vite config');
  assert.match(scripts['preview:arena'], /--host 0\.0\.0\.0/);
  assert.doesNotMatch(JSON.stringify(loaded.config.server.allowedHosts), /true/);
  assert.doesNotMatch(JSON.stringify(loaded.config.preview.allowedHosts), /true/);

  const server = await createViteServer({
    configFile: viteConfigPath,
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
  });
  t.after(() => server.close());
  await server.listen();
  const address = server.httpServer.address();
  assert.equal(address.address, '127.0.0.1', 'local Vite must not bind an external interface');
  assert.ok(address.port > 0);

  const allowedStatus = await requestWithHost(address.port, '5173-synthetic-sandbox.e2b.app');
  assert.equal(allowedStatus, 200, 'the Arena preview proxy host suffix remains permitted');
  const blockedStatus = await requestWithHost(address.port, 'untrusted.invalid');
  assert.equal(blockedStatus, 403, 'unlisted browser hosts are rejected');
});
