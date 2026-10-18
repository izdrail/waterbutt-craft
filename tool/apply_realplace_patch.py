#!/usr/bin/env python3
"""Real-place mode for the izdrail Water-butt Craft copy: ?place=POSTCODE builds
a digital twin of that UK neighbourhood client-side, from free open data only
(postcodes.io + OpenStreetMap via Overpass). No server, no keys, no spend.
Structure follows ORW sim PR #4 (genRW dispatcher, modal, guards, attribution)
but the RACT pack loader is replaced with an on-device OSM builder; terrain is
flat (EA LiDAR needs the server-side builder). Refuses to run twice."""
import sys, pathlib

p = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'game' / 'index.html'
t = p.read_text()
if 'loadOSM' in t:
    sys.exit('already patched')

def rep(old, new, n=1):
    global t
    assert t.count(old) == n, f'anchor not unique ({t.count(old)}): {old[:70]}'
    t = t.replace(old, new)

# 1. attribution corner style
rep("body.touch #help{display:none}body.touch #p{width:208px;font-size:12px}",
    "body.touch #help{display:none}body.touch #p{width:208px;font-size:12px}\n"
    "#attr{position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));background:#0008;color:#fff;padding:6px 10px;border-radius:8px;font-size:11px;max-width:340px;display:none;text-align:right;z-index:3}")

# 2. Real place button in the panel
rep('<div class="bt" style="margin-top:6px"><button id="bg">Guide (H)</button><button id="bk">Storm (T)</button><button id="bL">Storm Lab (L)</button></div></div>',
    '<div class="bt" style="margin-top:6px"><button id="bg">Guide (H)</button><button id="bk">Storm (T)</button><button id="bL">Storm Lab (L)</button></div><div class="bt" style="margin-top:6px"><button id="bp">Real place (P)</button></div></div>')

# 3. attribution div + postcode modal
rep("<div id='scada' class='md'></div>",
    '<div id="attr"></div>\n'
    "<div id='place' class='md'><div class='mb'><h3>Visit a real place (UK)</h3><p>Type a UK postcode and the game rebuilds that neighbourhood as a digital twin: real building outlines, roads, water and trees from OpenStreetMap, located with postcodes.io. Building heights are real only where mappers recorded them - most are estimates. Terrain is flat in this version (measured LiDAR terrain needs the server builder).</p><p><input id='pc' placeholder='e.g. SS12 0AX' inputmode='text' autocomplete='postal-code'> <button id='pgo'>Go</button> <button id='pdemo' style='display:none'>Back to demo world</button></p><p id='pst' style='color:#9ab'></p><p><small>Needs internet for the lookup. Storm and Storm Lab stay in the demo world in this version.</small></p><button id='x3'>Close (Esc)</button></div></div>\n"
    "<div id='scada' class='md'></div>")

# 4. skip the demo world build in real-place mode
rep("for(let y=-5;y<=5;y++)set(-1,y,0,7);for(let x=-1;x<=35;x++)set(x,-5,0,7);",
    "if(!RWQ){\nfor(let y=-5;y<=5;y++)set(-1,y,0,7);for(let x=-1;x<=35;x++)set(x,-5,0,7);")
rep("set(7,1,5,15);set(7,2,5,7);set(7,3,5,7);set(7,4,5,15);set(4,5,3,17);",
    "set(7,1,5,15);set(7,2,5,7);set(7,3,5,7);set(7,4,5,15);set(4,5,3,17);\n}")

