"use client";
import { useEffect, useRef, useState } from "react";
import { CREDIT_COST } from "@/lib/credits";
import { storyboard, type Shot } from "@/lib/education/plan";
import { render } from "@/lib/education/render";
import { safeColor } from "@/lib/reels/timeline";
import { spokenScript } from "@/lib/education/pronunciation";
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
  const [working, setWorking] = useState(false);
  return (
    <main className={css.page}>
      <header>
        <div>
          <small>RUMI SOCIAL AI</small>
          <h1>Video Studio</h1>
          <p>Choose your photos, review the presenter and voice, then create.</p>
        </div>
        {brands.length > 1 ? (
          <label>
            Business
            <select
              value={brand.id}
              disabled={working}
              onChange={(e) => {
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
      <p>Each business keeps its own edit while this page is open. Reloading clears unsaved edits.</p>
      {brands.map((item) => (
        <div key={item.id} hidden={brand.id !== item.id}>
          <Editor brand={item} active={brand.id === item.id} onWork={setWorking} />
        </div>
      ))}
    </main>
  );
}
function Editor({ brand, active, onWork }: { brand: Brand; active: boolean; onWork: (working: boolean) => void }) {
  const [step, setStep] = useState(0);
  const [mode, M] = useState("Economy"),
    [kind, K] = useState("Product"),
    [seconds, D] = useState(30),
    [wide, W] = useState(false);
  const [title, T] = useState(""),
    [script, S] = useState(""),
    [product, P] = useState(""),
    [url, U] = useState("");
  const [articlePhotos, setArticlePhotos] = useState<string[]>([]);
  const [uploads, setUploads] = useState<string[]>([]);
  const [selectedPhotos, selectPhotos] = useState<string[]>([]);
  const [pronunciation, setPronunciation] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [audioStatus, setAudioStatus] = useState("");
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
  const pending = useRef(false);
  const stage = useRef<HTMLFieldSetElement>(null);
  const editorRoot = useRef<HTMLDivElement>(null);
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
    if (!active)
      editorRoot.current?.querySelectorAll<HTMLMediaElement>("audio,video").forEach((media) => media.pause());
  }, [active]);
  useEffect(() => {
    if (!active) return;
    const c = new AbortController();
    fetch(base, { signal: c.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!c.signal.aborted) L(data);
      })
      .catch(() => {
        if (!c.signal.aborted)
          N("Could not load saved media. Try uploading a file.");
      });
    return () => c.abort();
  }, [base, revision, active]);
  const changed = () => { O(undefined); Y(false); };
  const clearVoice = () => {
    V(""); setReviewed(false); changed();
    setAudioStatus("Narration needs a new preview after this change.");
  };
  const choosePresenter = (value: string) => {
    H(value); setReviewed(false); changed();
  };
  const update = (value: string) => {
    S(value);
    Q([]);
    O(undefined);
    V("");
    setReviewed(false);
    setAudioStatus("Script changed. Generate or upload a matching narration.");
    Y(false);
  };
  const availablePhotos =
    kind === "Article"
      ? articlePhotos
      : Array.from({ length: library.count }, (_, i) => base + "&image=" + i);
  const candidates = [...availablePhotos, ...uploads];
  const photos = selectedPhotos.filter((photo) => candidates.includes(photo));
  const plan = () => storyboard(script, seconds, brand.name, photos);
  const words = script.trim().split(/\s+/).filter(Boolean).length;
  const photoAt = (i: number, change: Partial<Shot>) => {
    Q(shots.map((s, j) => (i === j ? { ...s, ...change } : s)));
    O(undefined);
  };
  let speechPreview = script, pronunciationError = "";
  try { speechPreview = spokenScript(script, pronunciation); }
  catch (e) { pronunciationError = e instanceof Error ? e.message : "Check the pronunciation guide."; }
  const sourceReady = !!title.trim() && words >= 4 && (kind !== "Product" || photos.length > 0);
  const presenterReady = mode === "Economy" || !!presenter;
  const reviewReady = presenterReady && (!(voice || (mode !== "Economy" && presenter)) || reviewed);
  const go = (next: number) => {
    if (next > 0 && !sourceReady) { N("Add a title, script and at least one product photo."); return; }
    if (next > 1 && !reviewReady) { N("Choose a presenter if needed, then review the presenter and audio together."); return; }
    if (next > 2 && !shots.length) { N("Plan and review your scenes first."); return; }
    if (next !== step)
      editorRoot.current?.querySelectorAll<HTMLMediaElement>("audio,video").forEach((media) => media.pause());
    setStep(next); N("");
    requestAnimationFrame(() => stage.current?.focus());
  };
  const pickPhoto = (src: string, selected: boolean) => {
    selectPhotos((current) => selected ? [...current, src] : current.filter((photo) => photo !== src));
    Q([]); changed();
  };
  async function request(action: "article" | "voice" | "script") {
    if (pending.current) return;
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
    if (action === "voice") {
      try { spokenScript(script, pronunciation); }
      catch (e) { N(e instanceof Error ? e.message : "Check pronunciation rules."); return; }
    }
    pending.current = true;
    onWork(true);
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
          pronunciation,
          expectedCredits: cost,
          requestId: crypto.randomUUID(),
        }),
      });
      if (!res.ok) throw Error((await res.json()).error || "Request failed");
      if (action === "voice") {
        const audio = await res.blob();
        if (!audio.type.startsWith("audio/") || !audio.size) throw Error("No audio was returned. Try again.");
        V(local(audio));
        setReviewed(false);
        setAudioStatus("New narration is ready to listen to.");
        O(undefined);
        N("Listen for names and pronunciation before continuing.");
      } else {
        const data = await res.json();
        if (kind === "Question" && !title) T(text.slice(0, 160));
        update(data.text);
        if (action === "article") {
          selectPhotos([]);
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
      pending.current = false;
      onWork(false);
    }
  }
  async function produce() {
    if (pending.current) return;
    if (!sourceReady || !reviewReady || !shots.length) { N("Review the source, presenter, audio and scenes first."); return; }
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
    pending.current = true;
    onWork(true);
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
      pending.current = false;
      onWork(false);
    }
  }
  return (
    <div ref={editorRoot}>
      <nav className={css.steps} aria-label="Video creation steps">
        {["Source & photos", "Presenter & voice", "Scenes", "Review & create"].map((label, index) => (
          <button key={label} type="button" aria-current={step === index ? "step" : undefined}
            disabled={!!busy || !!result || (index > 0 && !sourceReady) || (index > 1 && !reviewReady) || (index > 2 && !shots.length)}
            onClick={() => go(index)}>{index + 1}. {label}</button>
        ))}
      </nav>
      <fieldset ref={stage} tabIndex={-1} disabled={!!busy || !!result} className={css.editor} aria-label={"Step " + (step + 1)}>
        <section className={css.full} hidden={step !== 0}>
          <h2>1 · Choose your source and photos</h2>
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
                  selectPhotos([]); setUploads([]); T(""); update("");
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
                  selectPhotos([]); setUploads([]);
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
          <h3>Product reference photos</h3>
          <p>Select the photos of this product that belong in the video. Only your selected photos are used.</p>
          <label>
            Upload photos
            <input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={(e) => {
              const files = Array.from(e.target.files || []);
              if (files.some((file) => !/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8000000)) {
                N("Use PNG, JPEG or WebP photos under 8 MB each."); return;
              }
              const added = files.slice(0, Math.max(0, 8 - uploads.length)).map(local);
              setUploads((current) => [...current, ...added]);
              selectPhotos((current) => [...current, ...added]); Q([]); changed();
            }} />
          </label>
          <div className={css.photos}>
            {candidates.map((src, i) => (
              <label key={src} className={selectedPhotos.includes(src) ? css.selectedPhoto : ""}>
                <img src={src} alt={"Reference photo " + (i + 1)} />
                <input type="checkbox" checked={selectedPhotos.includes(src)} onChange={(e) => pickPhoto(src, e.target.checked)} />
                Use photo {i + 1}
              </label>
            ))}
          </div>
          <p>{photos.length} selected · Product photos stay separate from other businesses.</p>
          <button className={css.primary} onClick={() => go(1)}>Continue to presenter & voice</button>
        </section>
        <section className={css.full} hidden={step !== 1}>
          <h2>2 · Review the presenter and voice</h2>
          <div className={css.row}>
            {["Economy", "Professional", "Premium"].map((m) => (
              <button key={m} aria-pressed={mode === m} onClick={() => { M(m); setReviewed(false); changed(); }}>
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
                  changed();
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
                onChange={(e) => { W(e.target.value === "wide"); changed(); }}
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
                  onChange={(e) => choosePresenter(e.target.value)}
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
                    if (f) choosePresenter(local(f));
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
                For a visibly talking presenter, use a clip with matching mouth movements and its own audio, and leave separate narration off. Adding a voiceover does not create lip sync.
              </p>
            </>
          )}
          <h3>Narration</h3>
          <div className={css.row}>
            <label>
              Voice
              <select value={speaker} onChange={(e) => { A(e.target.value); clearVoice(); }}>
                {["nova", "alloy", "echo", "onyx", "shimmer", "fable"].map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
            </label>
            <label>
              Delivery
              <select value={accent} onChange={(e) => { B(e.target.value); clearVoice(); }}>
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
          <label>
            Names and pronunciation (optional)
            <textarea value={pronunciation} maxLength={1200} rows={3}
              placeholder={"flamenco = flah-MENG-koh\nFlamenco.to = flah-MENG-koh dot tee oh"}
              onChange={(e) => { setPronunciation(e.target.value); clearVoice(); }} />
          </label>
          <p>One rule per line: written name = how it sounds. This changes generated speech only; captions keep the original spelling.</p>
          {pronunciationError && <p role="alert">{pronunciationError}</p>}
          {pronunciation.trim() && !pronunciationError && (
            <details><summary>Preview the text sent to the voice</summary><p>{speechPreview}</p></details>
          )}
          <button onClick={() => request("voice")}>
            Generate narration preview · {CREDIT_COST.voiceover} credits
          </button>
          <label>
            Or use a recording
            <input
              type="file"
              accept="audio/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) { V(local(f)); setReviewed(false); setAudioStatus("Your recording is ready to listen to."); changed(); }
              }}
            />
          </label>
          {voice && (
            <>
              <audio controls src={voice} />
              <a href={voice} download="narration">
                Download narration
              </a>{" "}
              <button onClick={clearVoice}>Remove audio</button>
            </>
          )}
          {audioStatus && <p role="status">{audioStatus}</p>}
          {(voice || (mode !== "Economy" && presenter)) && (
            <label className={css.reviewCheck}>
              <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
              I reviewed the presenter and audio, including names and pronunciation.
            </label>
          )}
          <div className={css.row}>
            <button onClick={() => go(0)}>Back</button>
            <button className={css.primary} onClick={() => go(2)}>Continue to scenes</button>
          </div>
        </section>
        <section className={css.full} hidden={step !== 2}>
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
          <div className={css.row}>
            <button onClick={() => go(1)}>Back</button>
            <button className={css.primary} onClick={() => go(3)}>Review before creating</button>
          </div>
        </section>
        <section className={css.full} hidden={step !== 3}>
          <h2>4 · Review and create</h2>
          <dl className={css.summary}>
            <div><dt>Business</dt><dd>{brand.name} · {website}</dd></div>
            <div><dt>Video</dt><dd>{title} · {seconds} seconds · {wide ? "16:9" : "9:16"}</dd></div>
            <div><dt>Visuals</dt><dd>{photos.length} selected photos · {shots.length} reviewed scenes</dd></div>
            <div><dt>Presenter</dt><dd>{mode === "Economy" ? "No presenter" : library.clips.find((clip) => presenter === "/api/video/media/" + clip.id)?.title || "Your uploaded presenter clip"}</dd></div>
            <div><dt>Audio</dt><dd>{voice ? "Reviewed narration" : mode !== "Economy" && presenter ? "Original presenter audio" : "Silent video"} · No automatic music</dd></div>
            <div><dt>Credits for this export</dt><dd><strong>0 credits</strong></dd></div>
          </dl>
          <p>AI script generation costs {CREDIT_COST.textCampaign} credits and narration costs {CREDIT_COST.voiceover} credits when you choose those actions. Reusing your media and exporting this video are free. Any new presenter generation shows its own cost in Presenter Studio.</p>
          <p>Keep this tab visible for {seconds} seconds during recording. Your video is ready only after the export finishes.</p>
          <div className={css.row}>
            <button onClick={() => go(2)}>Back to scenes</button>
            <button className={css.primary} onClick={produce}>Create {voice || (mode !== "Economy" && presenter) ? "" : "silent "}MP4 · 0 credits</button>
          </div>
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
    </div>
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
  const output = useRef<HTMLElement>(null);
  useEffect(() => {
    output.current?.scrollIntoView({ block: "center" });
  }, []);
  useEffect(() => {
    const u = URL.createObjectURL(clip.file);
    set(u);
    return () => URL.revokeObjectURL(u);
  }, [clip]);
  return (
    <section ref={output}>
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
