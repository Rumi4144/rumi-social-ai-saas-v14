// Backup of app/page.tsx as it was in the project before the redesign.
// This file is not a route. To put it back, replace app/page.tsx with this file.
import Link from "next/link";
import { PACKAGE_CATALOG, PACKAGE_KEYS, TRIAL_PACKAGE, type WeeklyMix } from "@/lib/billing/packages";

export const metadata = {
  title: "Rumi Social AI — A week of posts, ready to approve",
  description: "Rumi prepares a week of on-brand social posts and reels from your business. Review every piece before you download, schedule, or publish it. Start with 100 credits.",
  openGraph: {
    title: "Rumi Social AI — A week of posts, ready to approve",
    description: "Strategy, design, reels, and captions for the week ahead. Nothing is posted until you approve it.",
    url: "https://rumisocialai.com",
    siteName: "Rumi Social AI",
  },
};

const STEPS = [
  ["01", "Brief", "Add your business, products, website photos, and the voice you want to keep."],
  ["02", "Strategy", "Rumi plans a seven-day mix that fits the posts included in your trial or plan."],
  ["03", "Design", "Each post is laid out in your approved formats, with captions ready to edit."],
  ["04", "Video", "Photo-motion reels, and on higher plans AI scenes, are built from your product photos."],
  ["05", "Approve", "Change a date, request an edit, or approve. Nothing goes live before you do."],
  ["06", "Publish", "Download a post, schedule it, or send it to a connected account."],
];

function mixSummary(mix: WeeklyMix) {
  const images = `${mix.images} image ${mix.images === 1 ? "post" : "posts"}`;
  const reels = `${mix.motionReels} photo-motion ${mix.motionReels === 1 ? "reel" : "reels"}`;
  const videos = mix.aiVideos ? ` + ${mix.aiVideos} AI ${mix.aiVideos === 1 ? "video" : "videos"}` : "";
  return `${images} + ${reels}${videos}`;
}

export default function Home() {
  return (
    <div className="landing">
      <nav aria-label="Account">
        <Link href="/" className="landing-brand">
          <img src="/rumi-social-icon.png" alt="" width={56} height={56} />
          RUMI SOCIAL AI
        </Link>
        <div>
          <Link href="/login">Sign in</Link>
          <Link className="button" href="/signup">Start free</Link>
        </div>
      </nav>

      <section className="landhero">
        <span>THE AI CREATIVE OPERATING SYSTEM</span>
        <h1>One idea.<br />An entire campaign.</h1>
        <p>Rumi prepares a week of social posts and reels from your products, photos, and brand voice. You approve every piece before it is downloaded, scheduled, or published.</p>
        <div className="landing-actions">
          <Link className="button gold" href="/signup">Start with 100 credits</Link>
          <Link className="demolink" href="/login">Sign in</Link>
        </div>
      </section>

      <section className="landing-steps" aria-label="How a week is prepared">
        {STEPS.map(([index, title, copy]) => (
          <article key={index}>
            <b>{index}</b>
            <h2>{title}</h2>
            <p>{copy}</p>
          </article>
        ))}
      </section>

      <section className="landing-offers" aria-label="What you get">
        <article>
          <span className="eyebrow">THIS WEEK</span>
          <h2>Seven days, prepared together.</h2>
          <p>Your trial includes one pack. Paid plans prepare a new week at a time, and approved posts stay in the week they belong to.</p>
        </article>
        <article>
          <span className="eyebrow">BRAND BRAIN</span>
          <h2>The same business, every post.</h2>
          <p>Business details, approved designs, and website photos stay attached to the work, so a new week does not start from a blank page.</p>
        </article>
        <article>
          <span className="eyebrow">YOUR APPROVAL</span>
          <h2>You decide what goes live.</h2>
          <p>Review the photo, caption, and date. Downloading and posting a saved post does not spend extra credits.</p>
        </article>
      </section>

      <section className="landing-plans" aria-labelledby="plans-heading">
        <div className="landing-plans-intro">
          <span className="eyebrow">PLANS</span>
          <h2 id="plans-heading">Start with one week. Keep going when it fits.</h2>
          <p>Prices are in USD before tax. The trial does not start a subscription.</p>
        </div>
        <article className="landing-plan featured">
          <h3>Trial</h3>
          <p className="landing-price">Free</p>
          <p>{TRIAL_PACKAGE.monthlyCredits} one-time credits</p>
          <p>{mixSummary(TRIAL_PACKAGE.mix)}, or seven images.</p>
        </article>
        {PACKAGE_KEYS.map((key) => {
          const plan = PACKAGE_CATALOG[key];
          return (
            <article className="landing-plan" key={key}>
              <h3>{plan.label}</h3>
              <p className="landing-price">${plan.priceUsd}<small>/month</small></p>
              <p>{plan.weeklyPosts} posts / week · {plan.monthlyCredits.toLocaleString()} credits</p>
              <p>{mixSummary(plan.mix)}</p>
            </article>
          );
        })}
      </section>

      <section className="promise">
        <div>
          <span className="eyebrow">START THIS WEEK</span>
          <h2>Your creative department, on a schedule you control.</h2>
        </div>
        <div>
          <p>Give Rumi a product, service, or campaign idea. It prepares the posts, and you keep the last word before anything is published.</p>
          <Link className="button gold" href="/signup">Create your workspace</Link>
        </div>
      </section>
    </div>
  );
}
