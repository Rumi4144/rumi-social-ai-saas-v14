const test = require("node:test"),
  assert = require("node:assert/strict"),
  ts = require("typescript"),
  fs = require("fs");
function load(name) {
  const output = {};
  const src = fs.readFileSync("lib/education/" + name + ".ts", "utf8");
  new Function(
    "exports",
    "require",
    ts.transpileModule(src, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText,
  )(output, (n) => load(n.slice(2)));
  return output;
}
const { storyboard, captionAt } = load("plan");
test("educational scenes cover the duration without skipping words", () => {
  const text = Array.from({ length: 382 }, (_, i) => "w" + i).join(" ");
  for (const seconds of [15, 30, 60, 90, 108, 180]) {
    const shots = storyboard(text, seconds, "Studio", ["one", "two"]);
    assert.equal(shots[0].start, 0);
    assert.equal(shots.at(-1).end, seconds);
    assert.equal(shots.map((s) => s.text).join(" "), text);
    assert.equal(shots[1].src, "two");
    shots.forEach((p, i) => {
      if (i) assert.equal(p.start, shots[i - 1].end);
      assert.ok(captionAt(p, p.start));
      assert.ok(captionAt(p, p.end));
    });
  }
});
test("guitar diagrams respond to script context only", () => {
  const text =
    "Welcome today.\n\nCompare 650 and 640 mm scale length.\n\nLook at neck width and profile.\n\nSee our guide.";
  const shots = storyboard(text, 30, "Rumi Guitars");
  assert.equal(shots[1].graphic.labels[0][0], "650 mm");
  assert.match(shots[2].graphic.svg, /svg/);
  assert.equal(storyboard(text, 30, "Other")[1].graphic, undefined);
  assert.deepEqual(storyboard(" ", 30, "Other"), []);
});
test("captions are independent from narration and may be blank", () => {
  const shot = { start: 0, end: 10, text: "spoken words", caption: "640 mm" };
  assert.equal(captionAt(shot, 1), "640 mm");
  assert.equal(captionAt({ ...shot, caption: "" }, 1), "");
  assert.equal(shot.text, "spoken words");
});
test("opening reserves time for a separate card", () => {
  const { presenterEnd } = load("plan");
  assert.equal(presenterEnd(10, 60, false), 5);
  assert.equal(presenterEnd(10, 60, true), 3);
  assert.equal(presenterEnd(10, 2, false), 2);
});
