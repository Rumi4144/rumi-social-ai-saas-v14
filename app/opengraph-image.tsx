import { ImageResponse } from "next/og";

export const alt = "Rumi Social AI — A week of posts, ready when you are";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          backgroundColor: "#f4faf7",
          backgroundImage:
            "radial-gradient(880px 420px at 100% -8%, #d7efe6 0%, transparent 62%), radial-gradient(640px 360px at -8% 18%, #e7f3ee 0%, transparent 58%)",
          color: "#123f36",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "14px",
            fontSize: "28px",
            fontWeight: 700,
            letterSpacing: "-0.02em",
          }}
        >
          <div
            style={{
              width: "48px",
              height: "48px",
              borderRadius: "12px",
              background: "#123f36",
              color: "#e7f3ee",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "24px",
              fontWeight: 800,
            }}
          >
            R
          </div>
          Rumi Social AI
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", maxWidth: "980px" }}>
          <div
            style={{
              color: "#0e574d",
              fontSize: "22px",
              fontWeight: 700,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
            }}
          >
            A week of posts, ready when you are
          </div>
          <div
            style={{
              fontSize: "60px",
              fontWeight: 800,
              lineHeight: 1.05,
              letterSpacing: "-0.04em",
            }}
          >
            Your next seven days of social, ready to share.
          </div>
          <div
            style={{
              color: "#3c6157",
              fontSize: "28px",
              lineHeight: 1.35,
              maxWidth: "820px",
            }}
          >
            Strategy, design, reels, and captions—ready for your review before anything goes live.
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