# 5. the real-place loader + voxel builder, before the world key helpers
rw_block = r"""
// ---- real-place mode (?place=POSTCODE): digital twin from free open data.
// postcodes.io locates the postcode; OpenStreetMap (Overpass) supplies real
// building outlines, roads, water and trees. No keys, no accounts, no cost.
const RWQ=new URLSearchParams(location.search).get('place');
let RW=null;const SP={x:4,y:3,z:-9};
const PCIO='https://api.postcodes.io/postcodes/';
const OVER=['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
function pipoly(px,pz,poly){let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const xi=poly[i][0],zi=poly[i][1],xj=poly[j][0],zj=poly[j][1];
if((zi>pz)!=(zj>pz)&&px<(xj-xi)*(pz-zi)/(zj-zi)+xi)c=!c}return c}
async function jget(u){const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),30000);
try{const r=await fetch(u,{signal:ctl.signal});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(to)}}
async function loadOSM(pc){let j1;try{j1=await jget(PCIO+encodeURIComponent(pc))}catch(e){throw new Error('Postcode lookup failed ('+e.message+').')}
if(!j1.result)throw new Error('Postcode not found.');
const lat=j1.result.latitude,lon=j1.result.longitude;
const addr=j1.result.postcode+(j1.result.admin_district?' \u00b7 '+j1.result.admin_district:'');
const R=140,q='[out:json][timeout:25];(way["building"](around:'+R+','+lat+','+lon+');way["highway"](around:'+R+','+lat+','+lon+');way["natural"="water"](around:'+R+','+lat+','+lon+');node["natural"="tree"](around:'+R+','+lat+','+lon+'););out geom;';
let j2=null,err=null;
for(const u of OVER){try{j2=await jget(u+'?data='+encodeURIComponent(q));break}catch(e){err=e}}
if(!j2)throw err||new Error('Map data unavailable.');
const SZ=2*R+8,ox=SZ>>1,oz=SZ>>1,kx=111320*Math.cos(lat*Math.PI/180),kz=110540;
const toXY=(la,lo)=>[Math.round((lo-lon)*kx)+ox,Math.round((la-lat)*kz)+oz];
const ground=new Int16Array(SZ*SZ),surface=new Uint8Array(SZ*SZ).fill(1),btop=new Int16Array(SZ*SZ),bmat=new Uint8Array(SZ*SZ),trees=[];
const els=(j2.elements||[]),ways=els.filter(e=>e.type=='way'&&e.geometry),nodes=els.filter(e=>e.type=='node');
const dist=e=>{const g=e.geometry[0];return(g.lat-lat)**2+((g.lon-lon)*Math.cos(lat*Math.PI/180))**2};
ways.sort((a,b)=>dist(a)-dist(b));
const inb=(x,z)=>x>=0&&z>=0&&x<SZ&&z<SZ;
for(const e of ways){const tg=e.tags||{};if(tg.natural!='water')continue;const poly=e.geometry.map(g=>toXY(g.lat,g.lon));
const xs=poly.map(q2=>q2[0]),zs=poly.map(q2=>q2[1]);
for(let z=Math.max(0,Math.min(...zs));z<=Math.min(SZ-1,Math.max(...zs));z++)for(let x=Math.max(0,Math.min(...xs));x<=Math.min(SZ-1,Math.max(...xs));x++)
if(pipoly(x+.5,z+.5,poly))surface[z*SZ+x]=22}
const RWD={motorway:5,trunk:5,primary:5,secondary:4,tertiary:4,residential:3,unclassified:3,service:2,footway:1,path:1,cycleway:1,track:2};
let nroad=0;
for(const e of ways){const tg=e.tags||{};if(!tg.highway||nroad>=300)continue;nroad++;
const r=RWD[tg.highway]||2,pts=e.geometry.map(g=>toXY(g.lat,g.lon));
for(let i=1;i<pts.length;i++){const[x0,z0]=pts[i-1],[x1,z1]=pts[i],n=Math.max(1,Math.hypot(x1-x0,z1-z0)|0);
for(let s=0;s<=n;s++){const x=Math.round(x0+(x1-x0)*s/n),z=Math.round(z0+(z1-z0)*s/n);
for(let dx=-r;dx<=r;dx++)for(let dz=-r;dz<=r;dz++){if(dx*dx+dz*dz>r*r)continue;const ax=x+dx,az=z+dz;
if(inb(ax,az)&&surface[az*SZ+ax]!=22)surface[az*SZ+ax]=tg.highway=='track'?2:25}}}}
let nb=0;
for(const e of ways){const tg=e.tags||{};if(!tg.building||nb>=500)continue;nb++;
const hm=parseFloat(tg.height)||0,lv=parseFloat(tg['building:levels'])||0;
const top=1+Math.max(3,Math.min(24,Math.round(hm)||Math.round(lv*3)||6));
const m=tg.building=='garage'||tg.building=='shed'?8:(tg.building=='commercial'||tg.building=='retail'||tg.building=='industrial'||tg.building=='warehouse'?25:3);
const poly=e.geometry.map(g=>toXY(g.lat,g.lon)),xs=poly.map(q2=>q2[0]),zs=poly.map(q2=>q2[1]);
for(let z=Math.max(0,Math.min(...zs));z<=Math.min(SZ-1,Math.max(...zs));z++)for(let x=Math.max(0,Math.min(...xs));x<=Math.min(SZ-1,Math.max(...xs));x++)
if(pipoly(x+.5,z+.5,poly)&&surface[z*SZ+x]!=22){btop[z*SZ+x]=top;bmat[z*SZ+x]=m}}
for(const e of nodes){const tg=e.tags||{};if(tg.natural!='tree'||trees.length>=300)continue;const[x,z]=toXY(e.lat,e.lon);if(inb(x,z))trees.push([x,z,5])}
return{size:SZ,ox,oz,ground,surface,btop,bmat,trees,addr,nb}}
function genRW(a,b){const SZ=RW.size;for(let lx=0;lx<16;lx++)for(let lz=0;lz<16;lz++){const x=a*16+lx,z=b*16+lz,cx=x+RW.ox,cz=z+RW.oz;if(cx<0||cz<0||cx>=SZ||cz>=SZ)continue;const i=cz*SZ+cx,sf=RW.surface[i];
for(let y=0;y>=-5;y--)if(!W.has(K(x,y,z)))set(x,y,z,y==0?(sf==22?2:sf):y>-4?2:9);
if(sf==22&&!W.has(K(x,1,z)))set(x,1,z,22);
const tp=RW.btop[i];if(tp>0){const m=RW.bmat[i]||3;for(let y=1;y<tp;y++)if(!W.has(K(x,y,z)))set(x,y,z,m);if(!W.has(K(x,tp,z)))set(x,tp,z,4)}}
hs=((a*73856093)^(b*19349663))>>>0||1;for(const tr of RW.trees){const x=tr[0]-RW.ox,z=tr[1]-RW.oz;if(x>>4==a&&z>>4==b){const lxx=x&15,lzz=z&15;if(lxx>=2&&lxx<=13&&lzz>=2&&lzz<=13)tree2(x,0,z,4+(rnd()*2|0))}}}
function findSpawnOSM(w){const S0=w.size,c0=S0>>1;const free=(x,z)=>x>=0&&z>=0&&x<S0&&z<S0&&!w.btop[z*S0+x]&&w.surface[z*S0+x]!=22;
for(let r=0;r<S0/2;r++)for(let dx=-r;dx<=r;dx++)for(let dz=-r;dz<=r;dz++){if(Math.max(Math.abs(dx),Math.abs(dz))!=r)continue;
if(free(c0+dx,c0+dz)&&free(c0+dx+1,c0+dz)&&free(c0+dx,c0+dz+1)&&free(c0+dx+1,c0+dz+1))return{sx:dx,sz:dz,g0:0}}
return{sx:0,sz:0,g0:0}}
"""
rep("const K=(x,y,z)=>((x+65536)*131072+(z+65536))*64+(y+16),CH=new Map(),GEN=new Set(),RD=4,cid=(x,z)=>(x>>4)+','+(z>>4);",
    rw_block + "const K=(x,y,z)=>((x+65536)*131072+(z+65536))*64+(y+16),CH=new Map(),GEN=new Set(),RD=4,cid=(x,z)=>(x>>4)+','+(z>>4);")

