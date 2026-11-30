import { createHmac, timingSafeEqual } from "node:crypto";

const lifetimeMs = 60 * 60 * 1000;
const pathPattern = /^\/api\/media\/([a-zA-Z0-9_-]+)(\/publish)?$/;

export function creativeMediaId(pathname: string) {
  return pathPattern.exec(pathname)?.[1];
}

function sign(pathname: string, organizationId: string, expires: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("Image delivery is not configured.");
  return createHmac("sha256", secret)
    .update(JSON.stringify(["creative-media", pathname, organizationId, expires]))
    .digest("hex");
}

export function signCreativeMedia(url: URL, organizationId: string, expiresAt = Date.now() + lifetimeMs) {
  const expires = String(Math.min(Date.now() + lifetimeMs, expiresAt));
  url.searchParams.set("organizationId", organizationId);
  url.searchParams.set("expires", expires);
  url.searchParams.set("signature", sign(url.pathname, organizationId, expires));
  return url;
}

export function signedCreativeOrganization(url: URL) {
  const { pathname, searchParams } = url;
  const organizationId = searchParams.get("organizationId");
  const expires = searchParams.get("expires") || "";
  const signature = searchParams.get("signature") || "";
  const now = Date.now();
  if (!creativeMediaId(pathname) || !organizationId || !/^\d{1,16}$/.test(expires) ||
      Number(expires) <= now || Number(expires) > now + lifetimeMs || !/^[a-f0-9]{64}$/.test(signature)) return null;
  try {
    return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(sign(pathname, organizationId, expires), "hex"))
      ? organizationId : null;
  } catch {
    return null;
  }
}

export function appCreativeMedia(mediaUrl: string) {
  const app = new URL(process.env.NEXT_PUBLIC_APP_URL || "https://rumisocialai.com");
  try {
    const url = new URL(mediaUrl, app);
    if (url.origin !== app.origin || url.username || url.password) return null;
    const id = creativeMediaId(url.pathname);
    return id ? { id, url } : null;
  } catch {
    return null;
  }
}

export function providerCreativeMediaUrl(platform: string, mediaUrl: string | null, organizationId: string) {
  if (!mediaUrl || !["facebook", "instagram", "google_business"].includes(platform.toLowerCase())) return mediaUrl;
  const creative = appCreativeMedia(mediaUrl);
  if (!creative) return mediaUrl;
  creative.url.pathname = `/api/media/${creative.id}/publish`;
  return signCreativeMedia(creative.url, organizationId).toString();
}
