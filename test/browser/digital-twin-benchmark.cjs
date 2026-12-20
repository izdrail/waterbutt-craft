// Software-WebGL measurements, not hardware FPS certifications.
const {chromium}=require('../../reddit/node_modules/playwright-core');
const {existsSync}=require('node:fs');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve(__dirname,'../../assets/game');
const fixture=resolve(__dirname,'../../tool/digital-twin-dataset.mjs');
const page=`<!doctype html><html><head><meta charset="utf-8"></head><body><button id="find-buildings">Fixture</button><script src="/vendor/three.min.js"></script><script type="module">
import {mount} from '/digital-twin/preview.js';import {workload} from '/fixture.mjs';const q=new URLSearchParams(location.search);mount({...workload(Number(q.get('n'))),enableLOD:q.get('lod')==='1'});
</script></body></html>`;
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const options={viewport:{width:1280,height:800},deviceScaleFactor:1,serviceWorkers:'block'};
  try{for(const n of (process.argv[2]?[Number(process.argv[2])]:[1000,10000,50000])){
    const c=await browser.newContext(options);await c.route('http://localhost/**',r=>{
      const p=new URL(r.request().url()).pathname;if(p==='/')return r.fulfill({body:page,contentType:'text/html'});
      if(p==='/fixture.mjs')return r.fulfill({path:fixture,contentType:'application/javascript'});
      const f=resolve(root,`.${p}`);if(f.startsWith(root+'/')&&existsSync(f))return r.fulfill({path:f,contentType:p.endsWith('.js')?'application/javascript':'text/css'});return r.abort();
    });
    const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&m.text().includes('THREE'))errors.push(m.text());});
    await p.goto(`http://localhost/?n=${n}&lod=${process.env.WBC_LOD==='1'?1:0}`);const entry=p.getByRole('button',{name:'Digital twin v2'});await entry.waitFor();
    const start=Date.now();await entry.click();
    await p.waitForFunction(n=>Number(document.querySelector('canvas')?.dataset.features)===n,n,{timeout:60000});
    const readyMs=Date.now()-start,can=p.locator('canvas');
    await p.getByRole('button',{name:'Start tour'}).click();
    const data=await can.evaluate(async canvas=>{
      const intervals=[],draw=[],ms=[];let last=0;
      for(let i=0;i<36;i++)await new Promise(r=>requestAnimationFrame(now=>{if(i>5){intervals.push(now-last);draw.push(Number(canvas.dataset.drawCalls));ms.push(Number(canvas.dataset.renderMs));}last=now;r();}));
      const quant=(v,q)=>v.sort((a,b)=>a-b)[Math.floor((v.length-1)*q)];
      return {rAFmsP50:quant(intervals,.5),rAFmsP95:quant(intervals,.95),drawCallsP50:quant(draw,.5),drawCallsMax:Math.max(...draw),submissionMsP50:quant(ms,.5),lastVisibleTriangles:Number(canvas.dataset.triangles)};
    });
    assert.deepEqual(errors,[]);console.log(JSON.stringify({buildings:n,lod:process.env.WBC_LOD==='1',readyMs,...data}));await c.close();
  }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
