-- Approved receipts are never edited or deleted. Later refunds, chargebacks,
-- provider reversals, cancellations and invalidations are separate contra entries.
CREATE TABLE financial_receipt_reversals (
  id TEXT PRIMARY KEY,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('cycle', 'funding_pool')),
  cycle_reconciliation_id TEXT REFERENCES contest_financial_reconciliations(id) ON DELETE RESTRICT,
  funding_pool_reconciliation_id TEXT REFERENCES contest_funding_pool_reconciliations(id) ON DELETE RESTRICT,
  reversal_type TEXT NOT NULL CHECK (reversal_type IN (
    'refund', 'chargeback', 'provider_reversal', 'cancelled', 'invalidated'
  )),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  external_reference TEXT NOT NULL CHECK (length(trim(external_reference)) BETWEEN 1 AND 200),
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 200),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 8 AND 500),
  submitted_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  submitted_at TEXT NOT NULL,
  CHECK (
    (source_kind = 'cycle' AND cycle_reconciliation_id IS NOT NULL AND funding_pool_reconciliation_id IS NULL)
    OR (source_kind = 'funding_pool' AND funding_pool_reconciliation_id IS NOT NULL AND cycle_reconciliation_id IS NULL)
  )
);
CREATE UNIQUE INDEX financial_receipt_reversals_cycle_reference_idx
  ON financial_receipt_reversals (cycle_reconciliation_id, external_reference)
  WHERE source_kind = 'cycle';
CREATE UNIQUE INDEX financial_receipt_reversals_pool_reference_idx
  ON financial_receipt_reversals (funding_pool_reconciliation_id, external_reference)
  WHERE source_kind = 'funding_pool';
CREATE UNIQUE INDEX financial_receipt_reversals_cycle_idempotency_idx
  ON financial_receipt_reversals (cycle_reconciliation_id, idempotency_key)
  WHERE source_kind = 'cycle';
CREATE UNIQUE INDEX financial_receipt_reversals_pool_idempotency_idx
  ON financial_receipt_reversals (funding_pool_reconciliation_id, idempotency_key)
  WHERE source_kind = 'funding_pool';
CREATE INDEX financial_receipt_reversals_recent_idx
  ON financial_receipt_reversals (submitted_at DESC, id DESC);

CREATE TABLE financial_receipt_reversal_reviews (
  id TEXT PRIMARY KEY,
  reversal_id TEXT NOT NULL UNIQUE REFERENCES financial_receipt_reversals(id) ON DELETE RESTRICT,
  reviewer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 8 AND 240),
  reviewed_at TEXT NOT NULL
);
CREATE INDEX financial_receipt_reversal_reviews_recent_idx
  ON financial_receipt_reversal_reviews (reviewed_at DESC, id DESC);

