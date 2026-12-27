const test=require('node:test'),assert=require('node:assert/strict');
const {load}=require('./helpers/weekly-load.cjs');
class WeeklyError extends Error{constructor(m,status=400){super(m);this.status=status;}}
class LabProviderError extends Error{constructor(definitive){super('provider');this.definitive=definitive;}}
const ctx={organizationId:'org',userId:'user',role:'owner'},uuid='11111111-1111-4111-8111-111111111111';
const input={requestId:uuid,brandId:'brand',kind:'ad',brief:'Make music every day',expectedCredits:3};
function fixture(){
 let state={credits:100,subStatus:'active',plan:'starter',jobs:[],campaigns:[],items:[],assets:[],ledger:[],products:[],photos:[]},tail=Promise.resolve();
 const match=(r,w)=>Object.entries(w||{}).every(([k,v])=>k==='payload'?v.path.reduce((a,b)=>a?.[b],r.payload)===v.equals:k==='campaign'?v.brand.organizationId==='org':v&&typeof v==='object'&&!(v instanceof Date)?'in'in v?v.in.includes(r[k]):'lt'in v?r[k]<v.lt:'gte'in v?r[k]>=v.gte:JSON.stringify(r[k])===JSON.stringify(v):r[k]===v);
 const rows=(key,q)=>state[key].filter(r=>match(r,q.where));
 const create=(key,data)=>{assert.ok(!state[key].some(r=>r.id===data.id&&data.id));const r={id:key+state[key].length,organizationId:'org',status:'queued',result:null,error:null,createdAt:new Date(),updatedAt:new Date(),...data};state[key].push(r);return r;};
 const table=key=>({findFirst:async q=>rows(key,q)[0]||null,findUnique:async q=>rows(key,q)[0]||null,findUniqueOrThrow:async q=>{const r=rows(key,q)[0];assert.ok(r);return r;},findMany:async q=>rows(key,q),create:async q=>create(key,q.data),update:async q=>{const r=rows(key,q)[0];assert.ok(r);Object.assign(r,q.data,{updatedAt:new Date()});return r;},updateMany:async q=>{const rs=rows(key,q);rs.forEach(r=>Object.assign(r,q.data,{updatedAt:new Date()}));return{count:rs.length};},upsert:async q=>{const r=rows(key,q)[0];return r?Object.assign(r,q.update):create(key,q.create);}});
 const db={$queryRaw:async()=>[],job:table('jobs'),campaign:table('campaigns'),contentItem:table('items'),mediaAsset:table('assets'),creditLedger:table('ledger'),
  brand:{findFirst:async q=>q.where.organizationId==='org'&&q.where.id==='brand'?{id:'brand',name:'Rumi Guitars',products:state.products,websiteUrl:'https://brand.test'}:null},socialConnection:{findMany:async()=>[]},
  subscription:{findUnique:async()=>({credits:state.credits,status:state.subStatus,plan:state.plan,stripeSubscriptionId:state.stripeSub}),findUniqueOrThrow:async()=>({credits:state.credits}),updateMany:async q=>{if(q.where.organizationId!=='org'||state.credits<q.where.credits.gte||!q.where.status.in.includes(state.subStatus))return{count:0};state.credits-=q.data.credits.decrement;return{count:1};},update:async q=>{state.credits+=q.data.credits.increment;return{credits:state.credits};}},
 };
 db.$transaction=fn=>{const result=tail.then(async()=>{const old=structuredClone(state);try{return await fn(db);}catch(e){state=old;throw e;}});tail=result.catch(()=>{});return result;};
 const provider={submits:[],quotes:[],uploads:[],uploadFails:false,uploadUrl:'https://provider.test/saved-presenter.jpg',videoQuoteFails:false,mode:'ok',speechPrice:.02,videoPrice:.5,refresh:true};
 const mocks={'server-only':{},'@/lib/ai-lab/presenter-media':{uploadPresenterImage:async image=>{provider.uploads.push(image);if(provider.uploadFails)throw new Error('Upload interrupted');return provider.uploadUrl;}},'@/lib/prisma':{prisma:db},'@/lib/weekly/service':{WeeklyError,brandSources:async()=>state.photos},'@/lib/ai-lab/providers':{LabProviderError,labQuote:async(v,media)=>{provider.quotes.push({v,media});if(v.model==='infinitetalk'){if(provider.videoQuoteFails)throw new Error('Quote delayed');assert.ok(media.image.startsWith('https://'));assert.ok(state.assets.some(a=>a.kind==='extra_presenter_input'&&a.status==='ready'&&a.url===media.image)||media.image.endsWith('/presenters/extra-alex.png')||media.image.endsWith('/presenters/extra-morgan.png'));}return v.model==='speech'?provider.speechPrice:provider.videoPrice;},labSubmit:async(v,media)=>{provider.submits.push({v,media});if(provider.mode==='unknown')throw new LabProviderError(false);if(provider.mode==='failed')throw new LabProviderError(true);return{taskId:'provider-'+v.model};}},'@/lib/ai-lab/jobs':{labRefresh:async job=>{if(job.status==='running'&&provider.refresh){job.status='succeeded';if(job.id.endsWith('-speech'))create('assets',{id:job.id,kind:'ai_lab_input',status:'ready',url:'https://provider.test/audio.mp3'});else create('assets',{id:job.id,kind:'campaign_video',status:'ready',campaignId:job.payload.campaignId,contentItemId:job.payload.contentItemId,url:'/saved',metadata:{contentType:'video/mp4'}});}return job;}}};
 const cache=new Map(),service=load('lib/extras/service.ts',mocks,cache),presenter=load('lib/extras/presenter.ts',mocks,cache),labCatalog=load('lib/ai-lab/catalog.ts',mocks,cache);
 return{db,service,presenter,state:()=>state,provider,mocks,labCatalog};
}
const old={};for(const k of ['OPENAI_API_KEY','BLOB_READ_WRITE_TOKEN','WORKER_SECRET','WAVESPEED_API_KEY','RUNWAY_PRODUCTION_API_KEY']){old[k]=process.env[k];process.env[k]='test-only';}
test.after(()=>{for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});

