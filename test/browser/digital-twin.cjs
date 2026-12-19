// Real WebGL on local checkout, no request reaches production. An optional
// captured contract verifies real postcode data and stays outside the repo.
const {chromium}=require('../../reddit/node_modules/playwright-core');
const {gzipSync}=require('node:zlib');
const {existsSync,mkdirSync,readFileSync}=require('node:fs');
const {resolve,join}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve(__dirname,'../../assets/game');
const shot=process.env.WBC_SCREENSHOTS;
if(shot)mkdirSync(shot,{recursive:true});
const postcode=process.env.WBC_TEST_POSTCODE||'E8 3PN';
const fromFixture=fixture();
const realPath=process.env.WBC_PACK;
const sample=realPath?JSON.parse(readFileSync(realPath,'utf8')):fromFixture;
const useOsm=process.env.WBC_OSM==='1';
const buildings=Array.from({length:12},(_,id)=>{
  const b=(id%4-1)*.00038,c=(Math.floor(id/4)-1)*.00028;
  return {id:id+1,type:'way',tags:{building:'yes',height:'8'},geometry:[[0,0],[.00012,0],[.00012,.00010],[0,.00010],[0,0]].map(([x,z])=>({lat:51.5+c+z,lon:-.02+b+x}))};
});
const line={id:20,type:'way',tags:{highway:'residential'},geometry:[{lat:51.4994,lon:-.02},{lat:51.5006,lon:-.02}]};
function fixture(){
  const size=192,N=size*size,ground=new Int16Array(N),btop=new Int16Array(N),sur=new Uint8Array(N).fill(1),bmat=new Uint8Array(N),voidmask=new Uint8Array(N),b64=a=>gzipSync(Buffer.from(a.buffer)).toString('base64');
  for(let z=0;z<size;z++)for(let x=0;x<size;x++){
    const i=z*size+x,a=x-96,b=z-96;
    ground[i]=Math.round(3+8*Math.exp(-((a+48)**2+(b+48)**2)/3000));
    if((x>112&&x<119)||(x>65&&x<70)||(z>42&&z<46)||(z>120&&z<126))sur[i]=25;
    if(Math.abs(z-(x*.28+149))<3.4)sur[i]=22;
    if((x%22>2&&x%22<16)&&(z%20>4&&z%20<14)&&sur[i]===1&&z<158&&x>15){btop[i]=ground[i]+7+((x/22|0)+(z/20|0))%5;bmat[i]=(x/22|0)%3===0?8:3;}
    if(x>90&&x<104&&z>90&&z<104){btop[i]=16;bmat[i]=3;}
  }
  return {size,format:'wbc-world/1',contract:'wbc-world/1.3',postcode:'Controlled test fixture',base_m:12,y0:7,ground:b64(ground),btop:b64(btop),bmat:b64(bmat),surface:b64(sur),voidmask:b64(voidmask),trees:[],meta:{provenance:{buildings:{lidar:64,estimate:27}}}};
}
async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
      const c=await browser.newContext({viewport,hasTouch:viewport.width<500,deviceScaleFactor:1,serviceWorkers:'block'});
      let packRequests=0,errors=[];
      await c.route('**/*',r=>{
        const u=new URL(r.request().url());
        if(u.hostname==='worldpack.izdrail.com'){packRequests++;return r.fulfill({status:useOsm?503:200,json:sample,headers:{'access-control-allow-origin':'*'}});}
        if(useOsm&&u.hostname==='api.postcodes.io')return r.fulfill({json:{result:{postcode,latitude:51.5,longitude:-.02}},headers:{'access-control-allow-origin':'*'}});
        if(useOsm&&u.hostname==='overpass-api.de')return r.fulfill({json:{elements:[...buildings,line]},headers:{'access-control-allow-origin':'*'}});
        if(['localhost','waterbutt.izdrail.com'].includes(u.hostname)){
          const f=resolve(root,`.${u.pathname==='/'?'/index.html':u.pathname}`);
          if(f.startsWith(root+'/')&&existsSync(f))return r.fulfill({path:f,contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':undefined});
        }
        return r.abort();
      });
      const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&m.text().includes('THREE'))errors.push(m.text());});
      const url=`http://localhost/?place=${encodeURIComponent(postcode)}`;
      if(viewport.width<500)await p.emulateMedia({reducedMotion:'reduce'});
      await p.goto(`${url}&twin=2`,{waitUntil:'domcontentloaded'});
      const entry=p.getByRole('button',{name:'Digital twin v2'});await entry.click({timeout:25000});
      const dialog=p.getByRole('dialog'),canvas=dialog.locator('canvas');
      await p.waitForFunction(()=>Number(document.querySelector('.dt-dialog canvas')?.dataset.drawCalls)>0,{},{timeout:25000});
      assert.match(await dialog.getByRole('status').textContent(),useOsm?/12 OSM outlines/:/mapped regions/);
      assert.match(await dialog.textContent(),/© OpenStreetMap contributors/);
      assert.equal(await p.evaluate(()=>window.__wbcTwinOpen&&paused),true);
      const stats=await canvas.evaluate(c=>({...c.dataset}));
      const initialRequests=packRequests;
      const mode=dialog.getByRole('combobox');await mode.selectOption('1');
      if(shot)await p.screenshot({path:join(shot,`watercraft-v2-${viewport.width}.png`)});
      assert.equal(await canvas.evaluate(c=>c.dataset.features),stats.features);
      assert.equal(packRequests,initialRequests,'mode and layer changes must not refetch source data');
      await dialog.getByRole('button',{name:'2D plan'}).click();
      assert.equal(await dialog.getByRole('button',{name:'2D plan'}).getAttribute('aria-pressed'),'true');
      if(!realPath&&!useOsm){
        const box=await canvas.boundingBox();await p.mouse.click(box.x+box.width*.5,box.y+box.height*.5);
        await dialog.getByRole('heading',{name:'Mapped structure (voxel outline)'}).waitFor();
        assert.match(await dialog.getByRole('complementary',{name:'Property inspector'}).textContent(),/Flood riskUnavailable/);
      }
      if(useOsm){await dialog.getByRole('button',{name:'Next building'}).click();assert.match(await dialog.textContent(),/way\/\d+/);}
      if(shot&&viewport.width>500){await p.screenshot({path:join(shot,'watercraft-v2-plan.png')});if(realPath){await dialog.getByRole('button',{name:'Next building'}).click();await p.screenshot({path:join(shot,'watercraft-v2-inspector.png')});}}
      const roads=dialog.getByRole('checkbox',{name:'Roads',exact:true});await roads.uncheck();assert.equal(await roads.isChecked(),false);
      const tour=dialog.getByRole('button',{name:'Start tour'});
      if(viewport.width<500)assert.equal(await tour.isDisabled(),true);
      else{await tour.click();await dialog.getByRole('button',{name:'Pause tour'}).click();await dialog.getByRole('button',{name:'Resume tour'}).waitFor();await dialog.getByRole('button',{name:'Stop',exact:true}).click();}
      await dialog.getByRole('button',{name:'Back to game'}).click();await p.locator('.dt-dialog').waitFor({state:'detached'});
      assert.equal(await p.evaluate(()=>window.__wbcTwinOpen||paused),false);
      assert.equal(await p.locator('#find-buildings').isVisible(),true);
      await entry.click();await dialog.getByRole('button',{name:'Back to game'}).click();
      await p.locator('.dt-dialog').waitFor({state:'detached'});
      if(viewport.width>500){
        await p.evaluate(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...rest){return type.includes('webgl')?null:original.call(this,type,...rest);};});
        await entry.click();await dialog.getByRole('img',{name:/Top-down view/}).waitFor();
        assert.match(await dialog.getByRole('status').textContent(),/Showing the 2D/);
        await dialog.getByRole('button',{name:'Back to game'}).click();
        // The deliberately failed WebGL construction logs a Three.js diagnostic.
        errors=errors.filter(message=>!message.includes('Error creating WebGL context'));
      }
      await p.goto(viewport.width>500?url:`https://waterbutt.izdrail.com/?place=${encodeURIComponent(postcode)}&twin=2`,{waitUntil:'domcontentloaded'});
      await p.locator('#find-buildings').waitFor({state:'visible'});assert.equal(await entry.count(),0);
      assert.deepEqual(errors,[]);console.log(JSON.stringify({viewport,source:useOsm?'synthetic OSM ways':realPath?'captured Worldpack':'deterministic fixture',stats}));await c.close();
    }
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
