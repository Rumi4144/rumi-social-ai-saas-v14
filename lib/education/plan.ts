import { scenes } from "./timing";
import { diagram } from "./video-visual";
export type Shot = {
  text: string;
  title: string;
  caption?: string;
  start: number;
  end: number;
  src?: string;
  clip?: boolean;
  graphic?: ReturnType<typeof diagram>;
};
export function storyboard(
  script: string,
  seconds: number,
  brand: string,
  photos: string[] = [],
): Shot[] {
  const clean = script.trim();
  if (!clean) return [];
  const parts = scenes(clean, seconds).filter((p) => p.words.length);
  return parts.map((p, i) => {
    const middle = i > 0 && i < parts.length - 1;
    const graphic = middle ? diagram(p.words, brand + " " + clean) : undefined;
    return {
      start: p.start,
      end: p.end,
      title: p.title,
      text: p.words.join(" "),
      graphic,
      src: !graphic && photos.length ? photos[i % photos.length] : undefined,
    };
  });
}
export function captionAt(shot: Shot, time: number) {
  const words = (shot.caption ?? shot.text).trim().split(/\s+/);
  const groups = Math.ceil(words.length / 7);
  const i = Math.min(
    groups - 1,
    Math.max(
      0,
      Math.floor(((time - shot.start) / (shot.end - shot.start)) * groups),
    ),
  );
  return words.slice(i * 7, i * 7 + 7).join(" ");
}

export function presenterEnd(
  firstEnd: number,
  duration: number,
  voiceOver: boolean,
) {
  return Math.min(firstEnd / 2, duration, voiceOver ? 3 : 12);
}
