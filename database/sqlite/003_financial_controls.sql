-- Additive provider-conversion idempotence and auditable financial controls.
-- Existing rows are preserved. No provider, secret, revenue, reconciliation, or
-- payment is seeded by this migration.

CREATE TABLE provider_conversion_claims (
  provider_id TEXT NOT NULL REFERENCES advertising_providers(id) ON DELETE RESTRICT,
  external_conversion_id TEXT NOT NULL CHECK (length(trim(external_conversion_id)) BETWEEN 1 AND 200),
  source_event_id TEXT NOT NULL UNIQUE REFERENCES contest_ad_events(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  claimed_at TEXT NOT NULL,
  PRIMARY KEY (provider_id, external_conversion_id)
);
-- Preserve the first unique conversion identity for existing accepted rows.
-- Ambiguous historical duplicates and missing identities remain untouched and
-- are surfaced for human review by the financial/admin overview.
INSERT INTO provider_conversion_claims (provider_id, external_conversion_id, source_event_id, claimed_at)
SELECT events.provider_id, events.external_conversion_id, events.id, COALESCE(events.accepted_at, events.received_at)
FROM contest_ad_events AS events
WHERE events.kind = 'video_ad' AND events.state = 'accepted'
  AND events.external_conversion_id IS NOT NULL
  AND length(trim(events.external_conversion_id)) BETWEEN 1 AND 200
  AND NOT EXISTS (
    SELECT 1 FROM contest_ad_events AS duplicate
    WHERE duplicate.provider_id = events.provider_id
      AND duplicate.external_conversion_id = events.external_conversion_id
      AND duplicate.kind = 'video_ad' AND duplicate.state = 'accepted'
      AND duplicate.id <> events.id
  );
CREATE TRIGGER provider_conversion_claims_no_update
  BEFORE UPDATE ON provider_conversion_claims
  BEGIN SELECT RAISE(ABORT, 'provider conversion claims are immutable'); END;
CREATE TRIGGER provider_conversion_claims_no_delete
  BEFORE DELETE ON provider_conversion_claims
  BEGIN SELECT RAISE(ABORT, 'provider conversion claims are immutable'); END;
CREATE TRIGGER accepted_video_event_requires_conversion_claim
  BEFORE INSERT ON contest_ad_events
  WHEN NEW.kind = 'video_ad' AND NEW.state = 'accepted'
    AND NOT EXISTS (
      SELECT 1 FROM provider_conversion_claims
      WHERE provider_id = NEW.provider_id AND external_conversion_id = NEW.external_conversion_id
        AND source_event_id = NEW.id
    )
  BEGIN SELECT RAISE(ABORT, 'accepted video event requires a unique provider conversion claim'); END;

ALTER TABLE video_ad_revenue_entries ADD COLUMN idempotency_key TEXT;
ALTER TABLE video_ad_revenue_entries ADD COLUMN external_reference TEXT;
CREATE UNIQUE INDEX video_ad_revenue_idempotency_idx
  ON video_ad_revenue_entries (provider_id, stage, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX video_ad_revenue_original_source_idx
  ON video_ad_revenue_entries (provider_id, stage, external_reference)
  WHERE entry_type = 'original' AND external_reference IS NOT NULL;
CREATE UNIQUE INDEX video_ad_revenue_adjustment_source_idx
  ON video_ad_revenue_entries (provider_id, stage, external_reference)
  WHERE entry_type IN ('correction', 'cancellation') AND external_reference IS NOT NULL;
CREATE TRIGGER video_ad_revenue_new_entry_identity_required
  BEFORE INSERT ON video_ad_revenue_entries
  WHEN NEW.idempotency_key IS NULL OR length(trim(NEW.idempotency_key)) NOT BETWEEN 1 AND 200
    OR NEW.external_reference IS NULL OR length(trim(NEW.external_reference)) NOT BETWEEN 1 AND 200
  BEGIN SELECT RAISE(ABORT, 'new revenue entries require provider idempotency and source references'); END;
CREATE TRIGGER video_ad_revenue_attempt_provider_match
  BEFORE INSERT ON video_ad_revenue_entries
  WHEN NOT EXISTS (
    SELECT 1 FROM video_ad_attempts AS attempts
    WHERE attempts.id = NEW.attempt_id AND attempts.provider_id = NEW.provider_id
      AND attempts.contest_id IS NOT NULL
  )
  BEGIN SELECT RAISE(ABORT, 'revenue entry must match a provider attempt bound to a contest'); END;
CREATE TRIGGER video_ad_revenue_stage_requires_validated_attempt
  BEFORE INSERT ON video_ad_revenue_entries
  WHEN NEW.entry_type = 'original' AND (
    (NEW.stage = 'estimated' AND NOT EXISTS (
      SELECT 1 FROM video_ad_attempts AS attempts
      WHERE attempts.id = NEW.attempt_id AND attempts.state IN ('completed', 'validated')
    ))
    OR (NEW.stage = 'confirmed' AND NOT EXISTS (
      SELECT 1 FROM video_ad_attempts AS attempts
      JOIN contest_ad_events AS events
        ON events.id = attempts.counted_event_id AND events.provider_id = attempts.provider_id
       AND events.state = 'accepted' AND events.kind = 'video_ad'
      WHERE attempts.id = NEW.attempt_id AND attempts.provider_id = NEW.provider_id
        AND attempts.state = 'validated'
        AND NOT EXISTS (SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = events.id)
        AND NOT EXISTS (SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = events.id)
    ))
  )
  BEGIN SELECT RAISE(ABORT, 'revenue stage requires a completed or currently validated ad attempt'); END;
CREATE TRIGGER video_ad_revenue_collected_requires_reconciliation
  BEFORE INSERT ON video_ad_revenue_entries
  WHEN NEW.stage = 'collected'
  BEGIN SELECT RAISE(ABORT, 'collected revenue must be backed by a financial reconciliation'); END;
CREATE TRIGGER video_ad_revenue_adjustment_must_reference_original
  BEFORE INSERT ON video_ad_revenue_entries
  WHEN NEW.entry_type IN ('correction', 'cancellation') AND NOT EXISTS (
    SELECT 1 FROM video_ad_revenue_entries AS source
    WHERE source.id = NEW.source_entry_id AND source.entry_type = 'original'
  )
  BEGIN SELECT RAISE(ABORT, 'revenue correction must reference an original entry'); END;
CREATE TRIGGER video_ad_revenue_adjustment_nonnegative
  BEFORE INSERT ON video_ad_revenue_entries
  WHEN NEW.entry_type IN ('correction', 'cancellation')
    AND NEW.amount_minor_units + COALESCE((
      SELECT SUM(existing.amount_minor_units) FROM video_ad_revenue_entries AS existing
      WHERE existing.id = NEW.source_entry_id OR existing.source_entry_id = NEW.source_entry_id
    ), 0) < 0
  BEGIN SELECT RAISE(ABORT, 'revenue adjustment cannot reduce a source below zero'); END;

CREATE TABLE contest_financial_reconciliations (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  provider_id TEXT NOT NULL REFERENCES advertising_providers(id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency_code TEXT NOT NULL DEFAULT 'EUR' CHECK (currency_code = 'EUR'),
  external_reference TEXT NOT NULL CHECK (length(trim(external_reference)) BETWEEN 1 AND 200),
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 200),
  submitted_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  submitted_at TEXT NOT NULL,
  UNIQUE (provider_id, external_reference),
  UNIQUE (provider_id, idempotency_key)
);
CREATE INDEX contest_financial_reconciliations_cycle_idx
  ON contest_financial_reconciliations (contest_id, submitted_at DESC);
CREATE TRIGGER financial_reconciliation_requires_admin_and_approved_provider
  BEFORE INSERT ON contest_financial_reconciliations
  WHEN NOT EXISTS (
    SELECT 1 FROM users AS submitter
    JOIN advertising_providers AS provider ON provider.id = NEW.provider_id
    WHERE submitter.id = NEW.submitted_by_user_id AND submitter.role = 'admin' AND submitter.state = 'active'
      AND provider.state IN ('approved', 'disabled', 'review')
      AND provider.approved_by_user_id IS NOT NULL AND provider.approved_at IS NOT NULL
      AND provider.rewarded_traffic_authorized_at IS NOT NULL AND provider.cash_rewards_authorized_at IS NOT NULL
  )
  BEGIN SELECT RAISE(ABORT, 'financial reconciliation requires an active admin and previously approved provider'); END;
CREATE TABLE contest_financial_evidence (
  id TEXT PRIMARY KEY,
  reconciliation_id TEXT NOT NULL REFERENCES contest_financial_reconciliations(id) ON DELETE RESTRICT,
  revision INTEGER NOT NULL CHECK (revision > 0),
  evidence_reference TEXT NOT NULL CHECK (length(trim(evidence_reference)) BETWEEN 1 AND 500),
  evidence_sha256 TEXT NOT NULL CHECK (
    length(evidence_sha256) = 64 AND evidence_sha256 NOT GLOB '*[^a-f0-9]*'
  ),
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 200),
  revision_reason TEXT NOT NULL CHECK (length(trim(revision_reason)) BETWEEN 8 AND 240),
  submitted_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  submitted_at TEXT NOT NULL,
  UNIQUE (reconciliation_id, revision),
  UNIQUE (reconciliation_id, idempotency_key)
);
CREATE TRIGGER financial_evidence_requires_active_admin
  BEFORE INSERT ON contest_financial_evidence
  WHEN NOT EXISTS (
    SELECT 1 FROM users
    WHERE id = NEW.submitted_by_user_id AND role = 'admin' AND state = 'active'
  )
  BEGIN SELECT RAISE(ABORT, 'financial evidence requires an active administrator'); END;
CREATE INDEX contest_financial_evidence_latest_idx
  ON contest_financial_evidence (reconciliation_id, revision DESC);
CREATE TABLE contest_financial_reconciliation_reviews (
  id TEXT PRIMARY KEY,
  reconciliation_id TEXT NOT NULL REFERENCES contest_financial_reconciliations(id) ON DELETE RESTRICT,
  evidence_id TEXT NOT NULL UNIQUE REFERENCES contest_financial_evidence(id) ON DELETE RESTRICT,
  reviewer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 8 AND 240),
  reviewed_at TEXT NOT NULL
);
CREATE INDEX contest_financial_reviews_latest_idx
  ON contest_financial_reconciliation_reviews (reconciliation_id, reviewed_at DESC);
