-- Additive authentication hardening. Existing schema, contests, snapshots,
-- financial rows, prize rules and historical records are deliberately unchanged.

ALTER TABLE users ADD COLUMN email_verified_at TEXT;
-- Existing accounts retain access without falsely claiming their addresses were
-- verified; only newly registered accounts must confirm before sign-in.
ALTER TABLE users ADD COLUMN email_verification_required INTEGER NOT NULL DEFAULT 0
  CHECK (email_verification_required IN (0, 1));
ALTER TABLE auth_sessions ADD COLUMN user_agent_hash TEXT;
ALTER TABLE auth_sessions ADD COLUMN last_mfa_verified_at TEXT;

-- Force all previously issued administrator sessions to be re-established
-- through the new MFA gate. Member sessions remain untouched.
UPDATE auth_sessions
SET revoked_at = COALESCE(revoked_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
WHERE user_id IN (SELECT id FROM users WHERE role = 'admin') AND revoked_at IS NULL;

CREATE TABLE auth_security_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('email_verification', 'password_recovery')),
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  CHECK (expires_at > created_at)
);
CREATE INDEX auth_security_tokens_user_idx
  ON auth_security_tokens (user_id, purpose, created_at DESC);
CREATE INDEX auth_security_tokens_expiry_idx
  ON auth_security_tokens (expires_at) WHERE consumed_at IS NULL;

-- TOTP seeds are AES-256-GCM ciphertext. The encryption key is supplied by the
-- operator at runtime and is never stored in SQLite or returned by the API.
CREATE TABLE admin_mfa_credentials (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_ciphertext BLOB NOT NULL,
  secret_iv BLOB NOT NULL CHECK (length(secret_iv) = 12),
  secret_tag BLOB NOT NULL CHECK (length(secret_tag) = 16),
  enabled_at TEXT,
  last_totp_counter INTEGER NOT NULL DEFAULT -1 CHECK (last_totp_counter >= -1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE admin_mfa_pending_enrollments (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_ciphertext BLOB NOT NULL,
  secret_iv BLOB NOT NULL CHECK (length(secret_iv) = 12),
  secret_tag BLOB NOT NULL CHECK (length(secret_tag) = 16),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  CHECK (expires_at > created_at)
);

-- Recovery codes have at least 128 bits of entropy and only their SHA-256
-- hashes are persisted. A used code cannot be reused.
CREATE TABLE admin_mfa_recovery_codes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL CHECK (length(code_hash) = 64),
  created_at TEXT NOT NULL,
  used_at TEXT,
  PRIMARY KEY (user_id, code_hash)
);
CREATE INDEX admin_mfa_recovery_codes_unused_idx
  ON admin_mfa_recovery_codes (user_id, created_at) WHERE used_at IS NULL;

-- Short-lived pre-authentication challenges never grant an application session.
CREATE TABLE auth_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_type TEXT NOT NULL CHECK (challenge_type IN ('admin_mfa_login', 'admin_mfa_enroll')),
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  CHECK (expires_at > created_at)
);
CREATE INDEX auth_challenges_user_idx
  ON auth_challenges (user_id, challenge_type, created_at DESC);
CREATE INDEX auth_challenges_expiry_idx
  ON auth_challenges (expires_at) WHERE consumed_at IS NULL;

-- Persistent, privacy-minimised rate-limit counters. Keys are HMACs, not IPs
-- or e-mail addresses, and counters survive a process restart.
CREATE TABLE auth_rate_limits (
  scope TEXT NOT NULL CHECK (length(scope) BETWEEN 1 AND 40),
  key_hash TEXT NOT NULL CHECK (length(key_hash) = 64),
  window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts >= 1),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (scope, key_hash)
);
CREATE INDEX auth_rate_limits_updated_idx ON auth_rate_limits (updated_at);

-- A short-lived, one-use server nonce plus minimum dwell time and a honeypot
-- slow casual scripts without an external CAPTCHA or third-party tracker.
CREATE TABLE registration_challenges (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  source_hash TEXT NOT NULL CHECK (length(source_hash) = 64),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  CHECK (expires_at > created_at)
);
CREATE INDEX registration_challenges_expiry_idx
  ON registration_challenges (expires_at) WHERE consumed_at IS NULL;

-- Security telemetry stores only keyed fingerprints and fixed event codes; it
-- must never contain passwords, raw tokens, e-mail addresses or full IPs.
CREATE TABLE security_events (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (length(event_type) BETWEEN 1 AND 80),
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  source_hash TEXT CHECK (source_hash IS NULL OR length(source_hash) = 64),
  subject_hash TEXT CHECK (subject_hash IS NULL OR length(subject_hash) = 64),
  user_agent_hash TEXT CHECK (user_agent_hash IS NULL OR length(user_agent_hash) = 64),
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX security_events_recent_idx ON security_events (created_at DESC, id DESC);
CREATE INDEX security_events_actor_idx ON security_events (actor_user_id, created_at DESC);
CREATE TRIGGER security_events_no_update
  BEFORE UPDATE ON security_events
  BEGIN SELECT RAISE(ABORT, 'security event history is append-only'); END;
CREATE TRIGGER security_events_no_delete
  BEFORE DELETE ON security_events
  BEGIN SELECT RAISE(ABORT, 'security event history is append-only'); END;
