import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { TRIAL_PACKAGE } from "@/lib/billing/packages";
import LandingNav from "@/components/LandingNav";

export const metadata = {
  title: "A week of posts, ready when you are",
  description:
    "Rumi prepares a week of on-brand social posts and reels from your business. Review, approve, then download, schedule, or publish. Start with 100 credits.",
  alternates: { canonical: "https://rumisocialai.com/" },
  openGraph: {
    title: "Rumi Social AI — A week of posts, ready when you are",
    description:
      "Strategy, design, reels, and captions for the week ahead—ready for your review before anything goes live.",
    url: "https://rumisocialai.com",
  },
  twitter: {
    card: "summary_large_image",
    title: "Rumi Social AI — A week of posts, ready when you are",
    description:
      "Strategy, design, reels, and captions for the week ahead—ready for your review before anything goes live.",
  },
};

const STEPS = [
  ["01", "Brief", "Share your business, products, website photos, and the voice you want to keep."],
  ["02", "Strategy", "Choose a monthly plan and confirm your card to start five days of guided creation."],
  ["03", "Design", "Each post is laid out in your approved formats, with captions ready to edit."],
  ["04", "Video", "A photo-motion reel is crafted from your product photos."],
  ["05", "Approve", "Review the set, request an edit, or approve—then publish when you're ready."],
  ["06", "Publish", "Download a post, schedule it, or send it to a connected account."],
];

const EXAMPLE_WEEK = [
  ["Mon", "Image", "Open the week"],
  ["Tue", "Image", "Featured product"],
  ["Wed", "Reel", "Photo in motion"],
  ["Thu", "Image", "Seen in use"],
  ["Fri", "Image", "Crafted detail"],
  ["Sat", "Image", "Behind the scenes"],
  ["Sun", "Image", "What's next"],
];

const FAQS = [
  {question:"How do I cancel, and are payments refundable?",answer:"Open Billing, choose Manage subscription and confirm cancellation in Stripe’s customer portal. Cancel before the trial end date to avoid the first subscription charge. Paid subscription charges are non-refundable under our standard policy except where applicable law requires a refund. We may review exceptional requests internally; a discretionary refund is not guaranteed."},
  {
    question: "What do I get in the free trial?",
    answer:
      "The five-day trial includes 100 one-time credits with daily creation unlocks: two image posts, one photo-motion reel, one five-second AI video, and one talking presenter. A card is required. You approve everything before publishing; up to three posts can be scheduled during the trial.",
  },
  {
    question: "Will anything post without my approval?",
    answer:
      "No. You review every post before anything goes live. Approving a review link also does not publish or schedule posts by itself.",
  },
  {
    question: "How long does the free trial last?",
    answer:
      "Your five-day trial starts after email verification, selection of a monthly plan and confirmed card activation. Your account shows the exact end date and the creation available each day.",
  },
  {
    question: "What happens after the trial?",
    answer:
      "Your selected monthly plan starts automatically after five days unless you cancel before the trial ends. Plans are $19, $39, $79 or $199 per month in USD, before applicable tax. Cancel renewal from Billing; saved files stay available.",
  },
  {
    question: "Do downloads use my credits?",
    answer:
      "Downloads do not spend Rumi credits. Creating content uses credits; each trial day unlocks one specified creation. You can keep viewing saved files after the trial.",
  },
] as const;

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      name: "Rumi Social AI",
      url: "https://rumisocialai.com",
      email: "rumi@rumiguitars.com",
      logo: "https://rumisocialai.com/icons/icon-512.png",
    },
    {
      "@type": "SoftwareApplication",
      name: "Rumi Social AI",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: "https://rumisocialai.com",
      description:
        "Prepare a week of on-brand social posts and reels from your business. Review, approve, then download, schedule, or publish. Start with 100 credits.",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        description: "Five-day trial with 100 one-time credits. Card required; selected monthly plan renews automatically after five days unless cancelled. Monthly plans from USD19 before applicable tax.",
      },
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQS.map(({ question, answer }) => ({
        "@type": "Question",
        name: question,
        acceptedAnswer: { "@type": "Answer", text: answer },
      })),
    },
  ],
};

