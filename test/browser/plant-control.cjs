// Local Chromium acceptance. No production requests or external data.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createServer } = require('node:http');
const { extname, join, resolve } = require('node:path');
const { chromium } = require('../../reddit/node_modules/playwright-core');

const root = resolve(__dirname, '../../assets/game');
const previous = process.env.WBC_V11_ASSETS;
const out = process.env.WBC_SCREENSHOTS;
const scope = process.env.WBC_BROWSER_CASE;
const runs = name => !scope || scope===name;
let assets = previous || root;
const types = {'.js':'text/javascript','.html':'text/html','.webmanifest':'application/manifest+json','.png':'image/png','.css':'text/css'};
const server = createServer(async (req,res) => {
  const url = new URL(req.url,'http://localhost');
  if (!/^\/(?:[\w.-]+\/)*[\w.-]*$/.test(url.pathname) || url.pathname.includes('..')) return res.writeHead(404).end();
  const path=['/','/v2','/v2/'].includes(url.pathname) ? 'index.html' : url.pathname.replace(/^\/v2\/(?=(?:vendor\/|npc[.-]|plant-control|digital-twin\/|icon-192))/, '');
  try {
    const data=await fs.readFile(join(assets,path));
    res.writeHead(200,{'content-type':types[extname(path)] || 'text/plain','cache-control':'no-cache'}).end(data);
  } catch { res.writeHead(404).end(); }
});

