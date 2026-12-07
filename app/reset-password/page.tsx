"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

export default function ResetPassword() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password !== confirm) {
      setMessage("Passwords must match.");
      return;
    }
    setBusy(true);
    try {
      const token = new URLSearchParams(window.location.search).get("token");
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await response.json();
      setMessage(data.error || data.message);
      if (response.ok) {
        setDone(true);
        setPassword("");
        setConfirm("");
        window.history.replaceState(null, "", "/reset-password");
      }
    } catch {
      setMessage("Unable to reset your password. Please try again.");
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
        <h1>{done ? "Password updated." : "Choose a new password."}</h1>
        <p>
          {done
            ? "You're ready to sign in and get back to reviewing this week's posts."
            : "Pick a new password for your workspace, then sign in when you're ready."}
        </p>

        {!done && (
          <>
            <label htmlFor="new-password">New password</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />

            <label htmlFor="confirm-password">Confirm password</label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />

            <button className="button" disabled={busy}>
              {busy ? "Saving…" : "Save new password"}
            </button>
          </>
        )}

        {message && (
          <p className="status" role="status" aria-live="polite">
            {message}
          </p>
        )}

        <p>
          <Link href="/login">Sign in</Link>
          {" · "}
          <Link href="/forgot-password">Request a new link</Link>
        </p>
      </form>
    </div>
  );
}
