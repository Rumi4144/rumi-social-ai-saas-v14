import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { TRIAL_PACKAGE, type WeeklyMix } from "@/lib/billing/packages";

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
  ["02", "Strategy", "Rumi plans a seven-day mix from the posts included in your free trial."],
  ["03", "Design", "Each post is laid out in your approved formats, with captions ready to edit."],
  ["04", "Video", "A photo-motion reel is built from your product photos."],
  ["05", "Approve", "Change a date, request an edit, or approve. Nothing goes live before you do."],
  ["06", "Publish", "Download a post, schedule it, or send it to a connected account."],
];

const EXAMPLE_WEEK = [
  ["Mon", "Image", "Storefront"],
  ["Tue", "Image", "Product detail"],
  ["Wed", "Reel", "Photo motion"],
  ["Thu", "Image", "How it's used"],
  ["Fri", "Image", "A detail"],
  ["Sat", "Image", "Behind the work"],
  ["Sun", "Image", "The week ahead"],
];

function mixSummary(mix: WeeklyMix) {
  const images = `${mix.images} image ${mix.images === 1 ? "post" : "posts"}`;
  const reels = `${mix.motionReels} photo-motion ${mix.motionReels === 1 ? "reel" : "reels"}`;
  const videos = mix.aiVideos ? ` + ${mix.aiVideos} AI ${mix.aiVideos === 1 ? "video" : "videos"}` : "";
  return `${images} + ${reels}${videos}`;
}

export default async function Home() {
  const session = await auth();
  if (session?.user) redirect("/dashboard");

  return (
    <div className="landing">
      <header className="landing-bar">
        <div className="landing-inner landing-bar-inner">
          <Link href="/" className="landing-brand">
            <img src="/rumi-social-icon.png" alt="" width={40} height={40} />
            Rumi Social AI
          </Link>
          <nav aria-label="Account">
            <a href="#trial">Free trial</a>
            <Link href="/login">Sign in</Link>
            <Link className="button" href="/signup">Start free</Link>
          </nav>
        </div>
      </header>

      <section className="landhero landing-inner">
        <div className="landhero-copy">
          <span>A WEEK OF POSTS, READY TO APPROVE</span>
          <h1>Your next seven days of social, prepared together.</h1>
          <p>Rumi turns your products, photos, and brand voice into a week of posts and reels. You review every piece before it is downloaded, scheduled, or published.</p>
          <div className="landing-actions">
            <Link className="button gold" href="/signup">Start with 100 credits</Link>
            <a className="demolink" href="#trial">See the free trial</a>
          </div>
        </div>
        <aside className="weekboard" aria-label="Example of a prepared week">
          <div className="weekboard-head">
            <span>Example</span>
            <strong>This week</strong>
          </div>
          <ol>
            {EXAMPLE_WEEK.map(([day, kind, label]) => (
              <li key={day}>
                <b>{day}</b>
                <span className={kind === "Reel" ? "kind reel" : "kind"}>{kind}</span>
                <span>{label}</span>
              </li>
            ))}
          </ol>
          <p>A sample mix. Nothing is posted until you approve it.</p>
        </aside>
      </section>

      <section className="landing-steps landing-inner" aria-label="How a week is prepared">
        <div className="landing-section-intro">
          <span className="eyebrow">HOW IT WORKS</span>
          <h2>Six steps. You keep the last word.</h2>
        </div>
        {STEPS.map(([index, title, copy]) => (
          <article key={index}>
            <b>{index}</b>
            <h3>{title}</h3>
            <p>{copy}</p>
          </article>
        ))}
      </section>

      <section className="landing-offers landing-inner" aria-label="What you get">
        <article>
          <span className="eyebrow">THIS WEEK</span>
          <h2>Seven days, prepared together.</h2>
          <p>Your free trial includes one pack. Approved posts stay in the week they belong to.</p>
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

      <section className="landing-plans landing-inner" id="trial" aria-labelledby="trial-heading">
        <div className="landing-plans-intro">
          <span className="eyebrow">FREE TRIAL</span>
          <h2 id="trial-heading">Start with one week, on us.</h2>
          <p>The trial does not start a subscription.</p>
        </div>
        <article className="landing-plan featured">
          <h3>Free trial</h3>
          <p className="landing-price">Free</p>
          <p>{TRIAL_PACKAGE.monthlyCredits} one-time credits</p>
          <p>{mixSummary(TRIAL_PACKAGE.mix)}, or seven images.</p>
          <Link className="button" href="/signup">Start free</Link>
        </article>
      </section>

      <section className="promise landing-inner">
        <div>
          <span className="eyebrow">START THIS WEEK</span>
          <h2>A creative department that waits for your approval.</h2>
        </div>
        <div>
          <p>Give Rumi a product, service, or campaign idea. It prepares the posts, and you decide what is worth publishing.</p>
          <Link className="button" href="/signup">Create your workspace</Link>
        </div>
      </section>
    </div>
  );
}
