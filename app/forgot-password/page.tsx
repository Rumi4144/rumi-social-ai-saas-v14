"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await response.json();
      setMessage(data.error || data.message);
      if (response.ok) setSent(true);
    } catch {
      setMessage("Unable to request a reset. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="loginwrap">
      <div className="loginbox">
        <Link href="/" className="login-brand">
          <img src="/icons/icon-32.png" alt="" width={36} height={36} />
          Rumi Social AI
        </Link>
        <div className="eyebrow">PASSWORD HELP</div>

        {sent ? (
          <>
            <h1>Check your email.</h1>
            <p>
              If that email can receive a reset link{email ? ` (${email})` : ""}, it should arrive shortly.
              Open it to choose a new password, then sign in.
            </p>
            <p className="status" role="status" aria-live="polite">
              {message}
            </p>
            <ol className="signup-next">
              <li>Open the reset email</li>
              <li>Choose a new password</li>
              <li>Sign in to get back to this week&apos;s posts</li>
            </ol>
            <Link className="button" href="/login">
              Go to sign in
            </Link>
            <p>
              Need another link?{" "}
              <button type="button" className="textlink" onClick={() => setSent(false)}>
                Request again
              </button>
              . Links expire after 30 minutes.
            </p>
            <p>
              <Link href="/contact">Contact support</Link>
              {" · "}
              <Link href="/">Back to the homepage</Link>
            </p>
          </>
        ) : (
          <form onSubmit={submit}>
            <h1>Forgot your password?</h1>
            <p>
              Enter the email you used to sign up and we&apos;ll send a reset link so you can get back to this
              week&apos;s posts.
            </p>

            <label htmlFor="reset-email">Email</label>
            <input
              id="reset-email"
              type="email"
              autoComplete="email"
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            <button className="button" disabled={busy}>
              {busy ? "Requesting…" : "Send reset link"}
            </button>

            {message && (
              <p className="status" role="status" aria-live="polite">
                {message}
              </p>
            )}

            <p>
              <Link href="/login">Back to sign in</Link>
              {" · "}
              <Link href="/signup">Start free</Link>
              {" · "}
              <Link href="/contact">Contact</Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
