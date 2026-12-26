const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, mocks = {}, globals = {}) {
  const module = { exports: {} };
  const full = path.resolve(__dirname, '..', file);
  const js = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(js, {
    module, exports: module.exports,
    require: name => {
      if (name === '@/lib/extras/zoe') return load('lib/extras/zoe.ts');
      if (name in mocks) return mocks[name];
      throw new Error('Unexpected dependency: ' + name);
    },
    process: { env: {} }, URL, URLSearchParams, FormData, Blob, Response,
    console: { log() {}, error() {} }, ...globals,
  });
  return module.exports;
}

test('Facebook resolves relative creatives and exports without losing the revision or query', () => {
  const { facebookImageUrl } = load('lib/publishing/facebook-image.ts');
  for (const source of ['/api/media/saved', '/api/media/saved/publish', 'https://rumisocialai.com/api/media/saved']) {
    assert.equal(facebookImageUrl(source + '?v=2').href, 'https://rumisocialai.com/api/media/saved/publish?v=2');
  }
  assert.equal(facebookImageUrl('https://images.example/photo.jpg?revision=3').href, 'https://images.example/photo.jpg?revision=3');
  assert.equal(facebookImageUrl('https://other.example/api/media/saved').href, 'https://other.example/api/media/saved');
  const custom = load('lib/publishing/facebook-image.ts', {}, { process: { env: { NEXT_PUBLIC_APP_URL: 'https://preview.example' } } });
  assert.equal(custom.facebookImageUrl('/api/media/saved').href, 'https://preview.example/api/media/saved/publish');
  for (const source of ['javascript:alert(1)', 'file:///private/photo.jpg', 'https://user:password@example.com/photo.jpg']) {
    assert.throws(() => facebookImageUrl(source), /public HTTPS/);
  }
});

function provider(fetch) {
  return load('lib/publishing/providers.ts', {
    './tiktok': {}, './x': {}, './google-business': {}, './youtube-campaign': {},
    './facebook-video': { campaignVideoId: () => null },
    './instagram-video': {}, './instagram': {},
    './facebook-image': load('lib/publishing/facebook-image.ts'),
    '@/lib/security/crypto': { decryptSecret: () => JSON.stringify({ pageAccessToken: 'test-token', pageId: 'page' }) },
  }, { fetch });
}

test('Facebook uploads the saved relative JPEG and attaches it to exactly one verified feed post', async () => {
  for (const mediaUrl of ['/api/media/saved', '/api/media/saved/publish']) {
    const calls = [];
    const { publishToProvider } = provider(async (url, init = {}) => {
      url = String(url); calls.push({ url, init });
      if (url.startsWith('https://graph.facebook.com/v23.0/me?')) return Response.json({ id: 'page' });
      if (url === 'https://rumisocialai.com/api/media/saved/publish') {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 1]), { headers: { 'content-type': 'image/jpeg' } });
      }
      if (url.endsWith('/page/photos')) {
        assert.equal(init.body.get('published'), 'false');
        assert.equal(init.body.get('source').type, 'image/jpeg');
        assert.equal(init.body.get('source').size, 4);
        return Response.json({ id: 'photo' });
      }
      if (url.endsWith('/page/feed')) {
        assert.equal(init.body.get('message'), 'Approved caption');
        assert.equal(init.body.get('attached_media[0]'), '{"media_fbid":"photo"}');
        return Response.json({ id: 'page_post' });
      }
      if (url.includes('/page_post?')) return Response.json({ id: 'page_post', is_published: true, permalink_url: 'https://facebook.com/page_post', attachments: { data: [{}] } });
      throw new Error('Unexpected request: ' + url);
    });
    const result = await publishToProvider({ platform: 'facebook', token: 'encrypted', externalAccountId: 'page', caption: 'Approved caption', mediaUrl });
    assert.equal(result.ok, true);
    assert.equal(result.externalId, 'page_post');
    assert.equal(calls.filter(call => call.url.endsWith('/page/feed')).length, 1);
    assert.equal(calls.length, 5);
  }
});

test('An unavailable saved creative never stages a photo or sends a Facebook feed post', async () => {
  const { publishToProvider } = provider(async (url, init = {}) => {
    assert.notEqual(init.method, 'POST');
    return String(url).includes('/me?') ? Response.json({ id: 'page' }) : new Response('', { status: 404 });
  });
  const result = await publishToProvider({ platform: 'facebook', token: 'encrypted', externalAccountId: 'page', caption: 'Approved caption', mediaUrl: '/api/media/missing' });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'FACEBOOK_MEDIA_FETCH_FAILED_404');
});

