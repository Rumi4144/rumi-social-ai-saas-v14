import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { studioPageContext } from "@/lib/studio/page-context";
import StudioRecovery from "@/components/StudioRecovery";
import styles from "./library.module.css";

export default async function Library({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; brand?: string; type?: string; page?: string }>;
}) {
  const { context: ctx, recovery } = await studioPageContext();
  if (recovery) return <StudioRecovery recovery={recovery} />;
  const params = await searchParams;
  const q = (params.q || "").trim().slice(0, 120);
  const type = params.type === "video" ? "video" : params.type === "image" ? "image" : "all";
  const page = Math.floor(Math.max(1, Math.min(1000, Number(params.page) || 1)));
  const brands = await prisma.brand.findMany({
    where: { organizationId: ctx.organizationId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const brand = brands.some((b) => b.id === params.brand) ? params.brand! : "";
  const campaigns = await prisma.campaign.findMany({
    where: { brand: { organizationId: ctx.organizationId }, ...(brand ? { brandId: brand } : {}) },
    select: { id: true, title: true, brand: { select: { name: true } } },
  });
  const ids = campaigns.map((c) => c.id);
  const matchingPosts = q
    ? await prisma.contentItem.findMany({
        where: {
          campaignId: { in: ids },
          OR: [
            { headline: { contains: q, mode: "insensitive" } },
            { caption: { contains: q, mode: "insensitive" } },
          ],
        },
        select: { id: true },
      })
    : [];
  const images = ["ai_image", "product_photo", "reel_scene_image", "social_creative"];
  const assets = await prisma.mediaAsset.findMany({
    where: {
      organizationId: ctx.organizationId,
      campaignId: { in: ids },
      status: "ready",
      url: { not: null },
      kind: { in: type === "video" ? ["campaign_video"] : type === "image" ? images : [...images, "campaign_video"] },
      ...(q
        ? {
            OR: [
              { prompt: { contains: q, mode: "insensitive" } },
              { contentItemId: { in: matchingPosts.map((p) => p.id) } },
              {
                campaignId: {
                  in: campaigns.filter((c) => c.title.toLowerCase().includes(q.toLowerCase())).map((c) => c.id),
                },
              },
            ],
          }
        : {}),
    },
    select: { id: true, campaignId: true, contentItemId: true, kind: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * 24,
    take: 25,
  });
  const posts = await prisma.contentItem.findMany({
    where: { campaignId: { in: ids }, id: { in: assets.flatMap((a) => (a.contentItemId ? [a.contentItemId] : [])) } },
    select: { id: true, headline: true },
  });
  const pageHref = (p: number) => `/library?${new URLSearchParams({ q, brand, type, page: String(p) })}`;
  const filtered = Boolean(q || brand || type !== "all");
  const admin = Boolean(ctx.isSuperAdmin);

  return (
    <div className={styles.page}>
      <div className="eyebrow">YOUR MEDIA</div>
      <h1>Saved photos and videos</h1>
      <p className={styles.intro}>
        {ctx.organization.name} · Browse finished media from This Week and Create extra. Download anytime, or reuse a
        photo when you make another post.
      </p>
      <p className={styles.links}>
        <Link href="/dashboard">This Week</Link>
        <Link href="/extras">Create extra</Link>
        <Link href="/scheduled">Scheduled &amp; delivery</Link>
        <Link href="/settings">Settings</Link>
      </p>

      <form method="get" className={styles.filters}>
        <label>
          Search photos, posts, or campaigns
          <input name="q" defaultValue={q} maxLength={120} placeholder="Try a topic, headline, or campaign name" />
        </label>
        <label>
          Brand
          <select name="brand" defaultValue={brand}>
            <option value="">All brands in this workspace</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Media type
          <select name="type" defaultValue={type}>
            <option value="all">Photos and videos</option>
            <option value="image">Photos</option>
            <option value="video">Videos</option>
          </select>
        </label>
        <div className={styles.filterActions}>
          <button type="submit">Search library</button>
          <Link href="/library">Clear filters</Link>
        </div>
      </form>

      {!assets.length && (
        <section className={styles.empty}>
          <h2>{filtered ? "No matching media" : "No saved media yet"}</h2>
          <p>
            {filtered
              ? "Nothing matches these filters in this workspace. Clear the search or try another brand or media type."
              : "Finished photos and videos appear here after you prepare This Week or create an extra. Approved posts stay available to download anytime."}
          </p>
          <p className={styles.emptyActions}>
            {filtered ? <Link href="/library">Clear filters</Link> : <Link href="/dashboard">Prepare This Week →</Link>}
            <Link href="/extras">Create extra</Link>
            <Link href="/brand">Brand Brain</Link>
            <Link href="/scheduled">Scheduled &amp; delivery</Link>
            <Link href="/contact">Contact</Link>
          </p>
        </section>
      )}

      <div className={styles.grid}>
        {assets.slice(0, 24).map((asset) => {
          const campaign = campaigns.find((c) => c.id === asset.campaignId)!;
          const video = asset.kind === "campaign_video";
          const src = video
            ? `/api/video/media/${encodeURIComponent(asset.id)}`
            : `/api/reels/media?assetId=${encodeURIComponent(asset.id)}&campaignId=${encodeURIComponent(campaign.id)}`;
          const title =
            posts.find((p) => p.id === asset.contentItemId)?.headline ||
            (video ? "Finished video" : asset.kind === "social_creative" ? "Branded creative" : "Saved photo");
          return (
            <article className={styles.card} key={asset.id}>
              <div className={styles.media}>
                <span className={styles.badge} data-kind={video ? "video" : "photo"}>
                  {video ? "Video" : "Photo"}
                </span>
                {video ? (
                  <video controls preload="none" playsInline src={src} />
                ) : (
                  <img loading="lazy" src={`${src}&thumbnail=1`} alt={title} />
                )}
              </div>
              <div className={styles.body}>
                <h2>{title}</h2>
                <p className={styles.meta}>
                  {campaign.brand.name} · {campaign.title}
                </p>
                <p className={styles.meta}>{asset.createdAt.toISOString().slice(0, 10)}</p>
                <p className={styles.actions}>
                  <a href={video ? src : `${src}&download=1`} target="_blank" rel="noreferrer">
                    {video ? "Open video" : "Download photo"}
                  </a>
                  <Link href="/extras">Create extra</Link>
                  {admin && <Link href={`/campaigns/${campaign.id}`}>Open campaign</Link>}
                  {admin && !video && asset.contentItemId && (
                    <Link href={`/studio/reels?campaignId=${campaign.id}&contentItemId=${asset.contentItemId}`}>
                      Make a reel
                    </Link>
                  )}
                </p>
              </div>
            </article>
          );
        })}
      </div>

      {(page > 1 || assets.length > 24) && (
        <nav className={styles.pages} aria-label="Library pages">
          {page > 1 && <Link href={pageHref(page - 1)}>← Previous</Link>}
          <span>Page {page}</span>
          {assets.length > 24 && <Link href={pageHref(page + 1)}>Next →</Link>}
        </nav>
      )}

      <footer className={styles.footer}>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/extras">Create extra</Link>
        {" · "}
        <Link href="/brand">Brand Brain</Link>
        {" · "}
        <Link href="/campaigns">Campaigns</Link>
        {" · "}
        <Link href="/scheduled">Scheduled &amp; delivery</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </footer>
    </div>
  );
}
