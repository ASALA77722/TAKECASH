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
  if (typeof value !== 'string' || value.length > 64) return null;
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

export const DEFAULT_EMAIL_SEND_TIMEOUT_MS = 10_000;
export const MAX_EMAIL_SEND_TIMEOUT_MS = 60_000;
const MAX_OUTSTANDING_PROVIDER_SENDS = 4;
const MAX_TELEMETRY_WRITE_ATTEMPTS = 2;

export function parseEmailSendTimeoutMs(value) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return DEFAULT_EMAIL_SEND_TIMEOUT_MS;
  }
  const normalized = String(value).trim();
  if (!/^(0|[1-9][0-9]*)$/.test(normalized)) {
    throw new Error(`TAKECASH_EMAIL_SEND_TIMEOUT_MS must be an integer from 1 to ${MAX_EMAIL_SEND_TIMEOUT_MS}.`);
  }
  const timeoutMs = Number(normalized);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_EMAIL_SEND_TIMEOUT_MS) {
    throw new Error(`TAKECASH_EMAIL_SEND_TIMEOUT_MS must be an integer from 1 to ${MAX_EMAIL_SEND_TIMEOUT_MS}.`);
  }
  return timeoutMs;
}

function safeDatabaseErrorCode(error) {
  const rawCode = typeof error?.code === 'string' ? error.code : '';
  if (rawCode.length > 64) return 'SQLITE_ERROR';
  const code = rawCode.toUpperCase();
  return /^SQLITE_[A-Z0-9_]{1,48}$/.test(code) ? code : 'SQLITE_ERROR';
}

