-- Existing invitations used the euro-only voucher. A new friend can choose
-- a different market from the inviter before the append-only snapshot.
ALTER TABLE referral_attributions ADD COLUMN voucher_currency char(3) NOT NULL DEFAULT 'EUR'
  CHECK (voucher_currency IN ('GBP','EUR','AUD'));
