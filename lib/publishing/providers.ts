import { socialCaption } from "@/lib/extras/zoe";
import { publishTikTokVideo } from "./tiktok";
import { publishX } from "./x";
import { publishGoogleBusiness } from "./google-business";
import { publishYouTubeCampaign } from "./youtube-campaign";
import { decryptSecret } from "@/lib/security/crypto";
import { campaignVideoId, publishFacebookVideo } from "./facebook-video";
import {publishInstagramVideo} from "./instagram-video";
import { publishInstagram } from "./instagram";
import { facebookImageUrl } from "./facebook-image";

export type PublishResult = {
  ok: boolean;
  pending?: boolean;
  needsReview?: boolean;
  externalId?: string;
  code?: number;
  error?: string;
  retryable?: boolean;
};

async function facebookJson(url: string, init?: RequestInit) {
  const response = await fetch(url, { ...init, cache: "no-store" });
  let result: any = null;
  try { result = await response.json(); } catch { result = null; }
  return { response, result };
}

// A gateway timeout or server error can arrive after Meta has accepted the write.
function facebookFeedNeedsReview(response: Response, externalId?: string): PublishResult | undefined {
  if (response.status !== 408 && response.status < 500) return;
  return {
    ok: false,
    needsReview: true,
    retryable: false,
    externalId,
    code: response.status,
    error: "Facebook publishing could not be confirmed. Check your Page before retrying to avoid a duplicate.",
  };
}

