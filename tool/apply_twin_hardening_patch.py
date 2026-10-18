#!/usr/bin/env python3
"""Hardening patch for real-place mode after field failure (Overpass 406/500/502
from the emulator WebView): native Dart fetch bridge (no CORS, custom UA),
4 mirrors, backoff ladder with trimmed bbox queries, IndexedDB pack cache,
retry link. Refuses to run twice."""
import sys, pathlib

p = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'game' / 'index.html'
t = p.read_text()
if 'TwinBridge' in t:
    sys.exit('already patched')

def rep(old, new, n=1):
    global t
    assert t.count(old) == n, f'anchor not unique ({t.count(old)}): {old[:70]}'
    t = t.replace(old, new)

# 1. more mirrors
rep("const OVER=['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'];",
    "const OVER=['https://overpass-api.de/api/interpreter','https://lz4.overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://overpass.private.coffee/api/interpreter'];")

# 2. bridge-aware fetch with native fallback
rep("""async function jget(u){const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),30000);
try{const r=await fetch(u,{signal:ctl.signal});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(to)}}""",
    """const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// In the Android shell, TwinBridge (Dart) does the HTTPS fetch natively: no CORS
// limit and a real User-Agent, both of which the public map mirrors enforce.
window.__twinQ={};window.__twinId=0;
window.__twinCb=(id,r)=>{const q=window.__twinQ[id];if(!q)return;delete window.__twinQ[id];
if(r.error){q.rej(new Error(r.error));return}
q.res({ok:r.status>=200&&r.status<300,status:r.status,json:async()=>JSON.parse(r.body)})};
function nfetch(u){return new Promise((res,rej)=>{const id=++window.__twinId;window.__twinQ[id]={res,rej};
TwinBridge.postMessage(JSON.stringify({id,url:u}));
setTimeout(()=>{if(window.__twinQ[id]){delete window.__twinQ[id];rej(new Error('native fetch timed out'))}},90000)})}
async function jfetch(u){const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),30000);
try{const r=await fetch(u,{signal:ctl.signal});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(to)}}
async function jget(u){if(typeof TwinBridge!=='undefined'){const r=await nfetch(u);if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}return jfetch(u)}""")

# 3. bbox queries, backoff ladder with trimmed fallback, IndexedDB pack cache
rep("""const R=140,q='[out:json][timeout:25];(way["building"](around:'+R+','+lat+','+lon+');way["highway"](around:'+R+','+lat+','+lon+');way["natural"="water"](around:'+R+','+lat+','+lon+');node["natural"="tree"](around:'+R+','+lat+','+lon+'););out geom;';
let j2=null,err=null;
for(const u of OVER){try{j2=await jget(u+'?data='+encodeURIComponent(q));break}catch(e){err=e}}
if(!j2)throw err||new Error('Map data unavailable.');""",
    """const CK='wbc-raw|'+pc;let j2=null,err=null,usedR=140;
try{const db=await idb();const c=await new Promise((res,rej)=>{const q2=db.transaction('kv').objectStore('kv').get(CK);q2.onsuccess=()=>res(q2.result);q2.onerror=()=>rej(q2.error)});
if(c){const o=JSON.parse(c);if(o&&o.at>Date.now()-6048e5){j2=o.raw;usedR=o.R||140}}}catch(e){}
if(!j2){
const qry=(R,full)=>{const dLa=R/110540,dLo=R/(111320*Math.cos(lat*Math.PI/180)),bb=(lat-dLa(R)).toFixed(6)+','+(lon-dLo(R)).toFixed(6)+','+(lat+dLa(R)).toFixed(6)+','+(lon+dLo(R)).toFixed(6);
return '[out:json][timeout:20];(way["building"]('+bb+');way["highway"]('+bb+');'+(full?'way["natural"="water"]('+bb+');node["natural"="tree"]('+bb+');':'')+');out geom;'};
for(const[R,full]of[[140,1],[140,1],[90,0],[60,0]]){usedR=R;
for(const u of OVER){try{j2=await jget(u+'?data='+encodeURIComponent(qry(R,full)));break}catch(e){err=e;await sleep(700)}}
if(j2)break}
if(j2){try{const db=await idb();await new Promise((res,rej)=>{const tx=db.transaction('kv','readwrite');tx.objectStore('kv').put(JSON.stringify({at:Date.now(),R:usedR,raw:j2}),CK);tx.oncomplete=res;tx.onerror=()=>rej(tx.error)})}catch(e){}}
else throw err||new Error('The free map servers are busy right now - retry in a minute.')}""")

# 4. pack size follows the radius actually used
rep("const SZ=2*R+8,ox=SZ>>1,oz=SZ>>1,kx=111320*Math.cos(lat*Math.PI/180),kz=110540;",
    "const SZ=2*usedR+8,ox=SZ>>1,oz=SZ>>1,kx=111320*Math.cos(lat*Math.PI/180),kz=110540;")

# 5. retry link on the error overlay
rep("<small>'+((e&&e.message)||e)+' \\u2014 <u id=back1 style=cursor:pointer>back to the demo world</u></small>';const b=$('back1');if(b)b.onclick=()=>location.search=''",
    "<small>'+((e&&e.message)||e)+' \\u2014 <u id=retry1 style=cursor:pointer>retry</u> \\u00b7 <u id=back1 style=cursor:pointer>back to the demo world</u></small>';const b=$('back1');if(b)b.onclick=()=>location.search='';const r2=$('retry1');if(r2)r2.onclick=()=>location.reload()")

p.write_text(t)
print('twin hardening patch ok:', len(t), 'bytes')
