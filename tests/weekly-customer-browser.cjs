// Real customer components against isolated responses. No provider calls or live posting.
const sharp=require('sharp');
const {chromium}=require('playwright'),esbuild=require('esbuild'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),out=fs.mkdtempSync(path.join(os.tmpdir(),'weekly-customer-'));let server,browser,jpeg;
const svg='data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><defs><linearGradient id="bg"><stop stop-color="#ffd58b"/><stop offset="1" stop-color="#e7f4e9"/></linearGradient></defs><rect width="800" height="1000" fill="url(#bg)"/><text x="55" y="85" font-size="26" font-family="Arial" fill="#173e31">RUMI GUITARS</text><ellipse cx="400" cy="590" rx="170" ry="230" fill="#c3863e"/><rect x="373" y="175" width="54" height="420" rx="16" fill="#694127"/><circle cx="400" cy="560" r="55" fill="#382b1f"/><text x="55" y="900" font-size="45" font-weight="bold" font-family="Arial" fill="#173e31">Find your sound.</text></svg>').toString('base64');
const item=(id,extra={})=>({id,campaignId:'campaign',brandId:'brand',date:'2026-11-02',plannedDate:'2026-11-02',canChangeDate:true,day:1,type:'post',kind:'image',headline:'Find your sound',caption:'A real product. A sound that is yours.',status:'draft',isReady:true,approvalBlockedReason:null,previewUrl:'/api/media/'+id,mediaUrl:'/api/media/'+id,mediaKind:'image',assetId:id,downloadUrl:null,platforms:['facebook'],needsAttention:false,deliveries:[],changeRequest:null,nextAction:'review',...extra});
let items=[item('ready'),item('unfinished',{type:'reel_post',kind:'motion_reel',headline:'A closer look',isReady:false,approvalBlockedReason:'Finish the reel before approving.',nextAction:'finish_motion_reel'}),item('partial',{status:'published',headline:'A post needing attention',needsAttention:true,deliveries:[{id:'one',connectionId:'facebook',platform:'facebook',account:'Rumi Guitars',status:'published',scheduledFor:'2026-11-02T10:00:00Z',error:null,publishedAt:'2026-11-02T10:00:00Z'},{id:'two',connectionId:'instagram',platform:'instagram',account:'Rumi Guitars',status:'failed',scheduledFor:'2026-11-02T10:00:00Z',error:'Account needs reconnecting.',publishedAt:null}]})];
const requests=[],errors=[];let dateConflict=false;
const data=(viewer,legacy=false,compact=false)=>({organizationId:'org',canManage:!viewer,brands:[{id:'brand',name:'Rumi Guitars'}],brand:{id:'brand',name:'Rumi Guitars',website:'https://example.test',logoUrl:null},weekStart:'2026-11-02',weekEnd:'2026-11-08',weekNumber:2,pack:legacy?null:{id:'pack',status:'needs_attention',pendingJobs:0,nextJobId:null},items:legacy?Array.from({length:55},(_,i)=>item('old-'+i)):compact?Array.from({length:7},(_,i)=>item('week-'+i,{date:`2026-11-0${i+2}`,plannedDate:`2026-11-0${i+2}`,canChangeDate:i!==6,day:i+1,headline:i?'Find your sound':'Rumi 41-inch Acoustic Guitar — Premium Steel String Folk Guitar for Beginners & Professionals',status:i===6?'published':'draft'})):items,prepare:{allowed:legacy,reason:legacy?null:'Pack exists',mix:{images:6,motionReels:1,aiVideos:0},preparationCredits:15,completionCredits:4,totalCredits:19,availableCredits:100,warnings:[],motionAvailable:true,aiVideoAvailable:true},plan:{key:'starter',label:'Intro',weeklyPosts:7,mix:{images:6,motionReels:1,aiVideos:0},oneTime:false,postsThisWeek:7},annualPlan:{weeks:52,days:364,cycle:1,preparedWeeks:2,generatedPosts:14,startsOn:'2026-10-26'}});
(async()=>{
 jpeg=await sharp(Buffer.from(svg.split(',')[1],'base64')).jpeg().toBuffer();
 fs.writeFileSync(path.join(out,'entry.tsx'),`import React from 'react';import{createRoot}from'react-dom/client';import Workspace from ${JSON.stringify(repo+'/components/weekly/WeeklyWorkspace')};import ${JSON.stringify(repo+'/app/globals.css')};createRoot(document.getElementById('root')!).render(<Workspace isAdmin={location.pathname.endsWith('/admin')}/>);`);
 await esbuild.build({entryPoints:[path.join(out,'entry.tsx')],bundle:true,outfile:path.join(out,'app.js'),nodePaths:[repo+'/node_modules'],jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_APP_URL':'"https://rumisocialai.com"'}});
 server=http.createServer(async(req,res)=>{const url=new URL(req.url,'http://local');if(['/app.js','/app.css'].includes(url.pathname)){res.setHeader('Content-Type',url.pathname.endsWith('css')?'text/css':'application/javascript');return res.end(fs.readFileSync(path.join(out,url.pathname.slice(1))));}if(url.pathname.startsWith('/api/media/')){res.setHeader('Content-Type','image/jpeg');return res.end(jpeg);}if(url.pathname==='/api/weekly'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(data(req.headers.referer?.includes('/viewer'),req.headers.referer?.includes('/saved-posts'),req.headers.referer?.includes('/compact-week'))));}if(url.pathname==='/api/social/connections'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({connections:[{id:'facebook',provider:'facebook',accountName:'Rumi Facebook',status:'connected'},{id:'instagram',provider:'instagram',accountName:'Rumi Instagram',status:'connected'}]}));}if(url.pathname==='/api/publishing/status'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({jobs:[]}));}if(url.pathname.endsWith('/download')){requests.push({method:req.method,path:url.pathname});res.setHeader('Content-Type','image/jpeg');res.setHeader('Content-Disposition','attachment; filename="approved-post.jpg"');return res.end(jpeg);}if(req.method==='PATCH'&&url.pathname.endsWith('/date')){let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw),id=url.pathname.split('/').at(-2);requests.push({method:req.method,path:url.pathname,body});res.setHeader('Content-Type','application/json');if(dateConflict){res.statusCode=409;return res.end(JSON.stringify({error:'This date changed. Refresh before editing it.'}));}items=items.map(value=>value.id===id?{...value,plannedDate:body.plannedDate}:value);return res.end(JSON.stringify({plannedDate:body.plannedDate}));}if(req.method==='PATCH'&&url.pathname.startsWith('/api/weekly/items/')){let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw),id=url.pathname.split('/').pop();requests.push({method:req.method,path:url.pathname,body});items=items.map(value=>value.id!==id?value:body.action==='approve'?{...value,status:'approved',downloadUrl:url.pathname+'/download'}:{...value,changeRequest:{comment:body.comment,createdAt:new Date().toISOString()},approvalBlockedReason:'Your changes are with your workspace team.',isReady:false});res.setHeader('Content-Type','application/json');return res.end('{}');}if(url.pathname.startsWith('/api/')){requests.push({method:req.method,path:url.pathname});res.statusCode=500;return res.end('{}');}res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body class="public-page"><main id="root"></main><script src="/app.js"></script></body></html>');});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 browser=await chromium.launch(require('./browser-launch.cjs')());const context=await browser.newContext({viewport:{width:1440,height:1100},acceptDownloads:true});const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));const base='http://127.0.0.1:'+server.address().port;await page.goto(base);await page.getByRole('heading',{name:'This Week',exact:true}).waitFor();await page.getByTestId('weekly-post-ready').waitFor();assert.equal(requests.length,0,'Opening a weekly workspace must never mutate or generate');
 assert.equal(await page.getByRole('heading',{name:'Previously saved posts',exact:true}).count(),0);
 assert.equal(await page.getByText('Your saved weeks',{exact:true}).count(),1);
 assert.doesNotMatch(await page.locator('body').innerText(), /of 52|your year is planned/i);
 const ready=page.getByTestId('weekly-post-ready'),unfinished=page.getByTestId('weekly-post-unfinished'),partial=page.getByTestId('weekly-post-partial');await page.waitForFunction(()=>document.querySelector('[data-testid=weekly-post-ready] img')?.naturalWidth===800);assert.ok(await unfinished.getByRole('button',{name:'Approve post',exact:true}).isDisabled());
 // Use the real authenticated page spacing, including room for the sidebar.
 const compactQa=process.env.WEEKLY_COMPACT_QA_DIR || path.join(repo,'qa-weekly','gallery');fs.mkdirSync(compactQa,{recursive:true});
 await page.evaluate(()=>{document.body.className='authenticated';});
 for(const viewport of [{width:1366,height:768},{width:1920,height:1080},{width:390,height:844}]){
   await page.setViewportSize(viewport);
   await ready.scrollIntoViewIfNeeded();
   const cardBox=await ready.boundingBox(),buttonBox=await ready.getByRole('button',{name:'Approve post',exact:true}).boundingBox();
   const imageBox=await ready.locator('img').first().boundingBox();
   assert.ok(imageBox.height<350,'Gallery previews must leave room for dates and actions');assert.ok(imageBox.width<280,'Cards should use narrow gallery columns');assert.equal(await ready.getByRole('button',{name:/Enlarge image/}).evaluate(el=>getComputedStyle(el).padding),'0px','Photo should fill its tile without button padding');
   assert.equal(await ready.getByRole('button',{name:'Approve post',exact:true}).evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(23, 108, 94)','Approval must stand out from secondary actions');
   assert.ok(buttonBox.y+buttonBox.height-cardBox.y<440,'Approval must stay close to the preview');
   const before=await ready.boundingBox();await ready.getByRole('button',{name:'Show post details',exact:true}).click();await ready.locator('summary').click();
   const openButton=await ready.getByRole('button',{name:'Approve post',exact:true}).boundingBox();
   const after=await ready.boundingBox();
   assert.ok(Math.abs((openButton.y-after.y)-(buttonBox.y-before.y))<2,'Opening captions must not push approval away');
   await ready.locator('summary').click();await ready.getByRole('button',{name:'Hide post details',exact:true}).click();
   await ready.scrollIntoViewIfNeeded();
   await page.screenshot({path:path.join(compactQa,`weekly-${viewport.width}.png`)});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Compact cards must not overflow');
 }
 await page.setViewportSize({width:1366,height:768});
 await ready.locator('img').first().click();
 const dialog=page.getByRole('dialog',{name:'Full-size preview: Find your sound'});await dialog.waitFor();
 assert.ok((await dialog.locator('img').boundingBox()).height>300,'Full-size image remains available');
 await page.keyboard.press('Escape');assert.equal(await dialog.isVisible(),false);
 assert.ok(await ready.getByRole('button',{name:/Enlarge image/}).evaluate(el=>el===document.activeElement),'Closing preview returns keyboard focus');
 await page.evaluate(()=>{document.body.className='public-page';});await page.setViewportSize({width:1440,height:1100});
 // Editing the date stays a planning action; the same saved card remains in place.
 await ready.getByRole('button',{name:/Change planned date/}).click();
 await ready.getByLabel('Planned post date',{exact:true}).fill('2026-11-10');
 await ready.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(requests.length,0);
 await ready.getByRole('button',{name:/Change planned date/}).click();
 assert.equal(await ready.getByLabel('Planned post date',{exact:true}).inputValue(),'2026-11-02');await page.screenshot({path:path.join(compactQa,'edit-date.png')});
 await ready.getByLabel('Planned post date',{exact:true}).fill('2026-11-10');
 await ready.getByRole('button',{name:'Save date',exact:true}).click();await ready.getByText(/Tue, Nov 10/).waitFor();
 assert.deepEqual(requests[0].body,{plannedDate:'2026-11-10',expectedDate:'2026-11-02'});
 assert.equal(items[0].date,'2026-11-02');assert.equal(items[0].status,'draft');
 await page.reload();await ready.getByText(/Tue, Nov 10/).waitFor();
 dateConflict=true;await ready.getByRole('button',{name:/Change planned date/}).click();
 await ready.getByLabel('Planned post date',{exact:true}).fill('2026-11-11');await ready.getByRole('button',{name:'Save date',exact:true}).click();
 await ready.getByText('This date changed. Refresh before editing it.',{exact:true}).waitFor();
 assert.equal(items[0].plannedDate,'2026-11-10');await ready.getByRole('button',{name:'Cancel',exact:true}).click();dateConflict=false;
 requests.length=0;
 await ready.getByRole('button',{name:'Approve post',exact:true}).click();await ready.getByRole('button',{name:'Download post',exact:true}).waitFor();assert.equal(requests[0].body.action,'approve');assert.equal(requests.length,1,'Approval must not schedule or post');const download=page.waitForEvent('download');await ready.getByRole('button',{name:'Download post',exact:true}).click();const savedDownload=await download;assert.equal(savedDownload.suggestedFilename(),'approved-post.jpg');const downloaded=await sharp(await savedDownload.path()).metadata();assert.equal(downloaded.format,'jpeg');assert.equal(downloaded.width,800);assert.equal(downloaded.height,1000);assert.equal(requests.filter(r=>r.method==='PATCH').length,1,'Download does not change status');

 // A changed planned date is the default delivery choice, including while the panel is open.
 await ready.getByRole('button',{name:'Show post details',exact:true}).click();
 await ready.getByRole('button',{name:'Post or schedule',exact:true}).click();
 await ready.getByLabel('Posting date and time',{exact:true}).waitFor();
 assert.equal(await ready.getByRole('combobox',{name:/^When/}).inputValue(),'later');
 assert.equal(await ready.getByLabel('Posting date and time',{exact:true}).inputValue(),'2026-11-10T10:00');
 await ready.getByRole('combobox',{name:/^When/}).selectOption('now');
 await page.getByRole('button',{name:'Refresh',exact:true}).click();
 assert.equal(await ready.getByRole('combobox',{name:/^When/}).inputValue(),'now','Unchanged data must preserve an explicit Post now choice');
 await ready.getByRole('button',{name:/Change planned date/}).click();
 await ready.getByLabel('Planned post date',{exact:true}).fill('2026-11-12');
 await ready.getByRole('button',{name:'Save date',exact:true}).click();
 await ready.getByText(/Thu, Nov 12/).waitFor();
 assert.equal(await ready.getByRole('combobox',{name:/^When/}).inputValue(),'later','Saving a different date switches the open panel to scheduling');
 assert.equal(await ready.getByLabel('Posting date and time',{exact:true}).inputValue(),'2026-11-12T10:00');
 await page.reload();await ready.getByText(/Thu, Nov 12/).waitFor();
 await ready.getByRole('button',{name:'Show post details',exact:true}).click();
 await ready.getByRole('button',{name:'Post or schedule',exact:true}).click();
 assert.equal(await ready.getByRole('combobox',{name:/^When/}).inputValue(),'later');
 assert.equal(await ready.getByLabel('Posting date and time',{exact:true}).inputValue(),'2026-11-12T10:00','Reload must retain the saved date');
 await ready.getByRole('button',{name:'Post or schedule',exact:true}).click();
 await ready.getByRole('button',{name:'Hide post details',exact:true}).click();

 // A confirmed delivery updates this card in place instead of removing it.
 const originalOrder=await page.locator('[data-testid^=weekly-post-]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-testid')));
 items=items.map(value=>value.id==='ready'?{...value,status:'published',deliveries:[{id:'posted',connectionId:'facebook',platform:'facebook',account:'Rumi Guitars',status:'published',scheduledFor:'2026-11-02T10:00:00Z',publishedAt:'2026-11-02T10:00:00Z',error:null}]}:value);
 await page.getByRole('button',{name:'Refresh',exact:true}).click();await ready.getByText('Posted',{exact:true}).first().waitFor();
 assert.deepEqual(await page.locator('[data-testid^=weekly-post-]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-testid'))),originalOrder);
 assert.ok(await ready.getByRole('button',{name:'Download post',exact:true}).isVisible());
 assert.equal(await ready.getByRole('button',{name:'Approve post',exact:true}).count(),0);assert.equal(await ready.getByRole('button',{name:/Change planned date/}).count(),0);
  await unfinished.getByRole('button',{name:'Show post details',exact:true}).click();await unfinished.getByRole('button',{name:'Request changes',exact:true}).click();await unfinished.getByLabel('What should we change?').fill('Use three real product photos, not a single still.');await unfinished.getByRole('button',{name:'Send change request',exact:true}).click();await unfinished.getByText('Requested change:',{exact:true}).waitFor();assert.equal(requests.at(-1).body.action,'request_changes');
 await partial.getByRole('button',{name:'Show post details',exact:true}).click();
 assert.ok(await partial.locator('li').filter({hasText:'Facebook · Rumi Guitars: Posted'}).count());
 assert.ok(await partial.locator('li').filter({hasText:'Instagram · Rumi Guitars: Posting failed'}).count());
 await partial.getByRole('button',{name:'Post or schedule',exact:true}).click();await partial.getByText('Instagram · Rumi Instagram',{exact:true}).waitFor();assert.equal(await partial.getByText('facebook · Rumi Facebook',{exact:true}).count(),0,'Already posted account must be excluded from retry');assert.ok(await partial.getByText('Posting failed',{exact:false}).count());
 const qa=path.join(repo,'qa-weekly');fs.mkdirSync(qa,{recursive:true});await page.screenshot({path:path.join(qa,'customer-weekly-desktop.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.goto(base+'/viewer');await page.getByText('You have read-only access.',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Approve post',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Request changes',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:/Change planned date/}).count(),0);assert.equal(await page.getByRole('button',{name:'Post or schedule',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:/Finish reel|Resume remaining/}).count(),0);assert.ok(await page.getByRole('button',{name:'Download post',exact:true}).count());const dimensions=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(dimensions.scroll<=dimensions.width+1,'Mobile page must not overflow');await page.screenshot({path:path.join(qa,'customer-weekly-mobile.png'),fullPage:true});assert.deepEqual(errors,[]);assert.ok(!requests.some(r=>/publishing\/(schedule|now)|reel-completion|product-video|campaigns\/process/.test(r.path)),'Test must never invoke generation or posting');const beforeSavedView=requests.length;await page.goto(base+'/saved-posts');await page.getByRole('heading',{name:'Your next seven days, prepared for you',exact:true}).waitFor();
 assert.equal(await page.locator('[data-testid^=weekly-post-]').count(),0,'Even an older API response with 55 legacy drafts must not flood This Week');
 await page.getByText('7 posts total across seven days · one per day.',{exact:true}).waitFor();
 await page.getByText('6 image posts · 1 motion reel',{exact:true}).waitFor();
 assert.ok(await page.getByRole('button',{name:'Prepare my week · 19 credits',exact:true}).isEnabled());
 assert.equal(await page.getByRole('button',{name:/Finish reel|Resume remaining/}).count(),0);
 assert.equal(await page.getByRole('link',{name:'View older drafts and campaigns in Admin →',exact:true}).count(),0);
 await page.getByRole('combobox',{name:'Post combination'}).selectOption('images');
 await page.getByText('7 image posts',{exact:true}).waitFor();
 assert.ok(await page.getByRole('button',{name:'Prepare my week · 15 credits',exact:true}).isEnabled());
 await page.goto(base+'/saved-posts/admin');await page.getByRole('link',{name:'View older drafts and campaigns in Admin →',exact:true}).waitFor();
 assert.equal(await page.getByRole('link',{name:'View older drafts and campaigns in Admin →',exact:true}).getAttribute('href'),'/campaigns');
 assert.equal(await page.locator('[data-testid^=weekly-post-]').count(),0);
 assert.equal(requests.length,beforeSavedView,'Viewing the weekly setup must not generate, charge, reschedule or remove drafts');
 await page.screenshot({path:path.join(qa,'customer-weekly-seven-posts.png'),fullPage:true});

 await page.goto(base+'/compact-week');await page.getByTestId('weekly-post-week-0').waitFor();
 await page.evaluate(()=>{document.body.className='authenticated';});
 for(const viewport of [{width:1366,height:768},{width:1920,height:1080}]){
   await page.setViewportSize(viewport);await page.evaluate(()=>scrollTo(0,0));
   const count=viewport.width>=1800?7:4;
   for(let i=0;i<count;i++){
     const card=page.getByTestId('weekly-post-week-'+i);
     const action=await card.getByRole('button',{name:i===6?'Download post':'Approve post',exact:true}).boundingBox();
     assert.ok(action.y+action.height<=viewport.height,`First-row approval must be visible on ${viewport.width}x${viewport.height} without scrolling`);
   }
   await page.screenshot({path:path.join(compactQa,`ready-week-${viewport.width}.png`)});
 }
 assert.equal(await page.getByTestId('weekly-post-week-6').getByText('Posted',{exact:true}).count(),1);
  assert.deepEqual(errors,[]);console.log('PASS: compact gallery, clickable previews, persisted date editing, stale-date protection, approval, downloads, retained posts, platform controls and responsive layouts.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await browser?.close();server?.close();});