# 6. gen dispatcher + chunk gating while the twin loads
rep("function gen(a,b){for(let x=a*16;x<a*16+16;x++)for(let z=b*16;z<b*16+16;z++){const rvr=Math.abs(x-rv(z))<3.4,",
    "function genDemo(a,b){for(let x=a*16;x<a*16+16;x++)for(let z=b*16;z<b*16+16;z++){const rvr=Math.abs(x-rv(z))<3.4,")
rep("if(Math.hypot(x-4,z-3)>60&&Math.abs(x-rv(z))>6&&rnd()<.7)tree2(x,th(x,z),z,h)}}",
    "if(Math.hypot(x-4,z-3)>60&&Math.abs(x-rv(z))>6&&rnd()<.7)tree2(x,th(x,z),z,h)}}\nfunction gen(a,b){if(RWQ){if(RW)genRW(a,b);return}genDemo(a,b)}")
rep("function chunks(){const a=Math.floor(P.x)>>4,",
    "function chunks(){if(RWQ&&!RW)return;const a=Math.floor(P.x)>>4,")

# 7. demo scene meshes must be hidable in real mode (labels join ADL)
rep("m.position.set(x,y,z);m.rotation.y=Math.PI;scene.add(m)}",
    "m.position.set(x,y,z);m.rotation.y=Math.PI;scene.add(m);ADL.push(m)}")

