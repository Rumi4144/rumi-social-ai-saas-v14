"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { extraOptions, PRESENTER_SCRIPT_LIMIT, PRESENTER_WORD_LIMIT, MULTISHOT_PRESENTER_CREDITS, PRESENTER_DELIVERY_LABELS, type ExtraKind, type PresenterDelivery } from "@/lib/extras/catalog";
import { useUploadScope } from "@/lib/workflow/upload-scope";
import { readReferencePhoto } from "@/lib/workflow/reference-photo";
import type { ExtrasResponse, ExtraSummary } from "@/lib/extras/types";
import WeeklyCard from "@/components/weekly/WeeklyCard";
import { finishWeeklyReel } from "@/components/weekly/finish-reel";
import weekly from "@/components/weekly/weekly.module.css";
import styles from "./extras.module.css";

import UploadReel from "./UploadReel";
import PresenterGallery, { usePresenterCatalog } from "@/app/studio/presenters/PresenterGallery";

function creationState(extra: ExtraSummary) {
  if (extra.status === "failed" || extra.error) return "attention";
  if (extra.item?.isReady) return "ready";
  if (extra.status === "succeeded") return "ready";
  return "pending";
}

function creationStatus(extra: ExtraSummary) {
  if (extra.status === "failed") return "Ended";
  if (extra.error) return "Needs attention";
  if (extra.item?.isReady) return "Ready to review";
  if (["queued", "running", "processing", "attention"].includes(extra.status)) return "In progress";
  return "Saved";
}

