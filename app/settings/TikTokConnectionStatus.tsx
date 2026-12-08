"use client";
import { useEffect, useState } from "react";

const statusStyle = { margin: "8px 0 12px", padding: "10px 12px", borderRadius: 10, background: "#edf7f2", color: "#145a48", fontSize: 13, lineHeight: 1.55 } as const;
const warnStyle = { ...statusStyle, background: "#fff5df", color: "#75501d" } as const;
const alertStyle = { ...statusStyle, background: "#fff0e9", color: "#783720" } as const;

export default function TikTokConnectionStatus({ connectionId }: { connectionId: string }) {
  const [message, setMessage] = useState("Checking video-posting permission…");
  const [tone, setTone] = useState<"ok" | "warn" | "alert">("ok");
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/social/tiktok/creator?connectionId=${encodeURIComponent(connectionId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.ok) {
          if (data.publicPostingApproved) {
            setMessage("Video posting is available. Review the settings when you post a reel.");
            setTone("ok");
          } else {
            setMessage("Private test posting is available. Public posting still needs TikTok approval.");
            setTone("warn");
          }
        } else {
          setMessage(data.error || "Could not check TikTok posting permission.");
          setTone("alert");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMessage("Could not check TikTok posting permission.");
          setTone("alert");
        }
      });
    return () => controller.abort();
  }, [connectionId]);
  return (
    <>
      <p role={tone === "alert" ? "alert" : "status"} style={tone === "alert" ? alertStyle : tone === "warn" ? warnStyle : statusStyle}>
        {message}
        {tone === "alert" && (
          <>
            {" "}
            <a href="/contact">Contact support</a> if reconnecting does not help.
          </>
        )}
      </p>
      <a className="button" href="/api/social/tiktok/connect">
        Reconnect TikTok
      </a>
    </>
  );
}
