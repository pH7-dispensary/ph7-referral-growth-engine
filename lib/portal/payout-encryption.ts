import "server-only";
import {readDestination,type Destination} from "./payout";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey(value = process.env.PAYOUT_DATA_ENCRYPTION_KEY): Buffer {
  if (!value || !(/^[a-fA-F0-9]{64}$/.test(value) || /^[A-Za-z0-9+/]{43}=$/.test(value))) throw new Error("Secure payout storage is unavailable.");
  const key = Buffer.from(value, /^[a-fA-F0-9]{64}$/.test(value) ? "hex" : "base64");
  if (key.length !== 32) throw new Error("Secure payout storage is unavailable.");
  if (!/^[a-fA-F0-9]{64}$/.test(value) && key.toString("base64") !== value) throw new Error("Secure payout storage is unavailable.");
  return key;
}
export function payoutStorageConfigured(): boolean {
  try { encryptionKey(); return true; } catch { return false; }
}
/** Versioned AES-256-GCM envelope. AAD binds ciphertext to its authenticated owner. */
export function encryptPayoutIban(iban:string,referralUserId:string,keyValue?:string) {
  return encryptDestination({method:"IBAN",iban}, referralUserId,keyValue);
}

function binding(version:number,owner:string) {
  return Buffer.from(version===1 ? "payout-account:"+owner : "payout-account:v"+version+":"+owner);
}

export function encryptDestination(destination:Destination, referralUserId:string,keyValue?:string):Buffer {
  const version=destination.method==="IBAN"?1:destination.method==="UK"?2:3;
  const value=destination.method==="IBAN"?destination.iban:destination.routing+"."+destination.number;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(keyValue), iv);
  cipher.setAAD(binding(version,referralUserId));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([Buffer.from([version]), iv, cipher.getAuthTag(), encrypted]);
}
/** Server-only operational seam; never return decrypted values to patient UI. */
export function decryptPayoutIban(envelope: Buffer, referralUserId: string, keyValue?: string): string {
  const data=decryptDestination(envelope,referralUserId,keyValue);
  if(data.method!=="IBAN") throw Error("Expected IBAN");
  return data.iban;
}
export function decryptDestination(envelope:Buffer,referralUserId:string,keyValue?:string):Destination {
  const version=envelope[0];
  if (![1,2,3].includes(version) || envelope.length <= 29) throw new Error("Invalid encrypted payout data.");
  const cipher = createDecipheriv("aes-256-gcm", encryptionKey(keyValue), envelope.subarray(1,13));
  cipher.setAAD(binding(version,referralUserId));
  cipher.setAuthTag(envelope.subarray(13,29));
  const value=Buffer.concat([cipher.update(envelope.subarray(29)), cipher.final()]).toString("utf8");
  if(version===1) return {method:"IBAN",iban:value};
  const [routing,number]=value.split(".");
  const form=new FormData();
  form.set("routing",routing);
  form.set("number",number);
  form.set("method",version===2?"UK":"AU");
  return readDestination(form,version===2?"GBP":"AUD");

}