export default function ExtraWorkspace({trialSlot,onTrialChanged}:{trialSlot?:{key:string;kind:ExtraKind;jobId:string|null;canCreate:boolean};onTrialChanged?:()=>void}={}){
  const [data,setData]=useState<ExtrasResponse|null>(null),[error,setError]=useState(""),[message,setMessage]=useState("");
  const [kind,setKind]=useState<ExtraKind>(trialSlot?.kind||"ad"),[brandId,setBrandId]=useState(""),[productId,setProductId]=useState("");
  useEffect(()=>{const q=new URLSearchParams(location.search);if(!trialSlot&&q.get("from")==="video-studio"){setKind("presenter");setMultiShot(q.get("mode")==="premium");setBrandId(q.get("brand")||"");}},[]);
  const [multiShot,setMultiShot]=useState(false),[productImage,setProductImage]=useState(""),[productName,setProductName]=useState(""),[productPhotoBusy,setProductPhotoBusy]=useState(false);
  const [brief,setBrief]=useState(""),[script,setScript]=useState(""),[presenterId,setPresenterId]=useState("");
  const [characterImage,setCharacterImage]=useState(""),[customPresenter,setCustomPresenter]=useState(false),[presenterPhotoBusy,setPresenterPhotoBusy]=useState(false),[delivery,setDelivery]=useState<PresenterDelivery>("natural");
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[readyBanner,setReadyBanner]=useState(false);
  const controller=useRef<AbortController|null>(null),mounted=useRef(true),resultsRef=useRef<HTMLElement|null>(null);
  const refresh=useCallback(async()=>{const res=await fetch("/api/extras",{cache:"no-store"});const value=await res.json();if(!res.ok)throw new Error(value.error||"Could not load your creations.");if(mounted.current)setData(value);return value as ExtrasResponse;},[]);
  useEffect(()=>{mounted.current=true;void refresh().catch(e=>setError(e.message));return()=>{mounted.current=false;controller.current?.abort();};},[refresh]);
  const presenterCatalog=usePresenterCatalog(data?.organizationId);
  const uploadScope=useUploadScope(data?.organizationId,presenterCatalog.loading?undefined:!!presenterCatalog.catalog?.uploadsAllowed);
  useEffect(()=>{setPresenterPhotoBusy(false);},[uploadScope.scopeRevision,uploadScope.presenterRevision]);
  useEffect(()=>{setProductPhotoBusy(false);},[uploadScope.scopeRevision]);
  const presenterScope=useRef<string|undefined>(undefined),presenterInitialized=useRef(false);
  const selectedPresenter=presenterCatalog.catalog?.presenters.find(p=>p.id===presenterId);
  useEffect(()=>{
    if(presenterScope.current===data?.organizationId)return;
    const hadWorkspace=!!presenterScope.current;presenterScope.current=data?.organizationId;
    presenterInitialized.current=hadWorkspace;setPresenterId("");setCharacterImage("");setCustomPresenter(false);
  },[data?.organizationId]);
  useEffect(()=>{
    if(presenterCatalog.loading)return;
    if(!presenterCatalog.catalog){setCharacterImage("");setCustomPresenter(false);if(presenterId){setPresenterId("");presenterInitialized.current=true;}return;}
    if(!presenterCatalog.catalog.uploadsAllowed&&customPresenter){setCharacterImage("");setCustomPresenter(false);presenterInitialized.current=true;}
    if(presenterId&&!selectedPresenter){setPresenterId("");setCharacterImage("");setCustomPresenter(false);presenterInitialized.current=true;return;}
    if(!presenterInitialized.current&&!customPresenter){presenterInitialized.current=true;setPresenterId(presenterCatalog.catalog.presenters.find(p=>!p.private)?.id||"");}
  },[presenterCatalog.catalog,presenterCatalog.loading,presenterId,selectedPresenter,customPresenter]);
  useEffect(()=>{const focus=()=>{void refresh().catch(e=>setError(e.message));};window.addEventListener("focus",focus);return()=>window.removeEventListener("focus",focus);},[refresh]);
  const changed=()=>{onTrialChanged?.();void refresh().catch(e=>setError(e.message));void presenterCatalog.reload();};
  const brand=data?.brands.find(b=>b.id===brandId)||data?.brands[0],option=extraOptions[kind];
  const words=script.trim()?script.trim().split(/\s+/).length:0;
  const cost=kind==="presenter"&&multiShot?MULTISHOT_PRESENTER_CREDITS:option.credits;

  const product=brand?.products.find(p=>p.id===productId);
  const valid=(kind==="presenter"?script.trim().length>=3&&script.length<=PRESENTER_SCRIPT_LIMIT&&words<=PRESENTER_WORD_LIMIT&&(!multiShot||Boolean(productId&&product?.imageUrl||productImage&&productName.trim())):brief.trim().length>=3);
  const unavailable=!!data&&(kind==="presenter"&&multiShot?!data.multiShotConfigured:!data.configured[kind]);
  const needsPhotos=kind==="reel"&&!!product&&!product.reelAvailable;
  const insufficient=!!data&&data.availableCredits<cost;
  const canCreate=(!trialSlot||trialSlot.canCreate)&&!!data?.canCreate&&!!brand&&valid&&!unavailable&&!needsPhotos&&!insufficient&&!busy&&!productPhotoBusy&&!presenterPhotoBusy&&(kind!=="presenter"||!!presenterCatalog.catalog&&!presenterCatalog.loading&&!!(selectedPresenter||presenterCatalog.catalog.uploadsAllowed&&customPresenter&&characterImage));

  async function run(saved?:ExtraSummary){
    if(!data||!data.canManage||controller.current||(!saved&&!canCreate))return;
    const active=new AbortController();controller.current=active;setBusy(true);setError("");setReadyBanner(false);setProgress(0);setMessage(saved?"Resuming your saved creation…":"Preparing your creation…");
    const pause=()=>{if(document.hidden)active.abort();};document.addEventListener("visibilitychange",pause);
    let audio:AudioContext|undefined;
    try{audio=new AudioContext();await audio.resume();}catch{/* Images and presenters do not need browser audio. */}
    const request=async(url:string,body?:unknown)=>{const response=await fetch(url,{...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"}),signal:active.signal});const value=await response.json();if(!response.ok)throw new Error(value.error||"Could not finish this step.");return value;};
    const sleep=()=>new Promise<void>((resolve,reject)=>{if(active.signal.aborted){reject(new Error("Paused"));return;}const abort=()=>{clearTimeout(timer);reject(new Error("Paused"));};const timer=setTimeout(()=>{active.signal.removeEventListener("abort",abort);resolve();},12000);active.signal.addEventListener("abort",abort,{once:true});});
    try{
      let id=saved?.id;
      if(!id){
        const input={brandId:brand!.id,kind,brief:(kind==="presenter"?script:brief).trim(),...(kind==="presenter"?{...(selectedPresenter?{presenterId:selectedPresenter.id}:customPresenter&&characterImage?{characterImage}:{}),multiShot,...(multiShot?{delivery,...(productId?{productId}:{productImage,productName:productName.trim()})}:{})}:productId?{productId}:{})};
        const key=`rumi-extra:${data.organizationId}:${JSON.stringify(input)}`;
        const requestId=localStorage.getItem(key)||crypto.randomUUID();localStorage.setItem(key,requestId);
        const result=await request("/api/extras",{action:"create",...input,requestId,expectedCredits:cost});id=result.id;onTrialChanged?.();
        // Clear only after a confirmed parent is saved. Ambiguous requests reuse
        // the key on another click; an intentional next creation gets a new key.
        localStorage.removeItem(key);
      }
      let current:ExtraSummary=await request(`/api/extras?id=${encodeURIComponent(id!)}`);
      for(let step=0;step<100&&!current.item?.isReady;step++){
        if(active.signal.aborted)throw new Error("Paused");
        if(current.error&&current.kind!=="presenter")throw new Error(current.error);
        if(current.kind==="presenter"){
          current=await request("/api/extras",{action:"advance",id});
          if(current.error)throw new Error(current.error);
          if(current.item?.isReady)break;
          setMessage(current.title.startsWith("Multi-shot")?"Creating the multi-shot demo. Keep this tab open; you can resume later.":"Creating your presenter’s voice and video. Keep this tab open; you can resume later.");setProgress(40);await sleep();
        }else if(current.nextJobId){
          setMessage(current.kind==="reel"?"Preparing three scene photos and captions…":"Creating your branded design and caption…");
          await request("/api/campaigns/process",{jobId:current.nextJobId});setProgress(p=>Math.min(70,p+15));
        }else if(current.pendingJobs){setMessage("Your creation is processing. Its progress is saved.");await sleep();}
        else if(current.item?.nextAction==="finish_motion_reel"){
          if(!audio)throw new Error("Use a recent Chrome or Safari browser to finish the reel.");
          await finishWeeklyReel({item:current.item,organizationId:data.organizationId,audio,signal:active.signal,progress:(value,text)=>{setProgress(value);setMessage(text);}});
        }else throw new Error("This creation needs a closer look. Its saved work is preserved. Try Resume, or Request changes.");
        current=await request(`/api/extras?id=${encodeURIComponent(id!)}`);
      }
      if(!current.item?.isReady)throw new Error("Your creation is still processing. Use Resume to continue this saved request.");
      setProgress(100);setReadyBanner(true);setMessage("Ready to review below. Approve it, then download, post or schedule.");
      requestAnimationFrame(()=>resultsRef.current?.scrollIntoView({behavior:"smooth",block:"start"}));
    }catch(e){if(mounted.current){setReadyBanner(false);setError(active.signal.aborted?"Paused. Your work is saved below. Resume the same creation to continue.":e instanceof Error?e.message:"Could not finish your creation.");}}
    finally{document.removeEventListener("visibilitychange",pause);await audio?.close().catch(()=>{});controller.current=null;if(mounted.current){setBusy(false);void refresh().catch(e=>setError(e.message));}}
  }

  const shownExtras=trialSlot?data?.extras.filter(extra=>extra.id===trialSlot.jobId)||[]:data?.extras||[];
  if(data && brandId && brand?.id!==brandId)return <p>Business unavailable in this workspace. Return to Video Studio and check your active workspace.</p>;
  return <div className={weekly.workspace}>
    <header className={weekly.header}>
      <div>
        <span className={weekly.eyebrow}>Beyond this week</span>
        {trialSlot?<h2>Your trial creation</h2>:<h1>Create extra</h1>}
        <p>One extra post, reel or presenter. Use your available Rumi credits and review it before posting. Finished media also lands in Library.</p>
      </div>
      <nav className={weekly.toolbarLinks} aria-label="Create extra shortcuts">
        <a href="/dashboard">← This Week</a>
        <a href="/library">Library</a>
        <a href="/scheduled">Scheduled &amp; delivery</a>
      </nav>
    </header>
    {error&&<div role="alert" className={weekly.failure}>
      <strong>Couldn’t load creations</strong>
      <p>{error}</p>
      <p className={weekly.emptyActions}>
        <button type="button" onClick={changed}>Try again</button>
        <a href="/library">Open Library</a>
        <a href="/billing">Check credits</a>
        <a href="/contact">Contact support</a>
      </p>
    </div>}
    {!data?<p role="status">Loading your credits…</p>:<>
      <section className={styles.creator} aria-label="Create an extra post">
        <div className={styles.top}><strong>{data.availableCredits} Rumi credits available</strong><a href="/billing">Plan & credits</a></div>
        {data.brands.length>1&&<label>Business<select aria-label="Business" value={brand?.id||""} disabled={busy} onChange={e=>{setBrandId(e.target.value);setProductId("");setProductImage("");setProductName("");}}>{data.brands.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
        <div className={styles.choices} role="group" aria-label="What would you like to create?">{(Object.keys(extraOptions) as ExtraKind[]).filter(key=>!trialSlot||key===trialSlot.kind).map(key=><button key={key} aria-pressed={kind===key} disabled={busy} onClick={()=>setKind(key)}><strong>{extraOptions[key].label}</strong><span>{extraOptions[key].description}</span><b>{extraOptions[key].credits} credits</b></button>)}</div>
        {(kind!=="presenter"||multiShot)&&!!brand?.products.length&&<label>{kind==="presenter"?"Product reference":"Feature"}<select aria-label={kind==="presenter"?"Product reference":"Feature"} value={productId} disabled={busy} onChange={e=>{setProductId(e.target.value);setProductImage("");setProductName("");}}><option value="">{kind==="presenter"?"Choose a saved product":"My business · AI scene photos"}</option>{brand.products.map(p=><option key={p.id} value={p.id}>{p.name}{kind==="reel"&&!p.reelAvailable?" · needs more photos":""}</option>)}</select></label>}
        {kind==="presenter"&&<>
          <PresenterGallery state={presenterCatalog} selected={presenterId||null} disabled={busy||presenterPhotoBusy} onChoose={choice=>{setPresenterId(choice.id);setCharacterImage("");setCustomPresenter(false);}} onUnavailable={id=>{if(id===presenterId)setPresenterId("");}}/>
            {presenterCatalog.catalog&&!presenterCatalog.catalog.uploadsAllowed&&<p>Use your own presenter with Business or Agency. <a href="/billing">View plans</a>.</p>}
            {presenterCatalog.catalog?.uploadsAllowed&&<label>Upload a presenter photo<input aria-label="Upload a presenter photo" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy||presenterPhotoBusy} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;const current=uploadScope.begin(true);if(!current)return;setPresenterPhotoBusy(true);setError("");try{const image=await readReferencePhoto(file);if(!current())return;setCharacterImage(image);setPresenterId("");setCustomPresenter(true);presenterInitialized.current=true;}catch(error){if(current())setError(error instanceof Error?error.message:"Could not prepare that presenter photo.");}finally{if(current())setPresenterPhotoBusy(false);}}}/></label>}
            {presenterCatalog.catalog?.uploadsAllowed&&customPresenter&&characterImage&&<><img src={characterImage} alt="Uploaded presenter photo" style={{width:110,height:140,objectFit:"contain",borderRadius:8}}/><p>Your uploaded presenter photo will be used in the demo.</p><button type="button" disabled={busy} onClick={()=>{setCharacterImage("");setCustomPresenter(false);}}>Remove uploaded presenter photo</button></>}
          {!trialSlot&&<label><span><input type="checkbox" checked={multiShot} disabled={busy} onChange={e=>{setMultiShot(e.target.checked);setProductId("");setProductImage("");setProductName("");}}/> Multi-shot demo · {MULTISHOT_PRESENTER_CREDITS} credits</span></label>}
          {multiShot&&<>
            <label>Presenter accent<select aria-label="Presenter accent" value={delivery} disabled={busy} onChange={e=>setDelivery(e.target.value as PresenterDelivery)}>{Object.entries(PRESENTER_DELIVERY_LABELS).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
            <p>Use a saved product photo above, or upload one. The presenter will show the same guitar in several views and interact with it.</p>
            <label>Upload guitar photo<input aria-label="Upload guitar photo" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy||productPhotoBusy} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;const current=uploadScope.begin();if(!current)return;setProductPhotoBusy(true);setError("");try{const image=await readReferencePhoto(file);if(!current())return;setProductImage(image);setProductId("");setProductName("");}catch(error){if(current())setError(error instanceof Error?error.message:"Could not prepare that photo.");}finally{if(current())setProductPhotoBusy(false);}}}/></label>
            {productImage&&<><img src={productImage} alt="Guitar photo for the multi-shot video" style={{width:120,height:140,objectFit:"contain",borderRadius:8}}/><label>Product name<input type="text" maxLength={180} value={productName} onChange={e=>setProductName(e.target.value)} placeholder="For example, Rumi flamenco guitar"/></label></>}
          </>}
        </>}
        <label htmlFor="extra-brief">{kind==="presenter"?"What should the presenter say?":"What would you like to promote?"}</label>
        <textarea id="extra-brief" disabled={busy} value={kind==="presenter"?script:brief} onChange={e=>kind==="presenter"?setScript(e.target.value):setBrief(e.target.value)} maxLength={kind==="presenter"?PRESENTER_SCRIPT_LIMIT:1000} rows={3} placeholder={kind==="presenter"?`Welcome to ${brand?.name || "our business"}. Discover what makes us special and find something you love.`:"For example: introduce a favourite product or service, with warm daylight and a welcoming tone."}/>
        {kind==="presenter"&&<small>{script.length}/{PRESENTER_SCRIPT_LIMIT} characters · {words}/{PRESENTER_WORD_LIMIT} words · Your exact script is spoken. {multiShot?"The multi-shot video uses the selected presenter and one guitar photo.":""}</small>}
        {kind==="reel"&&<small>3 credits to prepare + 4 to finish = 7 total. Keep this tab visible while the reel finishes.</small>}
        <div className={styles.submit}><button className={styles.createButton} disabled={!canCreate} onClick={()=>void run()}>Create {kind==="ad"?"post":kind==="reel"?"reel":multiShot?"multi-shot demo":"presenter"} · {cost} credits</button><span>Saved as a draft for your approval.</span></div>
        {(!data.canCreate||unavailable||needsPhotos||insufficient)&&<p role="status">{data.reason|| (unavailable?"This option is not available yet.":needsPhotos?"Choose a business scene, or ask your workspace owner to add three product photos.":`You need ${option.credits} available credits. Your existing posts stay available.`)}</p>}
      </section>
      {(busy||message)&&<section className={styles.progressPanel} data-ready={readyBanner || undefined} aria-live="polite">
        <strong>{busy ? "Creating your draft" : readyBanner ? "Ready to review" : "Creation update"}</strong>
        <p>{message}</p>
        {busy&&<><progress value={progress} max={100} aria-label="Creation progress"/><div className={styles.progressActions}><button type="button" onClick={()=>controller.current?.abort()}>Pause</button></div></>}
      </section>}
      {!trialSlot && data.canManage && brand && <section className={styles.creator}>
        <UploadReel discard={()=>{}} key={brand.id} brandId={brand.id} brandName={brand.name} onSaved={()=>{changed();setMessage("Reel saved. Review under Your creations, then approve and choose Post or schedule.");resultsRef.current?.scrollIntoView({block:"start"});}} />
      </section>}
      <section className={styles.results} aria-label="Your creations" ref={resultsRef}>
        <div className={styles.resultsHead}>
          <h2>Your creations</h2>
          <span>{shownExtras.length ? `${shownExtras.length} saved` : "None yet"}</span>
        </div>
        {!shownExtras.length&&<div className={styles.emptyResults}>
          <strong>No extras yet</strong>
          <p>Finished image posts, reels, and presenters appear here with a preview. Approve, then download or post—the same flow as This Week. Saved media also shows in Library.</p>
          <p className={weekly.emptyActions}><a href="/dashboard">Review This Week →</a><a href="/library">Open Library</a><a href="/billing">Check credits</a></p>
        </div>}
        <div className={weekly.grid}>{shownExtras.map(extra=>{
          const state=creationState(extra);
          return <section key={extra.id} className={styles.saved} data-status={extra.status} data-state={state}>
            <div className={styles.savedMeta}><span>{extra.kind==="presenter"&&extra.title.startsWith("Multi-shot")?"Multi-shot demo":extraOptions[extra.kind].label}</span><em>{creationStatus(extra)}</em></div>
            {extra.item?<WeeklyCard item={extra.item} canManage={data.canManage} busy={busy} onChanged={changed} onFinish={()=>void run(extra)}/>:<div className={styles.savedFooter}><p><strong>{extra.title}</strong></p></div>}
            <div className={styles.savedFooter}>
              {extra.error&&<p className={styles.error} role="status">{extra.error}</p>}
              {!extra.item?.isReady&&data.canManage&&!["failed"].includes(extra.status)&&<button type="button" disabled={busy} onClick={()=>void run(extra)}>Resume {extraOptions[extra.kind].label.toLowerCase()}</button>}
              {extra.status==="failed"&&<p>{trialSlot?"This trial attempt ended. Contact support if it needs review.":"This attempt ended. You can start a new creation above."}</p>}
            </div>
          </section>;
        })}</div>
        {shownExtras.length>=30&&<p>The latest 30 creations are shown. Earlier creations remain saved with this business.</p>}
      </section>
      <footer className={weekly.plan}>
        <a href="/dashboard">← This Week</a>
        {" · "}
        <a href="/library">Library</a>
        {" · "}
        <a href="/scheduled">Scheduled &amp; delivery</a>
        {" · "}
        <a href="/billing">Plan &amp; credits</a>
        {" · "}
        <a href="/settings">Settings</a>
        {" · "}
        <a href="/contact">Contact</a>
      </footer>
    </>}
  </div>;
}
