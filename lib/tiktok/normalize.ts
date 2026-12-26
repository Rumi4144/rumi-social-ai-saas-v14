import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { put } from "@vercel/blob";
import { videoBytes } from "@/lib/video/media";
import { assertMp4Video } from "@/lib/video/mp4";

export async function prepareTikTokCopy(asset: Parameters<typeof videoBytes>[0]) {
  const dir = await mkdtemp(join(tmpdir(), "tt-"));
  try {
    const source = await videoBytes(asset);
    if (source.contentType !== "video/mp4") throw new Error();
    const input = join(dir, "source.mp4"), output = join(dir, "post.mp4");
    await writeFile(input, source.bytes);
    const encoder = join(process.cwd(), "node_modules/@ffmpeg-installer/linux-x64/ffmpeg");
    await promisify(execFile)(encoder, [
      "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-threads", "2",
      "-f", "mov", "-i", input, "-map", "0:v:0", "-map", "0:a:0?",
      "-map_metadata", "-1", "-vf", "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2",
      "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-crf", "20",
      "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", output
    ], {timeout: 180000, killSignal: "SIGKILL"});
    if ((await stat(output)).size > 250_000_000) throw new Error();
    const bytes = await readFile(output);
    assertMp4Video(bytes);
    await put(`tiktok-cfr30/${asset.organizationId}/${asset.id}.mp4`, bytes, {
      access: "private", contentType: "video/mp4", addRandomSuffix: false,
      allowOverwrite: true, multipart: bytes.length > 5000000
    });
  } catch {
    throw new Error("Could not prepare a 30 FPS TikTok copy. Nothing was sent to TikTok.");
  } finally {
    await rm(dir, {recursive:true, force:true}).catch(() => {});
  }
}
