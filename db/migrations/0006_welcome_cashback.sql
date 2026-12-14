-- Opt in at attribution creation. Historical invitations keep the original terms.
ALTER TABLE referral_attributions ADD COLUMN welcome_cashback boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT cashback_market CHECK (NOT welcome_cashback OR
    (voucher_currency IN ('GBP','AUD') AND friend_incentive_minor > 0));

ALTER TABLE reward_ledger ADD COLUMN is_cashback boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT cashback_source CHECK (NOT is_cashback OR
    (referral_id IS NOT NULL AND payout_request_id IS NULL AND type IN ('CREDIT','REVERSAL')
      AND status='EFFECTIVE' AND currency IN ('GBP','AUD')));

CREATE UNIQUE INDEX one_cashback_entry_per_type ON reward_ledger(referral_id,type) WHERE is_cashback;
CREATE UNIQUE INDEX one_welcome_credit_per_friend ON reward_ledger(referral_user_id)
  WHERE is_cashback AND type='CREDIT';

CREATE OR REPLACE FUNCTION guard_referral_currency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_cashback THEN
    IF NOT EXISTS (
      SELECT 1 FROM referrals r
      JOIN referral_attributions a ON a.id=r.attribution_id
      JOIN referral_users u ON u.patient_reference=r.referred_patient_reference
      WHERE r.id=NEW.referral_id AND a.welcome_cashback
        AND u.id=NEW.referral_user_id AND u.id<>r.referrer_user_id
        AND a.voucher_currency=NEW.currency AND a.friend_incentive_minor=abs(NEW.amount_minor)
        AND ((NEW.type='CREDIT' AND r.status='QUALIFIED' AND u.reward_currency=NEW.currency)
          OR (NEW.type='REVERSAL' AND EXISTS (
            SELECT 1 FROM reward_ledger l WHERE l.referral_id=r.id AND l.is_cashback
              AND l.type='CREDIT' AND l.referral_user_id=u.id AND l.currency=NEW.currency
              AND l.amount_minor=-NEW.amount_minor)))
    ) THEN RAISE EXCEPTION 'Invalid welcome cashback'; END IF;
  ELSIF NEW.referral_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM referrals WHERE id=NEW.referral_id AND referrer_user_id=NEW.referral_user_id AND currency=NEW.currency
  ) THEN RAISE EXCEPTION 'Reward currency or owner mismatch'; END IF;
  IF NEW.payout_request_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM payout_requests WHERE id=NEW.payout_request_id AND referral_user_id=NEW.referral_user_id AND currency=NEW.currency
  ) THEN RAISE EXCEPTION 'Withdrawal currency or owner mismatch'; END IF;
  RETURN NEW;
END; $$;
