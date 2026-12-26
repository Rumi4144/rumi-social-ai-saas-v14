import { createHash } from "node:crypto";
type RecoveryJob = { organizationId: string; id: string; type: string; status: string; attempts: number; payload: unknown; result: unknown; error?: string | null };
const object = (value: unknown): Record<string, any> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
export const weeklyPhotoUnavailable = "WEEKLY_SOURCE_PHOTO_UNAVAILABLE";
export const weeklyPhotoAction = "The source photo is unavailable. Choose or upload a matching picture to finish this post.";
export function unavailableSourcePhoto(error: unknown) {
  const message = error && typeof error === "object" && "message" in error ? error.message : error;
  return message === weeklyPhotoUnavailable || (typeof message === "string" && /^SOURCE_IMAGE_FETCH_FAILED_(401|403|404|410)$/.test(message));
}
export function providerImageJobId(organizationId: string, imageJobId: string) { return `image-provider-${createHash("sha256").update(JSON.stringify([organizationId, `worker:${imageJobId}`])).digest("hex").slice(0, 40)}`; }
/** A retry may reuse purchased results or re-fetch an original website photo.
 * Unknown/failed provider submissions are never turned into new purchases. */
export function weeklyRetryReason(job: RecoveryJob, providerTask?: { organizationId: string; status: string; result: unknown } | null) {
  if (job.status !== "failed") return "Only a failed preparation step can be retried here.";
  if (job.type === "GENERATE_IMAGE" && typeof object(job.payload).sourceImageUrl === "string" && unavailableSourcePhoto(job.error)) return weeklyPhotoAction;
  if (job.attempts >= 3) return "This step has reached its retry limit. Review the source or request a corrected design.";
  if (job.type === "CREATE_EVERYTHING") return object(job.result).generatedPack ? null : "There is no saved copy response to resume. Review this failure before starting any new model request.";
  if (job.type !== "GENERATE_IMAGE") return "This is not a weekly preparation step.";
  if (typeof object(job.payload).sourceImageUrl === "string" && object(job.payload).sourceImageUrl) return null;
  const saved = object(providerTask?.result);
  if (providerTask?.organizationId === job.organizationId && providerTask.status === "succeeded" && (saved.base64 || saved.url)) return null;
  return "The image provider has not confirmed a reusable result. No second image will be purchased by retrying.";
}

/** Only an explicit admin action may resubmit a schema or word-count rejection.
 * Cron and ambiguous provider errors retain the saved-result-only policy. */
export function adminWeeklyRetryReason(job: RecoveryJob, provider?: Parameters<typeof weeklyRetryReason>[1]) {
  // Explicit admin action only, after rotating an expired key. A 401 rejected
  // this request before generation. Never replay a timeout or unknown error.
  if (job.status === "failed" && job.type === "CREATE_EVERYTHING" &&
      job.attempts >= 1 && job.attempts < 3 && object(job.payload).weeklyPackId &&
      !object(job.result).generatedPack &&
      job.error === "401 Your API key has expired. Create a new API key to continue.") return null;
  if (job.status === "failed" && job.type === "CREATE_EVERYTHING" && job.attempts === 1 &&
      object(job.payload).weeklyPackId && !object(job.result).generatedPack &&
      job.error === "400 Invalid schema for response_format 'seven_day_campaign': schema must be a JSON Schema of 'type: \"object\"', got 'type: \"string\"'.") return null;
  if (job.status === "failed" && job.type === "CREATE_EVERYTHING" && job.attempts === 2 &&
      object(job.payload).weeklyPackId && !object(job.result).generatedPack && job.error) {
    try {
      const issues = JSON.parse(job.error);
      if (Array.isArray(issues) && issues.length === 1 && issues[0]?.code === "custom" &&
          Array.isArray(issues[0].path) && issues[0].path.length === 3 && issues[0].path[0] === "days" &&
          Number.isInteger(issues[0].path[1]) && issues[0].path[1] >= 0 && issues[0].path[1] < 7 &&
          ["headline", "subheadline", "badgeText"].includes(issues[0].path[2]) && issues[0].message === "Invalid input") return null;
    } catch { /* Other errors require review. */ }
  }
  return weeklyRetryReason(job, provider);
}