CREATE TRIGGER financial_evidence_cannot_replace_approved_receipt
  BEFORE INSERT ON contest_financial_evidence
  WHEN EXISTS (
    SELECT 1 FROM contest_financial_reconciliation_reviews
    WHERE reconciliation_id = NEW.reconciliation_id AND decision = 'approved'
  )
  BEGIN SELECT RAISE(ABORT, 'approved financial evidence cannot be replaced'); END;

CREATE TABLE contest_reward_funding_allocations (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  payout_id TEXT NOT NULL REFERENCES contest_payouts(id) ON DELETE RESTRICT,
  reconciliation_id TEXT NOT NULL REFERENCES contest_financial_reconciliations(id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 200),
  allocated_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  allocated_at TEXT NOT NULL,
  UNIQUE (payout_id, reconciliation_id)
);
CREATE INDEX contest_reward_funding_cycle_idx
  ON contest_reward_funding_allocations (contest_id, allocated_at DESC);
CREATE TRIGGER reward_funding_allocation_consistency
  BEFORE INSERT ON contest_reward_funding_allocations
  WHEN NOT EXISTS (
    SELECT 1 FROM contest_payouts AS payouts
    JOIN contest_financial_reconciliations AS reconciliations
      ON reconciliations.id = NEW.reconciliation_id AND reconciliations.contest_id = NEW.contest_id
    JOIN contest_financial_evidence AS evidence
      ON evidence.reconciliation_id = reconciliations.id
     AND evidence.revision = (SELECT MAX(latest.revision) FROM contest_financial_evidence AS latest WHERE latest.reconciliation_id = reconciliations.id)
    JOIN contest_financial_reconciliation_reviews AS reviews
      ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
    WHERE payouts.id = NEW.payout_id AND payouts.contest_id = NEW.contest_id
      AND payouts.state = 'waiting_funds'
  )
  BEGIN SELECT RAISE(ABORT, 'reward allocation requires a waiting payout and approved current evidence'); END;
