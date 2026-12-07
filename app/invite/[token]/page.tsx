"use client";

import { FormEvent, use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const router = useRouter();

  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  async function accept(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage("");

    try {
      const res = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          token,
          name,
          password,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setMessage(
          typeof data?.error === "string"
            ? data.error
            : "This invite link isn't valid anymore. Ask your teammate for a new one.",
        );
        return;
      }

      setMessage("You're in. Taking you to sign in…");

      setTimeout(() => {
        router.push("/login");
      }, 800);
    } catch {
      setMessage("This invite link isn't valid anymore. Ask your teammate for a new one.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="loginwrap">
      <form className="loginbox" onSubmit={accept}>
        <Link href="/" className="login-brand">
          <img src="/rumi-social-icon.png" alt="" width={36} height={36} />
          Rumi Social AI
        </Link>
        <div className="eyebrow">YOUR INVITE</div>
        <h1>Join your team on Rumi.</h1>
        <p>
          Create your password to accept the invite and start reviewing posts with your team.
        </p>

        <label htmlFor="invite-name">Your name</label>
        <input
          id="invite-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          required
          minLength={2}
        />

        <label htmlFor="invite-password">Create password</label>
        <input
          id="invite-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          required
          minLength={8}
        />

        <button type="submit" className="button" disabled={saving}>
          {saving ? "Accepting…" : "Accept invite"}
        </button>

        {message && (
          <p className="status" role="status" aria-live="polite">
            {message}
          </p>
        )}

        <p>
          Already have an account? <Link href="/login">Sign in</Link>. Or{" "}
          <Link href="/">back to the homepage</Link>.
        </p>
      </form>
    </div>
  );
}
