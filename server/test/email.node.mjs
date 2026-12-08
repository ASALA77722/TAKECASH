import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeDatabase, openDatabase } from '../db.mjs';
import { createApiServer } from '../http.mjs';
import { registerMember } from '../auth.mjs';
import { createSecurityEmailService, recordVerifiedEmailProviderEvent } from '../email/service.mjs';
import { readEmailExpirationConfig } from '../email/expiry.mjs';
import { normalizeEmailLocale, renderSecurityEmail, SECURITY_EMAIL_TEMPLATES } from '../email/templates.mjs';

function withDatabase(t) {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  return database;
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
          error.code = 'ETIMEDOUT';
          error.retryable = true;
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
  assert.equal(events[1].code, 'ETIMEDOUT');
  assert.notEqual(events[0].recipientHash, emailAddress);
  assert.notEqual(events.at(-1).messageHash, 'private-provider-id');
  const safeOutput = JSON.stringify({ logs, events });
  assert.doesNotMatch(safeOutput, new RegExp(emailAddress));
  assert.doesNotMatch(safeOutput, new RegExp(sensitiveToken));
  assert.doesNotMatch(safeOutput, /private-provider-id/);
});

test('permanent delivery failure revokes the recovery token and bounce events suppress future sends', async (t) => {
  let attempts = 0;
  const { database, server, base, origin } = await createTestApi(t, {
    adapter: {
      async send() {
        attempts += 1;
        const error = new Error('raw address, message body, and token must not enter logs');
        error.code = 'PERMANENT_FAILURE';
        error.retryable = false;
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
