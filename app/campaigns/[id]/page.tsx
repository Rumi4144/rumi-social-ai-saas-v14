import PostDeliveryStatus from "@/components/PostDeliveryStatus";
import PhotoReviewNotice from "@/components/PhotoReviewNotice";
import CampaignPhotoChoices from "@/components/CampaignPhotoChoices";
import { matchingWebsitePhoto, modelCodes, type PhotoEvidence } from "@/lib/campaign/photo-matching";
import CampaignProductPicker from "@/components/CampaignProductPicker";
import CampaignReelWorkspace, { CampaignReelButton } from "@/components/CampaignReelWorkspace";
import { contentTypeLabel, requiresVideo } from "@/lib/campaign/content-plan";
import { campaignSummary } from "@/lib/campaign/summary";
import RestoreCalendarButton from "@/components/RestoreCalendarButton";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";
import { notFound } from "next/navigation";
import RenderCreativeButton from "@/components/RenderCreativeButton";
import RegenerateImageButton from "@/components/RegenerateImageButton";
import RegenerateCaptionButton from "@/components/RegenerateCaptionButton";
import EditContentButton from "@/components/EditContentButton";
import DraftPlanDateEditor from "@/components/DraftPlanDateEditor";
import ApproveContentButton from "@/components/ApproveContentButton";
import SchedulePostButton from "@/components/SchedulePostButton";
import CampaignImageProcessor from "@/components/CampaignImageProcessor";
import UseCampaignVideo from "@/components/UseCampaignVideo";
import CampaignVideoTools from "@/components/CampaignVideoTools";

