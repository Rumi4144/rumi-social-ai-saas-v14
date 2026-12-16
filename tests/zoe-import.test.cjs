const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const source = require('fs').readFileSync('lib/extras/zoe.ts','utf8');
const api = {};
new Function('exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(api);
const sender = {};
const file = new File(['video'],'test.mp4',{type:'video/mp4'});
const data = {file,type:'zoe-video',nonce:'one',title:'Classical guitar',url:'https://rumiguitars.com/guide'};
const event = {origin:'https://zoesignals.com',source:sender,data};
test('only the matching ZoeSignals tab and handshake may supply an MP4',()=>{
 for(const change of [{origin:'https://zoesignals.com.example.org'},{source:{}},{data:{...data,nonce:'two'}},{data:{...data,file:new File([],'empty.mp4',{type:'video/mp4'})}},{data:{...data,file:'https://example.org'}}])
  assert.equal(api.readVideo({...event,...change},sender,'one'),null);
 const result=api.readVideo(event,sender,'one');
 assert.equal(result.file,file);
 assert.ok(result.caption.includes(data.url));
});
test('unsafe or missing links omitted, four distinct captions retain the guide',()=>{
 for(const url of ['javascript:bad()','','https://user:pass@example.org'])
  assert.equal(api.readVideo({...event,data:{...data,url}},sender,'one').caption,data.title);
 const captions=api.destinations.map(p=>api.socialCaption(p,api.readVideo(event,sender,'one').caption));
 assert.equal(new Set(captions).size,4);
 assert.ok(captions.every(c=>c.includes(data.url)&&c.includes('#ClassicalGuitar')));
 assert.equal(api.socialCaption('x','unchanged'),'unchanged');
});