test('extra ad is one branded draft, one debit and independent of the weekly allowance',async()=>{
 const f=fixture(),r=await f.service.prepareExtra(ctx,input),s=f.state();assert.equal(s.credits,97);assert.equal(s.ledger.length,1);assert.equal(s.ledger[0].reason,'extra_ad');
 assert.equal(s.jobs.filter(j=>j.type==='WEEKLY_PACK').length,0);const parent=s.jobs.find(j=>j.id===r.id),job=s.jobs.find(j=>j.type==='CREATE_EVERYTHING');
 assert.equal(parent.payload.slots.length,1);assert.equal(parent.payload.packCredits,3);assert.equal(job.payload.contentPlan.length,1);assert.equal(job.payload.days,1);assert.equal(job.payload.extraCreationId,r.id);assert.ok(job.payload.weeklySlots[0].layout.startsWith('weekly-'));assert.equal(job.payload.brandContext.approvalRequired,true);
});
test('double clicks and concurrent tabs cannot debit the same extra twice',async()=>{
 const f=fixture();const[a,b]=await Promise.all([f.service.prepareExtra(ctx,input),f.service.prepareExtra(ctx,input)]);assert.equal(a.id,b.id);assert.equal(f.state().credits,97);assert.equal(f.state().ledger.length,1);
 await assert.rejects(f.service.prepareExtra(ctx,{...input,brief:'Changed request'}),/already belongs/);
});
test('different requests compete atomically for the same monthly balance',async()=>{
 const f=fixture();f.state().credits=3;
 const rs=await Promise.allSettled([f.service.prepareExtra(ctx,input),f.service.prepareExtra(ctx,{...input,requestId:'22222222-2222-4222-8222-222222222222'})]);assert.equal(rs.filter(r=>r.status==='fulfilled').length,1);assert.equal(f.state().credits,0);assert.equal(f.state().campaigns.length,1);
});
test('server rejects viewer, foreign brand, inactive plan, wrong cost and insufficient balance before creating paid work',async()=>{
 for(const mode of ['viewer','foreign','inactive','cost','balance']){const f=fixture();if(mode==='inactive')f.state().subStatus='canceled';if(mode==='balance')f.state().credits=2;
 await assert.rejects(f.service.prepareExtra(mode==='viewer'?{...ctx,role:'viewer'}:ctx,{...input,...(mode==='foreign'?{brandId:'other'}:{}),...(mode==='cost'?{expectedCredits:1}:{})}));assert.equal(f.state().ledger.length,0);assert.equal(f.state().jobs.length,0);}
});
test('a reel requires the full seven credits, reserves preparation once, and queues three scene planning through the worker',async()=>{
 const f=fixture();f.state().credits=6;await assert.rejects(f.service.prepareExtra(ctx,{...input,kind:'reel',expectedCredits:7}),/7 available/);f.state().credits=7;
 const r=await f.service.prepareExtra(ctx,{...input,kind:'reel',expectedCredits:7});assert.equal(f.state().credits,4);const p=f.state().jobs.find(j=>j.id===r.id).payload;assert.equal(p.completionCredits,4);assert.equal(p.slots[0].kind,'motion_reel');assert.equal(p.slots[0].reelPhotoSource,'ai');
});
test('product identities are scoped to the selected brand and reels require distinct original photos',async()=>{
 const f=fixture();await assert.rejects(f.service.prepareExtra(ctx,{...input,productId:'foreign'}),/saved product/);
 f.state().products=[{id:'product',name:'Actual guitar',imageUrl:'https://brand.test/one.jpg',sourceUrl:'https://brand.test/product'}];f.state().photos=[{productName:'Actual guitar',imageUrl:'https://brand.test/one.jpg',sourceUrl:'https://brand.test/product'}];
 await assert.rejects(f.service.prepareExtra(ctx,{...input,productId:'product',kind:'reel',expectedCredits:7}),/three saved photos/);assert.equal(f.state().credits,100);
 const r=await f.service.prepareExtra(ctx,{...input,productId:'product'});const p=f.state().jobs.find(j=>j.id===r.id).payload;assert.equal(p.slots[0].productName,'Actual guitar');assert.equal(p.slots[0].sourceImageUrl,'https://brand.test/one.jpg');
});
const presenterInput={...input,kind:'presenter',presenter:'alex',brief:'Welcome to our guitar collection. Find a little inspiration today.',expectedCredits:30};
test('presenter resumes saved voice/video tasks and selects a private MP4 draft without approving or posting',async()=>{
 const f=fixture(),{id}=await f.service.prepareExtra(ctx,presenterInput);assert.equal(f.state().credits,70);f.state().items[0].mediaUrl=null;
 await Promise.all([f.presenter.advancePresenter('org',id),f.presenter.advancePresenter('org',id)]);await f.presenter.advancePresenter('org',id);
 assert.equal(f.provider.submits.length,2);assert.equal(f.provider.submits[0].v.prompt,presenterInput.brief);assert.equal(f.provider.submits[1].media.image,'https://provider.test/saved-presenter.jpg');
 assert.equal(f.state().items[0].status,'draft');assert.equal(f.state().items[0].mediaUrl,`/api/video/media/${id}-video`);assert.equal(f.state().jobs.find(j=>j.id===id).status,'succeeded');assert.equal(f.state().credits,70);
 await f.presenter.advancePresenter('org',id);assert.equal(f.provider.submits.length,2);
});
test('definitive presenter failure refunds once; foreign workspaces cannot run the task',async()=>{
 const f=fixture(),{id}=await f.service.prepareExtra(ctx,presenterInput);await assert.rejects(f.presenter.advancePresenter('foreign',id),/not found/);assert.equal(f.provider.submits.length,0);f.provider.mode='failed';
 await f.presenter.advancePresenter('org',id);await f.presenter.advancePresenter('org',id);assert.equal(f.state().credits,100);assert.equal(f.state().ledger.filter(l=>l.reason==='extra_presenter_refund').length,1);assert.equal(f.provider.submits.length,1);
});
test('ambiguous paid request is never resubmitted or silently refunded',async()=>{
 const f=fixture(),{id}=await f.service.prepareExtra(ctx,presenterInput);f.provider.mode='unknown';
 for(let n=0;n<3;n++)await f.presenter.advancePresenter('org',id);assert.equal(f.provider.submits.length,1);assert.equal(f.state().credits,70);assert.equal(f.state().jobs.find(j=>j.id===id).status,'attention');
});
test('an over-budget provider quote stops before video submission and restores the customer credits',async()=>{
 const f=fixture(),{id}=await f.service.prepareExtra(ctx,presenterInput);f.provider.videoPrice=1.01;
 await f.presenter.advancePresenter('org',id);assert.equal(f.provider.submits.length,1);assert.equal(f.provider.submits[0].v.model,'speech');assert.equal(f.state().credits,100);
});
test('route validates script bounds and same-origin mutation; user-supplied job types and prices cannot bypass the catalog',async()=>{
 const f=fixture(),calls=[];const api=load('app/api/extras/route.ts', {...f.mocks,'next/server':{NextResponse:{json:(body,options={})=>({body,status:options.status||200})}},'@/lib/auth/context':{tenantContext:async()=>ctx},'@/lib/extras/service':{prepareExtra:async(_,v)=>{calls.push(v);return{};}},'@/lib/http/errors':{apiError:()=>({status:500})}});
 const req=(body,origin='https://app.test')=>({url:'https://app.test/api/extras',headers:{get:()=>origin},json:async()=>body});
 for(const body of [{action:'create',...presenterInput,brief:'x'.repeat(181)},{action:'create',...presenterInput,brief:'a '.repeat(36)},{action:'create',...input,organizationId:'foreign'},{action:'create',...input,kind:'premium'}])assert.equal((await api.POST(req(body))).status,400);
 assert.equal((await api.POST(req({action:'create',...input},'https://foreign.test'))).status,403);assert.equal(calls.length,0);
 assert.equal((await api.POST(req({action:'create',...input}))).status,200);assert.equal(calls.length,1);
});

