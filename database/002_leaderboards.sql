-- DRAFT ONLY — leaderboard/cycle schema extending database/001_core.sql.
-- Not applied, not connected to the browser simulator, and not a production migration.

CREATE TYPE contest_phase AS ENUM ('active', 'provisional', 'finalized');
CREATE TYPE contest_event_kind AS ENUM ('video_ad');
CREATE TYPE contest_event_state AS ENUM ('received', 'accepted', 'rejected');
CREATE TYPE leaderboard_snapshot_kind AS ENUM ('provisional', 'final');
CREATE TYPE contest_payout_state AS ENUM ('pending_verification', 'validated', 'waiting_funds', 'processing', 'paid', 'blocked');
CREATE TYPE contest_dispute_state AS ENUM ('open', 'investigating', 'resolved', 'rejected');

CREATE TABLE contests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_number bigint NOT NULL UNIQUE CHECK (cycle_number > 0),
  target_video_ads bigint NOT NULL DEFAULT 1500000 CHECK (target_video_ads = 1500000),
  validated_video_ads bigint NOT NULL DEFAULT 0 CHECK (validated_video_ads >= 0 AND validated_video_ads <= target_video_ads),
  phase contest_phase NOT NULL DEFAULT 'active',
  started_at timestamptz NOT NULL DEFAULT now(),
  target_reached_at timestamptz,
  review_ends_at timestamptz,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (phase = 'active' AND target_reached_at IS NULL AND review_ends_at IS NULL AND finalized_at IS NULL)
    OR (phase = 'provisional' AND validated_video_ads = target_video_ads AND target_reached_at IS NOT NULL AND review_ends_at = target_reached_at + interval '24 hours' AND finalized_at IS NULL)
    OR (phase = 'finalized' AND validated_video_ads = target_video_ads AND target_reached_at IS NOT NULL AND review_ends_at = target_reached_at + interval '24 hours' AND finalized_at >= review_ends_at)
  )
);
CREATE UNIQUE INDEX contests_single_active_cycle_uq ON contests ((phase)) WHERE phase = 'active';

-- The unique provider/event key is the idempotency barrier. A duplicate callback
-- is rejected/audited; it never inserts a second accepted event or score increment.
CREATE TABLE contest_ad_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id uuid NOT NULL REFERENCES contests(id) ON DELETE RESTRICT,
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
  provider_callback_id uuid REFERENCES provider_callbacks(id) ON DELETE RESTRICT,
  external_event_id text NOT NULL,
  external_conversion_id text,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind contest_event_kind NOT NULL,
  state contest_event_state NOT NULL DEFAULT 'received',
  completed_at timestamptz,
  provider_confirmed_at timestamptz,
  signature_verified_at timestamptz,
  payload_sha256 bytea NOT NULL,
  accepted_at timestamptz,
  rejection_code text,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, external_event_id),
  CHECK (
    state <> 'accepted' OR (
      kind = 'video_ad' AND completed_at IS NOT NULL AND provider_confirmed_at IS NOT NULL
      AND signature_verified_at IS NOT NULL AND accepted_at IS NOT NULL
    )
  )
);
CREATE INDEX contest_ad_events_cycle_time_idx ON contest_ad_events (contest_id, accepted_at DESC) WHERE state = 'accepted';
CREATE INDEX contest_ad_events_user_idx ON contest_ad_events (user_id, contest_id, accepted_at DESC);

