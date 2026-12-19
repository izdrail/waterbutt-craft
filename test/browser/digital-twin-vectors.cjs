// Actual local FastAPI vector/pack endpoints and real Chromium, all inputs
// synthetic. The patched backend checkout must be provided explicitly.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {mkdirSync}=require('node:fs');
const {resolve,join}=require('node:path');
const {chromium}=require('../../reddit/node_modules/playwright-core');
const python=process.env.WBC_PYTHON,backend=process.env.WBC_WORLDPACK_SOURCE;
assert(python&&backend,'Set WBC_PYTHON to the backend virtualenv Python and WBC_WORLDPACK_SOURCE to the local backend branch');
const fixture=resolve(__dirname,'vector_fixture.py');
const local='http://127.0.0.1:8000';
const postcode='TE1 1ST',size=800;
let log='';
function start(){
  const p=spawn(python,[fixture],{env:{...process.env,PYTHONPATH:backend,PYTHONDONTWRITEBYTECODE:'1'},stdio:['ignore','pipe','pipe']});
  const ready=new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Local vector Fixture did not start')),12000);
    p.stderr.on('data',buf=>{log+=buf;if(log.includes('Uvicorn running on http://127.0.0.1:8000')){clearTimeout(timeout);resolve();}});
    p.once('exit',code=>{clearTimeout(timeout);reject(new Error(`Fixture exited: ${code}`));});
    p.once('error',err=>{clearTimeout(timeout);reject(err);});
    p.stdout.on('data',buf=>{log+=buf;});
  });
  return {p,ready};
}
function startFrontend(){
  const p=spawn(python,[resolve(__dirname,'../../tool/serve-twin-vectors.py'),'--port','0'],{stdio:['ignore','pipe','pipe']});
  const ready=new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Loopback game server did not start')),10000);
    p.stdout.on('data',buf=>{const found=buf.toString().match(/http:\/\/127\.0\.0\.1:\d+/);if(found){clearTimeout(timeout);resolve(found[0]);}});
    p.stderr.on('data',buf=>{log+=buf;});p.once('error',reject);p.once('exit',code=>reject(new Error(`Game server exited: ${code}`)));
  });
  return {p,ready};
}
async function run(){
  const child=start(),frontend=startFrontend();let browser=null;
  try{
    const [pageOrigin]=await Promise.all([frontend.ready,child.ready]);
    const route=`${pageOrigin}/?place=${encodeURIComponent(postcode)}&twin=2&vectors=1`;
    const response=await fetch(`${local}/api/v2/terrain/game/world?postcode=${encodeURIComponent(postcode)}&size=${size}`);
    assert.equal(response.status,200);const pack=await response.json();assert.equal(pack.contract,'wbc-world/1.3');
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
    for(const mismatch of [false,true]){
      const ctx=await browser.newContext({viewport:{width:1200,height:780},serviceWorkers:'block'});
      await ctx.route('**/*',async r=>{
        const u=new URL(r.request().url());
        if(u.origin==='https://worldpack.izdrail.com')return r.fulfill({json:{...pack,origin:{...pack.origin,easting:pack.origin.easting+(mismatch?1:0)}},headers:{'access-control-allow-origin':'*'}});
        if(u.origin===pageOrigin)return r.continue();
        return r.abort();
      });
      const page=await ctx.newPage(),requests=[],down=[],errors=[];
      page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')console.log('BROWSER',m.text());});page.on('requestfailed',r=>console.log('REQUEST FAILED',r.url(),r.failure()));page.on('request',r=>{const u=new URL(r.url());if(u.origin===pageOrigin&&u.pathname.endsWith('/vectors/v1'))requests.push(u);});page.on('response',r=>{const u=new URL(r.url());if(u.origin===pageOrigin&&u.pathname.endsWith('/vectors/v1')&&u.searchParams.has('tx'))down.push(Number(r.headers()['content-length']||0));});
      await page.goto(route,{waitUntil:'domcontentloaded'});const opened=Date.now();await page.getByRole('button',{name:'Digital twin v2'}).click();
      const d=page.getByRole('dialog'),canvas=d.locator('canvas');
      if(mismatch){
        await d.getByText(/local vector service unavailable/).waitFor({timeout:25000});
        assert.equal(requests.length,1);assert.equal(requests[0].searchParams.has('tx'),false);
        console.log('Mismatched vector origin refused; legacy raster preview remains usable.');
      }else{
        await page.waitForFunction(()=>{const d=document.querySelector('.dt-dialog canvas')?.dataset;return Number(d?.tilesLoaded)>=2&&Number(d?.tilesPending)===0;},{},{timeout:25000}).catch(async e=>{console.log('UI',await d.textContent(), 'calls',requests.map(u=>u.href), 'errors',errors,await page.evaluate(()=>({href:location.href,pack:RW?.twin,AbortSignalAny:typeof AbortSignal.any})).then(x=>({...x,pack:x.pack?.origin})));throw e;});
        const count=async()=>canvas.evaluate(e=>Object.fromEntries(Object.entries(e.dataset)));
        const initial=await count(),readyMs=Date.now()-opened,firstTileBytes=down.reduce((a,b)=>a+b,0);
        const tileCalls=()=>requests.filter(u=>u.searchParams.has('tx'));
        const pairs=()=>new Set(tileCalls().map(u=>`${u.searchParams.get('tx')}/${u.searchParams.get('tz')}`));
        assert.ok(Number(initial.tilesLoaded)<=12);
        assert.ok(tileCalls().length<=12);
        assert.ok(tileCalls().every(u=>/^[a-f0-9]{64}$/.test(u.searchParams.get('revision'))));
        const manifest=await fetch(`${local}/api/v2/terrain/game/vectors/v1?postcode=${encodeURIComponent(postcode)}&size=${size}`).then(r=>r.json());
        assert.ok(manifest.tiles.length>Number(initial.tilesLoaded));
        const before=pairs();
        await d.getByRole('button',{name:'2D plan'}).click();
        await canvas.focus();for(let i=0;i<7;i++)await page.keyboard.press('=');
        const b=await canvas.boundingBox();
        for(let i=0;i<2;i++){await page.mouse.move(b.x+b.width*.91,b.y+b.height*.56);await page.mouse.down();await page.mouse.move(b.x+b.width*.10,b.y+b.height*.56,{steps:5});await page.mouse.up();}
        await page.waitForTimeout(500);let remaining=await count();
        if(pairs().size===before.size){await d.getByRole('button',{name:'Reset view'}).click();await canvas.focus();for(let i=0;i<5;i++)await page.keyboard.press('=');await page.waitForTimeout(500);remaining=await count();}
        assert.ok([...pairs()].some(key=>!before.has(key)),'moving the viewport requests different tiles');
        assert.ok(Number(remaining.tilesLoaded)<=12);
        await d.getByRole('button',{name:'Reset view'}).click();
        await page.waitForFunction(()=>Number(document.querySelector('.dt-dialog canvas')?.dataset.tilesLoaded)>0);
        await d.getByRole('button',{name:'Next building'}).click();
        await page.waitForFunction(()=>Number(document.querySelector('.dt-dialog canvas')?.dataset.tilesPending)===0);
        const inspector=d.getByRole('complementary',{name:'Property inspector'});assert.match(await inspector.textContent(),/way\/\d+/);
        assert.match(await inspector.textContent(),/EA LiDAR DSM minus DTM|estimated default height/);
        assert.match(await inspector.textContent(),/Annual rainfall \/ harvestUnavailable/);
        if(process.env.WBC_SCREENSHOTS){mkdirSync(process.env.WBC_SCREENSHOTS,{recursive:true});await page.screenshot({path:join(process.env.WBC_SCREENSHOTS,'local-vector-viewport.png')});}
        console.log(JSON.stringify({originMatched:true,manifestTiles:manifest.tiles.length,initial,readyMs,firstTileBytes,uniqueTileRequests:pairs().size,afterPan:remaining}));
        if(process.env.WBC_LONG_PAN==='1'){
          await d.getByRole('button',{name:'Reset view'}).click();
          await page.waitForFunction(()=>{const v=document.querySelector('.dt-dialog canvas')?.dataset;return Number(v?.tilesLoaded)>0&&Number(v?.tilesPending)===0;});
          const startGPU=Number((await count()).gpuGeometries),beforeLong=tileCalls().length;
          const bounds=await canvas.boundingBox(),samples=[];
          await page.evaluate(()=>{window.__wbcPanSample={going:true,last:0,v:[]};const s=window.__wbcPanSample;const tick=t=>{if(!s.going)return;if(s.last)s.v.push(t-s.last);s.last=t;requestAnimationFrame(tick);};requestAnimationFrame(tick);});
          const started=Date.now();
          for(let j=0;j<14;j++){
            const direction=j%2===0?1:-1;
            const x=bounds.x+bounds.width*(direction>0?.77:.23),x2=bounds.x+bounds.width*(direction>0?.23:.77);
            const y=bounds.y+bounds.height*.50,y2=bounds.y+bounds.height*(j%4<2?.42:.58);
            await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x2,y2,{steps:18});await page.mouse.up();
            await page.waitForTimeout(120);
            const m=await count();samples.push({tile:Number(m.tilesLoaded),pending:Number(m.tilesPending),gpu:Number(m.gpuGeometries)});
          }
          await d.getByRole('button',{name:'Reset view'}).click();
          await page.waitForFunction(()=>{const v=document.querySelector('.dt-dialog canvas')?.dataset;return Number(v?.tilesLoaded)>0&&Number(v?.tilesPending)===0;});
          const settled=await count(),finalGPU=Number(settled.gpuGeometries),frames=await page.evaluate(()=>{const s=window.__wbcPanSample;s.going=false;return s.v;});
          frames.sort((a,b)=>a-b);const quant=q=>frames[Math.floor((frames.length-1)*q)].toFixed(1);
          const maxTiles=Math.max(...samples.map(s=>s.tile)),maxPending=Math.max(...samples.map(s=>s.pending)),peak=Math.max(...samples.map(s=>s.gpu));
          assert.ok(maxTiles<=12);assert.ok(maxPending<=3);assert.ok(finalGPU<=startGPU+16);
          const manifests=requests.filter(u=>!u.searchParams.has('tx')).length;assert.equal(manifests,1);
          console.log(JSON.stringify({longPan:true,gestures:samples.length,durationMs:Date.now()-started,frames:frames.length,
            rAFmsP50:quant(.5),rAFmsP95:quant(.95),maxTiles,maxPending,manifestRequests:manifests,tileRequests:tileCalls().length-beforeLong,
            gpuGeometriesAtSameHome:{start:startGPU,end:finalGPU},peakGPU:peak,rawCacheTiles:Number(settled.cachedVectorTiles),rawCacheBytes:Number(settled.cachedVectorBytes)}));
        }
        await d.getByRole('button',{name:'Back to game'}).click();await page.locator('.dt-dialog').waitFor({state:'detached'});
        assert.equal(await page.evaluate(()=>paused),false);
      }
      assert.deepEqual(errors,[]);await ctx.close();
    }
  }finally{if(browser)await browser.close();child.p.kill('SIGTERM');frontend.p.kill('SIGTERM');}
}
run().catch(e=>{console.error(e);console.error(log.slice(-4000));process.exitCode=1;});
