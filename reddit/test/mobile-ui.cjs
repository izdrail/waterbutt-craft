const assert=require('node:assert/strict');const test=require('node:test');const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
test('postcode opens on demand and the stats panel scrolls by touch at 320 and 390', async()=>{
let b;
b=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const root=path.resolve(__dirname,'../dist/client');
const s=http.createServer((q,r)=>{const u=new URL(q.url,'http://x');const p=u.pathname;
if(p==='/api/mp/state'){r.writeHead(500).end();return}
if(p==='/api/postcode'){r.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({postcode:'SS12 0AX',district:'Basildon',ward:'Billericay East'}));return}
let d;try{d=fs.readFileSync(path.join(root,p))}catch{r.writeHead(404).end();return}
r.writeHead(200,{'content-type':p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/html'}).end(d)}).listen(0);
for(const w of [320,390]){
const ctx=await b.newContext({viewport:{width:w,height:w==320?568:700},hasTouch:true,isMobile:true});const pg=await ctx.newPage();
pg.on('pageerror',e=>console.log('ERR',e.message));
await pg.goto('http://127.0.0.1:'+s.address().port+'/game.html');
await pg.getByRole('button',{name:/Enter the world/}).tap();
await pg.locator('#reddit-pc-open').tap();
if(process.env.SCREENSHOT_DIR)await pg.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`mobile-${w}.png`)});
assert.equal(await pg.locator('#reddit-pc').isVisible(),true);
await pg.locator('#reddit-pc').fill('ss120ax');
await pg.locator('#reddit-pc-go').tap();
await pg.waitForTimeout(500);
assert.equal(await pg.locator('#reddit-pc').isVisible(),false);assert.match(await pg.locator('#msg').textContent(),/Billericay East, Basildon/);
if(process.env.SCREENSHOT_DIR)await pg.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`mobile-${w}.png`)});
await pg.locator('#reddit-pc-open').tap();await pg.locator('#reddit-pc-x').tap();
assert.equal(await pg.locator('#reddit-pc').isVisible(),false);assert.equal(await pg.locator('#reddit-pc-open').isVisible(),true);
// panel scroll by real touch gesture
const info=await pg.locator('#p').evaluate(e=>({sh:e.scrollHeight,ch:e.clientHeight,ov:getComputedStyle(e).overflowY}));assert.equal(info.ov,'auto');
const cdp=await ctx.newCDPSession(pg);const box=await pg.locator('#p').boundingBox();
const x=box.x+box.width-12;let y=box.y+box.height-30;
await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
for(let i=0;i<10;i++){y-=8;await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y}]});await pg.waitForTimeout(20)}
await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
await pg.waitForTimeout(500);


if(process.env.SCREENSHOT_DIR)await pg.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`mobile-${w}.png`)});
const wb=await pg.locator('#reddit-water').boundingBox(),pb=await pg.locator('#p').boundingBox();
assert.ok(wb.y>=pb.y&&wb.y+wb.height<=pb.y+pb.height+1,'Water garden reachable by touch scroll');
await ctx.close()}
if(b)await b.close();s.closeAllConnections();s.close();

});