const work = p => p.getByRole('button',{ name:'Treatment works', exact:true });
const panel = p => p.locator('#scada');
const rows = p => p.locator('#npc-panel .npc-worker');
const mode = p => p.locator('#plant-mode-text').textContent();
const controls = p => p.evaluate(() => [PL.aer,PL.chl,PL.gate]);
async function snapshot(p,name){ if(out) await p.screenshot({path:join(out,name+'.png')}); }
async function reduceRender(p){
  await p.evaluate(() => {
    ren.setPixelRatio(.4);
    const render=ren.render.bind(ren);
    let last=0;
    window.renderEvidence=()=>{ren.setPixelRatio(.8);render(scene,cam);};
    ren.render=(s,c)=>{if(performance.now()-last>900){last=performance.now();render(s,c);}};
  });
}
const cache = (p, version) => p.waitForFunction(async version => navigator.serviceWorker.controller && (await caches.keys()).join() === version, version, {timeout:20000});
const waitForWorkers = p => p.waitForFunction(() => ['Rae','Sol','Tess','Fern','Ash'].every(n=>scene.getObjectByName('resident:'+n)?.visible),null,{timeout:20000});
async function steps(p,seconds){
  await p.evaluate(seconds=>{
    // Use precisely the production game functions in their normal frame order,
    // with faster-than-realtime intervals; render stays on requestAnimationFrame.
    for(let i=0;i<Math.round(seconds/.05);i++){
      sim(.05);lab2(.05);updateNpcs(.05,S.rain?RAIN.i:0,S.level);plant(.05);
      S.gc=Math.min(1,S.gc+(S.rain?.006:.002)*.05);
    }
    if(uiOpen&&$('scada').style.display==='flex')scUp();
  },seconds);
}
async function main(){
  if(out)await fs.mkdir(out,{recursive:true});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
  try{
    if(runs('plant')){
      const ctx=await browser.newContext({viewport:{width:1180,height:835}});
      await ctx.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
      const p=await ctx.newPage(), errors=[];p.setDefaultTimeout(14000);p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'/');
      if(previous){
        await cache(p,'wbc-v11');
        assert.equal(await work(p).count(),0);
        assets=root;
        await p.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update();});
        await cache(p,'wbc-v12');
        await p.reload({waitUntil:'domcontentloaded'});
        console.log('Installed v11 upgraded to v12.');
      }else await cache(p,'wbc-v12');
      await reduceRender(p);
      assert.equal(await rows(p).count(),5);
      assert.deepEqual(await p.locator('#npc-panel li:not(.npc-worker) b').allTextContents(),['Nia','Iris','Moss']);
      await p.waitForFunction(()=>[...document.querySelectorAll('#npc-panel .npc-worker span')].every(e=>e.textContent.length>0));
      const nearSpawn=await p.locator('#npc-panel .npc-worker span').allTextContents();
      assert.ok(nearSpawn.slice(0,3).every(x=>x!=='Waiting for a clear work area'));
      await p.locator('#ov').click();
      await p.evaluate(()=>{
        Object.assign(P,{x:40,y:3.4,z:-17.5,god:false,fly:true,yaw:Math.atan2(-2,-12),pitch:Math.atan2(2.2-5.02,Math.hypot(2,12))});
      });
      await waitForWorkers(p);
      await p.waitForFunction(()=>{
        const m=scene.getObjectByName('resident:Rae');return !!m&&m.visible&&m.position.x>=29&&m.position.x<=50;
      });
      await p.evaluate(()=>{document.exitPointerLock();});
      await work(p).evaluate(e=>e.click()); // overlay is not focusable without the game click above
      assert.equal(await mode(p),'MANUAL');
      assert.deepEqual(await controls(p),[2,2,false]);
      await panel(p).getByRole('button',{name:'Auto control'}).click();
      assert.equal(await mode(p),'AUTO');
      await steps(p,3);
      assert.deepEqual(await controls(p),[2,2,false]);
      await p.evaluate(()=>renderEvidence());await snapshot(p,'plant-dry');

      await panel(p).getByRole('button',{name:'Storm on/off'}).click();
      await steps(p,10);
      const wet=await p.evaluate(()=>({level:S.level,rain:RAIN.i,queue:PL.inq,processed:PL.proc,spill:PL.cso,status:plantControl.status()}));
      assert.deepEqual(await controls(p),[3,2,true]);
      assert.ok(wet.level>.99&&wet.rain===60&&wet.queue>150&&wet.processed>5&&wet.spill===0,JSON.stringify(wet));
      assert.match(await p.locator('#plant-decisions').textContent(),/Storm gate OPEN/);
      assert.match(await p.locator('#plant-decisions').textContent(),/Blower HIGH/);
      await p.evaluate(()=>{document.querySelector('#scada .mb').scrollTop=0;renderEvidence();});await snapshot(p,'plant-storm');
      console.log('Wet load and automatic settings:',JSON.stringify(wet));

      await panel(p).getByRole('button',{name:'Storm on/off'}).click();
      await panel(p).getByRole('button',{name:'Close (Esc)'}).click();
      await p.keyboard.press('KeyR'); // Stop the steady rain left after storm off.
      await work(p).evaluate(e=>e.click());
      await steps(p,42);
      assert.deepEqual(await controls(p),[2,2,false]);
      assert.equal(await p.evaluate(()=>PL.inq),0);
      assert.match(await p.locator('#plant-decisions').textContent(),/Storm gate closed/);
      assert.equal(await rows(p).count(),5);

      console.log('Wet to dry recovery complete.');
      // A player changing a real control immediately takes authority back.
      const dosing=panel(p).locator('#rc');await dosing.focus();await p.keyboard.press('End');
      assert.equal(await mode(p),'MANUAL');
      await steps(p,4);
      assert.equal((await controls(p))[1],3);
      assert.ok(await p.evaluate(()=>PL.cl>.52));
      await panel(p).getByRole('button',{name:'Auto control'}).click();
      await steps(p,.1);assert.equal((await controls(p))[1],1);
      await steps(p,4);assert.equal((await controls(p))[1],2);
      await p.evaluate(()=>INT[30]()); // exact handler of the in-world blower block
      assert.equal(await p.evaluate(()=>plantControl.isAuto()),false);
      const blower=(await controls(p))[0]; await steps(p,8);assert.equal((await controls(p))[0],blower);
      assert.deepEqual(errors,[]);

      console.log('Manual override and dosing recovery complete.');
      assert.ok(await p.evaluate(async()=>Boolean(await caches.match('/plant-control.js?v=12'))&&Boolean(await caches.match('/npc.js?v=12'))));
      await ctx.setOffline(true);await p.reload({waitUntil:'domcontentloaded'});
      assert.equal(await rows(p).count(),5);
      await reduceRender(p);await work(p).evaluate(e=>e.click());
      assert.equal(await mode(p),'MANUAL');
      await panel(p).getByRole('button',{name:'Auto control'}).click();assert.equal(await mode(p),'AUTO');
      assert.deepEqual(errors,[]);
      console.log('v12 offline control complete.');
      await ctx.setOffline(false);
      for(const path of ['/v2','/v2/']){
        const resp=await p.goto(base+path);assert.equal(resp.status(),200);
        await p.getByRole('heading',{name:'Digital twin v2'}).waitFor();
        assert.equal(await rows(p).count(),0);assert.equal(await work(p).count(),0);
        assert.equal(await p.evaluate(()=>plantControl),null);
      }
      assert.deepEqual(errors,[]);await ctx.close();

      console.log('Both v2 alias entrypoints complete.');
    }
    if(runs('devices')){
      // Touch smoke at portrait and landscape. Verify panel leaves at least
      // half the viewport horizontally and vertically for the world controls.
      for(const [width,height] of [[390,844],[844,390]]){
        const mCtx=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true,serviceWorkers:'block'});
        const m=await mCtx.newPage();m.setDefaultTimeout(12000);
        await m.goto(base+'/',{waitUntil:'domcontentloaded'});await reduceRender(m);
        await m.evaluate(()=>{paused=true;document.querySelector('#ov').click();});
        assert.equal(await m.locator('#npc-panel').evaluate(e=>e.open),false);
        await m.locator('#npc-panel summary').evaluate(e=>e.click());
        assert.deepEqual(await rows(m).locator('b').allTextContents(),['Rae','Sol','Tess','Fern','Ash']);
        const box=await m.locator('#p').boundingBox(), jump=await m.locator('#jbtn').boundingBox();
        assert.ok(box.width<=width*.501 && box.height<=height*.465 && box.y+box.height<jump.y,JSON.stringify({box,jump}));
        await rows(m).last().scrollIntoViewIfNeeded();assert.ok(await rows(m).last().isVisible());
        await m.locator('#npc-panel h4').first().evaluate(e=>e.scrollIntoView({block:'start'}));
        await m.evaluate(()=>renderEvidence());await snapshot(m,`npc-roster-${width}x${height}`);
        await mCtx.close();
      }
      const app=await browser.newContext({serviceWorkers:'block'}),webview=await app.newPage();
      await webview.addInitScript(()=>{window.TwinBridge={postMessage(){}};});
      await webview.goto(base+'/');assert.equal(await rows(webview).count(),0);assert.equal(await work(webview).count(),0);
      await app.close();
    }
    console.log(`Browser ${scope||'plant and devices'} case passed.`);
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();});
