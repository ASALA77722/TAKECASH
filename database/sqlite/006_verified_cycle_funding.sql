-- A globally reconciled pool lets an initial cycle be funded before a contest exists.
-- Only current evidence with an independent approval contributes to its available balance.
CREATE TABLE contest_funding_pool_reconciliations (
  id TEXT PRIMARY KEY,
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
CREATE INDEX contest_funding_pool_reconciliations_recent_idx
  ON contest_funding_pool_reconciliations (submitted_at DESC, id DESC);

CREATE TABLE contest_funding_pool_evidence (
  id TEXT PRIMARY KEY,
  reconciliation_id TEXT NOT NULL REFERENCES contest_funding_pool_reconciliations(id) ON DELETE RESTRICT,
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
CREATE INDEX contest_funding_pool_evidence_latest_idx
  ON contest_funding_pool_evidence (reconciliation_id, revision DESC);

CREATE TABLE contest_funding_pool_reviews (
  id TEXT PRIMARY KEY,
  reconciliation_id TEXT NOT NULL REFERENCES contest_funding_pool_reconciliations(id) ON DELETE RESTRICT,
  evidence_id TEXT NOT NULL UNIQUE REFERENCES contest_funding_pool_evidence(id) ON DELETE RESTRICT,
  reviewer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 8 AND 240),
  reviewed_at TEXT NOT NULL
);
CREATE INDEX contest_funding_pool_reviews_latest_idx
  ON contest_funding_pool_reviews (reconciliation_id, reviewed_at DESC);

CREATE TABLE contest_cycle_funding_reservations (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  reconciliation_id TEXT NOT NULL REFERENCES contest_funding_pool_reconciliations(id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 240),
  reserved_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL,
  reserved_at TEXT NOT NULL,
  UNIQUE (contest_id, reconciliation_id)
);
CREATE INDEX contest_cycle_funding_reservations_cycle_idx
  ON contest_cycle_funding_reservations (contest_id, reserved_at, id);
CREATE INDEX contest_cycle_funding_reservations_source_idx
  ON contest_cycle_funding_reservations (reconciliation_id, reserved_at, id);

CREATE TABLE contest_cycle_funding_payout_allocations (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES leaderboard_contests(id) ON DELETE RESTRICT,
  payout_id TEXT NOT NULL REFERENCES contest_payouts(id) ON DELETE RESTRICT,
  reservation_id TEXT NOT NULL REFERENCES contest_cycle_funding_reservations(id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 240),
  allocated_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  allocated_at TEXT NOT NULL,
  UNIQUE (payout_id, reservation_id)
);
CREATE INDEX contest_cycle_funding_payout_allocations_payout_idx
  ON contest_cycle_funding_payout_allocations (payout_id, allocated_at, id);
CREATE INDEX contest_cycle_funding_payout_allocations_reservation_idx
  ON contest_cycle_funding_payout_allocations (reservation_id, allocated_at, id);

CREATE TRIGGER contest_funding_pool_reconciliation_requires_admin_and_approved_provider
  BEFORE INSERT ON contest_funding_pool_reconciliations
  WHEN NOT EXISTS (
    SELECT 1 FROM users AS submitter
    JOIN advertising_providers AS provider ON provider.id = NEW.provider_id
    WHERE submitter.id = NEW.submitted_by_user_id AND submitter.role = 'admin' AND submitter.state = 'active'
      AND provider.state IN ('approved', 'disabled', 'review')
      AND provider.approved_by_user_id IS NOT NULL AND provider.approved_at IS NOT NULL
      AND provider.rewarded_traffic_authorized_at IS NOT NULL AND provider.cash_rewards_authorized_at IS NOT NULL
  )
  BEGIN SELECT RAISE(ABORT, 'funding-pool reconciliation requires an active admin and previously approved provider'); END;
CREATE TRIGGER contest_funding_pool_reconciliation_not_duplicate_cycle_receipt
  BEFORE INSERT ON contest_funding_pool_reconciliations
  WHEN EXISTS (
    SELECT 1 FROM contest_financial_reconciliations AS existing
    WHERE existing.provider_id = NEW.provider_id AND existing.external_reference = NEW.external_reference
  )
  BEGIN SELECT RAISE(ABORT, 'financial receipt is already recorded in the cycle ledger'); END;
CREATE TRIGGER contest_funding_pool_reconciliations_no_update
  BEFORE UPDATE ON contest_funding_pool_reconciliations
  BEGIN SELECT RAISE(ABORT, 'funding-pool reconciliation identity is immutable'); END;
CREATE TRIGGER contest_funding_pool_reconciliations_no_delete
  BEFORE DELETE ON contest_funding_pool_reconciliations
  BEGIN SELECT RAISE(ABORT, 'funding-pool reconciliations cannot be deleted'); END;

CREATE TRIGGER contest_financial_reconciliation_not_duplicate_pool_receipt
  BEFORE INSERT ON contest_financial_reconciliations
  WHEN EXISTS (
    SELECT 1 FROM contest_funding_pool_reconciliations AS existing
    WHERE existing.provider_id = NEW.provider_id AND existing.external_reference = NEW.external_reference
  )
  BEGIN SELECT RAISE(ABORT, 'financial receipt is already recorded in the global funding pool'); END;

CREATE TRIGGER contest_funding_pool_evidence_requires_active_admin
  BEFORE INSERT ON contest_funding_pool_evidence
  WHEN NOT EXISTS (
    SELECT 1 FROM users WHERE id = NEW.submitted_by_user_id AND role = 'admin' AND state = 'active'
  )
  BEGIN SELECT RAISE(ABORT, 'funding-pool evidence requires an active administrator'); END;
CREATE TRIGGER contest_funding_pool_evidence_cannot_replace_approved_receipt
  BEFORE INSERT ON contest_funding_pool_evidence
  WHEN EXISTS (
    SELECT 1 FROM contest_funding_pool_reviews
    WHERE reconciliation_id = NEW.reconciliation_id AND decision = 'approved'
  )
  BEGIN SELECT RAISE(ABORT, 'approved funding-pool evidence cannot be replaced'); END;
CREATE TRIGGER contest_funding_pool_evidence_no_update
  BEFORE UPDATE ON contest_funding_pool_evidence
  BEGIN SELECT RAISE(ABORT, 'funding-pool evidence references are append-only'); END;
CREATE TRIGGER contest_funding_pool_evidence_no_delete
  BEFORE DELETE ON contest_funding_pool_evidence
  BEGIN SELECT RAISE(ABORT, 'funding-pool evidence references are append-only'); END;

CREATE TRIGGER contest_funding_pool_reviews_validate_insert
  BEFORE INSERT ON contest_funding_pool_reviews
  WHEN NOT EXISTS (
    SELECT 1 FROM contest_funding_pool_evidence AS evidence
    JOIN contest_funding_pool_reconciliations AS reconciliation ON reconciliation.id = evidence.reconciliation_id
    JOIN users AS submitter ON submitter.id = evidence.submitted_by_user_id
    JOIN users AS reviewer ON reviewer.id = NEW.reviewer_user_id
    WHERE evidence.id = NEW.evidence_id AND evidence.reconciliation_id = NEW.reconciliation_id
      AND evidence.revision = (
        SELECT MAX(latest.revision) FROM contest_funding_pool_evidence AS latest
        WHERE latest.reconciliation_id = evidence.reconciliation_id
      )
      AND evidence.submitted_by_user_id <> NEW.reviewer_user_id
      AND reconciliation.submitted_by_user_id <> NEW.reviewer_user_id
      AND reviewer.role = 'admin' AND reviewer.state = 'active'
  )
  BEGIN SELECT RAISE(ABORT, 'funding-pool review requires an active, independent administrator and current evidence'); END;
CREATE TRIGGER contest_funding_pool_reviews_no_update
  BEFORE UPDATE ON contest_funding_pool_reviews
  BEGIN SELECT RAISE(ABORT, 'funding-pool reviews are append-only'); END;
CREATE TRIGGER contest_funding_pool_reviews_no_delete
  BEFORE DELETE ON contest_funding_pool_reviews
  BEGIN SELECT RAISE(ABORT, 'funding-pool reviews are append-only'); END;

CREATE TRIGGER contest_cycle_funding_reservation_consistency
  BEFORE INSERT ON contest_cycle_funding_reservations
  WHEN NOT EXISTS (
    SELECT 1 FROM leaderboard_contests AS contests
    JOIN contest_funding AS funding ON funding.contest_id = contests.id
    JOIN contest_funding_pool_reconciliations AS reconciliation ON reconciliation.id = NEW.reconciliation_id
    JOIN contest_funding_pool_evidence AS evidence
      ON evidence.reconciliation_id = reconciliation.id
     AND evidence.revision = (
       SELECT MAX(latest.revision) FROM contest_funding_pool_evidence AS latest
       WHERE latest.reconciliation_id = reconciliation.id
     )
    JOIN contest_funding_pool_reviews AS reviews
      ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
    WHERE contests.id = NEW.contest_id AND contests.phase = 'active'
      AND NEW.amount_cents > 0 AND funding.budget_required_cents = 346500
  )
  BEGIN SELECT RAISE(ABORT, 'cycle funding reservation requires an active cycle and approved current evidence'); END;
CREATE TRIGGER contest_cycle_funding_reservation_budget_limit
  BEFORE INSERT ON contest_cycle_funding_reservations
  WHEN NEW.amount_cents + COALESCE((
    SELECT SUM(existing.amount_cents) FROM contest_cycle_funding_reservations AS existing
    WHERE existing.contest_id = NEW.contest_id
  ), 0) > (SELECT budget_required_cents FROM contest_funding WHERE contest_id = NEW.contest_id)
  BEGIN SELECT RAISE(ABORT, 'cycle funding reservations exceed the fixed budget'); END;
CREATE TRIGGER contest_cycle_funding_reservation_source_limit
  BEFORE INSERT ON contest_cycle_funding_reservations
  WHEN NEW.amount_cents + COALESCE((
    SELECT SUM(existing.amount_cents) FROM contest_cycle_funding_reservations AS existing
    WHERE existing.reconciliation_id = NEW.reconciliation_id
  ), 0) > (SELECT amount_cents FROM contest_funding_pool_reconciliations WHERE id = NEW.reconciliation_id)
  BEGIN SELECT RAISE(ABORT, 'global funding receipt is already fully reserved'); END;
CREATE TRIGGER contest_cycle_funding_reservation_admin_actor
  BEFORE INSERT ON contest_cycle_funding_reservations
  WHEN NEW.reserved_by_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM users WHERE id = NEW.reserved_by_user_id AND role = 'admin' AND state = 'active'
  )
  BEGIN SELECT RAISE(ABORT, 'cycle funding reservation requires an active administrator'); END;
