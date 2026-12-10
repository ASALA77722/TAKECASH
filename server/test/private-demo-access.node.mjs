import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startApiRuntime } from '../api-runtime.mjs';
import { createApiServer } from '../http.mjs';
import { closeDatabase, openDatabase } from '../db.mjs';
import { createPrivateDemoAccess, isPrivateDemoAuthorized } from '../private-demo-access.mjs';
import { getAdminFinancialOverview } from '../financial-service.mjs';

const username = 'takecash-preview';
const password = '8jW-7vB4XxZpN2cM9rKs6QhD';
const credentials = { username, password };

function basicHeader(user = username, pass = password) {
  return `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
}

test('private-demo Basic access validates configuration and compares credentials safely', () => {
  const access = createPrivateDemoAccess({
    NODE_ENV: 'test',
    TAKECASH_PRIVATE_DEMO: 'true',
    TAKECASH_PRIVATE_DEMO_USER: credentials.username,
    TAKECASH_PRIVATE_DEMO_PASSWORD: credentials.password,
  });

  assert.ok(access);
  assert.equal(isPrivateDemoAuthorized(basicHeader(), access), true);
  assert.equal(isPrivateDemoAuthorized(basicHeader(username, 'incorrect-password'), access), false);
  assert.equal(isPrivateDemoAuthorized('Bearer not-a-basic-token', access), false);
  assert.equal(isPrivateDemoAuthorized('Basic !!!', access), false);
  assert.equal(createPrivateDemoAccess({ TAKECASH_PRIVATE_DEMO: 'false' }), null);
  assert.throws(() => createPrivateDemoAccess({ TAKECASH_PRIVATE_DEMO_USER: username }), /require TAKECASH_PRIVATE_DEMO=true/);
  assert.throws(() => createPrivateDemoAccess({
    TAKECASH_PRIVATE_DEMO: 'true',
    TAKECASH_PRIVATE_DEMO_USER: username,
    TAKECASH_PRIVATE_DEMO_PASSWORD: 'too-short',
  }), /TAKECASH_PRIVATE_DEMO_PASSWORD/);
  assert.throws(() => createPrivateDemoAccess({
    NODE_ENV: 'production',
    TAKECASH_PRIVATE_DEMO: 'true',
    TAKECASH_PRIVATE_DEMO_USER: username,
    TAKECASH_PRIVATE_DEMO_PASSWORD: password,
    TAKECASH_COOKIE_SECURE: 'false',
    TAKECASH_TRUST_PROXY: 'false',
  }), /secure cookies and the validated HTTPS proxy/);
  assert.throws(() => createPrivateDemoAccess({
    TAKECASH_PRIVATE_DEMO: 'true',
    TAKECASH_PRIVATE_DEMO_USER: username,
    TAKECASH_PRIVATE_DEMO_PASSWORD: password,
    TAKECASH_ENABLE_MEMBER_REGISTRATION: 'true',
  }), /registration must remain disabled/);
  assert.throws(() => createPrivateDemoAccess({
    TAKECASH_PRIVATE_DEMO: 'true',
    TAKECASH_PRIVATE_DEMO_USER: username,
    TAKECASH_PRIVATE_DEMO_PASSWORD: password,
    TAKECASH_AUTO_START_FIRST_CYCLE: 'true',
  }), /must not automatically start a real contest cycle/);
});

test('private-demo gate protects every static/API route including readiness and gates synthetic rankings', async (t) => {
  const runtime = await startApiRuntime({
    env: {
      NODE_ENV: 'test',
      TAKECASH_DATABASE_PATH: ':memory:',
      TAKECASH_API_HOST: '127.0.0.1',
      TAKECASH_API_PORT: '0',
      TAKECASH_PRIVATE_DEMO: 'true',
      TAKECASH_PRIVATE_DEMO_USER: username,
      TAKECASH_PRIVATE_DEMO_PASSWORD: password,
      TAKECASH_SYNTHETIC_PREVIEW: 'true',
      TAKECASH_ENABLE_MEMBER_REGISTRATION: 'false',
    },
  });
  t.after(() => runtime.close());
  const origin = `http://127.0.0.1:${runtime.address.port}`;

  const blockedPage = await fetch(`${origin}/`);
  assert.equal(blockedPage.status, 401);
  assert.match(blockedPage.headers.get('www-authenticate') ?? '', /Basic realm="TAKECASH private demo"/);

  const blockedApi = await fetch(`${origin}/api/leaderboard/public`);
  assert.equal(blockedApi.status, 401);

  const blockedHealth = await fetch(`${origin}/api/health`);
  assert.equal(blockedHealth.status, 401);
  assert.match(blockedHealth.headers.get('www-authenticate') ?? '', /TAKECASH private demo/);

  const rejectedCredentials = await fetch(`${origin}/api/auth/me`, { headers: { Authorization: basicHeader(username, 'wrong') } });
  assert.equal(rejectedCredentials.status, 401);

  const headers = { Authorization: basicHeader() };
  const health = await fetch(`${origin}/api/health`, { headers });
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });

  const account = await fetch(`${origin}/api/auth/me`, { headers });
  assert.equal(account.status, 200);
  assert.deepEqual(await account.json(), { user: null });

  const rankingResponse = await fetch(`${origin}/api/leaderboard/public`, { headers });
  assert.equal(rankingResponse.status, 200);
  const ranking = await rankingResponse.json();
  assert.equal(ranking.syntheticPreview, true);
  assert.equal(ranking.rows.length, 12);
  assert.ok(ranking.rows.every((row) => row.pseudonym.startsWith('SYNTHÉTIQUE ·')));
  assert.equal(runtime.database.prepare('SELECT COUNT(*) AS count FROM leaderboard_contests').get().count, 0);
  assert.equal(runtime.database.prepare('SELECT COUNT(*) AS count FROM advertising_providers').get().count, 0);
  assert.equal(runtime.database.prepare('SELECT COUNT(*) AS count FROM contest_payouts').get().count, 0);
  assert.equal(getAdminFinancialOverview(runtime.database).paymentEnabled, false);

  const register = await fetch(`${origin}/api/auth/register`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:5173' },
    body: JSON.stringify({ email: 'anyone@example.invalid', password }),
  });
  assert.equal(register.status, 403);
  assert.equal((await register.json()).error, 'registration_disabled');

  const admin = await fetch(`${origin}/api/admin/overview`, { headers });
  assert.equal(admin.status, 403);
  assert.equal((await admin.json()).error, 'admin_required');
});

