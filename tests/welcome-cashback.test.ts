import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID, randomBytes } from "node:crypto";
import { POST as resolve } from "@/app/api/attributions/resolve/route";
import { POST as webhook } from "@/app/api/webhooks/ph7/route";
import { getPostgresExecutor,resetPostgresExecutorForTest } from "@/lib/persistence/node-postgres";
import { PostgresOperationalRepository } from "@/lib/persistence/operations-postgres";
import { PostgresAuthRepository } from "@/lib/auth/postgres";
import { DatabaseAttributionService } from "@/lib/funnel/database-attribution";
import { createWebhookSignature } from "@/lib/webhook/signature";
import { currencies, type Currency } from "@/lib/domain/currency";
import { getPostgresPatientPortalData } from "@/lib/portal/postgres-data";
import { requestPatientCashPayout } from "@/lib/portal/patient-payout";
import { getFounderDashboardData } from "@/lib/admin/data";

const secret=()=>randomBytes(32).toString("hex");
const patient=(currency:Currency)=>"pat_"+(currency==="AUD"?"au":"eu")+"_"+BigInt("0x"+secret().slice(0,13));
const database=()=>getPostgresExecutor();
const repository=()=>new PostgresOperationalRepository(database());

function signed(data:object, valid=true, timestamp=new Date().toISOString()) {
  const body=JSON.stringify(data);
  const signature=createWebhookSignature({body,secret:valid?process.env.PH7_WEBHOOK_SECRET!:secret(),timestamp});
  return new Request("https://refer.example.test/",{method:"POST",body,headers:{
    "x-ph7-timestamp":timestamp,"x-ph7-signature":signature,"content-type":"application/json",
  }});
}

async function account(patientReference:string,currency?:Currency) {
  const expiresAt=new Date(Date.now()+60000);
  const auth=new PostgresAuthRepository(database());
  const subject=await auth.consumeHandoffAndCreatePatientSession({
    handoff:{patientReference,nonce:secret(),issuer:"test",issuedAt:new Date(),expiresAt,emailHash:secret(),currency},
    tokenHash:secret(),csrfTokenHash:secret(),expiresAt,
  });
  if(subject.kind!=="PATIENT") throw Error("Expected patient");
  return {...subject,expiresAt,tokenHash:secret(),csrfTokenHash:secret(),id:randomUUID(),invalidatedAt:null};
}

async function pair(inviter:Currency,market:Currency,friend=patient(market)) {
  const referrer=await account(patient(inviter),inviter);
  const portal=async()=>getPostgresPatientPortalData(database(),referrer.referralUserId);
  const code=(await portal())!.referralCode;
  const {attribution}=await new DatabaseAttributionService(database()).createOrResolveAttribution({
    code,journeyId:randomUUID(),voucherCurrency:market,
  });
  const identity={patient_reference:friend,attribution_id:attribution.attributionId};
  const consultation="con_"+randomUUID();
  const event=(type="consultation.paid",id=randomUUID(),visit=consultation,valid=true)=>{
    const timestamp=new Date().toISOString();
    return webhook(signed({...identity,consultation_reference:visit,type,event_id:id,timestamp},valid,timestamp));
  };
  return {referrer,portal,identity,event,friend};
}