export default async function Campaign({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const page = Math.max(1, Number.parseInt(query.page || "1", 10) || 1);
  const pageSize = 7;

  const pageStarted = Date.now();
  const tenantStarted = Date.now();
  const { organizationId, isSuperAdmin } = await tenantContext();
  console.log("[CAMPAIGN PERF] tenantContext:", Date.now() - tenantStarted, "ms");

  const dataStarted = Date.now();
  const [campaign, assets, videoJobs, planningJob, photoReviews] = await Promise.all([
    prisma.campaign.findFirst({
      where: {
        id,
        brand: {
          organizationId,
        },
      },
      include: {
        items: true,
        brand: true,
      },
    }),

    prisma.mediaAsset.findMany({
      where: {
        organizationId,
        campaignId: id,
        status: "ready",
      },
      orderBy: {
        createdAt: "desc",
      },
    }),
    prisma.job.findMany({ where: { organizationId, type: "RUNWAY_VIDEO", status: { in: ["starting", "running", "saving", "uncertain"] }, payload: { path: ["campaignId"], equals: id } }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, payload: true } }),
    prisma.job.findFirst({where:{organizationId,type:"CREATE_EVERYTHING",status:"succeeded",payload:{path:["campaignId"],equals:id}},orderBy:{createdAt:"desc"},select:{payload:true,result:true}}),
    prisma.job.findMany({where: {organizationId, type: 'PHOTO_SELECTION', status: 'succeeded', payload: {path: ['campaignId'], equals: id}}, orderBy: {createdAt: 'desc'}, take: 200, select: {result: true, createdAt: true}}),
  ]);

  console.log(
    "[CAMPAIGN PERF] database queries:",
    Date.now() - dataStarted,
    "ms",
    "| items:",
    campaign?.items?.length ?? 0,
    "| assets:",
    assets.length,
    "| total so far:",
    Date.now() - pageStarted,
    "ms"
  );

  if (!campaign) notFound();

  const dailyItems = campaign.items.filter(
    (item: any) => item.type !== "story" && item.type !== "reel"
  ).sort((a,b)=>(a.scheduledFor?.getTime()||0)-(b.scheduledFor?.getTime()||0) || Number(a.type === "holiday_post")-Number(b.type === "holiday_post") || a.createdAt.getTime()-b.createdAt.getTime());
  const plannedPosts = (planningJob?.result as {posts?:Array<{headline:string;caption:string;type:string;day:number;planKey?:string;visualDirection?:string}>})?.posts || [];
  const contentSlots = (planningJob?.payload as {contentPlan?:Array<{planKey:string;occasion?:string;topics?:string[]}>})?.contentPlan || [];
  const calendarDates = [...new Set(dailyItems.filter(item=>item.type!=="holiday_post").map(item=>item.scheduledFor?.toISOString().slice(0,10)).filter(Boolean))];
  const summary=campaignSummary(planningJob?.payload,dailyItems);

  console.log(
    "[CAMPAIGN PERF] before JSX return:",
    Date.now() - pageStarted,
    "ms"
  );

  return (
    <>
      <div className="eyebrow">CAMPAIGN · {campaign.status.toUpperCase()}</div>

      <h1>{campaign.title}</h1>
      <p>
        Review these drafts, then keep day-to-day posting in{" "}
        <a href="/dashboard">This Week</a> or <a href="/extras">Create extra</a>. Delivery status lives in{" "}
        <a href="/scheduled">Scheduled &amp; delivery</a>.
      </p>
      {campaign.items.some(item => item.status === "draft" && !item.scheduledFor) && <RestoreCalendarButton campaignId={campaign.id} />}

      <p>
        {campaign.brand.name} · Goal: {campaign.goal}
      </p>
      <section aria-label="Campaign plan summary" className="card" style={{marginBottom:20}}>
        <h2>{summary.days ? `${summary.days}-day campaign` : "Campaign drafts"}</h2>
        {summary.start && <p>{summary.start} to {summary.end}</p>}
        <p>{summary.formats.map(format=>`${format.count} ${format.label.toLowerCase()} draft${format.count===1?"":"s"}`).join(" · ")} · {summary.extras} extra special-day drafts</p>
        <p>{summary.total} drafts in total. Several drafts can share a date; the number of drafts is different from the campaign length.</p>
        {summary.formats.some(format=>(format.label==="Reel" || format.label==="Presenter video") && format.count>0) && <p>Reel and presenter drafts need a finished video before scheduling. Use the video links on each draft.</p>}
      </section>
      <p style={{ opacity: 0.65, fontSize: "14px" }}>
        Created {new Date(campaign.createdAt).toLocaleString()}
      </p>

      {/* CampaignImageProcessor temporarily disabled for performance test */}

      <CampaignReelWorkspace campaignId={campaign.id} campaignTitle={campaign.title} />
      <div className="campaignitems">
        {dailyItems
          .slice((page - 1) * pageSize, page * pageSize)
          .map((item: any, index: number) => {
          const itemAssets = assets
            .filter((asset) => asset.contentItemId === item.id && asset.url)
            .sort(
              (a, b) =>
                new Date(b.createdAt).getTime() -
                new Date(a.createdAt).getTime(),
            );

          const originalImage =
            itemAssets.find(asset => ["ai_image", "product_photo"].includes(asset.kind) && ["reuse", "upload"].includes(asset.provider)) ||
            itemAssets.find(asset => asset.kind === "product_photo" && asset.provider === "website") ||
            itemAssets.find(
              (asset) =>
                asset.kind === "ai_image" && ["bfl", "openai"].includes(asset.provider),
            ) ||
            itemAssets.find(
              (asset) =>
                asset.kind === "ai_image" &&
                (asset.provider === "internal" || asset.provider === "website"),
            );

          const brandedCreative =
            itemAssets.find(
              (asset) =>
                asset.kind === "social_creative" &&
                asset.provider === "internal-raster",
            ) ||
            itemAssets.find(
              (asset) =>
                asset.kind === "social_creative" &&
                asset.provider === "internal-svg",
            );

          const layoutSequence = ["top", "left", "right", "left"] as const;

          const metadata = brandedCreative?.metadata;

          const storedTextPosition =
            metadata &&
            typeof metadata === "object" &&
            !Array.isArray(metadata) &&
            "textPosition" in metadata
              ? metadata.textPosition
              : undefined;

          const textPosition =
            storedTextPosition === "left" ||
            storedTextPosition === "right" ||
            storedTextPosition === "top"
              ? storedTextPosition
              : layoutSequence[index % layoutSequence.length];

          const displayAsset = brandedCreative || originalImage;
          const videoAsset = itemAssets.find(asset => ["campaign_video", "ai_video"].includes(asset.kind));
          const pendingVideo = videoJobs.find(job => (job.payload as { contentItemId?: string }).contentItemId === item.id);

        const storyNumber =
          item.type === "story"
            ? campaign.items
                .filter((candidate: any) => candidate.type === "story")
                .findIndex((candidate: any) => candidate.id === item.id) + 1
            : null;

        const creativeStatus = brandedCreative
          ? "Branded AI Creative"
          : originalImage?.provider === "upload"
            ? "Uploaded Photo"
            : originalImage?.provider === "reuse"
              ? "Reused Photo"
          : originalImage?.provider === "website"
            ? "Website Photo"
            : originalImage
              ? "AI Image"
              : "No Image";

          const plannedPost = plannedPosts.find(post=>post.headline===item.headline && post.caption===item.caption && post.type===item.type);
          const plannedSlot = contentSlots.find(slot=>slot.planKey===plannedPost?.planKey);
          const occasion = plannedSlot?.occasion;
          const calendarDay = plannedPost?.day || (item.scheduledFor ? calendarDates.indexOf(item.scheduledFor.toISOString().slice(0,10))+1 : (page-1)*pageSize+index+1);
          const photoMeta = originalImage?.metadata as { sourceEvidence?: PhotoEvidence; userSelected?: boolean } | null;
          const photoNeedsReview = Boolean(originalImage?.url?.startsWith("https://") && modelCodes(`${item.headline || ""} ${plannedSlot?.topics?.join(" ") || ""}`).length && !photoMeta?.userSelected && (!photoMeta?.sourceEvidence || !matchingWebsitePhoto({ headline: item.headline, topics: plannedSlot?.topics }, [photoMeta.sourceEvidence], [originalImage.url!])));
          const needsVideo = requiresVideo(item.type) && !item.mediaUrl?.startsWith("/api/video/media/");
          const latestPhotoReview = photoReviews.find(review => (review.result as {contentItemId?: string})?.contentItemId === item.id);
          const photoReviewResult = latestPhotoReview?.result as {selected?: boolean; assetId?: string; review?: {issues?: string[]}} | null;
          const showPhotoReview = photoReviewResult?.selected === false && photoReviewResult.assetId && (!originalImage || originalImage.createdAt < latestPhotoReview!.createdAt);
          return (
            <article className="card" key={item.id} id={`post-${item.id}`}>
              <div style={{marginBottom:20,padding:16,borderRadius:12,border:item.type === "story_post" ? "2px solid #9a5b12" : "1px solid #315943",background:item.type === "story_post" ? "#fff4dd" : "#edf5ef",color:"#172b24"}}>
                <strong style={{fontSize:20}}>{contentTypeLabel(item.type)}</strong>
                <PostDeliveryStatus contentItemId={item.id} />
                {item.type === "story_post" ? <><p style={{margin:"8px 0"}}><strong>Stories cannot be scheduled here.</strong> Download this Story and upload it in Facebook or Instagram.</p>{displayAsset?.url && <a href={`/api/reels/media?assetId=${encodeURIComponent(displayAsset.id)}&download=1`} download="story-creative.png">Download Story creative</a>}</> : <p style={{margin:"8px 0"}}>{needsVideo ? "Finish and select the video to enable scheduling." : ["scheduled","published"].includes(item.status) ? "See delivery status above for each account." : item.status === "approved" ? "Ready to schedule below." : "Review and approve this post to enable scheduling below."}</p>}
              </div>
              {videoAsset && <div style={{ marginBottom: 20 }}>
                <video controls playsInline preload="metadata" src={`/api/video/media/${videoAsset.id}`} style={{ width: "100%", maxHeight: 600 }} />
                <UseCampaignVideo assetId={videoAsset.id} contentItemId={item.id} selected={item.mediaUrl === `/api/video/media/${videoAsset.id}`} />
                <p><a href={`/api/video/media/${videoAsset.id}`} target="_blank" rel="noopener noreferrer">Watch video</a>{" · "}<a href={`/api/video/media/${videoAsset.id}?download=1`} download>Download video</a></p>
                <p>Review this clip, then select it for Facebook publishing or YouTube upload. Download it for other platforms.</p>
              </div>}
              {photoNeedsReview && <p role="status">Check this photo before publishing: its source has not been verified against the named product. Use “Choose photo from website” below to select the exact item.</p>}
              {showPhotoReview && <PhotoReviewNotice campaignId={campaign.id} contentItemId={item.id} assetId={photoReviewResult!.assetId!} issues={photoReviewResult!.review?.issues || ['Please inspect this photo before using it.']} />}
              {!originalImage && <p>Choose a matching website photo below or generate an image. A different product photo will not be substituted automatically.</p>}
              {displayAsset?.url && !originalImage?.url && (
                <img
                  src={displayAsset.url}
                  alt={item.headline || "Campaign creative"}
                  style={{
                    width: "100%",
                    height: "auto",
                    objectFit: "contain",
                    borderRadius: "18px",
                    marginBottom: "20px",
                    display: "block",
                  }}
                />
              )}

              {originalImage?.url && (
                <RenderCreativeButton
                  campaignId={campaign.id}
                  contentItemId={item.id}
                  headline={item.headline || "Campaign Creative"}
                  caption={item.caption}
                  imageUrl={originalImage.url}
                  displayUrl={displayAsset?.url || undefined}
                  initialDesignStyle={metadata && typeof metadata === "object" && !Array.isArray(metadata) && typeof metadata.designStyle === "string" ? metadata.designStyle : undefined}
                  brand={{
                    name:campaign.brand.name,
                    primaryColor:campaign.brand.primaryColor||'#173d36',
                    secondaryColor:campaign.brand.secondaryColor||'#ffffff',
                    accentColor:campaign.brand.accentColor||'#d9bd7a',
                    headingFont:campaign.brand.headingFont||'Arial',
                    bodyFont:campaign.brand.bodyFont||'Arial',
                    logoUrl:campaign.brand.logoUrl||undefined,
                    designStyle:campaign.brand.designStyle||undefined,
                  }}
                  textPosition={textPosition}
                  format={item.type === "story_post" ? "story" : "portrait"}
                  existingCreative={!!brandedCreative}
                />
              )}

              <span className="eyebrow">
                {!item.scheduledFor ? "UNASSIGNED DRAFT" : item.type === "holiday_post" ? "EXTRA SPECIAL DAY" : `DAY ${calendarDay}`} · {contentTypeLabel(item.type)} ·{" "}
              {item.platform
                .split(",")
                .map((platform: string) =>
                  platform === "google_business" ? "Google Business Profile" : platform.charAt(0).toUpperCase() + platform.slice(1)
                )
                .join(" · ")}
              </span>

              {storyNumber ? (
            <div
              style={{
                fontSize: "13px",
                fontWeight: 700,
                marginBottom: "6px",
                opacity: 0.6,
              }}
            >
              Story {storyNumber}
            </div>
          ) : null}

          {plannedSlot?.topics?.length ? <p><strong>Topics:</strong> {plannedSlot.topics.join(" · ")}</p> : null}
          {occasion && <p><strong>{occasion}</strong> · extra draft alongside regular content</p>}
          <h3>{item.headline || "Creative"}</h3>
          <p>{item.scheduledFor ? `Planned date: ${item.scheduledFor.toISOString().slice(0, 10)}` : "No planned date · saved with this campaign"}</p>
          {isSuperAdmin && item.status === "draft" && !(planningJob?.payload as { weeklyPackId?: string } | null)?.weeklyPackId && <DraftPlanDateEditor contentItemId={item.id} scheduledFor={item.scheduledFor?.toISOString() || null} />}

              <p>{item.caption}</p>
              <CampaignProductPicker campaignId={campaign.id} contentItemId={item.id}><CampaignPhotoChoices organizationId={organizationId} campaignId={campaign.id} contentItemId={item.id} headline={item.headline || ""}/>                <RegenerateImageButton label="Generate AI image" showRegenerate
                  campaignId={campaign.id}
                  contentItemId={item.id}
                  headline={item.headline || "Campaign Creative"}
                  format={item.type === "story_post" ? "story" : "portrait"}
                /></CampaignProductPicker>
              {requiresVideo(item.type) && plannedPost?.visualDirection && <details><summary>Video draft plan</summary><p style={{whiteSpace:"pre-wrap"}}>{plannedPost.visualDirection}</p></details>}
              {item.type === "story_post" && <p>Vertical Story draft · review and download for manual Story publishing. {displayAsset?.url && <a href={`/api/reels/media?assetId=${encodeURIComponent(displayAsset.id)}&download=1`} download="story-creative.png">Download Story creative</a>}</p>}
              {needsVideo && <p>Finish and select this video before scheduling it.</p>}
              <p><a href={`/studio/presenters?campaignId=${campaign.id}&contentItemId=${item.id}`}>Make a presenter video for this post</a></p>
              {item.type !== "story_post" && <CampaignReelButton campaignId={campaign.id} contentItemId={item.id} />}
              <CampaignVideoTools campaignId={campaign.id} contentItemId={item.id} sourceAssetId={originalImage?.id} pendingJobId={pendingVideo?.id} />

              <div className="approval">
                {item.type === "story_post" && <p role="note"><strong>Manual Story upload only — scheduling is unavailable for this format.</strong></p>}
                <ApproveContentButton
                  contentItemId={item.id}
                  headline={item.headline || "Creative"}
                  caption={item.caption}
                  initialStatus={item.status}
                />
                {!needsVideo && item.type !== "story_post" && <SchedulePostButton
                  isVideo={Boolean(item.mediaUrl?.includes("/api/video/media/"))}
                  contentItemId={item.id}
                  initialStatus={item.status}
                  initialScheduledFor={item.scheduledFor?.toISOString() || null}
                />}
                <EditContentButton
                  contentItemId={item.id}
                  campaignId={campaign.id}
                  headline={item.headline || "Creative"}
                  caption={item.caption}
                  imageUrl={originalImage?.url || undefined}
                  textPosition={textPosition}
                />
                <RegenerateCaptionButton contentItemId={item.id} />

            {brandedCreative?.id ? (
              <a
                href={`/api/media/${brandedCreative.id}/publish`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  padding: "8px 12px",
                  border: "1px solid #ccc",
                  borderRadius: "6px",
                  textDecoration: "none",
                  color: "inherit",
                  background: "white",
                }}
              >
                Preview Published Image
              </a>
            ) : null}

              </div>
            </article>
          );
        })}
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          gap: 16,
          margin: "32px 0",
          flexWrap: "wrap",
        }}
      >
        {page > 1 && (
          <a className="button" href={`?page=${page - 1}`}>
            ← Previous 7
          </a>
        )}

        <strong>
          Showing {(page - 1) * pageSize + 1}–
          {Math.min(page * pageSize, dailyItems.length)} of{" "}
          {dailyItems.length}
        </strong>

        {page * pageSize < dailyItems.length && (
          <a className="button" href={`?page=${page + 1}`}>
            Next 7 →
          </a>
        )}
      </div>
      <p>
        <a href="/dashboard">← This Week</a>
        {" · "}
        <a href="/extras">Create extra</a>
        {" · "}
        <a href="/campaigns">All campaigns</a>
        {" · "}
        <a href="/library">Library</a>
        {" · "}
        <a href="/brand">Brand Brain</a>
        {" · "}
        <a href="/scheduled">Scheduled &amp; delivery</a>
        {" · "}
        <a href="/contact">Contact</a>
      </p>
    </>
  );
}
