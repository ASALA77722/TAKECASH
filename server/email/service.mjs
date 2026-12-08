import { createHmac, randomUUID } from 'node:crypto';
import { normalizeEmail } from '../security.mjs';
import { renderSecurityEmail, SECURITY_EMAIL_TEMPLATES } from './templates.mjs';

const SAFE_PROVIDER_CODES = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'RATE_LIMITED',
  'TEMPORARY_FAILURE', 'PERMANENT_FAILURE', 'INVALID_RESPONSE',
  'RECIPIENT_REJECTED', 'MAILBOX_UNAVAILABLE', 'MESSAGE_BOUNCED',
  'COMPLAINT', 'PROVIDER_ERROR',
]);
const PROVIDER_OUTCOMES = new Set(['accepted', 'deferred', 'failed', 'bounced', 'complained']);
const SIGNED_EVENT_OUTCOMES = new Set(['delivered', 'deferred', 'bounced', 'complained']);

function keyedHash(secret, purpose, value) {
  return createHmac('sha256', secret).update(`${purpose}:${value}`, 'utf8').digest('hex');
}

function safeProviderCode(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.toUpperCase();
  return SAFE_PROVIDER_CODES.has(normalized) ? normalized : 'PROVIDER_ERROR';
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function insertDeliveryEvent(database, {
  recipientHash,
  templateKey,
  status,
  attemptNumber,
  errorCode = null,
  providerMessageHash = null,
  providerEventHash = null,
  requestId,
  now,
}) {
  database.prepare(`
    INSERT INTO email_delivery_events (
      id, recipient_hash, template_key, status, attempt_number, error_code,
      provider_message_hash, provider_event_hash, request_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider_event_hash) DO NOTHING
  `).run(
    randomUUID(), recipientHash, templateKey, status, attemptNumber,
    errorCode, providerMessageHash, providerEventHash, requestId,
    new Date(now).toISOString(),
  );
}

function noteOutcome(database, {
  recipientHash,
  templateKey,
  status,
  attemptNumber,
  errorCode = null,
  providerMessageId = null,
  eventId = null,
  requestId,
  rateLimitSecret,
  now,
}) {
  const providerMessageHash = typeof providerMessageId === 'string' && providerMessageId.length > 0
    ? keyedHash(rateLimitSecret, 'security-email-provider-message', providerMessageId)
    : null;
  const providerEventHash = typeof eventId === 'string' && eventId.length > 0
    ? keyedHash(rateLimitSecret, 'security-email-provider-event', eventId)
    : null;
  database.transaction(() => {
    insertDeliveryEvent(database, {
      recipientHash, templateKey, status, attemptNumber,
      errorCode: safeProviderCode(errorCode), providerMessageHash,
      providerEventHash, requestId, now,
    });
    if (status === 'bounced' || status === 'complained') {
      const suppressionEventHash = providerEventHash
        ?? keyedHash(rateLimitSecret, 'security-email-suppression-event', `${recipientHash}:${templateKey}:${requestId}:${status}`);
      database.prepare(`
        INSERT INTO email_recipient_suppressions (recipient_hash, reason, provider_event_hash, created_at)
        VALUES (?, ?, ?, ?) ON CONFLICT(recipient_hash) DO NOTHING
      `).run(recipientHash, status === 'bounced' ? 'hard_bounce' : 'complaint', suppressionEventHash, new Date(now).toISOString());
    }
  }).immediate();
}

export function recordVerifiedEmailProviderEvent(database, {
  verified = false,
  recipient,
  eventId,
  status,
  providerCode = null,
  providerMessageId = null,
  templateKey = 'security_settings_changed',
  requestId,
  rateLimitSecret,
  now = Date.now(),
}) {
  if (verified !== true) throw new TypeError('Provider delivery events must be signature-verified before processing.');
  const normalizedEmail = normalizeEmail(recipient);
  if (!normalizedEmail || typeof eventId !== 'string' || eventId.length < 1 || eventId.length > 256
    || !SIGNED_EVENT_OUTCOMES.has(status) || !SECURITY_EMAIL_TEMPLATES.includes(templateKey) || !requestId
    || typeof rateLimitSecret !== 'string' || rateLimitSecret.length < 16
    || !Number.isSafeInteger(now)) {
    throw new TypeError('Invalid verified email provider event.');
  }
  const recipientHash = keyedHash(rateLimitSecret, 'security-email-recipient', normalizedEmail);
  const eventHash = keyedHash(rateLimitSecret, 'security-email-provider-event', eventId);
  const timestamp = new Date(now).toISOString();
  return database.transaction(() => {
    const result = database.prepare(`
      INSERT INTO email_delivery_events (
        id, recipient_hash, template_key, status, attempt_number, error_code,
        provider_message_hash, provider_event_hash, request_id, created_at
      ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
      ON CONFLICT(provider_event_hash) DO NOTHING
    `).run(
      randomUUID(), recipientHash, templateKey, status,
      safeProviderCode(providerCode),
      typeof providerMessageId === 'string' && providerMessageId.length > 0
        ? keyedHash(rateLimitSecret, 'security-email-provider-message', providerMessageId) : null,
      eventHash, requestId, timestamp,
    );
    if (result.changes !== 1) return { duplicate: true, suppressed: status === 'bounced' || status === 'complained' };
    if (status === 'bounced' || status === 'complained') {
      database.prepare(`
        INSERT INTO email_recipient_suppressions (recipient_hash, reason, provider_event_hash, created_at)
        VALUES (?, ?, ?, ?) ON CONFLICT(recipient_hash) DO NOTHING
      `).run(recipientHash, status === 'bounced' ? 'hard_bounce' : 'complaint', eventHash, timestamp);
    }
    return { duplicate: false, suppressed: status === 'bounced' || status === 'complained' };
  }).immediate();
}

export function createSecurityEmailService({
  adapter = null,
  database,
  rateLimitSecret,
  logger = console,
  now = Date.now,
  maxAttempts = 2,
  maxQueueSize = 100,
  retryDelayMs = 250,
} = {}) {
  if (adapter !== null && (!adapter || typeof adapter !== 'object' || typeof adapter.send !== 'function')) {
    throw new TypeError('An email provider adapter must expose an asynchronous send(message) function.');
  }
  if (!database || typeof database.prepare !== 'function') throw new TypeError('A SQLite database is required for email delivery telemetry.');
  if (typeof rateLimitSecret !== 'string' || rateLimitSecret.length < 16) throw new TypeError('A stable rate-limit secret is required for email fingerprints.');
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5
    || !Number.isSafeInteger(maxQueueSize) || maxQueueSize < 1 || maxQueueSize > 1000
    || !Number.isSafeInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 30_000) {
    throw new TypeError('Invalid email delivery queue settings.');
  }

  const queue = [];
  const idleWaiters = [];
  let running = false;
  const isConfigured = adapter !== null;

  function logDeliveryFailure(templateKey, attemptNumber, code) {
    try {
      logger?.warn?.({
        event: 'security_email_delivery_failed',
        template: templateKey,
        attempt: attemptNumber,
        code: safeProviderCode(code) ?? 'PROVIDER_ERROR',
      });
    } catch { /* A logger failure must not affect authentication. */ }
  }

  function isSuppressed(recipient) {
    const normalized = normalizeEmail(recipient);
    if (!normalized) return false;
    const recipientHash = keyedHash(rateLimitSecret, 'security-email-recipient', normalized);
    return Boolean(database.prepare('SELECT 1 FROM email_recipient_suppressions WHERE recipient_hash = ?').get(recipientHash));
  }

  async function notifyFailure(job, status) {
    try { await job.onFailure?.({ status, requestId: job.requestId }); } catch {
      try { logger?.error?.({ event: 'security_email_failure_callback_failed', template: job.templateKey }); } catch { /* Ignore logger errors. */ }
    }
  }

  async function deliverJob(job) {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const result = await adapter.send({
          to: job.recipient,
          ...job.message,
          requestId: job.requestId,
          idempotencyKey: job.id,
        });
        const outcome = result && typeof result === 'object' && PROVIDER_OUTCOMES.has(result.status)
          ? result.status : 'failed';
        const providerCode = result?.code ?? (outcome === 'failed' ? 'INVALID_RESPONSE' : null);
        const eventId = typeof result?.eventId === 'string' ? result.eventId : `${job.id}:${attempt}:${outcome}`;
        const providerMessageId = typeof result?.messageId === 'string' ? result.messageId : null;
        const timestamp = now();
        noteOutcome(database, {
          recipientHash: job.recipientHash,
          templateKey: job.templateKey,
          status: outcome,
          attemptNumber: attempt,
          errorCode: providerCode,
          providerMessageId,
          eventId,
          requestId: job.requestId,
          rateLimitSecret,
          now: timestamp,
        });
        if (outcome === 'accepted') return;
        const retryable = outcome === 'deferred' || (outcome === 'failed' && result?.retryable === true);
        if (retryable && attempt < maxAttempts) {
          logDeliveryFailure(job.templateKey, attempt, providerCode);
          await sleep(retryDelayMs);
          continue;
        }
        logDeliveryFailure(job.templateKey, attempt, providerCode);
        await notifyFailure(job, outcome);
        return;
      } catch (error) {
        const code = safeProviderCode(error?.code) ?? 'PROVIDER_ERROR';
        const retryable = error?.retryable === true;
        const timestamp = now();
        noteOutcome(database, {
          recipientHash: job.recipientHash,
          templateKey: job.templateKey,
          status: retryable && attempt < maxAttempts ? 'deferred' : 'failed',
          attemptNumber: attempt,
          errorCode: code,
          requestId: job.requestId,
          rateLimitSecret,
          now: timestamp,
        });
        logDeliveryFailure(job.templateKey, attempt, code);
        if (retryable && attempt < maxAttempts) {
          await sleep(retryDelayMs);
          continue;
        }
        await notifyFailure(job, 'failed');
        return;
      }
    }
    await notifyFailure(job, 'failed');
  }

  function settleIfIdle() {
    if (running || queue.length > 0) return;
    for (const resolve of idleWaiters.splice(0)) resolve();
  }

  async function runQueue() {
    if (running || !isConfigured) return;
    running = true;
    try {
      while (queue.length > 0) {
        const job = queue.shift();
        await deliverJob(job);
      }
    } finally {
      running = false;
      settleIfIdle();
      if (queue.length > 0) queueMicrotask(() => { void runQueue(); });
    }
  }

  function enqueue({
    templateKey,
    recipient: rawRecipient,
    actionUrl = null,
    expiresAt = null,
    displayName = '',
    detail = '',
    locale = 'fr',
    requestId,
    onFailure = null,
  } = {}) {
    if (!isConfigured) return { status: 'unconfigured' };
    const recipient = normalizeEmail(rawRecipient);
    if (!recipient || !requestId || (onFailure !== null && typeof onFailure !== 'function')) {
      return { status: 'invalid_request' };
    }
    if (!SECURITY_EMAIL_TEMPLATES.includes(templateKey)) return { status: 'invalid_template' };

    const recipientHash = keyedHash(rateLimitSecret, 'security-email-recipient', recipient);
    if (database.prepare('SELECT 1 FROM email_recipient_suppressions WHERE recipient_hash = ?').get(recipientHash)) {
      insertDeliveryEvent(database, {
        recipientHash, templateKey, status: 'suppressed', attemptNumber: 0,
        errorCode: null, providerMessageHash: null, providerEventHash: null,
        requestId, now: now(),
      });
      return { status: 'suppressed' };
    }
    if (queue.length >= maxQueueSize) {
      insertDeliveryEvent(database, {
        recipientHash, templateKey, status: 'failed', attemptNumber: 0,
        errorCode: 'RATE_LIMITED', providerMessageHash: null, providerEventHash: null,
        requestId, now: now(),
      });
      return { status: 'queue_full' };
    }

    let message;
    try {
      message = renderSecurityEmail(templateKey, { locale, actionUrl, expiresAt, displayName, detail });
    } catch {
      insertDeliveryEvent(database, {
        recipientHash, templateKey, status: 'failed', attemptNumber: 0,
        errorCode: 'INVALID_RESPONSE', providerMessageHash: null, providerEventHash: null,
        requestId, now: now(),
      });
      return { status: 'invalid_message' };
    }
    const id = randomUUID();
    insertDeliveryEvent(database, {
      recipientHash, templateKey, status: 'queued', attemptNumber: 0,
      errorCode: null, providerMessageHash: null, providerEventHash: null,
      requestId, now: now(),
    });
    queue.push({ id, recipient, recipientHash, templateKey, message, requestId, onFailure });
    queueMicrotask(() => { void runQueue(); });
    return { status: 'queued', id };
  }

  return Object.freeze({
    get configured() { return isConfigured; },
    get queuedCount() { return queue.length; },
    enqueue,
    isSuppressed,
    async flush() {
      if (!running && queue.length === 0) return;
      await new Promise((resolve) => idleWaiters.push(resolve));
    },
  });
}
