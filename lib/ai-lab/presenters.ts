import { prisma } from "@/lib/prisma";
import { assertCustomPresenterAccess, assertPresenterAccess, PresenterAccessError, resolvePresenterSelection } from "@/lib/presenter/catalog";
import { identifyCatalogImage } from "@/lib/presenter/images";
import { fetchPublicBytes } from "@/lib/reels/public-fetch";
import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { uploadPresenterImage } from "@/lib/ai-lab/presenter-media";

type Database = Pick<Prisma.TransactionClient, "subscription" | "job" | "mediaAsset">;
type ImageAsset = { id: string; url: string | null; metadata: unknown };
type Reference = { image?: string; presenterId?: string; presenterIds?: string[]; customPresenter?: boolean };
const metadata = (asset: ImageAsset) => asset.metadata as { source?: string; presenterId?: string; presenterIds?: string[]; customPresenter?: boolean } | null;
async function access(organizationId: string, db: Database) {
  const subscription = await db.subscription.findUnique({ where: { organizationId }, select: { plan: true, status: true } });
  return { organizationId, plan: subscription?.plan, status: subscription?.status };
}
async function catalogReference(organizationId: string, presenterId: string, db: Database): Promise<Reference> {
  const selected = await resolvePresenterSelection({ ...await access(organizationId, db), presenterId });
  if (!selected.characterImage) throw new Error("Presenter image is unavailable.");
  // Refresh short-lived provider inputs daily and share each content-addressed
  // URL across quote/submit without exposing it to clients.
  const id = `lab-presenter-${createHash("sha256").update(JSON.stringify([organizationId, presenterId, selected.characterImage, new Date().toISOString().slice(0, 10)])).digest("hex").slice(0, 40)}`;
  const existing = await db.mediaAsset.findFirst({ where: { id, organizationId, kind: "ai_lab_input", status: "ready", createdAt: { gt: new Date(Date.now() - 6 * 86400000) } } });
  if (existing?.url) return { image: existing.url, presenterId, presenterIds: [presenterId] };
  const url = await uploadPresenterImage(selected.characterImage);
  const saved = await db.mediaAsset.upsert({ where: { id }, update: {}, create: { id, organizationId, kind: "ai_lab_input", provider: "wavespeed", status: "ready", url, metadata: { kind: "image", source: "presenter_catalog", presenterId, filename: "Catalog presenter" } } });
  return { image: saved.url || url, presenterId, presenterIds: [presenterId] };
}
export async function assertLabPresenterAccess(organizationId: string, presenterId: string | undefined, db: Database = prisma) {
  if (presenterId) assertPresenterAccess(await access(organizationId, db), presenterId);
}
export async function assertLabCustomPresenterAccess(organizationId: string, db: Database = prisma) {
  assertCustomPresenterAccess(await access(organizationId, db));
}
export async function identifyLabPresenterUpload(organizationId: string, bytes: Buffer): Promise<string | undefined> {
  const id = await identifyCatalogImage(bytes);
  if (id === "contact-sheet") throw new PresenterAccessError("Choose one presenter from the gallery.", 400);
  await assertLabPresenterAccess(organizationId, id);
  return id;
}
/** Resolve new selections only. Existing paid tasks keep their saved provider task. */
export async function resolveLabPresenterReference(organizationId: string, asset: ImageAsset | undefined, presenterId?: string, db: Database = prisma, role: "presenter" | "product" = "presenter", depth = 0): Promise<Reference> {
  const meta = asset && metadata(asset);
  if (asset && meta?.source === "generated_holding") {
    let sourceId = meta.presenterId;
    let customPresenter = meta.customPresenter;
    const sourceIds = new Set(meta.presenterIds || []);
    // Recover provenance for photos made before metadata included the catalog ID.
    if (!sourceId && depth === 0) {
      const job = await db.job.findFirst({ where: { id: asset.id, organizationId, type: "AI_LAB", status: "succeeded" }, select: { payload: true } });
      const payload = job?.payload as { model?: string; presenterId?: string; presenterIds?: string[]; imageAssetId?: string; customPresenter?: boolean } | undefined;
      if (payload?.model === "holding") {
        sourceId = payload.presenterId;
        customPresenter = payload.customPresenter;
        for (const id of payload.presenterIds || []) sourceIds.add(id);
        if (!sourceId && payload.imageAssetId && payload.imageAssetId !== asset.id) {
          const original = await db.mediaAsset.findFirst({ where: { id: payload.imageAssetId, organizationId, kind: "ai_lab_input", status: "ready" } });
          if (original && metadata(original)?.source !== "generated_holding") {
            const selected = await resolveLabPresenterReference(organizationId, original, undefined, db, role, depth + 1);
            sourceId = selected.presenterId;
            customPresenter = selected.customPresenter;
            for (const id of selected.presenterIds || []) sourceIds.add(id);
          }
        }
      }
    }
    if (presenterId && sourceId !== presenterId) throw new PresenterAccessError("This prepared photo belongs to another presenter. Get a fresh estimate.", 409, "PRESENTER_CHANGED");
    if (sourceId) sourceIds.add(sourceId);
    for (const id of sourceIds) await assertLabPresenterAccess(organizationId, id, db);
    customPresenter = customPresenter === true || !sourceId;
    if (role === "presenter" && customPresenter) await assertLabCustomPresenterAccess(organizationId, db);
    return { image: asset.url || undefined, presenterId: sourceId, presenterIds: [...sourceIds], ...(role === "presenter" && customPresenter ? {customPresenter: true} : {}) };
  }
  if (!asset) {
    if (!presenterId) return {};
    return catalogReference(organizationId, presenterId, db);
  }
  if (!asset.url) return {};
  // New uploads are identified before becoming ready, but recheck older inputs
  // at each new request rather than trusting names or browser-provided flags.
  let sourceId = meta?.presenterId;
  if (!sourceId) {
    const photo = await fetchPublicBytes(asset.url, 10_000_000);
    if (!/^image\/(png|jpeg|webp)(?:;|$)/.test(photo.contentType)) throw new PresenterAccessError("Upload a PNG, JPEG or WebP presenter photo.", 400);
    sourceId = await identifyCatalogImage(photo.bytes);
  }
  if (sourceId === "contact-sheet") throw new PresenterAccessError("Choose one presenter from the gallery.", 400);
  if (presenterId && presenterId !== sourceId) throw new PresenterAccessError("Choose a gallery presenter or upload your own photo, not both.", 400, "PRESENTER_AMBIGUOUS");
  if (sourceId) {
    return catalogReference(organizationId, sourceId, db);
  }
  if (role === "presenter") await assertLabCustomPresenterAccess(organizationId, db);
  return { image: asset.url, ...(role === "presenter" ? {customPresenter: true} : {}) };
}