-- Server-side aggregate used for reads; each increment must be in the same DB
-- transaction as insertion of its accepted unique video_ad event.
CREATE TABLE contest_participants (
  contest_id uuid NOT NULL REFERENCES contests(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  validated_video_ads bigint NOT NULL DEFAULT 0 CHECK (validated_video_ads >= 0),
  last_counted_at timestamptz NOT NULL,
  PRIMARY KEY (contest_id, user_id)
);
CREATE INDEX contest_participants_ranking_idx ON contest_participants (contest_id, validated_video_ads DESC, last_counted_at, user_id);

-- Both provisional and final snapshots are immutable; a correction creates a
-- separately audited adjustment and a new snapshot rather than rewriting history.
CREATE TABLE leaderboard_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id uuid NOT NULL REFERENCES contests(id) ON DELETE RESTRICT,
  kind leaderboard_snapshot_kind NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  supersedes_snapshot_id uuid REFERENCES leaderboard_snapshots(id) ON DELETE RESTRICT,
  generated_at timestamptz NOT NULL DEFAULT now(),
  generated_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  rules_version text NOT NULL,
  UNIQUE (contest_id, kind, revision),
  UNIQUE (id, contest_id, kind)
);
CREATE TABLE leaderboard_snapshot_rows (
  snapshot_id uuid NOT NULL REFERENCES leaderboard_snapshots(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 100),
  pseudonym_snapshot text NOT NULL,
  validated_video_ads bigint NOT NULL CHECK (validated_video_ads >= 0),
  prize_cents bigint NOT NULL CHECK (prize_cents >= 0),
  tie_break_at timestamptz NOT NULL,
  PRIMARY KEY (snapshot_id, position),
  UNIQUE (snapshot_id, user_id),
  CHECK (prize_cents = CASE
    WHEN position = 1 THEN 105000
    WHEN position = 2 THEN 52500
    WHEN position = 3 THEN 28000
    WHEN position BETWEEN 4 AND 10 THEN 7000
    WHEN position BETWEEN 11 AND 20 THEN 3500
    WHEN position BETWEEN 21 AND 50 THEN 1400
    ELSE 700
  END)
);

CREATE TABLE contest_funding (
  contest_id uuid PRIMARY KEY REFERENCES contests(id) ON DELETE RESTRICT,
  budget_required_cents bigint NOT NULL DEFAULT 346500 CHECK (budget_required_cents = 346500),
  funds_verified_cents bigint NOT NULL DEFAULT 0 CHECK (funds_verified_cents >= 0),
  funds_available_cents bigint NOT NULL DEFAULT 0 CHECK (funds_available_cents >= 0),
  funds_reserved_cents bigint NOT NULL DEFAULT 0 CHECK (funds_reserved_cents >= 0),
  provider_settlement_id uuid REFERENCES provider_settlements(id) ON DELETE RESTRICT,
  verified_at timestamptz,
  verified_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (funds_available_cents + funds_reserved_cents <= funds_verified_cents)
);

