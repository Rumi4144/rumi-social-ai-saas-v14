import { labUploadTicket } from "@/lib/ai-lab/providers";
import { fetchPublicBytes } from "@/lib/reels/public-fetch";

/** WaveSpeed inputs use its supported upload flow, not authenticated app URLs. */
export async function uploadPresenterImage(image: string): Promise<string> {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(image);
  if (!match || image.length > 2_000_000) throw new Error("Presenter image is not a supported upload.");
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length) throw new Error("Presenter image is empty.");
  const contentType = match[1], extension = contentType === "image/jpeg" ? "jpg" : contentType.slice(6);
  const ticket = await labUploadTicket(`presenter.${extension}`, bytes.length, contentType);
  const response = await fetch(ticket.upload.url, { method: "PUT", headers: ticket.upload.headers, body: new Uint8Array(bytes), redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error("Presenter transfer failed. No generation was started.");
  const uploaded = await fetchPublicBytes(ticket.download_url, 2_000_000);
  if (!uploaded.contentType.startsWith(contentType) || !uploaded.bytes.equals(bytes)) throw new Error("Presenter transfer could not be verified. No generation was started.");
  return ticket.download_url;
}
