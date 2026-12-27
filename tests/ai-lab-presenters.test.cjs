const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const root = path.resolve(__dirname, '..');
function load(file, mocks = {}, globals = {}, cache = new Map()) {
 const {'@/lib/http/errors':_legacyHttpErrors,...legacyTrial}=require('./helpers/legacy-trial.cjs');mocks={...legacyTrial,...mocks};
  file = path.resolve(root, file);
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} }; cache.set(file, module);
  const req = name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith('@/') || name.startsWith('.')) {
      const base = name.startsWith('@/') ? path.join(root, name.slice(2)) : path.resolve(path.dirname(file), name);
      return load(base.endsWith('.ts') ? base : base + '.ts', mocks, globals, cache);
    }
    return require(name);
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText,
    { module, exports: module.exports, require: req, process, console, URL, Request, Response, Headers, Error, Buffer, Uint8Array, AbortSignal, fetch: async () => assert.fail('Unexpected network request'), ...globals }, { filename: file });
  return module.exports;
}
const reply = { NextResponse: { json: (body, options = {}) => ({ body, status: options.status || 200 }) } };
const oldPrivate = process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS;
process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS = 'rumi';
test.after(() => { if (oldPrivate === undefined) delete process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS; else process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS = oldPrivate; });
const requestId = '12345678-1234-4234-8234-123456789abc';
function fixture() {
  const state = { org: 'customer', plan: 'starter', status: 'active', jobs: new Map(), assets: new Map(), events: [], transactionPlan: null };
  const asset = (id, meta = {}) => ({ id, organizationId: state.org, kind: 'ai_lab_input', status: 'ready', createdAt: new Date(), url: 'https://input.test/' + id, metadata: { kind: id === 'audio' ? 'audio' : 'image', ...meta } });
  for (const id of ['product', 'audio', 'custom']) state.assets.set(id, asset(id));
  const matches = (item, where) => item && (!where.id || item.id === where.id) && (!where.organizationId || item.organizationId === where.organizationId) && (!where.type || item.type === where.type) && (!where.status || (where.status.in ? where.status.in.includes(item.status) : item.status === where.status)) && (!where.createdAt?.gt || item.createdAt > where.createdAt.gt) && (!where.createdAt?.gte || item.createdAt >= where.createdAt.gte);
  const db = {
    subscription: { findUnique: async q => { assert.equal(q.where.organizationId, state.org); return { plan: state.plan, status: state.status }; } },
    contentItem: { findFirst: async () => ({ id: 'post' }) },
    job: {
      findFirst: async q => [...state.jobs.values()].find(j => matches(j, q.where)) || null,
      findMany: async q => [...state.jobs.values()].filter(j => matches(j, q.where)),
      create: async q => { const job = { id: q.data.id || 'quote-' + state.jobs.size, createdAt: new Date(), ...q.data }; state.events.push('job:' + job.type); state.jobs.set(job.id, job); return job; },
      updateMany: async q => { const job = state.jobs.get(q.where.id); if (!matches(job, q.where)) return { count: 0 }; state.events.push('claim'); Object.assign(job, q.data); return { count: 1 }; },
      update: async q => Object.assign(state.jobs.get(q.where.id), q.data),
    },
    mediaAsset: {
      findFirst: async q => { const a = state.assets.get(q.where.id); return a && a.organizationId === q.where.organizationId ? a : null; },
      findMany: async q => [...state.assets.values()].filter(a => a.organizationId === q.where.organizationId && a.kind === q.where.kind && a.status === q.where.status && (!q.where.createdAt?.gt || a.createdAt > q.where.createdAt.gt) && (!q.where.id || q.where.id.in.includes(a.id))),
      upsert: async q => { if (!state.assets.has(q.where.id)) { state.events.push('cache'); state.assets.set(q.where.id, { createdAt: new Date(), ...q.create }); } return state.assets.get(q.where.id); },
    },
  };
  db.$transaction = async fn => { if (state.transactionPlan) state.plan = state.transactionPlan; const before = structuredClone(state.jobs); try { return await fn(db); } catch (e) { state.jobs = before; throw e; } };
  const images = { presenterImage: async id => Buffer.from('canonical:' + id), identifyCatalogImage: async bytes => bytes.toString().startsWith('catalog:') ? bytes.toString().slice(8) : undefined };
  const mocks = {
    'server-only': {}, 'next/server': reply, '@/lib/prisma': { prisma: db },
    './images': images, '@/lib/presenter/images': images,
    '@/lib/auth/context': { tenantContext: async () => ({ organizationId: state.org, role: 'superadmin', isSuperAdmin: true }) },
    '@/lib/ai-lab/presenter-media': { uploadPresenterImage: async image => { state.events.push('upload'); return 'https://provider.test/' + Buffer.from(image.split(',')[1], 'base64').toString(); } },
    '@/lib/reels/public-fetch': { fetchPublicBytes: async url => { state.events.push('read'); return { bytes: Buffer.from(url.includes('/catalog-') ? 'catalog:' + url.split('/catalog-')[1] : 'device-photo'), contentType: 'image/jpeg' }; } },
    '@/lib/ai-lab/providers': { labQuote: async (_input, media) => { if (media) assert.match(media.image, /^https:\/\//); state.events.push('price'); state.lastMedia = media; return .01; }, labSubmit: async (_input, media) => { assert.match(media.image, /^https:\/\//); state.events.push('submit'); state.lastMedia = media; return { taskId: 'paid-task' }; }, LabProviderError: class extends Error {} },
    '@/lib/ai-lab/jobs': { labJobId: (org, id) => org + id, labSummary: job => ({ id: job.id, status: job.status }), labRefresh: async job => { state.events.push('refresh-paid'); return job; } },
  };
  const catalog = load('lib/ai-lab/catalog.ts'); mocks['@/lib/ai-lab/catalog'] = { ...catalog, labConfigured: () => true };
  const cache = new Map(), api = load('app/api/ai-lab/route.ts', mocks, {}, cache);
  const helpers = load('lib/ai-lab/presenters.ts', mocks, {}, cache);
  const core = load('lib/presenter/catalog.ts', mocks, {}, cache);
  const input = { model: 'holding', prompt: 'A natural product presenter in daylight.', productAssetId: 'product' };
  const post = body => api.POST({ json: async () => ({ organizationId: state.org, ...body }) });
  const quote = (presenterId, patch = {}) => post({ action: 'quote', ...(presenterId ? { presenterId } : {}), input: { ...input, ...patch } });
  const generate = (quoteId, presenterId) => post({ action: 'generate', requestId, acknowledge: true, quoteId, ...(presenterId ? { presenterId } : {}) });
  return { state, db, mocks, api, helpers, core, asset, input, post, quote, generate };
}

test('private and higher-tier IDs are denied for a superadmin in another workspace before upload, quote or reservation', async () => {
  for (const id of ['lucia', 'jamie', 'notreal']) {
    const f = fixture(), result = await f.quote(id);
    assert.equal(result.status, 403, id); assert.equal(result.body.code, 'PRESENTER_NOT_ALLOWED');
    assert.equal(f.state.jobs.size, 0); assert.deepEqual(f.state.events, []);
  }
});
test('each paid tier resolves its entitled gallery choice server-side and reuses a protected provider upload for submit', async () => {
  for (const [plan, id] of [['starter', 'morgan'], ['creator', 'casey'], ['business', 'reese'], ['agency', 'remy']]) {
    const f = fixture(); f.state.plan = plan;
    const q = await f.quote(id); assert.equal(q.status, 200, plan);
    assert.equal(f.state.jobs.get(q.body.quoteId).payload.presenterId, id);
    assert.match(f.state.lastMedia.image, /^https:\/\/provider.test\/canonical:/);
    assert.equal((await f.generate(q.body.quoteId, id)).status, 200);
    assert.equal(f.state.events.filter(v => v === 'upload').length, 1);
    assert.equal(f.state.events.filter(v => v === 'submit').length, 1);
    assert.equal(JSON.stringify(q).includes('provider.test'), false);
  }
});
test('private Lucia resolves only in the configured workspace and requests cannot select another workspace', async () => {
  const f = fixture(); f.state.org = 'rumi'; for (const a of f.state.assets.values()) a.organizationId = 'rumi';
  assert.equal((await f.quote('lucia')).status, 200);
  const foreign = fixture(); const result = await foreign.post({ action: 'quote', organizationId: 'rumi', presenterId: 'lucia', input: foreign.input });
  assert.equal(result.status, 409); assert.deepEqual(foreign.state.events, []);
});
test('downgrade rejects stale quotes before reservation, including a plan change during the transaction', async () => {
  for (const inside of [false, true]) {
    const f = fixture(); f.state.plan = 'creator'; const q = await f.quote('jamie'); assert.equal(q.status, 200);
    f.state.events.length = 0;
    if (inside) f.state.transactionPlan = 'starter'; else f.state.plan = 'starter';
    assert.equal((await f.generate(q.body.quoteId, 'jamie')).status, 403);
    assert.equal(f.state.jobs.get(q.body.quoteId).status, 'quoted');
    assert.equal(f.state.events.some(v => ['claim', 'submit', 'job:AI_LAB'].includes(v)), false);
  }
});
test('generate pins the server quote presenter and paid task replay/refresh stays usable after downgrade', async () => {
  const f = fixture(); f.state.plan = 'creator'; const q = await f.quote('jamie');
  assert.equal((await f.generate(q.body.quoteId, 'alex')).status, 409);
  assert.equal((await f.generate(q.body.quoteId, 'jamie')).status, 200);
  f.state.plan = 'starter';
  assert.equal((await f.generate(q.body.quoteId, 'jamie')).status, 200);
  assert.equal((await f.post({ action: 'refresh', jobId: f.state.org + requestId })).status, 200);
  assert.equal(f.state.events.filter(v => v === 'submit').length, 1);
});
test('explicit missing, foreign or expired presenter assets cannot fall back to a valid catalog ID', async () => {
  for(const model of ['holding','infinitetalk','kling','veo'])for(const unavailable of ['missing','foreign','expired']){
    const f=fixture(), prepared=f.asset('prepared',{source:'generated_holding',presenterId:'alex'});
    if(unavailable==='foreign')prepared.organizationId='other';
    if(unavailable==='expired')prepared.createdAt=new Date(Date.now()-7*86400000);
    if(unavailable!=='missing')f.state.assets.set('prepared',prepared);
    const input={model,imageAssetId:'prepared',...(['infinitetalk','kling'].includes(model)?{audioAssetId:'audio',productAssetId:undefined,productReviewed:true}:{})};
    const result=await f.quote('alex',input);assert.equal(result.status,422,model+'/'+unavailable);assert.equal(result.body.code,'LAB_INPUT_UNAVAILABLE');
    assert.equal(f.state.jobs.size,0);assert.deepEqual(f.state.events,[],'no upload, price, submit, or fallback');
  }
});
test('saved quotes reject a newly unavailable prepared asset before submit while already paid replay remains usable', async () => {
  for(const unavailable of ['missing','foreign','expired']){
    const f=fixture(), prepared=f.asset('prepared',{source:'generated_holding',presenterId:'alex'});f.state.assets.set('prepared',prepared);
    const input={model:'infinitetalk',imageAssetId:'prepared',audioAssetId:'audio',productAssetId:undefined,productReviewed:true};
    const q=await f.quote('alex',input);assert.equal(q.status,200);
    if(unavailable==='missing')f.state.assets.delete('prepared');
    if(unavailable==='foreign')prepared.organizationId='other';
    if(unavailable==='expired')prepared.createdAt=new Date(Date.now()-7*86400000);
    f.state.events.length=0;assert.ok((await f.generate(q.body.quoteId,'alex')).status>=400);
    assert.equal(f.state.jobs.get(q.body.quoteId).status,'quoted');assert.deepEqual(f.state.events,[]);
  }
  const paid=fixture();paid.state.assets.set('prepared',paid.asset('prepared',{source:'generated_holding',presenterId:'alex'}));
  const q=await paid.quote('alex',{model:'infinitetalk',imageAssetId:'prepared',audioAssetId:'audio',productAssetId:undefined,productReviewed:true});
  assert.equal(q.status,200);assert.equal((await paid.generate(q.body.quoteId,'alex')).status,200);
  paid.state.assets.clear();paid.state.events.length=0;assert.equal((await paid.generate(q.body.quoteId,'alex')).status,200);assert.deepEqual(paid.state.events,[]);
});
test('known catalog bytes cannot bypass entitlement through uploaded presenter or product reference slots', async () => {
  for (const input of [
    { model: 'holding', imageAssetId: 'catalog-lucia' },
    { model: 'flux', productAssetId: 'catalog-lucia' },
    { model: 'veo', veoMode: 'scene', productAssetId: 'catalog-lucia' },
    { model: 'infinitetalk', imageAssetId: 'catalog-lucia', audioAssetId: 'audio', productAssetId: undefined },
  ]) {
    const f = fixture(); f.state.assets.set('catalog-lucia', f.asset('catalog-lucia'));
    const result = await f.quote(undefined, input); assert.equal(result.status, 403, input.model);
    assert.equal(f.state.jobs.size, 0); assert.equal(f.state.events.some(v => ['price', 'submit', 'upload'].includes(v)), false);
  }
});
test('holding photos preserve catalog provenance and cannot create new videos after downgrade or relabeling', async () => {
  const f = fixture(); f.state.assets.set('prepared', f.asset('prepared', { source: 'generated_holding', presenterId: 'jamie', presenterIds: ['jamie'] }));
  const video = { model: 'infinitetalk', imageAssetId: 'prepared', audioAssetId: 'audio', productAssetId: undefined, productReviewed: true };
  assert.equal((await f.quote('jamie', video)).status, 403);
  assert.equal((await f.quote('alex', video)).status, 409);
  f.state.plan = 'creator'; const q = await f.quote('jamie', video); assert.equal(q.status, 200);
  assert.equal(f.state.jobs.get(q.body.quoteId).payload.presenterId, 'jamie');
  f.state.plan = 'starter'; assert.equal((await f.generate(q.body.quoteId, 'jamie')).status, 403);
  const product = fixture(); product.state.assets.set('prepared', product.asset('prepared', { source: 'generated_holding', presenterIds: ['lucia'] }));
  assert.equal((await product.quote(undefined, video)).status, 403);
});
test('legacy holding provenance is recovered from the owned job instead of trusting a new catalog ID', async () => {
  const f = fixture(); f.state.assets.set('prepared', f.asset('prepared', { source: 'generated_holding' }));
  f.state.jobs.set('prepared', { id: 'prepared', organizationId: f.state.org, type: 'AI_LAB', status: 'succeeded', createdAt: new Date(), payload: { model: 'holding', presenterId: 'jamie' } });
  const video = { model: 'infinitetalk', imageAssetId: 'prepared', audioAssetId: 'audio', productAssetId: undefined, productReviewed: true };
  assert.equal((await f.quote(undefined, video)).status, 403);
});
test('genuine device photos and audio remain usable while catalog requests in product-only mode are rejected', async () => {
  const f = fixture(); f.state.plan='business'; const q = await f.quote(undefined, { model: 'infinitetalk', imageAssetId: 'custom', audioAssetId: 'audio', productAssetId: undefined });
  assert.equal(q.status, 200); assert.equal((await f.generate(q.body.quoteId)).status, 200);
  assert.equal(f.state.lastMedia.image, 'https://input.test/custom'); assert.equal(f.state.events.includes('upload'), false);
  assert.equal((await fixture().quote('alex', { model: 'veo', veoMode: 'scene' })).status, 400);
});
test('custom presenter roles require active Business or Agency and cannot bypass through product upload or prepared photos', async () => {
  const input={model:'infinitetalk',imageAssetId:'custom',audioAssetId:'audio',productAssetId:undefined};
  for(const [plan,status] of [['starter','active'],['creator','active'],['business','trialing'],['agency','canceled']]){
    const f=fixture();f.state.plan=plan;f.state.status=status;assert.equal((await f.quote(undefined,input)).status,403);
    assert.equal(f.state.events.some(v=>['price','submit','upload'].includes(v)),false);assert.equal(f.state.jobs.size,0);
    assert.equal((await f.quote(undefined,{model:'flux',productAssetId:'custom'})).status,200,'product use stays available');
  }
  for(const plan of ['business','agency']){
    const f=fixture();f.state.plan=plan;const q=await f.quote(undefined,input);assert.equal(q.status,200);
    assert.equal(f.state.jobs.get(q.body.quoteId).payload.customPresenter,true);
    f.state.transactionPlan='creator';assert.equal((await f.generate(q.body.quoteId)).status,403);assert.equal(f.state.jobs.get(q.body.quoteId).status,'quoted');
  }
  const held=fixture();held.state.assets.set('prepared',held.asset('prepared',{source:'generated_holding',customPresenter:true}));
  assert.equal((await held.quote(undefined,{...input,imageAssetId:'prepared',productReviewed:true})).status,403);
  const product=fixture();assert.equal((await product.quote(undefined,{model:'veo',veoMode:'scene',productAssetId:'custom'})).status,200);
});
test('saved input choices and raw-image reads deny no-longer-entitled metadata while retaining saved jobs', async () => {
  const f = fixture(); f.state.assets.set('prepared', f.asset('prepared', { source: 'generated_holding', presenterId: 'jamie' }));
  const list = await f.api.GET(); assert.equal(list.status, 200); assert.equal(list.body.inputs.some(a => a.id === 'prepared'), false);
  const api = load('app/api/ai-lab/input-image/route.ts', f.mocks);
  assert.equal((await api.GET(new Request('https://rumi.test/api/ai-lab/input-image?assetId=prepared'))).status, 403);
});
test('import/completion identification rejects private or contact-sheet bytes and allows custom images', async () => {
  const f = fixture();
  await assert.rejects(f.helpers.identifyLabPresenterUpload(f.state.org, Buffer.from('catalog:lucia')), f.core.PresenterAccessError);
  await assert.rejects(f.helpers.identifyLabPresenterUpload(f.state.org, Buffer.from('catalog:contact-sheet')), f.core.PresenterAccessError);
  assert.equal(await f.helpers.identifyLabPresenterUpload(f.state.org, Buffer.from('a genuine device photo')), undefined);
  assert.equal(await f.helpers.identifyLabPresenterUpload(f.state.org, Buffer.from('catalog:alex')), 'alex');
});
test('raw upload completion and website imports enforce catalog identity before ready, while product uploads remain available', async () => {
  for(const action of ['import','complete'])for(const identity of ['lucia','alex','custom']){
    const f=fixture(), bytes=Buffer.from(identity==='custom'?'a device product photo':'catalog:'+identity), writes=[];
    const uploading=f.asset('upload');uploading.status='uploading';uploading.metadata={kind:'image',contentType:'image/jpeg',size:bytes.length};f.state.assets.set('upload',uploading);
    f.db.brand={findMany:async()=>[{websiteUrl:'https://brand.test'}]};f.db.mediaAsset.count=async()=>0;
    f.db.mediaAsset.create=async q=>{writes.push(q.data);return{id:'imported'};};f.db.mediaAsset.update=async q=>{writes.push(q.data);return q.data;};
    const mocks={...f.mocks,sharp:()=>({metadata:async()=>({format:'jpeg',width:10,height:10})}),
      '@/lib/reels/public-fetch':{fetchPublicBytes:async()=>({bytes,contentType:'image/jpeg'})},
      '@/lib/ai-lab/providers':{labUploadTicket:async()=>{f.state.events.push('ticket');return{download_url:'https://provider.test/image.jpg',upload:{url:'https://provider.test/put',headers:{}}};}}};
    const route=load('app/api/ai-lab/upload/route.ts',mocks,{process:{env:{WAVESPEED_API_KEY:'fixture'}},fetch:async()=>({ok:true})});
    const result=await route.POST({json:async()=>({action,organizationId:f.state.org,...(action==='import'?{url:'https://brand.test/photo.jpg'}:{assetId:'upload'})})});
    if(identity==='lucia'){assert.equal(result.status,403);assert.equal(writes.length,0);assert.equal(f.state.events.includes('ticket'),false);}
    else{assert.equal(result.status,200);assert.ok(writes.some(w=>w.status==='ready'));const saved=writes.find(w=>w.metadata);assert.equal(saved.metadata.presenterId,identity==='alex'?'alex':undefined);}
  }
});
test('completed holding output stores source presenter and custom provenance without rechecking already paid generation', async () => {
  for(const custom of [false,true]){
    let savedMetadata, savedJob;const job={id:'holding',organizationId:'customer',status:'running',updatedAt:new Date(0),payload:{model:'holding',taskId:'paid-task',estimateUsd:.01,...(custom?{customPresenter:true}:{presenterId:'jamie',presenterIds:['jamie']})}};
    const db={job:{updateMany:async()=>({count:1}),update:async q=>{savedJob={...job,...q.data};return savedJob;},findUniqueOrThrow:async()=>savedJob},mediaAsset:{upsert:async q=>{savedMetadata=q.create.metadata;}}};
    const {labRefresh,labSummary}=load('lib/ai-lab/jobs.ts',{
      '@/lib/prisma':{prisma:db},'@/lib/ai/ad-compositor':{},'@vercel/blob':{put:async()=>{}},'@/lib/video/mp4':{},
      './providers':{labPoll:async()=>({status:'ready',url:'https://provider.test/holding.jpg'})},
      '@/lib/reels/public-fetch':{fetchPublicBytes:async()=>({bytes:Buffer.from('saved purchased photo'),contentType:'image/jpeg'})},
    });
    await labRefresh(job);assert.equal(savedMetadata.source,'generated_holding');assert.equal(savedMetadata.customPresenter,custom?true:undefined);assert.equal(savedMetadata.presenterId,custom?undefined:'jamie');
    if(!custom){assert.deepEqual(Array.from(savedMetadata.presenterIds),['jamie']);assert.equal(labSummary(savedJob).presenterId,'jamie');}
  }
});
test('WaveSpeed catalog upload uses ticket, exact PUT bytes and verification; failures cannot return a provider input', async () => {
  for (const broken of [false, 'put', 'bytes']) {
    const effects = [], bytes = Buffer.from('canonical JPEG fixture');
    const { uploadPresenterImage } = load('lib/ai-lab/presenter-media.ts', {
      '@/lib/ai-lab/providers': { labUploadTicket: async (filename, size, type) => { effects.push('ticket'); assert.equal(filename, 'presenter.jpg'); assert.equal(size, bytes.length); assert.equal(type, 'image/jpeg'); return { download_url: 'https://provider.test/input.jpg', upload: { url: 'https://provider.test/put', headers: { 'Content-Type': type } } }; } },
      '@/lib/reels/public-fetch': { fetchPublicBytes: async () => { effects.push('verify'); return { contentType: 'image/jpeg', bytes: broken === 'bytes' ? Buffer.from('wrong') : bytes }; } },
    }, { fetch: async (_url, options) => { effects.push('put'); assert.equal(options.method, 'PUT'); assert.equal(options.redirect, 'error'); assert.ok(Buffer.from(options.body).equals(bytes)); return { ok: broken !== 'put' }; } });
    const run = () => uploadPresenterImage('data:image/jpeg;base64,' + bytes.toString('base64'));
    if (broken) await assert.rejects(run); else assert.equal(await run(), 'https://provider.test/input.jpg');
    assert.deepEqual(effects, broken === 'put' ? ['ticket', 'put'] : ['ticket', 'put', 'verify']);
  }
});