# 8. UI wiring: close covers the modal; P key; storm guards in real mode
rep("function closeUI(){uiOpen=0;$('scada').style.display=$('guide').style.display=$('lab').style.display='none';ov.style.display=''}",
    "function closeUI(){uiOpen=0;$('scada').style.display=$('guide').style.display=$('lab').style.display=$('place').style.display='none';ov.style.display=''}")
rep("$('x1').onclick=$('x2').onclick=closeUI;$('bg').onclick=()=>openUI('guide');$('bk').onclick=act.storm;$('bL').onclick=()=>openUI('lab');",
    "$('x1').onclick=$('x2').onclick=$('x3').onclick=closeUI;$('bg').onclick=()=>openUI('guide');$('bk').onclick=()=>{RW?toast('Storms stay in the demo world for now'):act.storm()};$('bL').onclick=()=>{RW?toast('Storm Lab stays in the demo world for now'):openUI('lab')};\n"
    "$('bp').onclick=()=>{if(RW)$('pdemo').style.display='';openUI('place')};$('pgo').onclick=()=>{const v=$('pc').value.trim();if(v)location.search='?place='+encodeURIComponent(v)};$('pdemo').onclick=()=>{location.search=''};")
rep("""addEventListener('keydown',e=>{if(uiOpen){if(e.code=='Escape'||e.code=='KeyH'||e.code=='KeyL')closeUI();return}key[e.code]=1;const c=e.code;if(c=='KeyH'){openUI('guide');return}if(c=='KeyT'){act.storm();return}if(c=='KeyL'){openUI('lab');return}
if(c=='KeyR')S.rain=!S.rain;if(c=='KeyN')setMode(!S.leaky);if(c=='KeyE'){S.g=Math.min(1,S.g+S.level*.6);S.level=0}""",
    """addEventListener('keydown',e=>{if(uiOpen){if(e.code=='Escape'||e.code=='KeyH'||e.code=='KeyL')closeUI();return}key[e.code]=1;const c=e.code;if(c=='KeyH'){openUI('guide');return}if(c=='KeyT'){RW?toast('Storms stay in the demo world for now'):act.storm();return}if(c=='KeyL'){RW?toast('Storm Lab stays in the demo world for now'):openUI('lab');return}if(c=='KeyP'){if(RW)$('pdemo').style.display='';openUI('place');return}
if(!RWQ){if(c=='KeyR')S.rain=!S.rain;if(c=='KeyN')setMode(!S.leaky);if(c=='KeyE'){S.g=Math.min(1,S.g+S.level*.6);S.level=0}}""")

# 9. respawn at the mode's spawn point; demo sim paused in real mode
rep("if(P.y<-20&&!P.god){P.x=4;P.y=3;P.z=-9;P.vy=0}",
    "if(P.y<-20&&!P.god){P.x=SP.x;P.y=SP.y;P.z=SP.z;P.vy=0}")
rep("cam.rotation.set(P.pitch,P.yaw,0);\nsim(dt);",
    "cam.rotation.set(P.pitch,P.yaw,0);\nif(!RWQ)sim(dt);")

