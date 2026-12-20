const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('../../reddit/node_modules/playwright-core');
const home=path.resolve(process.env.WBC_REPLAY_DIR||'.'),shots=path.resolve(process.env.WBC_SCREENSHOTS||home),root=path.resolve(__dirname,'../../assets/game'),loc='http://127.0.0.1:3000',scope='/api/v2/terrain/game/vectors/v1';
fs.mkdirSync(shots,{recursive:true});
const pack=JSON.parse(fs.readFileSync(path.join(home,'pack.json'))),manifest=JSON.parse(fs.readFileSync(path.join(home,'manifest.json')));
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const c=await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});
  const errors=[],reads=[];await c.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin==='https://worldpack.izdrail.com')return r.fulfill({json:pack,headers:{'access-control-allow-origin':'*'}});
   if(u.origin!==loc)return r.abort();
   if(u.pathname===scope){const x=u.searchParams.get('tx'),z=u.searchParams.get('tz');let f='manifest.json';if(x!==null){assert.match(x,/^\d+$/);assert.match(z,/^\d+$/);assert.equal(u.searchParams.get('revision'),manifest.revision);f=`tile-${x}-${z}.json`;}reads.push(f);const bytes=fs.readFileSync(path.join(home,f));return r.fulfill({body:bytes,contentType:'application/json',headers:{'content-length':String(bytes.length)}});}
   const q=path.resolve(root,`.${u.pathname==='/'||u.pathname==='/v2'?'/index.html':u.pathname}`);
   if(q.startsWith(root+'/')&&fs.existsSync(q))return r.fulfill({path:q,contentType:q.endsWith('.js')?'application/javascript':q.endsWith('.css')?'text/css':q.endsWith('.html')?'text/html':undefined});
   return r.abort();
  });
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&m.text().includes('THREE'))errors.push(m.text());});
  await p.goto(`${loc}/v2?place=E8%203PN&vectors=1`,{waitUntil:'domcontentloaded'});
  const d=p.getByRole('dialog'),canvas=d.locator('canvas');
  const ready=async()=>p.waitForFunction(()=>{const x=document.querySelector('.dt-dialog canvas')?.dataset;return Number(x?.tilesLoaded)>0&&Number(x.tilesPending)===0&&Number(x.features)>0},{},{timeout:26000});
  await ready();const initial=await canvas.evaluate(e=>({...e.dataset}));assert.ok(Number(initial.tilesLoaded)<=12&&manifest.tiles.length===15);
  await p.screenshot({path:path.join(shots,'e8-vector-replay-3d.png')});
  await d.getByRole('button',{name:'2D plan'}).click();await d.getByRole('button',{name:'Next building'}).click();await ready();
  const inspector=await d.getByRole('complementary',{name:'Property inspector'}).textContent();const id=inspector.match(/way\/\d+/)?.[0];assert.ok(id);
  assert.match(inspector,/estimated from OSM building levels|estimated default height/);assert.match(inspector,/Annual rainfall \/ harvestUnavailable/);
  await p.screenshot({path:path.join(shots,'e8-vector-replay-inspector.png')});
  const a=canvas;await a.focus();for(let i=0;i<6;i++)await p.keyboard.press('=');const box=await a.boundingBox();
  for(let i=0;i<2;i++){await p.mouse.move(box.x+box.width*.85,box.y+box.height*.56);await p.mouse.down();await p.mouse.move(box.x+box.width*.18,box.y+box.height*.45,{steps:10});await p.mouse.up();}
  await ready();const moved=await canvas.evaluate(e=>({...e.dataset}));assert.ok(Number(moved.tilesLoaded)<=12);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({initial,moved,selected:id,files:[...new Set(reads)].length,manifestRequests:reads.filter(r=>r==='manifest.json').length,source:'OSM extract + historical quantized EA terrain, no DSM'}));
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
