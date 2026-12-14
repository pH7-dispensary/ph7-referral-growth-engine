import { requestPatientCashPayout } from "@/lib/portal/patient-payout";
import {decryptDestination} from "@/lib/portal/payout-encryption";
import { randomBytes,createHmac,randomUUID } from "node:crypto";
import { describe,expect,it } from "vitest";
import { invitation } from "@/lib/funnel/invitation";
import { DatabaseAttributionService } from "@/lib/funnel/database-attribution";
import { getPostgresExecutor,resetPostgresExecutorForTest } from "@/lib/persistence/node-postgres";
import { PostgresOperationalRepository } from "@/lib/persistence/operations-postgres";
import { getPostgresPatientPortalData } from "@/lib/portal/postgres-data";
import { getFounderDashboardData } from "@/lib/admin/data";
import { currencies, money } from "@/lib/domain/currency";
import { buildPatientPortalData } from "@/lib/portal/data";
import type { LedgerEntry } from "@/lib/domain/types";

it("displays each market without conversion and rejects mixed totals",()=>{
  expect(["GBP","EUR","AUD"].map(c=>money(1000,c as "GBP"|"EUR"|"AUD"))).toEqual(["£10","€10","A$10"]);
  expect(()=>buildPatientPortalData([], [{currency:"EUR"},{currency:"GBP"}] as LedgerEntry[])).toThrow(/mixed/);
});

