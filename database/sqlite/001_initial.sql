-- SQLite schema for the local, persistent TAKECASH API.
-- This migration creates no users, providers, events, contests, prizes or payments.
-- No raw provider payloads, bank details, or payment credentials are stored.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  pseudonym TEXT,
  password_salt BLOB NOT NULL,
  password_hash BLOB NOT NULL,
  password_n INTEGER NOT NULL CHECK (password_n >= 16384),
  password_r INTEGER NOT NULL CHECK (password_r >= 8),
  password_p INTEGER NOT NULL CHECK (password_p >= 1),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'review', 'suspended', 'closed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(trim(email)) BETWEEN 3 AND 254),
  CHECK (pseudonym IS NULL OR length(trim(pseudonym)) BETWEEN 1 AND 40)
);

CREATE TABLE auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  revoked_at TEXT,
  CHECK (expires_at > created_at)
);
CREATE INDEX auth_sessions_user_expiry_idx ON auth_sessions (user_id, expires_at);
CREATE INDEX auth_sessions_expiry_idx ON auth_sessions (expires_at) WHERE revoked_at IS NULL;

CREATE TABLE advertising_providers (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'candidate' CHECK (state IN ('candidate', 'review', 'approved', 'disabled')),
  rewarded_traffic_authorized_at TEXT,
  cash_rewards_authorized_at TEXT,
  approved_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TEXT,
  created_at TEXT NOT NULL,
  CHECK (length(trim(display_name)) BETWEEN 1 AND 100)
);
-- No provider rows are seeded. An approved provider still requires an independently reviewed integration.

CREATE TABLE leaderboard_contests (
  id TEXT PRIMARY KEY,
  cycle_number INTEGER NOT NULL UNIQUE CHECK (cycle_number > 0),
  target_video_ads INTEGER NOT NULL DEFAULT 1500000 CHECK (target_video_ads = 1500000),
  validated_video_ads INTEGER NOT NULL DEFAULT 0 CHECK (validated_video_ads BETWEEN 0 AND target_video_ads),
  phase TEXT NOT NULL DEFAULT 'active' CHECK (phase IN ('active', 'provisional', 'finalized')),
  started_at TEXT NOT NULL,
  target_reached_at TEXT,
  review_ends_at TEXT,
  finalized_at TEXT,
  created_at TEXT NOT NULL,
  CHECK (
    (phase = 'active' AND target_reached_at IS NULL AND review_ends_at IS NULL AND finalized_at IS NULL)
    OR (phase = 'provisional' AND validated_video_ads = target_video_ads AND target_reached_at IS NOT NULL AND review_ends_at IS NOT NULL AND finalized_at IS NULL)
    OR (phase = 'finalized' AND validated_video_ads = target_video_ads AND target_reached_at IS NOT NULL AND review_ends_at IS NOT NULL AND finalized_at IS NOT NULL)
  )
);
CREATE UNIQUE INDEX leaderboard_one_open_cycle_idx
  ON leaderboard_contests ((1)) WHERE phase IN ('active', 'provisional');

-- Accepted rows represent a verified, completed video event only. Survey rows
-- may be stored for reconciliation but cannot affect the video counter.
CREATE TABLE contest_ad_events (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  provider_id TEXT NOT NULL REFERENCES advertising_providers(id) ON DELETE RESTRICT,
  external_event_id TEXT NOT NULL,
  external_conversion_id TEXT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('video_ad', 'survey')),
  state TEXT NOT NULL CHECK (state IN ('accepted', 'rejected')),
  completed_at TEXT,
  provider_confirmed_at TEXT,
  signature_verified_at TEXT,
  payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256) = 64),
  accepted_at TEXT,
  rejection_code TEXT,
  received_at TEXT NOT NULL,
  UNIQUE (provider_id, external_event_id),
  CHECK (
    state <> 'accepted' OR (
      kind = 'video_ad' AND completed_at IS NOT NULL
      AND provider_confirmed_at IS NOT NULL AND signature_verified_at IS NOT NULL
      AND accepted_at IS NOT NULL
    )
  )
);
CREATE INDEX contest_ad_events_cycle_time_idx ON contest_ad_events (contest_id, accepted_at DESC) WHERE state = 'accepted';
CREATE INDEX contest_ad_events_user_idx ON contest_ad_events (user_id, contest_id, accepted_at DESC);

