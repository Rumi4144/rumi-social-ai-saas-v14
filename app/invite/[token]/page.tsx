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
            : "Could not accept invitation.",
        );
        return;
      }

      setMessage("You're in. Taking you to sign in…");

      setTimeout(() => {
        router.push("/login");
      }, 800);
    } catch {
      setMessage("Could not accept invitation.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="loginwrap">
      <form className="loginbox" onSubmit={accept}>
        <div className="eyebrow">TEAM INVITE</div>
        <h1>Join your workspace.</h1>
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
          Already have an account? <Link href="/login">Sign in</Link>.
        </p>
      </form>
    </div>
  );
}