CREATE TRIGGER contest_cycle_funding_reservations_no_update
  BEFORE UPDATE ON contest_cycle_funding_reservations
  BEGIN SELECT RAISE(ABORT, 'cycle funding reservations are append-only'); END;
CREATE TRIGGER contest_cycle_funding_reservations_no_delete
  BEFORE DELETE ON contest_cycle_funding_reservations
  BEGIN SELECT RAISE(ABORT, 'cycle funding reservations are append-only'); END;

CREATE TRIGGER contest_cycle_funding_payout_allocation_consistency
  BEFORE INSERT ON contest_cycle_funding_payout_allocations
  WHEN NOT EXISTS (
    SELECT 1 FROM contest_cycle_funding_reservations AS reservation
    JOIN contest_payouts AS payout ON payout.id = NEW.payout_id
    WHERE reservation.id = NEW.reservation_id AND reservation.contest_id = NEW.contest_id
      AND payout.contest_id = NEW.contest_id AND payout.state = 'waiting_funds'
      AND NEW.amount_cents > 0
  )
  BEGIN SELECT RAISE(ABORT, 'payout allocation requires a matching cycle reservation and waiting payout'); END;
CREATE TRIGGER contest_cycle_funding_payout_allocation_reservation_limit
  BEFORE INSERT ON contest_cycle_funding_payout_allocations
  WHEN NEW.amount_cents + COALESCE((
    SELECT SUM(existing.amount_cents) FROM contest_cycle_funding_payout_allocations AS existing
    WHERE existing.reservation_id = NEW.reservation_id
  ), 0) > (SELECT amount_cents FROM contest_cycle_funding_reservations WHERE id = NEW.reservation_id)
  BEGIN SELECT RAISE(ABORT, 'payout allocations exceed the cycle reservation'); END;