CREATE TABLE contest_participants (
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  validated_video_ads INTEGER NOT NULL DEFAULT 0 CHECK (validated_video_ads >= 0),
  last_counted_at TEXT NOT NULL,
  PRIMARY KEY (contest_id, user_id)
);
CREATE INDEX contest_participants_ranking_idx
  ON contest_participants (contest_id, validated_video_ads DESC, last_counted_at, user_id);

CREATE TABLE leaderboard_snapshots (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('provisional', 'final')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  supersedes_snapshot_id TEXT REFERENCES leaderboard_snapshots(id) ON DELETE RESTRICT,
  generated_at TEXT NOT NULL,
  generated_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  rules_version TEXT NOT NULL,
  UNIQUE (contest_id, kind, revision)
);

CREATE TABLE leaderboard_snapshot_rows (
  snapshot_id TEXT NOT NULL REFERENCES leaderboard_snapshots(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 100),
  pseudonym_snapshot TEXT NOT NULL,
  validated_video_ads INTEGER NOT NULL CHECK (validated_video_ads >= 0),
  prize_cents INTEGER NOT NULL CHECK (prize_cents = CASE
    WHEN position = 1 THEN 105000
    WHEN position = 2 THEN 52500
    WHEN position = 3 THEN 28000
    WHEN position BETWEEN 4 AND 10 THEN 7000
    WHEN position BETWEEN 11 AND 20 THEN 3500
    WHEN position BETWEEN 21 AND 50 THEN 1400
    ELSE 700
  END),
  tie_break_at TEXT NOT NULL,
  PRIMARY KEY (snapshot_id, position),
  UNIQUE (snapshot_id, user_id)
);

CREATE TABLE contest_funding (
  contest_id TEXT PRIMARY KEY REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  budget_required_cents INTEGER NOT NULL DEFAULT 346500 CHECK (budget_required_cents = 346500),
  funds_verified_cents INTEGER NOT NULL DEFAULT 0 CHECK (funds_verified_cents >= 0),
  funds_available_cents INTEGER NOT NULL DEFAULT 0 CHECK (funds_available_cents >= 0),
  funds_reserved_cents INTEGER NOT NULL DEFAULT 0 CHECK (funds_reserved_cents >= 0),
  verified_at TEXT,
  verified_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  updated_at TEXT NOT NULL,
  CHECK (funds_available_cents + funds_reserved_cents <= funds_verified_cents)
);

CREATE TABLE contest_payouts (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  final_snapshot_id TEXT NOT NULL REFERENCES leaderboard_snapshots(id) ON DELETE RESTRICT,
  position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 100),
  amount_cents INTEGER NOT NULL CHECK (amount_cents = CASE
    WHEN position = 1 THEN 105000
    WHEN position = 2 THEN 52500
    WHEN position = 3 THEN 28000
    WHEN position BETWEEN 4 AND 10 THEN 7000
    WHEN position BETWEEN 11 AND 20 THEN 3500
    WHEN position BETWEEN 21 AND 50 THEN 1400
    ELSE 700
  END),
  state TEXT NOT NULL DEFAULT 'pending_verification' CHECK (state IN ('pending_verification', 'validated', 'waiting_funds', 'processing', 'paid', 'blocked')),
  reason TEXT,
  provider_reference TEXT,
  payment_confirmed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (final_snapshot_id, user_id),
  UNIQUE (final_snapshot_id, position),
  CHECK (state <> 'paid' OR (payment_confirmed_at IS NOT NULL AND provider_reference IS NOT NULL))
);

