"use client";

import { useState } from "react";
import Image from "next/image";

export default function Friend({id}: {id: string}) {
  const [state, setState] = useState<"ready"|"busy"|"done"|"failed">("ready");
  async function accept() {
    setState("busy");
    try {
      const response = await fetch("/preview/invitation/event", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"continue", id}), signal:AbortSignal.timeout(8000),
      });
      setState(response.status === 204 ? "done" : "failed");
    } catch { setState("failed"); }
  }
  return <main className="entry-shell">
    <section className="entry-card" aria-live="polite">
      <span className="brand"><Image src="http://127.0.0.1:3417/ph7-official-logo.svg" alt="pH7" className="ph7-logo" width={104} height={59} unoptimized/></span>
      <p className="eyebrow">pH7 Refer · Test invitation</p>
      {state === "done" ? <>
        <h1>Invitation confirmed</h1>
        <p className="entry-copy">Thanks for taking a look. You can close this tab and return to the first one.</p>
      </> : <>
        <h1>You’re invited to pH7</h1>
        <p className="entry-copy">Continue to let your friend know you received their invitation. You don’t need to sign up or buy anything.</p>
        {state === "failed" && <p role="alert">We couldn’t confirm this invitation. Try again or ask for a new link.</p>}
        <button className="button button-dark button-full" onClick={accept} disabled={state === "busy"}>
          {state === "busy" ? "Confirming…" : state === "failed" ? "Try again" : "Continue to pH7"}
        </button>
        <p className="development-note">Prefer to skip it? Just close this tab.</p>
      </>}
      <p className="development-note">Local simulation only. No accounts or rewards are created.</p>
    </section>
  </main>;
}
