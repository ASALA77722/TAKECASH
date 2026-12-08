-- Incremental video-only activity, revenue provenance, provider lifecycle, and
-- explicit human approval before a leaderboard can be finalized. The historical
-- 001 schema remains untouched; no existing users, sessions, or events are deleted.

-- Preserve any legacy non-video rows already stored, but refuse all new ones.
CREATE TRIGGER contest_ad_events_video_only_insert
  BEFORE INSERT ON contest_ad_events
  WHEN NEW.kind <> 'video_ad'
  BEGIN SELECT RAISE(ABORT, 'only video advertising events are supported'); END;

CREATE TABLE video_ad_attempts (
  id TEXT PRIMARY KEY,
  contest_id TEXT REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  provider_id TEXT NOT NULL REFERENCES advertising_providers(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  external_attempt_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('started', 'completed', 'validated', 'rejected', 'cancelled')),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  validated_at TEXT,
  rejected_at TEXT,
  cancelled_at TEXT,
  rejection_code TEXT,
  counted_event_id TEXT REFERENCES contest_ad_events(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (provider_id, external_attempt_id),
  CHECK (length(trim(external_attempt_id)) BETWEEN 1 AND 200),
  CHECK (
    (state = 'started' AND completed_at IS NULL AND validated_at IS NULL AND rejected_at IS NULL AND cancelled_at IS NULL AND counted_event_id IS NULL)
    OR (state = 'completed' AND completed_at IS NOT NULL AND validated_at IS NULL AND rejected_at IS NULL AND cancelled_at IS NULL AND counted_event_id IS NULL)
    OR (state = 'validated' AND completed_at IS NOT NULL AND validated_at IS NOT NULL AND rejected_at IS NULL AND cancelled_at IS NULL AND counted_event_id IS NOT NULL)
    OR (state = 'rejected' AND rejected_at IS NOT NULL AND cancelled_at IS NULL AND validated_at IS NULL AND counted_event_id IS NULL)
    OR (state = 'cancelled' AND cancelled_at IS NOT NULL AND rejected_at IS NULL)
  )
);
CREATE INDEX video_ad_attempts_user_idx ON video_ad_attempts (user_id, started_at DESC);
CREATE INDEX video_ad_attempts_state_idx ON video_ad_attempts (state, updated_at DESC);

-- Canonical lifecycle journal. Only hashes and verification timestamps are stored;
-- callback bodies and secrets are never persisted. External IDs are deduplicated.
CREATE TABLE video_ad_lifecycle_events (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL REFERENCES video_ad_attempts(id) ON DELETE RESTRICT,
  provider_id TEXT NOT NULL REFERENCES advertising_providers(id) ON DELETE RESTRICT,
  external_event_id TEXT,
  state TEXT NOT NULL CHECK (state IN ('started', 'completed', 'validated', 'rejected', 'cancelled')),
  origin TEXT NOT NULL CHECK (origin IN ('server', 'provider')),
  provider_occurred_at TEXT,
  received_at TEXT NOT NULL,
  signature_verified_at TEXT,
  provider_confirmed_at TEXT,
  payload_sha256 TEXT,
  rejection_code TEXT,
  reason TEXT,
  CHECK (
    (origin = 'server' AND external_event_id IS NULL AND signature_verified_at IS NULL AND payload_sha256 IS NULL)
    OR (origin = 'provider' AND external_event_id IS NOT NULL AND length(trim(external_event_id)) BETWEEN 1 AND 200
      AND signature_verified_at IS NOT NULL AND payload_sha256 IS NOT NULL AND length(payload_sha256) = 64)
  ),
  CHECK (state <> 'validated' OR (origin = 'provider' AND provider_confirmed_at IS NOT NULL)),
  CHECK (state NOT IN ('rejected', 'cancelled') OR length(trim(COALESCE(reason, rejection_code, ''))) >= 1),
  UNIQUE (provider_id, external_event_id)
);
CREATE INDEX video_ad_lifecycle_attempt_idx ON video_ad_lifecycle_events (attempt_id, received_at DESC);
CREATE INDEX video_ad_lifecycle_state_idx ON video_ad_lifecycle_events (state, received_at DESC);

CREATE TRIGGER video_ad_lifecycle_events_no_update
  BEFORE UPDATE ON video_ad_lifecycle_events
  BEGIN SELECT RAISE(ABORT, 'video ad lifecycle history is append-only'); END;
CREATE TRIGGER video_ad_lifecycle_events_no_delete
  BEFORE DELETE ON video_ad_lifecycle_events
  BEGIN SELECT RAISE(ABORT, 'video ad lifecycle history is append-only'); END;
CREATE TRIGGER video_ad_attempt_identity_immutable
  BEFORE UPDATE OF provider_id, user_id, external_attempt_id, started_at, created_at ON video_ad_attempts
  BEGIN SELECT RAISE(ABORT, 'video ad attempt identity is immutable'); END;
CREATE TRIGGER video_ad_attempt_contest_immutable
  BEFORE UPDATE OF contest_id ON video_ad_attempts
  WHEN OLD.contest_id IS NOT NULL AND NEW.contest_id IS NOT OLD.contest_id
  BEGIN SELECT RAISE(ABORT, 'video ad attempt cannot be moved between contest cycles'); END;
CREATE TRIGGER video_ad_attempt_state_transition_guard
  BEFORE UPDATE OF state ON video_ad_attempts
  WHEN NOT (
    (OLD.state = 'started' AND NEW.state IN ('completed', 'rejected', 'cancelled'))
    OR (OLD.state = 'completed' AND NEW.state IN ('validated', 'rejected', 'cancelled'))
    OR (OLD.state = 'validated' AND NEW.state = 'cancelled')
  )
  BEGIN SELECT RAISE(ABORT, 'invalid video ad lifecycle transition'); END;

-- A provider cancellation after validation is a compensating entry, never an edit
-- to the accepted event. Human corrections continue to use the original adjustment table.
CREATE TABLE contest_ad_event_reversals (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  source_event_id TEXT NOT NULL UNIQUE REFERENCES contest_ad_events(id) ON DELETE RESTRICT,
  cancellation_event_id TEXT NOT NULL UNIQUE REFERENCES video_ad_lifecycle_events(id) ON DELETE RESTRICT,
  actor_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 240),
  created_at TEXT NOT NULL
);
CREATE INDEX contest_ad_event_reversals_cycle_idx ON contest_ad_event_reversals (contest_id, created_at DESC);
CREATE TRIGGER contest_ad_event_reversals_no_update
  BEFORE UPDATE ON contest_ad_event_reversals
  BEGIN SELECT RAISE(ABORT, 'video ad reversals are append-only'); END;
