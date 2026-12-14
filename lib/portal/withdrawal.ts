import { money, type Currency } from "@/lib/domain/currency";

/** Presentation eligibility only. The existing payout service authorises requests. */
export function withdrawalPresentation(availableMinor: number, minimumMinor: number, hasAction: boolean, underReview = false, currency:Currency="EUR") {
  const canRequest = !underReview && hasAction && minimumMinor > 0 && availableMinor >= minimumMinor;
  const reason = underReview ? "Withdrawals are under review. Your cash remains recorded."
    : availableMinor <= 0
    ? "Your rewards will appear here when they become available."
    : minimumMinor > 0 && availableMinor < minimumMinor
      ? `Withdrawals start at ${money(minimumMinor,currency)}.`
      : !hasAction
        ? "Online withdrawals are not available yet."
        : minimumMinor <= 0
          ? "Withdrawals are currently unavailable."
          : "Requests are reviewed by pH7 before payment.";
  return { canRequest, reason };
}
