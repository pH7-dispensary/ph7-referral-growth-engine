import { notFound } from "next/navigation";
import { previewKey } from "./local";
import Friend from "./friend";

export const metadata = { title: "Your pH7 invitation", robots: "noindex,nofollow", referrer: "no-referrer" as const };

export default async function Invitation({searchParams}: {searchParams: Promise<{i?: string}>}) {
  const {i} = await searchParams;
  if (!previewKey() || typeof i !== "string" || !/^[a-f0-9]{32}$/.test(i)) notFound();
  return <Friend id={i}/>;
}
