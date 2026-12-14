import { type Currency, isCurrency } from "@/lib/domain/currency";
import "server-only";
import { walletReviewQuery } from "@/lib/persistence/welcome-cashback";

import type { LedgerEntry, Referral, ReferralStatus } from "@/lib/domain/types";
import type { PatientPortalData, PortalPayoutHistoryItem } from "@/lib/portal/data";
import { buildPatientPortalData } from "@/lib/portal/data";
import { toMinorUnits } from "@/lib/portal/money";
import { buildReferralUrl } from "@/lib/portal/referral-link";
import type { SqlExecutor } from "@/lib/persistence/postgres";

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export async function getPostgresPatientPortalData(
  sql: SqlExecutor,
  referralUserId: string,
  selected?: string,
): Promise<PatientPortalData | null> {
  const [code, programme, referrals, ledger, payouts, review] = await Promise.all([
    sql.query<{ code: string; reward_currency:Currency|null }>(
      "SELECT code,reward_currency FROM referral_codes JOIN referral_users ON referral_users.id=referral_codes.referral_user_id WHERE referral_user_id=$1 AND is_active=true LIMIT 1",
      [referralUserId],
    ),
    sql.query<{
      friend_incentive_minor: string | number;
      referrer_reward_minor: string | number;
      holding_period_days: number;
      minimum_withdrawal_minor: string | number;
    }>(
      `SELECT c.friend_incentive_minor, c.referrer_reward_minor, c.holding_period_days,
        (SELECT CASE WHEN programme_enabled THEN minimum_withdrawal_minor ELSE 0 END FROM programme_settings ORDER BY version DESC LIMIT 1) AS minimum_withdrawal_minor
       FROM campaigns c
       WHERE c.is_active=true AND (SELECT programme_enabled FROM programme_settings ORDER BY version DESC LIMIT 1)=true
       AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
       ORDER BY c.version DESC LIMIT 1`,
    ),
    sql.query<{
      id: string;
      public_id: string;
      status: ReferralStatus;
      status_before_fraud_review: ReferralStatus | null;
      campaign_id: string;
      campaign_version: number;
      programme_settings_version: number;
      friend_incentive_minor: string | number;
      referrer_reward_minor: string | number;
      currency: import("@/lib/domain/currency").Currency;
      qualification_event: "consultation.paid";
      holding_period_days: number;
      reward_cap_minor: string | number | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT r.id, a.public_id, r.status, r.status_before_fraud_review, r.campaign_id, r.campaign_version,
        r.programme_settings_version, r.friend_incentive_minor, r.referrer_reward_minor, r.currency,
        r.qualification_event, r.holding_period_days, r.reward_cap_minor, r.created_at, r.updated_at
       FROM referrals r
       JOIN referral_attributions a ON a.id=r.attribution_id
       WHERE r.referrer_user_id=$1
       ORDER BY r.created_at DESC`,
      [referralUserId],
    ),
    sql.query<LedgerEntry & {is_cashback:boolean}>(
      `SELECT id, is_cashback, referral_id AS "referralId", payout_request_id AS "payoutRequestId", type,
        amount_minor AS "amountMinor", currency, status, idempotency_key AS "idempotencyKey",
        effective_at AS "effectiveAt", created_at AS "createdAt"
       FROM reward_ledger
       WHERE referral_user_id=$1
       ORDER BY created_at`,
      [referralUserId],
    ),
    sql.query<{
      id: string;
      currency:Currency;
      amount_minor: string | number;
      status: PortalPayoutHistoryItem["status"];
      requested_at: Date | string;
      paid_at: Date | string | null;
      iban_last4: string; account_id:string; format:number;
    }>(
      `SELECT p.id, p.currency, p.amount_minor, p.status, p.requested_at, p.paid_at, a.iban_last4, a.id AS account_id, get_byte(a.iban_encrypted,0) AS format
       FROM payout_requests p
       JOIN payout_accounts a ON a.id=p.payout_account_id AND a.referral_user_id=p.referral_user_id
       WHERE p.referral_user_id=$1
       ORDER BY p.created_at DESC`,
      [referralUserId],
    ),
    sql.query(walletReviewQuery,[referralUserId]),
  ]);

  const referralCode = code.rows[0]?.code;
  const campaign = programme.rows[0];
  if (!referralCode || !campaign) return null;

  const referralModels: PatientPortalData["referrals"] = referrals.rows.map((row, index) => ({
    id: row.id,
    referrerUserId: referralUserId,
    attributionId: row.public_id,
    status: row.status,
    statusBeforeFraudReview: row.status_before_fraud_review,
    patientLabel: `Friend ${index + 1}`,
    economics: Object.freeze({
      campaignId: row.campaign_id,
      campaignVersion: row.campaign_version,
      programmeSettingsVersion: row.programme_settings_version,
      friendIncentiveMinor: toMinorUnits(row.friend_incentive_minor, "friend incentive"),
      referrerRewardMinor: toMinorUnits(row.referrer_reward_minor, "referrer reward"),
      currency: row.currency,
      qualificationEvent: row.qualification_event,
      holdingPeriodDays: row.holding_period_days,
      rewardCapMinor: row.reward_cap_minor === null ? null : toMinorUnits(row.reward_cap_minor, "reward cap"),
      capturedAt: asDate(row.created_at),
    }),
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  }));

  const ledgerRows = ledger.rows.map((row) => ({
    ...row,
    amountMinor: toMinorUnits(row.amountMinor, "portal ledger amount"),
    effectiveAt: row.effectiveAt ? asDate(row.effectiveAt) : null,
    createdAt: asDate(row.createdAt),
  }));

  const currency = code.rows[0].reward_currency ?? "EUR";
  const wallets = [...new Set([currency, ...ledgerRows.map(r => r.currency), ...payouts.rows.map(r => r.currency)])];
  const wallet = isCurrency(selected) && wallets.includes(selected) ? selected : currency;
  const totals = buildPatientPortalData(referralModels.filter(r => r.economics.currency === wallet), ledgerRows.filter(r => r.currency === wallet));
  const welcome = ledgerRows.filter(row=>row.currency===wallet && row.is_cashback && row.status==="EFFECTIVE");
  const credit = welcome.find(row=>row.type==="CREDIT");
  const requests = payouts.rows.filter(r => r.currency === wallet);
  let savedAccount:{account_id:string;iban_last4:string}|undefined=requests.find(row=>(wallet==="EUR"?[1]:wallet==="GBP"?[1,2]:[3]).includes(row.format));
  // Before wallet localisation, a saved IBAN could predate its first euro withdrawal.
  if (!savedAccount && wallet==="EUR") {
    savedAccount=(await sql.query<{account_id:string;iban_last4:string}>(`SELECT id AS account_id,iban_last4
      FROM payout_accounts a WHERE a.referral_user_id=$1 AND get_byte(a.iban_encrypted,0)=1
      AND NOT EXISTS(SELECT 1 FROM payout_requests p WHERE p.payout_account_id=a.id)
      ORDER BY a.created_at DESC LIMIT 1`,[referralUserId])).rows[0];
  }
  return {
    ...totals, currency, wallet, wallets,
    withdrawableBalanceMinor: Math.max(0, totals.availableBalanceMinor - requests.filter(row => row.status === "REQUESTED").reduce((sum,row) => sum + toMinorUnits(row.amount_minor,"requested withdrawal"),0)),
    withdrawalUnderReview: review.rows.length>0,
    welcomeCashback: credit ? {amountMinor:credit.amountMinor,reversed:welcome.some(row=>row.type==="REVERSAL")} : undefined,
    payoutAccount: savedAccount ? { id:savedAccount.account_id, accountMask: `•••• ${savedAccount.iban_last4}` } : undefined,
    syntheticPatientName: "pH7 patient",
    displayName: "there",
    referralCode,
    referralUrl: buildReferralUrl(referralCode),
    friendIncentiveMinor: toMinorUnits(campaign.friend_incentive_minor, "friend incentive"),
    currentRewardMinor: toMinorUnits(campaign.referrer_reward_minor, "current reward"),
    holdingPeriodDays: campaign.holding_period_days,
    minimumWithdrawalMinor: toMinorUnits(campaign.minimum_withdrawal_minor ?? 0, "minimum withdrawal"),
    payouts: requests.map((row) => ({
      id: row.id,
      amountMinor: toMinorUnits(row.amount_minor, "payout amount"),
      status: row.status,
      requestedAt: asDate(row.requested_at),
      paidAt: row.paid_at ? asDate(row.paid_at) : null,
      accountMask: `•••• ${row.iban_last4}`,
    })),
  };
}
