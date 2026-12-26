const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyPublishingTraces } = require('../scripts/verify-publishing-traces.cjs');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'publishing-traces-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const binary = path.join(root, 'node_modules/@ffmpeg-installer/linux-x64/ffmpeg');
  fs.mkdirSync(path.dirname(binary), { recursive: true }); fs.writeFileSync(binary, '#!/bin/sh\n'); fs.chmodSync(binary, 0o755);
  const traces = ['api/publishing/now', 'api/publishing/queue', 'api/cron/publish'].map(route => {
    const trace = path.join(root, '.next/server/app', route, 'route.js.nft.json');
    fs.mkdirSync(path.dirname(trace), { recursive: true });
    fs.writeFileSync(trace, JSON.stringify({ files: [path.relative(path.dirname(trace), binary)] })); return trace;
  });
  return { root, binary, traces };
}
test('deployment audit accepts an executable encoder in every publishing trace', t => {
  const f = fixture(t); assert.doesNotThrow(() => verifyPublishingTraces(f.root));
});
test('deployment audit rejects an encoder omitted from any serverless entrypoint', t => {
  const f = fixture(t); fs.writeFileSync(f.traces[1], JSON.stringify({ files: [] }));
  assert.throws(() => verifyPublishingTraces(f.root), /encoder missing/);
});
test('deployment audit rejects a traced encoder that cannot execute', t => {
  const f = fixture(t); fs.chmodSync(f.binary, 0o644);
  assert.throws(() => verifyPublishingTraces(f.root), /not executable/);
});
