import {it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {PayoutForm} from "@/components/portal/payout-form";
import {readDestination} from "@/lib/portal/payout";
import {encryptDestination,decryptDestination} from "@/lib/portal/payout-encryption";
const key="2".repeat(64);
for(const currency of ["GBP","AUD"] as const){
  const uk=currency==="GBP";
  const form=new FormData();
  form.set("method",uk?"UK":"AU");
  form.set("routing",uk?"01-02-03":"001-002");
  form.set("number",uk?"00123456":"001234567");
  it("preserves leading zeroes and protects "+currency+" accounts",()=>{
    const data=readDestination(form,currency);
    expect(data).toMatchObject({routing:uk?"010203":"001002",number:uk?"00123456":"001234567"});
    expect(()=>readDestination(form,uk?"AUD":"GBP")).toThrow();
    expect(()=>readDestination(form,"EUR")).toThrow();
    const bytes=encryptDestination(data,"owner",key);
    expect(decryptDestination(bytes,"owner",key)).toEqual(data);
    expect(()=>decryptDestination(bytes,"someone-else",key)).toThrow();
    bytes[0]=uk?3:2;
    expect(()=>decryptDestination(bytes,"owner",key)).toThrow();
    for (const input of ["00000000","00123x78","123","0012345678"]) {
      const invalid=new FormData();form.forEach((v,k)=>invalid.set(k,v));invalid.set("number",input);
      expect(()=>readDestination(invalid,currency)).toThrow();
    }
  });
  it("shows only appropriate "+currency+" payout methods",()=>{
    const markup=renderToStaticMarkup(<PayoutForm currency={currency} action={async()=>({status:"success"})} availableBalanceMinor={2000} minimumWithdrawalMinor={1000}/>);
    expect(markup).toContain(uk?"Sort code":"BSB");
    expect(markup).toContain("Account number");
    expect(markup.includes("IBAN")).toBe(uk);
  });
}
