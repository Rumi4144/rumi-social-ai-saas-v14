const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
function loader(file,mocks,globals={},cache=new Map()){
 const full=path.resolve(__dirname,'..',file);if(cache.has(full))return cache.get(full).exports;const module={exports:{}};cache.set(full,module);
 const req=name=>{if(name in mocks)return mocks[name];if(name.startsWith('@/')||name.startsWith('.')){const base=name.startsWith('@/')?path.resolve(__dirname,'..',name.slice(2)):path.resolve(path.dirname(full),name);return loader(base.endsWith('.ts')?base:base+'.ts',mocks,globals,cache);}return require(name);};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(full,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,{module,exports:module.exports,require:req,console,URL,Date,Response,Request,Buffer,Uint8Array,AbortSignal,fetch:globals.fetch,process:{env:globals.env||{}}},{filename:full});return module.exports;
}
function matches(value,where={}){return Object.entries(where).every(([key,expected])=>{if(key==='OR')return expected.some(part=>matches(value,part));const actual=value[key];if(expected&&typeof expected==='object'&&!(expected instanceof Date)){if('path'in expected&&'equals'in expected)return expected.path.reduce((value,part)=>value?.[part],actual)===expected.equals;if('in'in expected)return expected.in.includes(actual);if('notIn'in expected)return !expected.notIn.includes(actual);if('not'in expected)return actual!==expected.not;if('lt'in expected)return actual<expected.lt;}return actual instanceof Date&&expected instanceof Date?actual.getTime()===expected.getTime():actual===expected;});}
function fixture(options={}){
 const env={STRIPE_SECRET_KEY:'rk_test_fixture',STRIPE_STARTER_PRICE_ID:'price_intro',STRIPE_CREATOR_PRICE_ID:'price_growth',STRIPE_BUSINESS_PRICE_ID:'price_business',STRIPE_AGENCY_PRICE_ID:'price_agency',NEXT_PUBLIC_APP_URL:'https://rumisocialai.com',RESEND_API_KEY:'resend_fixture',CRON_SECRET:'cron_fixture'};
 let state={sub:{organizationId:'org',credits:17,plan:'trial',status:'awaiting_card',stripeCustomerId:'cus_owner',stripeSubscriptionId:null},user:{id:'owner',email:'owner@example.com'},jobs:new Map(),grants:[]};
 const now=Math.floor(Date.now()/1000),metadata={trial_program:'five_day_daily_v1',organizationId:'org',plan:'starter',trial_user:'owner',trial_attempt:'12345678-1234-4234-8234-123456789abc',trial_terms:'five-day-daily-card-v1'};
 const receipt={version:1,attemptId:metadata.trial_attempt,plan:'starter',customerId:'cus_owner',ownerUserId:'owner',acceptedBy:'owner',acceptedAt:new Date().toISOString(),termsVersion:metadata.trial_terms,livemode:false,sessionId:'cs_trial',params:{mode:'subscription',customer:'cus_owner',client_reference_id:'org',metadata:{...metadata},subscription_data:{metadata:{...metadata},trial_period_days:5},payment_method_collection:'always',line_items:[{price:'price_intro',quantity:1}]}};
 const session={id:'cs_trial',mode:'subscription',status:'complete',payment_status:'no_payment_required',amount_total:0,payment_method_types:['card'],customer:'cus_owner',client_reference_id:'org',metadata:{...metadata},livemode:false,subscription:'sub_trial'};
 const remote={id:'sub_trial',customer:'cus_owner',metadata:{...metadata},livemode:false,status:'trialing',default_payment_method:'pm_owner',trial_start:now-100,trial_end:now-100+432000,cancel_at_period_end:false,items:{data:[{quantity:1,price:{id:'price_intro',currency:'usd',unit_amount:1900,recurring:{interval:'month',interval_count:1}}}]}};
 const effects={cancel:[],emails:[],list:0,retrieve:0,customer:0},flags={cancelFailure:false,businessDuplicate:false,mailFailure:false};
 const row=(data)=>({...data,updatedAt:new Date(),createdAt:new Date(),attempts:data.attempts||0});
 const update=(old,data)=>{const value={...old,...data,updatedAt:new Date()};if(data.attempts?.increment)value.attempts=(old.attempts||0)+data.attempts.increment;return value;};
 const db={
  $queryRaw:async()=>[], $executeRaw:async()=>[],
  subscription:{findUnique:async()=>structuredClone(state.sub),findUniqueOrThrow:async()=>structuredClone(state.sub),update:async({data})=>{const applied={...data};if(data.credits?.increment)applied.credits=state.sub.credits+data.credits.increment;state.sub=update(state.sub,applied);return structuredClone(state.sub);},updateMany:async({where,data})=>{if(!matches(state.sub,where))return{count:0};state.sub=update(state.sub,data);return{count:1};}},
  user:{findUnique:async()=>structuredClone(state.user)},
  job:{findFirst:async({where})=>structuredClone([...state.jobs.values()].find(value=>matches(value,where))||null),findUnique:async({where})=>structuredClone(state.jobs.get(where.id)||null),findUniqueOrThrow:async({where})=>{const value=state.jobs.get(where.id);if(!value)throw Error('missing job '+where.id);return structuredClone(value);},findMany:async({where,take,orderBy})=>{const rows=[...state.jobs.values()].filter(value=>matches(value,where));if(orderBy){const[key,direction]=Object.entries(orderBy)[0];rows.sort((a,b)=>(a[key]<b[key]?-1:a[key]>b[key]?1:0)*(direction==='desc'?-1:1));}return structuredClone(rows.slice(0,take||1000));},create:async({data})=>{if(state.jobs.has(data.id))throw Error('duplicate');const value=row(data);state.jobs.set(data.id,value);return structuredClone(value);},upsert:async({where,create,update:data})=>{const existing=state.jobs.get(where.id),value=existing?(Object.keys(data).length?update(existing,data):existing):row(create);state.jobs.set(where.id,value);return structuredClone(value);},update:async({where,data})=>{const old=state.jobs.get(where.id);if(!old)throw Error('missing job');const value=update(old,data);state.jobs.set(where.id,value);return structuredClone(value);},updateMany:async({where,data})=>{let count=0;for(const[id,value]of state.jobs)if(matches(value,where)){state.jobs.set(id,update(value,data));count++;}return{count};}},
 };
 db.$transaction=async fn=>{const snapshot=structuredClone(state);try{return await fn(db);}catch(error){state=snapshot;throw error;}};
 const provider={checkout:{sessions:{retrieve:async(_id,_params,options)=>{effects.retrieve++;assert.equal(options?.apiVersion,'2026-12-16.endive');return structuredClone(session);},list:async()=>{effects.list++;return{data:[structuredClone(session)],has_more:false};},listLineItems:async()=>({data:[{quantity:1,price:{id:'price_intro'}}],has_more:false}),expire:async id=>{effects.expired=id;session.status='expired';return session;}}},subscriptions:{retrieve:async()=>structuredClone(remote),cancel:async(id,params)=>{effects.cancel.push({id,params:structuredClone(params)});if(flags.cancelFailure)throw Error('fixture Stripe permission denial');remote.status='canceled';return structuredClone(remote);}},customers:{retrieve:async()=>{effects.customer++;return{id:'cus_owner',invoice_settings:{default_payment_method:'pm_owner'}};}}};
 function Stripe(){return provider;}
 const mocks={stripe:Stripe,'@/lib/prisma':{prisma:db},'@/lib/billing/mode':{stripeBillingConfigurationValid:()=>true,stripeObjectMatchesBillingMode:value=>value===false},'./mode':{stripeBillingConfigurationValid:()=>true,stripeObjectMatchesBillingMode:value=>value===false},'./trial-business':{claimExistingTrialBusinessesInTransaction:async()=>{if(flags.businessDuplicate)throw Object.assign(Error('used'),{code:'TRIAL_BUSINESS_USED'});}},'./grants':{grantCreditsInTransaction:async(tx,org,credits,reference,source)=>{state.grants.push({org,credits,reference,source});state.sub.credits+=credits;}},'@/lib/auth/password-reset':{resetSender:()=> 'Rumi <trial@rumisocialai.com>'}};
 if(options.cataloguePriceUsd)mocks['./packages']={PACKAGE_KEYS:['starter','creator','business','agency'],PACKAGE_CATALOG:{starter:{priceUsd:options.cataloguePriceUsd,label:'Intro'}}};
 const globals={env,fetch:async(url,options)=>{effects.emails.push({url,options});if(flags.mailFailure)throw Error('ambiguous mail transfer');return new Response('{}',{status:200});}};
 const eligibility=loader('lib/billing/trial-eligibility.ts',mocks,globals),trial=loader('lib/billing/trial.ts',mocks,globals);
 const checkoutId=eligibility.trialCheckoutId('org'),accessId=trial.trialRecordId('org'),cardId=eligibility.trialCardId('pm_owner');
 state.jobs.set(checkoutId,row({id:checkoutId,organizationId:'org',type:'TRIAL_CHECKOUT_PENDING',status:'open',payload:structuredClone(receipt)}));
 state.jobs.set(accessId,row({id:accessId,organizationId:'org',type:'TRIAL_ACCESS',status:'awaiting_card',payload:{version:2,days:5,userId:'owner',state:'awaiting_card',claims:[]}}));
 state.jobs.set(cardId,row({id:cardId,organizationId:'__trial_billing__',type:'TRIAL_CARD_METHOD',status:'attached',payload:{version:1,methodId:'pm_owner',customerId:'cus_owner',methodType:'card',cardHash:'a'.repeat(64),livemode:false,eventId:'evt_signed'}}));
 const api=loader('lib/billing/trial-stripe.ts',mocks,globals);
 return{api,provider,receipt,session,remote,effects,flags,db,env,eligibility,trial,ids:{checkoutId,accessId,cardId},state:()=>state,mocks,globals};
}
test('completed durable trial activates exact Stripe dates and grants 100 once, including replay and customer fallback',async()=>{
 const f=fixture();f.remote.default_payment_method=null;const first=await f.api.fulfillManagedTrialCheckout(f.provider,'cs_trial');assert.equal(first.activated,true);assert.equal(f.effects.customer,1);assert.equal(f.state().sub.credits,117);assert.deepEqual(f.state().grants,[{org:'org',credits:100,reference:'trial:org',source:'trial'}]);assert.equal(f.state().jobs.get(f.ids.accessId).payload.expiresAt,new Date(f.remote.trial_end*1000).toISOString());assert.equal((await f.api.fulfillManagedTrialCheckout(f.provider,'cs_trial')).activated,false);assert.equal(f.state().grants.length,1);assert.equal(f.effects.cancel.length,0);
});
test('signed card attachment may arrive later: no grant or cancel until cached confirmation exists',async()=>{
 const f=fixture(),card=f.state().jobs.get(f.ids.cardId);f.state().jobs.delete(f.ids.cardId);const result=await f.api.fulfillManagedTrialCheckout(f.provider,'cs_trial');assert.equal(result.pending,true);assert.equal(f.state().grants.length,0);assert.equal(f.state().jobs.get(f.ids.checkoutId).status,'awaiting_card_event');assert.equal(f.effects.cancel.length,0);f.state().jobs.set(f.ids.cardId,card);assert.equal((await f.api.fulfillManagedTrialCheckout(f.provider,'cs_trial')).activated,true);
});
test('computed Link method is accepted only when Stripe confirms its UI is hidden; visible Link and bank methods are rejected',async()=>{
 const hidden=fixture();hidden.session.payment_method_types=['card','link'];hidden.session.wallet_options={link:{display:'never'}};
 assert.equal((await hidden.api.fulfillManagedTrialCheckout(hidden.provider,'cs_trial')).activated,true);assert.equal(hidden.state().grants.length,1);
 for(const cause of ['visible-link','bank']){
  const f=fixture();f.session.payment_method_types=['card',cause==='bank'?'sepa_debit':'link'];f.session.wallet_options={link:{display:cause==='bank'?'never':'auto'}};
  assert.equal((await f.api.fulfillManagedTrialCheckout(f.provider,'cs_trial')).rejected,true);assert.equal(f.state().grants.length,0);assert.equal(f.effects.cancel.length,1);
 }
});
test('non-card or duplicate identity rolls back claims/grant, blocks locally and cancels only the matching trial',async()=>{
 for(const cause of ['non-card','card-used','business-used']){const f=fixture();if(cause==='non-card')f.state().jobs.get(f.ids.cardId).payload.methodType='bank';if(cause==='business-used')f.flags.businessDuplicate=true;if(cause==='card-used'){const id='trial-identity:card:'+f.eligibility.identityHash('a'.repeat(64)).slice(0,40);f.state().jobs.set(id,{id,organizationId:'__trial_billing__',type:'TRIAL_IDENTITY_CLAIM',status:'claimed',payload:{organizationId:'foreign',userId:'other',subscriptionId:'sub_other'}});}
  const result=await f.api.fulfillManagedTrialCheckout(f.provider,'cs_trial');assert.equal(result.rejected,true,cause);assert.equal(f.state().sub.credits,17);assert.equal(f.state().grants.length,0);assert.equal(f.state().jobs.get(f.ids.accessId).payload.state,'rejected');assert.deepEqual(f.effects.cancel,[{id:'sub_trial',params:{invoice_now:false,prorate:false}}]);
 }
});
test('mismatched session metadata cannot bind or cancel a foreign attempt; wrong price/window is rejected',async()=>{
 const foreign=fixture();foreign.session.customer='cus_foreign';assert.equal((await foreign.api.fulfillManagedTrialCheckout(foreign.provider,'cs_trial')).ignored,true);assert.equal(foreign.state().grants.length,0);assert.equal(foreign.effects.cancel.length,0);
 const amount=fixture();amount.remote.items.data[0].price.unit_amount=9900;assert.equal((await amount.api.fulfillManagedTrialCheckout(amount.provider,'cs_trial')).rejected,true);assert.equal(amount.state().grants.length,0);assert.equal(amount.effects.cancel.length,1);
 const mismatch=fixture();mismatch.remote.trial_end-=3600;assert.equal((await mismatch.api.fulfillManagedTrialCheckout(mismatch.provider,'cs_trial')).rejected,true);assert.equal(mismatch.state().grants.length,0);assert.equal(mismatch.effects.cancel.length,1);
});
test('late completion cannot extend an ended trial or cancel paid, converted or replacement subscriptions',async()=>{
 for(const kind of ['remote-paid','local-paid','converted','replacement']){const f=fixture();if(kind==='remote-paid'){f.remote.status='active';f.remote.trial_start-=600000;f.remote.trial_end-=600000;}if(kind==='local-paid')f.state().sub.status='active';if(kind==='replacement')f.state().sub.stripeSubscriptionId='sub_replacement';if(kind==='converted'){f.state().jobs.get(f.ids.accessId).payload={version:2,days:5,userId:'owner',state:'converted',claims:[],convertedAt:new Date().toISOString(),convertedInvoiceId:'in_paid',convertedSubscriptionId:'sub_replacement'};}
 await f.api.fulfillManagedTrialCheckout(f.provider,'cs_trial');assert.equal(f.state().grants.length,0,kind);assert.equal(f.effects.cancel.length,0,kind);
 }
});
test('failed cancellation persists retry while local access is blocked; cron retry rechecks paid/replaced ownership',async()=>{
 const f=fixture();f.flags.cancelFailure=true;await f.api.rejectManagedTrialAndCancel('org','social_business_used','sub_trial');assert.equal(f.state().jobs.get(f.ids.accessId).payload.state,'rejected');assert.equal(f.state().sub.status,'billing_review');assert.equal([...f.state().jobs.values()].filter(row=>row.type==='TRIAL_BILLING_RETRY'&&row.status==='pending').length,1);f.flags.cancelFailure=false;await f.api.retryRejectedTrials();assert.equal(f.effects.cancel.length,2);assert.equal(f.state().sub.status,'canceled');
 const paid=fixture();paid.flags.cancelFailure=true;await paid.api.rejectManagedTrialAndCancel('org','social_business_used','sub_trial');paid.state().sub.status='active';paid.flags.cancelFailure=false;const before=paid.effects.cancel.length;await paid.api.retryRejectedTrials();assert.equal(paid.effects.cancel.length,before);
});
test('ambiguous Checkout response recovers only a completed session for the durable customer and attempt',async()=>{
 const f=fixture();delete f.state().jobs.get(f.ids.checkoutId).payload.sessionId;assert.equal((await f.api.reconcileManagedTrialCheckout(f.provider,'org')).activated,true);assert.equal(f.effects.list,1);assert.equal(f.state().grants.length,1);assert.equal(f.state().jobs.get(f.ids.checkoutId).payload.sessionId,'cs_trial');
});
test('accepted receipt price and amount survive later pricing changes for activation, reminders and unfulfilled-trial cancellation',async()=>{
 const valid=fixture({cataloguePriceUsd:39});valid.env.STRIPE_STARTER_PRICE_ID='price_new_offer';valid.state().jobs.get(valid.ids.checkoutId).payload.acceptedMonthlyAmountCents=1900;
 assert.equal((await valid.api.fulfillManagedTrialCheckout(valid.provider,'cs_trial')).activated,true);assert.equal(valid.state().grants.length,1);
 await valid.api.sendManagedTrialReminder(valid.provider,'sub_trial');assert.match(JSON.parse(valid.effects.emails[0].options.body).text,/\$19 USD per month/);
 const stale=fixture({cataloguePriceUsd:39});stale.env.STRIPE_STARTER_PRICE_ID='price_new_offer';stale.state().jobs.get(stale.ids.checkoutId).payload.acceptedMonthlyAmountCents=1900;
 stale.state().jobs.delete(stale.ids.cardId);stale.remote.trial_start-=7200;stale.remote.trial_end-=7200;
 assert.equal((await stale.api.retryRejectedTrials()).unfulfilledCanceled,1);assert.equal(stale.effects.cancel.length,1);assert.equal(stale.state().grants.length,0);
});
test('reminder uses selected monthly price/end and stable durable/provider idempotency; cancelled/legacy stay silent',async()=>{
 const f=fixture();await f.api.fulfillManagedTrialCheckout(f.provider,'cs_trial');assert.equal((await f.api.sendManagedTrialReminder(f.provider,'sub_trial')).sent,true);assert.equal((await f.api.sendManagedTrialReminder(f.provider,'sub_trial')).sent,false);assert.equal(f.effects.emails.length,1);const mail=JSON.parse(f.effects.emails[0].options.body);assert.match(mail.text,/\$19 USD per month/);assert.ok(mail.text.includes(new Date(f.remote.trial_end*1000).toISOString()));assert.ok(mail.text.includes('https://rumisocialai.com/billing'));assert.match(f.effects.emails[0].options.headers['Idempotency-Key'],/^trial-reminder:/);
 f.remote.cancel_at_period_end=true;assert.equal((await f.api.sendManagedTrialReminder(f.provider,'sub_trial')).skipped,true);assert.equal(f.effects.emails.length,1);
});

