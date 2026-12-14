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
        <p className="eyebrow">A welcome from a friend</p>
        <h1>You’ve been invited to try pH7.</h1>
        <p>Use your invitation when you join. There’s no obligation to book.</p>
      </section>
      <form action={`/r/${offer.code}/continue`} method="post" className="funnel-cta">
        <fieldset className="friend-markets">
          <legend>Your welcome voucher</legend>
          <p>Choose your own checkout currency.</p>
          {(["GBP","EUR","AUD"] as const).map(c=><label key={c}>
            <input type="radio" name="voucherCurrency" required value={c}/>
            <span>{c==="EUR"?"Portugal":c==="GBP"?"United Kingdom":"Australia"}</span>
            <strong>{money(offer.friendIncentiveMinor,c)}</strong>
          </label>)}
        </fieldset>
        <div className="friend-terms">Only eligible Viva checkouts in Portugal can apply a euro voucher to your first consultation. UK and Australian checkout redemption is currently unavailable.</div>
        <button className="button button-dark button-full" type="submit">Continue to pH7</button>
        <p>Continuing links your visit to this invitation. Your friend may earn a reward after your first eligible paid consultation.</p>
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
