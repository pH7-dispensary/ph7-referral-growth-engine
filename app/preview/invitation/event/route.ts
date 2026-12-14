import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { previewKey } from "../local";

// A closed test transport. Never accept contact details, patient references or free text.
const contacts = [
  {name:"Sofia", country:"Portugal", voucher:true},
  {name:"Jamie", country:"United Kingdom", voucher:false},
  {name:"Mia", country:"Australia", voucher:false},
].map(friend => ({
  ...friend,
  notes: ["I thought you might like to explore pH7.", "Here’s that pH7 invitation I mentioned.", "A little something from me, if you’re curious about pH7."].map(note =>
    "Hi "+friend.name+"! "+note+" "+(friend.voucher ? "You can get €10 off your first eligible consultation in Portugal. " : "You can get "+(friend.country==="Australia"?"A$10":"£10")+" cashback after your first qualifying paid consultation. ")+"I may earn a reward if you book and pay.")
}));
const delivery = z.object({
  to:z.number().int().min(0).max(contacts.length-1), tone:z.number().int().min(0).max(2),
  via:z.enum(["Messages","WhatsApp","In person"])
}).strict();
const token = z.string().regex(/^[a-f0-9]{32}$/);
const command = z.object({
  at:z.number().int(), nonce:token, id:token,
  action:z.enum(["status","send"]), delivery:delivery.optional()
}).strict();
type Receipt = z.infer<typeof delivery> & { ticket:string; expires:number };
const outbox = new Map<string, Receipt>();
const seen = new Map<string, number>();
const headers = { "Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer" };

export async function POST(request: Request) {
  const key = previewKey();
  const reject = () => new Response(null, {status:404,headers});
  if (!key || request.headers.get("host") !== "127.0.0.1:3418") return reject();
  const body = await request.text();
  if (body.length > 512) return reject();
  const data = await new Response(body).json().catch(() => null);
  const now = Date.now();
  for (const [id, expiry] of seen) if (expiry <= now) seen.delete(id);
  for (const [id, receipt] of outbox) if (receipt.expires <= now) outbox.delete(id);

  // Reading a synthetic inbox never changes the sender's activation or rewards.
  if (data?.action === "read") {
    if (request.headers.get("origin") !== "http://127.0.0.1:3418" || !token.safeParse(data.ticket).success) return reject();
    const record = Array.from(outbox.values()).find(r=>r.ticket===data.ticket);
    if (!record) return reject();
    const {name,country,voucher,notes}=contacts[record.to];
    return Response.json({name,country,voucher,message:notes[record.tone],via:record.via},{headers});
  }

  const sign = (value:string) => createHmac("sha256", key).update(value).digest("hex");
  const mac = request.headers.get("x-preview-signature") ?? "";
  if (!/^[0-9a-f]{64}$/.test(mac) || !timingSafeEqual(Buffer.from(mac),Buffer.from(sign("card."+body)))) return reject();
  const parsed=command.safeParse(data);
  if (!parsed.success) return reject();
  const {nonce,id,action,delivery:send,at}=parsed.data;
  if (Math.abs(now-at)>60000 || seen.has(nonce) || (action==="send")!==Boolean(send)) return reject();
  seen.set(nonce,now+121000);
  // Exactly one test envelope per activation. Recover the original on a lost response.
  let receipt=outbox.get(id);
  if (send && !receipt) {
    receipt={...send,ticket:randomBytes(16).toString("hex"),expires:now+86400000};
    outbox.set(id,receipt);
  }
  const result=JSON.stringify({id,nonce,contacts,receipt:receipt ?? null});
  return new Response(result,{headers:{...headers,"Content-Type":"application/json","x-preview-signature":sign("refer."+result)}});
}