CREATE TABLE contest_payout_history (
  id TEXT PRIMARY KEY,
  payout_id TEXT NOT NULL REFERENCES contest_payouts(id) ON DELETE RESTRICT,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  actor_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  from_state TEXT,
  to_state TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  provider_reference TEXT,
  reason TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE INDEX contest_payout_history_cycle_idx ON contest_payout_history (contest_id, occurred_at DESC);

CREATE TABLE contest_disputes (
  id TEXT PRIMARY KEY,
  public_reference TEXT NOT NULL UNIQUE,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  related_event_id TEXT REFERENCES contest_ad_events(id) ON DELETE RESTRICT,
  category TEXT NOT NULL CHECK (length(trim(category)) BETWEEN 1 AND 60),
  message TEXT NOT NULL CHECK (length(trim(message)) BETWEEN 5 AND 2000),
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'investigating', 'resolved', 'rejected')),
  assigned_to_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  resolution TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX contest_disputes_review_idx ON contest_disputes (state, created_at);

CREATE TABLE contest_counter_adjustments (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  delta_video_ads INTEGER NOT NULL CHECK (delta_video_ads <> 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) >= 8),
  source_event_id TEXT NOT NULL UNIQUE REFERENCES contest_ad_events(id) ON DELETE RESTRICT,
  actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);

-- Minimal operational audit: never put passwords, session tokens, provider
-- payloads, bank details or full IP addresses in this table.
CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT,
  reason TEXT NOT NULL,
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX audit_log_target_idx ON audit_log (target_kind, target_id, created_at DESC);

CREATE TRIGGER contest_ad_events_no_update
  BEFORE UPDATE ON contest_ad_events
  BEGIN SELECT RAISE(ABORT, 'ad events are append-only'); END;
CREATE TRIGGER contest_ad_events_no_delete
  BEFORE DELETE ON contest_ad_events
  BEGIN SELECT RAISE(ABORT, 'ad events are append-only'); END;
CREATE TRIGGER contest_adjustments_no_update
  BEFORE UPDATE ON contest_counter_adjustments
  BEGIN SELECT RAISE(ABORT, 'counter adjustments are append-only'); END;
CREATE TRIGGER contest_adjustments_no_delete
  BEFORE DELETE ON contest_counter_adjustments
  BEGIN SELECT RAISE(ABORT, 'counter adjustments are append-only'); END;
CREATE TRIGGER leaderboard_snapshots_no_update
  BEFORE UPDATE ON leaderboard_snapshots
  BEGIN SELECT RAISE(ABORT, 'leaderboard snapshots are append-only'); END;
CREATE TRIGGER leaderboard_snapshots_no_delete
  BEFORE DELETE ON leaderboard_snapshots
  BEGIN SELECT RAISE(ABORT, 'leaderboard snapshots are append-only'); END;
CREATE TRIGGER leaderboard_snapshot_rows_no_update
  BEFORE UPDATE ON leaderboard_snapshot_rows
  BEGIN SELECT RAISE(ABORT, 'leaderboard snapshot rows are append-only'); END;
CREATE TRIGGER leaderboard_snapshot_rows_no_delete
  BEFORE DELETE ON leaderboard_snapshot_rows
  BEGIN SELECT RAISE(ABORT, 'leaderboard snapshot rows are append-only'); END;
CREATE TRIGGER contest_payout_history_no_update
  BEFORE UPDATE ON contest_payout_history
  BEGIN SELECT RAISE(ABORT, 'payout history is append-only'); END;
CREATE TRIGGER contest_payout_history_no_delete
  BEFORE DELETE ON contest_payout_history
  BEGIN SELECT RAISE(ABORT, 'payout history is append-only'); END;
CREATE TRIGGER audit_log_no_update
  BEFORE UPDATE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER audit_log_no_delete
  BEFORE DELETE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER payout_identity_immutable
  BEFORE UPDATE OF contest_id, user_id, final_snapshot_id, position, amount_cents ON contest_payouts
  BEGIN SELECT RAISE(ABORT, 'payout identity and fixed amount are immutable'); END;
CREATE TRIGGER payout_no_delete
  BEFORE DELETE ON contest_payouts
  BEGIN SELECT RAISE(ABORT, 'payout records cannot be deleted'); END;
