import { Logo } from "@/components/logo";
import type { FriendOffer, FunnelUnavailableReason } from "@/lib/funnel/attribution";
import { unavailableOfferCopy } from "@/lib/funnel/copy";
import { money } from "@/lib/domain/currency";
import Link from "next/link";

function FunnelFrame({ children }: { children: React.ReactNode }) {
  return <main className="funnel-shell"><header className="funnel-header"><Link className="brand" href="/" aria-label="pH7"><Logo /></Link><span>Friend invitation</span></header>{children}</main>;
}

export function FriendFunnel({ offer }: { offer: FriendOffer }) {
  return (
    <FunnelFrame>
      <section className="funnel-hero">
        <h1>A welcome from a friend</h1>
        <p>Choose your country to see how your welcome offer works.</p>
      </section>
      <form action={`/r/${offer.code}/continue`} method="post" className="funnel-cta">
        <fieldset className="friend-markets">
          <legend>Where are you based?</legend>
          {(["EUR","GBP","AUD"] as const).map(c=><label key={c}>
            <input type="radio" name="voucherCurrency" required value={c}/>
            <span>{c==="EUR"?"Portugal":c==="GBP"?"United Kingdom":"Australia"}</span>
            <strong>{money(offer.friendIncentiveMinor,c)} {c==="EUR"?"off":"cashback"}</strong>
          </label>)}
        </fieldset>
        <div className="friend-terms">
          <span className="offer-intro">For eligible new patients on their first consultation.</span>
          <span className="offer-voucher">Check for your {money(offer.friendIncentiveMinor,"EUR")} discount at checkout before you pay for your first consultation.</span>
          <span className="offer-cash">Pay in full for your first consultation. After your payment qualifies, open pH7 Refer to withdraw your cashback by bank transfer.</span>
        </div>
        <button className="button button-dark button-full" type="submit">Continue to pH7</button>
        <p>For eligible new patients. Continuing links this invitation to your account. Your friend may earn a reward after your first paid consultation.</p>
        <Link className="friend-skip" href="/">No thanks</Link>
      </form>
    </FunnelFrame>
  );
}

export function UnavailableFriendOffer({ reason }: { reason: FunnelUnavailableReason }) {
  const copy = unavailableOfferCopy(reason);
  return (
    <FunnelFrame>
      <section className="unavailable-card">
        <div className="unavailable-mark" aria-hidden="true">—</div>
        <p className="eyebrow">Referral invitation</p>
        <h1>{copy.title}</h1>
        <p>{copy.description}</p>
        <Link className="button button-soft" href="/">Return to pH7</Link>
      </section>
    </FunnelFrame>
  );
}
