// Local v9 -> /v2 -> v12 -> rollback cache rehearsal; no production requests.
// The fixture maps /v2 to the exact same index bytes as /. Verify nginx alias
// separately against the built image, since this test abstracts the proxy.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {createServer}=require('node:http');
const {resolve,extname,join}=require('node:path');
const {chromium}=require('../../reddit/node_modules/playwright-core');
const root=resolve(__dirname,'../../assets/game'),baseline=process.env.WBC_BASE_ASSETS;
const packPath=process.env.WBC_PACK;
assert(baseline&&packPath,'Set WBC_BASE_ASSETS to the pre-release game folder and WBC_PACK to a local captured pack');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png'};
let phase='baseline',holdV9=true;
const server=createServer(async (req,res)=>{
  const u=new URL(req.url,'http://localhost');
  const selected=phase==='preview'&&(u.pathname!=='/sw.js'||!holdV9)?root:baseline;
  const v2=['/v2','/v2/'].includes(u.pathname);
  if(v2&&phase==='rollback')return res.writeHead(404,{'content-type':'text/html'}).end('<h1>No v2 route</h1>');
  const asset=/^\/v2(\/(?:vendor\/three\.min\.js|npc(?:-models)?\.js|plant-control\.js|icon-192\.png))$/.exec(u.pathname);
  const previewAsset=/^\/v2(\/digital-twin\/(?:geometry\.js|preview\.js|plan-fallback\.js|worker\.js|shaders\.js|preview\.css))$/.exec(u.pathname);
  const name=u.pathname==='/'||v2?'/index.html':asset?.[1]||(phase==='preview'&&previewAsset?.[1])||u.pathname;
  const f=resolve(selected,'.'+name);
  try{
    if(!f.startsWith(selected+'/'))throw Error('outside root');
    const body=await fs.readFile(f);
    res.writeHead(200,{'content-type':mime[extname(f)]||'application/octet-stream','cache-control':'no-cache'}).end(body);
  }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
const cacheReady=(p,name)=>p.waitForFunction(async name=>navigator.serviceWorker.controller&&
  await caches.has(name)&&!(await caches.keys()).some(v=>v.startsWith('wbc-v')&&v!==name),name,{timeout:25000});
const waitCached=(p,name,marker)=>p.waitForFunction(async ([name,marker])=>{
  const r=await (await caches.open(name)).match('/index.html');return r?.ok&&(await r.text()).includes(marker);
},[name,marker],{timeout:25000});
const checkRoot=async(p)=>{
  await p.waitForFunction(()=>document.querySelectorAll('#npc-panel li:not(.npc-worker)').length===3);
  assert.equal(await p.getByRole('dialog').count(),0);
  assert.deepEqual(await p.locator('#npc-panel li:not(.npc-worker) b').allTextContents(),['Nia','Iris','Moss']);
};
async function main(){
  const pack=JSON.parse(await fs.readFile(packPath,'utf8'));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin=`http://localhost:${server.address().port}`;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
  try{
    const ctx=await browser.newContext({viewport:{width:1100,height:760}});
    await ctx.route('https://worldpack.izdrail.com/**',r=>r.fulfill({json:pack,headers:{'access-control-allow-origin':'*'}}));
    const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto(origin+'/');await cacheReady(p,'wbc-v9');await checkRoot(p);
    await p.evaluate(async pack=>{const db=await idb();await new Promise((resolve,reject)=>{const tx=db.transaction('kv','readwrite');tx.objectStore('kv').put(JSON.stringify({at:Date.now(),pack}),'wbc-pack1|E8 3PN');tx.oncomplete=resolve;tx.onerror=reject;});},pack);
    phase='preview';
    const v2=await p.goto(origin+'/v2');assert.equal(v2.status(),200);
    await p.getByRole('heading',{name:'Digital twin v2'}).waitFor();
    await p.getByRole('textbox').fill('E8 3PN');await p.getByRole('textbox').press('Enter');
    await p.waitForURL('**/v2?place=E8%203PN');await p.getByRole('dialog').waitFor();
    await p.waitForFunction(()=>Number(document.querySelector('.dt-dialog canvas')?.dataset.features)>0,{}, {timeout:30000});
    await cacheReady(p,'wbc-v9');await waitCached(p,'wbc-v9','const ROUTE_V2=');
    const index=await fetch(origin+'/').then(r=>r.text()),alias=await fetch(origin+'/v2').then(r=>r.text());assert.equal(index,alias);
    const slash=await fetch(origin+'/v2/?place=E8%203PN',{redirect:'manual'});assert.equal(slash.status,200);assert.equal(await slash.text(),index);
    assert.equal(await p.getByRole('link',{name:'Change postcode'}).getAttribute('href'),'/v2');
    if(process.env.WBC_SCREENSHOTS){await fs.mkdir(process.env.WBC_SCREENSHOTS,{recursive:true});await p.getByRole('combobox').selectOption('1');await p.screenshot({path:join(process.env.WBC_SCREENSHOTS,'v2-direct-route.png')});}
    await p.goto(origin+'/v2/?place=E8%203PN');
    await p.waitForFunction(()=>Number(document.querySelector('.dt-dialog canvas')?.dataset.features)>0,{}, {timeout:30000});
    assert.deepEqual(await p.evaluate(async()=> (await navigator.serviceWorker.getRegistrations()).map(r=>new URL(r.scope).pathname)),['/']);
    await ctx.setOffline(true);const offline=await p.goto(origin+'/');assert.equal(offline.status(),200);await checkRoot(p);
    console.log('v9 controlled online /v2 then offline root: PASS');
    await ctx.setOffline(false);holdV9=false;
    await p.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update();}).catch(()=>{});
    await cacheReady(p,'wbc-v12');await p.goto(origin+'/?twin=2');await checkRoot(p);
    assert.equal(await p.getByRole('button',{name:'Digital twin v2'}).count(),0);
    phase='rollback';
    const missing=await p.goto(origin+'/v2');assert.equal(missing.status(),404);
    await waitCached(p,'wbc-v12','const ROUTE_V2=');
    await ctx.setOffline(true);const offlineRollback=await p.goto(origin+'/');assert.equal(offlineRollback.status(),200);await checkRoot(p);
    await ctx.setOffline(false);await p.goto(origin+'/');await p.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update();}).catch(()=>{});
    await cacheReady(p,'wbc-v9');await p.goto(origin+'/');await checkRoot(p);assert.deepEqual(errors,[]);
    console.log('v12 catches no /v2 rollback 404 in root cache; online rollback returns to v9 and root NPCs: PASS');
    // A plain rollback gets unsafe again after v9 starts controlling. Pin the
    // route-safe shape instead, returning the previous NPC shell bytes at
    // both spellings and avoiding redirected/404 responses under old v9.
    phase='rollback-safe';
    const retired=await p.goto(origin+'/v2/');assert.equal(retired.status(),200);await checkRoot(p);
    const oldIndex=await fs.readFile(resolve(baseline,'index.html'),'utf8');
    assert.equal(await fetch(origin+'/v2',{redirect:'manual'}).then(r=>r.text()),oldIndex);
    assert.equal(await fetch(origin+'/v2/',{redirect:'manual'}).then(r=>r.text()),oldIndex);
    assert.equal(await fetch(origin+'/v2/sw.js').then(r=>r.status),404);
    assert.equal(await fetch(origin+'/v2/manifest.webmanifest').then(r=>r.status),404);
    assert.deepEqual(await p.evaluate(async()=> (await navigator.serviceWorker.getRegistrations()).map(r=>new URL(r.scope).pathname)),['/']);
    await waitCached(p,'wbc-v9','<title>Water-butt Craft');
    await ctx.setOffline(true);const offlineRetired=await p.goto(origin+'/');assert.equal(offlineRetired.status(),200);await checkRoot(p);
    console.log('v9-controlled revisit to retired /v2, then offline NPC root on route-safe rollback: PASS');
  }finally{await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);server.closeAllConnections();server.close();process.exitCode=1;});
