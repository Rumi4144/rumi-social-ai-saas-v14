import Link from "next/link";
import { auth } from "@/auth";

export default async function NotFound() {
  const session = await auth();

  return (
    <div className="fatal">
      <div>
        <span className="eyebrow">RUMI SOCIAL AI</span>
        <h1>That page isn&apos;t here.</h1>
        <p>
          The link may have expired, or the page may have moved. Let&apos;s get you back to a useful place.
        </p>
        {session?.user ? (
          <>
            <Link className="button" href="/dashboard">
              Back to this week
            </Link>
            <p>
              <Link href="/library">Library</Link>
              {" · "}
              <Link href="/scheduled">Scheduled &amp; delivery</Link>
              {" · "}
              <Link href="/settings">Settings</Link>
              {" · "}
              <Link href="/contact">Contact</Link>
            </p>
          </>
        ) : (
          <>
            <Link className="button" href="/">
              Back to homepage
            </Link>
            <p>
              <Link href="/signup">Start free</Link>
              {" · "}
              <Link href="/login">Sign in</Link>
              {" · "}
              <Link href="/#faq">FAQ</Link>
              {" · "}
              <Link href="/contact">Contact</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
