import { isFlare } from "@/lib/ai-lab/photos";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";
import { apiError } from "@/lib/http/errors";
import { assertTrialGenerationAccess, TrialAccessError } from "@/lib/billing/trial";
import { PresenterAccessError } from "@/lib/presenter/catalog";
import { assertLabCustomPresenterAccess, assertLabPresenterAccess, resolveLabPresenterReference } from "@/lib/ai-lab/presenters";
import { LabPriceLimitError, labCanRun, labAccentAvailable, labConfigured, labCost, labDailyLimit, labModels, type LabInput } from "@/lib/ai-lab/catalog";
import { labJobId, labRefresh, labSummary, type LabPayload } from "@/lib/ai-lab/jobs";
import { labQuote, labSubmit, LabProviderError, type LabTask } from "@/lib/ai-lab/providers";

export const maxDuration = 180;
const inputSchema = z.object({ model: z.enum(["flux", "flare-medium", "flare-high", "infinitetalk", "kling", "speech", "holding", "veo"]), prompt: z.string().trim().min(10).max(2000), businessName: z.string().trim().max(160).optional(), industry: z.string().trim().max(160).optional(), servicesOrProducts: z.string().trim().max(2000).optional(), brandVoice: z.string().trim().max(600).optional(), veoMode: z.enum(["presenter", "scene"]).optional(), imageAssetId: z.string().max(150).optional(), audioAssetId: z.string().max(150).optional(), productAssetId: z.string().max(150).optional(), productLayout: z.literal("beside").optional(), holdingPose: z.enum(["guitar", "guitar-standing-strum", "reference"]).optional(), productReviewed: z.boolean().optional(), voiceId: z.enum(["Calm_Woman", "Friendly_Person", "Patient_Man", "Casual_Guy", "Wise_Woman", "Elegant_Man", "Deep_Voice_Man"]).optional(), accentSpeaker: z.string().min(1).max(150).optional(), voiceAccent: z.enum(["original", "american", "british", "australian", "indian", "southern", "french", "persian", "spanish", "italian"]).optional(), voiceEmotion: z.enum(["neutral", "happy"]).optional(), voiceSpeed: z.number().min(0.85).max(1.15).optional(), campaignId: z.string().min(1).max(150).optional(), contentItemId: z.string().min(1).max(150).optional() }).strict().refine(input => !isFlare(input.model) || !(input.campaignId || input.contentItemId || input.imageAssetId || input.productAssetId || input.audioAssetId), "Flare comparison samples use text instructions and stay separate from campaign posts.").refine(input => !input.veoMode || input.model === "veo", "Scene mode is available for Veo only.").refine(input => input.model !== "veo" || (Boolean(input.productAssetId) && !input.audioAssetId && !input.productLayout && (input.veoMode !== "scene" || !input.imageAssetId)), "Veo needs an original product photo for a scene, or separate original presenter and product photos for a presenter video.").refine(input => input.veoMode !== "scene" || (!input.campaignId && !input.contentItemId), "Veo scene comparisons stay separate from campaign posts.").refine(input => !input.productLayout || (["infinitetalk", "kling"].includes(input.model) && Boolean(input.productAssetId)), "Choose a product photo for the presenter layout.").refine(input => input.model !== "speech" || (input.prompt.length <= 600 && Boolean(input.voiceId)), "Choose a voice and a script up to 600 characters.").refine(input => input.model !== "speech" || !input.voiceId || labAccentAvailable(input.voiceId,input.voiceAccent ?? "original",input.accentSpeaker), "Choose an accent available for this voice.").refine(input => Boolean(input.campaignId) === Boolean(input.contentItemId), "Choose both a campaign and post.");
const presenterIdSchema = z.string().max(40).regex(/^[a-z]+$/).optional();
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("quote"), organizationId: z.string(), presenterId: presenterIdSchema, input: inputSchema }),
  z.object({ action: z.literal("generate"), organizationId: z.string(), presenterId: presenterIdSchema, quoteId: z.string().max(150), requestId: z.string().uuid(), acknowledge: z.literal(true) }),
  z.object({ action: z.literal("refresh"), organizationId: z.string(), jobId: z.string().max(150) }),
]);
class LabInputError extends Error {}
async function inputMedia(org: string, input: LabInput, presenterId?: string) {
  if (presenterId && !["infinitetalk", "kling", "holding", "veo"].includes(input.model)) throw new PresenterAccessError("This model does not use a gallery presenter.", 400);
  if (presenterId && input.model === "veo" && input.veoMode === "scene") throw new PresenterAccessError("Product scenes do not use a presenter.", 400);
  if (input.campaignId && input.contentItemId) {
    const post = await prisma.contentItem.findFirst({ where: { id: input.contentItemId, campaignId: input.campaignId, campaign: { brand: { organizationId: org } } }, select: { id: true } });
    if (!post) throw new LabInputError("Campaign post not found in this workspace.");
  }
  if (!["infinitetalk", "kling", "holding", "veo"].includes(input.model) && !(input.model === "flux" && input.productAssetId)) return undefined;
  const assets = await prisma.mediaAsset.findMany({ where: { organizationId: org, id: { in: [input.imageAssetId || "", (input.model === "holding" || input.model === "veo" || input.model === "flux") ? input.productAssetId || "" : input.audioAssetId || "", input.productLayout === "beside" ? input.productAssetId || "" : ""] }, kind: "ai_lab_input", status: "ready", createdAt: { gt: new Date(Date.now() - 6 * 86400000) } } });
  const image = assets.find(a => a.id === input.imageAssetId && (a.metadata as {kind?:string})?.kind === "image");
  const consumesPresenter = ["infinitetalk", "kling", "holding"].includes(input.model) || (input.model === "veo" && input.veoMode !== "scene");
  if (consumesPresenter && input.imageAssetId !== undefined && !image?.url) throw new LabInputError("The selected presenter photo is unavailable or expired. Select it again before getting a new estimate.");
  const resolve = (asset: typeof image, selected?: string, role: "presenter" | "product" = "presenter") => resolveLabPresenterReference(org, asset, selected, prisma, role);
  let source: Awaited<ReturnType<typeof resolve>> | undefined;
  const withIdentity = (media: {image:string;audio?:string;product?:string}, product?: Awaited<ReturnType<typeof resolve>>) => ({ ...media, ...(source?.presenterId ? {presenterId: source.presenterId} : {}), ...(source?.customPresenter ? {customPresenter:true} : {}), presenterIds: [...new Set([source?.presenterId, product?.presenterId, ...(source?.presenterIds || []), ...(product?.presenterIds || [])].filter((id): id is string => Boolean(id)))] });
  if (input.model === "flux" && input.productAssetId) {
    const product = assets.find(a => a.id === input.productAssetId && (a.metadata as {kind?:string})?.kind === "image");
    if (!product?.url) throw new LabInputError("Choose a current product photo from this workspace.");
    const reference = await resolve(product, undefined, "product");
    return withIdentity({ image: reference.image!, product: reference.image! }, reference);
  }
  if (input.model === "veo" && input.veoMode === "scene") {
    const product = assets.find(a => a.id === input.productAssetId && (a.metadata as {kind?:string})?.kind === "image");
    if (!product?.url || (product.metadata as {source?:string})?.source === "generated_holding") throw new LabInputError("Choose a current original product photo from this workspace.");
    const reference = await resolve(product, undefined, "product");
    return withIdentity({ image: reference.image!, product: reference.image! }, reference);
  }
  if (input.model === "holding" || input.model === "veo") {
    const product = assets.find(a => a.id === input.productAssetId && (a.metadata as {kind?:string})?.kind === "image");
    if ((!image?.url && !presenterId) || !product?.url || image?.id === product.id) throw new LabInputError("Choose two current image references from this workspace.");
    if (input.model === "veo" && [image, product].some(asset => (asset?.metadata as {source?:string})?.source === "generated_holding")) throw new LabInputError("Veo requires original presenter and product photos, not a prepared holding image.");
    source = await resolve(image, presenterId);
    if (!source.image) throw new LabInputError("Choose a current presenter photo from this workspace.");
    const reference = await resolve(product, undefined, "product");
    return withIdentity({ image: source.image, product: reference.image! }, reference);
  }
  let layoutReference: Awaited<ReturnType<typeof resolve>> | undefined;
  if (input.productLayout === "beside") {
    const product = assets.find(a => a.id === input.productAssetId && (a.metadata as {kind?:string})?.kind === "image");
    if (!product?.url || product.id === image?.id || (image?.metadata as {source?:string})?.source === "generated_holding") throw new LabInputError("Choose an original presenter and a current product photo for the separate layout.");
    layoutReference = await resolve(product, undefined, "product");
  }
  if ((image?.metadata as {source?:string})?.source === "generated_holding" && input.productReviewed !== true) throw new LabInputError("Review the prepared product photo before creating a video.");
  const audio = assets.find(a => a.id === input.audioAssetId && (a.metadata as {kind?:string})?.kind === "audio");
  if ((!image?.url && !presenterId) || !audio?.url) throw new LabInputError("Choose a current presenter photo and voice recording from this workspace.");
  source = await resolve(image, presenterId);
  if (!source.image) throw new LabInputError("Choose a current presenter photo from this workspace.");
  return withIdentity({ image: source.image, audio: audio.url }, layoutReference);
}
export async function GET() {
  try {
    const ctx = await tenantContext();
    if (!labCanRun(ctx.role, ctx.isSuperAdmin)) throw new Error("FORBIDDEN");
    const jobs = await prisma.job.findMany({ where: { organizationId: ctx.organizationId, type: "AI_LAB" }, orderBy: { createdAt: "desc" }, take: 30 });
    const inputs = await prisma.mediaAsset.findMany({ where: { organizationId: ctx.organizationId, kind: "ai_lab_input", status: "ready", createdAt: { gt: new Date(Date.now() - 6 * 86400000) } }, orderBy: { createdAt: "desc" }, take: 40 });
    const availableInputs = [];
    for (const asset of inputs) {
      try { const meta=asset.metadata as {presenterId?:string;presenterIds?:string[]}; for(const id of new Set([meta?.presenterId,...(meta?.presenterIds||[])]))await assertLabPresenterAccess(ctx.organizationId,id); availableInputs.push(asset); }
      catch (error) { if (!(error instanceof PresenterAccessError)) throw error; }
    }
    return NextResponse.json({ inputs: availableInputs.filter(asset => (asset.metadata as {kind?:string})?.kind === "image").map(asset => ({id:asset.id, presenterId:(asset.metadata as {presenterId?:string})?.presenterId, name:(asset.metadata as {filename?:string})?.filename || ((asset.metadata as {source?:string})?.source === "generated_holding" ? "Prepared product presenter" : "Saved presenter or product photo"), needsReview:(asset.metadata as {source?:string})?.source === "generated_holding" })), organizationId: ctx.organizationId, dailyLimitUsd: labDailyLimit(), models: Object.entries(labModels).map(([id, model]) => ({ id, ...model, configured: labConfigured(id as LabInput["model"]) })), jobs: jobs.map(labSummary) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error, "Could not open the test lab."); }
}
export async function POST(req: Request) {
  try {
    const ctx = await tenantContext();
    if (!labCanRun(ctx.role, ctx.isSuperAdmin)) throw new Error("FORBIDDEN");
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path.join(".");
      const error = field === "input.model" ? "This model is not supported by the current deployment. Refresh the page and choose an available model."
        : field === "input.prompt" ? "Add sample instructions between 10 and 2,000 characters before getting an estimate."
        : field === "input" && issue.code === "custom" ? issue.message
        : "Some sample settings are missing or invalid. Check your model, instructions and reference photos. No sample was started.";
      return NextResponse.json({ error }, { status: 400 });
    }
    const p = parsed.data;
    if (p.organizationId !== ctx.organizationId) return NextResponse.json({ error: "Your workspace changed. Reload the test lab." }, { status: 409 });
    if (p.action === "refresh") {
      const job = await prisma.job.findFirst({ where: { id: p.jobId, organizationId: ctx.organizationId, type: "AI_LAB" } });
      if (!job) return NextResponse.json({ error: "Sample not found." }, { status: 404 });
      return NextResponse.json({ job: labSummary(await labRefresh(job)) });
    }
    if (p.action === "quote") {
      await assertTrialGenerationAccess(ctx.organizationId);
      if (!labConfigured(p.input.model)) return NextResponse.json({ error: "This provider needs platform setup before you can test it. Contact support if you need help." }, { status: 503 });
      let estimateUsd: number;
      let media: Awaited<ReturnType<typeof inputMedia>>;
      try { media = await inputMedia(ctx.organizationId, p.input, p.presenterId); estimateUsd = labCost(await labQuote(p.input, media)); }
      catch (error) {
        if(error instanceof PresenterAccessError)throw error;
        if(error instanceof LabPriceLimitError)return NextResponse.json({error:error.message,code:"LAB_PRICE_LIMIT",estimateUsd:error.estimateUsd},{status:422});
        if(error instanceof LabInputError)return NextResponse.json({error:error.message+" Upload or select the references again. No sample was started.",code:"LAB_INPUT_UNAVAILABLE"},{status:422});
        return NextResponse.json({ error: "The provider could not price this sample. Check its account balance and that the uploaded image and audio are supported. No sample was started.",code:"LAB_PRICE_UNAVAILABLE" }, { status: 422 });
      }
      const quote = await prisma.job.create({ data: { organizationId: ctx.organizationId, type: "AI_LAB_QUOTE", status: "quoted", payload: { ...p.input, estimateUsd, ...(media?.presenterId ? {presenterId:media.presenterId} : {}), ...(media?.presenterIds?.length ? {presenterIds:media.presenterIds} : {}), ...(media?.customPresenter ? {customPresenter:true} : {}) } } });
      return NextResponse.json({ quoteId: quote.id, estimateUsd, expiresAt: new Date(quote.createdAt.getTime() + 120000).toISOString() });
    }
    const id = labJobId(ctx.organizationId, p.requestId);
    const existing = await prisma.job.findFirst({ where: { id, organizationId: ctx.organizationId, type: "AI_LAB" } });
    if (existing) return NextResponse.json({ job: labSummary(existing) });
    await assertTrialGenerationAccess(ctx.organizationId);
    const quote = await prisma.job.findFirst({ where: { id: p.quoteId, organizationId: ctx.organizationId, type: "AI_LAB_QUOTE", status: "quoted", createdAt: { gt: new Date(Date.now() - 120000) } } });
    if (!quote) return NextResponse.json({ error: "This estimate has expired or was already used. Get a fresh estimate." }, { status: 409 });
    const quoted = quote.payload as unknown as LabPayload;
    if (p.presenterId !== undefined && p.presenterId !== quoted.presenterId) return NextResponse.json({error:"Your presenter changed. Get a fresh estimate."},{status:409});
    if (!labConfigured(quoted.model)) return NextResponse.json({ error: "Provider setup is incomplete." }, { status: 503 });
    const media = await inputMedia(ctx.organizationId, quoted, quoted.presenterId);
    const payload: LabPayload = { ...quoted, ...(media?.presenterId ? {presenterId:media.presenterId} : {}), ...(media?.presenterIds?.length ? {presenterIds:media.presenterIds} : {}), ...(media?.customPresenter ? {customPresenter:true} : {}) };
    let job;
    try {
      job = await prisma.$transaction(async tx => {
        await assertTrialGenerationAccess(ctx.organizationId,tx);
        for (const presenterId of payload.presenterIds || (payload.presenterId ? [payload.presenterId] : [])) await assertLabPresenterAccess(ctx.organizationId, presenterId, tx);
        if (payload.customPresenter) await assertLabCustomPresenterAccess(ctx.organizationId, tx);
        const today = new Date(); today.setUTCHours(0,0,0,0);
        const daily = await tx.job.findMany({ where: { organizationId: ctx.organizationId, type: "AI_LAB", createdAt: { gte: today } } });
        const reserved = daily.reduce((sum, item) => sum + (item.payload as unknown as LabPayload).estimateUsd, 0);
        if (daily.length >= 20 || reserved + payload.estimateUsd > labDailyLimit()) throw new Error("LAB_BUDGET");
        const active = await tx.job.findFirst({ where: { organizationId: ctx.organizationId, type: "AI_LAB", status: { in: ["starting", "running", "saving", "uncertain"] } } });
        if (active) throw new Error("LAB_ACTIVE");
        const used = await tx.job.updateMany({ where: { id: quote.id, organizationId: ctx.organizationId, status: "quoted" }, data: { status: "used" } });
        if (!used.count) throw new Error("LAB_DUPLICATE");
        return tx.job.create({ data: { id, organizationId: ctx.organizationId, type: "AI_LAB", status: "starting", progress: 5, payload: { ...payload } } });
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error instanceof PresenterAccessError || error instanceof TrialAccessError) throw error;
      const duplicate = await prisma.job.findFirst({ where: { id, organizationId: ctx.organizationId, type: "AI_LAB" } });
      if (duplicate) return NextResponse.json({ job: labSummary(duplicate) });
      const code = error instanceof Error ? error.message : "";
      return NextResponse.json({ error: code === "LAB_BUDGET" ? "Today's test allowance is used. No sample was started. Allowance resets at midnight UTC." : code === "LAB_ACTIVE" ? "Check the existing sample before starting another. No new sample was started." : "Another request changed the lab. Reload before continuing; no new sample was started." }, { status: 409 });
    }
    let task: LabTask | undefined;
    try {
      task = await labSubmit(payload, media);
      job = await prisma.job.update({ where: { id }, data: { status: "running", progress: 10, payload: { ...payload, ...task } } });
    } catch (error) {
      // Retry only the database write when submission was confirmed, never the paid call.
      if (task) {
        job = await prisma.job.update({ where: { id }, data: { status: "running", progress: 10, payload: { ...payload, ...task }, error: "The sample was submitted. Checking its status may take a little longer." } });
        return NextResponse.json({ job: labSummary(job) });
      }
      const definitive = error instanceof LabProviderError && error.definitive;
      job = await prisma.job.update({ where: { id }, data: { status: definitive ? "failed" : "uncertain", error: definitive ? "The provider rejected this request. Check the account before starting another sample." : "Submission could not be confirmed. Automatic resubmission is blocked to avoid a duplicate charge. Contact support to reconcile this request with the provider." } });
    }
    return NextResponse.json({ job: labSummary(job) });
  } catch (error) { return apiError(error, "Could not complete this test-lab request."); }
}