test('expired Admin access blocks new extras without spending saved credits', async()=>{
 const f=fixture(),before=f.state().credits;
 f.state().jobs.push({id:'admin-creation-access:org',organizationId:'org',type:'ADMIN_CREATION_ACCESS',status:'completed',payload:{duration:'week',startsAt:'2020-01-01T00:00:00Z',expiresAt:'2020-01-08T00:00:00Z'}});
 await assert.rejects(f.service.prepareExtra(ctx,input),/access has ended/);
 assert.equal(f.state().credits,before);assert.equal(f.state().campaigns.length,0);
});

test('legacy Alex and Morgan selection saves a server-resolved image without changing request replay',async()=>{
 for(const presenter of ['alex','morgan']){const f=fixture(),p={...input,kind:'presenter',presenter,expectedCredits:30};const r=await f.service.prepareExtra(ctx,p);const saved=f.state().jobs.find(j=>j.id===r.id);assert.equal(saved.payload.presenterId,presenter);assert.ok(saved.payload.characterImage.startsWith('data:image/jpeg;base64,'));assert.equal(f.state().credits,70);f.state().subStatus='canceled';const repeated=await f.service.prepareExtra(ctx,p);assert.equal(repeated.reused,true);assert.equal(f.state().ledger.length,1);}
});
test('tampered private or higher-tier presenter rejects inside transaction before any campaign or debit',async()=>{
 const old=process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS;process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS='some-other-workspace';
 try{for(const presenterId of ['lucia','remy']){const f=fixture();await assert.rejects(f.service.prepareExtra(ctx,{...input,kind:'presenter',presenterId,expectedCredits:30}),/included/);assert.equal(f.state().credits,100);assert.equal(f.state().ledger.length,0);assert.equal(f.state().campaigns.length,0);assert.equal(f.state().jobs.length,0);}}finally{if(old===undefined)delete process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS;else process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS=old;}
});
test('paid private presenter uses immutable saved image after owner config changes',async()=>{
 const old=process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS;process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS='org';
 try{const f=fixture(),p={...input,kind:'presenter',presenterId:'lucia',expectedCredits:30};const r=await f.service.prepareExtra(ctx,p);f.state().items[0].mediaUrl=null;const snapshot=f.state().jobs.find(j=>j.id===r.id).payload.characterImage;delete process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS;await f.presenter.advancePresenter('org',r.id);await f.presenter.advancePresenter('org',r.id);assert.equal(f.provider.uploads[0],snapshot);assert.equal(f.provider.submits[1].media.image,'https://provider.test/saved-presenter.jpg');assert.equal(f.state().ledger.length,1);await assert.rejects(f.service.prepareExtra(ctx,{...p,presenterId:'alex'}),/another creation/);}finally{if(old===undefined)delete process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS;else process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS=old;}
});

