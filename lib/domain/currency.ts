export const currencies = ["GBP", "EUR", "AUD"] as const;
export type Currency = typeof currencies[number];
export function isCurrency(input: unknown): input is Currency {
  return currencies.some(currency => currency === input);
}
export function money(minor: number, currency: Currency): string {
  if (!Number.isSafeInteger(minor) || !isCurrency(currency)) throw Error("Invalid money");
  const formatted = new Intl.NumberFormat("en-GB", {
    style: "currency", currency, minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2,
  }).format(minor / 100);
  return currency === "AUD" ? formatted.replace("AU$", "A$") : formatted;
}
