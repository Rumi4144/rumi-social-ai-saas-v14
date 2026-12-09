import sharp from "sharp";
import type { Buffer } from "node:buffer";

export type AdTypography = {
  headline: string;
  subheadline: string;
  badgeText: string;
};

export type CompositedAd = {
  buffer: Buffer;
  dataUrl: `data:image/png;base64,${string}`;
  width: 1024;
  height: 1280;
  contentType: "image/png";
};

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

function wrap(value: string, limit: number, maxLines: number) {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > limit && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) throw new Error("AD_COPY_DOES_NOT_FIT");
  return lines;
}

function renderText(lines: string[], x: number, firstBaseline: number, lineHeight: number, size: number, color: string, family: string, weight = 600) {
  return lines.map((line, index) =>
    `<text x="${x}" y="${firstBaseline + index * lineHeight}" fill="${color}" font-family="${family}" font-size="${size}" font-weight="${weight}" letter-spacing="0.3">${escapeXml(line)}</text>`,
  ).join("");
}

function overlaySvg(copy: AdTypography) {
  const headline = copy.headline.trim().toLocaleUpperCase("en-US");
  const subheadline = copy.subheadline.trim();
  const badgeText = copy.badgeText.trim();
  const headlineWords = headline.split(/\s+/);
  if (headlineWords.length < 2 || headlineWords.length > 3 || !/^[A-Z0-9'’& -]+$/.test(headline)) throw new Error("AD_HEADLINE_MUST_BE_2_TO_3_UPPERCASE_WORDS");
  if (subheadline.split(/\s+/).length < 5 || subheadline.split(/\s+/).length > 8) throw new Error("AD_SUBHEADLINE_MUST_BE_5_TO_8_WORDS");
  if (badgeText.split(/\s+/).length < 2 || badgeText.split(/\s+/).length > 4) throw new Error("AD_BADGE_MUST_BE_2_TO_4_WORDS");

  const headlineLines = wrap(headline, 23, 2);
  const subLines = wrap(subheadline, 43, 2);
  const titleSvg = renderText(headlineLines, 76, 170, 68, headlineLines.length === 1 ? 64 : 58, "#F7D98A", "Georgia, 'Times New Roman', serif", 700);
  const subSvg = renderText(subLines, 78, 216 + headlineLines.length * 58, 34, 27, "#FFF8E8", "Arial, Helvetica, sans-serif", 500);
  const badgeWidth = Math.min(520, Math.max(220, badgeText.length * 15 + 58));
  const badge = `<g transform="translate(76 1110)"><rect width="${badgeWidth}" height="66" rx="6" fill="#17100B" fill-opacity=".78" stroke="#D4A94C" stroke-opacity=".9" stroke-width="2"/><text x="24" y="43" fill="#F5D47D" font-family="Georgia, 'Times New Roman', serif" font-size="25" letter-spacing="1">${escapeXml(badgeText.toLocaleUpperCase("en-US"))}</text></g>`;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1280" viewBox="0 0 1024 1280">
    <defs><linearGradient id="top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#090604" stop-opacity=".78"/><stop offset=".72" stop-color="#090604" stop-opacity=".20"/><stop offset="1" stop-color="#090604" stop-opacity="0"/></linearGradient><filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feGaussianBlur stdDeviation="4"/></filter></defs>
    <rect width="1024" height="400" fill="url(#top)"/>
    <g opacity=".7" filter="url(#shadow)" fill="#000"><g transform="translate(3 4)"><text x="76" y="170" font-family="Georgia,serif" font-size="64">${escapeXml(headline)}</text></g></g>
    ${titleSvg}${subSvg}${badge}
  </svg>`);
}

export async function composeAd(rawImage: Buffer, copy: AdTypography): Promise<CompositedAd> {
  if (!Buffer.isBuffer(rawImage) || rawImage.length < 24 || rawImage.length > 20_000_000) throw new Error("INVALID_RAW_IMAGE_BUFFER");
  const buffer = await sharp(rawImage, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize(1024, 1280, { fit: "cover", position: "centre" })
    .composite([{ input: overlaySvg(copy), top: 0, left: 0 }])
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
  return { buffer, dataUrl: `data:image/png;base64,${buffer.toString("base64")}`, width: 1024, height: 1280, contentType: "image/png" };
}
