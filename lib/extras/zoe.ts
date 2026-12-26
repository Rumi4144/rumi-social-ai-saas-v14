export type ImportedVideo = { file: File; title: string; caption: string };

export function readVideo(event: MessageEvent, opener: Window | null, nonce: string): ImportedVideo | null {
  if (!opener || event.source !== opener || event.origin !== "https://zoesignals.com") return null;
  const data = event.data;
  if (!nonce || data?.nonce !== nonce || data.type !== "zoe-video") return null;
  const { file, title, url } = data;
  if (!(file instanceof File) || file.type !== "video/mp4" || !file.size || file.size > 100_000_000 ||
      typeof title !== "string" || typeof url !== "string") return null;
  const headline = title.trim().slice(0,160) || "New video";
  let caption = headline;
  try {
    const link = new URL(url);
    if (link.protocol === "https:" && !link.username && !link.password && link.href.length <= 1000)
      caption += "\n\nRead the full guide: " + link.href;
  } catch { /* Unpublished article */ }
  return { file, title: headline, caption };
}

export const destinations = ["facebook","instagram","youtube","tiktok"];
export function socialCaption(platform: string, base: string) {
  const topic = /guitar/i.test(base) ? "#GuitarTips" : "#LearnSomethingNew";
  const tags = /classical guitar/i.test(base) ? topic + " #ClassicalGuitar" : topic;
  switch (platform.toLowerCase()) {
    case "facebook": return base + "\n\nWhat would you like us to cover next? " + tags;
    case "instagram": return base + "\n\nSave this for later. " + tags + " #Reels";
    case "youtube": return base + "\n\n#Shorts " + tags;
    case "tiktok": return base + "\n\nWhat’s your take? " + tags + " #LearnOnTikTok";
    default: return base;
  }
}
