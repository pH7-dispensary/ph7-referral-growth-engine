import { Logo } from "@/components/logo";
import { PayoutForm } from "@/components/portal/payout-form";
import type { PayoutActionState } from "@/lib/portal/actions";
import { ReferralSummary } from "@/components/portal/referral-summary";
import { ShareActions } from "@/components/portal/share-actions";
import type { PatientPortalData } from "@/lib/portal/data";
import { money } from "@/lib/domain/currency";
import Link from "next/link";
import { withdrawalPresentation } from "@/lib/portal/withdrawal";
import { Disclosure } from "@/components/portal/disclosure";
import { SectionLink } from "@/components/portal/section-link";
import { BackToPh7 } from "@/components/portal/back-to-ph7";

const payoutLabels = { REQUESTED: "Withdrawal requested", PAID: "Paid", REJECTED: "Not approved", CANCELLED: "Cancelled" };

function shareCopy(): string {
  return `Here’s my invitation to pH7. Take a look whenever you like. I may earn a reward after your first paid consultation.`;
}

export function PortalDashboard({
  data,
  qrSvg,
  payoutAction,
  payoutNote,
  payoutRequestKey,
  csrfToken,
}: {
  data: PatientPortalData;
  qrSvg: string;
  payoutAction?: (previousState: PayoutActionState, formData: FormData) => Promise<PayoutActionState>;
  payoutNote?: string;
  payoutRequestKey?: string;
  csrfToken?: string;
}) {
  const wallet = data.wallet ?? data.currency ?? "EUR";
  const availableCash = data.withdrawableBalanceMinor ?? data.availableBalanceMinor;
  const withdrawal = withdrawalPresentation(availableCash, data.minimumWithdrawalMinor, Boolean(payoutAction), data.withdrawalUnderReview, wallet);
  return (
    <main className="portal-shell">
      <a className="portal-skip-link" href="#invite">Skip to your invitation</a>
      <header className="portal-header">
        <Link className="brand" href="/portal" aria-label="pH7 Referral Portal"><Logo /></Link>
        <nav className="portal-nav" aria-label="Your referral space"><SectionLink target="rewards">Rewards</SectionLink><SectionLink target="activity">Activity</SectionLink><BackToPh7 /></nav>
      </header>

      <div className="portal-intro">
      <section className="portal-hero" aria-labelledby="welcome-title">
        <p className="eyebrow">pH7 Refer</p>
        <h1 id="welcome-title"><span>Invite a friend.</span> <span>Get {money(data.currentRewardMinor,data.currency ?? "EUR")} cash.</span></h1>
        <p>Your friend gets {money(data.friendIncentiveMinor,"EUR")} off in Portugal, {money(data.friendIncentiveMinor,"GBP")} cashback in the UK or {money(data.friendIncentiveMinor,"AUD")} cashback in Australia. You earn {money(data.currentRewardMinor,data.currency ?? "EUR")} after their first qualifying paid consultation.</p>
        <SectionLink className="portal-text-link" target="how-title">How your reward works <span aria-hidden="true">↗</span></SectionLink>
      </section>

      <section id="invite" tabIndex={-1} className="share-card share-card-primary" aria-labelledby="share-title">
        <div className="section-heading">
          <h2 id="share-title" className="invite-label">Your personal invite</h2>
        </div>
        <p className="referral-link" aria-label="Your referral link">{data.referralUrl}</p>
        <ShareActions referralUrl={data.referralUrl} shareText={shareCopy()} />
        <p className="subtle-code">Referral code: <span>{data.referralCode}</span></p>
        <Disclosure className="qr-disclosure" summary="Sharing in person? Show QR code">
          <div className="qr-area">
          <div role="img" aria-label="QR code for your referral link" className="qr-code" dangerouslySetInnerHTML={{ __html: qrSvg }} />
          <p><strong>In person?</strong><br />Let your friend scan this code to open your invitation.</p>
        </div>
        </Disclosure>
      </section>
      </div>

      <section id="rewards" tabIndex={-1} className="portal-rewards" aria-labelledby="balance-title">
        <div className="section-heading"><h2 id="balance-title">Your cash rewards</h2></div>
        <p className="cash-explainer">Withdraw your cash rewards by bank transfer.</p>
        {data.wallets && data.wallets.length > 1 && <nav aria-label="Reward currencies">{data.wallets.map(c =>
          <Link className="button button-soft" key={c} aria-current={wallet===c?"page":undefined} href={"/portal?wallet="+c+"#rewards"}>{c}{wallet===c?" ✓":""}</Link>)}</nav>}
        {data.welcomeCashback && <div className="welcome-credit">
          <span>Welcome cashback</span>
          <strong>{money(data.welcomeCashback.amountMinor,wallet)} {data.welcomeCashback.reversed?"reversed":data.withdrawalUnderReview?"under review":"credited"}</strong>
        </div>}
        <div className="balance-grid">
          <article className="balance-card balance-available"><span>Available cash</span><strong>{money(availableCash,wallet)}</strong>
            <p>{withdrawal.reason}</p>
            <SectionLink className={withdrawal.canRequest ? "button button-dark withdrawal-cta" : "portal-text-link"} target="withdrawal">{withdrawal.canRequest ? "Withdraw cash" : "Withdrawal information"}</SectionLink>
          </article>
          <article className="balance-card"><span>Pending cash</span><strong>{money(data.pendingBalanceMinor,wallet)}</strong><p>Awaiting release</p></article>
          <article className="balance-card"><span>Lifetime earned</span><strong>{money(data.totalEarnedMinor,wallet)}</strong><p>Includes pending rewards</p></article>
        </div>
      </section>

      <section id="activity" tabIndex={-1} className="history-section" aria-labelledby="history-title">
        <div className="section-heading"><h2 id="history-title">Referral activity</h2><span>{data.referrals.length} {data.referrals.length === 1 ? "referral" : "referrals"}</span></div>
        {data.referrals.length ? (
          <ul className="referral-list">
            {data.referrals.map((referral) => <ReferralSummary key={referral.id} referral={referral} patientLabel={referral.patientLabel} />)}
          </ul>
        ) : (
          <div className="empty-state empty-card">
            <strong>No referrals yet.</strong>
            <p>Share your invitation and your first referral will appear here.</p>
            <ShareActions referralUrl={data.referralUrl} shareText={shareCopy()} compact />
          </div>
        )}
      </section>

      <div className="portal-payment-grid">
      <section id="withdrawal" tabIndex={-1} className="payout-section" aria-label="Withdraw cash"><PayoutForm key={wallet} currency={wallet} availableBalanceMinor={availableCash} minimumWithdrawalMinor={data.minimumWithdrawalMinor} action={payoutAction} note={payoutNote} savedAccount={data.payoutAccount} requestKey={payoutRequestKey} csrfToken={csrfToken} underReview={data.withdrawalUnderReview} /></section>

      <section className="history-section payout-history" aria-labelledby="payout-title">
        <div className="section-heading"><h2 id="payout-title">Payout history</h2></div>
        {data.payouts.length ? <ul className="referral-list">{data.payouts.map((payout) => <li className="referral-row" key={payout.id}><div><p className="referral-name">{payout.paidAt?.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) ?? payout.requestedAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</p><p className="referral-detail">Bank account {payout.accountMask}</p></div><div className="referral-reward"><span className={`status-pill status-${payout.status === "PAID" ? "positive" : payout.status === "REQUESTED" ? "pending" : "muted"}`}>{payoutLabels[payout.status]}</span><strong>{money(payout.amountMinor,wallet)}</strong></div></li>)}</ul> : <p className="empty-state">Your payout requests will appear here.</p>}
      </section>
      </div>

      <section className="how-it-works" aria-labelledby="how-title">
        <h2 id="how-title" tabIndex={-1}>How your reward works</h2>
        <ol>
          <li><span aria-hidden="true">1</span><div><strong>Share your invitation</strong><small>Send your personal link to a friend who is new to pH7.</small></div></li>
          <li><span aria-hidden="true">2</span><div><strong>They complete a consultation</strong><small>Your friend receives their benefit when eligible.</small></div></li>
          <li><span aria-hidden="true">3</span><div><strong>You earn {money(data.currentRewardMinor,data.currency ?? "EUR")} in cash</strong><small>After the qualifying paid consultation, your reward has a {data.holdingPeriodDays}-day holding period before release.</small></div></li>
        </ol>
      </section>

      <section className="history-section referral-details" aria-labelledby="details-title">
        <Disclosure summary="Referral details" summaryId="details-title">
          <ul>
            <li>Your friend must be a new eligible pH7 patient.</li>
            <li>The referral must be attributed through your personal invitation.</li>
            <li>Rewards are earned only after a qualifying paid consultation.</li>
            <li>Cancelled or refunded qualifying consultations may reverse the reward.</li>
            <li>Rewards cannot be earned through self-referral.</li>
            <li>pH7 may review suspicious or duplicate referrals.</li>
          </ul>
        </Disclosure>
      </section>
      <footer className="portal-footer">pH7 Refer <span>Your friends’ personal details stay private.</span></footer>
    </main>
  );
}