test('catalog image upload and durable HTTPS reference precede video quote and paid submission',async()=>{
 const f=fixture(),{id}=await f.service.prepareExtra(ctx,presenterInput);f.state().items[0].mediaUrl=null;
 const snapshot=f.state().jobs.find(j=>j.id===id).payload.characterImage;
 await Promise.all([f.presenter.advancePresenter('org',id),f.presenter.advancePresenter('org',id)]);await f.presenter.advancePresenter('org',id);
 const asset=f.state().assets.find(a=>a.id===`${id}-presenter-image`);assert.equal(asset.organizationId,'org');assert.equal(asset.kind,'extra_presenter_input');assert.equal(asset.url,'https://provider.test/saved-presenter.jpg');assert.equal(asset.status,'ready');
 assert.equal(f.provider.uploads.length,1);assert.equal(f.provider.uploads[0],snapshot);assert.equal(f.state().jobs.find(j=>j.id===id).payload.characterImage,snapshot);
 const video=f.state().jobs.find(j=>j.id===`${id}-video`),quote=f.provider.quotes.find(q=>q.v.model==='infinitetalk'),submit=f.provider.submits.find(q=>q.v.model==='infinitetalk');assert.equal(video.payload.presenterMedia.image,asset.url);assert.equal(quote.media.image,asset.url);assert.equal(submit.media.image,asset.url);assert.ok(!submit.media.image.startsWith('data:'));
 await f.presenter.advancePresenter('org',id);assert.equal(f.provider.uploads.length,1);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,1);
});
test('interrupted image transfer stops before video calls and retries only transfer plus missing video stage',async()=>{
 const f=fixture(),{id}=await f.service.prepareExtra(ctx,presenterInput);f.state().items[0].mediaUrl=null;f.provider.uploadFails=true;
 await f.presenter.advancePresenter('org',id);assert.equal(f.provider.quotes.filter(q=>q.v.model==='infinitetalk').length,0);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,0);assert.equal(f.state().jobs.find(j=>j.id===id).status,'attention');
 f.provider.uploadFails=false;await f.presenter.advancePresenter('org',id);await f.presenter.advancePresenter('org',id);assert.equal(f.provider.uploads.length,2);assert.equal(f.provider.submits.filter(q=>q.v.model==='speech').length,1);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,1);assert.equal(f.state().ledger.length,1);
});
test('upload persistence failure cannot reach paid video; retry reuses paid speech without duplicate debit',async()=>{
 const f=fixture(),{id}=await f.service.prepareExtra(ctx,presenterInput);f.state().items[0].mediaUrl=null;const original=f.db.mediaAsset.upsert;let failed=false;
 f.db.mediaAsset.upsert=async q=>{if(q.create.kind==='extra_presenter_input'&&!failed){failed=true;throw new Error('Storage delayed');}return original(q);};
 await f.presenter.advancePresenter('org',id);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,0);assert.equal(f.provider.quotes.filter(q=>q.v.model==='infinitetalk').length,0);
 await f.presenter.advancePresenter('org',id);await f.presenter.advancePresenter('org',id);assert.equal(f.provider.uploads.length,2);assert.equal(f.provider.submits.filter(q=>q.v.model==='speech').length,1);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,1);assert.equal(f.state().ledger.length,1);
});
test('legacy paid Alex/Morgan parents retain public image recovery without uploading snapshots',async()=>{
 for(const presenter of ['alex','morgan']){const f=fixture(),{id}=await f.service.prepareExtra(ctx,{...presenterInput,presenter});f.state().items[0].mediaUrl=null;const parent=f.state().jobs.find(j=>j.id===id);delete parent.payload.characterImage;delete parent.payload.presenterId;await f.presenter.advancePresenter('org',id);await f.presenter.advancePresenter('org',id);assert.equal(f.provider.uploads.length,0);assert.equal(f.provider.submits.find(q=>q.v.model==='infinitetalk').media.image,`https://rumisocialai.com/presenters/extra-${presenter}.png`);assert.equal(f.state().ledger.length,1);}
});

