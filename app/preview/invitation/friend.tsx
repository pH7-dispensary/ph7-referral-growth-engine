"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import s from "./friend.module.css";

type Letter={name:string;message:string;country:string;voucher:boolean;via:string};
export default function Friend({id}: {id:string}) {
  const [letter,setLetter]=useState<Letter>();
  const [status,setStatus]=useState<"loading"|"ready"|"saved"|"dismissed"|"error">("loading");
  const [retry,again]=useState(0);
  useEffect(()=>{
    let stopped=false;
    fetch("/preview/invitation/event",{method:"POST",headers:{"Content-Type":"application/json"},
      cache:"no-store",body:JSON.stringify({action:"read",ticket:id}),signal:AbortSignal.timeout(8000)})
      .then(response=>response.json()).then(data=>{if (!stopped) {setLetter(data);setStatus("ready");}})
      .catch(()=>{if (!stopped) setStatus("error");});
    return ()=>{stopped=true;};
  },[id,retry]);
  return <main className={s.scene}>
    <section className={s.frame} aria-live="polite">
      <header><Image src="http://127.0.0.1:3417/ph7-official-logo.svg" alt="pH7" width={58} height={33} unoptimized/>Test inbox</header>
      {status==="loading" && <p>Opening invitation…</p>}
      {status==="error" && <><h1>Invitation unavailable</h1><p>Check the local preview or ask for a new test invitation.</p>
        <button onClick={()=>{setStatus("loading");again(n=>n+1);}}>Try again</button></>}
      {letter && status==="ready" && <>
        <h1>A welcome from a friend</h1>
        <p>Explore online consultations with pH7. There’s no obligation to book.</p>
        <div className={s.note}><small>{letter.via} · {letter.country}</small>{letter.message}</div>
        {letter.voucher ? <div className={s.gift}><strong>€10</strong><div>Welcome voucher<small>Portugal · Test only</small></div></div> :
          <div className={s.gift}><strong>{letter.country==="Australia"?"A$10":"£10"}</strong><div>Welcome cashback<small>{letter.country} · Test only</small></div></div>}
        <button onClick={()=>setStatus("saved")}>Keep test invitation</button>
        <button onClick={()=>setStatus("dismissed")}>No thanks</button>
        <small>Your choice stays on this screen. No real vouchers or rewards.</small>
      </>}
      {letter && (status==="saved" || status==="dismissed") && <>
        <h1>{status==="saved"?"Invitation kept":"All done"}</h1>
        <p>{status==="saved"?"This preview ends here. No account or booking was created.":"You can close this tab. Your friend won’t be notified."}</p>
        <button onClick={()=>setStatus("ready")}>View invitation again</button>
      </>}
    </section>
  </main>;
}
