import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeDatabase, openDatabase } from '../db.mjs';
import { createApiServer } from '../http.mjs';
import { createAuthenticatedSession, issueAccountSecurityToken, registerMember, revokeAccountSecurityToken } from '../auth.mjs';
import {
  createSecurityEmailService,
  DEFAULT_EMAIL_SEND_TIMEOUT_MS,
  MAX_EMAIL_SEND_TIMEOUT_MS,
  parseEmailSendTimeoutMs,
  recordVerifiedEmailProviderEvent,
} from '../email/service.mjs';
import { readEmailExpirationConfig } from '../email/expiry.mjs';
import { normalizeEmailLocale, renderSecurityEmail, SECURITY_EMAIL_TEMPLATES } from '../email/templates.mjs';

function withDatabase(t) {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  return database;
}

function injectAcceptedTelemetryFailures(database, failureCount) {
  const fault = { remaining: failureCount, writes: 0 };
  const proxy = new Proxy(database, {
    get(target, property) {
      if (property === 'prepare') {
        return (sql) => {
          const statement = target.prepare(sql);
          if (!/INSERT\s+INTO\s+email_delivery_events/i.test(sql)) return statement;
          return new Proxy(statement, {
            get(statementTarget, statementProperty) {
              if (statementProperty === 'run') {
                return (...parameters) => {
                  if (parameters[3] === 'accepted' && fault.remaining > 0) {
                    fault.remaining -= 1;
                    fault.writes += 1;
                    const error = new Error('private recipient@example.test bearer-token-should-never-be-logged');
                    error.code = 'SQLITE_IOERR';
                    throw error;
                  }
                  return statementTarget.run(...parameters);
                };
              }
              const value = Reflect.get(statementTarget, statementProperty, statementTarget);
              return typeof value === 'function' ? value.bind(statementTarget) : value;
            },
          });
        };
      }
      if (property === 'transaction') return target.transaction.bind(target);
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { database: proxy, fault };
}

async function createRecoveryToken(database, { email, requestId }) {
  const member = await registerMember(database, {
    email,
    password: 'secure email service test passphrase 7426',
    requestId,
  });
  const issued = issueAccountSecurityToken(database, {
    userId: member.id,
    purpose: 'password_recovery',
    now: Date.now(),
    ttlMs: 60 * 60 * 1000,
  });
  return { member, issued };
}

async function createTestApi(t, { adapter = null, env = {} } = {}) {
  const database = withDatabase(t);
  const server = createApiServer({
    database,
    securityEmailAdapter: adapter,
    securityEmailLogger: { warn() {}, error() {} },
    env: {
      NODE_ENV: 'test',
      TAKECASH_RATE_LIMIT_SECRET: 'email-test-rate-secret-2026',
      ...env,
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await server.securityEmailService.flush();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });
  return { database, server, base, origin };
}

test('security email templates are localized, professional, escaped, and never include credentials', () => {
  assert.deepEqual(SECURITY_EMAIL_TEMPLATES, [
    'email_verification', 'password_reset', 'sensitive_login',
    'password_changed', 'security_settings_changed', 'admin_important',
  ]);
  assert.equal(normalizeEmailLocale('en-GB'), 'en');
  assert.equal(normalizeEmailLocale('fr-FR'), 'fr');
  const french = renderSecurityEmail('email_verification', {
    locale: 'fr-FR',
    displayName: '<script>alert(1)</script>',
    actionUrl: 'https://takecash.example/compte/verifier-email?token=secret-value&x=1',
    expiresAt: '2026-12-09T12:00:00.000Z',
  });
  assert.match(french.subject, /TAKECASH/);
  assert.match(french.text, /ne sera considérée comme vérifiée qu’après validation/);
  assert.match(french.html, /&lt;script&gt;/);
  assert.doesNotMatch(french.html, /<script>/);
  assert.match(french.html, /token=secret-value&amp;x=1/);
  assert.doesNotMatch(french.subject, /secret-value/);
  assert.throws(() => renderSecurityEmail('password_reset', { actionUrl: 'javascript:alert(1)', expiresAt: Date.now() }), /HTTP\(S\)/);
  assert.throws(() => renderSecurityEmail('password_reset', { actionUrl: 'https://safe.example/reset', expiresAt: 'invalid-date' }), /expiry date/);
  assert.match(renderSecurityEmail('password_changed', { locale: 'en' }).subject, /password was changed/i);
  for (const key of ['sensitive_login', 'password_changed', 'security_settings_changed', 'admin_important']) {
    const message = renderSecurityEmail(key, { locale: 'fr' });
    assert.equal(typeof message.text, 'string');
    assert.equal(typeof message.html, 'string');
  }
});

test('email token expiration configuration is bounded and defaults to safe durations', () => {
  assert.deepEqual(readEmailExpirationConfig({}), {
    verificationTtlMs: 24 * 60 * 60 * 1000,
    recoveryTtlMs: 60 * 60 * 1000,
    emailChangeTtlMs: 24 * 60 * 60 * 1000,
  });
  assert.deepEqual(readEmailExpirationConfig({
    TAKECASH_EMAIL_VERIFICATION_TTL_HOURS: '72',
    TAKECASH_PASSWORD_RECOVERY_TTL_MINUTES: '15',
    TAKECASH_EMAIL_CHANGE_TTL_HOURS: '12',
  }), {
    verificationTtlMs: 72 * 60 * 60 * 1000,
    recoveryTtlMs: 15 * 60 * 1000,
    emailChangeTtlMs: 12 * 60 * 60 * 1000,
  });
  assert.throws(() => readEmailExpirationConfig({ TAKECASH_PASSWORD_RECOVERY_TTL_MINUTES: '1' }), /integer between 5 and 120/);
  assert.throws(() => readEmailExpirationConfig({ TAKECASH_EMAIL_VERIFICATION_TTL_HOURS: 'forever' }), /integer between 1 and 168/);
});

test('email send timeout is configurable within a strict bounded range', (t) => {
  const database = withDatabase(t);
  assert.equal(DEFAULT_EMAIL_SEND_TIMEOUT_MS, 10_000);
  assert.equal(MAX_EMAIL_SEND_TIMEOUT_MS, 60_000);
  assert.equal(parseEmailSendTimeoutMs(undefined), DEFAULT_EMAIL_SEND_TIMEOUT_MS);
  assert.equal(parseEmailSendTimeoutMs(''), DEFAULT_EMAIL_SEND_TIMEOUT_MS);
  assert.equal(parseEmailSendTimeoutMs('250'), 250);
  assert.equal(parseEmailSendTimeoutMs(String(MAX_EMAIL_SEND_TIMEOUT_MS)), MAX_EMAIL_SEND_TIMEOUT_MS);
  for (const value of ['0', '-1', '60001', '1.5', 'bad', '01']) {
    assert.throws(() => parseEmailSendTimeoutMs(value), /TAKECASH_EMAIL_SEND_TIMEOUT_MS/);
  }
  assert.throws(() => createSecurityEmailService({
    database, rateLimitSecret: 'email-test-rate-secret-2026',
    sendTimeoutMs: MAX_EMAIL_SEND_TIMEOUT_MS + 1,
  }), /email delivery queue settings/);
  assert.throws(() => createSecurityEmailService({
    database, rateLimitSecret: 'email-test-rate-secret-2026', maxQueueSize: 1001,
  }), /email delivery queue settings/);
  assert.throws(() => createSecurityEmailService({
    database, rateLimitSecret: 'email-test-rate-secret-2026', maxOutstandingSends: 5,
  }), /email delivery queue settings/);

  const api = createApiServer({
    database,
    env: {
      TAKECASH_RATE_LIMIT_SECRET: 'email-test-rate-secret-2026',
      TAKECASH_EMAIL_SEND_TIMEOUT_MS: '250',
    },
  });
  assert.equal(api.securityEmailService.sendTimeoutMs, 250, 'the API wires the environment setting into the service');
  assert.throws(() => createApiServer({
    database,
    env: {
      TAKECASH_RATE_LIMIT_SECRET: 'email-test-rate-secret-2026',
      TAKECASH_EMAIL_SEND_TIMEOUT_MS: '60001',
    },
  }), /TAKECASH_EMAIL_SEND_TIMEOUT_MS/);
});

test('an absent email provider sends nothing and recovery responses do not enumerate accounts', async (t) => {
  const { database, server, base, origin } = await createTestApi(t, {
    env: { TAKECASH_ENABLE_MEMBER_REGISTRATION: 'true' },
  });
  const member = await registerMember(database, {
    email: 'existing-account@example.test',
    password: 'a secure member passphrase 6851',
    requestId: 'email-no-provider-member',
  });
  assert.equal(server.securityEmailService.configured, false);

  const postRecovery = async (email) => {
    const started = Date.now();
    const response = await fetch(`${base}/auth/recovery/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ email }),
    });
    return { response, elapsed: Date.now() - started };
  };
  const known = await postRecovery(member.email);
  const unknown = await postRecovery('not-a-member@example.test');
  assert.equal(known.response.status, 200);
  assert.equal(unknown.response.status, 200);
  const knownPayload = await known.response.json();
  const unknownPayload = await unknown.response.json();
  assert.deepEqual(knownPayload, unknownPayload);
  assert.match(knownPayload.message, /aucun message n’a été envoyé/i);
  assert.ok(known.elapsed >= 70);
  assert.ok(unknown.elapsed >= 70);
  for (const address of [member.email, 'not-a-member@example.test']) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const repeated = await postRecovery(address);
      assert.equal(repeated.response.status, 200);
      await repeated.response.json();
    }
  }
  const knownLimited = await postRecovery(member.email);
  const unknownLimited = await postRecovery('not-a-member@example.test');
  assert.equal(knownLimited.response.status, 429);
  assert.equal(unknownLimited.response.status, 429);
  assert.deepEqual(await knownLimited.response.json(), await unknownLimited.response.json());
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM auth_security_tokens').get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM email_delivery_events').get().count, 0);

  const registrationChallenge = await fetch(`${base}/auth/registration/challenge`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: '{}',
  });
  assert.equal(registrationChallenge.status, 403);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM registration_challenges').get().count, 0);
});

test('security action links keep bearer tokens in the URL fragment and use privacy-safe response headers', async (t) => {
  const deliveries = [];
  const { database, server, base, origin } = await createTestApi(t, {
    adapter: {
      async send(message) {
        deliveries.push(message);
        return { status: 'accepted', messageId: 'accepted-message-for-fragment-test' };
      },
    },
  });
  const member = await registerMember(database, {
    email: 'fragment-link@example.test',
    password: 'a secure fragment action passphrase 8053',
    requestId: 'email-fragment-member',
  });
  const crossOrigin = await fetch(`${base}/auth/email-verification/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://attacker.example.test' },
    body: JSON.stringify({ email: member.email }),
  });
  assert.equal(crossOrigin.status, 403);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM auth_security_tokens').get().count, 0);
  assert.equal(deliveries.length, 0);

  const response = await fetch(`${base}/auth/email-verification/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email: member.email }),
  });
  assert.equal(response.status, 200);
  await response.json();
  await server.securityEmailService.flush();
  assert.equal(deliveries.length, 1);
  const actionLine = deliveries[0].text.split(/\r?\n/).find((line) => line.includes('#token='));
  assert.ok(actionLine, 'the email contains an explicit confirmation link');
  const actionUrlStart = actionLine.search(/https?:\/\//);
  const actionUrl = new URL(actionLine.slice(actionUrlStart).trim());
  assert.equal(actionUrl.search, '', 'the bearer token is not sent in the initial HTTP request target');
  assert.match(actionUrl.hash, /^#token=[A-Za-z0-9_-]{43}$/);
});

test('email delivery retries transient errors, logs only normalized metadata, and never treats a failure as sent', async (t) => {
  const database = withDatabase(t);
  const logs = [];
  let attempts = 0;
  const sensitiveToken = 'do-not-log-this-token-0123456789';
  const emailAddress = 'private-recipient@example.test';
  const service = createSecurityEmailService({
    database,
    rateLimitSecret: 'email-test-rate-secret-2026',
    maxAttempts: 2,
    retryDelayMs: 0,
    logger: { warn: (record) => logs.push(record), error: (record) => logs.push(record) },
    adapter: {
      async send(message) {
        attempts += 1;
        assert.equal(message.to, emailAddress);
        assert.match(message.text, new RegExp(sensitiveToken));
        if (attempts === 1) {
          const error = new Error(`private content ${emailAddress} ${sensitiveToken}`);
          error.code = 'EAI_AGAIN';
          error.accepted = false;
          error.safeToRetry = true;
          throw error;
        }
        return { status: 'accepted', messageId: 'private-provider-id' };
      },
    },
  });
  const queued = service.enqueue({
    templateKey: 'password_reset', recipient: emailAddress,
    actionUrl: `https://takecash.example/compte/recuperation?token=${sensitiveToken}`,
    expiresAt: '2026-12-09T12:00:00.000Z', requestId: 'request-email-retry',
  });
  assert.equal(queued.status, 'queued');
  await service.flush();
  assert.equal(attempts, 2);
  const events = database.prepare('SELECT status, attempt_number AS attempt, error_code AS code, recipient_hash AS recipientHash, provider_message_hash AS messageHash FROM email_delivery_events ORDER BY rowid').all();
  assert.deepEqual(events.map((event) => event.status), ['queued', 'deferred', 'accepted']);
  assert.equal(events[1].code, 'EAI_AGAIN');
  assert.notEqual(events[0].recipientHash, emailAddress);
  assert.notEqual(events.at(-1).messageHash, 'private-provider-id');
  const safeOutput = JSON.stringify({ logs, events });
  assert.doesNotMatch(safeOutput, new RegExp(emailAddress));
  assert.doesNotMatch(safeOutput, new RegExp(sensitiveToken));
  assert.doesNotMatch(safeOutput, /private-provider-id/);
});

test('accepted provider delivery survives one SQLite telemetry write failure without resending or revoking its token', async (t) => {
  const database = withDatabase(t);
  const { member, issued } = await createRecoveryToken(database, {
    email: 'accepted-telemetry@example.test', requestId: 'accepted-telemetry-member',
  });
  const { database: telemetryDatabase, fault } = injectAcceptedTelemetryFailures(database, 1);
  const logs = [];
  let sends = 0;
  let failureCallbacks = 0;
  const service = createSecurityEmailService({
    database: telemetryDatabase,
    rateLimitSecret: 'email-test-rate-secret-2026',
    logger: { warn: (record) => logs.push(record), error: (record) => logs.push(record) },
    adapter: {
      async send(message) {
        sends += 1;
        assert.equal(message.to, member.email);
        assert.equal(message.idempotencyKey.length > 0, true);
        assert.equal(message.signal instanceof AbortSignal, true);
        return { status: 'accepted', messageId: 'accepted-message-id-1' };
      },
    },
  });
  const queued = service.enqueue({
    templateKey: 'password_reset', recipient: member.email,
    actionUrl: `https://takecash.example/compte/recuperation?token=${issued.token}`,
    expiresAt: issued.expiresAt, requestId: 'accepted-telemetry-request',
    onFailure: () => {
      failureCallbacks += 1;
      revokeAccountSecurityToken(database, {
        userId: member.id, purpose: 'password_recovery', token: issued.token,
      });
    },
  });
  assert.equal(queued.status, 'queued');
  await service.flush();

  assert.equal(fault.writes, 1, 'the first accepted-status write was fault-injected');
  assert.equal(sends, 1, 'SQLite telemetry retry must never re-send the accepted message');
  assert.equal(failureCallbacks, 0);
  assert.deepEqual(database.prepare('SELECT status FROM email_delivery_events ORDER BY rowid').all().map((row) => row.status), [
    'queued', 'accepted',
  ]);
  assert.equal(database.prepare("SELECT consumed_at FROM auth_security_tokens WHERE user_id = ? AND purpose = 'password_recovery'")
    .get(member.id).consumed_at, null, 'known provider acceptance preserves the action token');
  const safeLogs = JSON.stringify(logs);
  assert.doesNotMatch(safeLogs, /accepted-telemetry@example\.test/);
  assert.doesNotMatch(safeLogs, new RegExp(issued.token));
  assert.doesNotMatch(safeLogs, /private recipient|bearer-token-should-never-be-logged/);
});

test('two SQLite telemetry write failures are contained per task and the worker continues', async (t) => {
  const database = withDatabase(t);
  const { member, issued } = await createRecoveryToken(database, {
    email: 'double-telemetry-error@example.test', requestId: 'double-telemetry-member',
  });
  const { database: telemetryDatabase, fault } = injectAcceptedTelemetryFailures(database, 2);
  const logs = [];
  const sends = [];
  let failureCallbacks = 0;
  const service = createSecurityEmailService({
    database: telemetryDatabase,
    rateLimitSecret: 'email-test-rate-secret-2026',
    logger: {
      warn: (record) => logs.push(record),
      error: (record) => { logs.push(record); throw new Error('private logger failure must also be contained'); },
    },
    adapter: {
      async send(message) {
        sends.push(message.templateKey);
        return { status: 'accepted', messageId: `accepted-${sends.length}` };
      },
    },
  });
  service.enqueue({
    templateKey: 'password_reset', recipient: member.email,
    actionUrl: `https://takecash.example/compte/recuperation?token=${issued.token}`,
    expiresAt: issued.expiresAt, requestId: 'double-telemetry-request',
    onFailure: () => {
      failureCallbacks += 1;
      revokeAccountSecurityToken(database, {
        userId: member.id, purpose: 'password_recovery', token: issued.token,
      });
    },
  });
  service.enqueue({
    templateKey: 'password_changed', recipient: 'second-recipient@example.test',
    requestId: 'worker-must-continue',
  });

  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    await service.flush();
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }

  assert.equal(fault.writes, 2, 'both bounded telemetry writes for the accepted result failed');
  assert.deepEqual(sends, ['password_reset', 'password_changed'], 'the accepted task was sent once and the next task ran');
  assert.equal(failureCallbacks, 0, 'telemetry failure must not revoke a token after provider acceptance');
  assert.equal(database.prepare("SELECT consumed_at FROM auth_security_tokens WHERE user_id = ? AND purpose = 'password_recovery'")
    .get(member.id).consumed_at, null);
  assert.deepEqual(database.prepare('SELECT status FROM email_delivery_events ORDER BY rowid').all().map((row) => row.status), [
    'queued', 'queued', 'accepted',
  ], 'the accepted task stays in memory as accepted; no false failed event is written when SQLite is unavailable');
  assert.equal(unhandled.length, 0);
  assert.equal(logs.filter((record) => record.event === 'security_email_telemetry_failed').length, 2);
  const safeLogs = JSON.stringify(logs);
  assert.doesNotMatch(safeLogs, /double-telemetry-error@example\.test/);
  assert.doesNotMatch(safeLogs, new RegExp(issued.token));
  assert.doesNotMatch(safeLogs, /private recipient|bearer-token-should-never-be-logged/);
});

test('an adapter that honors AbortSignal is cancelled at the deadline and later tasks proceed', async (t) => {
  const database = withDatabase(t);
  let aborted = false;
  const sent = [];
  let uncertainFailureCallbacks = 0;
  const service = createSecurityEmailService({
    database,
    rateLimitSecret: 'email-test-rate-secret-2026',
    logger: { warn() {}, error() {} },
    sendTimeoutMs: 20,
    maxOutstandingSends: 2,
    adapter: {
      send(message) {
        sent.push(message.to);
        if (message.to === 'cancellable@example.test') {
          return new Promise((resolve, reject) => {
            message.signal.addEventListener('abort', () => {
              aborted = true;
              const error = new Error('adapter cancelled after timeout');
              error.code = 'ETIMEDOUT';
              reject(error);
            }, { once: true });
          });
        }
        return Promise.resolve({ status: 'accepted' });
      },
    },
  });
  service.enqueue({
    templateKey: 'password_changed', recipient: 'cancellable@example.test', requestId: 'cancellable-send',
    onFailure: () => { uncertainFailureCallbacks += 1; },
  });
  service.enqueue({
    templateKey: 'password_changed', recipient: 'following@example.test', requestId: 'following-send',
  });

  const startedAt = Date.now();
  await service.flush();
  assert.ok(Date.now() - startedAt < 1000, 'flush finishes within a bounded interval');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(aborted, true);
  assert.deepEqual(sent, ['cancellable@example.test', 'following@example.test']);
  assert.equal(uncertainFailureCallbacks, 0, 'a timeout is uncertain, not proof of non-delivery');
  assert.deepEqual(database.prepare('SELECT status FROM email_delivery_events ORDER BY rowid').all().map((row) => row.status), [
    'queued', 'queued', 'deferred', 'accepted',
  ]);
});

test('an adapter that ignores AbortSignal can resolve late without blocking flush or causing a resend', async (t) => {
  const database = withDatabase(t);
  const { member, issued } = await createRecoveryToken(database, {
    email: 'late-provider@example.test', requestId: 'late-provider-member',
  });
  let resolveLate;
  let lateSignal;
  const sent = [];
  let timeoutFailureCallbacks = 0;
  const service = createSecurityEmailService({
    database,
    rateLimitSecret: 'email-test-rate-secret-2026',
    logger: { warn() {}, error() {} },
    sendTimeoutMs: 15,
    maxOutstandingSends: 2,
    adapter: {
      send(message) {
        sent.push(message.to);
        if (message.to === member.email) {
          lateSignal = message.signal;
          return new Promise((resolve) => { resolveLate = resolve; });
        }
        return Promise.resolve({ status: 'accepted', messageId: 'following-accepted' });
      },
    },
  });
  service.enqueue({
    templateKey: 'password_reset', recipient: member.email,
    actionUrl: `https://takecash.example/reset?token=${issued.token}`,
    expiresAt: issued.expiresAt, requestId: 'late-provider-request',
    onFailure: () => {
      timeoutFailureCallbacks += 1;
      revokeAccountSecurityToken(database, {
        userId: member.id, purpose: 'password_recovery', token: issued.token,
      });
    },
  });
  service.enqueue({
    templateKey: 'password_changed', recipient: 'following-provider@example.test', requestId: 'following-provider-request',
  });

  const startedAt = Date.now();
  await service.flush();
  assert.ok(Date.now() - startedAt < 1000, 'flush does not await the adapter promise past its deadline');
  assert.equal(lateSignal.aborted, true, 'the service requests cancellation even when the adapter ignores it');
  assert.deepEqual(sent, [member.email, 'following-provider@example.test']);
  assert.equal(timeoutFailureCallbacks, 0);
  assert.equal(database.prepare("SELECT consumed_at FROM auth_security_tokens WHERE user_id = ? AND purpose = 'password_recovery'")
    .get(member.id).consumed_at, null, 'an uncertain send does not invalidate a possibly delivered recovery link');
  assert.equal(service.outstandingSendCount, 1, 'the still-running adapter remains accounted for');

  resolveLate({ status: 'accepted', messageId: 'late-accepted-message' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(service.outstandingSendCount, 0);
  assert.equal(sent.filter((recipient) => recipient === member.email).length, 1);
  assert.equal(database.prepare("SELECT consumed_at FROM auth_security_tokens WHERE user_id = ? AND purpose = 'password_recovery'")
    .get(member.id).consumed_at, null, 'late acceptance also preserves the token');
  const statuses = database.prepare('SELECT status FROM email_delivery_events ORDER BY rowid').all().map((row) => row.status);
  assert.deepEqual(statuses, ['queued', 'queued', 'deferred', 'accepted', 'accepted']);
});

test('a late adapter error that confirms acceptance updates telemetry without revoking or resending', async (t) => {
  const database = withDatabase(t);
  let rejectLate;
  let failureCallbacks = 0;
  const service = createSecurityEmailService({
    database,
    rateLimitSecret: 'email-test-rate-secret-2026',
    logger: { warn() {}, error() {} },
    sendTimeoutMs: 10,
    maxOutstandingSends: 1,
    adapter: {
      send() { return new Promise((resolve, reject) => { rejectLate = reject; }); },
    },
  });
  service.enqueue({
    templateKey: 'password_changed', recipient: 'late-error-accepted@example.test',
    requestId: 'late-error-accepted', onFailure: () => { failureCallbacks += 1; },
  });

  await service.flush();
  assert.equal(service.outstandingSendCount, 1);
  const acceptedError = new Error('the provider confirms acceptance after the local deadline');
  acceptedError.accepted = true;
  acceptedError.code = 'ETIMEDOUT';
  rejectLate(acceptedError);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(service.outstandingSendCount, 0);
  assert.equal(failureCallbacks, 0, 'confirmed acceptance must not trigger a failure callback');
  assert.deepEqual(database.prepare('SELECT status FROM email_delivery_events ORDER BY rowid').all().map((row) => row.status), [
    'queued', 'deferred', 'accepted',
  ]);
});

test('a definitive late send failure revokes the action token after timeout without resending', async (t) => {
  let sends = 0;
  let rejectLate;
  const { database, server, base, origin } = await createTestApi(t, {
    env: { TAKECASH_EMAIL_SEND_TIMEOUT_MS: '10' },
    adapter: {
      send() {
        sends += 1;
        return new Promise((resolve, reject) => { rejectLate = reject; });
      },
    },
  });
  const member = await registerMember(database, {
    email: 'late-definite-failure@example.test',
    password: 'a secure late failure recovery passphrase 3902',
    requestId: 'late-definite-failure-member',
  });
  const response = await fetch(`${base}/auth/recovery/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email: member.email }),
  });
  assert.equal(response.status, 200);
  await response.json();

  await server.securityEmailService.flush();
  assert.equal(sends, 1);
  assert.equal(server.securityEmailService.outstandingSendCount, 1,
    'the timed-out provider operation remains bounded and observable while unresolved');
  const beforeLateFailure = database.prepare(`
    SELECT consumed_at AS consumedAt FROM auth_security_tokens
    WHERE user_id = ? AND purpose = 'password_recovery'
  `).get(member.id);
  assert.equal(beforeLateFailure.consumedAt, null, 'an uncertain timeout preserves the possibly delivered link');

  const definiteFailure = new Error('provider confirms that the message was not accepted');
  definiteFailure.accepted = false;
  definiteFailure.safeToRetry = true;
  definiteFailure.code = 'PERMANENT_FAILURE';
  rejectLate(definiteFailure);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(server.securityEmailService.outstandingSendCount, 0,
    'the late settlement releases the retained failure callback');
  assert.equal(sends, 1, 'a late definitive outcome is never automatically resent');
  const afterLateFailure = database.prepare(`
    SELECT consumed_at AS consumedAt FROM auth_security_tokens
    WHERE user_id = ? AND purpose = 'password_recovery'
  `).get(member.id);
  assert.ok(afterLateFailure.consumedAt, 'a definitively undelivered action link is revoked by its stored digest');
  assert.deepEqual(database.prepare('SELECT status FROM email_delivery_events ORDER BY rowid').all().map((row) => row.status), [
    'queued', 'deferred', 'failed',
  ]);
});

test('a late email-change delivery failure revokes only its token and never changes the active address', async (t) => {
  let sends = 0;
  let rejectLate;
  const { database, server, base, origin } = await createTestApi(t, {
    env: { TAKECASH_EMAIL_SEND_TIMEOUT_MS: '10' },
    adapter: {
      send() {
        sends += 1;
        return new Promise((resolve, reject) => { rejectLate = reject; });
      },
    },
  });
  const currentPassword = 'a secure email-change callback passphrase 2736';
  const member = await registerMember(database, {
    email: 'email-change-late-failure@example.test',
    password: currentPassword,
    requestId: 'email-change-late-failure-member',
  });
  const verifiedAt = new Date().toISOString();
  database.prepare('UPDATE users SET email_verified_at = ?, email_verification_required = 0 WHERE id = ?')
    .run(verifiedAt, member.id);
  const session = createAuthenticatedSession(database, {
    userId: member.id, requestId: 'email-change-late-failure-session',
  });
  const response = await fetch(`${base}/auth/email-change/request`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      Cookie: `takecash_session=${session.token}`,
    },
    body: JSON.stringify({
      email: 'new-email-change-late-failure@example.test',
      currentPassword,
    }),
  });
  assert.equal(response.status, 202);
  await response.json();
  await server.securityEmailService.flush();
  assert.equal(sends, 1);
  const beforeLateFailure = database.prepare(`
    SELECT consumed_at AS consumedAt FROM auth_email_change_tokens WHERE user_id = ?
  `).get(member.id);
  assert.equal(beforeLateFailure.consumedAt, null, 'an uncertain delivery keeps the pending confirmation token usable');

  const definiteFailure = new Error('provider confirms that the email-change message was not accepted');
  definiteFailure.accepted = false;
  definiteFailure.code = 'PERMANENT_FAILURE';
  rejectLate(definiteFailure);
  await new Promise((resolve) => setImmediate(resolve));

  const afterLateFailure = database.prepare(`
    SELECT consumed_at AS consumedAt FROM auth_email_change_tokens WHERE user_id = ?
  `).get(member.id);
  assert.ok(afterLateFailure.consumedAt, 'late confirmed non-delivery revokes the hash-addressed email-change token');
  assert.equal(database.prepare('SELECT email FROM users WHERE id = ?').get(member.id).email, member.email,
    'the requested address is not made active by a failed delivery');
  assert.equal(sends, 1, 'a timed-out email-change send is never retried automatically');
  assert.equal(server.securityEmailService.outstandingSendCount, 0);
});

test('a never-resolving non-cancellable adapter is bounded and subsequent tasks are settled without more sends', async (t) => {
  const database = withDatabase(t);
  let sends = 0;
  let failureCallbacks = 0;
  const service = createSecurityEmailService({
    database,
    rateLimitSecret: 'email-test-rate-secret-2026',
    logger: { warn() {}, error() {} },
    sendTimeoutMs: 10,
    maxQueueSize: 3,
    maxOutstandingSends: 1,
    adapter: { send() { sends += 1; return new Promise(() => {}); } },
  });
  for (let index = 0; index < 3; index += 1) {
    assert.equal(service.enqueue({
      templateKey: 'password_changed', recipient: `blocked-${index}@example.test`,
      requestId: `blocked-task-${index}`, onFailure: () => { failureCallbacks += 1; },
    }).status, 'queued');
  }
  await service.flush();
  assert.equal(sends, 1, 'once the cap of one uncooperative send is occupied, no more provider calls start');
  assert.equal(service.outstandingSendCount, 1);
  assert.equal(service.queuedCount, 0, 'the worker settles queued tasks instead of waiting on the blocked call');
  assert.equal(failureCallbacks, 2, 'only tasks never submitted to the provider are definitively failed');
  const events = database.prepare('SELECT status, error_code AS code FROM email_delivery_events ORDER BY rowid').all();
  assert.deepEqual(events.map((event) => event.status), [
    'queued', 'queued', 'queued', 'deferred', 'failed', 'failed',
  ]);
  assert.equal(events.some((event) => event.code === 'RATE_LIMITED'), true);
});

test('queue capacity stays bounded and refuses excess messages without starting another send', async (t) => {
  const database = withDatabase(t);
  let sends = 0;
  const service = createSecurityEmailService({
    database,
    rateLimitSecret: 'email-test-rate-secret-2026',
    logger: { warn() {}, error() {} },
    sendTimeoutMs: 10,
    maxQueueSize: 1,
    maxOutstandingSends: 1,
    adapter: { send() { sends += 1; return new Promise(() => {}); } },
  });
  const first = service.enqueue({
    templateKey: 'password_changed', recipient: 'first-queued@example.test', requestId: 'queue-capacity-1',
  });
  const second = service.enqueue({
    templateKey: 'password_changed', recipient: 'second-queued@example.test', requestId: 'queue-capacity-2',
  });
  assert.equal(first.status, 'queued');
  assert.equal(second.status, 'queue_full');
  assert.equal(service.queuedCount, 1, 'queued task storage never exceeds the configured limit');
  await service.flush();
  assert.equal(sends, 1);
  assert.equal(service.queuedCount, 0);
});

test('permanent delivery failure revokes the recovery token and bounce events suppress future sends', async (t) => {
  let attempts = 0;
  const { database, server, base, origin } = await createTestApi(t, {
    adapter: {
      async send() {
        attempts += 1;
        const error = new Error('raw address, message body, and token must not enter logs');
        error.code = 'PERMANENT_FAILURE';
        error.accepted = false;
        error.safeToRetry = false;
        throw error;
      },
    },
  });
  const member = await registerMember(database, {
    email: 'failed-delivery@example.test',
    password: 'a secure recovery passphrase 6492',
    requestId: 'email-failure-member',
  });
  const response = await fetch(`${base}/auth/recovery/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email: member.email }),
  });
  assert.equal(response.status, 200);
  assert.match((await response.json()).message, /tentera de transmettre/i);
  await server.securityEmailService.flush();
  assert.equal(attempts, 1);
  const token = database.prepare("SELECT consumed_at AS consumedAt FROM auth_security_tokens WHERE purpose = 'password_recovery' AND user_id = ?").get(member.id);
  assert.ok(token?.consumedAt, 'a token is invalidated after delivery failure');
  const statuses = database.prepare('SELECT status FROM email_delivery_events ORDER BY rowid').all().map((row) => row.status);
  assert.deepEqual(statuses, ['queued', 'failed']);

  const secret = 'email-test-rate-secret-2026';
  assert.throws(() => recordVerifiedEmailProviderEvent(database, {
    recipient: member.email, eventId: 'bounce-1', status: 'bounced',
    requestId: 'unsigned-bounce', rateLimitSecret: secret,
  }), /signature-verified/);
  const bounce = {
    verified: true, recipient: member.email, eventId: 'provider-event-0001',
    status: 'bounced', providerCode: 'MAILBOX_UNAVAILABLE', providerMessageId: 'provider-message-77',
    templateKey: 'password_reset', requestId: 'signed-bounce', rateLimitSecret: secret,
  };
  assert.deepEqual(recordVerifiedEmailProviderEvent(database, bounce), { duplicate: false, suppressed: true });
  assert.deepEqual(recordVerifiedEmailProviderEvent(database, bounce), { duplicate: true, suppressed: true });
  assert.equal(server.securityEmailService.isSuppressed(member.email), true);
  const suppressed = server.securityEmailService.enqueue({
    templateKey: 'password_changed', recipient: member.email, requestId: 'suppressed-send',
  });
  assert.equal(suppressed.status, 'suppressed');
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM email_recipient_suppressions').get().count, 1);
});
