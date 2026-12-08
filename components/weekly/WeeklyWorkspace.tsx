"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { WeeklyItem, WeeklyResponse } from "@/lib/weekly/types";
import { weeklyMixQuote } from "@/lib/billing/packages";
import WeeklyCard, { type ReelFeedback } from "./WeeklyCard";
import { finishWeeklyReel, finishWeeklyAIReel } from "./finish-reel";
import { resumeReelAudio } from "@/lib/reels/browser-audio";
import styles from "./weekly.module.css";

export default function WeeklyWorkspace({ isAdmin = false }: { isAdmin?: boolean }) {
  const [data, setData] = useState<WeeklyResponse | null>(null), [error, setError] = useState("");
  const [brandId, setBrandId] = useState(""), [weekStart, setWeekStart] = useState("");
  const [imagesOnly, setImagesOnly] = useState(false);
  const [starting, setStarting] = useState(false), [finishingReels, setFinishingReels] = useState(false);
  const busy = starting || finishingReels;
  const [message, setMessage] = useState(""), [progress, setProgress] = useState(0);
  const [reelFeedback, setReelFeedback] = useState<Record<string, ReelFeedback>>({});
  const controller = useRef<AbortController | null>(null), mounted = useRef(true);
  const selection = `${brandId}:${weekStart}`;
  const currentSelection = useRef(selection); currentSelection.current = selection;
  const query = new URLSearchParams(); if (brandId) query.set("brandId", brandId); if (weekStart) query.set("weekStart", weekStart);
  const queryText = query.toString();
  const activeQuery = useRef(queryText); activeQuery.current = queryText;
  const appliedRefresh = useRef(0), nextRefresh = useRef(0);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const version = ++nextRefresh.current;
    const response = await fetch(`/api/weekly${queryText ? `?${queryText}` : ""}`, { cache: "no-store", signal });
    const result: WeeklyResponse & { error?: string } = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load your week.");
    if (mounted.current && !signal?.aborted && activeQuery.current === queryText && version > appliedRefresh.current) {
      appliedRefresh.current = version;
      setData(result);
      // Pin the resolved pack so refreshes and approvals keep its original week.
      if (!weekStart) setWeekStart(result.weekStart);
    }
  }, [queryText, weekStart]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort(); }; }, []);
  useEffect(() => {
    const active = new AbortController(); setError(""); setData(null); setMessage(""); setReelFeedback({});
    void refresh(active.signal).catch(err => { if (!active.signal.aborted) setError(err.message); });
    return () => active.abort();
  }, [refresh]);
  const hasPendingPreparation = (data?.pack?.pendingJobs ?? 0) > 0;
  useEffect(() => {
    const active = new AbortController();
    const delay = hasPendingPreparation ? 5000 : 30000;
    let timer: ReturnType<typeof setTimeout>;
    let polling = false;
    async function poll() {
      if (polling || active.signal.aborted || document.hidden) return;
      clearTimeout(timer);
      polling = true;
      try {
        await refresh(active.signal);
      } catch {
        // Leave the latest drafts visible and retry after a transient failure.
      } finally {
        polling = false;
        if (!active.signal.aborted) timer = setTimeout(poll, delay);
      }
    }
    timer = setTimeout(poll, delay);
    document.addEventListener("visibilitychange", poll);
    return () => {
      active.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [hasPendingPreparation, refresh]);
  const changed = () => { void refresh().catch(err => setError(err.message)); };
  const mix = data ? imagesOnly ? { images: data.plan.weeklyPosts, motionReels: 0, aiVideos: 0 } : data.prepare.mix : null;
  const quote = mix ? weeklyMixQuote(mix) : null;
  const weekItems = data?.pack ? data.items : [];
  const imageCount = data?.pack?.mix?.images ?? 0;
  const preparedImages = weekItems.filter(item => item.kind === "image" && item.mediaKind === "image" && item.assetId).length;
  const unfinishedReels = weekItems.filter(item => ["finish_motion_reel", "finish_ai_video"].includes(item.nextAction) && !item.changeRequest);
  const updateReel = (id: string, feedback: ReelFeedback) => { if (mounted.current) setReelFeedback(previous => ({ ...previous, [id]: feedback })); };

  async function prepare() {
    if (!data?.brand || data.pack || controller.current || !data.canManage || !mix || !quote) return;
    const active = new AbortController(); controller.current = active; setStarting(true); setError(""); setMessage("");
    try {
      const storageKey = `rumi-weekly-pack:${data.organizationId}:${data.brand.id}:${data.weekStart}`;
      const requestId = localStorage.getItem(storageKey) || crypto.randomUUID(); localStorage.setItem(storageKey, requestId);
      const response = await fetch("/api/weekly", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "prepare", requestId, brandId: data.brand.id, weekStart: data.weekStart, expectedCredits: quote.preparationCredits, mix }), signal: active.signal });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Could not prepare this week.");
      await refresh(active.signal);
    } catch (failure) {
      if (mounted.current && !active.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not prepare this week.");
    } finally {
      controller.current = null;
      if (mounted.current) setStarting(false);
    }
  }

  async function finishReels(single?: WeeklyItem) {
    const reels = single ? [single] : unfinishedReels;
    if (!data?.pack || !data.canManage || controller.current || !reels.length) return;
    const active = new AbortController(); controller.current = active; setFinishingReels(true); setError(""); setProgress(0);
    const key = selection;
    let activeReelId = single?.id;
    setMessage("Starting your reel. Keep this tab visible.");
    if (single) updateReel(single.id, { running: true, message: "Starting your reel. Keep this tab visible.", progress: 0 });
    let audio: AudioContext | undefined;
    const pauseHidden = () => { if (document.hidden) active.abort(); };
    document.addEventListener("visibilitychange", pauseHidden);
    try {
      if (typeof AudioContext === "undefined") throw new Error("Use a recent Chrome or Safari browser to finish your reels.");
      audio = new AudioContext();
      await resumeReelAudio(audio, active.signal);
      const issues: string[] = [];
      for (const reel of reels) {
        activeReelId = reel.id;
        if (active.signal.aborted || currentSelection.current !== key) throw new Error("Paused. Completed posts are saved.");
        updateReel(reel.id, { running: true, message: "Starting your reel. Keep this tab visible.", progress: 0 });
        try {
          await (reel.kind === "ai_video" ? finishWeeklyAIReel : finishWeeklyReel)({ item: reel, organizationId: data.organizationId, audio, signal: active.signal, progress: (value, text) => { setProgress(value); setMessage(text); updateReel(reel.id, { running: true, message: text, progress: value }); } });
          updateReel(reel.id, { running: false, message: "Reel saved. Review it before approving.", progress: 100 });
        }
        catch (failure) {
          if (active.signal.aborted) throw failure;
          const reason = failure instanceof Error ? failure.message : "This reel needs attention. Try Resume, or use Request changes.";
          issues.push(`${reel.headline}: ${reason}`);
          updateReel(reel.id, { running: false, message: "", progress: 0, error: reason });
        }
        activeReelId = undefined;
        await refresh(active.signal);
      }
      if (issues.length) setError(issues.join(" "));
      if (!issues.length) setProgress(100);
      setMessage(issues.length ? "Some reels could not finish. See the message on each reel below." : "Your finished reels are ready to review.");
    } catch (failure) {
      if (mounted.current) {
        const reason = active.signal.aborted ? "Reel preparation paused. Resume to finish the remaining reels." : failure instanceof Error ? failure.message : "Could not finish preparation.";
        setError(reason); setMessage("");
        if (activeReelId) updateReel(activeReelId, { running: false, message: "", progress: 0, error: reason });
      }
    }
    finally { document.removeEventListener("visibilitychange", pauseHidden); void audio?.close().catch(() => {}); controller.current = null; if (mounted.current) { setFinishingReels(false); void refresh().catch(() => {}); } }
  }

  function moveWeek(direction: number) {
    if (!data) return; const date = new Date(`${data.weekStart}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + direction * 7); setWeekStart(date.toISOString().slice(0, 10));
  }

  return <div className={styles.workspace}>
    <header className={styles.header}><div><span className={styles.eyebrow}>{data?.brand?.name || "Your business"}</span><h1>This Week</h1><p>{data && !data.pack ? (data.plan.oneTime ? "Start with your free week of posts—you review everything before anything goes live." : "Prepare a week of posts when you're ready. You review everything before anything goes live.") : "Click a photo to enlarge it. Change its planned date below, then approve. Open Details for captions and posting."}</p></div>{isAdmin && <a href="/admin">Return to Admin →</a>}</header>
    {error && <div role="alert" className={styles.failure}>
      <strong>Couldn’t load this week</strong>
      <p>{error}</p>
      <p className={styles.emptyActions}>
        <button onClick={changed}>Try again</button>
        <a href="/library">Open Library</a>
        <a href="/settings">Settings</a>
        <a href="/contact">Contact support</a>
      </p>
    </div>}
    {!data ? !error && <p role="status">Loading your week…</p> : <>
      <div className={styles.toolbar}>
        {data.brands.length > 1 && <label>Business <select aria-label="Business" value={brandId || data.brand?.id || ""} disabled={busy} onChange={event => { setBrandId(event.target.value); setWeekStart(""); }}>{data.brands.map(brand => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label>}
        <button disabled={busy} onClick={() => moveWeek(-1)} aria-label="Previous week">←</button><strong>{new Date(`${data.weekStart}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })} – {new Date(`${data.weekEnd}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}</strong><button disabled={busy} onClick={() => moveWeek(1)} aria-label="Next week">→</button><button disabled={busy} onClick={changed}>Refresh</button>
        <nav className={styles.toolbarLinks} aria-label="Week shortcuts">
          <a href="/extras">Create extra →</a>
          <a href="/library">Library →</a>
          <a href="/scheduled">Scheduled &amp; delivery →</a>
        </nav>
      </div>
      {!!data.savedWeeks?.length && <label>Saved week <select aria-label="Saved week" value={data.savedWeeks.includes(data.weekStart) ? data.weekStart : ""} disabled={busy} onChange={event => setWeekStart(event.target.value)}>{!data.savedWeeks.includes(data.weekStart) && <option value="">Choose a saved week</option>}{data.savedWeeks.map(week => <option key={week} value={week}>{new Date(`${week}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })} – {new Date(new Date(`${week}T12:00:00Z`).getTime() + 6 * 86400000).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}</option>)}</select></label>}
      <div className={styles.summary}><div><strong>{data.plan.label}</strong><span>{data.plan.oneTime ? "One seven-day trial pack" : `Up to ${data.plan.weeklyPosts} posts each week`}</span></div><div><strong>{weekItems.filter(item => item.isReady && !["approved", "scheduled", "published"].includes(item.status)).length}</strong><span>Ready for approval</span></div><div><strong>{weekItems.filter(item => item.needsAttention).length}</strong><span>Need attention</span></div><div><strong>{data.prepare.availableCredits}</strong><span>Rumi credits available</span></div></div>
      {!data.canManage && <p className={styles.notice}>You have read-only access. You can view posts, copy captions and download approved items. Your workspace owner can approve and post.</p>}
      {!data.pack && <section className={styles.empty}><h2>{data.plan.oneTime ? "Your first week, prepared for you" : "Your next seven days, prepared for you"}</h2><p>We use your business details, website photos, and AI scene photos to prepare a varied week. You review everything before it goes live. Finished media also appears in Library.</p>{data.canManage && data.brand && <><label>Post combination <select value={imagesOnly ? "images" : "recommended"} disabled={busy} onChange={event => setImagesOnly(event.target.value === "images")}><option value="recommended">Recommended for this business</option><option value="images">Images only</option></select></label><p><strong>{quote?.posts} posts total across seven days{quote?.posts === 7 ? " · one per day" : ""}.</strong></p><p><strong>{mix?.images} image posts{mix?.motionReels ? ` · ${mix.motionReels} motion ${mix.motionReels === 1 ? "reel" : "reels"}` : ""}{mix?.aiVideos ? ` · ${mix.aiVideos} AI ${mix.aiVideos === 1 ? "video" : "videos"}` : ""}</strong></p><p>{quote?.preparationCredits} credits to prepare{quote?.completionCredits ? ` + ${quote.completionCredits} to finish included videos` : ""}. <strong>{quote?.packCredits} credits total.</strong> Downloads and posting use no extra Rumi credits.</p>{mix?.aiVideos ? <p>AI-generated scenes use verified product photos. Check the product details in each finished video before approving.</p> : null}{data.prepare.warnings.map(warning => <p key={warning} className={styles.notice}>{warning}</p>)}<button className={styles.primary} disabled={busy || !data.prepare.allowed || (quote?.packCredits || 0) > data.prepare.availableCredits} onClick={() => void prepare()}>{starting ? "Starting preparation…" : `${data.plan.oneTime ? "Prepare my first week" : "Prepare my week"} · ${quote?.packCredits} credits`}</button>{!data.prepare.allowed && <p>{data.prepare.reason}{data.plan.oneTime && !!data.savedWeeks?.length && <> <button disabled={busy} onClick={() => setWeekStart(data.savedWeeks![0])}>Open my existing week</button> <a href="/billing">View plans</a></>}</p>}<p className={styles.emptyActions}><a href="/library">Browse Library</a><a href="/extras">Create extra</a><a href="/settings">Connect accounts</a><a href="/billing">Plan &amp; credits</a></p></>}{!data.brand && <p className={styles.emptyActions}><a href="/onboarding">Finish your business setup →</a><a href="/contact">Contact support</a></p>}</section>}
      {hasPendingPreparation && <section className={styles.progress}>
        <h2>Preparing your posts</h2>
        <p role="status">{imageCount > 0 ? `${preparedImages} of ${imageCount} image drafts ready.` : "Preparing captions and source photos."} Drafts appear below as they finish. You can leave this page while they’re prepared.</p>
        {imageCount > 0 && <progress value={preparedImages} max={imageCount} aria-label="Image drafts prepared" />}
      </section>}
      {data.pack && data.canManage && !busy && unfinishedReels.length > 0 && <section className={styles.progress}>
        <h2>Finish your videos</h2>
        <p>Motion reels cost 4 credits each. New AI videos cost up to 120 credits each. Already paid requests resume without another charge. Keep this tab visible while videos finish.</p>
        <button className={styles.primary} onClick={() => void finishReels()}>Resume remaining posts</button>
      </section>}
      {(finishingReels || message) && <section className={styles.progress} aria-live="polite"><strong>{finishingReels ? "Finishing your video" : "Week update"}</strong><p>{message}</p>{finishingReels && <><progress value={progress} max={100} aria-label="Reel preparation progress" /><button onClick={() => controller.current?.abort()}>Pause preparation</button></>}</section>}
      {isAdmin && <p><a href="/campaigns">View older drafts and campaigns in Admin →</a></p>}
      <div className={styles.grid}>{weekItems.map(item => <WeeklyCard key={item.id} isAdmin={isAdmin} item={item} canManage={data.canManage} busy={busy} onChanged={changed} onFinish={item => void finishReels(item)} reelFeedback={reelFeedback[item.id]} onPauseReel={() => controller.current?.abort()} />)}</div>
      {data.pack && !hasPendingPreparation && !weekItems.length && <section className={styles.empty}>
        <h2>{data.pack.status === "complete" ? "All done for this week" : data.pack.error ? "This week needs attention" : "Your week is being prepared"}</h2>
        <p>{data.pack.status === "complete" ? "Your published posts stay in this week. Refresh to load their previews, or browse finished media in Library." : data.pack.error || "Your post previews will appear here as they finish."}</p>
        <p className={styles.emptyActions}>
          <button disabled={busy} onClick={changed}>Refresh week</button>
          <a href="/library">Open Library</a>
          <a href="/extras">Create extra</a>
          <a href="/scheduled">Scheduled &amp; delivery</a>
          {data.pack.error && <a href="/contact">Contact support</a>}
        </p>
      </section>}
      <footer className={styles.plan}><strong>Your saved weeks</strong> · {data.annualPlan.preparedWeeks} prepared.<br />New posts are prepared one week at a time under your current plan; approved and published posts stay in their original week. Use the week arrows to revisit them. <a href="/scheduled">Open Scheduled &amp; delivery</a> · <a href="/library">Library</a> · <a href="/extras">Create extra</a> · <a href="/billing">Plan &amp; credits</a> · <a href="/settings">Connected accounts</a> · <a href="/contact">Contact</a></footer>
    </>}
  </div>;
}
