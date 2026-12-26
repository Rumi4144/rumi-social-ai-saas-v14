import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Rumi Social AI",
    short_name: "Rumi",
    description:
      "Prepare a week of on-brand social posts and reels from your business. Review, approve, then download, schedule, or publish.",
    start_url: "/",
    display: "standalone",
    background_color: "#f4f8f7",
    theme_color: "#126b5e",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
