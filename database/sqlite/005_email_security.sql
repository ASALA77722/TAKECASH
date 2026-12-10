-- Provider-neutral security email support. Bearer tokens remain only as hashes
-- in auth tables; the delivery queue is intentionally memory-only.

CREATE TABLE auth_email_change_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  new_email TEXT NOT NULL COLLATE NOCASE
    CHECK (length(trim(new_email)) BETWEEN 3 AND 254),
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX auth_email_change_pending_user_idx
  ON auth_email_change_tokens (user_id) WHERE consumed_at IS NULL;
CREATE INDEX auth_email_change_expiry_idx
  ON auth_email_change_tokens (expires_at) WHERE consumed_at IS NULL;

-- Delivery telemetry stores only keyed recipient/provider identifiers and
-- normalized outcomes: never addresses, message bodies, URLs or bearer tokens.
CREATE TABLE email_delivery_events (
  id TEXT PRIMARY KEY,
  recipient_hash TEXT NOT NULL CHECK (length(recipient_hash) = 64),
  template_key TEXT NOT NULL CHECK (template_key IN (
    'email_verification', 'password_reset', 'sensitive_login',
    'password_changed', 'security_settings_changed', 'admin_important'
  )),
  status TEXT NOT NULL CHECK (status IN (
    'queued', 'accepted', 'deferred', 'failed', 'delivered',
    'bounced', 'complained', 'suppressed', 'unconfigured'
  )),
  attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 0 AND 5),
  error_code TEXT CHECK (error_code IS NULL OR length(error_code) BETWEEN 1 AND 48),
  provider_message_hash TEXT CHECK (provider_message_hash IS NULL OR length(provider_message_hash) = 64),
  provider_event_hash TEXT UNIQUE CHECK (provider_event_hash IS NULL OR length(provider_event_hash) = 64),
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX email_delivery_events_recent_idx
  ON email_delivery_events (created_at DESC, id DESC);
CREATE INDEX email_delivery_events_recipient_idx
  ON email_delivery_events (recipient_hash, created_at DESC);
CREATE TRIGGER email_delivery_events_no_update
  BEFORE UPDATE ON email_delivery_events
  BEGIN SELECT RAISE(ABORT, 'email delivery history is append-only'); END;
CREATE TRIGGER email_delivery_events_no_delete
  BEFORE DELETE ON email_delivery_events
  BEGIN SELECT RAISE(ABORT, 'email delivery history is append-only'); END;

-- Hard bounces and complaints suppress future sends. Provider events must be
-- signature-verified by the future adapter before they reach this table.
CREATE TABLE email_recipient_suppressions (
  recipient_hash TEXT PRIMARY KEY CHECK (length(recipient_hash) = 64),
  reason TEXT NOT NULL CHECK (reason IN ('hard_bounce', 'complaint', 'manual')),
  provider_event_hash TEXT NOT NULL UNIQUE CHECK (length(provider_event_hash) = 64),
  created_at TEXT NOT NULL
);
CREATE TRIGGER email_recipient_suppressions_no_update
  BEFORE UPDATE ON email_recipient_suppressions
  BEGIN SELECT RAISE(ABORT, 'email recipient suppressions are append-only'); END;
CREATE TRIGGER email_recipient_suppressions_no_delete
  BEFORE DELETE ON email_recipient_suppressions
  BEGIN SELECT RAISE(ABORT, 'email recipient suppressions are append-only'); END;
