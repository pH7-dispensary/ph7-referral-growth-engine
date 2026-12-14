import "server-only";
import type { Currency } from "@/lib/domain/currency";
import type { SqlExecutor } from "./postgres";

// The market comes from the immutable invitation. The account always comes
// from the verified payment event, including when the friend has never opened Refer.
export async function welcomeWallet(tx: SqlExecutor, patient: string, currency: Currency) {
  const region = currency === "AUD" ? /^pat_au_[1-9]\d*$/ : /^pat_eu_[1-9]\d*$/;
  if (currency === "EUR" || !region.test(patient)) return null;
  const owner = await tx.query<{id: string}>(`
    INSERT INTO referral_users(patient_reference,reward_currency) VALUES ($1,$2)
    ON CONFLICT (patient_reference) DO UPDATE
      SET reward_currency=COALESCE(referral_users.reward_currency,EXCLUDED.reward_currency)
      WHERE referral_users.reward_currency IS NULL OR referral_users.reward_currency=EXCLUDED.reward_currency
    RETURNING id`, [patient,currency]);
  return owner.rows[0]?.id ?? null;
}

export async function creditWelcome(tx: SqlExecutor, referralId: string, owner: string) {
  const result = await tx.query(`
    INSERT INTO reward_ledger(referral_user_id,referral_id,is_cashback,type,amount_minor,currency,idempotency_key,effective_at)
    SELECT $2,r.id,true,'CREDIT',a.friend_incentive_minor,a.voucher_currency,'welcome:credit:'||r.id,now()
    FROM referrals r JOIN referral_attributions a ON a.id=r.attribution_id
    WHERE r.id=$1 AND r.status='QUALIFIED' AND a.welcome_cashback RETURNING id`, [referralId,owner]);
  if (!result.rows.length) throw Error("Cashback could not be recorded.");
}

// Each reversal uses the original recipient, amount and currency. A later
// refund or review decision cannot debit either person twice.
export async function reverseRewards(tx: SqlExecutor, referralId: string) {
  await tx.query(`
    INSERT INTO reward_ledger(referral_user_id,referral_id,is_cashback,type,amount_minor,currency,idempotency_key,effective_at)
    SELECT l.referral_user_id,l.referral_id,l.is_cashback,'REVERSAL',-l.amount_minor,l.currency,'reverse:'||l.id,now()
    FROM reward_ledger l WHERE l.referral_id=$1 AND l.type='CREDIT' AND l.status='EFFECTIVE'
      AND NOT EXISTS (SELECT 1 FROM reward_ledger v WHERE v.referral_id=l.referral_id
        AND v.is_cashback=l.is_cashback AND v.type='REVERSAL' AND v.status='EFFECTIVE')
    ON CONFLICT (idempotency_key) DO NOTHING`, [referralId]);
}

export const walletReviewQuery = `SELECT r.id FROM referrals r WHERE r.status='FRAUD_REVIEW'
  AND (r.referrer_user_id=$1 OR EXISTS (SELECT 1 FROM reward_ledger l
    WHERE l.referral_id=r.id AND l.is_cashback AND l.referral_user_id=$1)) LIMIT 1`;