# 10. demo-only visuals skipped in real mode
rep("for(let i=0;i<FL.length;i++){const k=Math.max(.05,S.g*(.6+.4*((i*37)%10)/10)),",
    "if(!RW){for(let i=0;i<FL.length;i++){const k=Math.max(.05,S.g*(.6+.4*((i*37)%10)/10)),")
rep("flow.instanceMatrix.needsUpdate=true;\nrain.visible=S.rain;",
    "flow.instanceMatrix.needsUpdate=true;}\nrain.visible=S.rain;")

# 11. status line from the twin in real mode
rep("$('st').textContent=`Caught ${S.cap.toFixed(0)} L",
    "if(RW){if(RW.stline)$('st').textContent=RW.stline}else $('st').textContent=`Caught ${S.cap.toFixed(0)} L")

# 12. overlay click handler needs a name so boot can restore it
rep("const ov=$('ov');ov.onclick=()=>{ov.style.display='none';try{ren.domElement.requestPointerLock()}catch(e){}};",
    "const ov=$('ov');const ovClick=()=>{ov.style.display='none';try{ren.domElement.requestPointerLock()}catch(e){}};ov.onclick=ovClick;")

# 13. per-world save key + load gating
rep("const SVK='wbc-save-1';",
    "const SVK0='wbc-save-1',svk=()=>SVK0+(RWQ?'|'+RWQ:'');")
rep("tx.objectStore('kv').put(d,SVK)", "tx.objectStore('kv').put(d,svk())")
rep("const q=db.transaction('kv').objectStore('kv').get(SVK)", "const q=db.transaction('kv').objectStore('kv').get(svk())")
rep("localStorage.setItem(SVK,d)", "localStorage.setItem(svk(),d)")
rep("d=localStorage.getItem(SVK)", "d=localStorage.getItem(svk())")
rep("ui();toast('World restored from your last save.')",
    "CH.forEach(c=>{c.d=1});ui();toast('World restored from your last save.')")
rep("load();\ndocument.addEventListener('visibilitychange'",
    "if(!RWQ)load();\ndocument.addEventListener('visibilitychange'")

# 14. real-place boot after the first frame
rep("ren.render(scene,cam)}\nframe();",
    """ren.render(scene,cam)}
frame();
if(RWQ){ADL.forEach(m=>m.visible=false);[stems,heads,wst,shw,mnp,rsp,bub,fish,gtr,butt,lid,tap,water,flow].forEach(m=>m.visible=false);
ov.onclick=null;ov.firstElementChild.innerHTML='Loading '+RWQ.replace(/</g,'')+' \\u2026<small>finding the neighbourhood on OpenStreetMap</small>';
(async()=>{try{const w=await loadOSM(RWQ);RW=w;
const sp=findSpawnOSM(w);SP.x=sp.sx;SP.y=sp.g0+2;SP.z=sp.sz;P.x=SP.x;P.y=SP.y;P.z=SP.z;P.yaw=Math.PI;P.pitch=-.1;
RW.stline=RW.addr+' \\u00b7 '+RW.nb+' mapped buildings \\u00b7 digital twin from OpenStreetMap (heights mostly estimated, terrain flat)';
const at=$('attr');at.style.display='block';at.innerHTML='Neighbourhood \\u00a9 <a style=color:#9cf href="https://www.openstreetmap.org/copyright" target=_blank>OpenStreetMap</a> contributors (ODbL) \\u00b7 postcode: postcodes.io \\u00b7 heights mostly estimated \\u00b7 flat terrain';
ov.firstElementChild.innerHTML=(IS_TOUCH?'Tap':'Click')+' to play<small>'+RW.stline+'</small>';ov.onclick=ovClick;load()}catch(e){ov.firstElementChild.innerHTML='Could not load that place<small>'+((e&&e.message)||e)+' \\u2014 <u id=back1 style=cursor:pointer>back to the demo world</u></small>';const b=$('back1');if(b)b.onclick=()=>location.search=''}})()}""")

p.write_text(t)
print('real-place patch ok:', len(t), 'bytes')
