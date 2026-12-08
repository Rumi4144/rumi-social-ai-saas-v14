import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";
import PublishingActions from "./PublishingActions";
import YouTubeUpload from "./YouTubeUpload";
import { approvedContentStatuses, reservedDeliveryStatuses } from "@/lib/publishing/eligibility";

export default async function Publishing() {
  const ctx = await tenantContext();
  const xConnections = await prisma.socialConnection.findMany({ where: { organizationId: ctx.organizationId, provider: "x", status: { in: ["linked", "connected"] } } });

  const facebookConnection =
    await prisma.socialConnection.findFirst({
      where: {
        organizationId: ctx.organizationId,
        provider: "facebook",
        status: "connected",
      },
    });

  const approvedItems =
    await prisma.contentItem.findMany({
      where: {
        status: { in: approvedContentStatuses },
        campaign: {
          brand: {
            organizationId: ctx.organizationId,
          },
        },
      },
      include: {
        campaign: true,
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 50,
    });

  const deliveries = await prisma.publishJob.findMany({ where: { organizationId: ctx.organizationId, contentItemId: { in: approvedItems.map(item => item.id) }, status: { in: reservedDeliveryStatuses } }, orderBy: { createdAt: "desc" } });
  function existingDelivery(contentItemId: string, connectionId: string) {
    const delivery = deliveries.find(job => job.contentItemId === contentItemId && job.socialConnectionId === connectionId);
    return delivery ? { status: delivery.status, externalPostId: delivery.externalPostId } : undefined;
  }

  const instagramConnection = await prisma.socialConnection.findFirst({
    where: { organizationId: ctx.organizationId, provider: "instagram", status: "connected" },
  });

  const youtubeConnection = await prisma.socialConnection.findFirst({
    where: { organizationId: ctx.organizationId, provider: "youtube", status: "connected" },
  });
  const youtubeUploads = await prisma.job.findMany({
    where: { organizationId: ctx.organizationId, type: "YOUTUBE_UPLOAD" },
    orderBy: { createdAt: "desc" }, take: 10,
  });

  const googleConnection = await prisma.socialConnection.findFirst({ where: { organizationId: ctx.organizationId, provider: "google_business", status: "connected" } });

  const recentJobs = await prisma.publishJob.findMany({
    where: {
      organizationId: ctx.organizationId,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 20,
  });

  return (
    <>
      <div className="eyebrow">PUBLISHING CENTER</div>
      <h1>Publish and schedule.</h1>

      <p>
        Review approved content before sending it to a connected social account. Day-to-day delivery status lives in{" "}
        <Link href="/scheduled">Scheduled &amp; delivery</Link>; start new posts from{" "}
        <Link href="/dashboard">This Week</Link>.
      </p>

      <section style={{ marginTop: "32px" }}>
        <h2>Facebook Page</h2>

        {facebookConnection ? (
          <p>
            Connected as{" "}
            <strong>
              {facebookConnection.accountName ||
                "Facebook Page"}
            </strong>
          </p>
        ) : (
          <p>
            Facebook is not connected.{" "}
            <Link href="/settings">Connect it in Settings</Link> before publishing. You can still download from{" "}
            <Link href="/library">Library</Link> or <Link href="/dashboard">This Week</Link>.
          </p>
        )}
      </section>

      <section style={{ marginTop: "24px" }}>
        <h2>Instagram</h2>
        <p>{instagramConnection ? `Connected as @${instagramConnection.accountName || "Instagram"}` : <>Instagram is not connected. <Link href="/settings">Connect it in Settings</Link> before publishing. You can still download from <Link href="/library">Library</Link>.</>}</p>
        <p>Instagram feed posts require an image.</p>
      </section>

      <section style={{ marginTop: "24px" }}>
        <h2>YouTube</h2>
        {youtubeConnection ? <YouTubeUpload connectionId={youtubeConnection.id} accountName={youtubeConnection.accountName || "YouTube"} /> : <p><Link href="/settings/youtube">Connect YouTube in Settings</Link> before uploading a video.</p>}
        {youtubeUploads.length ? <div className="queue" style={{ marginTop: 16 }}>
          {youtubeUploads.map(upload => {
            const payload = upload.payload as { title?: string };
            const result = upload.result as { videoId?: string; privacy?: string } | null;
            return <div className="qrow" key={upload.id}>
              <span>{payload.title || "YouTube video"}</span>
              <span>{upload.status === "succeeded" ? `Uploaded (${result?.privacy || "private"})` : upload.status}</span>
              <span>{upload.error || (result?.videoId ? <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(result.videoId)}`} target="_blank" rel="noreferrer">View video</a> : `${upload.progress}%`)}</span>
            </div>;
          })}
        </div> : null}
      </section>

      <section style={{ marginTop: "24px" }}><h2>Google Business Profile</h2><p>{googleConnection ? `Connected as ${googleConnection.accountName || "Business location"}` : <>Connect your business location in <Link href="/settings/google-business">Settings</Link> before publishing.</>}</p><p>Text and photo posts are supported. Google may review posts before displaying them.</p><Link href="/settings/google-business">Manage Google connection</Link></section>

      <section style={{ marginTop: "36px" }}>
        <h2>X (Twitter)</h2>
        {xConnections.map(account => <p key={account.id}>@{account.accountName} · {account.status === "connected" ? "Ready to post" : "Posting permission needed"}</p>)}
        <Link href="/settings/x">{xConnections.some(account => account.status === "linked") ? "Enable X posting" : xConnections.length ? "Manage X connection" : "Connect X"}</Link>
      </section>

      <section style={{ marginTop: "36px" }}>
        <h2>Approved content</h2>
        <p>Send each approved post to the accounts you choose. Completed and scheduled deliveries stay visible for each account.</p>

        {approvedItems.length === 0 ? (
          <div className="card">
            <p>
              No approved content is currently waiting to publish.
            </p>
            <p>
              <Link href="/dashboard">Review This Week →</Link>
              {" · "}
              <Link href="/scheduled">Scheduled &amp; delivery</Link>
              {" · "}
              <Link href="/extras">Create extra</Link>
            </p>
          </div>
        ) : (
          <div className="settingsgrid">
            {approvedItems.map((item) => (
              <div key={item.id} className="card">
                <div className="eyebrow">
                  {item.campaign.title}
                </div>

                <h3>
                  {item.headline || "Untitled post"}
                </h3>

                {item.caption ? (
                  <p style={{ whiteSpace: "pre-wrap" }}>
                    {item.caption}
                  </p>
                ) : null}

                {item.mediaUrl ? (
                  <div style={{ marginTop: "16px" }}>
                    {item.mediaUrl.includes("/api/video/media/") ? <video controls playsInline preload="metadata" src={item.mediaUrl} style={{ width: "100%", maxWidth: 520, borderRadius: 12 }} /> : <img
                      src={item.mediaUrl}
                      alt={item.headline || "Social media creative"}
                      style={{
                        display: "block",
                        width: "100%",
                        maxWidth: "520px",
                        height: "auto",
                        borderRadius: "12px",
                      }}
                    />}
                    <p style={{ marginTop: "8px" }}>
                      {item.mediaUrl.includes("/api/video/media/") ? "Video post" : "Image post"}
                    </p>
                  </div>
                ) : (
                  <p>Text-only post</p>
                )}

                {xConnections.filter(account => account.status === "connected").map(account => <PublishingActions key={account.id} contentItemId={item.id} connectionId={account.id} destination={`X · @${account.accountName}`} existingDelivery={existingDelivery(item.id, account.id)} />)}
                {googleConnection && !item.mediaUrl?.includes("/api/video/media/") ? <PublishingActions contentItemId={item.id} connectionId={googleConnection.id} destination={`Google Business Profile · ${googleConnection.accountName || "Business location"}`} existingDelivery={existingDelivery(item.id, googleConnection.id)} /> : null}
                {facebookConnection ? (
                  <PublishingActions
                    contentItemId={item.id}
                    connectionId={facebookConnection.id}
                    existingDelivery={existingDelivery(item.id, facebookConnection.id)}
                  />
                ) : null}
                {youtubeConnection && item.mediaUrl?.includes("/api/video/media/") ? <PublishingActions contentItemId={item.id} connectionId={youtubeConnection.id} destination={`YouTube · ${youtubeConnection.accountName || "YouTube"}`} existingDelivery={existingDelivery(item.id, youtubeConnection.id)} /> : null}
                {instagramConnection && item.mediaUrl && (item.campaignId.startsWith("manual_") || !item.mediaUrl.includes("/api/video/media/")) ? (
                  <PublishingActions
                    contentItemId={item.id}
                    connectionId={instagramConnection.id}
                    destination={`Instagram @${instagramConnection.accountName || "Instagram"}`}
                    existingDelivery={existingDelivery(item.id, instagramConnection.id)}
                  />
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <section style={{ marginTop: "36px" }}>
        <h2>Recent publishing activity</h2>

        {recentJobs.length === 0 ? (
          <p>
            No publishing activity yet.{" "}
            <Link href="/dashboard">Start from This Week</Link>
            {" · "}
            <Link href="/scheduled">Open Scheduled &amp; delivery</Link>
            {" · "}
            <Link href="/library">Browse Library</Link>
            {" · "}
            <Link href="/settings">Connect accounts</Link>
          </p>
        ) : (
          <div className="queue">
            {recentJobs.map((job) => (
              <div className="qrow" key={job.id}>
                <span>{job.platform === "google_business" ? "Google Business Profile" : job.platform}</span>
                <span>
                  {job.scheduledFor.toLocaleString()}
                </span>
                <span className={`state ${job.status}`}>
                  {job.platform === "youtube" && job.status === "published" ? "uploaded" : job.status}
                </span>
                <span>
                  {job.platform === "x" && job.status === "published" && /^\d+$/.test(job.externalPostId || "") ? <a href={`https://x.com/i/status/${job.externalPostId}`} target="_blank" rel="noreferrer">View X post</a> : job.platform === "youtube" && job.status === "published" && job.externalPostId ? <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(job.externalPostId)}`} target="_blank" rel="noreferrer">View video</a> : job.lastError || job.externalPostId || "—"}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
      <p>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/library">Library</Link>
        {" · "}
        <Link href="/scheduled">Scheduled &amp; delivery</Link>
        {" · "}
        <Link href="/settings">Settings</Link>
        {" · "}
        <Link href="/campaigns">Campaigns</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </>
  );
}
