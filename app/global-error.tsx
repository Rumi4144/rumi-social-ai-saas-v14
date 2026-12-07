"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
          background: "#f4f8f7",
          color: "#16312e",
          padding: 24,
        }}
      >
        <div style={{ maxWidth: 520, textAlign: "center" }}>
          <div
            style={{
              fontSize: 11,
              letterSpacing: "0.12em",
              fontWeight: 650,
              color: "#5b736f",
              marginBottom: 12,
            }}
          >
            RUMI SOCIAL AI
          </div>
          <h1 style={{ fontSize: 32, letterSpacing: "-0.03em", margin: "0 0 12px" }}>
            We couldn&apos;t finish that action.
          </h1>
          <p style={{ color: "#5b736f", lineHeight: 1.6 }}>
            {process.env.NODE_ENV === "development"
              ? error.message
              : "You can safely try again, or head back to a useful place."}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              display: "inline-block",
              marginTop: 8,
              border: 0,
              borderRadius: 10,
              padding: "12px 18px",
              background: "#126b5e",
              color: "#fff",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
          <p style={{ marginTop: 18 }}>
            <a href="/" style={{ color: "#126b5e", fontWeight: 600 }}>
              Back to homepage
            </a>
            {" · "}
            <a href="/signup" style={{ color: "#126b5e", fontWeight: 600 }}>
              Start free
            </a>
            {" · "}
            <a href="mailto:rumi@rumiguitars.com" style={{ color: "#126b5e", fontWeight: 600 }}>
              Contact
            </a>
          </p>
        </div>
      </body>
    </html>
  );
}