test('ID-only Morgan preserves Friendly_Person voice and submitted legacy choice cannot override catalog selection',async()=>{
 for(const [presenterId,presenter,voice]of [['morgan',undefined,'Friendly_Person'],['alex','morgan','Wise_Woman']]){const f=fixture(),{id}=await f.service.prepareExtra(ctx,{...presenterInput,presenterId,presenter});f.state().items[0].mediaUrl=null;await f.presenter.advancePresenter('org',id);assert.equal(f.provider.submits.find(q=>q.v.model==='speech').v.voiceId,voice);assert.equal(f.state().jobs.find(j=>j.id===id).payload.presenter,presenterId);}
});

test('stale provider photo refreshes before a new video stage while original snapshot remains unchanged',async()=>{
 const f=fixture(),{id}=await f.service.prepareExtra(ctx,presenterInput);f.state().items[0].mediaUrl=null;f.provider.videoQuoteFails=true;
 const snapshot=f.state().jobs.find(j=>j.id===id).payload.characterImage;await f.presenter.advancePresenter('org',id);const asset=f.state().assets.find(a=>a.id===`${id}-presenter-image`);asset.metadata.uploadedAt=new Date(Date.now()-6*86400000).toISOString();
 f.provider.videoQuoteFails=false;f.provider.uploadUrl='https://provider.test/refreshed-presenter.jpg';await f.presenter.advancePresenter('org',id);assert.equal(f.provider.uploads.length,2);assert.equal(f.provider.submits.find(q=>q.v.model==='infinitetalk').media.image,f.provider.uploadUrl);assert.equal(f.state().jobs.find(j=>j.id===id).payload.characterImage,snapshot);assert.equal(f.state().ledger.length,1);
});

