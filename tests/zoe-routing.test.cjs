const test=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript');
const api={};
new Function('exports',ts.transpileModule(require('fs').readFileSync('lib/extras/routing.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(api);
const source={domain:'WWW.RumiGuitars.com',projectId:'p',verified:true};
const guitar={domain:'rumiguitars.com',name:'Rumi',workspace:'Guitars',id:'g',organizationId:'1'};
const clinic={domain:'master-mind.us',name:'Clinic',workspace:'Clinic',id:'c',organizationId:'2'};
const choices=[clinic,guitar];
test('verified exact host beats default workspace and incompatible preferences',()=>{
 assert.equal(api.domainOf('https://WWW.RUMIGUITARS.com/shop'),'rumiguitars.com');
 assert.equal(api.domainOf('https://rumiguitars.com@other.com'),"");
 assert.equal(api.suggest(source,choices,api.fingerprint(clinic)),'g');
 assert.deepEqual(api.candidates(source,choices).options,[guitar]);
 for(const domain of ['rumiguitars.com.example.org','shop.rumiguitars.com',''])
  assert.equal(api.suggest({...source,domain},choices,null),'');
});
test('duplicate domains require selection until explicitly remembered',()=>{
 const both=[guitar,{...guitar,id:'other'}];
 assert.equal(api.suggest(source,both,null),'');
 assert.equal(api.suggest(source,both,api.fingerprint(guitar)),'g');
});
test('manual connections are per account and project and invalidated on change',()=>{
 const manual={...source,verified:false};
 assert.equal(api.suggest(manual,choices,null),'');
 assert.equal(api.suggest(manual,choices,api.fingerprint(guitar)),'g');
 assert.equal(api.suggest(manual,[clinic],api.fingerprint(guitar)),'');
 assert.equal(api.suggest(manual,[{...guitar,domain:'new.example'}],api.fingerprint(guitar)),'');
 const key=api.preferenceKey('u',manual);
 assert.notEqual(key,api.preferenceKey('other',manual));
 for(const field of [{projectId:'q'},{domain:'new.example'},{verified:true}])
  assert.notEqual(key,api.preferenceKey('u',{...manual,...field}));
});
