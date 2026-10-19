// Optional real-WebGL regression. See test/browser/README.md.
const {chromium}=require('playwright');const fs=require('fs');const assert=require('assert/strict');const path=require('path');
const root=path.resolve(__dirname,'../../assets/game');
const pack=process.env.WBC_PACK;assert(pack,'Set WBC_PACK to a captured SS120AX world-pack response');
const output=process.env.WBC_SCREENSHOTS||process.cwd();fs.mkdirSync(output,{recursive:true});
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});const c=await b.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});const errors=[];
await c.route('https://waterbutt.izdrail.com/**',async r=>{let path=new URL(r.request().url()).pathname;if(path==='/seed')return r.fulfill({body:'<html></html>',contentType:'text/html'});if(path==='/')path='/index.html';const file=root+path;if(fs.existsSync(file))return r.fulfill({path:file,contentType:path.endsWith('.html')?'text/html':path.endsWith('.js')?'application/javascript':undefined});return r.continue()});
await c.route('https://worldpack.izdrail.com/**',r=>r.fulfill({path:pack,contentType:'application/json'}));
const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto('https://waterbutt.izdrail.com/?place=SS120AX',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>typeof RW!=='undefined'&&RW?.nb===179);await p.waitForTimeout(2500);
console.log('fresh',await p.evaluate(()=>({P:{...P},spawn:RW.spawn})));
await p.goto('https://waterbutt.izdrail.com/seed',{waitUntil:'domcontentloaded'});await p.evaluate(async()=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('waterbutt-craft',1);r.onsuccess=()=>res(r.result);r.onerror=rej});await new Promise((res,rej)=>{const tx=db.transaction('kv','readwrite');tx.objectStore('kv').put(JSON.stringify({v:1,P:{x:0,y:23,z:0,yaw:Math.PI,pitch:-.1,fly:false,god:false,sp:1},S:{level:.37},edits:[[((65536*131072+65536)*64+46),8]]}),"wbc-save-1|SS120AX");tx.oncomplete=res;tx.onerror=rej})});
const q=p;q.on('pageerror',e=>errors.push(e.message));await q.goto('https://waterbutt.izdrail.com/?place=SS120AX',{waitUntil:'domcontentloaded',timeout:60000});await q.waitForFunction(()=>typeof RW!=='undefined'&&RW?.restoredAtBuildings);await q.waitForTimeout(3500);
const recovered=await q.evaluate(()=>({P:{...P},spawn:RW.spawn,recovered:RW.restoredAtBuildings,level:S.level,edit:edits.get(K(0,30,0)),pose:JSON.parse(snap()).placeContext}));console.log('recovered',recovered);assert(recovered.recovered);assert.equal(recovered.level,.37);assert.equal(recovered.edit,8);assert.equal(recovered.pose.version,2);assert(Math.hypot(recovered.P.x,recovered.P.z)>100);
await q.screenshot({path:require('path').join(output,'wbc-fixed-first-view.png')});
// Recovery must be user-accessible even over the play overlay.
await q.evaluate(()=>{P.x=0;P.z=0});await q.locator('#find-buildings').click();await q.waitForTimeout(2000);assert(await q.evaluate(()=>Math.hypot(P.x,P.z)>100));
await q.locator('#ov').click({position:{x:600,y:600}});await q.waitForTimeout(1500);await q.screenshot({path:require('path').join(output,'wbc-fixed-houses.png')});
console.log('errors',errors);assert.equal(errors.length,0);await b.close();console.log('browser gates PASS')})().catch(e=>{console.error(e);process.exit(1)})