export async function publishToProvider(input: {
  platform: string;
  token: string;
  externalAccountId: string;
  caption: string;
  mediaUrl?: string | null;
  organizationId?: string;
  contentItemId?: string;
  publishJobId?: string;
}): Promise<PublishResult> {
  if (input.contentItemId?.endsWith("-zoe-post")) input = { ...input, caption: socialCaption(input.platform,input.caption) };
  if (input.platform.toLowerCase() === "x") return publishX(input);
  if(input.platform.toLowerCase()==="tiktok"){const assetId=campaignVideoId(input.mediaUrl);return assetId?publishTikTokVideo({...input,assetId}):{ok:false,retryable:false,error:"Select a finished MP4 reel for TikTok."};}
  if (input.platform.toLowerCase() === "google_business") return publishGoogleBusiness(input);
  if (input.platform.toLowerCase() === "youtube") {
    const assetId = campaignVideoId(input.mediaUrl);
    if (!assetId) return { ok: false, retryable: false, error: "Select a campaign video before publishing to YouTube." };
    return publishYouTubeCampaign({ ...input, assetId });
  }
  if (!input.token) return { ok: false, error: "MISSING_TOKEN" };

  let decrypted: string;
  try { decrypted = decryptSecret(input.token); }
  catch { return { ok: false, error: "TOKEN_DECRYPT_FAILED" }; }

  if (input.platform.toLowerCase() === "instagram") {
    const assetId=campaignVideoId(input.mediaUrl);if(assetId)return publishInstagramVideo({...input,accessToken:decrypted,accountId:input.externalAccountId,assetId});
    return publishInstagram({ accessToken: decrypted, accountId: input.externalAccountId, caption: input.caption, mediaUrl: input.mediaUrl });
  }

  if (input.platform.toLowerCase() !== "facebook") {
    return { ok: false, error: `${input.platform.toUpperCase()}_PROVIDER_NOT_CONFIGURED` };
  }

  let publicWriteAttempted = false;
  let confirmedPostId: string | undefined;
  try {
    const stored = JSON.parse(decrypted) as { pageAccessToken?: string; pageId?: string };
    const pageAccessToken = stored.pageAccessToken;
    const pageId = stored.pageId || input.externalAccountId;
    if (!pageAccessToken || !pageId) return { ok: false, error: "FACEBOOK_PAGE_CREDENTIALS_MISSING" };

    // Verify the Page token belongs to the Page we are about to publish to.
    const identity = await facebookJson(
      `https://graph.facebook.com/v23.0/me?fields=id,name&access_token=${encodeURIComponent(pageAccessToken)}`
    );
    if (!identity.response.ok || !identity.result?.id) {
      return { ok: false, code: identity.response.status, error: identity.result?.error?.message || "FACEBOOK_PAGE_IDENTITY_FAILED" };
    }
    if (String(identity.result.id) !== String(pageId)) {
      return { ok: false, error: `FACEBOOK_PAGE_ID_MISMATCH:${identity.result.id}:${pageId}` };
    }

    const videoId = campaignVideoId(input.mediaUrl);
    if (videoId) return publishFacebookVideo({ ...input, pageId, pageAccessToken, assetId: videoId });

    // Text-only posts are straightforward Page feed posts.
    if (!input.mediaUrl) {
      const body = new URLSearchParams({ message: input.caption || "", access_token: pageAccessToken });
      publicWriteAttempted = true;
      const { response, result } = await facebookJson(
        `https://graph.facebook.com/v23.0/${pageId}/feed`,
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }
      );
      if (!response.ok) {
        return facebookFeedNeedsReview(response, result?.id ? String(result.id) : undefined)
          ?? { ok: false, code: response.status, error: result?.error?.message || "FACEBOOK_FEED_PUBLISH_FAILED" };
      }
      if (!result?.id) return { ok: false, needsReview: true, retryable: false, error: "Facebook did not confirm a post reference. Check your Page before retrying." };
      return { ok: true, code: response.status, externalId: String(result.id) };
    }

    // Fetch the final raster creative from Rumi Social AI.
    let imageUrl: URL;
    try { imageUrl = facebookImageUrl(input.mediaUrl); }
    catch { return { ok: false, retryable: false, error: "Facebook requires a public HTTPS image URL." }; }
    const mediaResponse = await fetch(imageUrl, { cache: "no-store" });
    if (!mediaResponse.ok) return { ok: false, code: mediaResponse.status, error: `FACEBOOK_MEDIA_FETCH_FAILED_${mediaResponse.status}` };
    const mediaBytes = await mediaResponse.arrayBuffer();
    if (mediaBytes.byteLength >= 10 * 1024 * 1024) return { ok: false, error: "FACEBOOK_IMAGE_TOO_LARGE" };
    const mediaType = mediaResponse.headers.get("content-type") || "image/jpeg";

    // Stage media as unpublished, so the staging upload itself does not create a Page photo story.
    const form = new FormData();
    form.append("source", new Blob([mediaBytes], { type: mediaType }), mediaType.includes("png") ? "creative.png" : "creative.jpg");
    form.append("published", "false");
    form.append("access_token", pageAccessToken);

    const upload = await facebookJson(
      `https://graph.facebook.com/v23.0/${pageId}/photos`,
      { method: "POST", body: form }
    );
    const photoId = upload.result?.id ? String(upload.result.id) : "";
    if (!upload.response.ok || !photoId) {
      return { ok: false, code: upload.response.status, error: upload.result?.error?.message || "FACEBOOK_PHOTO_STAGE_FAILED" };
    }

    // Attach the staged media to a Page feed story using Meta's indexed attached_media form field.
    const feedBody = new URLSearchParams();
    feedBody.set("message", input.caption || "");
    feedBody.set("attached_media[0]", JSON.stringify({ media_fbid: photoId }));
    feedBody.set("access_token", pageAccessToken);

    publicWriteAttempted = true;
    const feed = await facebookJson(
      `https://graph.facebook.com/v23.0/${pageId}/feed`,
      { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: feedBody }
    );
    const postId = feed.result?.id ? String(feed.result.id) : "";

    console.log(
      "FACEBOOK_V3_CREATED",
      JSON.stringify({ pageId, photoId, postId })
    );

    if (feed.response.ok && !postId) return { ok: false, needsReview: true, retryable: false, error: "Facebook did not confirm a post reference. Check your Page before retrying." };
    if (!feed.response.ok) {
      const uncertainDelivery = facebookFeedNeedsReview(feed.response, postId || undefined);
      if (uncertainDelivery) return uncertainDelivery;
      await facebookJson(`https://graph.facebook.com/v23.0/${photoId}?access_token=${encodeURIComponent(pageAccessToken)}`, { method: "DELETE" }).catch(() => null);
      return { ok: false, code: feed.response.status, error: feed.result?.error?.message || "FACEBOOK_FEED_ATTACH_FAILED" };
    }

    confirmedPostId = postId;

    // Verify the exact object Meta just returned instead of requiring the
    // Page /feed collection to reflect it immediately. The collection can lag.
    const verify = await facebookJson(
      `https://graph.facebook.com/v23.0/${postId}?fields=id,permalink_url,is_published,attachments&access_token=${encodeURIComponent(pageAccessToken)}`
    );

    const verifiedId = verify.result?.id ? String(verify.result.id) : "";
    const permalink = typeof verify.result?.permalink_url === "string"
      ? verify.result.permalink_url
      : "";
    const isPublished = verify.result?.is_published === true;
    const attachments = Array.isArray(verify.result?.attachments?.data)
      ? verify.result.attachments.data
      : [];
    const hasAttachment = attachments.length > 0;

    console.log(
      "FACEBOOK_V3_VERIFY",
      JSON.stringify({
        postId,
        verifiedId,
        isPublished,
        hasPermalink: Boolean(permalink),
        hasAttachment,
      })
    );

    if (
      !verify.response.ok ||
      verifiedId !== postId ||
      !isPublished ||
      !permalink ||
      !hasAttachment
    ) {
      // Keep Meta's accepted post and receipt. Verification can lag; deleting
      // and re-uploading here risks both lost posts and duplicate public writes.
      return {
        ok: false, needsReview: true, retryable: false, externalId: postId,
        code: verify.response.status || 409,
        error: "Facebook accepted this post, but its visibility could not be confirmed. Check the existing Page post before retrying.",
      };
    }

    return { ok: true, code: feed.response.status, externalId: postId };
  } catch (error) {
    console.error("Facebook provider failed", error);
    return publicWriteAttempted
      ? { ok: false, needsReview: true, retryable: false, externalId: confirmedPostId, error: "Facebook publishing could not be confirmed. Check your Page before retrying to avoid a duplicate." }
      : { ok: false, error: "Facebook could not prepare this post. Check the connection and media before retrying." };
  }
}
