import { resolve } from "node:path";
import { runPsql } from "./referral-database";

async function main(): Promise<void> {
  await runPsql(["-v", "ON_ERROR_STOP=1", "-f", resolve("scripts/verify-referral-rls.sql")]);
  console.log("Referral RLS metadata verification passed.");
}

void main();
