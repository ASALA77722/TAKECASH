import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export class ProviderAdapterError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ProviderAdapterError';
    this.code = code;
  }
}

/**
 * Generic timestamped HMAC-SHA256 primitive for tests and future adapters.
 * It is not a vendor protocol: each provider adapter must follow the official
 * provider's exact signing rules before it can be registered.
 */
export function verifyTimestampedHmacSha256({ rawBody, signature, timestamp, secret, now = Date.now(), toleranceMs = 5 * 60 * 1000 }) {
  if (!Buffer.isBuffer(rawBody) || rawBody.length < 1 || rawBody.length > 64 * 1024) {
    throw new ProviderAdapterError('invalid_payload', 'Callback body must be a non-empty Buffer no larger than 64 KiB.');
  }
  const key = Buffer.isBuffer(secret) ? secret : typeof secret === 'string' ? Buffer.from(secret, 'utf8') : null;
  if (!key || key.length < 32) {
    throw new ProviderAdapterError('invalid_secret', 'The verifier requires at least 32 secret bytes.');
  }
  if (!Number.isSafeInteger(toleranceMs) || toleranceMs < 0 || toleranceMs > 15 * 60 * 1000) {
    throw new ProviderAdapterError('invalid_replay_window', 'Replay tolerance must be between zero and fifteen minutes.');
  }
  const timestampText = typeof timestamp === 'string' ? timestamp : '';
  if (!/^\d{13}$/.test(timestampText)) {
    throw new ProviderAdapterError('invalid_timestamp', 'Callback timestamp must be Unix milliseconds.');
  }
  const signedAt = Number(timestampText);
  if (!Number.isSafeInteger(signedAt) || !Number.isSafeInteger(now) || Math.abs(now - signedAt) > toleranceMs) {
    throw new ProviderAdapterError('stale_callback', 'Callback timestamp is outside the configured replay window.');
  }
  if (typeof signature !== 'string' || !/^sha256=[a-f0-9]{64}$/i.test(signature)) {
    throw new ProviderAdapterError('invalid_signature', 'Callback signature format is invalid.');
  }
  const expected = createHmac('sha256', key)
    .update(Buffer.from(`${timestampText}.`, 'utf8'))
    .update(rawBody)
    .digest();
  const received = Buffer.from(signature.slice('sha256='.length), 'hex');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    throw new ProviderAdapterError('invalid_signature', 'Callback signature verification failed.');
  }
  return {
    signedAt: new Date(signedAt).toISOString(),
    signatureVerifiedAt: new Date(now).toISOString(),
    payloadSha256: createHash('sha256').update(rawBody).digest('hex'),
  };
}

/**
 * Empty-by-default registry for future vendor-specific adapters. No provider
 * is registered by TAKECASH and no HTTP callback route invokes this registry.
 */
export class ProviderAdapterRegistry {
  #adapters = new Map();

  register(providerId, adapter) {
    if (typeof providerId !== 'string' || !providerId.trim() || providerId.trim().length > 200) {
      throw new TypeError('A stable provider ID is required.');
    }
    if (!adapter || typeof adapter.verifyAndNormalize !== 'function') {
      throw new TypeError('A provider adapter must implement verifyAndNormalize.');
    }
    const normalizedId = providerId.trim();
    if (this.#adapters.has(normalizedId)) throw new Error('A provider adapter is already registered for this ID.');
    this.#adapters.set(normalizedId, Object.freeze({ verifyAndNormalize: adapter.verifyAndNormalize }));
  }

  has(providerId) { return this.#adapters.has(providerId); }
  providerIds() { return [...this.#adapters.keys()]; }

  async verifyAndNormalize(providerId, input) {
    const adapter = this.#adapters.get(providerId);
    if (!adapter) throw new ProviderAdapterError('adapter_not_configured', 'No verified adapter is configured for this provider.');
    const event = await adapter.verifyAndNormalize(input);
    if (!event || typeof event !== 'object' || Array.isArray(event) || event.providerId !== providerId) {
      throw new ProviderAdapterError('invalid_adapter_result', 'Provider adapter returned an invalid or mismatched event.');
    }
    return event;
  }
}
