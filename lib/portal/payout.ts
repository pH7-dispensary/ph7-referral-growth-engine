import { z } from "zod";

const ibanPattern = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

function ibanMod97(value: string): number {
  let remainder = 0;
  for (const character of value) {
    const digits = /[A-Z]/.test(character) ? String(character.charCodeAt(0) - 55) : character;
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder;
}

export function normaliseIban(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function isValidIban(value: string): boolean {
  const iban = normaliseIban(value);
  return ibanPattern.test(iban) && ibanMod97(`${iban.slice(4)}${iban.slice(0, 4)}`) === 1;
}

export function maskIban(value: string): string {
  const iban = normaliseIban(value);
  return iban.length >= 4 ? `•••• ${iban.slice(-4)}` : "••••";
}

export const payoutRequestSchema = z.object({
  accountHolderName: z.string().trim().min(2).max(120),
  iban: z.string().transform(normaliseIban).refine(isValidIban, "Enter a valid IBAN."),
  amountMinor: z.number().int().positive(),
  availableBalanceMinor: z.number().int().nonnegative(),
  minimumWithdrawalMinor: z.number().int().positive(),
}).superRefine((value, context) => {
  if (value.amountMinor < value.minimumWithdrawalMinor) {
    context.addIssue({ code: "custom", path: ["amountMinor"], message: "Amount is below the withdrawal minimum." });
  }
  if (value.amountMinor > value.availableBalanceMinor) {
    context.addIssue({ code: "custom", path: ["amountMinor"], message: "Amount exceeds the available balance." });
  }
});

export type PayoutRequestInput = z.infer<typeof payoutRequestSchema>;

export type Destination =
  | { method:"IBAN"; iban:string }
  | { method:"UK"|"AU"; routing:string; number:string };

export function readDestination(form:FormData, currency:"EUR"|"GBP"|"AUD"):Destination {
  const method=form.get("method") ?? "IBAN";
  const invalid=()=>{throw new Error("Invalid bank details.");};
  if (method==="IBAN" && currency!=="AUD") {
    const raw=form.get("iban");
    if (typeof raw!=="string" || raw.length>80 || !isValidIban(raw) || form.has("routing") || form.has("number")) return invalid();
    return {method,iban:normaliseIban(raw)};
  }
  if (!((method==="UK" && currency==="GBP") || (method==="AU" && currency==="AUD")) || form.has("iban")) return invalid();
  function digits(field:string) {
    const raw=form.get(field);
    if (typeof raw!=="string" || raw.length>20 || !/^[0-9 -]+$/.test(raw)) return invalid();
    return raw.replace(/[ -]/g,"");
  }
  const routing=digits("routing"),number=digits("number");
  if (!/^\d{6}$/.test(routing) || routing==="000000" || /^0+$/.test(number) ||
      !(method==="UK"?/^\d{8}$/:/^\d{6,9}$/).test(number)) return invalid();
  return {method,routing,number};
}

export function destinationLabel(version:number) {
  return version===2?"UK account":version===3?"Australian account":version===1?"IBAN":"Bank account";
}
