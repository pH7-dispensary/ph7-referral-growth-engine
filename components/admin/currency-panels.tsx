import Link from "next/link";
import { currencies, money, type Currency } from "@/lib/domain/currency";
import type { FounderDashboardData } from "@/lib/admin/data";

export function CurrencyFilter({ name, label, value }: {
  name: "currency" | "voucherCurrency";
  label: string;
  value?: Currency;
}) {
  return <label>{label}
    <select name={name} defaultValue={value ?? ""}>
      <option value="">All currencies</option>
      {currencies.map(code => <option key={code}>{code}</option>)}
    </select>
  </label>;
}

export function Wallets({ balances }: Pick<FounderDashboardData, "balances">) {
  return <section aria-label="Reward balances by currency" className="admin-wallets">
    {currencies.map(code => {
      const wallet = balances.find(row => row.currency === code);
      const amount = (key: "available" | "pending" | "paid" | "requested") => money(wallet?.[key] ?? 0, code);
      return <article key={code} className="admin-panel">
        <p className="eyebrow">{code} · Available balance</p>
        <h2>{amount("available")}</h2>
        <dl>
          <div><dt>Net welcome cashback</dt><dd>{money(wallet?.cashback ?? 0,code)}</dd></div>
          <div><dt>Pending rewards</dt><dd>{amount("pending")}</dd></div>
          <div><dt>Paid out</dt><dd>{amount("paid")}</dd></div>
          <div><dt><Link href={`/admin?tab=payouts&currency=${code}&payoutStatus=REQUESTED`}
            aria-label={`View requested payouts in ${code}`}>Requested payouts</Link></dt>
            <dd>{amount("requested")}</dd></div>
        </dl>
      </article>;
    })}
  </section>;
}

export function CampaignAmounts({ campaign, minimum }: {
  campaign: NonNullable<FounderDashboardData["activeCampaign"]>;
  minimum: number;
}) {
  return <div className="admin-terms">
    {currencies.map(code => <div key={code}>
      <strong>{code}</strong>
      <span>Give {money(campaign.friendIncentiveMinor, code)} · Get {money(campaign.referrerRewardMinor, code)}</span>
      <small>Withdrawal minimum {money(minimum, code)}</small>
    </div>)}
    <p>Give is the friend’s benefit. Get is the referrer’s cash reward. Each uses their own currency.</p>
    <p>Portugal uses a checkout voucher. UK and Australian friends earn cashback after payment.</p>
  </div>;
}
