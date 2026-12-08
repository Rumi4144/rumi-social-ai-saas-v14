"use client";
import { useState } from "react";

const statusStyle = { margin: "8px 0 12px", padding: "10px 12px", borderRadius: 10, background: "#edf7f2", color: "#145a48", fontSize: 13, lineHeight: 1.5 } as const;
const alertStyle = { ...statusStyle, background: "#fff0e9", color: "#783720" } as const;
const warnStyle = { ...statusStyle, background: "#fff5df", color: "#75501d" } as const;

export default function InstagramConnection({
  connectionId,
  accountName,
  canManage,
}: {
  connectionId: string;
  accountName: string | null;
  canManage: boolean;
}) {
  const [message, setMessage] = useState("Saved connection. Check whether Instagram still accepts it.");
  const [tone, setTone] = useState<"ok" | "warn" | "alert">("warn");
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true);
    setMessage("Checking Instagram…");
    setTone("ok");
    try {
      const response = await fetch(`/api/social/instagram/status?connectionId=${encodeURIComponent(connectionId)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      const next = data.message || data.error || "Could not check Instagram. Try again.";
      setMessage(next);
      setTone(/could not|did not|fail|error|expired|invalid/i.test(next) ? "alert" : "ok");
    } catch {
      setMessage("Could not check Instagram. Try again shortly.");
      setTone("alert");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ marginBottom: 8 }}>
      <p style={{ margin: "0 0 4px" }}>
        <strong>Connected</strong>
        {" · "}
        Instagram account: {accountName ? `@${accountName.replace(/^@/, "")}` : "Saved account"}
      </p>
      <p role={tone === "alert" ? "alert" : "status"} aria-live="polite" style={tone === "alert" ? alertStyle : tone === "warn" ? warnStyle : statusStyle}>
        {message}
        {tone === "alert" && (
          <>
            {" "}
            <a href="/contact">Contact support</a> if reconnecting does not help.
          </>
        )}
      </p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" disabled={busy} onClick={check}>
          {busy ? "Checking…" : "Check connection"}
        </button>
        {canManage && (
          <a className="button" href={`/api/social/instagram/connect?connectionId=${encodeURIComponent(connectionId)}`}>
            Reconnect Instagram
          </a>
        )}
      </div>
      {canManage ? (
        <form
          action="/api/social/instagram/disconnect"
          method="POST"
          style={{ marginTop: 12 }}
          onSubmit={(event) => {
            if (
              !window.confirm(
                "Disconnect this Instagram account from Rumi? Pending posts will stop until you reconnect and schedule them again. Posts already on Instagram and your history remain. A post already being sent may still finish.",
              )
            )
              event.preventDefault();
          }}
        >
          <input type="hidden" name="connectionId" value={connectionId} />
          <button type="submit">Disconnect Instagram</button>
        </form>
      ) : (
        <p>Ask a workspace owner or team member to reconnect this account.</p>
      )}
    </div>
  );
}
