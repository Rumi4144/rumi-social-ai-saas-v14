"use client";
import { socialCaption, destinations } from "@/lib/extras/zoe";
import { publicCaption } from "@/lib/publishing/delivery-policy";

import { useRef, useState } from "react";
import { CalendarDays, Check, Download, ImagePlus, LayoutTemplate, MoreHorizontal, ZoomIn } from "lucide-react";
import SchedulePostButton from "@/components/SchedulePostButton";
import type { WeeklyItem } from "@/lib/weekly/types";
import { fullyPublished, lockedDeliveryStatuses } from "./item-policy";
import styles from "./weekly.module.css";
import ReplacePicture from "./ReplacePicture";
import ChangeDesign from "./ChangeDesign";

const platformNames: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", google_business: "Google Business Profile", youtube: "YouTube", tiktok: "TikTok", x: "X" };

export type ReelFeedback = { running: boolean; message: string; progress: number; error?: string };

export default function WeeklyCard({ item, canManage, onChanged, onFinish, busy = false, reelFeedback, onPauseReel, isAdmin = false }: { item: WeeklyItem; canManage: boolean; onChanged: () => void; onFinish?: (item: WeeklyItem) => void; busy?: boolean; reelFeedback?: ReelFeedback; onPauseReel?: () => void; isAdmin?: boolean }) {
  const [pending, setPending] = useState(false), [message, setMessage] = useState("");
  const [changesOpen, setChangesOpen] = useState(false), [comment, setComment] = useState("");
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [pictureOpen, setPictureOpen] = useState(false);
  const [designOpen, setDesignOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false), [dateOpen, setDateOpen] = useState(false);
  const [dateDraft, setDateDraft] = useState(item.plannedDate || item.date);
  const preview = useRef<HTMLDialogElement>(null);
  const published = fullyPublished(item.status, item.deliveries);
  const approved = published || ["approved", "scheduled", "published"].includes(item.status);
  const locked = ["scheduled", "published"].includes(item.status) || item.deliveries.some(delivery => lockedDeliveryStatuses.includes(delivery.status));
  const excludedAccounts = item.deliveries.filter(delivery => lockedDeliveryStatuses.includes(delivery.status)).map(delivery => delivery.connectionId);
  const canFinish = canManage && ["finish_motion_reel", "finish_ai_video"].includes(item.nextAction) && !!onFinish && !item.changeRequest;
  const title = item.changeRequest ? "Changes requested" : item.sourcePhotoUnavailable ? "Needs photo" : item.needsAttention || reelFeedback?.error ? "Needs attention" : published ? "Posted" : item.status === "scheduled" ? "Scheduled" : approved ? "Approved" : item.isReady ? "Ready to review" : reelFeedback?.running ? "Preparing reel" : canFinish ? "Not finished" : "Being prepared";
  const kindLabel = item.type === "presenter_post" ? "Presenter" : item.kind === "image" ? "Image post" : item.kind === "motion_reel" ? "Motion reel" : "AI video";
  const badgeState = item.needsAttention || reelFeedback?.error || item.sourcePhotoUnavailable ? "attention" : published || approved ? "done" : item.isReady ? "ready" : "pending";
  const plannedDate = item.plannedDate || item.date;
  const canEditDate = canManage && item.canChangeDate && !locked;
  const canReplacePicture = canManage && !locked && ["draft", "approved"].includes(item.status) && item.kind === "image" && item.mediaKind === "image" && (item.isReady || (!!item.changeRequest && !!item.assetId));
  const formattedDate = new Date(`${plannedDate.slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  const previewHeading = item.headline?.trim() || (item.kind === "image" ? "Image draft" : item.kind === "motion_reel" ? "Reel draft" : "Video draft");

  async function saveDate() {
    setPending(true); setMessage("");
    try {
      const response = await fetch(`/api/weekly/items/${encodeURIComponent(item.id)}/date`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plannedDate: dateDraft, expectedDate: plannedDate }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not save the date.");
      setDateOpen(false); setMessage("Date saved. Post or schedule will use this date."); onChanged();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save the date."); }
    finally { setPending(false); }
  }

  async function review(action: "approve" | "request_changes" | "clean_caption") {
    setPending(true); setMessage("");
    try {
      const response = await fetch(`/api/weekly/items/${encodeURIComponent(item.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action === "clean_caption" ? { action, caption: item.caption } : action === "approve" ? { action, headline: item.headline, caption: item.caption, mediaUrl: item.mediaUrl } : { action, comment }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not save your review.");
      setMessage(action === "clean_caption" ? "Production note removed. Review the saved caption." : action === "approve" ? "Approved. Download it now, or open Details to post or schedule." : "Change request sent. We’ll update this post for you to re-approve.");
      setChangesOpen(false); onChanged();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save your review."); }
    finally { setPending(false); }
  }

  async function download() {
    setPending(true); setMessage("");
    try {
      const response = await fetch(`/api/weekly/items/${encodeURIComponent(item.id)}/download`);
      if (!response.ok) { const result = await response.json().catch(() => ({})); throw new Error(result.error || "Could not download this post."); }
      const blob = await response.blob(), url = URL.createObjectURL(blob), anchor = document.createElement("a");
      const extension = blob.type.startsWith("video/") ? "mp4" : "jpg";
      const name = response.headers.get("content-disposition")?.match(/filename="?([^";]+)/)?.[1];
      anchor.href = url; anchor.download = name || `rumi-${item.date}-${item.id}.${extension}`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000); setMessage("Download ready. Open Details → Copy caption if you’re posting yourself.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not download this post."); }
    finally { setPending(false); }
  }

  return <article className={styles.post} aria-label={item.headline || "Your next post"} data-testid={`weekly-post-${item.id}`} data-kind={item.kind} data-ready={item.isReady || undefined}>
    <div className={styles.media} data-media={item.mediaKind || "pending"}>
      <span className={styles.mediaKind}>{kindLabel}</span>
      {item.mediaKind === "video" && item.previewUrl ? <video src={item.previewUrl} controls preload="metadata" playsInline aria-label={`Preview ${item.headline || kindLabel}`} /> : item.previewUrl ? <button className={styles.imageButton} aria-haspopup="dialog" aria-label={`Enlarge image: ${item.headline || kindLabel}`} onClick={() => preview.current?.showModal()}><img src={item.previewUrl} alt={item.headline || "Post preview"} loading="lazy" /><span className={styles.enlarge}><ZoomIn size={16} aria-hidden="true" /><span>Enlarge</span></span></button> : <div className={`${styles.placeholder}${item.kind !== "image" ? ` ${styles.placeholderVideo}` : ""}`}><strong>{item.kind === "image" ? item.sourcePhotoUnavailable ? "This post needs a photo" : item.needsAttention ? "Your design needs attention" : "Your design is on its way" : "Your video is not finished yet"}</strong><span>{item.sourcePhotoUnavailable ? "The original photo is unavailable. Choose a matching picture to finish this post." : item.kind === "image" && item.needsAttention ? "Open Details to request a review." : canFinish ? "Finish the video to preview it here." : "Finished media will appear here."}</span></div>}
      {item.kind !== "image" && item.mediaKind !== "video" && !item.isReady && <span className={styles.unfinished}>Source photo · video not finished</span>}
    </div>
    <div className={styles.postBody}>
      <div className={styles.dateRow}>
        {canEditDate ? <button className={styles.dateButton} disabled={pending || busy} aria-label={`Change planned date: ${item.headline}`} aria-expanded={dateOpen} onClick={() => { setDateDraft(plannedDate); setDateOpen(!dateOpen); }}><CalendarDays size={15} aria-hidden="true" /><span><small>Planned date</small>{formattedDate}</span></button> : <span className={styles.savedDate}><CalendarDays size={15} aria-hidden="true" /><span><small>Planned date</small><time dateTime={plannedDate}>{formattedDate}</time></span></span>}
        <span className={styles.badge} data-state={badgeState} data-attention={badgeState === "attention" || undefined}>{title}</span>
      </div>
      <p className={styles.previewTitle}>{previewHeading}</p>
      {dateOpen && canEditDate && <form className={styles.dateForm} onSubmit={event => { event.preventDefault(); void saveDate(); }}><label htmlFor={`date-${item.id}`}>Planned post date</label><input id={`date-${item.id}`} type="date" value={dateDraft} onChange={event => setDateDraft(event.target.value)} required disabled={pending} /><p>Choose when you plan to post. This does not start automatic posting.</p><div><button className={styles.primary} disabled={pending || busy || !dateDraft}>Save date</button><button type="button" disabled={pending} onClick={() => setDateOpen(false)}>Cancel</button></div></form>}
      <div className={styles.actions}>
        {canManage && !approved && !item.changeRequest && <button className={styles.primary} aria-label="Approve post" disabled={pending || busy || !item.isReady || !!item.approvalBlockedReason} onClick={() => void review("approve")}><Check size={16} aria-hidden="true" />{pending ? "Saving…" : "Approve"}</button>}
        {approved && item.isReady && <button aria-label="Download post" disabled={pending} onClick={() => void download()}><Download size={16} aria-hidden="true" />Download</button>}
        <button aria-label={detailsOpen ? "Hide post details" : "Show post details"} aria-expanded={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)}><MoreHorizontal size={17} aria-hidden="true" />Details</button>
      </div>
      {(canReplacePicture || (canManage && item.kind === "image" && item.status === "draft" && !item.isReady && item.needsAttention && !item.changeRequest)) && <div className={styles.editMedia}>
        <button disabled={pending || busy} onClick={() => setPictureOpen(true)}><ImagePlus size={14} aria-hidden="true" />{canReplacePicture ? "Replace picture" : "Choose picture"}</button>
        {canReplacePicture && (!item.changeRequest || isAdmin) && <button disabled={pending || busy} onClick={() => setDesignOpen(true)}><LayoutTemplate size={14} aria-hidden="true" />Change design</button>}
      </div>}
      {canFinish && !finishOpen && <button className={styles.finish} disabled={pending || busy} onClick={() => setFinishOpen(true)}>{reelFeedback?.running ? "Preparing reel…" : item.kind === "ai_video" ? "Finish AI video · up to 120 credits" : "Finish reel · 4 credits"}</button>}
      {canFinish && finishOpen && <section className={styles.reelFeedback} aria-label="Finish reel confirmation">
        <p>{item.kind === "ai_video" ? "Spend up to 120 credits to finish this AI video (scenes, music, captions)." : "Spend 4 credits to finish this reel (scenes, music, captions)."} Already paid requests resume free—then review before approving.</p>
        <div className={styles.actions}><button className={styles.primary} disabled={pending || busy} onClick={() => { setFinishOpen(false); onFinish?.(item); }}>{item.kind === "ai_video" ? "Start AI video · up to 120 credits" : "Start reel · 4 credits"}</button><button disabled={pending || busy} onClick={() => setFinishOpen(false)}>Cancel</button></div>
      </section>}
      {reelFeedback && <section className={styles.reelFeedback} aria-label="Reel preparation">
        {reelFeedback.error ? (
          <p role="alert" className={styles.reelError}>
            {reelFeedback.error} Check <a href="/billing">Plan &amp; credits</a>, open{" "}
            <a href="/library">Library</a>, or <a href="/contact">contact support</a> if this keeps failing.
          </p>
        ) : (
          <p role="status">{reelFeedback.message}</p>
        )}
        {reelFeedback.running && <><progress value={reelFeedback.progress} max={100} aria-label="Reel preparation progress" />{onPauseReel && <button className={styles.finish} onClick={onPauseReel}>Pause this reel</button>}</>}
      </section>}
      {detailsOpen && <section className={styles.postDetails} aria-label={`Post details: ${item.headline}`}>
      <span className={styles.kind}>{kindLabel}</span>
      <h2>{item.headline || "Your next post"}</h2>
      <div className={styles.secondaryActions}>
        <button disabled={!item.caption} onClick={async () => { try { await navigator.clipboard.writeText(item.caption); setMessage("Caption copied."); } catch { setMessage("Open Read caption and select its text to copy."); } }}>Copy caption</button>
        {canManage && !locked && <button disabled={pending || busy} onClick={() => setChangesOpen(!changesOpen)}>{item.changeRequest ? "Update request" : "Request changes"}</button>}
        {canManage && approved && item.isReady && item.type !== "story_post" && <button disabled={busy} onClick={() => setDeliveryOpen(!deliveryOpen)}>Post or schedule</button>}
      </div>
      {canManage && !["approved","scheduled","published"].includes(item.status) && item.caption && publicCaption(item.caption) !== item.caption &&
        <button disabled={pending || busy} onClick={() => void review("clean_caption")}>Remove production note</button>}
      <details className={styles.caption}><summary>Read caption</summary>{item.id.endsWith("-zoe-post") ? destinations.map(name=><p key={name}><strong>{platformNames[name]}</strong><br/>{socialCaption(name,item.caption||"")}</p>) : <p>{item.caption || "Caption is being prepared."}</p>}</details>
      {item.approvalBlockedReason && !approved && <p className={styles.notice}>{isAdmin && item.changeRequest ? <>Make the requested changes, then <a href="/admin/requests">mark this request handled in Admin</a>. The customer will approve the revised post.</> : item.approvalBlockedReason}</p>}
      {item.changeRequest && <p className={styles.notice}><strong>Requested change:</strong> {item.changeRequest.comment}</p>}
      {item.deliveries.length > 0 && <ul className={styles.deliveries} aria-label="Delivery status">{item.deliveries.map(delivery => {
        const state = delivery.status === "published" ? "done" : delivery.status === "failed" || delivery.status === "verification_pending" ? "attention" : delivery.status === "scheduled" ? "ready" : "pending";
        const badge = delivery.status === "published" ? "Posted" : delivery.status === "scheduled" ? "Scheduled" : delivery.status === "failed" ? "Failed" : delivery.status === "verification_pending" ? "Needs review" : delivery.status === "retry" ? "Retrying" : delivery.status === "processing" ? "Processing" : "Posting";
        const detail = delivery.status === "published" ? "Posted" : delivery.status === "scheduled" ? `Scheduled ${new Date(delivery.scheduledFor).toLocaleString()}` : delivery.status === "failed" ? "Posting failed" : delivery.status === "verification_pending" ? "Check the existing post before retrying" : delivery.status === "retry" ? "Waiting to retry" : delivery.status === "processing" ? "Processing" : "Posting";
        return <li key={delivery.id} data-state={state}><span className={styles.badge} data-state={state}>{badge}</span><div><strong>{platformNames[delivery.platform] || delivery.platform}{delivery.account ? ` · ${delivery.account}` : ""}: {detail}</strong>{delivery.error && delivery.status !== "published" && <span>{delivery.error}</span>}</div></li>;
      })}</ul>}
      {item.type === "story_post" && approved && <p>Download this Story and post it from your social app.</p>}
      {changesOpen && <form className={styles.changeForm} onSubmit={event => { event.preventDefault(); void review("request_changes"); }}><label htmlFor={`changes-${item.id}`}>What should we change?</label><textarea id={`changes-${item.id}`} value={comment} onChange={event => setComment(event.target.value)} maxLength={2000} required minLength={3} placeholder="For example: use the blue guitar photo and a brighter background." /><button disabled={pending || comment.trim().length < 3}>Send change request</button></form>}
      {deliveryOpen && canManage && <SchedulePostButton key={item.deliveries.map(d => `${d.id}:${d.status}`).join(",")} contentItemId={item.id} initialStatus="approved" initialScheduledFor={plannedDate} isVideo={item.mediaKind === "video"} videoAssetId={item.mediaKind === "video" ? item.assetId || undefined : undefined} allowPostNow openByDefault excludedConnectionIds={excludedAccounts} onSubmitted={onChanged} />}
      </section>}
      <p role="status" className={styles.message}>{message}</p>
    </div>
    {item.previewUrl && item.mediaKind !== "video" && <dialog ref={preview} className={styles.previewDialog} aria-label={`Full-size preview: ${item.headline}`} onClick={event => { if (event.target === event.currentTarget) preview.current?.close(); }}>
      <div className={styles.previewHeader}><strong>{item.headline || "Post preview"}</strong><button autoFocus onClick={() => preview.current?.close()} aria-label="Close image preview">Close ✕</button></div>
      <img src={item.previewUrl} alt={item.headline || "Full-size post preview"} />
    </dialog>}
    {pictureOpen && <ReplacePicture item={item} onClose={() => setPictureOpen(false)} onSaved={() => { setPictureOpen(false); setDeliveryOpen(false); setMessage("Picture replaced. Review the updated post, then approve it again."); onChanged(); }} />}
    {designOpen && <ChangeDesign item={item} onClose={() => setDesignOpen(false)} onSaved={() => { setDesignOpen(false); setDeliveryOpen(false); setMessage("Design changed. Review the updated post, then approve it again."); onChanged(); }} />}
  </article>;
}