test('ambiguous paid video preserves staged HTTPS reference even after upload ages, without resubmission',async()=>{
 const f=fixture(),{id}=await f.service.prepareExtra(ctx,presenterInput);f.state().items[0].mediaUrl=null;f.provider.videoQuoteFails=true;await f.presenter.advancePresenter('org',id);
 f.provider.videoQuoteFails=false;f.provider.mode='unknown';await f.presenter.advancePresenter('org',id);const video=f.state().jobs.find(j=>j.id===`${id}-video`);assert.equal(video.status,'unknown');const reference=video.payload.presenterMedia.image;
 const asset=f.state().assets.find(a=>a.id===`${id}-presenter-image`);asset.metadata.uploadedAt=new Date(Date.now()-6*86400000).toISOString();f.provider.mode='ok';f.provider.uploadUrl='https://provider.test/replacement.jpg';
 await f.presenter.advancePresenter('org',id);assert.equal(f.provider.uploads.length,1);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,1);assert.equal(video.payload.presenterMedia.image,reference);assert.equal(f.state().ledger.length,1);
});

test('Extras own presenter uploads require active Business/Agency without restricting genuine product photos',async()=>{
 const photo='data:image/jpeg;base64,'+(await require('sharp')({create:{width:40,height:50,channels:3,background:'#19e3b2'}}).jpeg().toBuffer()).toString('base64');
 const custom={...presenterInput,multiShot:true,productImage:'https://brand.test/product.jpg',productName:'Actual product',characterImage:photo,expectedCredits:760};
 for(const [plan,status]of [['starter','active'],['creator','active'],['trial','trialing']]){const f=fixture();f.state().credits=1000;f.state().plan=plan;f.state().subStatus=status;await assert.rejects(f.service.prepareExtra(ctx,custom),/Business and Agency/);assert.equal(f.state().credits,1000);assert.equal(f.state().ledger.length,0);assert.equal(f.state().campaigns.length,0);assert.equal(f.provider.submits.length,0);}
 for(const plan of ['business','agency']){const f=fixture();f.state().credits=1000;f.state().plan=plan;const r=await f.service.prepareExtra(ctx,custom);assert.equal(f.state().credits,240);assert.equal(f.state().jobs.find(j=>j.id===r.id).payload.characterImage,photo);}
 const basic=fixture();basic.state().credits=1000;await basic.service.prepareExtra(ctx,{...custom,characterImage:undefined,presenterId:'alex',productImage:photo});assert.equal(basic.state().credits,240);
});