CREATE TRIGGER financial_receipt_reversals_validate_insert
  BEFORE INSERT ON financial_receipt_reversals
  WHEN NOT EXISTS (
    SELECT 1 FROM users
    WHERE id = NEW.submitted_by_user_id AND role = 'admin' AND state = 'active'
  )
  OR (NEW.source_kind = 'cycle' AND NOT EXISTS (
    SELECT 1 FROM contest_financial_reconciliations AS receipt
    JOIN contest_financial_evidence AS evidence
      ON evidence.reconciliation_id = receipt.id
     AND evidence.revision = (
       SELECT MAX(latest.revision) FROM contest_financial_evidence AS latest
       WHERE latest.reconciliation_id = receipt.id
     )
    JOIN contest_financial_reconciliation_reviews AS reviews
      ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
    WHERE receipt.id = NEW.cycle_reconciliation_id
      AND receipt.external_reference <> NEW.external_reference
  ))
  OR (NEW.source_kind = 'funding_pool' AND NOT EXISTS (
    SELECT 1 FROM contest_funding_pool_reconciliations AS receipt
    JOIN contest_funding_pool_evidence AS evidence
      ON evidence.reconciliation_id = receipt.id
     AND evidence.revision = (
       SELECT MAX(latest.revision) FROM contest_funding_pool_evidence AS latest
       WHERE latest.reconciliation_id = receipt.id
     )
    JOIN contest_funding_pool_reviews AS reviews
      ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
    WHERE receipt.id = NEW.funding_pool_reconciliation_id
      AND receipt.external_reference <> NEW.external_reference
  ))
  OR NEW.amount_cents + COALESCE((
    SELECT SUM(existing.amount_cents)
    FROM financial_receipt_reversals AS existing
    LEFT JOIN financial_receipt_reversal_reviews AS existing_review
      ON existing_review.reversal_id = existing.id
    WHERE existing.source_kind = NEW.source_kind
      AND (existing_review.decision IS NULL OR existing_review.decision = 'approved')
      AND (
        (NEW.source_kind = 'cycle' AND existing.cycle_reconciliation_id = NEW.cycle_reconciliation_id)
        OR (NEW.source_kind = 'funding_pool' AND existing.funding_pool_reconciliation_id = NEW.funding_pool_reconciliation_id)
      )
  ), 0) > CASE NEW.source_kind
    WHEN 'cycle' THEN (SELECT amount_cents FROM contest_financial_reconciliations WHERE id = NEW.cycle_reconciliation_id)
    ELSE (SELECT amount_cents FROM contest_funding_pool_reconciliations WHERE id = NEW.funding_pool_reconciliation_id)
  END
  BEGIN
    SELECT RAISE(ABORT, 'receipt reversal requires an approved receipt, active admin and unreserved original amount');
  END;
CREATE TRIGGER financial_receipt_reversals_no_update
  BEFORE UPDATE ON financial_receipt_reversals
  BEGIN SELECT RAISE(ABORT, 'financial receipt reversals are append-only'); END;
CREATE TRIGGER financial_receipt_reversals_no_delete
  BEFORE DELETE ON financial_receipt_reversals
  BEGIN SELECT RAISE(ABORT, 'financial receipt reversals are append-only'); END;

CREATE TRIGGER financial_receipt_reversal_reviews_validate_insert
  BEFORE INSERT ON financial_receipt_reversal_reviews
  WHEN NOT EXISTS (
    SELECT 1 FROM financial_receipt_reversals AS reversal
    JOIN users AS reversal_submitter ON reversal_submitter.id = reversal.submitted_by_user_id
    JOIN users AS reviewer ON reviewer.id = NEW.reviewer_user_id
    LEFT JOIN contest_financial_reconciliations AS cycle_receipt
      ON cycle_receipt.id = reversal.cycle_reconciliation_id
    LEFT JOIN contest_funding_pool_reconciliations AS pool_receipt
      ON pool_receipt.id = reversal.funding_pool_reconciliation_id
    WHERE reversal.id = NEW.reversal_id
      AND reviewer.role = 'admin' AND reviewer.state = 'active'
      AND reviewer.id <> reversal_submitter.id
      AND reviewer.id <> COALESCE(cycle_receipt.submitted_by_user_id, pool_receipt.submitted_by_user_id)
  )
  BEGIN SELECT RAISE(ABORT, 'receipt reversal review requires a different active administrator'); END;
CREATE TRIGGER financial_receipt_reversal_reviews_no_update
  BEFORE UPDATE ON financial_receipt_reversal_reviews
  BEGIN SELECT RAISE(ABORT, 'financial receipt reversal reviews are append-only'); END;
CREATE TRIGGER financial_receipt_reversal_reviews_no_delete
  BEFORE DELETE ON financial_receipt_reversal_reviews
  BEGIN SELECT RAISE(ABORT, 'financial receipt reversal reviews are append-only'); END;

