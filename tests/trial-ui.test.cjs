const {test}=require('node:test'),assert=require('node:assert/strict'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {load}=require('./helpers/weekly-load.cjs');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
function loadUI(file,mocks={},cache=new Map()){
 const full=path.resolve(__dirname,'..',file);if(cache.has(full))return cache.get(full).exports;const module={exports:{}};cache.set(full,module);
 const req=name=>{if(name in mocks)return mocks[name];if(name.startsWith('@/')||name.startsWith('.')){const base=name.startsWith('@/')?path.resolve(__dirname,'..',name.slice(2)):path.resolve(path.dirname(full),name);const target=['','.ts','.tsx'].map(ext=>base+ext).find(candidate=>fs.existsSync(candidate)&&fs.statSync(candidate).isFile());return loadUI(target,mocks,cache);}return require(name);};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(full,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,{module,exports:module.exports,require:req,process:mocks.__process||process,console,URL,Date,Response,Request,Buffer});return module.exports;
}
const Link=({children,...props})=>React.createElement('a',props,children);
function billing(trial,subscription={plan:'starter',status:'trialing',credits:100},env=process.env){
 const Page=loadUI('app/billing/page.tsx',{__process:{env},'next/link':Link,'@/lib/auth/context':{tenantContext:async()=>({organizationId:'org',role:'owner',isSuperAdmin:false})},'@/lib/prisma':{prisma:{subscription:{findUnique:async()=>subscription}}},'@/lib/billing/trial':{readManagedTrialAccess:async()=>trial}}).default;
 return Page().then(renderToStaticMarkup);
}
test('new pending-card billing requires plan-specific renewal acknowledgment; legacy billing retains its existing trial',async()=>{
 const legacy=await billing({managed:false,paid:false,status:'legacy',record:null});assert.match(legacy,/Your legacy trial/);assert.match(legacy,/no automatic subscription/);assert.doesNotMatch(legacy,/Start five-day trial/);
 const pending=await billing({managed:true,paid:false,status:'awaiting_card',record:{state:'awaiting_card'},expiresAt:null},{plan:'trial',status:'trialing',credits:0});assert.match(pending,/Five-day trial.*0 credits available/);assert.equal((pending.match(/type="checkbox"/g)||[]).length,4);for(const price of [19,39,79,199])assert.ok(pending.includes(`automatic $${price}/month renewal`));assert.match(pending,/href="\/trial"/);
});
test('active managed trial shows its server end date and selected monthly renewal price without offering another trial',async()=>{
 const html=await billing({managed:true,paid:false,status:'active',record:{state:'active',plan:'business'},expiresAt:'2026-12-31T16:00:00.000Z'},{plan:'business',status:'trialing',credits:97,stripeCustomerId:'cus_fixture',stripeSubscriptionId:'sub_fixture'});
 assert.match(html,/2026-12-31T16:00:00.000Z/);assert.match(html,/Business plan then renews at \$79\/month/);assert.match(html,/Manage or cancel trial renewal/);assert.doesNotMatch(html,/Start five-day trial/);
});
test('trial response validation rejects missing lifecycle/quota fields instead of displaying legacy or enabled creation',()=>{
 const {readTrialGuide}=load('components/trial/types.ts');assert.throws(()=>readTrialGuide({organizationId:'org',managed:false}),/verify your trial/);assert.throws(()=>readTrialGuide({organizationId:'org',managed:true,status:'active',slots:[]}),/verify your trial/);
});

test('rollout flag disables only new managed-trial checkout while preserving existing checkout choices',async()=>{
 const env={STRIPE_SECRET_KEY:'fixture-key',STRIPE_WEBHOOK_SECRET:'fixture-webhook',STRIPE_STARTER_PRICE_ID:'price_intro',STRIPE_CREATOR_PRICE_ID:'price_growth',STRIPE_BUSINESS_PRICE_ID:'price_business',STRIPE_AGENCY_PRICE_ID:'price_agency'};
 const pending={managed:true,paid:false,status:'awaiting_card',record:{state:'awaiting_card'},expiresAt:null},sub={plan:'trial',status:'trialing',credits:0};
 const off=await billing(pending,sub,env);assert.match(off,/Trial activation is being prepared/);assert.doesNotMatch(off,/Start five-day trial · Intro/);
 const on=await billing(pending,sub,{...env,FIVE_DAY_TRIAL_ENABLED:'true'});assert.match(on,/Start five-day trial · Intro/);assert.match(on,/automatic \$19\/month renewal/);
 const legacy=await billing({managed:false,paid:false,status:'legacy',record:null},undefined,env);assert.match(legacy,/Choose Intro/);assert.doesNotMatch(legacy,/Trial activation is being prepared/);
});