CREATE TABLE contest_funding_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id uuid NOT NULL REFERENCES contests(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  reason text NOT NULL,
  before_value jsonb,
  after_value jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contest_funding_history_idx ON contest_funding_history (contest_id, occurred_at DESC);

CREATE FUNCTION audit_contest_funding_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_actor uuid := nullif(current_setting('app.actor_user_id', true), '')::uuid;
  v_reason text := coalesce(nullif(current_setting('app.audit_reason', true), ''), 'Mise à jour du financement du classement.');
BEGIN
  INSERT INTO contest_funding_history (contest_id, actor_user_id, reason, before_value, after_value)
  VALUES (
    NEW.contest_id,
    v_actor,
    v_reason,
    CASE WHEN TG_OP = 'UPDATE' THEN jsonb_build_object(
      'budget_required_cents', OLD.budget_required_cents,
      'funds_verified_cents', OLD.funds_verified_cents,
      'funds_available_cents', OLD.funds_available_cents,
      'funds_reserved_cents', OLD.funds_reserved_cents,
      'provider_settlement_id', OLD.provider_settlement_id
    ) ELSE NULL END,
    jsonb_build_object(
      'budget_required_cents', NEW.budget_required_cents,
      'funds_verified_cents', NEW.funds_verified_cents,
      'funds_available_cents', NEW.funds_available_cents,
      'funds_reserved_cents', NEW.funds_reserved_cents,
      'provider_settlement_id', NEW.provider_settlement_id
    )
  );
  RETURN NEW;
END;
$$;
CREATE TRIGGER contest_funding_history_record
  AFTER INSERT OR UPDATE ON contest_funding
  FOR EACH ROW EXECUTE FUNCTION audit_contest_funding_change();
CREATE TRIGGER contest_funding_history_no_update_delete
  BEFORE UPDATE OR DELETE ON contest_funding_history
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_history_mutation();

CREATE TABLE contest_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id uuid NOT NULL REFERENCES contests(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  final_snapshot_id uuid NOT NULL,
  snapshot_kind leaderboard_snapshot_kind NOT NULL DEFAULT 'final' CHECK (snapshot_kind = 'final'),
  position integer NOT NULL CHECK (position BETWEEN 1 AND 100),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  state contest_payout_state NOT NULL DEFAULT 'pending_verification',
  reason text,
  payment_provider_reference text,
  payment_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (final_snapshot_id, contest_id, snapshot_kind) REFERENCES leaderboard_snapshots(id, contest_id, kind) ON DELETE RESTRICT,
  UNIQUE (final_snapshot_id, user_id),
  UNIQUE (final_snapshot_id, position),
  CHECK (amount_cents = CASE
    WHEN position = 1 THEN 105000
    WHEN position = 2 THEN 52500
    WHEN position = 3 THEN 28000
    WHEN position BETWEEN 4 AND 10 THEN 7000
    WHEN position BETWEEN 11 AND 20 THEN 3500
    WHEN position BETWEEN 21 AND 50 THEN 1400
    ELSE 700
  END),
  CHECK (state <> 'paid' OR (payment_confirmed_at IS NOT NULL AND payment_provider_reference IS NOT NULL))
);

CREATE FUNCTION validate_contest_payout_snapshot() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM leaderboard_snapshot_rows AS snapshot_row
    JOIN leaderboard_snapshots AS snapshot ON snapshot.id = snapshot_row.snapshot_id
    WHERE snapshot_row.snapshot_id = NEW.final_snapshot_id
      AND snapshot.contest_id = NEW.contest_id
      AND snapshot.kind = 'final'
      AND snapshot_row.position = NEW.position
      AND snapshot_row.user_id = NEW.user_id
      AND snapshot_row.prize_cents = NEW.amount_cents
  ) THEN
    RAISE EXCEPTION 'Payout must exactly match the immutable final snapshot, position, user and fixed prize.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER contest_payout_snapshot_match
  BEFORE INSERT OR UPDATE ON contest_payouts
  FOR EACH ROW EXECUTE FUNCTION validate_contest_payout_snapshot();

CREATE FUNCTION protect_contest_payout_identity() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.contest_id, OLD.user_id, OLD.final_snapshot_id, OLD.snapshot_kind, OLD.position, OLD.amount_cents)
      IS DISTINCT FROM (NEW.contest_id, NEW.user_id, NEW.final_snapshot_id, NEW.snapshot_kind, NEW.position, NEW.amount_cents) THEN
    RAISE EXCEPTION 'Payout recipient, rank and fixed amount are immutable; create a new final snapshot and audited record.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER contest_payout_identity_immutable
  BEFORE UPDATE ON contest_payouts
  FOR EACH ROW EXECUTE FUNCTION protect_contest_payout_identity();

