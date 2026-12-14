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
        <p>Explore online consultations with pH7. There’s no obligation to book.</p>
      </section>
      <form action={`/r/${offer.code}/continue`} method="post" className="funnel-cta">
        <fieldset className="friend-markets">
          <legend>Where are you based?</legend>
          {(["EUR","GBP","AUD"] as const).map(c=><label key={c}>
            <input type="radio" name="voucherCurrency" required value={c}/>
            <span>{c==="EUR"?"Portugal":c==="GBP"?"United Kingdom":"Australia"}</span>
            {c==="EUR" && <strong>{money(offer.friendIncentiveMinor,c)} off</strong>}
          </label>)}
        </fieldset>
        <div className="friend-terms">In Portugal, eligible new patients get {money(offer.friendIncentiveMinor,"EUR")} off their first consultation. UK and Australian vouchers aren’t available yet.</div>
        <button className="button button-dark button-full" type="submit">Continue to pH7</button>
        <p>Continuing links this invitation to your visit. Your friend may earn a reward after your first qualifying paid consultation.</p>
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
