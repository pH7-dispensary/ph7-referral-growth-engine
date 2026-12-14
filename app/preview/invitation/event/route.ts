import { createHmac, timingSafeEqual } from "node:crypto";
import { previewKey } from "../local";

// Synthetic activity only. No referral users, campaign, external redirects or ledger.
type Method = "waiting" | "declared" | "continued";
const invites = new Map<string, { expires: number; method: Method }>();
const seen = new Map<string, number>();
const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const key = previewKey();
  const reject = () => new Response(null, {status: 404, headers});
  if (!key || request.headers.get("host") !== "127.0.0.1:3418") return reject();
  const body = await request.text();
  if (body.length > 512) return reject();
  const data = await new Response(body).json().catch(() => null);
  if (!data || typeof data.id !== "string" || !/^[a-f0-9]{32}$/.test(data.id)) return reject();
  const now = Date.now();
  for (const [id, expiry] of seen) if (expiry <= now) seen.delete(id);
  for (const [id, invite] of invites) if (invite.expires <= now) invites.delete(id);
  if (data.action === "continue") {
    const invite = invites.get(data.id);
    if (request.headers.get("origin") !== "http://127.0.0.1:3418" || !invite) return reject();
    if (invite.method === "waiting") invite.method = "continued";
    return new Response(null, {status: 204, headers});
  }
  const sign = (value: string) => createHmac("sha256", key).update(value).digest("hex");
  const mac = request.headers.get("x-preview-signature") ?? "";
  if (!/^[0-9a-f]{64}$/.test(mac) || !timingSafeEqual(Buffer.from(mac), Buffer.from(sign("card."+body))) ||
      !Number.isSafeInteger(data.at) || Math.abs(now - data.at) > 60000 ||
      typeof data.nonce !== "string" || seen.has(data.nonce) ||
      !["status","declare"].includes(data.action)) return reject();
  seen.set(data.nonce, now + 121000);
  const invite = invites.get(data.id) ?? { expires: now + 86400000, method: "waiting" };
  if (data.action === "declare" && invite.method === "waiting") invite.method = "declared";
  invites.set(data.id, invite);
  const result = JSON.stringify({id:data.id, nonce:data.nonce, method:invite.method});
  return new Response(result, { headers: {...headers, "Content-Type":"application/json", "x-preview-signature":sign("refer."+result)} });
}