describe.skipIf(process.env.PH7_WALLET_TEST!=="local")("signed welcome rewards on isolated PostgreSQL",()=>{
  beforeAll(async()=>{
    process.env.REFERRAL_DATABASE_URL="postgresql://127.0.0.1:54926/refer_test";
    process.env.PH7_WEBHOOK_SECRET=secret();
    process.env.PAYOUT_DATA_ENCRYPTION_KEY=secret();
    const sql=database();
    expect((await sql.query<{db:string}>("SELECT current_database() AS db")).rows[0].db).toBe("refer_test");
    await sql.query("INSERT INTO programme_settings(version,programme_enabled,minimum_withdrawal_minor) VALUES ((SELECT COALESCE(MAX(version),0)+1 FROM programme_settings),true,1000)");
    await repository().setCampaign({active:true,friendIncentiveMinor:1000,referrerRewardMinor:1000});
  });
  afterAll(resetPostgresExecutorForTest);

  for(const inviter of currencies) for(const market of currencies) {
    it(`${inviter} inviter and ${market} friend receive the correct separate benefits`,async()=>{
      const {event,identity,portal,friend}=await pair(inviter,market);
      expect(await (await resolve(signed(identity))).json()).toEqual({
        attribution_id:identity.attribution_id,friend_incentive_minor:market==="EUR"?1000:0,currency:"EUR",
      });
      expect((await event(undefined,undefined,undefined,false)).status).toBe(400);
      expect((await portal())?.availableBalanceMinor).toBe(0);
      const id=randomUUID();
      const responses=await Promise.all([event(undefined,id),event(undefined,id),event()]);
      expect(responses.map(r=>r.status)).toEqual([200,200,200]);
      await event(undefined,undefined,"con_another");
      await event("consultation.refunded",undefined,"con_another");
      const sender=await portal();
      expect(sender).toMatchObject({availableBalanceMinor:1000,currency:inviter});
      expect(sender?.welcomeCashback).toBeUndefined();
      const member=await account(friend);
      const wallet=()=>getPostgresPatientPortalData(database(),member.referralUserId);
      const detail=(await getFounderDashboardData({referralId:sender!.referrals[0].id},database())).selectedReferral;
      expect(detail?.ledger).toHaveLength(market==="EUR"?1:2);
      expect(detail?.ledger).toContainEqual(expect.objectContaining({amountMinor:1000,currency:inviter,cashback:false}));
      let payout;
      if(market==="EUR") {
        expect((await wallet())?.availableBalanceMinor).toBe(0);
      } else {
        expect(detail?.ledger).toContainEqual(expect.objectContaining({amountMinor:1000,currency:market,cashback:true}));
        expect(await wallet()).toMatchObject({currency:market,availableBalanceMinor:1000,referrals:[],welcomeCashback:{amountMinor:1000,reversed:false}});
        const form=new FormData();
        for(const [field,value] of Object.entries({currency:market,amountMinor:"1000",requestKey:randomUUID(),accountHolderName:"Synthetic Friend",method:market==="GBP"?"UK":"AU",routing:"001002",number:"00123456"}))form.set(field,value);
        payout=await requestPatientCashPayout(database(),member,form);
        expect((await wallet())?.withdrawableBalanceMinor).toBe(0);
      }
      expect((await event("consultation.refunded")).status).toBe(200);
      await event("consultation.refunded");
      await event();
      expect((await portal())?.availableBalanceMinor).toBe(0);
      expect((await wallet())?.availableBalanceMinor).toBe(0);
      if(payout) {
        expect((await wallet())?.welcomeCashback?.reversed).toBe(true);
        await expect(repository().markPayoutPaid(payout.id,randomUUID())).rejects.toThrow(/balance/);
      }
    });
  }
  it("preserves the recorded ten even when an admin later changes the campaign",async()=>{
    const p=await pair("AUD","GBP");
    await repository().setCampaign({active:true,friendIncentiveMinor:700,referrerRewardMinor:1300});
    try {
      await p.event();
      expect((await p.portal())?.availableBalanceMinor).toBe(1000);
      const owner=await account(p.friend);
      expect((await getPostgresPatientPortalData(database(),owner.referralUserId))?.welcomeCashback?.amountMinor).toBe(1000);
    } finally {
      await repository().setCampaign({active:true,friendIncentiveMinor:1000,referrerRewardMinor:1000});
    }
  });
  it("keeps previous UK attributions on their original non-cash terms",async()=>{
    const p=await pair("EUR","GBP");
    const id="attr_"+randomUUID().replaceAll("-","");
    await database().query(`INSERT INTO referral_attributions(referral_code_id,campaign_id,campaign_version,
      programme_settings_version,friend_incentive_minor,referrer_reward_minor,currency,qualification_event,
      holding_period_days,public_id,journey_context_hash,voucher_currency)
      SELECT referral_code_id,campaign_id,campaign_version,programme_settings_version,
        friend_incentive_minor,referrer_reward_minor,currency,qualification_event,holding_period_days,$1,$2,voucher_currency
      FROM referral_attributions WHERE public_id=$3`,[id,secret(),p.identity.attribution_id]);
    expect(await repository().resolveAttributionIncentive(id,p.friend)).toEqual({status:"unsupported_checkout"});
    await repository().processWebhook({eventId:randomUUID(),eventType:"consultation.paid",patientReference:p.friend,
      consultationReference:randomUUID(),attributionPublicId:id});
    const member=await account(p.friend,"GBP");
    expect((await getPostgresPatientPortalData(database(),member.referralUserId))?.availableBalanceMinor).toBe(0);
    expect((await p.portal())?.availableBalanceMinor).toBe(1000);
  });
  it("rejects self-referral for both benefits",async()=>{
    const p=await pair("GBP","GBP");
    const source=(await database().query<{patient_reference:string}>("SELECT patient_reference FROM referral_users WHERE id=$1",[p.referrer.referralUserId])).rows[0];
    const identity={...p.identity,patient_reference:source.patient_reference};
    expect((await resolve(signed(identity))).status).toBe(409);
    const timestamp=new Date().toISOString();
    expect((await webhook(signed({...identity,type:"consultation.paid",timestamp,event_id:randomUUID(),consultation_reference:randomUUID()},true,timestamp))).status).toBe(200);
    expect(await p.portal()).toMatchObject({availableBalanceMinor:0,withdrawalUnderReview:true});
  });
  it("blocks a forged cashback recipient and an incompatible wallet",async()=>{
    const p=await pair("GBP","AUD");
    await p.event();
    const ref=(await p.portal())!.referrals[0];
    for(const currency of ["GBP","AUD"]) {
      await expect(database().query(`INSERT INTO reward_ledger(referral_user_id,referral_id,is_cashback,type,amount_minor,currency,idempotency_key)
        VALUES ($1,$2,true,'CREDIT',1000,$3,$4)`,[p.referrer.referralUserId,ref.id,currency,randomUUID()])).rejects.toThrow(/Invalid welcome cashback/);
    }
    expect((await p.portal())?.availableBalanceMinor).toBe(1000);
  });
  it("never changes a known euro account to a UK wallet from the public country choice",async()=>{
    const existing=patient("EUR");
    const member=await account(existing,"EUR");
    const p=await pair("GBP","GBP",existing);
    await p.event();
    expect(await p.portal()).toMatchObject({availableBalanceMinor:0,withdrawalUnderReview:true});
    expect(await getPostgresPatientPortalData(database(),member.referralUserId)).toMatchObject({currency:"EUR",availableBalanceMinor:0});
  });
  it("blocks a refund delivered before the paid notification",async()=>{
    const p=await pair("EUR","GBP");
    await p.event("consultation.refunded");
    await p.event();
    expect((await p.portal())?.availableBalanceMinor).toBe(0);
    expect((await p.portal())?.referrals[0].status).toBe("CANCELLED");
  });
  it("holds a market conflict without overwriting an existing account",async()=>{
    const p=await pair("GBP","AUD",patient("GBP"));
    await p.event();
    expect(await p.portal()).toMatchObject({availableBalanceMinor:0,withdrawalUnderReview:true});
  });
  it("rejects a second invitation for a previously rewarded friend",async()=>{
    const p=await pair("GBP","GBP");
    const other=await pair("AUD","GBP",p.friend);
    await p.event();
    await other.event();
    expect((await other.portal())?.availableBalanceMinor).toBe(0);
    const owner=await account(p.friend);
    expect((await getPostgresPatientPortalData(database(),owner.referralUserId))?.availableBalanceMinor).toBe(1000);
  });
  it("holds both wallets through review and reverses both on rejection",async()=>{
    const p=await pair("EUR","AUD");
    await p.event();
    const owner=await account(p.friend);
    const flag=await repository().flagFraud((await p.portal())!.referrals[0].id,"MANUAL_FLAG");
    const friend=()=>getPostgresPatientPortalData(database(),owner.referralUserId);
    expect((await friend())?.withdrawalUnderReview).toBe(true);
    await repository().resolveFraud(flag.id,"REJECTED");
    expect((await friend())?.availableBalanceMinor).toBe(0);
    expect((await p.portal())?.availableBalanceMinor).toBe(0);
  });
});
