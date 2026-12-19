// Local-only real Chrome/WebGL regression for demo residents and the PWA cache.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {chromium}=require(process.env.WBC_PLAYWRIGHT||'../../reddit/node_modules/playwright-core');

const root=path.join(__dirname,'../../assets/game');
const mime={'.js':'text/javascript','.html':'text/html','.webmanifest':'application/manifest+json','.png':'image/png'};
const server=http.createServer(async(req,res)=>{
  const p=new URL(req.url,'http://localhost').pathname;
  if(!/^\/(?:[\w.-]+\/)*[\w.-]*$/.test(p)||p.split('/').includes('..')) return res.writeHead(404).end();
  const file=path.join(root,p==='/'?'index.html':p);
  try{
    const data=await fs.readFile(file);
    res.writeHead(200,{'content-type':mime[path.extname(file)]||'text/plain'}).end(data);
  }catch{res.writeHead(404).end();}
});
const viewport={width:1100,height:700};
const statuses=()=>Array.from(document.querySelectorAll('#npc-panel li:not(.npc-worker) span:not(.npc-fatigue)'),e=>e.textContent);
const positions=()=>scene.children.filter(m=>['resident:Nia','resident:Iris','resident:Moss'].includes(m.name)).map(m=>({z:m.position.z,visible:m.visible}));
const out=process.env.WBC_SCREENSHOTS;
const screenshot=async(page,name)=>{
  if(!out)return;
  await page.evaluate(()=>window.__npcTestDraw?.());
  await page.screenshot({path:path.join(out,`residents-${name}.png`)});
};
// Keep real WebGL pixels while reducing the CPU cost of headless software draws.
const softenWebGL=page=>page.evaluate(()=>{
  ren.setPixelRatio(.65);
  const render=ren.render.bind(ren); let next=0;
  window.__npcTestDraw=()=>render(scene,cam);
  ren.render=(s,c)=>{const now=performance.now();if(now>=next){next=now+425;render(s,c);}};
});
const waitStates=(page,expected)=>page.waitForFunction(expected=>{
  const states=Array.from(document.querySelectorAll('#npc-panel li:not(.npc-worker) span:not(.npc-fatigue)'),e=>e.textContent);
  return JSON.stringify(states)===JSON.stringify(expected);
},expected,{timeout:20000});

async function run(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',timeout:12000,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
  try{
    if(out)await fs.mkdir(out,{recursive:true});
    const ctx=await browser.newContext({viewport});
    const page=await ctx.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await ctx.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
    await page.goto(base);
    await softenWebGL(page);
    await page.waitForFunction(()=>document.querySelectorAll('#npc-panel li:not(.npc-worker)').length===3);
    await page.locator('#ov').click();
    await waitStates(page,['Patrolling','Patrolling','Patrolling']);
    const start=await page.evaluate(positions);
    assert.equal(start.length,3);
    assert.ok(start.every(p=>p.visible));
    await screenshot(page,'dry');
    await page.keyboard.press('KeyR');
    await page.waitForFunction(()=>{
      const s=[...document.querySelectorAll('#npc-panel li:not(.npc-worker) span:not(.npc-fatigue)')].map(e=>e.textContent);
      return s[0]==='Checking runoff' && s[1]==='Checking runoff' && ['Seeking shelter','Under shelter'].includes(s[2]);
    },null,{timeout:20000});
    await screenshot(page,'steady-rain');
    console.log('steady rain:',await page.evaluate(statuses));
    const beforeStorm=await page.evaluate(positions);
    await page.keyboard.press('KeyT');
    await page.waitForFunction(({z})=>RAIN.i===60&&scene.getObjectByName('resident:Nia').position.z>z+.10,beforeStorm[0],{timeout:20000});
    // Complete five simulated seconds without waiting on the software GPU. Initial
    // movement are checked by the live frame loop; this uses the same scene and voxel checks.
    await page.evaluate(()=>{for(let i=0;i<100;i++) updateNpcs(.05,RAIN.i,S.level);});
    await waitStates(page,['Under shelter','Under shelter','Under shelter']).catch(async e=>{console.log(await page.evaluate(statuses),await page.evaluate(positions),await page.locator('.npc-sensors').textContent());throw e;});
    assert.ok((await page.evaluate(positions)).every(p=>p.visible && Math.abs(p.z+3.2)<.01));
    await screenshot(page,'shelter');
    console.log('storm shelter positions:',await page.evaluate(positions));
    await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller),null,{timeout:15000});
    const cached=await page.evaluate(async()=>Promise.all(['./npc-models.js','./npc.js?v=11'].map(x=>caches.match(x).then(Boolean))));
    assert.deepEqual(cached,[true,true]);
    await ctx.setOffline(true);
    await page.reload({waitUntil:'load'});
    await page.waitForFunction(()=>document.querySelectorAll('#npc-panel li:not(.npc-worker)').length===3);
    await page.waitForFunction(()=>[...document.querySelectorAll('#npc-panel li .npc-fatigue')].every(e=>e.textContent.endsWith('% tired')));
    console.log('offline reload:',await page.evaluate(statuses));
    assert.deepEqual(errors,[]);
    await ctx.close();

    const real=await browser.newContext({viewport,serviceWorkers:'block'});
    const twin=await real.newPage();
    await real.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
    await twin.goto(base+'/?place=TE1%201ST');
    assert.ok(await twin.locator('#npc-panel').isHidden());
    assert.equal((await twin.evaluate(positions)).length,0);
    await real.close();

    const mobile=await browser.newContext({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
    const touch=await mobile.newPage(), touchErrors=[];
    touch.on('pageerror',e=>touchErrors.push(e.message));
    await touch.goto(base);
    await softenWebGL(touch);
    await touch.locator('#ov').tap();
    assert.equal(await touch.evaluate(()=>document.pointerLockElement),null);
    assert.equal(await touch.locator('#npc-panel').evaluate(e=>e.open),false);
    await touch.locator('#npc-panel summary').tap({timeout:12000});
    assert.equal(await touch.locator('#npc-panel').evaluate(e=>e.open),true);
    await touch.locator('#npc-panel li').last().scrollIntoViewIfNeeded();
    assert.equal(await touch.locator('#npc-panel li').last().isVisible(),true);
    await touch.locator('#bk').tap({timeout:12000});
    await touch.waitForFunction(()=>document.querySelector('.npc-sensors').textContent.includes('Rain 60 mm/h'));
    await touch.locator('#npc-panel li').last().scrollIntoViewIfNeeded();
    await screenshot(touch,'touch');
    await touch.locator('#npc-panel summary').tap({timeout:12000});
    assert.equal(await touch.locator('#npc-panel').evaluate(e=>e.open),false);
    assert.deepEqual(touchErrors,[]);
    console.log('touch: tap open, Storm updated HUD, tap closed; no pointer lock');
    await mobile.close();
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();});