export default async function Home() {
  const session = await auth();
  if (session?.user) redirect("/dashboard");

  return (
    <div className="landing">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
      />
      <header className="landing-bar">
        <div className="landing-inner landing-bar-inner">
          <Link href="/" className="landing-brand">
            <img src="/icons/icon-192.png" alt="Rumi Social AI" width={40} height={40} />
            Rumi Social AI
          </Link>
          <LandingNav />
        </div>
      </header>

      <section className="landhero landing-inner">
        <div className="landhero-copy">
          <span>A WEEK OF POSTS, READY WHEN YOU ARE</span>
          <h1>Your next seven days of social, ready to share.</h1>
          <p>Rumi turns your products, photos, and brand voice into a week of posts and reels—so you can review, approve, and publish with confidence.</p>
          <div className="landing-actions">
            <Link className="button gold" href="/signup">Start your five-day trial</Link>
            <a className="demolink" href="#trial">See the free trial</a>
          </div>
        </div>
        <aside className="weekboard" aria-label="Sample of a prepared week">
          <div className="weekboard-head">
            <span>Sample week</span>
            <strong>Ready to review</strong>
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
          <p>A sample mix from a prepared week. You approve every post before it goes live.</p>
        </aside>
      </section>

      <section className="landing-steps landing-inner" id="how-it-works" aria-labelledby="how-it-works-heading">
        <div className="landing-section-intro">
          <span className="eyebrow">HOW IT WORKS</span>
          <h2 id="how-it-works-heading">Six clear steps from brief to publish.</h2>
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
          <h2>A full week, ready to review.</h2>
          <p>Try one guided creation each day for five days, then continue with weekly packs on your selected monthly plan.</p>
        </article>
        <article>
          <span className="eyebrow">YOUR BUSINESS</span>
          <h2>The same business, every post.</h2>
          <p>Your business details, photos, and voice stay in place, so each new week starts with your brand already attached.</p>
        </article>
        <article>
          <span className="eyebrow">YOUR APPROVAL</span>
          <h2>You choose what goes live.</h2>
          <p>Review the photo, caption, and date. Downloading and posting a saved post keeps your remaining credits intact.</p>
        </article>
      </section>

      <section className="landing-plans landing-inner" id="trial" aria-labelledby="trial-heading">
        <div className="landing-plans-intro">
          <span className="eyebrow">FREE TRIAL</span>
          <h2 id="trial-heading">Five days. Five guided creations.</h2>
          <p>100 trial credits. Card required. No subscription charge during the first five days.</p>
        </div>
        <article className="landing-plan featured">
          <div className="landing-plan-main">
            <h3>Five-day trial</h3>
            <p className="landing-price">$0 <small>for five days</small></p>
            <p>{TRIAL_PACKAGE.monthlyCredits} one-time credits · daily unlocks using 83 credits in total.</p>
          </div>
          <ul className="landing-includes">
            <li>Days 1–2: one image post each day</li><li>Day 3: one photo-motion reel</li><li>Day 4: one five-second AI video</li><li>Day 5: one talking presenter · two included presenter choices</li>
            <li>Your business details, photos, and voice stay in place</li>
            <li>Approve every post before anything goes live</li>
            <li>Up to three scheduled posts during the trial</li><li>Card required · selected monthly plan starts after five days unless cancelled</li>
          </ul>
          <Link className="button" href="/signup">Start free</Link>
          <p className="landing-plan-note">
            Choose Intro $19, Growth $39, Business $79 or Agency $199 per month before confirming your card. Cancel renewal from Billing before the trial ends to avoid the subscription charge. Prices are USD before applicable tax. <Link href="/terms">Trial, cancellation and refund terms</Link>.
          </p>
        </article>
      </section>

      <section className="landing-faq landing-inner" id="faq" aria-labelledby="faq-heading">
        <div className="landing-section-intro">
          <span className="eyebrow">FAQ</span>
          <h2 id="faq-heading">Common questions before you start.</h2>
        </div>
        <div className="landing-faq-list">
          {FAQS.map(({ question, answer }) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="promise landing-inner">
        <div>
          <span className="eyebrow">START THIS WEEK</span>
          <h2>A full week of posts, ready when you are.</h2>
        </div>
        <div>
          <p>Give Rumi a product, service, or offer. Rumi prepares the posts so you can publish with confidence.</p>
          <Link className="button" href="/signup">Start free</Link>
        </div>
      </section>

      <div className="landing-sticky-cta" aria-label="Start free">
        <Link className="button" href="/signup">
          Start free
        </Link>
      </div>
    </div>
  );
}
