import Link from "next/link";
import { auth } from "@/auth";

const CONTACT = "rumi@rumiguitars.com";
const mailto = (subject: string) =>
  `mailto:${CONTACT}?subject=${encodeURIComponent(subject)}`;

export const metadata = {
  title: "Contact",
  description:
    "Reach Rumi Social AI for trial help, account questions, or security reports. We reply by email.",
  alternates: { canonical: "https://rumisocialai.com/contact" },
  openGraph: {
    title: "Contact Rumi Social AI",
    description:
      "Email us for trial help, account questions, or security reports. We reply as soon as we can.",
    url: "https://rumisocialai.com/contact",
  },
  twitter: {
    card: "summary",
    title: "Contact Rumi Social AI",
    description:
      "Email us for trial help, account questions, or security reports. We reply as soon as we can.",
  },
};

export default async function ContactPage() {
  const session = await auth();
  const signedIn = Boolean(session?.user);

  return (
    <div className="legalpage">
      <div className="eyebrow">WE&apos;RE HERE TO HELP</div>
      <h1>Contact</h1>
      <p className="legal-lead">
        Email us when you need help choosing what comes next, have an account question, or want to report a security
        concern.
      </p>
      <p className="legal-nav">
        {signedIn ? (
          <>
            <Link href="/dashboard">This Week</Link>
            {" · "}
            <Link href="/library">Library</Link>
            {" · "}
            <Link href="/scheduled">Scheduled &amp; delivery</Link>
            {" · "}
            <Link href="/settings">Settings</Link>
            {" · "}
            <Link href="/billing">Plan &amp; credits</Link>
            {" · "}
            <Link href="/brand">Brand Brain</Link>
          </>
        ) : (
          <>
            <Link href="/">Home</Link>
            {" · "}
            <Link href="/#faq">FAQ</Link>
            {" · "}
            <Link href="/signup">Start free</Link>
            {" · "}
            <Link href="/login">Sign in</Link>
          </>
        )}
      </p>

      <p>
        Write to <a href={mailto("Rumi Social AI question")}>{CONTACT}</a>. We read every message and reply as soon as
        we can.
      </p>

      <p>
        <a className="button" href={mailto("Rumi Social AI question")}>
          Email {CONTACT}
        </a>
      </p>

      <h2>What to include</h2>
      <ul>
        <li>
          <a href={mailto("Trial help")}>Trial help</a> — include the email you used to sign up
        </li>
        <li>
          <a href={mailto("Account question")}>Account question</a> — tell us what you&apos;re hoping to prepare next
        </li>
        <li>
          <a href={mailto("Connection help")}>Connection help</a> — which account (Instagram, Facebook, X…) and what you
          saw
        </li>
        <li>
          <a href={mailto("Security report")}>Security report</a> — same inbox listed in our security.txt
        </li>
      </ul>

      <h2>Quick answers</h2>
      <p>
        Many common questions are covered on the homepage <Link href="/#faq">FAQ</Link>
        {signedIn ? (
          <>
            . You can also review{" "}
            <Link href="/dashboard">This Week</Link>, browse <Link href="/library">Library</Link>, or manage{" "}
            <Link href="/settings">connected accounts</Link>
          </>
        ) : null}
        . For privacy requests, see the <Link href="/privacy">Privacy Policy</Link>.
      </p>
      <p>
        Rumi uses essential session cookies for sign-in. We do not use marketing trackers on this site. Details are in
        the <Link href="/privacy">Privacy Policy</Link>.
      </p>

      <p className="legal-nav">
        <Link href="/humans.txt">humans.txt</Link>
        {" · "}
        <Link href="/.well-known/security.txt">security.txt</Link>
        {signedIn && (
          <>
            {" · "}
            <Link href="/dashboard">← This Week</Link>
          </>
        )}
      </p>
    </div>
  );
}
