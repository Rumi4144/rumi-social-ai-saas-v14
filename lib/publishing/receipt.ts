import type { PublishResult } from "./providers";

// A provider accepting a request is not proof that it created a post. Keep
// unknown outcomes reserved for review instead of displaying a false success.
export function requireDeliveryReceipt(result: PublishResult): PublishResult {
  if (result.ok && !result.pending && (typeof result.externalId !== "string" || !result.externalId.trim())) {
    return { ok: false, needsReview: true, retryable: false, error: "The platform did not return a publishing receipt. Check the existing post before retrying to avoid a duplicate." };
  }
  return result;
}
