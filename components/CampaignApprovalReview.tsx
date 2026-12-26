"use client";
import { useState } from "react";
import { portalMedia, portalBlockers, type ReviewItem } from "@/lib/agency/portal-review";

const PLATFORM_LABELS: Record<string, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  google_business: "Google Business Profile",
  youtube: "YouTube",
  tiktok: "TikTok",
  x: "X",
  linkedin: "LinkedIn",
};

const TYPE_LABELS: Record<string, string> = {
  post: "Image post",
  image: "Image post",
  reel: "Reel",
  reel_post: "Reel",
  weekly_photo_reel: "Reel",
  story: "Story",
  presenter_post: "Presenter video",
  video: "Video",
};

const STATUS_LABELS: Record<string, string> = {
  approved: "Approved",
  changes_requested: "Changes requested",
  pending: "Pending",
};

function platformLabel(value: string) {
  return value
    .split(",")
    .map((part) => PLATFORM_LABELS[part.trim()] || part.trim())
    .filter(Boolean)
    .join(" · ");
}

function typeLabel(value: string) {
  return TYPE_LABELS[value] || "Post";
}

function statusLabel(value: string) {
  return STATUS_LABELS[value] || value.replaceAll("_", " ");
}

export default function CampaignApprovalReview({
  token,
  items,
  allowComments,
  status,
}: {
  token: string;
  items: ReviewItem[];
  allowComments: boolean;
  status: string;
}) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [failedMedia, setFailedMedia] = useState<string[]>([]);
  const [reviewed, setReviewed] = useState(false);
  const blocked = portalBlockers(items).length > 0 || failedMedia.length > 0 || items.length === 0;

  async function respond(decision: "approved" | "changes_requested") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/approvals/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, decision, comment: allowComments ? comment : undefined }),
      });
      const value = await response.json();
      if (!response.ok) throw new Error(typeof value.error === "string" ? value.error : "Could not save your response.");
      setResult(
        decision === "approved"
          ? "Approved. Nothing is published or scheduled from this page."
          : "Your change request has been saved for the team.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your response.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p>
        {items.length} {items.length === 1 ? "post is" : "posts are"} ready for your review.
      </p>
      <div className="portalitems">
        {items.map((item, index) => {
          const media = portalMedia(item);
          return (
            <article className="card" key={item.id}>
              <span className="eyebrow">
                {index + 1} of {items.length} · {platformLabel(item.platform)} · {typeLabel(item.type)}
              </span>
              <h3>{item.headline}</h3>
              <p style={{ whiteSpace: "pre-wrap" }}>{item.caption}</p>
              {media.url &&
                (media.kind === "video" ? (
                  <video
                    src={media.url}
                    controls
                    preload="metadata"
                    style={{ maxWidth: "100%" }}
                    onError={() => setFailedMedia((s) => (s.includes(item.id) ? s : [...s, item.id]))}
                  />
                ) : (
                  <img
                    src={media.url}
                    alt={item.headline || "Post preview"}
                    loading="lazy"
                    style={{ maxWidth: "100%" }}
                    onError={() => setFailedMedia((s) => (s.includes(item.id) ? s : [...s, item.id]))}
                  />
                ))}
              {media.blocked && (
                <p role="status">
                  This media isn&apos;t ready to review here yet. Ask the person who shared this link to finish the
                  preview, then try again.
                </p>
              )}
            </article>
          );
        })}
      </div>
      <section className="decision">
        <h2>Your decision</h2>
        {result ? (
          <p role="status">{result}</p>
        ) : status !== "pending" ? (
          <p role="status">This review is already complete: {statusLabel(status)}.</p>
        ) : (
          <>
            <p>
              Review every post above, then approve or request changes. Your decision is recorded here and does not
              publish posts.
            </p>
            {blocked && (
              <p role="alert">
                {items.length === 0
                  ? "There are no posts in this review yet. You can still request changes."
                  : failedMedia.length > 0
                    ? "Some media can't be reviewed yet. You can still request changes."
                    : "Approval isn't available yet. You can still request changes."}
              </p>
            )}
            {allowComments && (
              <label htmlFor="portal-feedback">
                Optional note for the team
                <textarea
                  id="portal-feedback"
                  value={comment}
                  maxLength={2000}
                  disabled={busy}
                  onChange={(e) => setComment(e.target.value)}
                />
              </label>
            )}
            <label htmlFor="portal-reviewed">
              <input
                id="portal-reviewed"
                type="checkbox"
                checked={reviewed}
                disabled={busy || blocked}
                onChange={(e) => setReviewed(e.target.checked)}
              />{" "}
              I have reviewed all {items.length} posts and their media.
            </label>
            <div>
              <button className="button" disabled={busy || blocked || !reviewed} onClick={() => respond("approved")}>
                Approve these posts
              </button>
              <button type="button" disabled={busy} onClick={() => respond("changes_requested")}>
                Request changes
              </button>
            </div>
            {error && (
              <p role="alert">
                {error} You can try again, or{" "}
                <a href="/contact">contact support</a> if the review will not submit.
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}
