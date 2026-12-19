// Local Chrome/WebGL acceptance. Route fixtures are static and never contact a live service.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {createServer}=require('node:http');
const {join,extname,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('../../reddit/node_modules/playwright-core');

const root=resolve(__dirname,'../../assets/game');
const previous=process.env.WBC_V10_ASSETS;
let assets=root;
const mime={'.js':'text/javascript','.html':'text/html','.webmanifest':'application/manifest+json','.png':'image/png','.css':'text/css'};
const server=createServer(async(req,res)=>{
  const p=new URL(req.url,'http://localhost').pathname;
  if(!/^\/(?:[\w.-]+\/)*[\w.-]*$/.test(p)||p.split('/').includes('..'))return res.writeHead(404).end();
  const name=['/','/v2','/v2/'].includes(p)?'index.html':p.replace(/^\/v2\/(?=(?:vendor\/|npc|plant-control|digital-twin\/|icon-192))/, '');
  const file=join(assets,name);
  try{
    const data=await fs.readFile(file);
    res.writeHead(200,{'content-type':mime[extname(file)]||'text/plain','cache-control':'no-cache'}).end(data);
  }catch{res.writeHead(404).end();}
});
const waitForStaff=page=>page.waitForFunction(()=>scene.children.filter(m=>m.name.startsWith('resident:')&&m.visible).length===8,null,{timeout:20000});
const names=['Rae','Sol','Tess','Fern','Ash'];
const rows=p=>p.locator('#npc-panel .npc-worker');
const staffPositions=p=>p.evaluate(names=>names.map(name=>{
  const a=scene.getObjectByName(`resident:${name}`), {x,y,z}=a.position;
  return {name,x,y,z,walkable:solid(Math.round(x),0,Math.round(z))&&!hit(x,y,z)};
}),names);
const cache=(p,version)=>p.waitForFunction(async v=>navigator.serviceWorker.controller&&await caches.has(v),version,{timeout:15000});
const out=process.env.WBC_SCREENSHOTS;
const testCase=process.env.WBC_BROWSER_CASE;
const runs=scope=>!testCase||testCase===scope;
async function soften(page){
  await page.evaluate(()=>{
    ren.setPixelRatio(.45);
    const render=ren.render.bind(ren);let due=0;
    window.drawCrewTest=()=>{ren.setPixelRatio(.8);render(scene,cam);};
    ren.render=(s,c)=>{const now=performance.now();if(now>=due){due=now+400;render(s,c);}};
  });
}
async function setup(page){
  await soften(page);
  await page.locator('#ov').click();
  await waitForStaff(page);
}
async function photograph(page,name,view){
  if(!out)return;
  await page.evaluate(view=>{
    if(view){
      const [x,y,z,tx,ty,tz]=view;
      Object.assign(P,{x,y,z,god:true,vx:0,vy:0,vz:0,yaw:Math.atan2(x-tx,z-tz),pitch:Math.atan2(ty-y-1.62,Math.hypot(tx-x,tz-z))});
      cam.position.set(x,y+1.62,z);cam.rotation.set(P.pitch,P.yaw,0);
    }
    window.drawCrewTest?.();
  },view);
  await page.screenshot({path:join(out,`${name}.png`)});
  await page.evaluate(()=>ren.setPixelRatio(.45));
}
async function main(){
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;
  if(out)await fs.mkdir(out,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
  try{
    const viewport=out?{width:1440,height:900}:{width:1000,height:720};
    if(runs('gameplay')){
      const ctx=await browser.newContext({viewport});
      await ctx.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
      const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'/');await setup(p);
      const first=await staffPositions(p);
      assert.ok(first.every(n=>n.walkable));
      assert.equal(new Set(first.map(n=>`${Math.round(n.x)},${Math.round(n.z)}`)).size,5);
      assert.ok(first.slice(0,3).every(n=>n.x>=29&&n.x<=50));
      assert.ok(first.slice(3).every(n=>n.x>=-1&&n.x<=11));
      assert.equal(await rows(p).count(),5);
      assert.deepEqual(await rows(p).locator('b').allTextContents(),names);
      assert.deepEqual((await rows(p).locator('small').allTextContents()).map(s=>s.split(' · ')[0]),['Screen rake','Pump controller','Sample bottle','Gutter pole','Rain gauge']);
      await photograph(p,'crew-house',[9.5,3.4,-11,3.7,1.45,-4.9]);
      // Observe a real advancing frame before accelerating the remainder of the same action loop.
      await p.waitForFunction(first=>first.some(n=>scene.getObjectByName(`resident:${n.name}`).position.distanceTo(new THREE.Vector3(n.x,n.y,n.z))>.35),first,{timeout:12000});
      const effects=await p.evaluate(()=>{
        Object.assign(PL,{scr:.62,slu:.64,sl:0});Object.assign(S,{gc:.68});
        const states=new Set();
        for(let i=0;i<640;i++){
          updateNpcs(.05,0,S.level);
          document.querySelectorAll('.npc-worker span').forEach(e=>states.add(e.textContent));
        }
        return {states:[...states],screen:PL.scr,sludge:PL.slu,processed:PL.sl,gutter:S.gc,settings:[PL.aer,PL.chl,PL.gate]};
      });
      for(const state of ['Heading to station','Raking the inlet','Pumping sludge','Taking an effluent sample','Clearing leaves','Reading rain and tank level','On break'])assert.ok(effects.states.includes(state),JSON.stringify(effects));
      assert.ok(effects.screen<.62&&effects.sludge<.64&&effects.gutter<.68&&effects.processed>0);
      assert.deepEqual(effects.settings,[2,2,false]);
      assert.match(await rows(p).nth(2).textContent(),/Effluent: (pass|fail)/);
      await p.evaluate(()=>document.exitPointerLock());
      const pause=p.getByRole('button',{name:'Pause jobs'});
      await pause.click();
      const paused=await p.evaluate(()=>{
        const values=[PL.scr,PL.slu,S.gc];for(let i=0;i<200;i++)updateNpcs(.05,0,S.level);
        return {before:values,after:[PL.scr,PL.slu,S.gc],labels:[...document.querySelectorAll('.npc-worker span')].map(e=>e.textContent)};
      });
      assert.deepEqual(paused.before,paused.after);assert.ok(paused.labels.every(s=>s==='On hold'));
      await p.getByRole('button',{name:'Resume jobs'}).click();
      await p.locator('#ov').click();
      await p.evaluate(()=>{
        S.rain=false;let found=false;
        for(let i=0;i<500&&!found;i++){
          updateNpcs(.05,0,S.level);
          const statuses=[...document.querySelectorAll('.npc-worker span')].slice(0,3).map(e=>e.textContent);
          found=statuses.includes('Raking the inlet')||statuses.includes('Pumping sludge');
        }
      });
      await photograph(p,'crew-works',[40,3.4,-17.5,42,2.2,-5.5]);
      console.log('Live cycle, tool labels, pause and rendering passed',JSON.stringify(effects));
      await cache(p,'wbc-v12');
      assert.equal(await p.evaluate(async()=>Boolean(await caches.match('/npc.js?v=12'))),true);
      await p.evaluate(()=>{Object.assign(P,{x:4,y:.5,z:-9,god:false,yaw:Math.PI,pitch:-.1});});
      await ctx.setOffline(true);const offline=await p.reload({waitUntil:'domcontentloaded',timeout:15000});
      assert.equal(offline.status(),200);assert.equal(await rows(p).count(),5,JSON.stringify(errors));
      await soften(p);
      await waitForStaff(p).catch(async e=>{
        console.log('offline visibility diagnostics',errors,await staffPositions(p),await rows(p).allTextContents());throw e;
      });
      assert.equal(await rows(p).count(),5);assert.deepEqual(errors,[]);
      console.log('Fresh v12 offline reload passed');
      const distribution=await staffPositions(p);
      assert.notDeepEqual(distribution.map(n=>[Math.round(n.x),Math.round(n.z)]),first.map(n=>[Math.round(n.x),Math.round(n.z)]));
      console.log('New load randomized positions; first layout:',JSON.stringify(first));
      await ctx.close();
    }

    if(runs('devices')){
      const mobile=await browser.newContext({viewport:{width:844,height:390},hasTouch:true,isMobile:true,serviceWorkers:'block'}),m=await mobile.newPage();
      await m.goto(base+'/');await setup(m);
      assert.ok(!await m.locator('#npc-panel').evaluate(e=>e.open));
      await m.locator('#npc-panel summary').tap();await rows(m).last().scrollIntoViewIfNeeded();
      assert.ok(await rows(m).last().isVisible());
      const panelBox=await m.locator('#p').boundingBox(), jump=await m.locator('#jbtn').boundingBox();
      assert.ok(panelBox.y+panelBox.height<=jump.y,'crew panel must not cover Jump');
      await photograph(m,'crew-touch',null);console.log('Touch viewport passed');await mobile.close();
      const bridge=await browser.newContext({viewport,serviceWorkers:'block'}),legacy=await bridge.newPage();
      await legacy.addInitScript(()=>{window.TwinBridge={postMessage(){}};});
      await legacy.goto(base+'/');assert.equal(await rows(legacy).count(),0);assert.equal(await legacy.locator('#npc-panel li').count(),3);
      console.log('Simulated Flutter bridge remains legacy');await bridge.close();
      const file=await browser.newContext({viewport,serviceWorkers:'block'}),f=await file.newPage();
      await f.goto(pathToFileURL(join(root,'index.html')).href);await setup(f);assert.equal(await rows(f).count(),5);
      console.log('Double-click file preview passed');await file.close();
    }

    if(runs('upgrade')&&previous){
      const transition=await browser.newContext({viewport});
      const old=await transition.newPage();const errs=[];old.on('pageerror',e=>errs.push(e.message));
      assets=previous;await old.goto(base+'/');await cache(old,'wbc-v10');
      assert.equal(await rows(old).count(),0);assert.equal(await old.locator('#npc-panel li').count(),3);
      assets=root;await old.reload({waitUntil:'domcontentloaded',timeout:15000});await soften(old);await waitForStaff(old);assert.equal(await rows(old).count(),5);
      await old.evaluate(async()=>(await navigator.serviceWorker.getRegistration()).update());
      await cache(old,'wbc-v12');await old.reload({waitUntil:'domcontentloaded',timeout:15000});
      await transition.setOffline(true);await old.reload({waitUntil:'domcontentloaded',timeout:15000});await soften(old);await waitForStaff(old);assert.deepEqual(errs,[]);
      console.log('Installed v10 -> online v12 -> offline v12 transition passed');
      await transition.close();
    }
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();});
