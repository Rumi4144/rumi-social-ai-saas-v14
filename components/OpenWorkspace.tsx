"use client";
import { useState } from "react";

const alertStyle = {
  margin: "10px 0 0",
  padding: "10px 12px",
  borderRadius: 10,
  background: "#fff0e9",
  color: "#783720",
  fontSize: 13,
  lineHeight: 1.5,
} as const;

export default function OpenWorkspace({
  organizationId,
  label = "Open workspace",
}: {
  organizationId: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const response = await fetch("/api/workspaces/select", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ organizationId }),
              signal: AbortSignal.timeout(15000),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "Could not open workspace.");
            window.location.assign("/dashboard");
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not open workspace.");
            setBusy(false);
          }
        }}
      >
        {busy ? "Opening…" : label}
      </button>
      {error && (
        <p role="alert" style={alertStyle}>
          {error} Refresh this page, open{" "}
          <a href="/workspaces">Workspaces</a>, or{" "}
          <a href="/contact">contact support</a> if this keeps happening.
        </p>
      )}
    </>
  );
}
