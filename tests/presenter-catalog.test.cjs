const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),sharp=require('sharp');
const {load}=require('./helpers/weekly-load.cjs');
const mocks={'server-only':{}};
const catalog=load('lib/presenter/catalog.ts',mocks),images=load('lib/presenter/images.ts',mocks);
const access={organizationId:'customer',plan:'starter',status:'active'};
const saved=process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS;
test.after(()=>{if(saved===undefined)delete process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS;else process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS=saved;});
test('tier catalog has exact 2/6/12/24 public choices, trials and inactive accounts have baseline previews',()=>{
 delete process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS;
 for(const [plan,count]of [['starter',2],['intro',2],['creator',6],['growth',6],['business',12],['agency',24]]){const c=catalog.getPresenterCatalog({...access,plan});assert.equal(c.publicCount,count);assert.equal(c.presenters.length,count);assert.equal(c.publicLimit,count);assert.ok(c.presenters.every(p=>!p.private&&p.imageUrl===`/api/presenters/images/${p.id}`));}
 for(const status of ['trialing','canceled',null])assert.equal(catalog.getPresenterCatalog({...access,plan:'agency',status}).publicCount,2);
 assert.equal(catalog.getPresenterCatalog({...access,plan:'trial'}).publicCount,2);
});
test('private presenter is fail closed and authorized by selected workspace only, including global administrators',()=>{
 delete process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS;assert.ok(!catalog.getPresenterCatalog(access).presenters.some(p=>p.id==='lucia'));
 process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS=' owner-a, owner-b ,';
 assert.equal(catalog.getPresenterCatalog({...access,organizationId:'owner-a'}).presenters.at(-1).id,'lucia');
 assert.equal(catalog.getPresenterCatalog({...access,organizationId:'owner-b'}).presenters.length,3);
 assert.ok(!catalog.getPresenterCatalog({...access,isSuperAdmin:true,plan:'agency'}).presenters.some(p=>p.private));
 assert.throws(()=>catalog.assertPresenterAccess({...access,isSuperAdmin:true},'lucia'),/included/);
});
test('selection resolves authorized ID to immutable server image, ignores claimed tier, and rejects ID plus override',async()=>{
 const choice=await catalog.resolvePresenterSelection({...access,presenterId:'alex'});assert.equal(choice.presenterId,'alex');assert.ok(choice.characterImage.startsWith('data:image/jpeg;base64,'));
 await assert.rejects(catalog.resolvePresenterSelection({...access,presenterId:'jamie',tier:'agency'}),/included/);
 await assert.rejects(catalog.resolvePresenterSelection({...access,presenterId:'alex',characterImage:'data:image/jpeg;base64,AAAA'}),/not both/);
 await assert.rejects(catalog.resolvePresenterSelection({...access,presenterId:'missing'}),/included/);
});
test('old catalog URLs cannot bypass tenant/tier checks and arbitrary HTTPS upload URLs are not fetched',async()=>{
 process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS='owner';
 await assert.rejects(catalog.resolvePresenterSelection({...access,characterImage:'https://rumisocialai.com/presenters/flamenco-presenter.svg'}),/included/);
 await assert.rejects(catalog.resolvePresenterSelection({...access,characterImage:'https://rumisocialai.com/api/presenters/images/remy'}),/included/);
 await assert.rejects(catalog.resolvePresenterSelection({...access,characterImage:'https://example.com/photo.jpg'}),/device/);
 assert.equal((await catalog.resolvePresenterSelection({...access,characterImage:'/presenters/extra-morgan.png'})).presenterId,'morgan');
});
test('direct and recompressed old catalog pixels are reidentified before upload selection',async()=>{
 const lucia=await images.presenterImage('lucia'),jamie=await images.presenterImage('jamie');
 const encode=b=>'data:image/jpeg;base64,'+b.toString('base64');
 await assert.rejects(catalog.resolvePresenterSelection({...access,characterImage:encode(lucia)}),/included/);
 await assert.rejects(catalog.resolvePresenterSelection({...access,characterImage:encode(await sharp(lucia).jpeg({quality:75}).toBuffer())}),/included/);
 await assert.rejects(catalog.resolvePresenterSelection({...access,characterImage:encode(jamie)}),/included/);
 await assert.rejects(catalog.resolvePresenterSelection({...access,characterImage:'data:image/png;base64,'+(await sharp(lucia).ensureAlpha().png().toBuffer()).toString('base64')}),/included/);
 assert.equal((await catalog.resolvePresenterSelection({...access,plan:'agency',characterImage:encode(jamie)})).presenterId,'jamie');
 const custom=await sharp({create:{width:20,height:30,channels:3,background:'#2155ff'}}).jpeg().toBuffer();
 assert.equal((await catalog.resolvePresenterSelection({...access,plan:'business',characterImage:encode(custom)})).presenterId,undefined);
});
test('full contact sheet and Lucia no longer have public app files; serverless traces private assets',async()=>{
 assert.equal(fs.existsSync('public/presenters/flamenco-presenter.svg'),false);assert.equal(fs.existsSync('public/presenters/presenter-contact-sheet.svg'),false);
 assert.ok(fs.readFileSync('next.config.mjs','utf8').includes('./private/presenters/*.svg'));
 const sheet=fs.readFileSync('private/presenters/presenter-contact-sheet.svg','utf8').match(/data:image\/jpeg;base64,([^"']+)/)[1];
 await assert.rejects(catalog.resolvePresenterSelection({...access,characterImage:'data:image/jpeg;base64,'+sheet}),/individual presenter/);
});
function routes(ctx,sub){let reads=0,imageReads=0;const mock={...mocks,'@/lib/auth/context':{tenantContext:async()=>{if(!ctx)throw new Error('UNAUTHENTICATED');return ctx;}},'@/lib/prisma':{prisma:{subscription:{findUnique:async q=>{reads++;assert.equal(q.where.organizationId,ctx.organizationId);return sub;}}}},'@/lib/presenter/catalog':catalog,'@/lib/presenter/images':{presenterImage:async()=>{imageReads++;return Buffer.from('test-image');}},'@/lib/http/errors':{apiError:e=>Response.json({error:e.message},{status:e.message==='UNAUTHENTICATED'?401:500})},'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}}};return{catalog:load('app/api/presenters/catalog/route.ts',mock),image:load('app/api/presenters/images/[id]/route.ts',mock),counts:()=>({reads,imageReads})};}
test('catalog and image routes require authentication before reading tenant data',async()=>{
 const f=routes(null,null);assert.equal((await f.catalog.GET()).status,401);assert.equal((await f.image.GET({}, {params:Promise.resolve({id:'alex'})})).status,401);assert.deepEqual(f.counts(),{reads:0,imageReads:0});
});
test('image route denies other-workspace Lucia and locked public IDs before image reads, owner gets no-store bytes',async()=>{
 process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS='owner';
 for(const id of ['lucia','remy','unknown']){const f=routes({organizationId:'customer',isSuperAdmin:true},{plan:'starter',status:'active'});const r=await f.image.GET({}, {params:Promise.resolve({id})});assert.equal(r.status,404);assert.equal(f.counts().imageReads,0);assert.equal(r.headers.get('Cache-Control'),'private, no-store');}
 const owner=routes({organizationId:'owner'},{plan:'starter',status:'active'}),r=await owner.image.GET({}, {params:Promise.resolve({id:'lucia'})});assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'private, no-store');assert.equal(r.headers.get('Vary'),'Cookie');assert.equal(await r.text(),'test-image');
 const c=await owner.catalog.GET();assert.equal(c.headers.get('Cache-Control'),'private, no-store');assert.equal((await c.json()).presenters.at(-1).id,'lucia');
});

test('custom presenter permissions derive only from active Business or Agency, while known catalog photos retain their own rights',async()=>{
 const photo='data:image/jpeg;base64,'+(await sharp({create:{width:40,height:50,channels:3,background:'#19e3b2'}}).jpeg().toBuffer()).toString('base64');
 for(const [plan,status,allowed]of [['starter','active',false],['creator','active',false],['trial','trialing',false],['business','trialing',false],['business','active',true],['agency','active',true],['agency','canceled',false]]){const a={...access,plan,status};assert.equal(catalog.getPresenterCatalog(a).uploadsAllowed,allowed);if(allowed){assert.doesNotThrow(()=>catalog.assertCustomPresenterAccess(a));assert.equal((await catalog.resolvePresenterSelection({...a,characterImage:photo})).characterImage,photo);}else{assert.throws(()=>catalog.assertCustomPresenterAccess(a),/Business and Agency/);await assert.rejects(catalog.resolvePresenterSelection({...a,characterImage:photo}),/Business and Agency/);}}
 const known='data:image/jpeg;base64,'+(await images.presenterImage('alex')).toString('base64');assert.equal((await catalog.resolvePresenterSelection({...access,characterImage:known})).presenterId,'alex');
});