CREATE TRIGGER reward_funding_allocation_limit
  BEFORE INSERT ON contest_reward_funding_allocations
  WHEN NEW.amount_cents + COALESCE((SELECT SUM(amount_cents) FROM contest_reward_funding_allocations WHERE reconciliation_id = NEW.reconciliation_id), 0)
    > (SELECT amount_cents FROM contest_financial_reconciliations WHERE id = NEW.reconciliation_id)
  BEGIN SELECT RAISE(ABORT, 'funding reconciliation is already fully allocated'); END;
CREATE TRIGGER reward_funding_payout_limit
  BEFORE INSERT ON contest_reward_funding_allocations
  WHEN NEW.amount_cents + COALESCE((SELECT SUM(amount_cents) FROM contest_reward_funding_allocations WHERE payout_id = NEW.payout_id), 0)
    > (SELECT amount_cents FROM contest_payouts WHERE id = NEW.payout_id)
  BEGIN SELECT RAISE(ABORT, 'funding allocations exceed the fixed reward'); END;
CREATE TRIGGER reward_funding_allocation_admin_actor
  BEFORE INSERT ON contest_reward_funding_allocations
  WHEN NOT EXISTS (
    SELECT 1 FROM users WHERE id = NEW.allocated_by_user_id AND role = 'admin' AND state = 'active'
  )
  BEGIN SELECT RAISE(ABORT, 'reward allocation requires an active administrator'); END;
