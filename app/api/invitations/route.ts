import { invitation } from "@/lib/funnel/invitation";
import { getPostgresExecutor } from "@/lib/persistence/node-postgres";

export async function POST(req:Request) {
  const key = process.env.REFERRAL_INVITATION_KEY;
  if (!key || process.env.REFERRAL_DEMO_MODE==="true" ||
      (process.env.VERCEL_ENV && process.env.VERCEL_ENV!=="production")) return new Response(null,{status:404});
  try { return await invitation(req,getPostgresExecutor(),key); }
  catch { return new Response(null,{status:503}); }
}
