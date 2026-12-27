// Protected portraits must be present in serverless functions, outside public assets.
const fs = require('node:fs');
const path = require('node:path');
function verifyPresenterTraces(root = path.resolve(__dirname, '..')) {
  const assets = [
    'private/presenters/flamenco-presenter.svg',
    'private/presenters/presenter-contact-sheet.svg',
    'public/presenters/extra-alex.png',
    'public/presenters/extra-morgan.png',
  ];
  for (const route of ['api/presenters/images/[id]', 'api/extras', 'api/video/presenter', 'api/ai-lab', 'api/ai-lab/upload', 'api/ai-lab/input-image']) {
    const trace = path.join(root, '.next/server/app', route, 'route.js.nft.json');
    const manifest = JSON.parse(fs.readFileSync(trace, 'utf8'));
    const included = new Set((manifest.files || []).map(file => path.resolve(path.dirname(trace), file)));
    for (const asset of assets) {
      if (!included.has(path.join(root, asset)) || !fs.statSync(path.join(root, asset)).isFile()) {
        throw new Error(`Presenter asset ${asset} missing from ${route} deployment trace.`);
      }
    }
  }
  for (const filename of ['flamenco-presenter.svg', 'presenter-contact-sheet.svg']) {
    if (fs.existsSync(path.join(root, 'public/presenters', filename))) throw new Error(`Restricted source ${filename} must not be public.`);
  }
}
module.exports = { verifyPresenterTraces };
if (require.main === module) { verifyPresenterTraces(); console.log('Protected presenter assets are included in server deployment traces.'); }
