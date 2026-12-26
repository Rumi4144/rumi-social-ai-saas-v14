"use client";
import {useEffect,useRef,useState} from "react";
import {candidates,preferenceKey,fingerprint,suggest,type Source,type Business} from "@/lib/extras/routing";
import {readVideo,type ImportedVideo} from "@/lib/extras/zoe";
import UploadReel from "@/components/extras/UploadReel";

const origin="https://zoesignals.com";
export default function Connect({user,businesses}:{user:string;businesses:Business[]}) {
  const [source,setSource]=useState<Source>();
  const [id,setId]=useState("");
  const [remember,setRemember]=useState(true);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("Waiting for ZoeSignals. Start the transfer from Video Studio.");
  const [clip,setClip]=useState<ImportedVideo>();
  const [done,setDone]=useState(false);
  const request=useRef<()=>Promise<void>>(async()=>{});
  const {matched,options}=source?candidates(source,businesses):{matched:false,options:[]};
  const target=options.find(b=>b.id===id);
  useEffect(()=>{
    const nonce=new URLSearchParams(location.hash.slice(1)).get("zoe");
    const sender=window.opener;
    if (!sender || !nonce || !/^[0-9a-f-]{36}$/.test(nonce)) return;
    let identified=false, accepted=false;
    function receive(e:MessageEvent){
      if(e.origin!==origin || e.source!==sender || e.data?.nonce!==nonce)return;
      const d=e.data;
      if(!identified && d.type==="zoe-source" && typeof d.projectId==="string" && d.projectId &&
        typeof d.domain==="string" && typeof d.verified==="boolean"){
        identified=true;
        const next={projectId:d.projectId,domain:d.domain,verified:d.verified};
        let stored=null;
        try {stored=localStorage.getItem(preferenceKey(user,next));} catch {}
        setId(suggest(next,businesses,stored));setSource(next);setMessage("");
      }
      if(!accepted)return;
      const video=readVideo(e,sender,nonce!);
      if(!video)return;
      accepted=false;
      setClip(video);setMessage("");
      sender.postMessage({type:"zoe-received",nonce},origin);
      window.removeEventListener("message",receive);
    }
    window.addEventListener("message",receive);
    sender.postMessage({type:"zoe-identify",nonce},origin);
    request.current=async()=>{
      if(sender.closed)throw Error("Restart the transfer from ZoeSignals.");
      accepted=true;
      sender.postMessage({type:"zoe-ready",nonce,confirmed:true},origin);
    };
    return ()=>window.removeEventListener("message",receive);
  },[businesses,user]);
  async function confirm(){
    if(!target||!source||busy)return;
    setBusy(true);setMessage("Checking access…");
    try{
      const response=await fetch("/api/workspaces/select",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({organizationId:target.organizationId,transfer:{user,brandId:target.id,fingerprint:fingerprint(target)}})});
      if(!response.ok)throw Error("Business access or details changed. Restart from ZoeSignals.");
      const key=preferenceKey(user,source);
      try {if(remember)localStorage.setItem(key,fingerprint(target));else localStorage.removeItem(key);}catch{}
      setMessage("Waiting for the video. If the transfer expires, restart from ZoeSignals.");
      await request.current();
    }catch(e){setMessage(e instanceof Error?e.message:"Please try again.");setBusy(false);}
  }
  return <main style={{maxWidth:700,margin:"40px auto",padding:24,lineHeight:1.6}}>
    <h1>{done?"Video saved for review":clip?"Review your video":"Choose the receiving business"}</h1>
    {source&&<p>From ZoeSignals · <strong>{source.domain}</strong></p>}
    {done?<a href="/extras">Open Your creations</a>:clip&&target?
      <UploadReel brandId={target.id} brandName={target.name} incoming={clip} discard={()=>{setClip(undefined);setMessage("Transfer closed. Restart from ZoeSignals.");}} onSaved={()=>{setMessage("");setDone(true);}}/>:
      source&&!busy&&<>
        <p>{!options.length?"No businesses available. Sign in with an account that can manage this business.":matched?"The website matches a verified ZoeSignals WordPress connection.":"No verified website match. Check the destination before sending."}</p>
        <label>Business and workspace
          <select style={{display:"block",width:"100%",padding:12,margin:"10px 0"}} value={id} onChange={e=>setId(e.target.value)}>
            <option value="">Choose a business</option>
            {options.map(b=><option key={b.id} value={b.id}>{b.name} · {b.workspace} · {b.domain||"No website"}</option>)}
          </select>
        </label>
        {target&&<><p>This opens <strong>{target.workspace}</strong> in Rumi Social AI and sends the video to <strong>{target.name}</strong> for review. Nothing will be published.</p>
          <label><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/> Remember this choice for this project in this browser</label>
          <p><button onClick={confirm} style={{background:"#103b40",color:"white",padding:"12px 18px",borderRadius:10}}>Confirm and send to {target.name}</button></p></>}
      </>}
    <p role="status">{message}</p>
  </main>;
}
