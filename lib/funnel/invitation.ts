import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { PostgresAuthRepository } from "@/lib/auth/postgres";
import type { SqlExecutor } from "@/lib/persistence/postgres";
import { currencies } from "@/lib/domain/currency";
import { toMinorUnits } from "@/lib/portal/money";

const request = z.object({
  at:z.number().int(), nonce:z.string().regex(/^[a-f0-9]{32}$/),
  action:z.enum(["offer","invite","check","profile"]), currency:z.enum(currencies).optional(),
  patient:z.string().regex(/^pat_(eu|au)_[1-9][0-9]*$/).optional(),
}).strict();
const headers = {"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"};
const reject = (status:number) => new Response(null,{status,headers});

export async function invitation(req:Request, db:SqlExecutor, key:string) {
  const sign = (s:string) => createHmac("sha256",key).update(s).digest("hex");
  const mac = req.headers.get("x-invitation-signature") ?? "";
  if (!/^[a-f0-9]{64}$/.test(key) || !/^[a-f0-9]{64}$/.test(mac) || Number(req.headers.get("content-length")) > 512) return reject(401);
  const body = await req.text();
  if (body.length>512 || !timingSafeEqual(Buffer.from(mac),Buffer.from(sign("invite.v1."+body)))) return reject(401);
  const parsed = request.safeParse(await new Response(body).json().catch(()=>null));
  if (!parsed.success || Math.abs(Date.now()-parsed.data.at)>60000) return reject(400);
  const {action,patient,currency,nonce} = parsed.data;
  if ((action==="offer") !== !patient || (action==="invite" && !currency)) return reject(400);
  try {
    const result = await db.transaction(async tx=>{
      await tx.query("DELETE FROM invitation_request_nonces WHERE expires_at<=now()");
      const claimed = await tx.query("INSERT INTO invitation_request_nonces(digest,expires_at) VALUES($1,now()+interval '125 seconds') ON CONFLICT DO NOTHING RETURNING digest",[createHash("sha256").update(nonce).digest("hex")]);
      if (!claimed.rows.length) return null;
      const campaign = (await tx.query<{reward:string;voucher:string}>(`
        SELECT referrer_reward_minor AS reward, friend_incentive_minor AS voucher FROM campaigns
        WHERE is_active AND qualification_event='consultation.paid'
        AND (starts_at IS NULL OR starts_at<=now()) AND (ends_at IS NULL OR ends_at>now())
        AND (SELECT programme_enabled FROM programme_settings ORDER BY version DESC LIMIT 1)
      `)).rows[0];
      if (!campaign) throw Error();
      const offer = {nonce,currency,reward:toMinorUnits(campaign.reward,"reward"),voucher:toMinorUnits(campaign.voucher,"voucher")};
      if (!patient) return offer;
      if (action==="profile") {
        const current = (await tx.query<{reward_currency:string|null}>("SELECT reward_currency FROM referral_users WHERE patient_reference=$1",[patient])).rows[0];
        return {...offer,currency:current?.reward_currency ?? currency};
      }
      if (action==="invite") {
        const user = (await tx.query<{id:string}>(`INSERT INTO referral_users(patient_reference,reward_currency)
          VALUES($1,$2) ON CONFLICT (patient_reference) DO UPDATE SET reward_currency=COALESCE(referral_users.reward_currency,EXCLUDED.reward_currency) RETURNING id`,[patient,currency])).rows[0];
        const hasCodes = await tx.query<{is_active:boolean}>("SELECT is_active FROM referral_codes WHERE referral_user_id=$1",[user.id]);
        if (!hasCodes.rows.length) await new PostgresAuthRepository(tx).ensureActiveReferralCode(tx,user.id);
      }
      const entry = (await tx.query<{code:string;continued:boolean;currency:string}>(`
        SELECT ru.reward_currency AS currency,rc.code, EXISTS(SELECT 1 FROM referral_attributions a
          JOIN referral_codes previous ON previous.id=a.referral_code_id WHERE previous.referral_user_id=ru.id) continued
        FROM referral_users ru JOIN referral_codes rc ON rc.referral_user_id=ru.id AND rc.is_active
        WHERE ru.patient_reference=$1 AND ru.reward_currency IS NOT NULL`,[patient])).rows[0];
      if (!entry) throw Error();
      return {...offer,currency:entry.currency,code:entry.code,continued:entry.continued};
    });
    if (!result) return reject(409);
    const reply=JSON.stringify(result);
    return new Response(reply,{headers:{...headers,"Content-Type":"application/json","x-invitation-signature":sign("offer.v1."+reply)}});
  } catch { return reject(503); }
}
