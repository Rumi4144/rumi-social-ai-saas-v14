import type { PhotoEvidence } from "@/lib/campaign/photo-matching";
import { photoGroups, weeklyProductKey, type WeeklyPhoto } from "./plan";
import { unavailableSourcePhoto, weeklyPhotoUnavailable } from "./recovery";

export async function resolveWeeklySourcePhoto(
  primary: PhotoEvidence,
  loadGallery: () => Promise<WeeklyPhoto[]>,
  renderImage: (url: string) => Promise<string>,
) {
  try {
    return { evidence: primary, jpeg: await renderImage(primary.imageUrl) };
  } catch (error) {
    if (!unavailableSourcePhoto(error)) throw error;
  }

  const productKey = weeklyProductKey({ sourceUrl: primary.sourceUrl, productName: primary.title });
  if (productKey) {
    const gallery = (await loadGallery()).filter(photo => weeklyProductKey(photo) === productKey);
    const alternatives = (photoGroups([{ imageUrl: primary.imageUrl, sourceUrl: primary.sourceUrl, productName: primary.title }, ...gallery])[0] || []).slice(1, 4);
    for (const photo of alternatives) {
      try {
        const jpeg = await renderImage(photo.imageUrl);
        return { evidence: { imageUrl: photo.imageUrl, sourceUrl: photo.sourceUrl, title: photo.productName }, jpeg };
      } catch {
        // Another saved view of the same product may still be available.
      }
    }
  }
  throw new Error(weeklyPhotoUnavailable);
}
