const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load}=require('./helpers/weekly-load.cjs');
const worker=(prisma,complete)=>load('lib/weekly/repair.ts',{'@/lib/prisma':{prisma},'./reel-completion':{weeklyReelAction:complete}});
test('Rumi study cards render as portraits with escaped text',async()=>{
 const {studyCard}=worker({});
 const {svgToPublishJpeg}=load('lib/render/raster.ts');
 assert.equal(studyCard('A'.repeat(20),1),null);
 assert.match(studyCard('Notes & <tags>',1),/&amp; &lt;tags&gt;/);
 for (const [day,title] of [[2,'Keep One Note After Practice'],[3,'Look Closely Before You Play'],[5,'Your Before-Playing Checklist'],[6,'Listen Beyond The First Phrase'],[7,'Find What Invites You Back']]){
 const jpeg=await svgToPublishJpeg(studyCard(title,day));
 const {width,height}=await require('sharp')(jpeg).metadata();
 assert.deepEqual([width,height],[1080,1350]);
 }
});
test('only existing uploads can finish, without creating a new reservation',async()=>{
 let ready=false, actions=[];
 const db={job:{findMany:async()=>[{id:'paid',organizationId:'org',payload:{pathname:'x.mp4',contentItemId:'i'}}]},mediaAsset:{findFirst:async()=>ready},contentItem:{findFirst:async()=>true},$transaction:async f=>f(db)};
 const {finishUploadedReels}=worker(db,async(_,org,input)=>actions.push(input.action));
 await finishUploadedReels();assert.equal(actions.length,0);
 ready=true;await finishUploadedReels();assert.deepEqual(actions,['complete']);
});
