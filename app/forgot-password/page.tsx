"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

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
    } catch {
      setMessage("Unable to request a reset. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="loginwrap">
      <form className="loginbox" onSubmit={submit}>
        <Link href="/" className="login-brand">
          <img src="/rumi-social-icon.png" alt="" width={36} height={36} />
          Rumi Social AI
        </Link>
        <div className="eyebrow">PASSWORD HELP</div>
        <h1>Forgot your password?</h1>
        <p>Enter the email for your workspace and we&apos;ll send a reset link so you can get back to this week&apos;s posts.</p>

        <label htmlFor="reset-email">Email</label>
        <input
          id="reset-email"
          type="email"
          autoComplete="email"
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
        </p>
      </form>
    </div>
  );
}