test('production private-demo gate rejects HTTP and requires Basic Auth for HTTPS readiness', async (t) => {
  const env = {
    NODE_ENV: 'production',
    TAKECASH_PRIVATE_DEMO: 'true',
    TAKECASH_PRIVATE_DEMO_USER: username,
    TAKECASH_PRIVATE_DEMO_PASSWORD: password,
    TAKECASH_COOKIE_SECURE: 'true',
    TAKECASH_TRUST_PROXY: 'true',
  };
  const database = openDatabase(':memory:');
  const server = createApiServer({ database, env, privateDemoAccess: createPrivateDemoAccess(env) });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await server.securityEmailService.flush();
    closeDatabase(database);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;

  const insecureHealth = await fetch(`${origin}/api/health`);
  assert.equal(insecureHealth.status, 426);
  const insecurePage = await fetch(origin);
  assert.equal(insecurePage.status, 426);

  const secureHealthUnauthenticated = await fetch(`${origin}/api/health`, { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(secureHealthUnauthenticated.status, 401);
  assert.match(secureHealthUnauthenticated.headers.get('www-authenticate') ?? '', /TAKECASH private demo/);

  const secureHealth = await fetch(`${origin}/api/health`, {
    headers: { 'X-Forwarded-Proto': 'https', Authorization: basicHeader() },
  });
  assert.equal(secureHealth.status, 200);
  assert.deepEqual(await secureHealth.json(), { status: 'ok' });

  const securePrivateApi = await fetch(`${origin}/api/auth/me`, { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(securePrivateApi.status, 401);
  assert.match(securePrivateApi.headers.get('www-authenticate') ?? '', /TAKECASH private demo/);
});

test('production private-demo runtime refuses SQLite startup before the dedicated volume is confirmed', async () => {
  const env = {
    NODE_ENV: 'production',
    TAKECASH_PRIVATE_DEMO: 'true',
    TAKECASH_PRIVATE_DEMO_USER: username,
    TAKECASH_PRIVATE_DEMO_PASSWORD: password,
    TAKECASH_COOKIE_SECURE: 'true',
    TAKECASH_TRUST_PROXY: 'true',
    TAKECASH_SYNTHETIC_PREVIEW: 'true',
    TAKECASH_DEMO_VOLUME_MOUNTED: 'false',
  };
  await assert.rejects(startApiRuntime({
    env,
    productionConfig: { databasePath: ':memory:' },
  }), /TAKECASH_DEMO_VOLUME_MOUNTED=true/);
});

test('synthetic preview data cannot be enabled without the private access gate', async () => {
  await assert.rejects(startApiRuntime({
    env: {
      NODE_ENV: 'test',
      TAKECASH_DATABASE_PATH: ':memory:',
      TAKECASH_SYNTHETIC_PREVIEW: 'true',
    },
  }), /Synthetic leaderboard fixtures require the private-demo access gate/);
});
