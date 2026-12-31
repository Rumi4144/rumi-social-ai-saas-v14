const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(path, dependencies = {}) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, {
    module, exports: module.exports, require: (name) => name in dependencies ? dependencies[name] : require(name),
    Response, URL, Uint8Array, Buffer, process: { env: { OPENAI_API_KEY: "fixture" } },
  });
  return module.exports;
}
const pronunciation = load("lib/education/pronunciation.ts");
const plan = load("lib/education/plan.ts", {
  "./timing": load("lib/education/timing.ts"),
  "./video-visual": { diagram: () => undefined },
});
const guide = "flamenco = flah-MENG-koh\nFlamenco.to = flah-MENG-koh dot tee oh";

test("domain aliases match longest and consume spelled domain suffixes once", () => {
  for (const written of ["Flamenco.to", "Flamenco dot T O", "Flamenco dot tee oh", "FLAMENCO dot t-o"]) {
    const canonical = `Explore the flamenco tradition. Visit ${written}.`;
    const spoken = pronunciation.spokenScript(canonical, guide);
    assert.equal(spoken, "Explore the flah-MENG-koh tradition. Visit flah-MENG-koh dot tee oh.");
    assert.equal((spoken.match(/dot tee oh/g) || []).length, 1);
    assert.ok(!spoken.includes("dot T O"));
    assert.equal(canonical, `Explore the flamenco tradition. Visit ${written}.`);
  }
});

test("pronunciation is single-pass, bounded and respects word boundaries", () => {
  assert.equal(pronunciation.spokenScript("Rumi and Rumination", "Rumi = ROO-mee"), "ROO-mee and Rumination");
  assert.equal(pronunciation.spokenScript("Rumi", "Rumi = Flamenco.to\nFlamenco.to = another word"), "Flamenco.to");
  assert.equal(pronunciation.spokenScript("Keep this text", ""), "Keep this text");
  for (const invalid of ["missing separator", "same = first\nSAME = second", "x".repeat(1201), Array.from({length: 13}, (_, i) => `word${i} = sound`).join("\n")]) {
    assert.throws(() => pronunciation.spokenScript("Text", invalid));
  }
});

function fixture({ fail = false } = {}) {
  const state = { calls: [], ledgers: [], transactions: 0 };
  const tx = {
    $queryRaw: async () => [],
    subscription: { findUnique: async () => ({ credits: 100 }), update: async () => ({ credits: 96 }) },
    job: { findFirst: async () => null },
    creditLedger: { findFirst: async () => null, create: async ({data}) => state.ledgers.push(data) },
  };
  const api = load("app/api/video-studio/route.ts", {
    "next/server": { NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } },
    "@/lib/auth/context": { tenantContext: async () => ({ role: "owner", organizationId: "organization" }) },
    "@/lib/http/errors": { apiError: () => ({ status: 500 }) },
    "@/lib/prisma": { prisma: {
      brand: { findFirst: async (query) => {
        assert.equal(query.where.organizationId, "organization");
        return query.where.id === "owned-brand" ? { id: "owned-brand", name: "Flamenco.to", products: [] } : null;
      } },
      $transaction: async (callback) => { state.transactions++; return callback(tx); },
    } },
    "@/lib/billing/trial": { assertTrialGenerationAccess: async () => {} },
    "@/lib/billing/admin-access": { accessRecordId: () => "access", readAccess: () => null, creationPackageSpec: () => ({ canGenerate: true }) },
    "@/lib/credits": { CREDIT_COST: { voiceover: 4, textCampaign: 3 } },
    "@/lib/weekly/service": {}, "@/lib/reels/public-fetch": {}, "@/lib/reels/product-photos": {},
    "@/lib/education/timing": {}, "@/lib/education/pronunciation": pronunciation,
    openai: class { constructor() { this.audio = { speech: { create: async (input) => {
      state.calls.push(input);
      if (fail) throw Error("provider failed");
      return { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
    } } }; } },
  });
  return { state, post: (body = {}) => api.POST({
    url: "https://app.test/api/video-studio", headers: new Headers({ origin: "https://app.test" }),
    json: async () => ({ brandId: "owned-brand", action: "voice", text: "Visit Flamenco dot T O.", seconds: 30,
      requestId: "f894db51-58c5-41c7-8652-b562b41f4cc3", expectedCredits: 4, voice: "nova", accent: "Natural", pronunciation: guide, ...body }),
  }) };
}

test("actual speech request gets aliases while the canonical caption source stays unchanged", async () => {
  const f = fixture();
  const script = "Explore the flamenco tradition. Visit Flamenco dot T O.";
  const response = await f.post({ text: script });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "audio/mpeg");
  assert.equal(f.state.calls[0].input, "Explore the flah-MENG-koh tradition. Visit flah-MENG-koh dot tee oh.");
  assert.equal(script, "Explore the flamenco tradition. Visit Flamenco dot T O.");
  const captions = plan.storyboard("Explore the flamenco tradition. Visit Flamenco.to.", 30, "Flamenco.to");
  assert.equal(captions.map((shot) => plan.captionAt(shot, shot.start)).join(" "), "Explore the flamenco tradition. Visit Flamenco.to.");
  assert.ok(captions.every((shot) => !plan.captionAt(shot, shot.start).includes("flah-MENG")));
  assert.equal(f.state.ledgers.length, 1);
  assert.equal(f.state.ledgers[0].delta, -4);
});

test("invalid or expanded overlong speech stops before charging or calling the provider", async () => {
  for (const body of [{ pronunciation: "bad guide" }, { text: "word ".repeat(700), pronunciation: "word = " + "expanded ".repeat(15) }]) {
    const f = fixture();
    assert.equal((await f.post(body)).status, 400);
    assert.equal(f.state.transactions, 0);
    assert.equal(f.state.calls.length, 0);
  }
});

test("failed provider calls remain failed and preserve the existing credit refund", async () => {
  const f = fixture({ fail: true });
  assert.equal((await f.post()).status, 502);
  assert.equal(f.state.calls.length, 1);
  assert.deepEqual(f.state.ledgers.map((entry) => entry.delta), [-4, 4]);
});