CREATE TRIGGER contest_reward_funding_allocations_no_update
  BEFORE UPDATE ON contest_reward_funding_allocations
  BEGIN SELECT RAISE(ABORT, 'reward funding allocations are append-only'); END;
CREATE TRIGGER contest_reward_funding_allocations_no_delete
  BEFORE DELETE ON contest_reward_funding_allocations
  BEGIN SELECT RAISE(ABORT, 'reward funding allocations are append-only'); END;

CREATE TRIGGER contest_financial_evidence_no_update
  BEFORE UPDATE ON contest_financial_evidence
  BEGIN SELECT RAISE(ABORT, 'financial evidence references are append-only'); END;
CREATE TRIGGER contest_financial_evidence_no_delete
  BEFORE DELETE ON contest_financial_evidence
  BEGIN SELECT RAISE(ABORT, 'financial evidence references are append-only'); END;
CREATE TRIGGER contest_financial_reviews_validate_insert
  BEFORE INSERT ON contest_financial_reconciliation_reviews
  WHEN NOT EXISTS (
    SELECT 1 FROM contest_financial_evidence AS evidence
    JOIN contest_financial_reconciliations AS reconciliation ON reconciliation.id = evidence.reconciliation_id
    JOIN users AS submitter ON submitter.id = evidence.submitted_by_user_id
    JOIN users AS reviewer ON reviewer.id = NEW.reviewer_user_id
    WHERE evidence.id = NEW.evidence_id AND evidence.reconciliation_id = NEW.reconciliation_id
      AND evidence.revision = (SELECT MAX(latest.revision) FROM contest_financial_evidence AS latest WHERE latest.reconciliation_id = evidence.reconciliation_id)
      AND evidence.submitted_by_user_id <> NEW.reviewer_user_id
      AND reconciliation.submitted_by_user_id <> NEW.reviewer_user_id
      AND reviewer.role = 'admin' AND reviewer.state = 'active'
  )
  BEGIN SELECT RAISE(ABORT, 'financial review requires an active, independent administrator and current evidence'); END;
CREATE TRIGGER contest_financial_reviews_no_update
  BEFORE UPDATE ON contest_financial_reconciliation_reviews
  BEGIN SELECT RAISE(ABORT, 'financial reviews are append-only'); END;
CREATE TRIGGER contest_financial_reviews_no_delete
  BEFORE DELETE ON contest_financial_reconciliation_reviews
  BEGIN SELECT RAISE(ABORT, 'financial reviews are append-only'); END;
CREATE TRIGGER contest_financial_reconciliations_no_update
  BEFORE UPDATE ON contest_financial_reconciliations
  BEGIN SELECT RAISE(ABORT, 'financial reconciliation identity is immutable'); END;
CREATE TRIGGER contest_financial_reconciliations_no_delete
  BEFORE DELETE ON contest_financial_reconciliations
  BEGIN SELECT RAISE(ABORT, 'financial reconciliations cannot be deleted'); END;

CREATE TRIGGER payout_payment_processing_disabled_insert
  BEFORE INSERT ON contest_payouts
  WHEN NEW.state IN ('processing', 'paid')
  BEGIN SELECT RAISE(ABORT, 'payment processing is not implemented'); END;
CREATE TRIGGER payout_payment_processing_disabled_update
  BEFORE UPDATE OF state ON contest_payouts
  WHEN NEW.state IN ('processing', 'paid')
  BEGIN SELECT RAISE(ABORT, 'payment processing is not implemented'); END;
CREATE TRIGGER payout_funded_state_requires_allocations_insert
  BEFORE INSERT ON contest_payouts
  WHEN NEW.state = 'validated'
  BEGIN SELECT RAISE(ABORT, 'a new reward must start unfunded'); END;
CREATE TRIGGER payout_funded_state_requires_allocations
  BEFORE UPDATE OF state ON contest_payouts
  WHEN NEW.state = 'validated' AND OLD.state <> 'validated'
    AND COALESCE((SELECT SUM(amount_cents) FROM contest_reward_funding_allocations WHERE payout_id = NEW.id), 0) < NEW.amount_cents
  BEGIN SELECT RAISE(ABORT, 'reward cannot be marked funded without a full verified allocation'); END;
