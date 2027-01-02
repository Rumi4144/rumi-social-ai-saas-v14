export type Pronunciation = { written: string; spoken: string };

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A guide changes speech input only. Keep the original script for captions. */
export function pronunciationGuide(value = ""): Pronunciation[] {
  if (value.length > 1200) throw Error("Keep the pronunciation guide under 1,200 characters.");
  const lines = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length > 12) throw Error("Use at most 12 pronunciation rules.");
  const rules = lines.map((line) => {
    const match = line.match(/^(.+?)\s*(?:=|→)\s*(.+)$/);
    if (!match || match[1].trim().length > 80 || match[2].trim().length > 140)
      throw Error("Use one rule per line: written name = how it sounds.");
    return { written: match[1].trim(), spoken: match[2].trim() };
  });
  if (new Set(rules.map((rule) => rule.written.toLowerCase())).size !== rules.length)
    throw Error("Use each written name only once in the pronunciation guide.");
  return rules.sort((a, b) => b.written.length - a.written.length);
}

function variants(written: string) {
  const domain = written.match(/^([\p{L}\p{N}-]+)\.([a-z]{2,6})$/iu);
  if (!domain) return [escape(written)];
  const letters: Record<string, string> = { t: "(?:t|tee)", o: "(?:o|oh)" };
  const suffix = [...domain[2]].map((letter) => letters[letter.toLowerCase()] || escape(letter)).join("[\\s-]*");
  return [escape(written), escape(domain[1]) + "\\s+dot\\s+" + suffix];
}

export function spokenScript(script: string, guide = "") {
  const rules = pronunciationGuide(guide);
  if (!rules.length) return script;
  // One combined replacement prevents a short alias from rewriting a longer
  // domain alias, or a replacement from being processed for a second time.
  const alternatives = rules.flatMap((rule, index) => variants(rule.written).map((pattern) => ({ pattern, index })));
  const expression = new RegExp("(?<![\\p{L}\\p{N}])(?:" + alternatives.map((item) => "(" + item.pattern + ")").join("|") + ")(?![\\p{L}\\p{N}])", "giu");
  return script.replace(expression, (...args: unknown[]) => {
    const groups = args.slice(1, 1 + alternatives.length);
    const index = groups.findIndex((group) => group !== undefined);
    return rules[alternatives[index].index].spoken;
  });
}
