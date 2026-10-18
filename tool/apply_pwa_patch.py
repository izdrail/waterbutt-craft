#!/usr/bin/env python3
"""One-time PWA/mobile patch for the Water-butt Craft copy (izdrail fork of
OurRainwater/sim.ourrainwater.com@minecraft). Applies: self-hosted three.js,
manifest + icons, touch controls, IndexedDB save, pause-on-hide, SW register.
Idempotent: refuses to run twice."""
import sys, pathlib

p = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'game' / 'index.html'
t = p.read_text()
if 'wbc-save-1' in t:
    sys.exit('already patched')

def rep(old, new, n=1):
    global t
    assert t.count(old) == n, f'anchor not unique ({t.count(old)}): {old[:70]}'
    t = t.replace(old, new)

# 1. head: manifest, icons, theme
rep('<link rel="icon" type="image/png" href="/favicon.png">',
    '<link rel="icon" type="image/png" href="./icon-192.png">')
rep('<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">\n'
    '<meta name="theme-color" content="#0a2a44">\n'
    '<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes">\n'
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">\n'
    '<link rel="manifest" href="./manifest.webmanifest"><link rel="apple-touch-icon" href="./icon-192.png">')

# 2. self-host three.js (was cdnjs, no SRI)
rep('<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>',
    '<script src="./vendor/three.min.js"></script>')

# 3. touch UI styles
rep('#ov small{display:block;margin-top:10px;font-size:13px;opacity:.8}',
    '#ov small{display:block;margin-top:10px;font-size:13px;opacity:.8}\n'
    '#joy{position:fixed;left:18px;bottom:calc(18px + env(safe-area-inset-bottom,0px));width:120px;height:120px;border-radius:50%;background:#ffffff22;border:2px solid #ffffff44;display:none;touch-action:none;z-index:4}\n'
    '#joyk{position:absolute;left:38px;top:38px;width:44px;height:44px;border-radius:50%;background:#ffffff88}\n'
    '#jbtn{position:fixed;right:18px;bottom:calc(24px + env(safe-area-inset-bottom,0px));width:64px;height:64px;border-radius:50%;background:#3a6fb0cc;color:#fff;border:2px solid #ffffff44;font:700 13px system-ui;display:none;align-items:center;justify-content:center;touch-action:none;user-select:none;-webkit-user-select:none;z-index:4}\n'
    'body.touch #joy,body.touch #jbtn{display:flex}\n'
    '@media (pointer:coarse){#help{display:none}#p{width:208px;font-size:12px}}')

# 4. record player edits so they can be saved
rep("""addEventListener('mousedown',e=>{if(uiOpen||ov.style.display!=='none'||e.target.tagName=='BUTTON')return;const r=ray();if(!r)return;
if(e.button==0){if(r.c[1]>-6){del(...r.c);CH.get(cid(r.c[0],r.c[2])).s=1;rebuild(r.c[0],r.c[2])}}
else if(e.button==2){const tt=W.get(K(...r.c));if(INT[tt]){INT[tt](...r.c);return}const[a,b,c]=r.p;if(solid(a,b,c))return;set(a,b,c,HB[sel]);if(hit(P.x,P.y,P.z))del(a,b,c);else{CH.get(cid(a,c)).s=1;rebuild(a,c)}}});""",
"""addEventListener('mousedown',e=>{if(uiOpen||ov.style.display!=='none'||e.target.tagName=='BUTTON')return;const r=ray();if(!r)return;
if(e.button==0){if(r.c[1]>-6){del(...r.c);edits.set(K(...r.c),0);CH.get(cid(r.c[0],r.c[2])).s=1;rebuild(r.c[0],r.c[2])}}
else if(e.button==2){const tt=W.get(K(...r.c));if(INT[tt]){INT[tt](...r.c);return}const[a,b,c]=r.p;if(solid(a,b,c))return;set(a,b,c,HB[sel]);if(hit(P.x,P.y,P.z)){del(a,b,c);edits.set(K(a,b,c),0)}else{edits.set(K(a,b,c),HB[sel]);CH.get(cid(a,c)).s=1;rebuild(a,c)}}dirty=1});""")

