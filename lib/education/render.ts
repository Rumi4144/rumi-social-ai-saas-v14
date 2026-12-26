import { presenterEnd, captionAt, type Shot } from "./plan";
import { wrappedLines, recorderMime } from "../reels/timeline";
import { resumeReelAudio } from "../reels/browser-audio";
import { assertMp4Video } from "../video/mp4";
type Media = HTMLImageElement | HTMLVideoElement;
type Film = {
  brand: string;
  website: string;
  logo: string;
  seconds: number;
  wide: boolean;
  color: string;
  shots: Shot[];
  presenter: string;
  voice: string;
  premium: boolean;
  captions: boolean;
};
function load(src: string, video = false): Promise<Media> {
  return new Promise((resolve, reject) => {
    const m = video ? document.createElement("video") : new Image();
    const fail = () =>
      reject(
        Error(
          "Media unavailable. Replace the clip, photo or logo and try again.",
        ),
      );
    const timeout = setTimeout(fail, 20000);
    const ready = () => {
      clearTimeout(timeout);
      resolve(m);
    };
    m.onerror = () => {
      clearTimeout(timeout);
      fail();
    };
    if (m instanceof HTMLVideoElement) {
      m.playsInline = true;
      m.muted = true;
      m.onloadeddata = ready;
      m.loop = true;
    } else m.onload = ready;
    m.crossOrigin = "anonymous";
    m.src = src;
  });
}
export async function render(
  f: Film,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const mime = recorderMime(
    (t) => MediaRecorder.isTypeSupported(t) && t.startsWith("video/mp4"),
  );
  if (!mime)
    throw Error("MP4 recording requires a recent Chrome or Safari browser.");
  const audio = new AudioContext();
  let stream: MediaStream | undefined, rec: MediaRecorder | undefined;
  const videos: HTMLVideoElement[] = [];
  let timer = 0;
  try {
    await resumeReelAudio(audio, signal);
    const dest = audio.createMediaStreamDestination();
    const intro = f.presenter
      ? ((await load(f.presenter, true)) as HTMLVideoElement)
      : undefined;
    if (intro) videos.push(intro);
    const logo = f.logo ? await load(f.logo) : undefined;
    const art = await Promise.all(
      f.shots.map(async (shot) => {
        if (shot.src) {
          const m = await load(shot.src, shot.clip);
          if (m instanceof HTMLVideoElement) videos.push(m);
          return m;
        }
        if (shot.graphic)
          return load(
            "data:image/svg+xml;charset=utf-8," +
              encodeURIComponent(shot.graphic.svg),
          );
      }),
    );
    const narration = f.voice || f.presenter;
    let source: AudioBufferSourceNode | undefined;
    if (narration) {
      const res = await fetch(narration, { signal });
      if (!res.ok) throw Error("Could not read narration.");
      const buffer = await audio
        .decodeAudioData(await res.arrayBuffer())
        .catch(() => {
          throw Error(
            "Add a separate narration track for a silent or unsupported presenter video.",
          );
        });
      const ratio = buffer.duration / f.seconds;
      if (ratio > 1.15)
        throw Error(
          "Narration is " +
            Math.ceil(buffer.duration) +
            " seconds. Increase duration or shorten the script.",
        );
      source = audio.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = Math.max(1, ratio);
      source.connect(dest);
      if (intro && !f.voice) intro.playbackRate = source.playbackRate.value;
    }
    if (signal.aborted) throw Error("Export cancelled.");
    const w = (canvas.width = f.wide ? 1920 : 1080),
      h = (canvas.height = f.wide ? 1080 : 1920);
    const g = canvas.getContext("2d")!;
    function fit(
      m: Media,
      x: number,
      y: number,
      width: number,
      height: number,
    ) {
      const mw = m instanceof HTMLVideoElement ? m.videoWidth : m.naturalWidth,
        mh = m instanceof HTMLVideoElement ? m.videoHeight : m.naturalHeight;
      const k = Math.min(width / mw, height / mh);
      if (mw && mh)
        g.drawImage(
          m,
          x + (width - mw * k) / 2,
          y + (height - mh * k) / 2,
          mw * k,
          mh * k,
        );
    }
    function label(
      text: string,
      y: number,
      size: number,
      lines: number,
      color = "#fffaf0",
      width = w * 0.83,
    ) {
      g.font = "600 " + size + "px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = color;
      const rows = wrappedLines(
        text,
        width,
        (t) => g.measureText(t).width,
        lines,
      );
      rows.forEach((row, i) =>
        g.fillText(
          row,
          w / 2,
          y + (i - (rows.length - 1) / 2) * size * 1.18,
          width,
        ),
      );
    }
    let active = -1;
    const opening = intro
      ? presenterEnd(
          f.shots[0].end,
          intro.duration / intro.playbackRate,
          !!f.voice,
        )
      : 0;
    function draw(t: number) {
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, f.color);
      grad.addColorStop(1, "#07191f");
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#04151b88";
      g.fillRect(0, 0, w, h);
      if (intro && t < opening) {
        if (
          !f.voice &&
          !intro.seeking &&
          Math.abs(intro.currentTime - t * intro.playbackRate) > 0.12
        )
          intro.currentTime = t * intro.playbackRate;
        fit(intro, 0, 0, w, h);
        return;
      }
      if (intro && !intro.paused) intro.pause();
      const end = f.shots[0].end;
      const sceneTime = t < end ? ((t - opening) * end) / (end - opening) : t;

      const i = Math.max(
          0,
          f.shots.findIndex((p) => p.end > t),
        ),
        shot = f.shots[i],
        last = i === f.shots.length - 1;
      const media = art[i];
      if (i !== active) {
        const old = art[active];
        if (old instanceof HTMLVideoElement) old.pause();
        if (media instanceof HTMLVideoElement)
          void media.play().catch(() => {});
        active = i;
      }
      if (logo) fit(logo, w * 0.045, h * 0.032, w * 0.13, h * 0.075);
      label(f.brand, h * 0.075, 38, 1, "#ffdda1", w * 0.6);
      if (media) {
        const zoom = shot.graphic
          ? 1
          : 1 + (0.055 * (sceneTime - shot.start)) / (shot.end - shot.start);
        g.save();
        g.translate(w / 2, h * 0.445);
        g.scale(zoom, zoom);
        fit(media, -w * 0.46, -h * 0.265, w * 0.92, h * 0.53);
        if (shot.graphic && !shot.src) {
          const k = Math.min((w * 0.92) / 1376, (h * 0.53) / 774);
          g.scale(k, k);
          g.translate(-688, -387);
          g.font = "bold 38px sans-serif";
          g.textAlign = "left";
          g.fillStyle = "#fff4df";
          for (const [text, x, y] of shot.graphic.labels)
            g.fillText(text, x, y);
        }
        g.restore();
      } else if (shot.title) label(shot.title, h * 0.43, f.wide ? 74 : 82, 4);
      const caption = captionAt(shot, sceneTime);
      if (f.captions && caption && (media || caption !== shot.title))
        label(caption, h * 0.795, f.wide ? 46 : 48, 3);
      label(f.website, h * 0.9, 34, 1, "#ffdda1");
      g.fillStyle = "#edbc77";
      g.fillRect(0, h - 9, (w * t) / f.seconds, 9);
    }
    draw(0);
    stream = canvas.captureStream(24);
    if (source)
      dest.stream.getAudioTracks().forEach((track) => stream!.addTrack(track));
    rec = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 3500000,
      audioBitsPerSecond: 128000,
    });
    const parts: Blob[] = [];
    if (intro && !f.voice) {
      intro.loop = false;
      await intro.play();
    }
    const file = await new Promise<File>((resolve, reject) => {
      const r = rec!;
      r.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      r.onerror = () =>
        reject(Error("Recording failed. Try Chrome or Safari."));
      r.onstop = () =>
        resolve(new File(parts, "Rumi-Video.mp4", { type: "video/mp4" }));
      signal.addEventListener(
        "abort",
        () => reject(Error("Export cancelled.")),
        { once: true },
      );
      r.start(1000);
      source?.start();
      const start = audio.currentTime;
      timer = window.setInterval(() => {
        if (document.hidden) {
          reject(
            Error(
              "Keep the editor visible throughout recording. Please retry.",
            ),
          );
          return;
        }
        const t = audio.currentTime - start;
        if (t >= f.seconds) {
          clearInterval(timer);
          r.stop();
          return;
        }
        try {
          draw(t);
          progress(Math.floor((100 * t) / f.seconds));
        } catch (e) {
          reject(e);
        }
      }, 1000 / 24);
    });
    if (file.size > 100000000)
      throw Error("Export exceeds 100 MB. Choose a shorter video.");
    assertMp4Video(new Uint8Array(await file.arrayBuffer()));
    return file;
  } finally {
    clearInterval(timer);
    if (rec?.state === "recording") rec.stop();
    stream?.getTracks().forEach((t) => t.stop());
    videos.forEach((v) => v.pause());
    await audio.close();
  }
}