test('standard 30-credit Business presenter accepts an own photo, uploads privately and retains existing provider budget',async()=>{
 const photo='data:image/jpeg;base64,'+(await require('sharp')({create:{width:40,height:50,channels:3,background:'#19e3b2'}}).jpeg().toBuffer()).toString('base64');
 const f=fixture();f.state().plan='business';const p={...presenterInput,characterImage:photo};const{id}=await f.service.prepareExtra(ctx,p);f.state().items[0].mediaUrl=null;const parent=f.state().jobs.find(j=>j.id===id);assert.equal(parent.payload.multiShot,undefined);assert.equal(parent.payload.providerBudgetUsd,1.1);assert.equal(f.state().credits,70);
 await f.presenter.advancePresenter('org',id);await f.presenter.advancePresenter('org',id);assert.equal(f.provider.uploads[0],photo);assert.equal(f.provider.submits.find(q=>q.v.model==='infinitetalk').media.image,'https://provider.test/saved-presenter.jpg');assert.equal(f.state().ledger.length,1);
 const basic=fixture();await assert.rejects(basic.service.prepareExtra(ctx,p),/Business and Agency/);assert.equal(basic.state().credits,100);assert.equal(basic.provider.submits.length,0);
 const api=load('app/api/extras/route.ts',{...f.mocks,'next/server':{NextResponse:{json:(body,options={})=>({body,status:options.status||200})}},'@/lib/auth/context':{tenantContext:async()=>ctx},'@/lib/extras/service':{prepareExtra:async(_,value)=>({acceptedPhoto:value.characterImage===photo})}});const response=await api.POST({url:'https://rumisocialai.com/api/extras',headers:new Headers({origin:'https://rumisocialai.com'}),json:async()=>({...p,action:'create'})});assert.equal(response.status,200);assert.equal(response.body.acceptedPhoto,true);
});

async function queuedVideoFixture(){
 const f=fixture(),{id}=await f.service.prepareExtra(ctx,presenterInput);f.state().items[0].mediaUrl=null;const original=f.db.job.updateMany;let interrupted=false;
 f.db.job.updateMany=async q=>{if(q.where.id===`${id}-video`&&q.data.status==='starting'&&!interrupted){interrupted=true;throw new Error('Claim interrupted before paid submission');}return original(q);};
 await f.presenter.advancePresenter('org',id);const video=f.state().jobs.find(j=>j.id===`${id}-video`),asset=f.state().assets.find(a=>a.id===`${id}-presenter-image`);assert.equal(video.status,'queued');assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,0);asset.metadata.uploadedAt=new Date(Date.now()-6*86400000).toISOString();f.provider.uploadUrl='https://provider.test/refreshed-presenter.jpg';return{f,id,video,asset};
}
test('stale queued video refreshes transfer, reprices and saves exact media before its first paid claim',async()=>{
 const{f,id,video,asset}=await queuedVideoFixture();f.provider.videoPrice=.72;await f.presenter.advancePresenter('org',id);
 assert.equal(f.provider.uploads.length,2);assert.equal(f.provider.quotes.filter(q=>q.v.model==='infinitetalk').length,2);assert.equal(video.payload.estimateUsd,.72);assert.equal(video.payload.presenterMediaVersion,asset.metadata.uploadedAt);assert.equal(video.payload.presenterMedia.image,f.provider.uploadUrl);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,1);assert.equal(f.provider.submits.find(q=>q.v.model==='infinitetalk').media.image,video.payload.presenterMedia.image);assert.equal(f.state().ledger.length,1);
});
test('queued refresh quote failure leaves unclaimed work and retry prices again without reupload or duplicate debit',async()=>{
 const{f,id,video}=await queuedVideoFixture();f.provider.videoQuoteFails=true;const previous=video.payload.presenterMedia.image;await f.presenter.advancePresenter('org',id);assert.equal(video.status,'queued');assert.equal(video.payload.presenterMedia.image,previous);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,0);
 f.provider.videoQuoteFails=false;f.provider.videoPrice=1.1;await f.presenter.advancePresenter('org',id);assert.equal(video.status,'queued');assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,0);const originalQuote=f.mocks['@/lib/ai-lab/providers'].labQuote;f.mocks['@/lib/ai-lab/providers'].labQuote=async()=>{throw new f.labCatalog.LabPriceLimitError(1.2);};await f.presenter.advancePresenter('org',id);assert.equal(video.status,'queued');assert.equal(f.state().jobs.find(j=>j.id===id).status,'attention');assert.equal(f.state().ledger.length,1);f.mocks['@/lib/ai-lab/providers'].labQuote=originalQuote;f.provider.videoPrice=.5;await f.presenter.advancePresenter('org',id);assert.equal(f.provider.uploads.length,2);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,1);assert.equal(f.state().ledger.length,1);
});
test('queued refreshed-media persistence failure prevents paid call; retry safely saves and claims once',async()=>{
 const{f,id,video}=await queuedVideoFixture();const original=f.db.job.updateMany;let failed=false;const previous=video.payload.presenterMedia.image;
 f.db.job.updateMany=async q=>{if(q.where.id===video.id&&q.data.payload&&!failed){failed=true;throw new Error('Refreshed quote save delayed');}return original(q);};
 await f.presenter.advancePresenter('org',id);assert.equal(video.status,'queued');assert.equal(video.payload.presenterMedia.image,previous);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,0);
 await f.presenter.advancePresenter('org',id);assert.equal(f.provider.uploads.length,2);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,1);assert.equal(video.payload.presenterMedia.image,f.provider.uploadUrl);assert.equal(f.state().ledger.length,1);
});
test('stale already-claimed video retains immutable reference and is never resubmitted',async()=>{
 const{f,id,video}=await queuedVideoFixture();video.status='starting';video.updatedAt=new Date(Date.now()-6*86400000);const reference=video.payload.presenterMedia.image;await f.presenter.advancePresenter('org',id);assert.equal(f.provider.uploads.length,1);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,0);assert.equal(video.payload.presenterMedia.image,reference);assert.equal(f.state().ledger.length,1);
});