# 5. analog joystick feeds the movement mix
rep("const sp=(key.ShiftLeft&&!P.fly?6.5:4.5)*(P.fly?2:1),f=(key.KeyW?1:0)-(key.KeyS?1:0),s=(key.KeyD?1:0)-(key.KeyA?1:0),sn=Math.sin(P.yaw),cs=Math.cos(P.yaw);",
    "const sp=(key.ShiftLeft&&!P.fly?6.5:4.5)*(P.fly?2:1),f=Math.max(-1,Math.min(1,(key.KeyW?1:0)-(key.KeyS?1:0)+tF)),s=Math.max(-1,Math.min(1,(key.KeyD?1:0)-(key.KeyA?1:0)+tS)),sn=Math.sin(P.yaw),cs=Math.cos(P.yaw);")

# 6. pause on hide: frame() drains the clock and skips the tick
rep("function frame(){requestAnimationFrame(frame);const dt=Math.min(clk.getDelta(),.05);chunks();",
    "function frame(){requestAnimationFrame(frame);if(paused){clk.getDelta();return}const dt=Math.min(clk.getDelta(),.05);chunks();")

# 7. the PWA/mobile block, inserted before the mousedown listener so `edits`,
#    `paused`, `tF`, `tS` exist before any code that uses them runs
block = r"""
// ---- izdrail PWA pass: persistence, pause-on-hide, touch controls
const edits=new Map();let dirty=0,paused=false,tF=0,tS=0;
const SVK='wbc-save-1';
function idb(){return new Promise((res,rej)=>{try{const q=indexedDB.open('waterbutt-craft',1);q.onupgradeneeded=()=>q.result.createObjectStore('kv');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)}catch(e){rej(e)}})}
function snap(){return JSON.stringify({v:1,at:Date.now(),edits:[...edits],S:{...S},P:{x:P.x,y:P.y,z:P.z,yaw:P.yaw,pitch:P.pitch,fly:P.fly,god:P.god,sp:P.sp},PL:(({q,...o})=>o)(PL)})}
async function save(){try{const d=snap();try{const db=await idb();await new Promise((res,rej)=>{const tx=db.transaction('kv','readwrite');tx.objectStore('kv').put(d,SVK);tx.oncomplete=res;tx.onerror=()=>rej(tx.error)})}catch(e){localStorage.setItem(SVK,d)}dirty=0}catch(e){}}
async function load(){try{let d=null;try{const db=await idb();d=await new Promise((res,rej)=>{const q=db.transaction('kv').objectStore('kv').get(SVK);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}catch(e){d=localStorage.getItem(SVK)}
if(!d)return;const o=JSON.parse(d);if(o.P)Object.assign(P,o.P);if(o.S)Object.assign(S,o.S);if(o.PL){Object.assign(PL,o.PL);PL.q=qual()}
if(o.edits)for(const[k,t]of o.edits){edits.set(k,t);const y=k%64-16,r=Math.floor(k/64),z=r%131072-65536,x=Math.floor(r/131072)-65536;if(t)set(x,y,z,t);else del(x,y,z)}
ui();toast('World restored from your last save.')}catch(e){}}
load();
document.addEventListener('visibilitychange',()=>{paused=document.hidden;if(paused){save();try{AC&&AC.suspend()}catch(e){}}else{try{AC&&AC.resume()}catch(e){}}});
addEventListener('pagehide',()=>{save()});
setInterval(()=>{if(dirty)save()},15000);
if('serviceWorker'in navigator)addEventListener('load',()=>{navigator.serviceWorker.register('./sw.js').catch(()=>{})});
// touch: left virtual joystick to move, drag right side to look, tap to break, hold to place/use
const IS_TOUCH=matchMedia('(pointer:coarse)').matches||'ontouchstart'in window;
if(IS_TOUCH){document.body.classList.add('touch');
const joy=document.createElement('div');joy.id='joy';joy.innerHTML='<div id="joyk"></div>';document.body.appendChild(joy);
const jb=document.createElement('div');jb.id='jbtn';jb.textContent='JUMP';document.body.appendChild(jb);
const knob=joy.firstChild;let joyId=-1,lookId=-1,tapId=-1,joyCx=0,joyCy=0,lookX=0,lookY=0,tapX=0,tapY=0,tapT=0,holdT=0,held=0;
const inUI=t=>t.closest&&(t.closest('.md')||t.closest('#p')||t.closest('#hb')||t.closest('#ov')||t.closest('button')||t.id=='jbtn');
joy.addEventListener('touchstart',e=>{e.preventDefault();const t=e.changedTouches[0];joyId=t.identifier;const r=joy.getBoundingClientRect();joyCx=r.left+60;joyCy=r.top+60},{passive:false});
joy.addEventListener('touchmove',e=>{e.preventDefault();for(const t of e.changedTouches)if(t.identifier==joyId){const dx=t.clientX-joyCx,dy=t.clientY-joyCy,m=Math.hypot(dx,dy),c=Math.min(m,48),nx=m?dx/m:0,ny=m?dy/m:0;knob.style.left=(38+c*nx)+'px';knob.style.top=(38+c*ny)+'px';tF=Math.max(-1,Math.min(1,-dy/48));tS=Math.max(-1,Math.min(1,dx/48))}},{passive:false});
const joyEnd=e=>{for(const t of e.changedTouches)if(t.identifier==joyId){joyId=-1;tF=tS=0;knob.style.left='38px';knob.style.top='38px'}};
joy.addEventListener('touchend',joyEnd);joy.addEventListener('touchcancel',joyEnd);
jb.addEventListener('touchstart',e=>{e.preventDefault();key.Space=1},{passive:false});
jb.addEventListener('touchend',e=>{e.preventDefault();key.Space=0},{passive:false});
jb.addEventListener('touchcancel',()=>{key.Space=0});
document.addEventListener('touchstart',e=>{for(const t of e.changedTouches){if(t.target==joy||t.target==knob||inUI(t.target))continue;
if(uiOpen||$('ov').style.display!=='none')continue;
e.preventDefault();
if(lookId==-1){lookId=t.identifier;lookX=t.clientX;lookY=t.clientY;tapId=t.identifier;tapX=t.clientX;tapY=t.clientY;tapT=performance.now();held=0;
holdT=setTimeout(()=>{if(tapId!=-1&&!held){held=1;const r=ray();if(!r)return;const tt=W.get(K(...r.c));if(INT[tt]){INT[tt](...r.c);return}const[a,b,c]=r.p;if(solid(a,b,c))return;set(a,b,c,HB[sel]);if(hit(P.x,P.y,P.z)){del(a,b,c);edits.set(K(a,b,c),0)}else{edits.set(K(a,b,c),HB[sel]);CH.get(cid(a,c)).s=1;rebuild(a,c)}dirty=1}},420)}}},{passive:false});
document.addEventListener('touchmove',e=>{for(const t of e.changedTouches){if(t.identifier==lookId){const dx=t.clientX-lookX,dy=t.clientY-lookY;lookX=t.clientX;lookY=t.clientY;
if(Math.hypot(t.clientX-tapX,t.clientY-tapY)>14){clearTimeout(holdT);tapId=-1}
P.yaw-=dx*.006;P.pitch=Math.max(-1.55,Math.min(1.55,P.pitch-dy*.006))}}},{passive:true});
const tEnd=e=>{for(const t of e.changedTouches){if(t.identifier==lookId){lookId=-1;clearTimeout(holdT);
if(tapId==t.identifier&&!held&&performance.now()-tapT<300&&Math.hypot(t.clientX-tapX,t.clientY-tapY)<14){const r=ray();if(r&&r.c[1]>-6){del(...r.c);edits.set(K(...r.c),0);CH.get(cid(r.c[0],r.c[2])).s=1;rebuild(r.c[0],r.c[2]);dirty=1}}
tapId=-1}}};
document.addEventListener('touchend',tEnd);document.addEventListener('touchcancel',tEnd);
$('ov').innerHTML='<div>Tap to play<small>left pad to move · drag to look · tap to break · hold to place/use</small></div>'}

"""
rep("addEventListener('mousedown',e=>{if(uiOpen||ov.style.display!=='none'||e.target.tagName=='BUTTON')return;const r=ray();if(!r)return;",
    block + "addEventListener('mousedown',e=>{if(uiOpen||ov.style.display!=='none'||e.target.tagName=='BUTTON')return;const r=ray();if(!r)return;")

p.write_text(t)
print('patched ok:', p, len(t), 'bytes')