function boundedProviderId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 ? value : null;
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
  sendTimeoutMs = DEFAULT_EMAIL_SEND_TIMEOUT_MS,
  maxOutstandingSends = MAX_OUTSTANDING_PROVIDER_SENDS,
} = {}) {
  if (adapter !== null && (!adapter || typeof adapter !== 'object' || typeof adapter.send !== 'function')) {
    throw new TypeError('An email provider adapter must expose an asynchronous send(message) function.');
  }
  if (!database || typeof database.prepare !== 'function') throw new TypeError('A SQLite database is required for email delivery telemetry.');
  if (typeof rateLimitSecret !== 'string' || rateLimitSecret.length < 16) throw new TypeError('A stable rate-limit secret is required for email fingerprints.');
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5
    || !Number.isSafeInteger(maxQueueSize) || maxQueueSize < 1 || maxQueueSize > 1000
    || !Number.isSafeInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 30_000
    || !Number.isSafeInteger(sendTimeoutMs) || sendTimeoutMs < 1 || sendTimeoutMs > MAX_EMAIL_SEND_TIMEOUT_MS
    || !Number.isSafeInteger(maxOutstandingSends) || maxOutstandingSends < 1
    || maxOutstandingSends > MAX_OUTSTANDING_PROVIDER_SENDS) {
    throw new TypeError('Invalid email delivery queue settings.');
  }

  const queue = [];
  // Timed-out adapters that ignore AbortSignal may continue in the background.
  // Retain bounded operation metadata and a failure action until settlement; the
  // callback is detached as soon as a late provider outcome is known.
  const outstandingSends = new Set();
  let running = false;
  let idlePromise = null;
  let resolveIdle = null;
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

  function logTelemetryFailure(templateKey, attemptNumber, phase, persistenceAttempt, error) {
    try {
      logger?.error?.({
        event: 'security_email_telemetry_failed',
        template: templateKey,
        attempt: attemptNumber,
        phase,
        persistenceAttempt,
        code: safeDatabaseErrorCode(error),
      });
    } catch { /* Never let telemetry logging affect delivery or authentication. */ }
  }

  function logTaskBoundaryFailure(job, error) {
    try {
      logger?.error?.({
        event: 'security_email_task_failed',
        template: job.templateKey,
        attempt: job.attemptNumber ?? 0,
        code: safeProviderCode(error?.code) ?? 'PROVIDER_ERROR',
      });
    } catch { /* A logger failure must not reject the worker. */ }
  }

  function isSuppressed(recipient) {
    const normalized = normalizeEmail(recipient);
    if (!normalized) return false;
    const recipientHash = keyedHash(rateLimitSecret, 'security-email-recipient', normalized);
    return Boolean(database.prepare('SELECT 1 FROM email_recipient_suppressions WHERE recipient_hash = ?').get(recipientHash));
  }

  async function notifyFailure(job, status) {
    const onFailure = job.onFailure;
    job.onFailure = null;
    try { await onFailure?.({ status, requestId: job.requestId }); } catch {
      try { logger?.error?.({ event: 'security_email_failure_callback_failed', template: job.templateKey }); } catch { /* Ignore logger errors. */ }
    }
  }

  function persistOutcomeSafely(job, outcome, phase = 'outcome') {
    const eventId = boundedProviderId(outcome.eventId)
      ?? `${job.id}:${outcome.attemptNumber}:${outcome.status}:${phase}`;
    for (let persistenceAttempt = 1; persistenceAttempt <= MAX_TELEMETRY_WRITE_ATTEMPTS; persistenceAttempt += 1) {
      try {
        noteOutcome(database, {
          recipientHash: job.recipientHash,
          templateKey: job.templateKey,
          status: outcome.status,
          attemptNumber: outcome.attemptNumber,
          errorCode: outcome.errorCode ?? null,
          providerMessageId: boundedProviderId(outcome.providerMessageId),
          eventId,
          requestId: job.requestId,
          rateLimitSecret,
          now: now(),
        });
        return true;
      } catch (error) {
        logTelemetryFailure(job.templateKey, outcome.attemptNumber, phase, persistenceAttempt, error);
      }
    }
    return false;
  }

  function providerOutcome(result) {
    return result && typeof result === 'object' && PROVIDER_OUTCOMES.has(result.status)
      ? result.status : 'failed';
  }

  function handleLateSettlement(operation) {
    if (!operation.timedOut || !operation.settledResult || operation.lateHandled) return;
    operation.lateHandled = true;
    const settled = operation.settledResult;
    operation.settledResult = null;
    const failureAction = operation.job.onFailure;
    operation.job.onFailure = null;
    if (settled.kind === 'error') {
      const error = settled.error;
      if (error?.accepted === true) {
        persistOutcomeSafely(operation.job, {
          status: 'accepted', attemptNumber: operation.attemptNumber,
          errorCode: safeProviderCode(error?.code),
          eventId: `${operation.job.id}:${operation.attemptNumber}:late:accepted`,
        }, 'late_outcome');
      } else if (error?.accepted === false) {
        persistOutcomeSafely(operation.job, {
          status: 'failed', attemptNumber: operation.attemptNumber,
          errorCode: safeProviderCode(error?.code) ?? 'PROVIDER_ERROR',
          eventId: `${operation.job.id}:${operation.attemptNumber}:late:failed`,
        }, 'late_outcome');
        void notifyFailure({ ...operation.job, onFailure: failureAction }, 'failed');
      }
      return;
    }

    const result = settled.value;
    const outcome = providerOutcome(result);
    const knownAccepted = outcome === 'accepted' || result?.accepted === true;
    const reportedDeliveryFailure = outcome === 'bounced' || outcome === 'complained';
    const definitelyNotAccepted = reportedDeliveryFailure || (!knownAccepted && result?.accepted === false);
    if (!knownAccepted && !definitelyNotAccepted) return;

    persistOutcomeSafely(operation.job, {
      status: reportedDeliveryFailure ? outcome : knownAccepted ? 'accepted' : 'failed',
      attemptNumber: operation.attemptNumber,
      errorCode: result?.code ?? null,
      providerMessageId: result?.messageId,
      eventId: boundedProviderId(result?.eventId)
        ?? `${operation.job.id}:${operation.attemptNumber}:late:${outcome}`,
    }, 'late_outcome');
    if (definitelyNotAccepted) {
      void notifyFailure({ ...operation.job, onFailure: failureAction }, reportedDeliveryFailure ? outcome : 'failed');
    }
  }

  async function sendWithDeadline(job, attemptNumber) {
    if (outstandingSends.size >= maxOutstandingSends) return { kind: 'capacity' };

    const controller = new AbortController();
    const templateKey = job.templateKey;
    const operation = {
      job: {
        id: job.id,
        recipientHash: job.recipientHash,
        templateKey: job.templateKey,
        requestId: job.requestId,
        onFailure: job.onFailure,
      },
      attemptNumber,
      controller,
      timedOut: false,
      settledResult: null,
      lateHandled: false,
    };
    outstandingSends.add(operation);

    const message = {
      to: job.recipient,
      ...job.message,
      requestId: job.requestId,
      idempotencyKey: job.id,
      signal: controller.signal,
    };
    const observed = Promise.resolve()
      .then(() => adapter.send(message))
      .then(
        (value) => ({ kind: 'result', value }),
        (error) => ({ kind: 'error', error }),
      );
    void observed.then((settled) => {
      operation.settledResult = settled;
      outstandingSends.delete(operation);
      handleLateSettlement(operation);
    }).catch((error) => {
      outstandingSends.delete(operation);
      logTelemetryFailure(templateKey, attemptNumber, 'late_observer', 1, error);
    });

    let timeoutHandle;
    const timeout = new Promise((resolve) => {
      timeoutHandle = setTimeout(() => resolve({ kind: 'timeout' }), sendTimeoutMs);
    });
    const result = await Promise.race([observed, timeout]);
    clearTimeout(timeoutHandle);

    if (result.kind === 'timeout') {
      operation.timedOut = true;
      try { controller.abort(); } catch { /* Abort is best-effort; the adapter may ignore it. */ }
      handleLateSettlement(operation);
      return { kind: 'timeout' };
    }

    operation.settledResult = null;
    return result;
  }

  async function deliverJob(job) {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      job.attemptNumber = attempt;
      if (outstandingSends.size >= maxOutstandingSends) {
        job.acceptance = 'not_accepted';
        job.state = 'failed';
        persistOutcomeSafely(job, {
          status: 'failed', attemptNumber: 0, errorCode: 'RATE_LIMITED',
          eventId: `${job.id}:outstanding-limit`,
        });
        logDeliveryFailure(job.templateKey, 0, 'RATE_LIMITED');
        await notifyFailure(job, 'failed');
        return;
      }

      job.state = 'sending';
      job.acceptance = 'unknown';
      const result = await sendWithDeadline(job, attempt);
      if (result.kind === 'timeout') {
        // Acceptance is uncertain at a timeout. Abort when possible, never retry,
        // and keep the action token valid in case the provider accepted the mail.
        job.state = 'uncertain';
        job.acceptance = 'unknown';
        persistOutcomeSafely(job, {
          status: 'deferred', attemptNumber: attempt, errorCode: 'ETIMEDOUT',
          eventId: `${job.id}:${attempt}:timeout`,
        });
        logDeliveryFailure(job.templateKey, attempt, 'ETIMEDOUT');
        return;
      }
      if (result.kind === 'capacity') {
        job.acceptance = 'not_accepted';
        job.state = 'failed';
        persistOutcomeSafely(job, {
          status: 'failed', attemptNumber: 0, errorCode: 'RATE_LIMITED',
          eventId: `${job.id}:outstanding-limit`,
        });
        logDeliveryFailure(job.templateKey, 0, 'RATE_LIMITED');
        await notifyFailure(job, 'failed');
        return;
      }

      if (result.kind === 'error') {
        const error = result.error;
        const code = safeProviderCode(error?.code) ?? 'PROVIDER_ERROR';
        if (error?.accepted === true) {
          job.state = 'accepted';
          job.acceptance = 'accepted';
          persistOutcomeSafely(job, {
            status: 'accepted', attemptNumber: attempt, errorCode: code,
            eventId: `${job.id}:${attempt}:accepted`,
          });
          return;
        }

        const definitelyNotAccepted = error?.accepted === false;
        const retryable = definitelyNotAccepted && error?.safeToRetry === true && attempt < maxAttempts;
        const status = retryable || !definitelyNotAccepted ? 'deferred' : 'failed';
        job.acceptance = definitelyNotAccepted ? 'not_accepted' : 'unknown';
        job.state = retryable ? 'retrying' : definitelyNotAccepted ? 'failed' : 'uncertain';
        const persisted = persistOutcomeSafely(job, {
          status, attemptNumber: attempt, errorCode: code,
          eventId: `${job.id}:${attempt}:${status}:${code}`,
        });
        logDeliveryFailure(job.templateKey, attempt, code);
        if (retryable && persisted) {
          await sleep(retryDelayMs);
          continue;
        }
        if (definitelyNotAccepted) await notifyFailure(job, 'failed');
        return;
      }

      const providerResult = result.value;
      const outcome = providerOutcome(providerResult);
      const providerCode = safeProviderCode(providerResult?.code)
        ?? (outcome === 'failed' ? 'INVALID_RESPONSE' : null);
      const eventId = boundedProviderId(providerResult?.eventId);
      const providerMessageId = boundedProviderId(providerResult?.messageId);
      if (outcome === 'bounced' || outcome === 'complained') {
        job.state = 'failed';
        job.acceptance = 'not_accepted';
        persistOutcomeSafely(job, {
          status: outcome, attemptNumber: attempt, errorCode: providerCode,
          providerMessageId, eventId: eventId ?? `${job.id}:${attempt}:${outcome}`,
        });
        logDeliveryFailure(job.templateKey, attempt, providerCode);
        await notifyFailure(job, outcome);
        return;
      }
      if (outcome === 'accepted' || providerResult?.accepted === true) {
        // Once acceptance is known, telemetry failures must never trigger a
        // provider retry or revoke the token that may already be in the email.
        job.state = 'accepted';
        job.acceptance = 'accepted';
        persistOutcomeSafely(job, {
          status: 'accepted', attemptNumber: attempt, errorCode: providerCode,
          providerMessageId, eventId: eventId ?? `${job.id}:${attempt}:accepted`,
        });
        return;
      }

      const definitelyNotAccepted = providerResult?.accepted === false;
      const retryable = definitelyNotAccepted && providerResult?.safeToRetry === true
        && (outcome === 'deferred' || outcome === 'failed') && attempt < maxAttempts;
      const status = retryable || !definitelyNotAccepted ? 'deferred' : 'failed';
      job.acceptance = definitelyNotAccepted ? 'not_accepted' : 'unknown';
      job.state = retryable ? 'retrying' : definitelyNotAccepted ? 'failed' : 'uncertain';
      const persisted = persistOutcomeSafely(job, {
        status, attemptNumber: attempt, errorCode: providerCode,
        providerMessageId, eventId: eventId ?? `${job.id}:${attempt}:${status}`,
      });
      logDeliveryFailure(job.templateKey, attempt, providerCode);
      if (retryable && persisted) {
        await sleep(retryDelayMs);
        continue;
      }
      if (definitelyNotAccepted) await notifyFailure(job, 'failed');
      return;
    }
  }

  function settleIfIdle() {
    if (running || queue.length > 0 || !resolveIdle) return;
    const resolve = resolveIdle;
    idlePromise = null;
    resolveIdle = null;
    resolve();
  }

  async function runQueue() {
    while (queue.length > 0) {
      const job = queue.shift();
      try {
        await deliverJob(job);
      } catch (error) {
        logTaskBoundaryFailure(job, error);
        if (job.acceptance === 'not_accepted') {
          job.state = 'failed';
          await notifyFailure(job, 'failed');
        } else if (job.acceptance === 'accepted') {
          job.state = 'accepted';
        } else {
          job.state = 'uncertain';
        }
      }
    }
  }

  function startWorker() {
    if (running || !isConfigured) return;
    running = true;
    const finishWorker = () => {
      running = false;
      try { settleIfIdle(); } catch { /* Idle waiters cannot reject the worker. */ }
      if (queue.length > 0) {
        try { startWorker(); } catch (error) {
          try { logger?.error?.({ event: 'security_email_worker_failed', code: safeProviderCode(error?.code) ?? 'PROVIDER_ERROR' }); } catch { /* Keep every worker boundary handled. */ }
        }
      }
    };
    queueMicrotask(() => {
      void runQueue().then(() => {
        finishWorker();
      }, (error) => {
        try { logger?.error?.({ event: 'security_email_worker_failed', code: safeProviderCode(error?.code) ?? 'PROVIDER_ERROR' }); } catch { /* Keep the worker rejection handled. */ }
        finishWorker();
      }).catch((error) => {
        try { logger?.error?.({ event: 'security_email_worker_failed', code: safeProviderCode(error?.code) ?? 'PROVIDER_ERROR' }); } catch { /* Keep the terminal worker boundary handled. */ }
        finishWorker();
      });
    });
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
    let suppressed;
    try {
      suppressed = Boolean(database.prepare('SELECT 1 FROM email_recipient_suppressions WHERE recipient_hash = ?').get(recipientHash));
    } catch (error) {
      logTelemetryFailure(templateKey, 0, 'enqueue_suppression_check', 1, error);
      return { status: 'queue_unavailable' };
    }
    if (suppressed) {
      try {
        insertDeliveryEvent(database, {
          recipientHash, templateKey, status: 'suppressed', attemptNumber: 0,
          errorCode: null, providerMessageHash: null, providerEventHash: null,
          requestId, now: now(),
        });
      } catch (error) {
        logTelemetryFailure(templateKey, 0, 'enqueue_suppressed', 1, error);
        return { status: 'queue_unavailable' };
      }
      return { status: 'suppressed' };
    }
    if (queue.length >= maxQueueSize) {
      try {
        insertDeliveryEvent(database, {
          recipientHash, templateKey, status: 'failed', attemptNumber: 0,
          errorCode: 'RATE_LIMITED', providerMessageHash: null, providerEventHash: null,
          requestId, now: now(),
        });
      } catch (error) {
        logTelemetryFailure(templateKey, 0, 'enqueue_capacity', 1, error);
        return { status: 'queue_unavailable' };
      }
      return { status: 'queue_full' };
    }

    let message;
    try {
      message = renderSecurityEmail(templateKey, { locale, actionUrl, expiresAt, displayName, detail });
    } catch {
      try {
        insertDeliveryEvent(database, {
          recipientHash, templateKey, status: 'failed', attemptNumber: 0,
          errorCode: 'INVALID_RESPONSE', providerMessageHash: null, providerEventHash: null,
          requestId, now: now(),
        });
      } catch (error) {
        logTelemetryFailure(templateKey, 0, 'enqueue_invalid_message', 1, error);
        return { status: 'queue_unavailable' };
      }
      return { status: 'invalid_message' };
    }
    const id = randomUUID();
    try {
      insertDeliveryEvent(database, {
        recipientHash, templateKey, status: 'queued', attemptNumber: 0,
        errorCode: null, providerMessageHash: null, providerEventHash: null,
        requestId, now: now(),
      });
    } catch (error) {
      logTelemetryFailure(templateKey, 0, 'enqueue_queued', 1, error);
      return { status: 'queue_unavailable' };
    }
    queue.push({
      id, recipient, recipientHash, templateKey, message, requestId, onFailure,
      state: 'queued', acceptance: 'not_accepted', attemptNumber: 0,
    });
    startWorker();
    return { status: 'queued', id };
  }

  function waitForIdle() {
    if (!running && queue.length === 0) return Promise.resolve();
    if (!idlePromise) {
      idlePromise = new Promise((resolve) => { resolveIdle = resolve; });
    }
    return idlePromise;
  }

  return Object.freeze({
    get configured() { return isConfigured; },
    get queuedCount() { return queue.length; },
    get outstandingSendCount() { return outstandingSends.size; },
    get sendTimeoutMs() { return sendTimeoutMs; },
    enqueue,
    isSuppressed,
    async flush() {
      // flush waits for bounded worker attempts, not for uncooperative adapter
      // promises that have already timed out and had AbortSignal delivered.
      await waitForIdle();
    },
  });
}
