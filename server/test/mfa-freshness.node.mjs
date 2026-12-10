import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeDatabase, openDatabase } from '../db.mjs';
import { createAuthenticatedSession } from '../auth.mjs';
import { hashSessionToken } from '../security.mjs';
import { createApiServer } from '../http.mjs';

const FRESHNESS_WINDOW_MS = 5 * 60 * 1000;

function insertAdmin(database, id, timestamp) {
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'admin', 'active', ?, ?)
  `).run(id, `${id}@example.test`, id, Buffer.alloc(16, 51), Buffer.alloc(32, 52), timestamp, timestamp);
  database.prepare(`
    INSERT INTO admin_mfa_credentials (
      user_id, secret_ciphertext, secret_iv, secret_tag, enabled_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, Buffer.alloc(32, 53), Buffer.alloc(12, 54), Buffer.alloc(16, 55), timestamp, timestamp, timestamp);
}

function createAdminSession(database, userId, requestId, now) {
  const session = createAuthenticatedSession(database, { userId, requestId, mfaVerified: true, now });
  const row = database.prepare('SELECT id FROM auth_sessions WHERE token_hash = ?').get(hashSessionToken(session.token));
  assert.ok(row, 'the synthetic administrator session was persisted');
  return { ...session, sessionId: row.id };
}

function setLastMfaVerification(database, sessionId, value) {
  database.prepare('UPDATE auth_sessions SET last_mfa_verified_at = ? WHERE id = ?').run(value, sessionId);
}

async function startApi(database, clock, t) {
  const server = createApiServer({
    database,
    now: () => clock.value,
    env: {
      NODE_ENV: 'test',
      TAKECASH_RATE_LIMIT_SECRET: 'synthetic-admin-mfa-freshness-test-secret',
    },
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await server.securityEmailService.flush();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });
  return `http://127.0.0.1:${server.address().port}/api`;
}

async function requestStatus(base, token) {
  return fetch(`${base}/auth/mfa/status`, {
    headers: { Cookie: `takecash_session=${token}` },
  });
}

