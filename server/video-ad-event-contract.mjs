// Provider-neutral canonical lifecycle states. This is an internal adapter contract,
// not an HTTP endpoint or a provider protocol; a future adapter must verify the
// actual S2S signature and replay controls before calling the persistence service.
export const VIDEO_AD_LIFECYCLE_STATES = Object.freeze([
  'started',
  'completed',
  'validated',
  'rejected',
  'cancelled',
]);

const allowedTransitions = Object.freeze({
  started: Object.freeze(['completed', 'rejected', 'cancelled']),
  completed: Object.freeze(['validated', 'rejected', 'cancelled']),
  validated: Object.freeze(['cancelled']),
  rejected: Object.freeze([]),
  cancelled: Object.freeze([]),
});

export function canTransitionVideoAdState(from, to) {
  return Boolean(allowedTransitions[from]?.includes(to));
}

function timestamp(value) {
  return typeof value === 'string' ? Date.parse(value) : Number.NaN;
}

/** Validate only the normalized envelope after a trusted server adapter has
 * already performed provider-specific authentication. This function does not
 * verify a cryptographic signature by itself. */
export function validateVerifiedVideoAdEvent(event, now = Date.now()) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    return { ok: false, reason: 'invalid_event' };
  }
  if (event.kind !== undefined && event.kind !== 'video_ad') {
    return { ok: false, reason: 'not_video_ad' };
  }
  if (!VIDEO_AD_LIFECYCLE_STATES.includes(event.state)) {
    return { ok: false, reason: 'invalid_state' };
  }
  for (const key of ['providerId', 'userId', 'externalAttemptId', 'externalEventId']) {
    if (typeof event[key] !== 'string' || event[key].trim().length < 1 || event[key].trim().length > 200
      || /[\u0000-\u001f\u007f]/.test(event[key].trim())) {
      return { ok: false, reason: 'missing_identity' };
    }
  }
  const digest = typeof event.payloadSha256 === 'string' ? event.payloadSha256.toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(digest)) return { ok: false, reason: 'missing_payload_digest' };

  const occurredAt = timestamp(event.providerOccurredAt);
  const signatureVerifiedAt = timestamp(event.signatureVerifiedAt);
  if (!Number.isFinite(occurredAt) || !Number.isFinite(signatureVerifiedAt)
    || occurredAt > now || signatureVerifiedAt > now || signatureVerifiedAt < occurredAt) {
    return { ok: false, reason: 'invalid_timestamp' };
  }

  let providerConfirmedAt = null;
  let externalConversionId = null;
  if (event.state === 'validated') {
    externalConversionId = typeof event.externalConversionId === 'string' ? event.externalConversionId.trim() : '';
    if (externalConversionId.length < 1 || externalConversionId.length > 200
      || /[\u0000-\u001f\u007f]/.test(externalConversionId)) {
      return { ok: false, reason: 'missing_conversion_identity' };
    }
    providerConfirmedAt = timestamp(event.providerConfirmedAt);
    if (!Number.isFinite(providerConfirmedAt) || providerConfirmedAt > now
      || providerConfirmedAt < occurredAt || signatureVerifiedAt < providerConfirmedAt) {
      return { ok: false, reason: 'not_server_verified' };
    }
  }
  if (event.state === 'rejected' || event.state === 'cancelled') {
    const reason = typeof event.reason === 'string' ? event.reason.trim() : '';
    const rejectionCode = typeof event.rejectionCode === 'string' ? event.rejectionCode.trim() : '';
    if (!reason && !rejectionCode) return { ok: false, reason: 'missing_outcome_reason' };
    if (reason.length > 240 || rejectionCode.length > 80) return { ok: false, reason: 'invalid_outcome_reason' };
  }
  if (event.rejectionCode != null && (typeof event.rejectionCode !== 'string' || event.rejectionCode.trim().length > 80)) {
    return { ok: false, reason: 'invalid_rejection_code' };
  }

  return {
    ok: true,
    event: {
      ...event,
      providerId: event.providerId.trim(),
      userId: event.userId.trim(),
      externalAttemptId: event.externalAttemptId.trim(),
      externalEventId: event.externalEventId.trim(),
      externalConversionId,
      payloadSha256: digest,
      occurredAt,
      signatureVerifiedAt,
      providerConfirmedAt,
      reason: typeof event.reason === 'string' ? event.reason.trim() : '',
      rejectionCode: typeof event.rejectionCode === 'string' ? event.rejectionCode.trim() : '',
    },
  };
}
