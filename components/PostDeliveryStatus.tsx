"use client";
import { useEffect, useState } from "react";
import styles from "./PostOptions.module.css";

type Delivery = {
  id: string;
  platform: string;
  status: string;
  scheduledFor: string;
  publishedAt: string | null;
  externalPostId?: string | null;
  lastError: string | null;
  socialConnection: { accountName: string | null };
};

function platformLabel(platform: string) {
  if (platform === "x") return "X";
  if (platform === "google_business") return "Google Business Profile";
  if (platform === "instagram") return "Instagram";
  if (platform === "facebook") return "Facebook";
  if (platform === "youtube") return "YouTube";
  if (platform === "tiktok") return "TikTok";
  return platform;
}

function statusLabel(job: Delivery) {
  if (job.status === "published") return "Posted";
  if (job.status === "processing") return "Processing";
  if (job.status === "verification_pending") return "Needs review";
  if (job.status === "publishing") return "Posting";
  if (job.status === "retry") return "Retrying";
  if (job.status === "failed") return "Failed";
  if (job.status === "scheduled") return "Scheduled";
  return job.status;
}

function statusDetail(job: Delivery) {
  if (job.status === "published") {
    return job.publishedAt ? new Date(job.publishedAt).toLocaleString() : "Confirmed";
  }
  if (job.status === "processing") return "Processing · delivery not yet confirmed";
  if (job.status === "verification_pending") return "Needs review · check the existing post before retrying";
  if (job.status === "publishing") return "Posting…";
  if (job.status === "retry") {
    if (job.platform === "x") return job.lastError || "Preparing X post";
    if (["tiktok", "instagram", "facebook"].includes(job.platform) && job.lastError?.includes("processing")) {
      return "Processing · delivery not yet confirmed";
    }
    return "Waiting to retry";
  }
  if (job.status === "failed") return "Posting failed";
  if (job.status === "scheduled") return `Scheduled · ${new Date(job.scheduledFor).toLocaleString()}`;
  return job.status;
}

function statusTone(status: string) {
  if (status === "published") return "done";
  if (status === "failed" || status === "verification_pending") return "attention";
  if (status === "scheduled") return "ready";
  return "pending";
}

export default function PostDeliveryStatus({
  contentItemId,
  refreshKey = 0,
}: {
  contentItemId: string;
  refreshKey?: number;
}) {
  const [jobs, setJobs] = useState<Delivery[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    setJobs([]);
    async function check() {
      try {
        if (document.hidden) {
          timer = setTimeout(check, 30000);
          return;
        }
        const response = await fetch(
          `/api/publishing/status?contentItemId=${encodeURIComponent(contentItemId)}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error("Could not refresh delivery status. Open Scheduled, or try again here.");
        const data = await response.json();
        if (stopped) return;
        setJobs(data.jobs || []);
        setError("");
      } catch (e) {
        if (!stopped) setError(e instanceof Error ? e.message : "Could not refresh delivery status.");
      }
      if (!stopped) timer = setTimeout(check, 30000);
    }
    void check();
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [contentItemId, refreshKey]);

  if (!jobs.length && !error) return null;

  const showQueueHint = jobs.some((job) =>
    ["failed", "verification_pending", "scheduled", "processing", "publishing", "retry"].includes(job.status),
  );

  return (
    <div className={styles.delivery} aria-live="polite" aria-label="Delivery status">
      {jobs.map((job) => (
        <article key={job.id} className={styles.deliveryRow} data-state={statusTone(job.status)}>
          <span className={styles.deliveryBadge} data-state={statusTone(job.status)}>
            {statusLabel(job)}
          </span>
          <div className={styles.deliveryBody}>
            <strong>
              {platformLabel(job.platform)}
              {job.socialConnection?.accountName ? ` · ${job.socialConnection.accountName}` : ""}
            </strong>
            <p>
              {statusDetail(job)}
              {["failed", "verification_pending"].includes(job.status) && job.lastError
                ? ` · ${job.lastError}`
                : ""}
            </p>
            {job.platform === "x" && job.status === "published" && /^\d+$/.test(job.externalPostId || "") && (
              <p>
                <a href={`https://x.com/i/status/${job.externalPostId}`} target="_blank" rel="noreferrer">
                  View X post
                </a>
              </p>
            )}
          </div>
        </article>
      ))}
      {error && (
        <p className={styles.deliveryError} role="alert">
          {error}{" "}
          <a href="/scheduled">Open Scheduled &amp; delivery</a>
          {" · "}
          <a href="/settings">Check Settings</a>
          {" · "}
          <a href="/contact">Contact</a>
        </p>
      )}
      {showQueueHint && (
        <p className={styles.deliveryHint}>
          Track all deliveries in <a href="/scheduled">Scheduled &amp; delivery</a>
          {jobs.some((job) => ["failed", "verification_pending"].includes(job.status)) && (
            <>
              {" · "}
              Review the destination account in <a href="/settings">Settings</a> or{" "}
              <a href="/contact">contact support</a> if a post keeps failing.
            </>
          )}
          .
        </p>
      )}
    </div>
  );
}
