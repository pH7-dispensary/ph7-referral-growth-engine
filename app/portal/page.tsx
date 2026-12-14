import { PortalDashboard } from "@/components/portal/portal-dashboard";
import { requestDemoPortalPayout } from "@/lib/demo/actions";
import { referralDemoModeEnabled } from "@/lib/demo/config";
import { getDemoPortalData } from "@/lib/demo/data";
import { getSyntheticPatientPortalData } from "@/lib/portal/data";
import { requireDevelopmentPatientSession } from "@/lib/portal/dev-access";
import { getPostgresPatientPortalData } from "@/lib/portal/postgres-data";
import { createReferralQrSvg } from "@/lib/portal/qr";
import { currentPatientSession } from "@/lib/auth/server";
import { hasPatientAccess } from "@/lib/auth/authorization";
import { getPostgresExecutor } from "@/lib/persistence/node-postgres";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { payoutStorageConfigured } from "@/lib/portal/payout-encryption";
import { chooseRewardMarket, requestPatientPayout } from "@/lib/portal/actions";
import { csrfCookieName } from "@/lib/auth/server";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

export default async function PortalPage({searchParams}:{searchParams:Promise<{wallet?:string}>}) {
  if (referralDemoModeEnabled()) {
    const data = await getDemoPortalData();
    const qrSvg = await createReferralQrSvg(data.referralUrl);
    return <PortalDashboard data={data} qrSvg={qrSvg} payoutAction={requestDemoPortalPayout} payoutNote="Staging only: synthetic payout details are validated and stored against the isolated demo database. No banking provider is connected." />;
  }
  if (process.env.NODE_ENV !== "development") {
    const session = await currentPatientSession();
    if (!hasPatientAccess(session)) redirect("/");
    // The session-derived referral user ID is the only identifier used for this
    // query; no patient/reference identifier is accepted from the browser.
    const csrfToken=(await cookies()).get(csrfCookieName("PATIENT"))?.value;
    const market=(await getPostgresExecutor().query<{needs_market:boolean}>(
      "SELECT reward_currency IS NULL AND patient_reference ~ '^pat_eu_[1-9][0-9]*$' AS needs_market FROM referral_users WHERE id=$1",[session.referralUserId])).rows[0];
    if (market?.needs_market) return <main className="entry-shell"><section className="entry-card">
      <p className="eyebrow">pH7 Refer</p><h1>Where’s your pH7 account?</h1>
      <p className="entry-copy">Choose your country once to set the currency for new rewards. Existing balances stay in their original currency.</p>
      <form action={chooseRewardMarket}>
        <input type="hidden" name="csrfToken" value={csrfToken ?? ""}/>
        <button className="button button-dark button-full" name="market" value="GBP">United Kingdom · GBP</button>
        <button className="button button-soft button-full" style={{marginTop:12}} name="market" value="EUR">Portugal · EUR</button>
      </form></section></main>;
    const data = await getPostgresPatientPortalData(getPostgresExecutor(), session.referralUserId, (await searchParams).wallet);
    if (!data) return <main className="entry-shell"><section className="entry-card"><p className="eyebrow">pH7 Refer</p><h1>Your referral invite is being prepared.</h1><p className="entry-copy">Please try again shortly. If this continues, contact pH7 support.</p></section></main>;
    const qrSvg = await createReferralQrSvg(data.referralUrl);
    return <PortalDashboard data={data} qrSvg={qrSvg}
      payoutAction={payoutStorageConfigured() ? requestPatientPayout : undefined}
      payoutRequestKey={randomUUID()} csrfToken={csrfToken}
      payoutNote="pH7 reviews withdrawal requests manually before payment." />;
  }
  await requireDevelopmentPatientSession();
  const data = getSyntheticPatientPortalData();
  const qrSvg = await createReferralQrSvg(data.referralUrl);
  return <PortalDashboard data={data} qrSvg={qrSvg} />;
}
