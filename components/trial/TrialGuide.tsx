"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import ExtraWorkspace from "@/components/extras/ExtraWorkspace";
import BillingAction from "@/components/BillingAction";
import { readTrialGuide, trialDate, type TrialGuideState, type TrialSlotKey } from "./types";

const DEFAULT_VIDEO_PROMPT="Slow camera movement around this product. Preserve its shape and details. No text.";
const labels: Record<TrialSlotKey,string> = {image1:"Your first image post",image2:"Your second image post",reel:"Photo-motion reel",video:"Five-second AI video",presenter:"Talking presenter"};
type VideoJob = {id:string;status:string;progress:number;error?:string|null;videoUrl?:string|null;duration:number;cost:number};
const pending = (job: VideoJob | null) => !!job && ["starting","running","saving","uncertain"].includes(job.status);

export default function TrialGuide({canManageBilling=false}:{canManageBilling?:boolean}={}) {
  const [trial,setTrial]=useState<TrialGuideState|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true);
  const [selected,setSelected]=useState<TrialSlotKey|null>(null),[assetId,setAssetId]=useState(""),[prompt,setPrompt]=useState(DEFAULT_VIDEO_PROMPT);
  const [consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[job,setJob]=useState<VideoJob|null>(null),[videoError,setVideoError]=useState("");
  const scope=useRef<string|undefined>(undefined),version=useRef(0),request=useRef<AbortController|null>(null),mounted=useRef(true),videoRequest=useRef<AbortController|null>(null);
  const [confirmingCard,setConfirmingCard]=useState(false),[cardMessage,setCardMessage]=useState(""),[cardError,setCardError]=useState("");
  const reconcileStarted=useRef(false),reconcileBusy=useRef(false);
  const requestId=useRef(""),fingerprint=useRef("");
  const resetApproval=()=>{setConsent(false);requestId.current="";fingerprint.current="";};
  const refresh=useCallback(async()=>{
    const revision=++version.current;request.current?.abort();const active=new AbortController();request.current=active;
    try {
      const response=await fetch("/api/trial",{cache:"no-store",signal:active.signal}),value=await response.json();
      if(!response.ok)throw Error(value.error||"Could not load your trial.");
      const verified=readTrialGuide(value);
      if(!mounted.current||active.signal.aborted||version.current!==revision)return;
      if(scope.current&&scope.current!==value.organizationId){videoRequest.current?.abort();setSelected(null);setAssetId("");setPrompt(DEFAULT_VIDEO_PROMPT);setJob(null);setVideoError("");setCardMessage("");setCardError("");setConfirmingCard(false);setBusy(false);resetApproval();}
      scope.current=value.organizationId;setTrial(verified);setError("");
    }catch(failure){if(!active.signal.aborted&&mounted.current&&version.current===revision)setError(failure instanceof Error?failure.message:"Could not load your trial.");}
    finally {if(mounted.current&&!active.signal.aborted&&version.current===revision)setLoading(false);}
  },[]);
  useEffect(()=>{mounted.current=true;void refresh();const focus=()=>{if(!document.hidden)void refresh();};window.addEventListener("focus",focus);const interval=setInterval(focus,30000);return()=>{mounted.current=false;++version.current;request.current?.abort();videoRequest.current?.abort();clearInterval(interval);window.removeEventListener("focus",focus);};},[refresh]);
  const checkCard=useCallback(async()=>{
    if(!canManageBilling||reconcileBusy.current)return;
    const organizationId=scope.current;reconcileBusy.current=true;setConfirmingCard(true);setCardError("");setCardMessage("Confirming your card and trial eligibility…");
    try {
      const response=await fetch("/api/billing/trial/reconcile",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({})}),result=await response.json();
      if(!response.ok)throw Error(result.error||"Card confirmation is still pending. Please check again shortly.");
      if(!mounted.current||organizationId&&scope.current!==organizationId)return;
      setCardMessage("Card confirmation checked. If activation is still pending, wait a moment and check again. Credits appear only after activation is confirmed.");await refresh();
    }catch(failure){if(mounted.current&&(!organizationId||scope.current===organizationId)){setCardError(failure instanceof Error?failure.message:"Could not check card confirmation.");setCardMessage("");await refresh();}}
    finally {reconcileBusy.current=false;if(mounted.current&&(!organizationId||scope.current===organizationId))setConfirmingCard(false);}
  },[canManageBilling,refresh]);
  useEffect(()=>{if(!reconcileStarted.current&&new URLSearchParams(window.location.search).get("checkout")==="return"){reconcileStarted.current=true;const url=new URL(window.location.href);url.searchParams.delete("checkout");window.history.replaceState(null,"",url.pathname+url.search+url.hash);void checkCard();}},[checkCard]);
  const videoSlot=trial?.slots?.find(slot=>slot.key==="video");
  const checkVideo=useCallback(async(id:string,organizationId:string)=>{
    const response=await fetch(`/api/trial/video?jobId=${encodeURIComponent(id)}`,{cache:"no-store"}),result=await response.json();
    if(!response.ok)throw Error(result.error||"Could not check this saved video.");
    if(mounted.current&&scope.current===organizationId){setJob(result.job);setVideoError("");if(["failed","succeeded"].includes(result.job.status))void refresh();}
  },[refresh]);
  useEffect(()=>{if(!trial||!videoSlot?.jobId)return;let active=true;void checkVideo(videoSlot.jobId,trial.organizationId).catch(e=>{if(active&&mounted.current&&scope.current===trial.organizationId)setVideoError(e.message);});return()=>{active=false;};},[videoSlot?.jobId,trial?.organizationId,checkVideo]);
  useEffect(()=>{if(!trial||!job||!["starting","running","saving"].includes(job.status))return;const interval=setInterval(()=>{void checkVideo(job.id,trial.organizationId).catch(e=>{if(mounted.current&&scope.current===trial.organizationId)setVideoError(e.message);});},5000);return()=>clearInterval(interval);},[job?.id,job?.status,trial?.organizationId,checkVideo]);
  useEffect(()=>{if(!trial)return;if(assetId&&!trial.videoSources?.some(source=>source.id===assetId)){setAssetId("");resetApproval();}if(trial.status!=="active"||trial.dailyLimitUsed)resetApproval();},[trial,assetId]);
  async function createVideo(){
    if(!trial||trial.status!=="active"||trial.dailyLimitUsed||!videoSlot?.unlocked||videoSlot.used||!trial.videoConfigured||!assetId||prompt.trim().length<10||!consent||busy||pending(job))return;
    const organizationId=trial.organizationId,key=JSON.stringify([organizationId,assetId,prompt.trim()]);
    if(fingerprint.current!==key){fingerprint.current=key;const storageKey=`rumi-trial-video:${key}`;try{requestId.current=localStorage.getItem(storageKey)||crypto.randomUUID();localStorage.setItem(storageKey,requestId.current);}catch{requestId.current ||= crypto.randomUUID();}}
    const active=new AbortController();videoRequest.current=active;setBusy(true);setVideoError("");
    try {
      const response=await fetch("/api/trial/video",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId:requestId.current,assetId,prompt:prompt.trim(),consent:true}),signal:active.signal}),result=await response.json();
      if(!response.ok)throw Error(result.error||"Could not start the video. Check this saved request before trying again.");
      if(!mounted.current||active.signal.aborted||scope.current!==organizationId)return;
      setJob(result.job);setConsent(false);await refresh();
    }catch(failure){if(mounted.current&&!active.signal.aborted&&scope.current===organizationId){setVideoError(failure instanceof Error?failure.message:"Could not start the video.");setConsent(false);}}
    finally{if(mounted.current&&!active.signal.aborted&&scope.current===organizationId)setBusy(false);}
  }
  if(loading)return <p role="status">Loading your trial guide…</p>;
  if(error||!trial)return <section className="card" role="alert"><h1>Your trial guide</h1><p>{error||"Trial details are unavailable."}</p><button type="button" onClick={()=>void refresh()}>Retry trial details</button> · <a href="/library">Open saved files</a></section>;
  if(!trial.managed||trial.status==="legacy")return <section className="card"><h1>Your existing trial</h1><p>Your account keeps its existing trial terms and saved work.</p><a className="button" href="/dashboard">Open This Week</a> · <a href="/billing">Plan &amp; credits</a></section>;
  if(trial.paid||trial.status==="paid")return <section className="card"><h1>Your monthly plan is ready</h1><a className="button" href="/dashboard">Open This Week</a> · <a href="/library">Open saved files</a></section>;
  const active=trial.status==="active",slot=trial.slots?.find(item=>item.key===selected);
  const firstImage=trial.slots?.find(item=>["image1","image2"].includes(item.key)&&item.unlocked&&!item.used);
  const source=trial.videoSources?.find(item=>item.id===assetId);
  const allowedSlot=(key:TrialSlotKey)=>{const item=trial.slots.find(row=>row.key===key);return active&&!trial.dailyLimitUsed&&!!item?.unlocked&&!item.used&&(!["image1","image2"].includes(key)||firstImage?.key===key);};
  return <div className="trial-guide">
    <div className="eyebrow">YOUR FIVE-DAY TRIAL</div><h1>{trial.status==="awaiting_card"?"Activate your five-day trial":active?`Day ${trial.day} of 5` : "Your trial needs attention"}</h1>
    {cardError&&<p role="alert">{cardError} <a href="/billing">Review billing options</a>.</p>}
    <p>100 one-time credits. One new creation unlocks each day, with at most one new creation per trial day. The five guided creations use 83 credits. You review every result before publishing.</p>
    {trial.status==="awaiting_card"?<section className="card"><h2>Choose your plan and confirm your card</h2><p>Your trial has not started and trial credits are not available yet. There is no subscription charge for the first five days after activation. Your selected monthly plan then starts automatically unless you cancel before the trial ends.</p>{trial.checkoutReady===false&&<p role="status">Trial activation is being prepared. Your account is safe; no subscription charge starts from this page.</p>}<a className="button" href="/billing">Choose a plan and activate</a> {canManageBilling&&<button type="button" disabled={confirmingCard} onClick={()=>void checkCard()}>{confirmingCard?"Confirming card…":"Check card confirmation"}</button>}{cardMessage&&<p role="status">{cardMessage}</p>}</section>:<section className="card">
      <p role="status">{active?"Trial active":trial.status==="expired"?"Trial ended":trial.status==="canceled"?"Trial cancelled":trial.status==="rejected"?"Trial activation could not be completed":"Trial status needs review"} · {trial.credits} credits available</p>
      {trial.startsAt&&<p>Started: <time dateTime={trial.startsAt}>{trialDate(trial.startsAt)}</time></p>}{trial.expiresAt&&<p>Trial end date: <time dateTime={trial.expiresAt}>{trialDate(trial.expiresAt)}</time>. {active ? "Your selected monthly plan starts then unless cancelled." : "Check Billing for your current renewal status."}</p>}
      {active&&trial.dailyLimitUsed&&<p>You have used today&apos;s creation. {trial.day!==5&&trial.nextCreationAt&&<>Next creation available: <time dateTime={trial.nextCreationAt}>{trialDate(trial.nextCreationAt)}</time>.</>}</p>}
      {trial.scheduling&&<p>{trial.scheduling.remaining} of {trial.scheduling.limit} trial scheduling slots remaining · {trial.scheduling.used} used.</p>}
      <p><a href="/onboarding">Review your business setup</a> before creating content for a new business.</p>
      {!canManageBilling&&<p>Your workspace owner manages the card and subscription renewal.</p>}
      <p>Your saved files stay available. <a href="/library">Open Library</a> · <a href="/billing">Plan, renewal price and billing</a></p><BillingAction portal disabled={!canManageBilling}>Manage or cancel renewal</BillingAction>
    </section>}
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:16,margin:"24px 0"}}>{(trial.slots||[]).map(item=><section key={item.key} className="card"><h2>Day {item.day}: {labels[item.key]}</h2><p>{item.credits} credits{item.key==="video"?" · 5 seconds":item.key==="presenter"?" · two included presenter choices":""}</p><p>{item.used?"Saved attempt":!active?"Activate or review your trial to create":!item.unlocked?`Unlocks on day ${item.day}`:trial.dailyLimitUsed?"Available after your daily limit resets":"Available"}</p>{item.used&&item.jobId?<button type="button" onClick={()=>{setSelected(item.key);resetApproval();}}>Open saved {item.key==="video"?"video":"creation"}</button>:<button type="button" disabled={!allowedSlot(item.key)} onClick={()=>{setSelected(item.key);resetApproval();}}>Create {labels[item.key].toLowerCase()}</button>}</section>)}</div>
    {slot&&slot.key!=="video"&&<ExtraWorkspace key={`${trial.organizationId}:${slot.key}`} trialSlot={{key:slot.key,kind:slot.key==="presenter"?"presenter":slot.key==="reel"?"reel":"ad",jobId:slot.jobId,canCreate:allowedSlot(slot.key)}} onTrialChanged={()=>void refresh()}/>}
    {selected==="video"&&<section className="card" aria-label="Trial AI video"><h2>Your five-second AI video</h2><p>One five-second vertical clip · 40 Rumi credits. Use one of your saved trial images. New generation only starts after you approve this cost.</p>
      {!videoSlot?.used&&<fieldset disabled={busy||pending(job)||!allowedSlot("video")||!trial.videoConfigured} style={{border:0,padding:0}}><label htmlFor="trial-video-source">Saved image</label><select id="trial-video-source" value={assetId} onChange={event=>{setAssetId(event.target.value);resetApproval();}}><option value="">Choose a saved image</option>{trial.videoSources.map(image=><option key={image.id} value={image.id}>{image.label}</option>)}</select>{source&&<img src={source.imageUrl} alt="Image for your trial video" style={{width:160,height:180,objectFit:"contain"}}/>}<label htmlFor="trial-video-prompt">Movement and setting</label><textarea id="trial-video-prompt" value={prompt} maxLength={1000} onChange={event=>{setPrompt(event.target.value);resetApproval();}}/><label><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)}/> I approve 40 credits for one five-second video and have permission to use this image.</label><button type="button" disabled={busy||!assetId||prompt.trim().length<10||!consent} onClick={()=>void createVideo()}>{busy?"Starting saved request…":"Create five-second video · 40 credits"}</button></fieldset>}
      {!trial.videoConfigured&&<p>AI video generation is not available right now. Your saved images remain available.</p>}{!trial.videoSources.length&&<p>Create and finish an earlier trial image first. Your available image sources appear here automatically.</p>}
      {videoError&&<p role="alert">{videoError} <button type="button" onClick={()=>void refresh()}>Refresh trial status</button> {job&&<button type="button" onClick={()=>void checkVideo(job.id,trial.organizationId).catch(e=>setVideoError(e.message))}>Check saved video</button>}</p>}
      {job&&<div aria-live="polite"><p role="status">{job.status} · {job.progress}%</p>{job.error&&<p>{job.error}</p>}{pending(job)&&<p>This saved attempt is being checked. No second video will be ordered automatically.</p>}{job.status==="failed"&&<p>This attempt ended. Contact support if it needs review; no replacement starts automatically.</p>}{job.videoUrl&&<><video controls src={job.videoUrl} style={{maxWidth:280,width:"100%"}}/><p><a href={`${job.videoUrl}${job.videoUrl.includes("?")?"&":"?"}download=1`}>Download saved video</a></p></>}<button type="button" onClick={()=>void checkVideo(job.id,trial.organizationId).catch(e=>setVideoError(e.message))}>Refresh saved video</button></div>}
    </section>}
    <p><a href="/library">Saved files</a> · <a href="/scheduled">Scheduled posts</a> · <a href="/settings">Connected accounts</a> · <a href="/billing">Manage plan or cancel renewal</a> · <a href="/contact">Contact support</a></p>
  </div>;
}