describe.skipIf(process.env.PH7_WALLET_TEST!=="local")("local invite to cash",()=>{
  it("isolates wallets, rejects replay and credits only a qualifying signed event",async()=>{
    process.env.REFERRAL_DATABASE_URL="postgresql://127.0.0.1:54926/refer_test";
    const sql=getPostgresExecutor();
    try {
      expect((await sql.query<{name:string}>("SELECT current_database() AS name")).rows[0].name).toBe("refer_test");
      await sql.query("INSERT INTO programme_settings(version,programme_enabled,minimum_withdrawal_minor) VALUES ((SELECT COALESCE(MAX(version),0)+1 FROM programme_settings),true,1000)");
      await sql.query("UPDATE campaigns SET is_active=false WHERE is_active");
      await sql.query("INSERT INTO campaigns(version,name,is_active,friend_incentive_minor,referrer_reward_minor) VALUES(1,'test',true,1000,1000)");
      const key=randomBytes(32).toString("hex");
      const mac=(value:string)=>createHmac("sha256",key).update(value).digest("hex");
      const call=(body:string,sig=mac("invite.v1."+body))=>invitation(new Request("https://refer.ph7.health/api/invitations",{method:"POST",body,headers:{"x-invitation-signature":sig}}),sql,key);
      const number=()=>BigInt("0x"+randomBytes(7).toString("hex")).toString();
      for(const currency of currencies) {
        const patient=(currency==="AUD"?"pat_au_":"pat_eu_")+number();
        const request=(action:string)=>JSON.stringify({patient,action,currency,nonce:randomBytes(16).toString("hex"),at:Date.now()});
        const body=request("invite");
        expect((await call(body,"0".repeat(64))).status).toBe(401);
        const response=await call(body);
        const reply=await response.text();
        expect(response.headers.get("x-invitation-signature")).toBe(mac("offer.v1."+reply));
        expect((await call(body)).status).toBe(409);
        const {code,continued,reward,voucher}=JSON.parse(reply);
        expect({continued,reward,voucher}).toEqual({continued:false,reward:1000,voucher:1000});
        const funnel=new DatabaseAttributionService(sql);
        await funnel.resolveOffer(code);
        expect((await (await call(request("check"))).json()).continued).toBe(false);
        const journeyId=randomUUID();
        const voucherCurrency=currency==="GBP"?"EUR":"GBP";
        const {attribution}=await funnel.createOrResolveAttribution({code,journeyId,voucherCurrency});
        expect(attribution.economics.voucherCurrency).toBe(voucherCurrency);
        const again=await funnel.createOrResolveAttribution({code,journeyId,voucherCurrency:"AUD"});
        expect(again.attribution.economics.voucherCurrency).toBe(voucherCurrency);
        expect((await (await call(request("check"))).json()).continued).toBe(true);
        const id=(await sql.query<{id:string}>("SELECT id FROM referral_users WHERE patient_reference=$1",[patient])).rows[0].id;
        const portal=()=>getPostgresPatientPortalData(sql,id);
        expect((await portal())?.availableBalanceMinor).toBe(0);
        const repo=new PostgresOperationalRepository(sql);
        const friend="pat_eu_"+number();
        expect(await repo.resolveAttributionIncentive(attribution.attributionId,friend)).toEqual(voucherCurrency==="EUR"?{status:"ok",currency:"EUR",friendIncentiveMinor:1000}:{status:"ok",currency:"EUR",friendIncentiveMinor:0});
        const event={eventId:randomUUID(),eventType:"consultation.paid" as const,patientReference:friend,consultationReference:"con_eu_"+number(),attributionPublicId:attribution.attributionId};
        await repo.processWebhook(event);
        expect((await repo.processWebhook(event)).duplicate).toBe(true);
        expect(await portal()).toMatchObject({availableBalanceMinor:1000,currency});
        const account=(await sql.query<{id:string}>("INSERT INTO payout_accounts(referral_user_id,account_holder_name,iban_encrypted,iban_last4) VALUES ($1,'Test','test','1234') RETURNING id",[id])).rows[0].id;
        const payout={referralUserId:id,payoutAccountId:account,amountMinor:1000,idempotencyKey:randomUUID()};
        await expect(repo.requestPayout({...payout,currency:currency==="GBP"?"EUR":"GBP"})).rejects.toThrow();
        const user={kind:"PATIENT" as const,referralUserId:id,id:randomUUID(),tokenHash:"test",csrfTokenHash:"test",expiresAt:new Date(Date.now()+60000),invalidatedAt:null};
        process.env.PAYOUT_DATA_ENCRYPTION_KEY=randomBytes(32).toString("hex");
        const form=new FormData();
        form.set("currency",currency);form.set("amountMinor","1000");form.set("requestKey",randomUUID());
        form.set("accountHolderName","Synthetic holder");
        if(currency==="EUR") form.set("iban","GB82WEST12345698765432");
        else {form.set("method",currency==="GBP"?"UK":"AU");form.set("routing","001002");form.set("number","00123456");}
        const paid=await requestPatientCashPayout(sql,user,form);
        expect((await requestPatientCashPayout(sql,user,form)).id).toBe(paid.id);
        const stored=(await sql.query<{iban_encrypted:Buffer}>("SELECT a.iban_encrypted FROM payout_accounts a JOIN payout_requests p ON p.payout_account_id=a.id WHERE p.id=$1",[paid.id])).rows[0];
        const method=currency==="GBP"?"UK":currency==="AUD"?"AU":"IBAN";
        expect(decryptDestination(stored.iban_encrypted,id).method).toBe(method);
        expect((await portal())?.payoutAccount?.accountMask).toBe(currency==="EUR"?"•••• 5432":"•••• 3456");
        const filters = {currency, voucherCurrency, payoutStatus:"REQUESTED"} as const;
        const admin=await getFounderDashboardData(filters,sql);
        expect(admin.referrals).toMatchObject([{currency,voucherCurrency,publicAttributionId:attribution.attributionId}]);
        expect(admin.payouts).toMatchObject([{currency,destination:currency==="GBP"?"UK account":currency==="AUD"?"Australian account":"IBAN",id:paid.id,availableBalanceMinor:1000,amountMinor:1000}]);
        expect(admin.balances.find(row=>row.currency===currency)).toMatchObject({available:1000,requested:1000,paid:0});
        const other=await getFounderDashboardData({...filters,currency:voucherCurrency,voucherCurrency:"AUD"},sql);
        expect(other.payouts).toEqual([]);
        expect(other.referralCount).toBe(0);
        await repo.markPayoutPaid(paid.id,randomUUID());
        expect((await portal())?.availableBalanceMinor).toBe(0);
        await repo.processWebhook({...event,eventId:randomUUID(),eventType:"consultation.refunded"});
        expect((await portal())?.availableBalanceMinor).toBe(-1000);
        const rows=await sql.query<{currency:string}>("SELECT DISTINCT currency FROM reward_ledger WHERE referral_user_id=$1",[id]);
        expect(rows.rows).toEqual([{currency}]);
        const updated=await getFounderDashboardData(filters,sql);
        expect(updated.payouts).toEqual([]);
        expect(updated.balances.find(row=>row.currency===currency)).toMatchObject({available:-1000,requested:0,paid:1000});
      }
    } finally { await resetPostgresExecutorForTest(); }
  },30000);
});
