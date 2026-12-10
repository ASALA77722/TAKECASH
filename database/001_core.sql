-- DRAFT ONLY — PostgreSQL reference schema for review.
-- Not applied by this project. Do not use before backend/security/accounting review.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE user_role AS ENUM ('member', 'support', 'admin');
CREATE TYPE user_state AS ENUM ('pending_email', 'active', 'review', 'suspended', 'closed');
CREATE TYPE provider_state AS ENUM ('candidate', 'review', 'approved', 'disabled');
-- This unexecuted draft has been narrowed to video only; it is not the live schema.
CREATE TYPE offer_kind AS ENUM ('video');
CREATE TYPE conversion_state AS ENUM ('pending', 'validated', 'cancelled', 'rejected');
CREATE TYPE withdrawal_state AS ENUM ('received', 'review', 'awaiting_funds', 'paying', 'paid', 'refused', 'cancelled');
CREATE TYPE withdrawal_method AS ENUM ('paypal', 'bank_transfer');
CREATE TYPE journal_kind AS ENUM ('conversion', 'reversal', 'referral_reward', 'withdrawal_reservation', 'withdrawal_payment', 'fee', 'admin_adjustment');
CREATE TYPE ledger_account_kind AS ENUM ('user_available', 'user_pending', 'provider_receivable', 'platform_revenue', 'reserve', 'fees', 'payouts_clearing', 'loss_adjustment');
CREATE TYPE callback_state AS ENUM ('received', 'verified', 'processed', 'rejected', 'failed');

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  role user_role NOT NULL DEFAULT 'member',
  state user_state NOT NULL DEFAULT 'pending_email',
  country_code char(2),
  referral_code text NOT NULL,
  referred_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  email_verified_at timestamptz,
  age_policy_version text,
  age_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (referred_by_user_id IS NULL OR referred_by_user_id <> id),
  CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$')
);
CREATE UNIQUE INDEX users_email_normalized_uq ON users (lower(email));
CREATE UNIQUE INDEX users_referral_code_uq ON users (referral_code);
CREATE INDEX users_referred_by_idx ON users (referred_by_user_id) WHERE referred_by_user_id IS NOT NULL;

-- Store only token hashes. Raw verification or session tokens are returned once to the client.
CREATE TABLE email_verification_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent_hash bytea,
  CHECK (expires_at > created_at)
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id, expires_at);

CREATE TABLE user_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_kind text NOT NULL,
  document_version text NOT NULL,
  decision boolean NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, document_kind, document_version)
);

CREATE TABLE providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  display_name text NOT NULL,
  state provider_state NOT NULL DEFAULT 'candidate',
  integration_enabled boolean NOT NULL DEFAULT false,
  secret_reference text,
  rewarded_traffic_confirmed_at timestamptz,
  real_cash_rewards_confirmed_at timestamptz,
  approved_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  disabled_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    NOT integration_enabled OR (
      state = 'approved' AND approved_at IS NOT NULL
      AND rewarded_traffic_confirmed_at IS NOT NULL
      AND real_cash_rewards_confirmed_at IS NOT NULL
      AND secret_reference IS NOT NULL
    )
  )
);

CREATE TABLE offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
  provider_offer_id text NOT NULL,
  title text NOT NULL,
  kind offer_kind NOT NULL,
  country_code char(2) NOT NULL,
  currency_code char(3) NOT NULL DEFAULT 'EUR',
  provider_amount_cents bigint NOT NULL CHECK (provider_amount_cents >= 0),
  user_reward_cents bigint NOT NULL CHECK (user_reward_cents >= 0),
  platform_share_cents bigint NOT NULL CHECK (platform_share_cents >= 0),
  reserve_cents bigint NOT NULL CHECK (reserve_cents >= 0),
  fee_cents bigint NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  terms_version text NOT NULL,
  terms_url text,
  estimated_minutes integer CHECK (estimated_minutes IS NULL OR estimated_minutes > 0),
  is_active boolean NOT NULL DEFAULT false,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, provider_offer_id, country_code),
  CHECK (user_reward_cents + platform_share_cents + reserve_cents + fee_cents <= provider_amount_cents),
  CHECK (country_code ~ '^[A-Z]{2}$'),
  CHECK (currency_code ~ '^[A-Z]{3}$'),
  CHECK (NOT is_active OR (starts_at IS NULL OR starts_at <= now())),
  CHECK (NOT is_active OR (ends_at IS NULL OR ends_at > now()))
);
CREATE INDEX offers_active_country_idx ON offers (country_code, kind, provider_id) WHERE is_active;