CREATE TRIGGER contest_ad_event_reversals_no_delete
  BEFORE DELETE ON contest_ad_event_reversals
  BEGIN SELECT RAISE(ABORT, 'video ad reversals are append-only'); END;
CREATE TRIGGER counter_adjustment_reversal_conflict
  BEFORE INSERT ON contest_counter_adjustments
  WHEN EXISTS (SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = NEW.source_event_id)
  BEGIN SELECT RAISE(ABORT, 'video ad event already has a provider cancellation'); END;
CREATE TRIGGER provider_reversal_adjustment_conflict
  BEFORE INSERT ON contest_ad_event_reversals
  WHEN EXISTS (SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = NEW.source_event_id)
  BEGIN SELECT RAISE(ABORT, 'video ad event already has a manual correction'); END;

-- Append-only amounts are minor units by currency and stage. Corrections and
-- cancellations carry signed deltas and a reason; they never credit a user wallet.
CREATE TABLE video_ad_revenue_entries (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL REFERENCES video_ad_attempts(id) ON DELETE RESTRICT,
  provider_id TEXT NOT NULL REFERENCES advertising_providers(id) ON DELETE RESTRICT,
  stage TEXT NOT NULL CHECK (stage IN ('estimated', 'confirmed', 'collected')),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('original', 'correction', 'cancellation')),
  amount_minor_units INTEGER NOT NULL,
  currency_code TEXT NOT NULL CHECK (currency_code GLOB '[A-Z][A-Z][A-Z]'),
  source_entry_id TEXT REFERENCES video_ad_revenue_entries(id) ON DELETE RESTRICT,
  reason TEXT,
  recorded_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  recorded_at TEXT NOT NULL,
  effective_at TEXT,
  CHECK (
    (entry_type = 'original' AND amount_minor_units >= 0 AND source_entry_id IS NULL AND reason IS NULL)
    OR (entry_type IN ('correction', 'cancellation') AND amount_minor_units <> 0
      AND source_entry_id IS NOT NULL AND length(trim(COALESCE(reason, ''))) BETWEEN 8 AND 240)
  ),
  CHECK (stage <> 'collected' OR entry_type <> 'original' OR effective_at IS NOT NULL)
);
CREATE INDEX video_ad_revenue_stage_idx ON video_ad_revenue_entries (stage, currency_code, recorded_at DESC);
CREATE INDEX video_ad_revenue_attempt_idx ON video_ad_revenue_entries (attempt_id, recorded_at DESC);
CREATE TRIGGER video_ad_revenue_source_match
  BEFORE INSERT ON video_ad_revenue_entries
  WHEN NEW.source_entry_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM video_ad_revenue_entries AS original
    WHERE original.id = NEW.source_entry_id AND original.attempt_id = NEW.attempt_id
      AND original.provider_id = NEW.provider_id AND original.stage = NEW.stage
      AND original.currency_code = NEW.currency_code
  )
  BEGIN SELECT RAISE(ABORT, 'revenue adjustment must reference the same attempt, provider, stage and currency'); END;
CREATE TRIGGER video_ad_revenue_entries_no_update
  BEFORE UPDATE ON video_ad_revenue_entries
  BEGIN SELECT RAISE(ABORT, 'video ad revenue history is append-only'); END;
CREATE TRIGGER video_ad_revenue_entries_no_delete
  BEFORE DELETE ON video_ad_revenue_entries
  BEGIN SELECT RAISE(ABORT, 'video ad revenue history is append-only'); END;

-- Expiry of the 24-hour contest window is necessary but not sufficient: a human
-- admin must approve the exact provisional snapshot before it can become final.
CREATE TABLE contest_finalization_reviews (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  provisional_snapshot_id TEXT NOT NULL REFERENCES leaderboard_snapshots(id) ON DELETE RESTRICT,
  reviewer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 8 AND 240),
  reviewed_at TEXT NOT NULL
);
CREATE INDEX contest_finalization_reviews_latest_idx
  ON contest_finalization_reviews (contest_id, provisional_snapshot_id, reviewed_at DESC, id DESC);
CREATE TRIGGER contest_finalization_reviews_no_update
  BEFORE UPDATE ON contest_finalization_reviews
  BEGIN SELECT RAISE(ABORT, 'human finalization reviews are append-only'); END;
CREATE TRIGGER contest_finalization_reviews_no_delete
  BEFORE DELETE ON contest_finalization_reviews
  BEGIN SELECT RAISE(ABORT, 'human finalization reviews are append-only'); END;
