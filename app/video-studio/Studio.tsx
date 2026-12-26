"use client";
import { useEffect, useRef, useState } from "react";
import { CREDIT_COST } from "@/lib/credits";
import { storyboard, type Shot } from "@/lib/education/plan";
import { render } from "@/lib/education/render";
import { safeColor } from "@/lib/reels/timeline";
import UploadReel from "@/components/extras/UploadReel";
import type { ImportedVideo } from "@/lib/extras/zoe";
import css from "./studio.module.css";
type Brand = {
  id: string;
  name: string;
  websiteUrl: string | null;
  primaryColor: string | null;
  products: { id: string; name: string; description: string | null }[];
};
type Library = {
  clips: { id: string; title: string }[];
  logo: boolean;
  count: number;
};
const endpoint = "/api/video-studio";
export default function Studio({ brands }: { brands: Brand[] }) {
  const [brand, setBrand] = useState(brands[0]);
  return (
    <main className={css.page}>
      <header>
        <div>
          <small>RUMI SOCIAL AI</small>
          <h1>Video Studio</h1>
          <p>Turn a question, article or product into a video.</p>
        </div>
        {brands.length > 1 ? (
          <label>
            Business
            <select
              value={brand.id}
              onChange={(e) => {
                if (confirm("Switch business and clear the current edit?"))
                  setBrand(brands.find((b) => b.id === e.target.value)!);
              }}
            >
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <strong>{brand.name}</strong>
        )}
      </header>
      <Editor key={brand.id} brand={brand} />
    </main>
  );
}
function Editor({ brand }: { brand: Brand }) {
  const [mode, M] = useState("Economy"),
    [kind, K] = useState("Article"),
    [seconds, D] = useState(60),
    [wide, W] = useState(false);
  const [title, T] = useState(""),
    [script, S] = useState(""),
    [product, P] = useState(""),
    [url, U] = useState("");
  const [articlePhotos, setArticlePhotos] = useState<string[]>([]);
  const [voice, V] = useState(""),
    [speaker, A] = useState("nova"),
    [accent, B] = useState("Natural"),
    [presenter, H] = useState("");
  const [library, L] = useState<Library>({ clips: [], logo: false, count: 0 }),
    [logo, G] = useState(true),
    [captions, C] = useState(true);
  const [busy, F] = useState(""),
    [message, N] = useState(""),
    [progress, R] = useState(0),
    [result, O] = useState<ImportedVideo>(),
    [shots, Q] = useState<Shot[]>([]);
  const [revision, refresh] = useState(0),
    [saved, Y] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    abort = useRef<AbortController | null>(null),
    urls = useRef<string[]>([]);
  const base =
    endpoint + "?" + new URLSearchParams({ brandId: brand.id, product });
  const website =
    brand.websiteUrl?.replace(/^https?:\/\//, "").replace(/\/$/, "") || "";
  const local = (blob: Blob) => {
    const src = URL.createObjectURL(blob);
    urls.current.push(src);
    return src;
  };
  useEffect(
    () => () => {
      abort.current?.abort();
      urls.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );
  useEffect(() => {
    const c = new AbortController();
    fetch(base, { signal: c.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        L(await r.json());
      })
      .catch(() => {
        if (!c.signal.aborted)
          N("Could not load saved media. Try uploading a file.");
      });
    return () => c.abort();
  }, [base, revision]);
  const update = (value: string) => {
    S(value);
    Q([]);
    O(undefined);
    V("");
    Y(false);
  };
  const photos =
    kind === "Article"
      ? articlePhotos
      : Array.from({ length: library.count }, (_, i) => base + "&image=" + i);
  const plan = () => storyboard(script, seconds, brand.name, photos);
  const words = script.trim().split(/\s+/).filter(Boolean).length;
  const photoAt = (i: number, change: Partial<Shot>) => {
    Q(shots.map((s, j) => (i === j ? { ...s, ...change } : s)));
    O(undefined);
  };
  async function request(action: "article" | "voice" | "script") {
    const text = action === "article" ? url : script;
    const cost =
      action === "voice"
        ? CREDIT_COST.voiceover
        : action === "script"
          ? CREDIT_COST.textCampaign
          : 0;
    if (text.trim().length < 4) {
      N("Enter the source first.");
      return;
    }
    if (
      cost &&
      !confirm(
        "Send the text to OpenAI and spend " +
          cost +
          " credits for this " +
          action +
          "?",
      )
    )
      return;
    F(action);
    N("");
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandId: brand.id,
          text,
          action,
          seconds,
          voice: speaker,
          accent,
          expectedCredits: cost,
          requestId: crypto.randomUUID(),
        }),
      });
      if (!res.ok) throw Error((await res.json()).error || "Request failed");
      if (action === "voice") {
        V(local(await res.blob()));
        O(undefined);
        N("Review the AI narration. Disclose synthetic audio when required.");
      } else {
        const data = await res.json();
        if (kind === "Question" && !title) T(text.slice(0, 160));
        update(data.text);
        if (action === "article") {
          setArticlePhotos(
            (data.photos || []).map(
              (u: string) =>
                base + "&image=article&article=" + encodeURIComponent(u),
            ),
          );
          if (!title)
            T(
              data.text
                .split(/[.!?]/)[0]
                .split(/\s+/)
                .slice(0, 10)
                .join(" ")
                .slice(0, 160),
            );
        }
        N("Check the wording and facts before creating your video.");
      }
    } catch (e) {
      N(e instanceof Error ? e.message : "Could not complete the request.");
    } finally {
      F("");
    }
  }
  async function produce() {
    if (words > seconds * 3.2) {
      N(
        "Too much text to read comfortably. Shorten the script or increase the duration.",
      );
      return;
    }
    if (words < 4 || !title.trim()) {
      N("Add a title and at least four words of script.");
      return;
    }
    if (mode !== "Economy" && !presenter) {
      N("Select or upload a presenter clip first.");
      return;
    }
    if (
      !voice &&
      mode === "Economy" &&
      !confirm("Export with on-screen text only, without sound?")
    )
      return;
    const controller = new AbortController();
    abort.current = controller;
    requestAnimationFrame(() =>
      canvas.current?.scrollIntoView({ block: "center" }),
    );
    const parts = shots.length ? shots : plan();
    Q(parts);
    O(undefined);
    Y(false);
    F("export");
    R(0);
    N("");
    try {
      const file = await render(
        {
          brand: brand.name,
          website,
          logo: logo && library.logo ? base + "&image=logo" : "",
          seconds,
          wide,
          color: safeColor(brand.primaryColor || "", "#116759"),
          shots: parts,
          presenter: mode === "Economy" ? "" : presenter,
          voice,
          premium: mode === "Premium",
          captions,
        },
        canvas.current!,
        controller.signal,
        R,
      );
      O({
        file,
        title: title.trim(),
        caption: [
          title.trim(),
          kind === "Article" && url.startsWith("https://")
            ? url
            : brand.websiteUrl,
        ]
          .filter(Boolean)
          .join("\n\n"),
      });
    } catch (e) {
      N(e instanceof Error ? e.message : "Export failed.");
    } finally {
      F("");
    }
  }
  return (
    <>
      <fieldset disabled={!!busy || !!result} className={css.editor}>
        <section>
          <h2>1 · Start with a source</h2>
          <div className={css.row}>
            {["Article", "Question", "Product"].map((k) => (
              <button
                type="button"
                aria-pressed={kind === k}
                key={k}
                onClick={() => {
                  K(k);
                  setArticlePhotos([]);
                  P("");
                  L({ ...library, count: 0 });
                  U("");
                  Q([]);
                  N("");
                }}
              >
                {k}
              </button>
            ))}
          </div>
          {kind === "Article" && (
            <>
              <label>
                Article URL on {website || "your website"}
                <input
                  type="url"
                  placeholder="https://…"
                  value={url}
                  onChange={(e) => {
                    U(e.target.value);
                    setArticlePhotos([]);
                    Q([]);
                  }}
                />
              </label>
              <button onClick={() => request("article")}>
                Import article text
              </button>
            </>
          )}
          {kind === "Product" && (
            <label>
              Product
              <select
                value={product}
                onChange={(e) => {
                  const p = brand.products.find((x) => x.id === e.target.value);
                  P(p?.id || "");
                  T(p?.name.slice(0, 160) || "");
                  update([p?.name, p?.description].filter(Boolean).join(". "));
                  L({ ...library, count: 0 });
                }}
              >
                <option value="">
                  Choose a saved product or enter details below
                </option>
                {brand.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Video title
            <input
              maxLength={160}
              value={title}
              onChange={(e) => T(e.target.value)}
              placeholder="What should viewers learn?"
            />
          </label>
          <label>
            {kind === "Question"
              ? "Question or finished answer"
              : "Article, product details or finished script"}
            <textarea
              rows={8}
              maxLength={16000}
              value={script}
              onChange={(e) => update(e.target.value)}
              placeholder="Paste your script here. For a question, use Write script to generate an answer."
            />
          </label>
          <p>
            {words} words · Aim for about {Math.round(seconds * 2.15)} words.
            The text above becomes your final narration.
          </p>
          <button onClick={() => request("script")}>
            Write script · {CREDIT_COST.textCampaign} credits
          </button>
        </section>
        <section>
          <h2>2 · Choose the production</h2>
          <div className={css.row}>
            {["Economy", "Professional", "Premium"].map((m) => (
              <button key={m} aria-pressed={mode === m} onClick={() => M(m)}>
                {m}
              </button>
            ))}
          </div>
          <p>
            {mode === "Economy"
              ? "Photos, diagrams and captions with optional narration."
              : mode === "Professional"
                ? "Open with a presenter, then show supporting scenes."
                : "Open with the presenter alone, followed by separate product shots and text cards."}
          </p>
          <div className={css.row}>
            <label>
              Duration
              <select
                value={seconds}
                onChange={(e) => {
                  D(+e.target.value);
                  Q([]);
                }}
              >
                {[15, 30, 45, 60, 75, 90, 108, 120, 150, 180].map((d) => (
                  <option key={d} value={d}>
                    {d} seconds
                  </option>
                ))}
              </select>
            </label>
            <label>
              Format
              <select
                value={wide ? "wide" : "vertical"}
                onChange={(e) => W(e.target.value === "wide")}
              >
                <option value="vertical">9:16 · Reels, Shorts, Stories</option>
                <option value="wide">16:9 · Landscape</option>
              </select>
            </label>
          </div>
          {mode !== "Economy" && (
            <>
              <a
                href={
                  "/extras?from=video-studio&brand=" +
                  encodeURIComponent(brand.id) +
                  "&mode=" +
                  mode.toLowerCase()
                }
                target="_blank"
                rel="noreferrer"
              >
                Create a{" "}
                {mode === "Premium" ? "multi-shot demo" : "talking presenter"}{" "}
                ↗
              </a>
              <p>
                Opens a separate tab. Review the credit cost there. Refresh
                saved clips when finished.
              </p>
              <button onClick={() => refresh(revision + 1)}>
                Refresh saved clips
              </button>
              <label>
                Saved presenter
                <select
                  value={presenter.startsWith("/") ? presenter : ""}
                  onChange={(e) => H(e.target.value)}
                >
                  <option value="">Choose a clip</option>
                  {library.clips.map((c) => (
                    <option key={c.id} value={"/api/video/media/" + c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Or upload a presenter video
                <input
                  type="file"
                  accept="video/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) H(local(f));
                  }}
                />
              </label>
              {presenter && (
                <>
                  <video controls src={presenter} />
                  <p>
                    {voice
                      ? "A separate voice uses a still opening portrait to avoid mismatched lip movements. Remove the narration to use the moving presenter with the original audio."
                      : "The presenter opens alone with the original audio. Text and graphics follow on separate cards."}
                  </p>
                </>
              )}
              <p>
                Use a full-length talking clip for synchronized speech. Separate
                narration replaces the clip’s audio.
              </p>
            </>
          )}
          <h3>Narration</h3>
          <div className={css.row}>
            <label>
              Voice
              <select value={speaker} onChange={(e) => A(e.target.value)}>
                {["nova", "alloy", "echo", "onyx", "shimmer", "fable"].map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
            </label>
            <label>
              Delivery
              <select value={accent} onChange={(e) => B(e.target.value)}>
                {[
                  "Natural",
                  "American",
                  "British",
                  "Australian",
                  "Spanish",
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </div>
          <button onClick={() => request("voice")}>
            Generate AI voice · {CREDIT_COST.voiceover} credits
          </button>
          <label>
            Or use a recording
            <input
              type="file"
              accept="audio/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) V(local(f));
              }}
            />
          </label>
          {voice && (
            <>
              <audio controls src={voice} />
              <a href={voice} download="narration">
                Download narration
              </a>{" "}
              <button onClick={() => V("")}>Remove audio</button>
            </>
          )}
        </section>
        <section className={css.full}>
          <h2>3 · Arrange scenes</h2>
          <p>
            Opening, supporting visuals and closing. Add a photo or muted clip
            to replace any card. Changing the script or duration resets scenes.
          </p>
          <div className={css.row}>
            <button disabled={words < 4} onClick={() => Q(plan())}>
              {shots.length ? "Rebuild scenes" : "Plan scenes"}
            </button>
            <label>
              <input
                type="checkbox"
                checked={captions}
                onChange={(e) => C(e.target.checked)}
              />{" "}
              Captions
            </label>
            {library.logo && (
              <label>
                <input
                  type="checkbox"
                  checked={logo}
                  onChange={(e) => G(e.target.checked)}
                />{" "}
                Brand logo
              </label>
            )}
          </div>
          <div className={css.grid}>
            {shots.map((shot, i) => (
              <article key={i + "-" + shot.start}>
                <small>
                  {Math.round(shot.start)}–{Math.round(shot.end)} s ·{" "}
                  {i === 0
                    ? "Opening"
                    : i === shots.length - 1
                      ? "Closing"
                      : "Scene " + (i + 1)}
                </small>
                {shot.src ? (
                  shot.clip ? (
                    <video controls src={shot.src} />
                  ) : (
                    <img alt={shot.title} src={shot.src} />
                  )
                ) : (
                  <strong>
                    {shot.graphic ? "Guitar diagram" : shot.title}
                  </strong>
                )}
                <label>
                  Card title (text-only cards)
                  <input
                    value={shot.title}
                    onChange={(e) => photoAt(i, { title: e.target.value })}
                  />
                </label>
                <p>Spoken script · {shot.text}</p>
                {captions && (
                  <label>
                    On-screen caption
                    <textarea
                      value={shot.caption ?? shot.text}
                      onChange={(e) => photoAt(i, { caption: e.target.value })}
                    />
                  </label>
                )}
                <input
                  aria-label={"Scene " + (i + 1) + " media"}
                  type="file"
                  accept="image/*,video/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f)
                      photoAt(i, {
                        src: local(f),
                        clip: f.type.startsWith("video/"),
                      });
                  }}
                />
                {shot.src && (
                  <button
                    onClick={() => photoAt(i, { src: undefined, clip: false })}
                  >
                    Use card
                  </button>
                )}
              </article>
            ))}
          </div>
          <button className={css.primary} onClick={produce}>
            Create video
          </button>
          <p>
            Local MP4 export is free. Keep this tab visible for {seconds}{" "}
            seconds. Save the finished file before leaving.
          </p>
        </section>
      </fieldset>
      {busy && (
        <p role="status">
          {busy === "export"
            ? "Recording · " + progress + "%"
            : "Preparing " + busy + "…"}
        </p>
      )}
      <canvas ref={canvas} hidden={busy !== "export"} />
      {busy === "export" && (
        <button onClick={() => abort.current?.abort()}>Cancel recording</button>
      )}
      {message && <p role="status">{message}</p>}
      {result && (
        <Output
          clip={result}
          brand={brand}
          clear={() => O(undefined)}
          saved={() => Y(true)}
        />
      )}
      {saved && (
        <p role="status">
          Saved for review.{" "}
          <a href="/extras">Open Your creations to approve and schedule</a>
        </p>
      )}
    </>
  );
}
function Output({
  clip,
  brand,
  clear,
  saved,
}: {
  clip: ImportedVideo;
  brand: Brand;
  clear: () => void;
  saved: () => void;
}) {
  const [url, set] = useState("");
  useEffect(() => {
    document
      .getElementById("import-video")
      ?.scrollIntoView({ block: "center" });
  }, []);
  useEffect(() => {
    const u = URL.createObjectURL(clip.file);
    set(u);
    return () => URL.revokeObjectURL(u);
  }, [clip]);
  return (
    <section>
      <h2>Your video</h2>
      <a href={url} download={clip.file.name}>
        Download MP4
      </a>
      <UploadReel
        incoming={clip}
        brandId={brand.id}
        brandName={brand.name}
        discard={clear}
        onSaved={saved}
      />
    </section>
  );
}