-- New reservations and allocations must account for already recorded and
-- awaiting-review reversals. Existing reservations are deliberately immutable.
CREATE TRIGGER contest_cycle_funding_reservation_effective_source_limit
  BEFORE INSERT ON contest_cycle_funding_reservations
  WHEN NEW.amount_cents + COALESCE((
    SELECT SUM(existing.amount_cents) FROM contest_cycle_funding_reservations AS existing
    WHERE existing.reconciliation_id = NEW.reconciliation_id
  ), 0) + COALESCE((
    SELECT SUM(reversals.amount_cents)
    FROM financial_receipt_reversals AS reversals
    LEFT JOIN financial_receipt_reversal_reviews AS reviews ON reviews.reversal_id = reversals.id
    WHERE reversals.source_kind = 'funding_pool'
      AND reversals.funding_pool_reconciliation_id = NEW.reconciliation_id
      AND (reviews.decision IS NULL OR reviews.decision = 'approved')
  ), 0) > (SELECT amount_cents FROM contest_funding_pool_reconciliations WHERE id = NEW.reconciliation_id)
  BEGIN SELECT RAISE(ABORT, 'new cycle reservation exceeds the effective receipt balance after reversals'); END;

DROP TRIGGER reward_funding_allocation_limit;
CREATE TRIGGER reward_funding_allocation_limit
  BEFORE INSERT ON contest_reward_funding_allocations
  WHEN NEW.amount_cents + COALESCE((
    SELECT SUM(existing.amount_cents) FROM contest_reward_funding_allocations AS existing
    WHERE existing.reconciliation_id = NEW.reconciliation_id
  ), 0) + COALESCE((
    SELECT SUM(reversals.amount_cents)
    FROM financial_receipt_reversals AS reversals
    LEFT JOIN financial_receipt_reversal_reviews AS reviews ON reviews.reversal_id = reversals.id
    WHERE reversals.source_kind = 'cycle'
      AND reversals.cycle_reconciliation_id = NEW.reconciliation_id
      AND (reviews.decision IS NULL OR reviews.decision = 'approved')
  ), 0) > (SELECT amount_cents FROM contest_financial_reconciliations WHERE id = NEW.reconciliation_id)
  BEGIN SELECT RAISE(ABORT, 'cycle allocations exceed the effective receipt balance after reversals'); END;

DROP TRIGGER contest_cycle_funding_payout_allocation_reservation_limit;
CREATE TRIGGER contest_cycle_funding_payout_allocation_reservation_limit
  BEFORE INSERT ON contest_cycle_funding_payout_allocations
  WHEN NEW.amount_cents + COALESCE((
    SELECT SUM(existing.amount_cents) FROM contest_cycle_funding_payout_allocations AS existing
    WHERE existing.reservation_id = NEW.reservation_id
  ), 0) > MAX(0, MIN(
    (SELECT reservation.amount_cents
     FROM contest_cycle_funding_reservations AS reservation WHERE reservation.id = NEW.reservation_id),
    (SELECT receipt.amount_cents
       - COALESCE((
         SELECT SUM(reversals.amount_cents)
         FROM financial_receipt_reversals AS reversals
         LEFT JOIN financial_receipt_reversal_reviews AS reviews ON reviews.reversal_id = reversals.id
         WHERE reversals.source_kind = 'funding_pool'
           AND reversals.funding_pool_reconciliation_id = reservation.reconciliation_id
           AND (reviews.decision IS NULL OR reviews.decision = 'approved')
       ), 0)
       - COALESCE((
         SELECT SUM(earlier.amount_cents)
         FROM contest_cycle_funding_reservations AS earlier
         WHERE earlier.reconciliation_id = reservation.reconciliation_id
           AND (earlier.reserved_at < reservation.reserved_at
             OR (earlier.reserved_at = reservation.reserved_at AND earlier.id < reservation.id))
       ), 0)
     FROM contest_cycle_funding_reservations AS reservation
     JOIN contest_funding_pool_reconciliations AS receipt ON receipt.id = reservation.reconciliation_id
     WHERE reservation.id = NEW.reservation_id)
  ))
  BEGIN SELECT RAISE(ABORT, 'payout allocation exceeds the effective covered reservation after reversals'); END;
