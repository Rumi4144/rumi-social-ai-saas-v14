// Run after next build: verify deployable manifests, not just configuration text.
const fs = require('node:fs');
const path = require('node:path');
function verifyPublishingTraces(root = path.resolve(__dirname, '..')) {
  for (const route of ['api/publishing/now', 'api/publishing/queue', 'api/cron/publish']) {
    const trace = path.join(root, '.next/server/app', route, 'route.js.nft.json');
    const manifest = JSON.parse(fs.readFileSync(trace, 'utf8'));
    const binary = (manifest.files || []).map(file => path.resolve(path.dirname(trace), file)).find(file => file.endsWith('/node_modules/@ffmpeg-installer/linux-x64/ffmpeg'));
    if (!binary || !fs.statSync(binary).isFile() || !(fs.statSync(binary).mode & 0o111)) {
      throw Error(`TikTok encoder missing or not executable in ${route} deployment trace. Install optional dependencies and rebuild.`);
    }
  }
}
module.exports = { verifyPublishingTraces };
if (require.main === module) { verifyPublishingTraces(); console.log('Publishing deployment traces include the executable TikTok encoder.'); }
