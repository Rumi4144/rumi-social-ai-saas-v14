import Link from "next/link";

export const metadata = {
  title: "Terms of Service",
  description:
    "Clear rules for using Rumi Social AI—so you can prepare and publish with confidence.",
};

export default function TermsPage() {
  return (
    <div className="legalpage">
      <div className="eyebrow">RUMI SOCIAL AI</div>
      <h1>Terms of Service</h1>
      <p className="legal-lead">
        Clear rules for using Rumi—so you can prepare and publish with confidence.
      </p>
      <p className="legal-nav">
        <Link href="/">Home</Link>
        {" · "}
        <Link href="/#faq">FAQ</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
        {" · "}
        <Link href="/signup">Start free</Link>
        {" · "}
        <Link href="/login">Sign in</Link>
      </p>
      <p><strong>Effective date:</strong> December 26, 2026</p>

      <p>
        These Terms of Service govern your use of Rumi Social AI, a web-based
        platform for creating, organizing, scheduling, and publishing social
        media content.
      </p>

      <h2>1. Use of the Service</h2>
      <p>
        You may use Rumi Social AI to create and manage content and to connect
        social media accounts that you own or are authorized to manage. You are
        responsible for all content you create, approve, schedule, or publish.
      </p>

      <h2>2. Connected Services</h2>
      <p>
        Rumi Social AI may connect with third-party platforms such as Instagram,
        Facebook, YouTube, TikTok, LinkedIn, Google Business, WooCommerce, and
        Shopify. Your use of those services remains subject to their respective
        terms, policies, and platform rules.
      </p>

      <p>
        By using Rumi Social AI’s YouTube functionality, you agree to be bound by
        the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>.
        Uploads must comply with <a href="https://www.youtube.com/howyoutubeworks/policies/community-guidelines/">YouTube’s Community Guidelines</a>.
        You must own or have permission to upload the video and its audio and
        other included material. You choose and confirm the destination channel,
        metadata and requested visibility before each upload. Google may restrict
        upload visibility or remove content under its policies.
      </p>

      <h2>3. Authorization</h2>
      <p>
        By connecting a third-party account, you authorize Rumi Social AI to
        access the information and perform the actions you approve through that
        platform&apos;s authorization process. You may revoke third-party access
        through the applicable platform or through Rumi Social AI when such
        controls are available.
      </p>

      <h2>4. Content and Publishing</h2>
      <p>
        You retain responsibility for your content. You must have the necessary
        rights and permissions to use and publish text, images, video, music,
        trademarks, and other material submitted through the service.
      </p>

      <h2>5. Prohibited Use</h2>
      <p>
        You may not use Rumi Social AI for unlawful activity, unauthorized
        access, spam, impersonation, infringement, deceptive activity, or any
        activity that violates the rules of a connected third-party platform.
      </p>

      <h2>6. Availability</h2>
      <p>
        Features may depend on third-party APIs and services. We cannot guarantee
        uninterrupted availability of features controlled by third parties.
      </p>

      <h2>7. Account Security</h2>
      <p>
        You are responsible for protecting your account credentials and for
        activity performed through your account.
      </p>

      <h2>8. Free Trial, Subscriptions, and Cancellation</h2>
      <p>
        New eligible accounts can activate a five-day trial with 100 one-time
        credits after verifying their email, selecting a monthly plan and
        confirming a payment card. There is no subscription charge during the
        first five days. The selected monthly plan starts automatically when
        the trial ends unless you cancel before the end date shown in your
        account and Stripe Checkout. Trial access is subject to eligibility,
        daily creation unlocks and a maximum of three scheduled posts. Existing
        legacy trial accounts retain the trial terms shown in their account.
      </p>
      <p>
        Paid plans are monthly subscriptions. The plan, price, billing interval,
        and total payable are shown before you confirm payment in Stripe
        Checkout. Your subscription renews each month until you cancel renewal.
        Your selected plan&apos;s credits and usage limits are described on the{" "}
        <Link href="/billing">Plan &amp; credits</Link> page.
      </p>
      <p>
        To cancel renewal, open Billing in Rumi Social AI, choose Manage
        subscription, and confirm cancellation in Stripe&apos;s customer portal.
        During a trial, cancel before its displayed end date to avoid the first subscription charge. For paid subscriptions, cancellation takes effect at the end of your current paid billing period. Your paid access continues until that date, and the subscription will not renew after it.
      </p>
      <p>
        Cancelling renewal does not delete your saved posts. Paid subscription
        charges are non-refundable under our standard policy, except where a
        refund is required by applicable law. We may review exceptional billing
        or refund requests internally; any discretionary refund is considered
        individually and is not guaranteed. To request a review, contact{" "}
        <a href="mailto:rumi@rumiguitars.com">rumi@rumiguitars.com</a>.
      </p>

      <h2>9. Changes</h2>
      <p>
        We may update these Terms as Rumi Social AI develops or as legal,
        security, or third-party platform requirements change.
      </p>

      <h2>10. Contact</h2>
      <p>
        Questions concerning these Terms may be sent to{" "}
        <a href="mailto:rumi@rumiguitars.com">rumi@rumiguitars.com</a>.
      </p>
    </div>
  );
}