test('Facebook keeps an accepted photo receipt when verification lags and never deletes it',async()=>{
 const methods=[];
 const api=provider(async(url,init={})=>{
  url=String(url);methods.push(init.method||'GET');
  if(url.includes('/me?'))return Response.json({id:'page'});
  if(url.includes('/api/media/'))return new Response(new Uint8Array([255,216,255,1]),{headers:{'content-type':'image/jpeg'}});
  if(url.endsWith('/photos'))return Response.json({id:'photo'});
  if(url.endsWith('/feed'))return Response.json({id:'accepted-post'});
  if(url.includes('/accepted-post?'))return Response.json({error:{message:'not visible yet'}},{status:503});
  throw Error('unexpected');
 });
 const result=await api.publishToProvider({platform:'facebook',token:'encrypted',externalAccountId:'page',caption:'Approved',mediaUrl:'/api/media/saved'});
 assert.equal(result.ok,false);assert.equal(result.needsReview,true);assert.equal(result.retryable,false);assert.equal(result.externalId,'accepted-post');assert.equal(methods.includes('DELETE'),false);
});
test('Facebook lost public-write responses require review rather than automatic retry',async()=>{
 const api=provider(async(url)=>String(url).includes('/me?')?Response.json({id:'page'}):Promise.reject(Error('timeout after posting')));
 const result=await api.publishToProvider({platform:'facebook',token:'encrypted',externalAccountId:'page',caption:'Approved'});
 assert.equal(result.needsReview,true);assert.equal(result.retryable,false);assert.match(result.error,/avoid a duplicate/);
});
test('Facebook public feed timeouts and server errors preserve receipts and require review', async () => {
  for (const status of [408, 500, 503, 504]) {
    for (const mediaUrl of [undefined, '/api/media/saved']) {
      const calls = [];
      const { publishToProvider } = provider(async (url, init = {}) => {
        url = String(url);
        calls.push({ url, method: init.method || 'GET' });
        if (url.includes('/me?')) return Response.json({ id: 'page' });
        if (url.includes('/api/media/')) {
          return new Response(new Uint8Array([255, 216, 255, 1]), { headers: { 'content-type': 'image/jpeg' } });
        }
        if (url.endsWith('/photos')) return Response.json({ id: 'staged-photo' });
        if (url.endsWith('/feed')) return Response.json({ id: 'possible-post' }, { status });
        throw Error('Unexpected request: ' + url);
      });
      const result = await publishToProvider({ platform: 'facebook', token: 'encrypted', externalAccountId: 'page', caption: 'Approved', mediaUrl });
      assert.equal(result.ok, false);
      assert.equal(result.needsReview, true);
      assert.equal(result.retryable, false);
      assert.equal(result.externalId, 'possible-post');
      assert.equal(result.code, status);
      assert.equal(calls.filter(call => call.url.endsWith('/feed')).length, 1);
      assert.equal(calls.some(call => call.method === 'DELETE'), false);
    }
  }
});

test('Facebook still surfaces a definitive feed rejection and cleans up the staged photo', async () => {
  const methods = [];
  const { publishToProvider } = provider(async (url, init = {}) => {
    url = String(url);
    methods.push(init.method || 'GET');
    if (url.includes('/me?')) return Response.json({ id: 'page' });
    if (url.includes('/api/media/')) return new Response(new Uint8Array([255, 216, 255, 1]));
    if (url.endsWith('/photos')) return Response.json({ id: 'staged-photo' });
    if (url.endsWith('/feed')) return Response.json({ error: { message: 'Invalid photo' } }, { status: 400 });
    if (url.includes('/staged-photo?')) return Response.json({ success: true });
    throw Error('Unexpected request: ' + url);
  });
  const result = await publishToProvider({ platform: 'facebook', token: 'encrypted', externalAccountId: 'page', caption: 'Approved', mediaUrl: '/api/media/saved' });
  assert.equal(result.ok, false);
  assert.equal(result.needsReview, undefined);
  assert.equal(result.error, 'Invalid photo');
  assert.equal(methods.filter(method => method === 'DELETE').length, 1);
});

test('Instagram lost image-publish response requires review rather than creating another post',async()=>{
 let writes=0;
 const api=load('lib/publishing/instagram.ts',{}, {AbortSignal,fetch:async(url)=>{
  url=String(url);
  if(url.includes('/me?'))return Response.json({id:'account'});
  if(url.startsWith('https://images.example'))return new Response(new Uint8Array([255,216,255,1]));
  if(url.endsWith('/account/media'))return Response.json({id:'container'});
  if(url.includes('/container?'))return Response.json({status_code:'FINISHED'});
  if(url.endsWith('/media_publish')){writes++;throw Error('connection lost after send');}
  throw Error('unexpected');
 }});
 const result=await api.publishInstagram({accessToken:'token',accountId:'account',caption:'Approved',mediaUrl:'https://images.example/photo.jpg'});
 assert.equal(writes,1);assert.equal(result.needsReview,true);assert.equal(result.retryable,false);
});
