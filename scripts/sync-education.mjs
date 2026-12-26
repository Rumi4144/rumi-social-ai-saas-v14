// Run from the Rumi project root with a reviewed ZoeSignals checkout.
// Keep these browser-safe modules in sync without exposing customer scripts across services.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const source = process.argv[2];
if (!source) throw Error("Pass the local ZoeSignals repository path.");
const read = (name) =>
  readFileSync(join(source, "src/lib", name + ".ts"), "utf8");
const plan = read("video-plan");
const groups = plan.match(/^export const groups=.*$/m)?.[0];
const timing = plan.match(/export function scenes\([\s\S]*?\n\}\n/)?.[0];
if (!groups || !timing)
  throw Error("Scene API changed. Review before syncing.");
writeFileSync("lib/education/timing.ts", groups + "\n" + timing);
writeFileSync("lib/education/video-visual.ts", read("video-visual"));