-- Immutable status trail: the application must set transaction-local
-- app.actor_user_id and app.audit_reason before changing a payout.
CREATE TABLE contest_payout_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id uuid NOT NULL REFERENCES contest_payouts(id) ON DELETE RESTRICT,
  contest_id uuid NOT NULL REFERENCES contests(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  from_state contest_payout_state,
  to_state contest_payout_state NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  provider_reference text,
  reason text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contest_payout_history_idx ON contest_payout_history (contest_id, occurred_at DESC);

CREATE FUNCTION audit_contest_payout_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_actor uuid := nullif(current_setting('app.actor_user_id', true), '')::uuid;
  v_reason text := coalesce(nullif(current_setting('app.audit_reason', true), ''), NEW.reason, 'Payout créé ou état mis à jour.');
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO contest_payout_history (payout_id, contest_id, actor_user_id, from_state, to_state, amount_cents, provider_reference, reason)
    VALUES (NEW.id, NEW.contest_id, v_actor, NULL, NEW.state, NEW.amount_cents, NEW.payment_provider_reference, v_reason);
  ELSIF (OLD.state, OLD.amount_cents, OLD.payment_provider_reference, OLD.payment_confirmed_at)
      IS DISTINCT FROM (NEW.state, NEW.amount_cents, NEW.payment_provider_reference, NEW.payment_confirmed_at) THEN
    INSERT INTO contest_payout_history (payout_id, contest_id, actor_user_id, from_state, to_state, amount_cents, provider_reference, reason)
    VALUES (NEW.id, NEW.contest_id, v_actor, OLD.state, NEW.state, NEW.amount_cents, NEW.payment_provider_reference, v_reason);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER contest_payout_history_record
  AFTER INSERT OR UPDATE ON contest_payouts
  FOR EACH ROW EXECUTE FUNCTION audit_contest_payout_change();
CREATE TRIGGER contest_payout_history_no_update_delete
  BEFORE UPDATE OR DELETE ON contest_payout_history
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_history_mutation();
CREATE TRIGGER contest_payouts_no_delete
  BEFORE DELETE ON contest_payouts
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_history_mutation();

CREATE FUNCTION require_100_finalized_contest_payouts() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_final_snapshot_id uuid;
  v_snapshot_row_count integer;
  v_payout_count integer;
BEGIN
  IF NEW.phase = 'finalized' THEN
    SELECT id INTO v_final_snapshot_id
    FROM leaderboard_snapshots
    WHERE contest_id = NEW.id AND kind = 'final'
    ORDER BY revision DESC
    LIMIT 1;
    IF v_final_snapshot_id IS NULL THEN
      RAISE EXCEPTION 'A finalized leaderboard requires an immutable final snapshot.';
    END IF;
    SELECT count(*) INTO v_snapshot_row_count
    FROM leaderboard_snapshot_rows WHERE snapshot_id = v_final_snapshot_id;
    SELECT count(*) INTO v_payout_count
    FROM contest_payouts WHERE final_snapshot_id = v_final_snapshot_id;
    IF v_snapshot_row_count <> 100 OR v_payout_count <> 100 THEN
      RAISE EXCEPTION 'A finalized leaderboard requires exactly 100 snapshot rows and fixed-prize payouts (found % and %).', v_snapshot_row_count, v_payout_count;
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER contest_finalization_requires_100_payouts
  AFTER INSERT OR UPDATE ON contests
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION require_100_finalized_contest_payouts();

CREATE TABLE contest_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_reference text NOT NULL UNIQUE,
  contest_id uuid NOT NULL REFERENCES contests(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  related_event_id uuid REFERENCES contest_ad_events(id) ON DELETE RESTRICT,
  category text NOT NULL,
  message text NOT NULL,
  state contest_dispute_state NOT NULL DEFAULT 'open',
  assigned_to_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  resolution text,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX contest_disputes_review_idx ON contest_disputes (state, created_at);

CREATE TABLE contest_counter_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id uuid NOT NULL REFERENCES contests(id) ON DELETE RESTRICT,
  user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  delta_video_ads integer NOT NULL CHECK (delta_video_ads <> 0),
  reason text NOT NULL CHECK (length(trim(reason)) >= 8),
  source_event_id uuid REFERENCES contest_ad_events(id) ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE contest_admin_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id uuid REFERENCES contests(id) ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action text NOT NULL,
  reason text NOT NULL,
  before_value jsonb,
  after_value jsonb,
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contest_admin_audit_cycle_idx ON contest_admin_audit (contest_id, created_at DESC);

-- Append-only: no administrator may edit/delete past adjustments or audit rows.
CREATE TRIGGER contest_adjustments_no_update_delete
  BEFORE UPDATE OR DELETE ON contest_counter_adjustments
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_history_mutation();
CREATE TRIGGER contest_audit_no_update_delete
  BEFORE UPDATE OR DELETE ON contest_admin_audit
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_history_mutation();
CREATE TRIGGER leaderboard_snapshots_no_update_delete
  BEFORE UPDATE OR DELETE ON leaderboard_snapshots
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_history_mutation();
CREATE TRIGGER leaderboard_snapshot_rows_no_update_delete
  BEFORE UPDATE OR DELETE ON leaderboard_snapshot_rows
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_history_mutation();