-- Only a digest and the minimum event identifiers are retained by default; avoid storing raw PII payloads.
CREATE TABLE provider_callbacks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
  external_event_id text NOT NULL,
  external_conversion_id text,
  event_kind text NOT NULL,
  payload_sha256 bytea NOT NULL,
  signature_verified_at timestamptz,
  state callback_state NOT NULL DEFAULT 'received',
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  failure_code text,
  UNIQUE (provider_id, external_event_id)
);
CREATE INDEX provider_callbacks_state_idx ON provider_callbacks (state, received_at);

CREATE TABLE conversions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
  offer_id uuid REFERENCES offers(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider_conversion_id text NOT NULL,
  currency_code char(3) NOT NULL DEFAULT 'EUR',
  provider_amount_cents bigint NOT NULL CHECK (provider_amount_cents > 0),
  user_reward_cents bigint NOT NULL CHECK (user_reward_cents >= 0),
  platform_share_cents bigint NOT NULL CHECK (platform_share_cents >= 0),
  reserve_cents bigint NOT NULL CHECK (reserve_cents >= 0),
  fee_cents bigint NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  state conversion_state NOT NULL DEFAULT 'pending',
  source_callback_id uuid REFERENCES provider_callbacks(id) ON DELETE RESTRICT,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, provider_conversion_id),
  CHECK (user_reward_cents + platform_share_cents + reserve_cents + fee_cents <= provider_amount_cents),
  CHECK (currency_code ~ '^[A-Z]{3}$'),
  CHECK (state <> 'validated' OR confirmed_at IS NOT NULL)
);
CREATE INDEX conversions_user_created_idx ON conversions (user_id, created_at DESC);
CREATE INDEX conversions_provider_state_idx ON conversions (provider_id, state, created_at DESC);

CREATE TABLE provider_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
  statement_reference text NOT NULL,
  currency_code char(3) NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
  received_at timestamptz,
  reconciled_at timestamptz,
  reconciliation_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, statement_reference),
  CHECK (currency_code ~ '^[A-Z]{3}$')
);

CREATE TABLE ledger_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_kind ledger_account_kind NOT NULL,
  owner_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  currency_code char(3) NOT NULL DEFAULT 'EUR',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (currency_code ~ '^[A-Z]{3}$'),
  CHECK (
    (account_kind IN ('user_available', 'user_pending') AND owner_user_id IS NOT NULL)
    OR (account_kind NOT IN ('user_available', 'user_pending') AND owner_user_id IS NULL)
  )
);
CREATE UNIQUE INDEX ledger_user_account_uq ON ledger_accounts (owner_user_id, account_kind, currency_code) WHERE owner_user_id IS NOT NULL;
CREATE UNIQUE INDEX ledger_platform_account_uq ON ledger_accounts (account_kind, currency_code) WHERE owner_user_id IS NULL;

CREATE TABLE ledger_journals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  journal_kind journal_kind NOT NULL,
  currency_code char(3) NOT NULL DEFAULT 'EUR',
  reference_kind text NOT NULL,
  reference_id uuid,
  reversal_of_journal_id uuid REFERENCES ledger_journals(id) ON DELETE RESTRICT,
  reason text,
  created_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (currency_code ~ '^[A-Z]{3}$'),
  CHECK (reversal_of_journal_id IS NULL OR reversal_of_journal_id <> id)
);
CREATE INDEX ledger_journals_reference_idx ON ledger_journals (reference_kind, reference_id);

