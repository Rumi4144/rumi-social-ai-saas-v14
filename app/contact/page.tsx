import Link from "next/link";

export const metadata = {
  title: "Contact",
  description:
    "Reach Rumi Social AI for trial help, account questions, or security reports. We reply by email.",
  alternates: { canonical: "https://rumisocialai.com/contact" },
};

export default function ContactPage() {
  return (
    <div className="legalpage">
      <div className="eyebrow">RUMI SOCIAL AI</div>
      <h1>Contact</h1>
      <p className="legal-lead">
        Email us when you need help choosing what comes next, have an account question, or want to report a
        security concern.
      </p>
      <p className="legal-nav">
        <Link href="/">Home</Link>
        {" · "}
        <Link href="/#faq">FAQ</Link>
        {" · "}
        <Link href="/signup">Start free</Link>
        {" · "}
        <Link href="/login">Sign in</Link>
      </p>

      <p>
        Write to{" "}
        <a href="mailto:rumi@rumiguitars.com">rumi@rumiguitars.com</a>. We read every message and reply as soon
        as we can.
      </p>

      <p>
        <a className="button" href="mailto:rumi@rumiguitars.com">
          Email rumi@rumiguitars.com
        </a>
      </p>

      <h2>What to include</h2>
      <ul>
        <li>Trial or account help—include the email you used to sign up</li>
        <li>Questions after the free week—tell us what you&apos;re hoping to prepare next</li>
        <li>Security reports—use the same inbox listed in our security.txt</li>
      </ul>

      <h2>Quick answers</h2>
      <p>
        Many common questions are covered on the homepage{" "}
        <Link href="/#faq">FAQ</Link>. For privacy requests, see the{" "}
        <Link href="/privacy">Privacy Policy</Link>.
      </p>

      <p className="legal-nav">
        <Link href="/humans.txt">humans.txt</Link>
        {" · "}
        <Link href="/.well-known/security.txt">security.txt</Link>
      </p>
    </div>
  );
}
