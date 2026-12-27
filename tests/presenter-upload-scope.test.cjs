const {test}=require('node:test'),assert=require('node:assert/strict');
const {load}=require('./helpers/weekly-load.cjs');
function fixture(){
 const refs=[];let index=0,cleanup;
 const {useUploadScope}=load('lib/workflow/upload-scope.ts',{react:{useRef:value=>refs[index++] ||= {current:value},useEffect:effect=>{cleanup ||= effect();}}});
 return {render:(org,allowed)=>{index=0;return useUploadScope(org,allowed);},unmount:()=>cleanup()};
}
test('pending presenter operations cannot survive a workspace switch, including a return to the original workspace',()=>{
 const f=fixture();const a=f.render('a',true).begin(true);assert.equal(a(),true);
 const b=f.render('b',true).begin(true);assert.equal(a(),false);assert.equal(b(),true);
 f.render('a',true);assert.equal(a(),false);assert.equal(b(),false);
});
test('a confirmed downgrade revokes pending presenter work permanently without revoking product-photo work',()=>{
 const f=fixture();let scope=f.render('a',true);const portrait=scope.begin(true),product=scope.begin();
 f.render('a',undefined);assert.equal(portrait(),true,'Catalog refresh alone does not revoke the last confirmed grant');
 scope=f.render('a',false);assert.equal(portrait(),false);assert.equal(product(),true);assert.equal(scope.begin(true),null);
 f.render('a',true);assert.equal(portrait(),false,'Re-upgrading cannot revive an old completion');assert.equal(product(),true);
});
test('only the latest operation in each upload channel can commit, and unmount revokes all completions',()=>{
 const f=fixture(),scope=f.render('a',true),old=scope.begin(true),latest=scope.begin(true),product=scope.begin();
 assert.equal(old(),false);assert.equal(latest(),true);assert.equal(product(),true,'Presenter and product decoding can run independently');
 f.unmount();assert.equal(latest(),false);assert.equal(product(),false);assert.equal(scope.begin(true),null);
});