async function requestAdminWrite(base, origin, token, route) {
  return fetch(`${base}${route}`, {
    method: 'POST',
    headers: {
      Origin: origin,
      Cookie: `takecash_session=${token}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
}

test('administrator MFA freshness accepts one minute and exactly five minutes, and rejects every future or expired timestamp', async (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const clock = { value: Date.UTC(2035, 5, 12, 10, 30, 0) };
  const timestamp = new Date(clock.value).toISOString();
  insertAdmin(database, 'mfa-freshness-admin', timestamp);
  const session = createAdminSession(database, 'mfa-freshness-admin', 'mfa-freshness-session', clock.value);
  const base = await startApi(database, clock, t);
  const origin = base.replace(/\/api$/, '');

  for (const [label, ageMs] of [
    ['one minute', 60_000],
    ['exact five-minute boundary', FRESHNESS_WINDOW_MS],
  ]) {
    setLastMfaVerification(database, session.sessionId, new Date(clock.value - ageMs).toISOString());
    const response = await requestStatus(base, session.token);
    assert.equal(response.status, 200, `${label}: active MFA session stays valid`);
    assert.equal((await response.json()).stepUpRequired, false, `${label}: step-up is still fresh`);
    const write = await requestAdminWrite(base, origin, session.token, '/admin/contests/finalize-due');
    assert.equal(write.status, 200, `${label}: exactly-at-limit MFA reaches the administrative service`);
    assert.deepEqual(await write.json(), { results: [] });
  }

  for (const [label, verifiedAt] of [
    ['expired by one millisecond', new Date(clock.value - FRESHNESS_WINDOW_MS - 1).toISOString()],
    ['expired by 24 hours', new Date(clock.value - 24 * 60 * 60 * 1000).toISOString()],
    ['future by one second', new Date(clock.value + 1_000).toISOString()],
    ['future by 24 hours', new Date(clock.value + 24 * 60 * 60 * 1000).toISOString()],
    ['invalid date', 'not-a-date'],
  ]) {
    setLastMfaVerification(database, session.sessionId, verifiedAt);
    const response = await requestStatus(base, session.token);
    assert.equal(response.status, 200, `${label}: session remains authenticated for read-only MFA status`);
    assert.equal((await response.json()).stepUpRequired, true, `${label}: step-up is required`);
    const write = await requestAdminWrite(base, origin, session.token, '/admin/contests/finalize-due');
    assert.equal(write.status, 403, `${label}: an administrative write is denied`);
    assert.equal((await write.json()).error, 'admin_mfa_step_up_required');
  }
});

test('null MFA timestamp, missing MFA enrollment, and every administrative write route fail before service dispatch', async (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const clock = { value: Date.UTC(2035, 5, 12, 10, 30, 0) };
  const timestamp = new Date(clock.value).toISOString();
  insertAdmin(database, 'mfa-route-admin', timestamp);
  const session = createAdminSession(database, 'mfa-route-admin', 'mfa-route-session', clock.value);
  const base = await startApi(database, clock, t);
  const origin = base.replace(/\/api$/, '');

  setLastMfaVerification(database, session.sessionId, null);
  const nullTimestampResponse = await requestStatus(base, session.token);
  assert.equal(nullTimestampResponse.status, 401, 'a session with no MFA verification is revoked by the session gate');
  assert.equal((await nullTimestampResponse.json()).error, 'authentication_required');
  assert.ok(database.prepare('SELECT revoked_at FROM auth_sessions WHERE id = ?').get(session.sessionId).revoked_at);

  insertAdmin(database, 'mfa-missing-enrollment-admin', timestamp);
  const noEnrollmentSession = createAdminSession(database, 'mfa-missing-enrollment-admin', 'mfa-missing-enrollment-session', clock.value);
  database.prepare('DELETE FROM admin_mfa_credentials WHERE user_id = ?').run('mfa-missing-enrollment-admin');
  const noEnrollmentResponse = await requestAdminWrite(base, origin, noEnrollmentSession.token, '/admin/contests/finalize-due');
  assert.equal(noEnrollmentResponse.status, 403);
  assert.equal((await noEnrollmentResponse.json()).error, 'admin_required');
  assert.ok(database.prepare('SELECT revoked_at FROM auth_sessions WHERE id = ?').get(noEnrollmentSession.sessionId).revoked_at);

  // A valid admin session whose step-up is stale is stopped by the common
  // authorization gate before any route body parser, audit action, or service.
  const staleSession = createAdminSession(database, 'mfa-route-admin', 'mfa-stale-write-session', clock.value);
  setLastMfaVerification(database, staleSession.sessionId, new Date(clock.value - FRESHNESS_WINDOW_MS - 1).toISOString());
  const writeRoutes = [
    '/admin/privacy/deletion-requests/review',
    '/admin/privacy/deletion-requests/complete',
    '/admin/financial/reconciliations',
    '/admin/financial/reconciliations/evidence',
    '/admin/financial/reconciliations/review',
    '/admin/financial/funding-pool/reconciliations',
    '/admin/financial/funding-pool/reconciliations/evidence',
    '/admin/financial/funding-pool/reconciliations/review',
    '/admin/financial/reversals',
    '/admin/financial/reversals/review',
    '/admin/financial/rewards/fund',
    '/admin/contests/start',
    '/admin/contests/finalize-due',
    '/admin/contests/approve-finalization',
    '/admin/contests/correct-event',
    '/admin/disputes/resolve',
  ];
  for (const route of writeRoutes) {
    const response = await requestAdminWrite(base, origin, staleSession.token, route);
    assert.equal(response.status, 403, `${route} must reject a stale step-up`);
    assert.equal((await response.json()).error, 'admin_mfa_step_up_required', `${route} must reject before its handler`);
  }
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leaderboard_contests').get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM financial_receipt_reversals').get().count, 0);
  assert.equal(database.prepare(`
    SELECT COUNT(*) AS count FROM audit_log
    WHERE action IN (
      'admin.contest_cycle_start_requested',
      'admin.finalization_requested',
      'admin.finalization_review_submitted'
    )
  `).get().count, 0, 'the stale route gate runs before administrative audit/service dispatch');
});