test('cron reconciles valid completed attempts and cancels only still-unfulfilled trials after signed-card grace',async()=>{
 const valid=fixture();assert.equal((await valid.api.retryRejectedTrials()).reconciled,1);assert.equal(valid.state().grants.length,1);
 const recent=fixture();recent.state().jobs.delete(recent.ids.cardId);await recent.api.retryRejectedTrials();assert.equal(recent.effects.cancel.length,0);assert.equal(recent.state().grants.length,0);
 const stale=fixture();stale.state().jobs.delete(stale.ids.cardId);stale.remote.trial_start-=7200;stale.remote.trial_end-=7200;const result=await stale.api.retryRejectedTrials();assert.equal(result.unfulfilledCanceled,1);assert.equal(stale.state().jobs.get(stale.ids.accessId).payload.state,'rejected');assert.equal(stale.effects.cancel.length,1);assert.equal(stale.state().grants.length,0);
 const paid=fixture();paid.state().jobs.delete(paid.ids.cardId);paid.remote.status='active';paid.remote.trial_start-=7200;paid.remote.trial_end-=7200;await paid.api.retryRejectedTrials();assert.equal(paid.effects.cancel.length,0);assert.equal(paid.state().grants.length,0);
});

test('reconcile requires manager, same-origin, empty body and rate limit; caller cannot select billing IDs',async()=>{
 const f=fixture();let role='owner',limited=false,checked=0;
 const api=loader('app/api/billing/trial/reconcile/route.ts',{...f.mocks,'next/server':{NextResponse:{json:(value,options)=>Response.json(value,options)}},'@/lib/auth/context':{tenantContext:async()=>({organizationId:'org',userId:'owner',role,isSuperAdmin:false})},'@/lib/billing/trial-stripe':{reconcileManagedTrialCheckout:async(_stripe,org)=>{assert.equal(org,'org');checked++;return{activated:false,pending:true};}},'@/lib/security/rate-limit':{rateLimit:async()=>({ok:!limited})},'@/lib/http/errors':{apiError:()=>Response.json({error:'confirmation failed'},{status:500})}},f.globals);
 const req=(body={},origin='https://rumisocialai.com')=>new Request('https://rumisocialai.com/api/billing/trial/reconcile',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
 role='member';assert.equal((await api.POST(req())).status,403);role='owner';assert.equal((await api.POST(req({},'https://other.test'))).status,403);assert.equal((await api.POST(req({sessionId:'cs_foreign'}))).status,400);limited=true;assert.equal((await api.POST(req())).status,429);assert.equal(checked,0);limited=false;assert.equal((await api.POST(req())).status,202);assert.equal(checked,1);
});
test('trial cron requires its secret and never runs retries for unauthorized callers',async()=>{
 const f=fixture();let retries=0;
 const api=loader('app/api/cron/trials/route.ts',{'next/server':{NextResponse:{json:(value,options)=>Response.json(value,options)}},'@/lib/billing/trial-stripe':{retryRejectedTrials:async()=>{retries++;return{processed:1,pending:0};}}},f.globals);
 assert.equal((await api.GET(new Request('https://rumisocialai.com/api/cron/trials'))).status,401);assert.equal(retries,0);assert.equal((await api.GET(new Request('https://rumisocialai.com/api/cron/trials',{headers:{authorization:'Bearer cron_fixture'}}))).status,200);assert.equal(retries,1);
});
test('rejection expires only its bound open Checkout and never cancels a different subscription ID',async()=>{
 const open=fixture();open.session.status='open';open.session.subscription=null;await open.api.rejectManagedTrialAndCancel('org','social_business_used');assert.equal(open.effects.expired,'cs_trial');assert.equal(open.effects.cancel.length,0);
 const foreign=fixture();await foreign.api.rejectManagedTrialAndCancel('org','social_business_used','sub_foreign');assert.equal(foreign.effects.cancel.length,0);assert.equal(foreign.state().sub.credits,17);
});

test('checkout sweep rotates abandoned open attempts, retires expired or malformed attempts, and reaches newer unfulfilled trials',async()=>{
 const f=fixture();f.state().jobs.delete(f.ids.cardId);f.remote.trial_start-=7200;f.remote.trial_end-=7200;
 const sessions=new Map(),retrieve=f.provider.checkout.sessions.retrieve;
 for(let index=0;index<20;index++){
  const org=`abandoned-${index}`,id=f.eligibility.trialCheckoutId(org),sessionId=`cs_abandoned_${index}`;
  const receipt=structuredClone(f.receipt);receipt.sessionId=sessionId;
  receipt.params.client_reference_id=org;receipt.params.metadata.organizationId=org;receipt.params.subscription_data.metadata.organizationId=org;
  const old=new Date(Date.now()-3600000-index*1000);
  f.state().jobs.set(id,{id,organizationId:org,type:'TRIAL_CHECKOUT_PENDING',status:'open',payload:receipt,updatedAt:old,createdAt:old,attempts:0});
  sessions.set(sessionId,{...structuredClone(f.session),id:sessionId,client_reference_id:org,metadata:{...receipt.params.metadata},status:index%2?'open':'expired',subscription:null});
 }
 const malformed=f.state().jobs.get(f.eligibility.trialCheckoutId('abandoned-19'));malformed.payload.version=0;
 f.provider.checkout.sessions.retrieve=async(id,params,options)=>sessions.has(id)?structuredClone(sessions.get(id)):retrieve(id,params,options);
 const first=await f.api.retryRejectedTrials();assert.equal(first.unfulfilledCanceled,0);assert.equal(f.effects.cancel.length,0);
 assert.equal(f.state().jobs.get(f.eligibility.trialCheckoutId('abandoned-0')).status,'expired');
 assert.equal(malformed.status,'open'); // Snapshot reference is replaced by fixture writes.
 assert.equal(f.state().jobs.get(malformed.id).status,'review');
 const second=await f.api.retryRejectedTrials();assert.equal(second.unfulfilledCanceled,1);
 assert.equal(f.state().jobs.get(f.ids.accessId).payload.state,'rejected');assert.equal(f.effects.cancel.length,1);assert.equal(f.effects.cancel[0].id,'sub_trial');assert.equal(f.state().grants.length,0);
});

test('persistently failing cancellation retries rotate so a newer pending cancellation is still attempted',async()=>{
 const f=fixture();f.flags.cancelFailure=true;await f.api.rejectManagedTrialAndCancel('org','social_business_used','sub_trial');
 const newer=[...f.state().jobs.values()].find(row=>row.type==='TRIAL_BILLING_RETRY');
 for(let index=0;index<10;index++){
  const old=new Date(Date.now()-3600000-index*1000),id=`old-retry-${index}`;
  f.state().jobs.set(id,{...structuredClone(newer),id,updatedAt:old,createdAt:old,attempts:0});
 }
 await f.api.retryRejectedTrials();assert.equal(f.state().jobs.get(newer.id).attempts,0);
 await f.api.retryRejectedTrials();assert.equal(f.state().jobs.get(newer.id).attempts,1);
 assert.equal(f.state().jobs.get(newer.id).status,'pending');assert.equal(f.state().sub.status,'billing_review');
});

test('ambiguous and crash-stuck reminder sends remain explicit durable review items and never silently finalize or resend',async()=>{
 const f=fixture();await f.api.fulfillManagedTrialCheckout(f.provider,'cs_trial');f.flags.mailFailure=true;
 assert.equal((await f.api.sendManagedTrialReminder(f.provider,'sub_trial')).pending,true);
 const reminder=[...f.state().jobs.values()].find(row=>row.type==='TRIAL_REMINDER');assert.equal(reminder.status,'unknown');
 f.flags.mailFailure=false;
 const retry=await f.api.sendManagedTrialReminder(f.provider,'sub_trial');assert.equal(retry.pending,true);assert.equal(retry.review,true);assert.equal(retry.duplicate,undefined);
 assert.equal(f.state().jobs.get(reminder.id).status,'review');assert.equal(f.effects.emails.length,1);
 const again=await f.api.sendManagedTrialReminder(f.provider,'sub_trial');assert.equal(again.review,true);assert.equal(again.pending,true);assert.equal(f.effects.emails.length,1);
 const stuck=fixture();await stuck.api.fulfillManagedTrialCheckout(stuck.provider,'cs_trial');
 const id=`trial-reminder:${stuck.eligibility.identityHash(`sub_trial:${stuck.remote.trial_end}`).slice(0,40)}`,old=new Date(Date.now()-600000);
 stuck.state().jobs.set(id,{id,organizationId:'org',type:'TRIAL_REMINDER',status:'sending',payload:{version:1,subscriptionId:'sub_trial',trialEnd:stuck.remote.trial_end,livemode:false},updatedAt:old,createdAt:old,attempts:1});
 const result=await stuck.api.sendManagedTrialReminder(stuck.provider,'sub_trial');assert.equal(result.review,true);assert.equal(result.pending,true);assert.equal(stuck.state().jobs.get(id).status,'review');assert.equal(stuck.effects.emails.length,0);
});
