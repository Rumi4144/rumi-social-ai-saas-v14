const {test}=require('node:test'),assert=require('node:assert/strict');
const {load}=require('./helpers/weekly-load.cjs');
function fixture(){
 const rows=new Map(),subscriptions=new Map(),ledgers=[],connections=[],locks=new Map(),effects=[];
 const matches=(r,w={})=>r&&Object.entries(w).every(([key,v])=>v&&typeof v==='object'&&'in'in v?v.in.includes(r[key]):v&&typeof v==='object'&&'not'in v?r[key]!==v.not:v&&typeof v==='object'&&'gte'in v?r[key]>=v.gte:r[key]===v);
 async function acquire(key,releases){const previous=locks.get(key)||Promise.resolve();let release;const mine=new Promise(r=>release=r);locks.set(key,previous.then(()=>mine));await previous;releases.push(release);}
 function txModel(staged,releases){const all=()=>[...new Map([...rows,...staged]).values()];const db={
  $queryRaw:async(_strings,org)=>{effects.push('row-lock');await acquire('org:'+org,releases);return[];},
  $executeRaw:async(_strings,key)=>{effects.push('identity-lock');await acquire('identity:'+key,releases);return 1;},
  subscription:{findUnique:async q=>subscriptions.get(q.where.organizationId)||null,findUniqueOrThrow:async q=>subscriptions.get(q.where.organizationId),updateMany:async q=>{const sub=subscriptions.get(q.where.organizationId);if(!sub||sub.credits<q.where.credits.gte)return{count:0};effects.push('debit');sub.credits-=q.data.credits.decrement;return{count:1};}},
  job:{findFirst:async q=>all().find(r=>matches(r,q.where))||null,findUnique:async q=>all().find(r=>r.id===q.where.id)||null,count:async q=>all().filter(r=>matches(r,q.where)).length,findMany:async q=>all().filter(r=>matches(r,q.where)),create:async q=>{if(all().some(r=>r.id===q.data.id))throw Object.assign(Error('duplicate'),{code:'P2002'});const row={createdAt:new Date(),...q.data};staged.set(row.id,row);effects.push('job:'+row.type);return row;},update:async q=>{const row=all().find(r=>r.id===q.where.id);const next={...row,...q.data};staged.set(next.id,next);return next;},updateMany:async()=>{effects.push('claim-worker');return{count:1};}},
  creditLedger:{findFirst:async q=>ledgers.find(r=>matches(r,q.where))||null,create:async q=>{effects.push('ledger');ledgers.push(q.data);return q.data;}},
  socialConnection:{findMany:async q=>connections.filter(r=>matches(r,q.where))},
 };return db;}
 const db=txModel(rows,[]);db.$transaction=async fn=>{const staged=new Map(),releases=[];try{const result=await fn(txModel(staged,releases));for(const [id,row]of staged)rows.set(id,row);return result;}finally{for(const release of releases.reverse())release();}};
 const mocks={'@/lib/prisma':{prisma:db}};
 const core=load('lib/billing/trial.ts',mocks);
 function managed(org='org',state='active'){
  const start=new Date(Date.now()-2*86400000),record={version:2,days:5,userId:'user-'+org,state,startsAt:start.toISOString(),expiresAt:new Date(start.getTime()+5*86400000).toISOString(),subscriptionId:'sub-'+org,plan:'starter',claims:[]};
  if(state==='awaiting_card'){delete record.startsAt;delete record.expiresAt;delete record.subscriptionId;delete record.plan;}
  subscriptions.set(org,{organizationId:org,status:'trialing',plan:'starter',stripeSubscriptionId:'sub-'+org,credits:100});rows.set(core.trialRecordId(org),{id:core.trialRecordId(org),organizationId:org,type:'TRIAL_ACCESS',payload:record,createdAt:new Date()});return record;
 }
 return{db,rows,subscriptions,ledgers,connections,effects,mocks,core,managed};
}
test('all managed phases deny unrestricted AI, including active trial and active subscription without paid conversion',async()=>{
 for(const phase of ['awaiting_card','active','expired','canceled','rejected']){const f=fixture();f.managed('org',phase);await assert.rejects(f.core.assertTrialGenerationAccess('org',f.db),e=>e.status===403);}
 const f=fixture();const record=f.managed();f.subscriptions.get('org').status='active';await assert.rejects(f.core.assertTrialGenerationAccess('org',f.db),e=>e.status===403);
 record.state='converted';record.convertedAt=new Date().toISOString();record.convertedInvoiceId='in-paid';await f.core.assertTrialGenerationAccess('org',f.db);
 f.subscriptions.set('legacy',{status:'trialing',credits:100});await f.core.assertTrialGenerationAccess('legacy',f.db);
});
test('trial boundary checks reject future starts and exact five-day expiry without mutation',async()=>{
 const f=fixture(),record=f.managed();const starts=new Date(record.startsAt),expires=new Date(record.expiresAt);
 assert.equal((await f.core.readManagedTrialAccess('org',f.db,new Date(starts.getTime()-1))).status,'invalid');
 assert.equal((await f.core.readManagedTrialAccess('org',f.db,new Date(expires.getTime()-1))).status,'active');
 assert.equal((await f.core.readManagedTrialAccess('org',f.db,expires)).status,'expired');assert.deepEqual(f.effects,[]);
});
test('only an owned reserved parent with the exact negative receipt can resume a guided child after expiry',async()=>{
 const f=fixture(),record=f.managed();record.state='expired';const parent='extra-paid',child='image-child';record.claims=[{key:'image1',jobId:parent,requestId:'req',dayUsed:1,reservedAt:new Date(Date.parse(record.startsAt)+1000).toISOString()}];
 f.rows.set(parent,{id:parent,organizationId:'org',type:'EXTRA_CREATION',payload:{trialAccessId:f.core.trialRecordId('org'),trialSlotKey:'image1',extraKind:'ad',campaignId:'campaign'}});
 f.rows.set(child,{id:child,organizationId:'org',type:'GENERATE_IMAGE',payload:{extraCreationId:parent,campaignId:'campaign'}});
 const run=()=>f.core.assertTrialGenerationAccess('org',f.db,new Date(),{parentId:parent,jobId:child});
 await assert.rejects(run,e=>e.status===403);f.ledgers.push({organizationId:'org',referenceId:parent,delta:-3,reason:'extra_ad'});await run();
 f.rows.get(child).organizationId='foreign';await assert.rejects(run,e=>e.status===403);f.rows.get(child).organizationId='org';f.rows.get(child).payload.campaignId='other';await assert.rejects(run,e=>e.status===403);
 f.rows.get(child).payload.campaignId='campaign';f.ledgers.push({organizationId:'org',referenceId:parent,delta:3,reason:'extra_ad_refund'});await assert.rejects(run,e=>e.status===403);
 assert.deepEqual(f.effects,[]);
});
test('three distinct trial posts are reserved atomically across brands, multi-platform repeats do not consume again',async()=>{
 const f=fixture();f.managed();const policy=load('lib/billing/trial-scheduling.ts',f.mocks);
 const results=await Promise.allSettled(['brand-a-post','brand-b-post','brand-c-post','brand-d-post'].map(contentItemId=>f.db.$transaction(tx=>policy.reserveTrialSchedulingInTransaction(tx,{organizationId:'org',contentItemId}))));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,3);assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.code==='TRIAL_SCHEDULING_LIMIT').length,1);
 assert.deepEqual(JSON.parse(JSON.stringify(await policy.readTrialSchedulingUsage('org',f.db))),{used:3,limit:3,remaining:0});
 const id=[...f.rows.values()].find(r=>r.type==='TRIAL_SCHEDULE_CLAIM').payload.contentItemId;
 await Promise.all(Array.from({length:4},()=>f.db.$transaction(tx=>policy.reserveTrialSchedulingInTransaction(tx,{organizationId:'org',contentItemId:id}))));assert.equal((await policy.readTrialSchedulingUsage('org',f.db)).used,3);
});
test('failed scheduling rolls back the allowance, inactive trials deny, and paid/legacy scheduling stays unrestricted',async()=>{
 const f=fixture(),record=f.managed();const policy=load('lib/billing/trial-scheduling.ts',f.mocks);
 await assert.rejects(f.db.$transaction(async tx=>{await policy.reserveTrialSchedulingInTransaction(tx,{organizationId:'org',contentItemId:'post'});throw Error('delivery storage failed');}));assert.equal((await policy.readTrialSchedulingUsage('org',f.db)).used,0);
 record.state='canceled';await assert.rejects(f.db.$transaction(tx=>policy.reserveTrialSchedulingInTransaction(tx,{organizationId:'org',contentItemId:'post'})),e=>e.code==='TRIAL_INACTIVE');
 record.state='converted';record.convertedInvoiceId='in-paid';record.convertedAt=new Date().toISOString();f.subscriptions.get('org').status='active';
 await f.db.$transaction(tx=>policy.reserveTrialSchedulingInTransaction(tx,{organizationId:'org',contentItemId:'paid-post'}));await f.db.$transaction(tx=>policy.reserveTrialSchedulingInTransaction(tx,{organizationId:'legacy',contentItemId:'old-post'}));assert.equal((await policy.readTrialSchedulingUsage('org',f.db)).used,0);
});
test('authentic social identity can be claimed by only one managed trial, reconnect is idempotent and disconnect cannot reset it',async()=>{
 const f=fixture();f.managed('a');f.managed('b');const policy=load('lib/billing/trial-business.ts',f.mocks);
 const reserve=org=>f.db.$transaction(tx=>policy.assertAndClaimTrialBusinessInTransaction(tx,{organizationId:org,provider:'instagram',externalId:'external-123'}));
 const outcomes=await Promise.allSettled([reserve('a'),reserve('b')]);assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);assert.equal(outcomes.filter(r=>r.status==='rejected'&&r.reason.code==='TRIAL_BUSINESS_USED').length,1);
 const claim=[...f.rows.values()].find(r=>r.type==='TRIAL_BUSINESS_CLAIM');await reserve(claim.organizationId);f.connections.length=0;await assert.rejects(reserve(claim.organizationId==='a'?'b':'a'),e=>e.code==='TRIAL_BUSINESS_USED');
 assert.equal([...f.rows.values()].filter(r=>r.type==='TRIAL_BUSINESS_CLAIM').length,1);
});
test('awaiting card never poisons a new identity; verified activation claims existing identities and paid accounts bypass trial reuse checks',async()=>{
 const f=fixture();f.managed('pending','awaiting_card');f.managed('first');const policy=load('lib/billing/trial-business.ts',f.mocks);
 const input={organizationId:'pending',provider:'youtube',externalId:'channel-authenticated'};
 await f.db.$transaction(tx=>policy.assertAndClaimTrialBusinessInTransaction(tx,input));assert.equal([...f.rows.values()].filter(r=>r.type==='TRIAL_BUSINESS_CLAIM').length,0);
 f.connections.push({organizationId:'pending',provider:'youtube',externalId:'unused-disconnected',status:'disconnected'});await f.db.$transaction(tx=>policy.claimExistingTrialBusinessesInTransaction(tx,'pending',{activate:true}));assert.equal([...f.rows.values()].filter(r=>r.type==='TRIAL_BUSINESS_CLAIM').length,0);
 f.connections.push({organizationId:'pending',provider:'youtube',externalId:'channel-authenticated',status:'connected'});await f.db.$transaction(tx=>policy.claimExistingTrialBusinessesInTransaction(tx,'pending',{activate:true}));
 await assert.rejects(f.db.$transaction(tx=>policy.assertAndClaimTrialBusinessInTransaction(tx,{...input,organizationId:'first'})),e=>e.code==='TRIAL_BUSINESS_USED');
 const record=f.rows.get(f.core.trialRecordId('first')).payload;record.state='converted';record.convertedAt=new Date().toISOString();record.convertedInvoiceId='in-paid';f.subscriptions.get('first').status='active';await f.db.$transaction(tx=>policy.assertAndClaimTrialBusinessInTransaction(tx,{...input,organizationId:'first'}));
});
test('new generic video requests and legacy credit debits reject managed trials before any mutation or provider request',async()=>{
 const f=fixture();f.managed();const mutations=[];
 const api=load('app/api/video/queue/route.ts',{...f.mocks,'next/server':{NextResponse:{json:(body,o)=>({body,status:o?.status||200})}},'@/lib/auth/context':{tenantContext:async()=>({organizationId:'org',isSuperAdmin:true,role:'owner'})},'@/lib/video/runway':{runwayConfigured:()=>true,validImage:()=>true,RunwayError:class extends Error{},createVideoTask:async()=>mutations.push('provider')},'@/lib/video/jobs':{},'@/lib/video/clips':{}});
 const result=await api.POST(new Request('https://rumi.test/api/video/queue',{method:'POST',body:JSON.stringify({requestId:'12345678-1234-4234-8234-123456789abc',imageUrl:'https://image.test/photo.jpg',prompt:'A slow natural motion scene.',consent:true})}));assert.equal(result.status,403);assert.equal(result.body.code,'TRIAL_GUIDE_REQUIRED');assert.deepEqual(mutations,[]);assert.deepEqual(f.effects,[]);
 const credits=load('lib/services/credits.ts',f.mocks);await assert.rejects(credits.spendCredits('org',3,'bulk_campaign'),e=>e.status===403);assert.equal(f.subscriptions.get('org').credits,100);assert.deepEqual(f.effects,[]);
});
test('individual AI, bulk campaigns, premium reels, studio and lab endpoints cannot spend managed-trial credits directly',async()=>{
 const prior=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='fixture-no-provider';
 const requestId='12345678-1234-4234-8234-123456789abc';
 const cases=[
 ['campaigns/create-everything',{brief:'A specific weekly campaign.'}],
 ['content-items/[id]/regenerate-caption',{}],
 ['video/presenter/script',{organizationId:'org',campaignId:'campaign',contentItemId:'post',seconds:15}],
 ['onboarding/website',{website:'https://brand.test',brand:'Brand'}],
 ['brand-brain/learn',{websiteUrl:'https://brand.test'}],
 ['video/presenter',{provider:'runway',requestId,campaignId:'campaign',contentItemId:'post',productName:'Guitar',productImage:'https://brand.test/product.jpg',characterImage:'https://brand.test/person.jpg',script:'A clear factual product script.',duration:5,consent:true}],
 ['reels/product-video',{action:'plan',requestId,campaignId:'campaign',contentItemId:'post',assetIds:['photo']}],
 ['reels/scene-photo',{organizationId:'org',campaignId:'campaign',contentItemId:'post',sceneId:'one',sceneNumber:1,requestId,direction:'A meaningful scene in natural light.'}],
 ['reels/week',{requestId,campaignId:'campaign',startDate:'2026-12-28',days:Array.from({length:7},()=>({headline:'A clear headline',caption:'A factual caption'}))}],
 ['video-studio',{action:'script',brandId:'brand',text:'Useful factual brand source text.',seconds:15,requestId,expectedCredits:3,voice:'nova',accent:'Natural'}],
 ['ai-lab',{action:'quote',organizationId:'org',input:{model:'flux',prompt:'A clear scene in soft daylight.'}}],
 ['creative/generate-image',{requestId,campaignId:'campaign',contentItemId:'post',prompt:'A meaningful scene in natural light.'}],
 ];
 try{for(const [route,body]of cases){
  const f=fixture();f.managed();const providers=[];
  f.db.brand={findFirst:async()=>({id:'brand',name:'Brand',products:[]})};f.db.campaign={findFirst:async()=>({id:'campaign',brandId:'brand'})};
  f.db.contentItem={findFirst:async()=>({id:'post',campaignId:'campaign',type:'post',status:'draft',campaign:{brand:{id:'brand',name:'Brand'}}}),findMany:async()=>[{id:'post'}]};f.db.publishJob={findFirst:async()=>null};f.db.onboardingState={findUnique:async()=>null};
  const mocks={...f.mocks,'next/server':{NextResponse:{json:(body,o)=>({body,status:o?.status||200})}},'@/lib/auth/context':{tenantContext:async()=>({organizationId:'org',role:'owner',isSuperAdmin:true})},openai:class{constructor(){providers.push('openai');}},'@/lib/security/rate-limit':{rateLimit:async()=>{providers.push('rate-limit');return{ok:true};}},'@/lib/onboarding/website':{},'@/lib/website/brand-profile':{normalizedWebsite:u=>u,websiteBrandProfile:async()=>providers.push('website-model')},'@/lib/ai-lab/catalog':{labCanRun:()=>true,labAccentAvailable:()=>true},'@/lib/ai-lab/presenters':{},'@/lib/ai-lab/providers':{},'@/lib/ai-lab/jobs':{},'@/lib/ai/image-provider':{generateImage:async()=>providers.push('image'),imageConfiguration:()=>providers.push('image-config'),ImagePendingError:class extends Error{}},'@/lib/ai/visual-history':{recentBrandConcepts:async()=>[],regenerationVariationIndex:()=>0},'@/lib/ai/visual-director':{buildVisualDirection:()=>''},'@/lib/ai/visual-plan':{buildVisualConcept:()=>({})},'@/lib/weekly/service':{},'@/lib/ai/photo-review':{PhotoReviewPendingError:class extends Error{}},'@/lib/reels/reviewed-scene-photo':{},'@/lib/reels/product-video-jobs':{},'@/lib/presenter/jobs':{},'@/lib/video/jobs':{},'@/lib/video/runway':{runwayConfigured:()=>true,validImage:()=>true},'@/lib/presenter/catalog':{PresenterAccessError:class extends Error{}},'@/lib/billing/admin-access':{}};
  const api=load('app/api/'+route+'/route.ts',mocks);const req=new Request('https://rumi.test/api/'+route,{method:'POST',headers:{origin:'https://rumi.test'},body:JSON.stringify(body)});
  const result=await api.POST(req,{params:Promise.resolve({id:'post'})});assert.equal(result.status,403,route);assert.equal(result.body.code,'TRIAL_GUIDE_REQUIRED',route);assert.deepEqual(providers,[],route);assert.deepEqual(f.effects,[],route);
 }}finally{if(prior===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=prior;}
});
test('queued worker refuses an unpaid forged child before claim and permits receipt-backed recovery after expiry',async()=>{
 const prior=process.env.WORKER_SECRET;process.env.WORKER_SECRET='worker-fixture-only';
 try{for(const paid of [false,true]){
  const f=fixture(),record=f.managed();record.state='expired';const parent='owned-parent',child='queued-child';record.claims=[{key:'image1',jobId:parent,requestId:'req',dayUsed:1,reservedAt:new Date(Date.parse(record.startsAt)+1000).toISOString()}];
  f.rows.set(parent,{id:parent,organizationId:'org',type:'EXTRA_CREATION',payload:{trialAccessId:f.core.trialRecordId('org'),trialSlotKey:'image1',extraKind:'ad',campaignId:'campaign'}});
  f.rows.set(child,{id:child,organizationId:'org',type:'GENERATE_IMAGE',status:'queued',payload:{extraCreationId:parent,weeklyPackId:parent,campaignId:'campaign'}});
  if(paid)f.ledgers.push({organizationId:'org',referenceId:parent,delta:-3,reason:'extra_ad'});
  const mocks={...f.mocks,'next/server':{NextResponse:{json:(body,o)=>({body,status:o?.status||200})}},'@/lib/weekly/preparation':{weeklyJobTypes:['GENERATE_IMAGE','CREATE_EVERYTHING']},'@/lib/weekly/queue':{claimWeeklyJob:async()=>{f.effects.push('authorized-worker');return false;}}};
  for(const name of ['publishing/delivery-policy','campaign/setup-photos','ai/image-provider','creative/save-revision','ai/visual-history','ai/campaign','campaign/content-plan','campaign/photo-matching','render/picture-recipe','render/svg','render/showcase','ai/occasion','ai/visual-director','ai/visual-plan','render/raster','weekly/plan','weekly/scene-photos','reels/reviewed-scene-photo','weekly/website-logo'])mocks['@/lib/'+name]={};
  const api=load('app/api/jobs/run/route.ts',mocks);const result=await api.POST({headers:new Headers({'x-worker-secret':'worker-fixture-only'}),json:async()=>({organizationId:'org',jobId:child,exact:true})});
  assert.equal(result.status,paid?200:403);assert.deepEqual(f.effects,paid?['authorized-worker']:[]);
 }}finally{if(prior===undefined)delete process.env.WORKER_SECRET;else process.env.WORKER_SECRET=prior;}
});
test('scheduled and immediate delivery endpoints enforce the shared quota before delivery writes or provider calls',async()=>{
 for(const route of ['schedule','now']){
  const f=fixture();f.managed();for(let i=0;i<3;i++)f.rows.set('claim-'+i,{id:'claim-'+i,organizationId:'org',type:'TRIAL_SCHEDULE_CLAIM',payload:{contentItemId:'prior-'+i}});
  f.db.contentItem={findFirst:async()=>({id:'post',status:'approved',type:'post',caption:'A reviewed factual caption.',mediaUrl:'https://brand.test/image.jpg'})};
  f.connections.push({id:'facebook',organizationId:'org',provider:'facebook',status:'connected',externalId:'external-id'});f.db.socialConnection.findFirst=async q=>f.connections.find(c=>matchesConnection(c,q.where))||null;
  f.db.publishJob={findFirst:async()=>null,create:async()=>{f.effects.push('publish-write');},upsert:async()=>{f.effects.push('publish-write');}};
  const transaction=f.db.$transaction;f.db.$transaction=fn=>transaction(tx=>fn({...tx,publishJob:f.db.publishJob}));
  const api=load('app/api/publishing/'+route+'/route.ts',{...f.mocks,'next/server':{NextResponse:{json:(body,o)=>({body,status:o?.status||200})}},'@/lib/auth/context':{tenantContext:async()=>({organizationId:'org',role:'owner'})},'@/lib/publishing/providers':{publishToProvider:async()=>f.effects.push('provider')}});
  const body=route==='schedule'?{contentItemId:'post',socialConnectionIds:['facebook'],scheduledFor:new Date(Date.now()+3600000).toISOString()}:{contentItemId:'post',socialConnectionId:'facebook'};
  const result=await api.POST(new Request('https://rumi.test/api/publishing/'+route,{method:'POST',body:JSON.stringify(body)}));assert.equal(result.status,403,route);assert.equal(result.body.code,'TRIAL_SCHEDULING_LIMIT');assert.equal(f.effects.some(x=>['publish-write','provider'].includes(x)),false);
 }
 function matchesConnection(c,w){return Object.entries(w).every(([k,v])=>v&&typeof v==='object'&&'in'in v?v.in.includes(c[k]):c[k]===v);}
});
test('post-rollback social rejection delegates only the verified organization and stable reason to billing lifecycle',async()=>{
 const calls=[];const policy=load('lib/billing/trial-business.ts',{'@/lib/prisma':{prisma:{}},'@/lib/billing/trial-stripe':{rejectManagedTrialAndCancel:async(...args)=>calls.push(args)}});
 await policy.rejectTrialBusinessAfterRollback('verified-org');assert.deepEqual(calls,[['verified-org','social_business_used']]);
});
test('an unconfirmed guided video remains readable after cancellation only with its original owned debit receipt',async()=>{
 for(const charged of [false,true]){
  const f=fixture(),record=f.managed();record.state='canceled';record.startsAt=new Date(Date.now()-4*86400000).toISOString();record.expiresAt=new Date(Date.parse(record.startsAt)+5*86400000).toISOString();
  const id='12345678-1234-4234-8234-123456789abc';record.claims=[{key:'video',jobId:id,requestId:id,dayUsed:4,reservedAt:new Date(Date.parse(record.startsAt)+3*86400000+1000).toISOString()}];
  f.rows.set(id,{id,organizationId:'org',type:'RUNWAY_VIDEO',status:'uncertain',payload:{mode:'trial_sample',trialSlotKey:'video',trialAccessId:f.core.trialRecordId('org'),cost:40}});
  if(charged)f.ledgers.push({organizationId:'org',referenceId:id,delta:-40,reason:'trial_video'});
  const api=load('app/api/video/queue/route.ts',{...f.mocks,'next/server':{NextResponse:{json:(body,o)=>({body,status:o?.status||200})}},'@/lib/auth/context':{tenantContext:async()=>({organizationId:'org',role:'owner'})},'@/lib/video/jobs':{videoSummary:j=>({id:j.id,status:j.status}),refreshVideo:async j=>{f.effects.push('read-existing');return j;}},'@/lib/video/runway':{},'@/lib/video/clips':{}});
  const result=await api.GET(new Request('https://rumi.test/api/video/queue?jobId='+id));assert.equal(result.status,charged?200:403);assert.deepEqual(f.effects,charged?['read-existing']:[]);
  f.rows.get(id).status='failed';f.effects.length=0;assert.equal((await api.GET(new Request('https://rumi.test/api/video/queue?jobId='+id))).status,200);assert.deepEqual(f.effects,[],'terminal failures remain readable without starting a provider stage');
 }
});