test('queued refresh loses safely to another claimant without replacing that stage or submitting again',async()=>{
 const{f,id,video}=await queuedVideoFixture(),reference=video.payload.presenterMedia.image;const quote=f.mocks['@/lib/ai-lab/providers'].labQuote;
 f.mocks['@/lib/ai-lab/providers'].labQuote=async(input,media)=>{const price=await quote(input,media);if(input.model==='infinitetalk')video.status='starting';return price;};
 await f.presenter.advancePresenter('org',id);assert.equal(video.status,'starting');assert.equal(video.payload.presenterMedia.image,reference);assert.equal(f.provider.submits.filter(q=>q.v.model==='infinitetalk').length,0);assert.equal(f.state().ledger.length,1);
});

function managedTrial(f,trialDay){const start=new Date(Date.now()-(trialDay-1)*86400000);f.state().subStatus='trialing';f.state().stripeSub='sub_trial';const id='trial-access-'+require('node:crypto').createHash('sha256').update('org').digest('hex').slice(0,40);const record={id,organizationId:'org',type:'TRIAL_ACCESS',status:'active',payload:{version:2,days:5,userId:'user',state:'active',startsAt:start.toISOString(),expiresAt:new Date(start.getTime()+5*86400000).toISOString(),subscriptionId:'sub_trial',plan:'starter',claims:[]}};f.state().jobs.push(record);return record;}
test('managed Extras atomically reserves one daily sample and denies a second creation or premium/custom presenter before debit',async()=>{
 const f=fixture(),record=managedTrial(f,1);await f.service.prepareExtra(ctx,input);assert.equal(f.state().credits,97);assert.equal(record.payload.claims.length,1);assert.equal(record.payload.claims[0].key,'image1');await assert.rejects(f.service.prepareExtra(ctx,{...input,requestId:'22222222-2222-4222-8222-222222222222'}),/Today's creation/);assert.equal(f.state().credits,97);assert.equal(f.state().ledger.length,1);
 for(const fields of [{multiShot:true},{characterImage:'data:image/jpeg;base64,AAAA'}]){const g=fixture();managedTrial(g,5);await assert.rejects(g.service.prepareExtra(ctx,{...presenterInput,...fields}),/trial|trial guide/);assert.equal(g.state().ledger.length,0);assert.equal(g.provider.submits.length,0);}
});
test('paid managed day-five presenter retains its receipt-based staged recovery after expiry and cancellation',async()=>{
 const f=fixture(),record=managedTrial(f,5),{id}=await f.service.prepareExtra(ctx,presenterInput);f.state().items[0].mediaUrl=null;assert.equal(f.state().credits,70);assert.equal(record.payload.claims[0].key,'presenter');const start=Date.now()-6*86400000;record.payload.startsAt=new Date(start).toISOString();record.payload.expiresAt=new Date(start+5*86400000).toISOString();record.payload.claims[0].reservedAt=new Date(start+4*86400000).toISOString();f.state().subStatus='canceled';await f.presenter.advancePresenter('org',id);await f.presenter.advancePresenter('org',id);assert.equal(f.provider.submits.length,2);assert.equal(f.state().ledger.length,1);assert.equal(f.state().credits,70);
});
