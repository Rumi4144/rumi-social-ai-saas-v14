const {test}=require('node:test'),assert=require('node:assert/strict');
const {load}=require('./helpers/weekly-load.cjs');
function fixture(sessions){
 const calls=[],subscription={organizationId:'org',stripeCustomerId:'cus_owned',stripeSubscriptionId:'sub_old',status:'canceled'};
 class StripeMock{
  prices={retrieve:async()=>({livemode:false,active:true,type:'recurring',billing_scheme:'per_unit',currency:'usd',unit_amount:1900,recurring:{usage_type:'licensed',interval:'month',interval_count:1}})};
  subscriptions={list:async q=>{assert.equal(q.customer,'cus_owned');return{data:[],has_more:false};}};
  checkout={sessions:{list:async q=>{assert.equal(q.customer,'cus_owned');assert.equal(q.status,'open');return{data:sessions,has_more:false};},expire:async id=>calls.push(['expire',id]),create:async params=>{calls.push(['create',params]);return{url:'https://checkout.stripe.com/paid-new'};}}};
 }
 const tx={$queryRaw:async()=>[],subscription:{findUniqueOrThrow:async()=>subscription}};
 const api=load('app/api/billing/checkout/route.ts',{
  stripe:StripeMock,'next/server':{NextResponse:{json:(body,o)=>({body,status:o?.status||200})}},
  '@/lib/prisma':{prisma:{subscription:{findUnique:async q=>{assert.equal(q.where.organizationId,'org');return subscription;}},$transaction:async fn=>fn(tx)}},
  '@/lib/auth/context':{tenantContext:async()=>({organizationId:'org',userId:'owner',role:'owner',organization:{name:'Owned business'}})},
  '@/lib/http/errors':{apiError:error=>{throw error;}},
  '@/lib/billing/packages':{PACKAGE_KEYS:['starter','creator','business','agency'],PACKAGE_CATALOG:{starter:{priceUsd:19}},configuredPlanPrice:plan=>'price_'+plan},
  '@/lib/billing/access':{canManageBilling:role=>role==='owner',billingBaseUrl:()=>'https://rumi.test'},
  '@/lib/billing/mode':{stripeBillingConfigurationValid:()=>true,stripeObjectMatchesBillingMode:value=>value===false},
  // These keep the regression applicable after the separately owned trial route integration.
  '@/lib/billing/trial-checkout':{TrialCheckoutError:class extends Error{},createManagedTrialCheckout:async()=>assert.fail('Ordinary checkout must not start a managed trial')},
  '@/lib/billing/trial-eligibility':{TrialEligibilityError:class extends Error{},trialBillingEnabled:()=>true},
 });
 return{calls,post:()=>api.POST({json:async()=>({plan:'starter'})})};
}
const trial={id:'cs_trial',mode:'subscription',url:'https://checkout.stripe.com/free-trial',metadata:{organizationId:'org',plan:'starter',trial_program:'five_day_daily_v1'}};
const paid={id:'cs_paid',mode:'subscription',url:'https://checkout.stripe.com/paid-existing',metadata:{organizationId:'org',plan:'starter'}};
const previousWebhook=process.env.STRIPE_WEBHOOK_SECRET;process.env.STRIPE_WEBHOOK_SECRET='fixture-only';
test.after(()=>{if(previousWebhook===undefined)delete process.env.STRIPE_WEBHOOK_SECRET;else process.env.STRIPE_WEBHOOK_SECRET=previousWebhook;});
test('ordinary paid checkout expires a matching open trial session and creates the requested paid contract',async()=>{
 const f=fixture([trial]),result=await f.post();assert.equal(result.status,200);assert.equal(result.body.url,'https://checkout.stripe.com/paid-new');
 assert.equal(f.calls[0][0],'expire');assert.equal(f.calls[0][1],'cs_trial');assert.equal(f.calls[1][0],'create');
 const params=f.calls[1][1];assert.equal(params.metadata.trial_program,undefined);assert.equal(params.subscription_data.trial_period_days,undefined);assert.equal(params.line_items[0].price,'price_starter');
});
test('ordinary checkout reuses its legitimate paid session even when a same-plan trial session appears first',async()=>{
 const f=fixture([trial,paid]),result=await f.post();assert.equal(result.status,200);assert.equal(result.body.url,paid.url);assert.deepEqual(f.calls,[]);
});