CREATE TRIGGER contest_cycle_funding_payout_allocation_payout_limit
  BEFORE INSERT ON contest_cycle_funding_payout_allocations
  WHEN NEW.amount_cents
    + COALESCE((SELECT SUM(existing.amount_cents) FROM contest_cycle_funding_payout_allocations AS existing WHERE existing.payout_id = NEW.payout_id), 0)
    + COALESCE((SELECT SUM(existing.amount_cents) FROM contest_reward_funding_allocations AS existing WHERE existing.payout_id = NEW.payout_id), 0)
    > (SELECT amount_cents FROM contest_payouts WHERE id = NEW.payout_id)
  BEGIN SELECT RAISE(ABORT, 'cycle funding allocations exceed the fixed reward'); END;
CREATE TRIGGER contest_cycle_funding_payout_allocation_admin_actor
  BEFORE INSERT ON contest_cycle_funding_payout_allocations
  WHEN NEW.allocated_by_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM users WHERE id = NEW.allocated_by_user_id AND role = 'admin' AND state = 'active'
  )
  BEGIN SELECT RAISE(ABORT, 'payout funding allocation requires an active administrator'); END;
CREATE TRIGGER contest_cycle_funding_payout_allocations_no_update
  BEFORE UPDATE ON contest_cycle_funding_payout_allocations
  BEGIN SELECT RAISE(ABORT, 'cycle payout funding allocations are append-only'); END;
CREATE TRIGGER contest_cycle_funding_payout_allocations_no_delete
  BEFORE DELETE ON contest_cycle_funding_payout_allocations
  BEGIN SELECT RAISE(ABORT, 'cycle payout funding allocations are append-only'); END;

DROP TRIGGER payout_funded_state_requires_allocations;
CREATE TRIGGER payout_funded_state_requires_allocations
  BEFORE UPDATE OF state ON contest_payouts
  WHEN NEW.state = 'validated' AND OLD.state <> 'validated'
    AND COALESCE((SELECT SUM(amount_cents) FROM contest_reward_funding_allocations WHERE payout_id = NEW.id), 0)
      + COALESCE((SELECT SUM(amount_cents) FROM contest_cycle_funding_payout_allocations WHERE payout_id = NEW.id), 0)
      < NEW.amount_cents
  BEGIN SELECT RAISE(ABORT, 'reward cannot be marked funded without a full verified allocation'); END;
