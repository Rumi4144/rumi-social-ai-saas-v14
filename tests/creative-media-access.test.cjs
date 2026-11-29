const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, mocks = {}) {
  const module = { exports: {} };
  const source = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } });
  vm.runInNewContext(outputText, {
    module, exports: module.exports,
    process: { env: { AUTH_SECRET: 'fixture-secret', NEXT_PUBLIC_APP_URL: 'https://rumisocialai.com' } },
    URL, Buffer, console, require: name => mocks[name] || require(name),
  });
  return module.exports;
}

const signer = load('lib/publishing/creative-media-url.ts');
const origin = 'https://rumisocialai.com';

test('provider delivery credentials expire and apply to one organization and route', () => {
  const source = '/api/media/creative';
  for (const platform of ['facebook', 'instagram', 'google_business']) {
    const url = new URL(signer.providerCreativeMediaUrl(platform, source, 'own'));
    assert.equal(url.pathname, source + '/publish');
    assert.equal(signer.signedCreativeOrganization(url), 'own');
    url.searchParams.set('organizationId', 'other');
    assert.equal(signer.signedCreativeOrganization(url), null);
  }
  const preview = signer.signCreativeMedia(new URL(source, origin), 'own');
  preview.pathname += '/publish';
  assert.equal(signer.signedCreativeOrganization(preview), null);
  const expired = signer.signCreativeMedia(new URL(source, origin), 'own', Date.now() - 1);
  assert.equal(signer.signedCreativeOrganization(expired), null);
  assert.equal(signer.providerCreativeMediaUrl('x', source, 'own'), source);
  assert.equal(signer.providerCreativeMediaUrl('instagram', 'https://other.test/api/media/creative', 'own'), 'https://other.test/api/media/creative');
});

test('saved creative preview requires workspace membership or a valid share credential', async () => {
  let workspace;
  const queries = [];
  const { GET } = load('app/api/media/[id]/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/publishing/creative-media-url': signer,
    '@/lib/auth/context': { tenantContext: async () => {
      if (!workspace) throw new Error('UNAUTHENTICATED');
      return { organizationId: workspace };
    } },
    '@/lib/prisma': { prisma: { mediaAsset: { findFirst: async ({ where }) => {
      queries.push(where.organizationId);
      return where.id === 'creative' && where.organizationId === 'own'
        ? { kind: 'social_creative', status: 'ready', url: 'data:image/jpeg;base64,YQ==' } : null;
    } } } },
  });
  const read = url => GET(new Request(url), { params: Promise.resolve({ id: 'creative' }) });
  const url = new URL('/api/media/creative', origin);
  assert.equal((await read(url)).status, 404);
  assert.equal(queries.length, 0);
  workspace = 'other';
  assert.equal((await read(url)).status, 404);
  workspace = 'own';
  assert.equal((await read(url)).status, 200);
  workspace = undefined;
  const shared = await read(signer.signCreativeMedia(url, 'own'));
  assert.equal(shared.status, 200);
  assert.equal(shared.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(queries, ['other', 'own', 'own']);
});