-- Signed cents: all entries of a journal must sum to zero. A positive sum is never permitted.
CREATE TABLE ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id uuid NOT NULL REFERENCES ledger_journals(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (journal_id, account_id)
);
CREATE INDEX ledger_entries_account_created_idx ON ledger_entries (account_id, created_at DESC);

CREATE FUNCTION prevent_financial_history_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Financial journals, entries and audit records are append-only; create a compensating entry instead.';
END;
$$;
CREATE TRIGGER ledger_journals_no_update_delete
  BEFORE UPDATE OR DELETE ON ledger_journals
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_history_mutation();
CREATE TRIGGER ledger_entries_no_update_delete
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_history_mutation();

CREATE FUNCTION check_ledger_journal_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_journal_id uuid;
  v_entries bigint;
  v_total numeric;
BEGIN
  IF TG_TABLE_NAME = 'ledger_journals' THEN
    v_journal_id := NEW.id;
  ELSE
    v_journal_id := NEW.journal_id;
  END IF;

  SELECT count(*), COALESCE(sum(amount_cents), 0)
    INTO v_entries, v_total
    FROM ledger_entries
    WHERE journal_id = v_journal_id;

  IF v_entries < 2 OR v_total <> 0 THEN
    RAISE EXCEPTION 'Journal % is not balanced (entries %, sum %).', v_journal_id, v_entries, v_total;
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER ledger_journal_balanced_on_create
  AFTER INSERT ON ledger_journals
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_ledger_journal_balanced();
CREATE CONSTRAINT TRIGGER ledger_journal_balanced_on_entry
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_ledger_journal_balanced();

CREATE FUNCTION check_ledger_currency_matches() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_journal_currency char(3);
  v_account_currency char(3);
BEGIN
  SELECT currency_code INTO v_journal_currency FROM ledger_journals WHERE id = NEW.journal_id;
  SELECT currency_code INTO v_account_currency FROM ledger_accounts WHERE id = NEW.account_id;
  IF v_journal_currency IS DISTINCT FROM v_account_currency THEN
    RAISE EXCEPTION 'Journal and ledger account currencies must match.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ledger_entry_currency_guard
  BEFORE INSERT ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION check_ledger_currency_matches();

CREATE TABLE withdrawal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_reference text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  method withdrawal_method NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  currency_code char(3) NOT NULL DEFAULT 'EUR',
  destination_token_reference text NOT NULL,
  state withdrawal_state NOT NULL DEFAULT 'received',
  fee_cents bigint NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  payout_provider_reference text,
  refusal_reason text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  CHECK (currency_code ~ '^[A-Z]{3}$'),
  CHECK (state <> 'paid' OR paid_at IS NOT NULL)
);
CREATE INDEX withdrawal_requests_user_idx ON withdrawal_requests (user_id, requested_at DESC);

CREATE TABLE withdrawal_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  withdrawal_id uuid NOT NULL REFERENCES withdrawal_requests(id) ON DELETE RESTRICT,
  old_state withdrawal_state,
  new_state withdrawal_state NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE referral_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  referrer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  referred_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  source_conversion_id uuid REFERENCES conversions(id) ON DELETE RESTRICT,
  milestone_code text NOT NULL,
  reward_cents bigint NOT NULL CHECK (reward_cents >= 0),
  state text NOT NULL CHECK (state IN ('pending', 'validated', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (referrer_user_id <> referred_user_id),
  UNIQUE (referred_user_id, milestone_code)
);

CREATE TABLE support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_reference text NOT NULL UNIQUE,
  user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  category text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL,
  state text NOT NULL DEFAULT 'received' CHECK (state IN ('received', 'in_review', 'answered', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  action text NOT NULL,
  target_kind text NOT NULL,
  target_id uuid,
  reason text NOT NULL,
  request_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_target_idx ON audit_log (target_kind, target_id, created_at DESC);
CREATE TRIGGER audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_history_mutation();
