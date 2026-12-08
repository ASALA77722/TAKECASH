function duration(env, name, fallback, { min, max, unitMs }) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback * unitMs;
  if (!/^[0-9]+$/.test(String(raw))) throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value * unitMs;
}

export function readEmailExpirationConfig(env = process.env) {
  return Object.freeze({
    verificationTtlMs: duration(env, 'TAKECASH_EMAIL_VERIFICATION_TTL_HOURS', 24, {
      min: 1, max: 168, unitMs: 60 * 60 * 1000,
    }),
    recoveryTtlMs: duration(env, 'TAKECASH_PASSWORD_RECOVERY_TTL_MINUTES', 60, {
      min: 5, max: 120, unitMs: 60 * 1000,
    }),
    emailChangeTtlMs: duration(env, 'TAKECASH_EMAIL_CHANGE_TTL_HOURS', 24, {
      min: 1, max: 72, unitMs: 60 * 60 * 1000,
    }),
  });
}
