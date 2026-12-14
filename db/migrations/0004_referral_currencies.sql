-- Existing rows retain their original EUR economics. Campaign amounts are in
-- minor units, fixed per market. Only a trusted handoff can select a wallet.
ALTER TABLE referral_users ADD COLUMN reward_currency text CHECK (reward_currency IN ('EUR','GBP','AUD'));
-- Historical campaign and checkout protocol use EUR as the base. The
-- unconverted minor-unit value remains separate from the reward wallet.
ALTER TABLE referral_attributions ADD COLUMN voucher_base_currency char(3) NOT NULL DEFAULT 'EUR' CHECK(voucher_base_currency='EUR');
ALTER TABLE referral_attributions DROP CONSTRAINT referral_attributions_currency_check,
  ADD CONSTRAINT referral_attributions_currency_check CHECK (currency IN ('EUR','GBP','AUD'));
ALTER TABLE referrals DROP CONSTRAINT referrals_currency_check,
  ADD CONSTRAINT referrals_currency_check CHECK (currency IN ('EUR','GBP','AUD'));
ALTER TABLE payout_requests DROP CONSTRAINT payout_requests_currency_check,
  ADD CONSTRAINT payout_requests_currency_check CHECK (currency IN ('EUR','GBP','AUD'));
ALTER TABLE reward_ledger DROP CONSTRAINT reward_ledger_currency_check,
  ADD CONSTRAINT reward_ledger_currency_check CHECK (currency IN ('EUR','GBP','AUD'));

CREATE FUNCTION guard_referral_currency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.referral_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM referrals WHERE id=NEW.referral_id AND referrer_user_id=NEW.referral_user_id AND currency=NEW.currency
  ) THEN RAISE EXCEPTION 'Reward currency or owner mismatch'; END IF;
  IF NEW.payout_request_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM payout_requests WHERE id=NEW.payout_request_id AND referral_user_id=NEW.referral_user_id AND currency=NEW.currency
  ) THEN RAISE EXCEPTION 'Withdrawal currency or owner mismatch'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER reward_currency_matches_source BEFORE INSERT ON reward_ledger
  FOR EACH ROW EXECUTE FUNCTION guard_referral_currency();
CREATE INDEX reward_ledger_wallet ON reward_ledger(referral_user_id,currency);
CREATE TABLE invitation_request_nonces (
  digest char(64) PRIMARY KEY, expires_at timestamptz NOT NULL
);
CREATE INDEX invitation_request_expiry ON invitation_request_nonces(expires_at);

ALTER TABLE invitation_request_nonces ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON invitation_request_nonces FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON invitation_request_nonces FROM anon;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON invitation_request_nonces FROM authenticated;
  END IF;
END; $$;
