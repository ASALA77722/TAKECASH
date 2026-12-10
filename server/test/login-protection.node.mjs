import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createApiServer } from '../http.mjs';
import { closeDatabase, openDatabase } from '../db.mjs';
import { hashPassword } from '../security.mjs';

const RATE_LIMIT_SECRET = 'login-protection-test-secret-shared-between-instances';
const MEMBER_PASSWORD = 'correct login password phrase 9842';
const WRONG_PASSWORD = 'incorrect login password phrase 4751';

function memoryDatabase(t) {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  return database;
}

async function insertMember(database, {
  id = 'login-protection-member',
  email = 'login-protection-member@example.test',
  password = MEMBER_PASSWORD,
} = {}) {
  const passwordData = await hashPassword(password, { email });
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash, password_n, password_r,
      password_p, role, state, created_at, updated_at, email_verified_at, email_verification_required
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'member', 'active', ?, ?, ?, 0)
  `).run(
    id, email, 'Login test', passwordData.salt, passwordData.hash,
    passwordData.n, passwordData.r, passwordData.p, timestamp, timestamp, timestamp,
  );
  return { id, email, password };
}

async function startApi(t, database, { sleep = async () => {}, now = Date.now } = {}) {
  const server = createApiServer({
    database,
    env: {
      NODE_ENV: 'test',
      TAKECASH_TRUST_PROXY: 'true',
      TAKECASH_RATE_LIMIT_SECRET: RATE_LIMIT_SECRET,
    },
    now,
    sleep,
  });
  await new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', (error) => error ? reject(error) : resolve());
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const api = { server, origin, base: `${origin}/api` };
  t.after(async () => {
    await server.securityEmailService.flush();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });
  return api;
}

async function postLogin(api, { email, password, source = '198.51.100.10' }) {
  return fetch(`${api.base}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: api.origin,
      'X-Forwarded-For': source,
    },
    body: JSON.stringify({ email, password }),
  });
}

test('ten failures trigger progressive delays but do not lock out a legitimate same-source login', async (t) => {
  const database = memoryDatabase(t);
  const member = await insertMember(database);
  const delays = [];
  const api = await startApi(t, database, { sleep: async (delayMs) => { delays.push(delayMs); } });

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const response = await postLogin(api, { email: member.email, password: WRONG_PASSWORD });
    assert.equal(response.status, 401, `wrong password ${attempt} must remain a credential failure`);
    assert.deepEqual(await response.json(), {
      error: 'invalid_credentials',
      message: 'E-mail ou mot de passe incorrect.',
    });
  }

  const legitimateLogin = await postLogin(api, { email: member.email, password: member.password });
  assert.equal(legitimateLogin.status, 200, 'ten prior failures must not create an identity lock');
  assert.match(legitimateLogin.headers.get('set-cookie'), /takecash_session=/);
  assert.deepEqual(delays, [250, 500, 1000, 2000, 4000, 8000, 8000, 8000]);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM auth_rate_limits WHERE scope = 'login-failure-source'").get().n, 0,
    'a successful login clears the source failure streak');
});

test('a third party cannot lock a member by repeatedly guessing the member email', async (t) => {
  const database = memoryDatabase(t);
  const member = await insertMember(database);
  const api = await startApi(t, database);

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await postLogin(api, {
      email: member.email,
      password: WRONG_PASSWORD,
      source: '198.51.100.41',
    });
    assert.equal(response.status, 401);
  }

  const ownerLogin = await postLogin(api, {
    email: member.email,
    password: member.password,
    source: '203.0.113.72',
  });
  assert.equal(ownerLogin.status, 200, 'the attacker source cannot consume an identity-wide login quota');
});

test('login failures for existing and unknown emails keep the same anti-enumeration response', async (t) => {
  const database = memoryDatabase(t);
  const member = await insertMember(database);
  const api = await startApi(t, database);

  const existingAccountFailure = await postLogin(api, {
    email: member.email, password: WRONG_PASSWORD, source: '198.51.100.51',
  });
  const unknownAccountFailure = await postLogin(api, {
    email: 'not-present@example.test', password: WRONG_PASSWORD, source: '198.51.100.52',
  });

  assert.equal(existingAccountFailure.status, 401);
  assert.equal(unknownAccountFailure.status, 401);
  assert.deepEqual(await existingAccountFailure.json(), await unknownAccountFailure.json());
});

test('automated attempts receive progressive backoff and the persistent source limit eventually rejects them', async (t) => {
  const database = memoryDatabase(t);
  const delays = [];
  const api = await startApi(t, database, { sleep: async (delayMs) => { delays.push(delayMs); } });
  const source = '192.0.2.80';

  for (let attempt = 1; attempt <= 20; attempt += 1) {
    const response = await postLogin(api, {
      email: `unknown-${attempt}@example.test`, password: WRONG_PASSWORD, source,
    });
    assert.equal(response.status, 401, `source request ${attempt} should be checked until its quota is exhausted`);
  }
  assert.deepEqual(delays, [250, 500, 1000, 2000, 4000, ...Array.from({ length: 13 }, () => 8000)]);

  const rejected = await postLogin(api, {
    email: 'another-unknown@example.test', password: WRONG_PASSWORD, source,
  });
  assert.equal(rejected.status, 429);
  assert.equal((await rejected.json()).error, 'rate_limited');
  assert.ok(Number(rejected.headers.get('retry-after')) > 0);

  const sourceCounter = database.prepare(`
    SELECT attempts FROM auth_rate_limits WHERE scope = 'auth-source'
  `).get();
  assert.equal(sourceCounter.attempts, 21, 'the source-wide persistent counter records the rejected request too');
});

test('two API instances share persistent login controls on one temporary SQLite database', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-login-multi-instance-'));
  const databasePath = path.join(root, 'shared.sqlite');
  const firstDatabase = openDatabase(databasePath);
  const secondDatabase = openDatabase(databasePath);
  t.after(() => {
    closeDatabase(firstDatabase);
    closeDatabase(secondDatabase);
    rmSync(root, { recursive: true, force: true });
  });

  const member = await insertMember(firstDatabase, {
    id: 'multi-instance-login-member',
    email: 'multi-instance-login-member@example.test',
  });
  const firstDelays = [];
  const secondDelays = [];
  const firstApi = await startApi(t, firstDatabase, { sleep: async (delayMs) => { firstDelays.push(delayMs); } });
  const secondApi = await startApi(t, secondDatabase, { sleep: async (delayMs) => { secondDelays.push(delayMs); } });

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const api = attempt % 2 === 0 ? firstApi : secondApi;
    const response = await postLogin(api, {
      email: member.email, password: WRONG_PASSWORD, source: '203.0.113.91',
    });
    assert.equal(response.status, 401);
  }
  assert.equal(firstDatabase.prepare(`
    SELECT attempts FROM auth_rate_limits
    WHERE scope = 'login-failure-source'
  `).get().attempts, 10);

  const legitimateLogin = await postLogin(secondApi, {
    email: member.email, password: member.password, source: '203.0.113.91',
  });
  assert.equal(legitimateLogin.status, 200);
  assert.equal(secondDatabase.prepare("SELECT COUNT(*) AS n FROM auth_rate_limits WHERE scope = 'login-failure-source'").get().n, 0);
  assert.deepEqual([...firstDelays, ...secondDelays].sort((a, b) => a - b), [250, 500, 1000, 2000, 4000, 8000, 8000, 8000]);
});
