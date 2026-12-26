"use client";

import Link from "next/link";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const suspended = error.message === "WORKSPACE_SUSPENDED";

  if (suspended) {
    return (
      <div className="fatal">
        <div>
          <span className="eyebrow">RUMI SOCIAL AI</span>

          <h1>This account is paused for now.</h1>

          <p>
            Access is paused for now. Contact the person who invited you, or reach us at{" "}
            <a href="mailto:rumi@rumiguitars.com">rumi@rumiguitars.com</a>.
          </p>

          <Link className="button" href="/login">
            Sign in
          </Link>
          <p>
            <Link href="/contact">Contact support</Link>
            {" · "}
            <Link href="/">Back to homepage</Link>
            {" · "}
            <Link href="/signup">Start free</Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="fatal">
      <div>
        <span className="eyebrow">RUMI SOCIAL AI</span>

        <h1>We couldn&apos;t finish that action.</h1>

        <p>
          {process.env.NODE_ENV === "development"
            ? error.message
            : "You can safely try again. Your saved posts and Library stay available."}
        </p>

        <button className="button" onClick={reset}>
          Try again
        </button>
        <p>
          <Link href="/dashboard">This Week</Link>
          {" · "}
          <Link href="/library">Library</Link>
          {" · "}
          <Link href="/settings">Settings</Link>
          {" · "}
          <Link href="/contact">Contact</Link>
          {" · "}
          <Link href="/">Homepage</Link>
        </p>
      </div>
    </div>
  );
}
