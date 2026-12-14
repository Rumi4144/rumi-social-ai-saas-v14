const {test} = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
function load(file, fetch) {
  const result = {};
  const src = fs.readFileSync(require.resolve("../lib/publishing/" + file + ".ts"), "utf8");
  const code = ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  require("node:vm").runInNewContext(code,{exports:result, URL, URLSearchParams, AbortSignal, fetch, console, process:{env:{NEXT_PUBLIC_APP_URL:"https://example.org"}}});
  return result;
}
const {publicCaption,historicalIssue} = load("delivery-policy");
test("only remove the known production suffix",()=>{
  const text="Learn more at https://master-mind.us/.";
  assert.equal(publicCaption(text+" Video draft: moving scenes, audio, accessibility review and final export are still required."),text);
  assert.equal(publicCaption("Video draft: other copy"),"Video draft: other copy");
});
test("keep current, mixed and processing deliveries visible",()=>{
  const now=Date.parse("2026-12-14T18:00:00Z");
  const old={status:"failed",scheduledFor:"2026-11-14T18:00:00Z"};
  assert.equal(historicalIssue([old,{...old,status:"published"}],now),true);
  for(const status of ["processing","scheduled","publishing","retry"])assert.equal(historicalIssue([old,{...old,status}],now),false);
  assert.equal(historicalIssue([{...old,scheduledFor:"2026-12-10T18:00:00Z"}],now),false);
});
test("only retry Instagram transport failures before public submission",async()=>{
  const input={accountId:"abc",accessToken:"test",caption:"Test",mediaUrl:"/api/media/test"};
  const offline=load("instagram",async()=>{throw Error("offline")});
  assert.equal((await offline.publishInstagram(input)).retryable,true);
  const api=load("instagram",async url=>{
    const path=String(url);
    if(path.includes("example.org"))return {ok:true,arrayBuffer:async()=>Uint8Array.from([255,216,255]).buffer};
    if(path.includes("media_publish"))return {ok:false,status:503,json:async()=>({})};
    return {ok:true,status:200,json:async()=>({id:"abc",status_code:"FINISHED"})};
  });
  const result=await api.publishInstagram(input);
  assert.equal(result.needsReview,true);
  assert.equal(result.retryable,false);
});
