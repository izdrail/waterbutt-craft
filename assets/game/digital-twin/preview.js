import {fromWorld,featureAt} from './geometry.js';
import {vertex,fragment} from './shaders.js';
import {mountPlan} from './plan-fallback.js';
import {canUseLocalVectors,getManifest,streamTiles} from './vector-stream.js';

const content=`
<header class="dt-header"><div><span class="dt-kicker">WATER-BUTT CRAFT / LOCAL PREVIEW</span><h1 id="dt-title">Digital twin <b>v2</b></h1></div><button type="button" data-act="close">Back to game</button></header>
<div class="dt-layout">
  <aside class="dt-tools" aria-label="Scene controls">
    <div class="dt-heading">VIEW</div><div class="dt-view"><button type="button" data-act="plan" aria-pressed="false">2D plan</button><button type="button" data-act="perspective" aria-pressed="true">3D</button></div>
    <div class="dt-heading">VISUALISATION</div>
    <select aria-label="Visualisation mode"><option value="0">Standard 3D</option><option value="1">Digital twin</option><option value="2">Elevation</option><option value="3">Data coverage</option><option disabled>Harvesting (no data)</option><option disabled>Flood risk (no data)</option><option disabled>Catchments (no data)</option><option disabled>DSM (no raw grid)</option></select>
    <div class="dt-heading">LAYERS</div><div data-part="layers"></div>
    <label class="dt-option"><input type="checkbox" data-contour> Contours</label>
    <label class="dt-range">Height exaggeration <input aria-label="Height exaggeration" type="range" min="1" max="3" step="0.25" value="1"></label>
    <div class="dt-buttons"><button type="button" data-act="reset">Reset view</button><button type="button" data-act="pulse">Scan pulse</button></div>
    <div class="dt-heading">CAMERA TOUR</div><div class="dt-buttons"><button type="button" data-act="tour">Start tour</button><button type="button" data-act="stop">Stop</button></div>
    <label class="dt-range">Tour speed<input aria-label="Tour speed" data-speed type="range" min="0.5" max="2" step="0.25" value="1"></label>
  </aside>
  <div class="dt-stage"><div class="dt-place" data-part="place"></div><div class="dt-canvas" data-part="canvas"></div><div class="dt-legend" data-part="legend"></div><div class="dt-status" role="status" aria-live="polite" data-part="status">Preparing the local scene…</div></div>
  <aside class="dt-inspector" aria-label="Property inspector"><div class="dt-heading">PROPERTY INSPECTOR</div><button type="button" data-act="browse" disabled>Next building</button><button type="button" data-act="focus" hidden>Focus on selection</button><div data-part="inspector"><h2>Choose a building</h2><p>Select a structure in the scene to see its available data.</p></div></aside>
</div>
<footer><span>Drag to orbit · right-drag or Shift-drag to pan · scroll or pinch to zoom · arrow keys to move</span><span data-part="credit"></span></footer>`;

function tileWorker(world){
  const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'}),pending=new Map();let next=0,closed=false;
  const area={size:world.size,fromPack:true,ground:world.ground,voidmask:world.twin.voidmask,base:world.twin.base,lod:true,preciseRoads:true};
  worker.postMessage({type:'prime',area});
  function close(){if(closed)return;closed=true;worker.terminate();for(const p of pending.values())p.fail(new Error('Vector geometry worker closed'));pending.clear();}
  worker.onerror=close;
  worker.onmessage=({data})=>{if(!data.message){const p=pending.get(data.id);if(p)data.error?p.fail(new Error(data.error)):p.done(data.result);}};
  function build({buildings,lines},signal){
    return new Promise((resolve,reject)=>{
      if(signal.aborted||closed){reject(new Error('Vector tile cancelled'));return;}
      const id=++next,abort=()=>end(reject,new Error('Vector tile cancelled'));
      function end(fn,value){if(!pending.delete(id))return;signal.removeEventListener('abort',abort);fn(value);}
      pending.set(id,{done:v=>end(resolve,v),fail:e=>end(reject,e)});signal.addEventListener('abort',abort,{once:true});
      try{worker.postMessage({type:'tile',id,features:{buildings,lines}});}catch(error){end(reject,error);}
    });
  }
  return {build,close};
}

const TILE_LAYERS={terrain:['Terrain',0,[.39,.52,.44]],building:['Buildings',1,[.85,.83,.74]],roads:['Roads',2,[.33,.37,.39]],paths:['Paths',3,[.61,.59,.48]],water:['Water',4,[.14,.48,.63]]};
const by=(el,name)=>el.querySelector(`[data-part=${name}]`);
const button=(el,name)=>el.querySelector(`[data-act=${name}]`);
const text=(tag,value)=>Object.assign(document.createElement(tag),{textContent:value});
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const link=(name,href)=>Object.assign(document.createElement('a'),{textContent:name,href,target:'_blank',rel:'noopener noreferrer'});

export function mount(world,setGamePreview=()=>{},browserRoute=false){
  const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('./preview.css',import.meta.url);document.head.append(style);
  const entry=text('button','Digital twin v2');entry.type='button';entry.className='dt-entry';
  const launcher=document.getElementById('find-buildings');
  launcher?.after(entry);
  entry.onclick=()=>{
    const dialog=document.createElement('dialog');dialog.className='dt-dialog';dialog.setAttribute('aria-labelledby','dt-title');dialog.innerHTML=content;
    document.body.append(dialog);
    try{if(document.pointerLockElement)document.exitPointerLock();dialog.showModal();}
    catch{dialog.remove();entry.textContent='Digital twin unavailable';return;}
    window.__wbcTwinOpen=true;setGamePreview(true);
    const keptPaused=()=>setGamePreview(true);document.addEventListener('visibilitychange',keptPaused);
    let cleanup=()=>{};
    button(dialog,'close').onclick=()=>browserRoute?location.assign('/'):dialog.close();
    if(browserRoute){
      dialog.querySelector('.dt-kicker').textContent='WATER-BUTT CRAFT / BROWSER PREVIEW';
      const change=link('Change postcode','/v2');change.target='_self';change.className='dt-change';
      button(dialog,'close').before(change);
      dialog.addEventListener('cancel',e=>{e.preventDefault();location.assign('/');});
    }
    dialog.addEventListener('close',()=>{cleanup();window.__wbcTwinOpen=false;document.removeEventListener('visibilitychange',keptPaused);setGamePreview(false);dialog.remove();entry.focus();},{once:true});
    // Keep preview keys and touch events out of the shared gameplay listeners.
    for(const event of ['keydown','keyup','mousedown','mouseup','touchstart','touchmove','touchend'])
      dialog.addEventListener(event,e=>e.stopPropagation());
    const credit=by(dialog,'credit');
    credit.append(link('© OpenStreetMap contributors','https://www.openstreetmap.org/copyright'),' · ',link('postcodes.io','https://postcodes.io/'));
    if(world.fromPack)credit.append(' · ',link('Environment Agency LiDAR (OGL)','https://environment.data.gov.uk/'));
    credit.title=(world.packMeta?.attribution||[]).join(' · ');
    by(dialog,'place').textContent=String(world.addr||'Postcode area');
    let fallback=false;
    const onFallback=()=>{
      if(fallback)return;fallback=true;cleanup();by(dialog,'canvas').replaceChildren();
      for(const control of dialog.querySelectorAll('.dt-tools button,.dt-tools select,.dt-tools input,.dt-inspector button'))control.disabled=true;
      button(dialog,'plan').setAttribute('aria-pressed','true');button(dialog,'perspective').setAttribute('aria-pressed','false');
      by(dialog,'status').textContent='3D unavailable. Showing the 2D terrain and source map.';
      by(dialog,'legend').textContent='2D fallback · pale blue buildings, amber estimates, blue water';
      cleanup=mountPlan(by(dialog,'canvas'),world);
    };
    try{cleanup=createView(dialog,world,onFallback);}catch{onFallback();}
  };
  return entry;
}

function createView(dialog,world,onFallback){
  const T=globalThis.THREE,stage=by(dialog,'canvas'),status=by(dialog,'status'),legend=by(dialog,'legend');
  const renderer=new T.WebGLRenderer({antialias:false,powerPreference:'low-power'}),canvas=renderer.domElement;
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,matchMedia('(pointer:coarse)').matches?1.25:1.7));
  canvas.tabIndex=0;canvas.setAttribute('aria-label','Interactive postcode map. Use arrows to orbit and plus or minus to zoom.');stage.append(canvas);
  const scene=new T.Scene(),orbit=new T.PerspectiveCamera(46,1,.75,Math.max(1000,world.size*6));
  const plan=new T.OrthographicCamera(-1,1,1,-1,.75,Math.max(1000,world.size*6));
  const pointer=new T.Vector2(),ray=new T.Raycaster(),target=new T.Vector3(0,0,0),focus=new T.Vector3();
  const uniforms={mode:{value:0},pulse:{value:-1},focus:{value:focus},hasFocus:{value:0},maxY:{value:8},contours:{value:0}};
  let angle=-.73,tilt=.7,distance=world.size*1.17,projection=0,heightScale=1,raf=0,expired=false,worker=null,selection=null,outline=null,pulseAt=0;
  let tour=null,tourPause=0,stats=null,lastRenderMs=0,pointerMoved=false,cursor=-1,userMoved=false;
  const media=matchMedia('(prefers-reduced-motion: reduce)'),meshes=new Map(),buildingMeshes=[],materials=new Map();
  const c=new T.Color(),features=[],detailMeshes=[],controls=new Map();
  const previewOrigin=new AbortController(),viewportPoints=[[-1,-1],[1,-1],[-1,1],[1,1],[0,0]];
  let tiles=null,vectorGeom=null,viewTag='',usingVectors=false;
  const viewPlane=new T.Plane(new T.Vector3(0,1,0),0),viewRay=new T.Raycaster(),tempPoint=new T.Vector3(),viewVector=new T.Vector2();
  function updateViewport(camera){
    if(!tiles)return;
    const key=[target.x/24,target.z/24,distance/24,angle*4,tilt*4,projection,orbit.aspect*5].map(Math.round).join('/');
    if(key===viewTag)return;viewTag=key;
    camera.updateMatrixWorld();const xs=[],zs=[],mid=world.size/2;
    for(const [x,y] of viewportPoints){
      viewRay.setFromCamera(viewVector.set(x,y),camera);
      if(viewRay.ray.intersectPlane(viewPlane,tempPoint)){xs.push(tempPoint.x+mid);zs.push(tempPoint.z+mid);}
    }
    const a=[target.x+mid,target.z+mid],pad=70;
    const bounds=xs.length>=3?[Math.min(...xs)-pad,Math.min(...zs)-pad,Math.max(...xs)+pad,Math.max(...zs)+pad]:[a[0]-distance,a[1]-distance,a[0]+distance,a[1]+distance];
    tiles.update(bounds,a);
  }
  const fit=()=>{
    if(expired)return;
    renderer.setSize(stage.clientWidth||1,stage.clientHeight||1,false);
    orbit.aspect=(stage.clientWidth||1)/(stage.clientHeight||1);orbit.updateProjectionMatrix();if(!userMoved)distance=initialDistance();schedule();
  };
  const ro=new ResizeObserver(fit);ro.observe(stage);
  function initialDistance(){return world.size*1.17*Math.max(1,.77/orbit.aspect);}
  function stateCamera(){
    if(projection===1){
      const base=distance*.44,aspect=orbit.aspect;
      plan.left=-base*aspect;plan.right=base*aspect;plan.bottom=-base;plan.top=base;plan.updateProjectionMatrix();
      plan.position.set(target.x,target.y+world.size*2,target.z);plan.up.set(0,0,-1);plan.lookAt(target);return plan;
    }
    const r=Math.cos(tilt)*distance;
    orbit.position.set(target.x+r*Math.sin(angle),target.y+Math.sin(tilt)*distance,target.z+r*Math.cos(angle));
    orbit.lookAt(target);return orbit;
  }
  function schedule(){if(!expired&&!raf)raf=requestAnimationFrame(render);}
  function render(now){
    raf=0;if(expired)return;
    if(tour&&!tourPause){
      const speed=Number(dialog.querySelector('[data-speed]').value)||1;
      tour.elapsed+=Math.min(.1,Math.max(0,(now-tour.prev)/1000))*speed;tour.prev=now;
      const t=Math.min(1,tour.elapsed/11),a=tour.path.getPoint(t);
      angle=a.x;tilt=a.y;distance=a.z;
      for(const [kind,items] of meshes){const show=kind==='terrain'||t>(kind==='building'?.15:.30);for(const mesh of items)mesh.visible=show&&mesh.userData.enabled;}
      if(t>.42&&!tour.scanned){tour.scanned=true;setMode(1);if(!media.matches)pulseAt=now;}
      if(t>.76&&tour.feature){if(selection!==tour.feature)selectFeature(tour.feature,tour.mesh);const a=tour.feature.focus;target.lerp(new T.Vector3(a[0],a[1]*heightScale,a[2]),.09);distance*=1-.56*clamp((t-.76)/.24,0,1);}
      if(t===1)stopTour();
    }
    if(pulseAt){uniforms.pulse.value=(now-pulseAt)*.20;if(uniforms.pulse.value>world.size*1.05){pulseAt=0;uniforms.pulse.value=-1;}}
    const camera=stateCamera();updateViewport(camera);
    for(const mesh of detailMeshes){
      const detail=mesh.userData.detail,far=(projection?(target.x-detail.center.x)**2+(target.z-detail.center.z)**2+(distance*.47)**2:camera.position.distanceToSquared(detail.center))>detail.limit;
      if(far!==detail.far){detail.far=far;mesh.geometry=far?detail.low:detail.high;mesh.userData.ranges=far?detail.lowRanges:detail.highRanges;}
    }
    const begin=performance.now();renderer.render(scene,camera);lastRenderMs=performance.now()-begin;
    if(stats){canvas.dataset.drawCalls=renderer.info.render.calls;canvas.dataset.triangles=renderer.info.render.triangles;canvas.dataset.renderMs=lastRenderMs.toFixed(2);canvas.dataset.features=features.length;canvas.dataset.gpuGeometries=renderer.info.memory.geometries;}
    if((tour&&!tourPause)||pulseAt)schedule();
  }
  function stopTour(){if(tour)for(const items of meshes.values())for(const mesh of items)mesh.visible=mesh.userData.enabled;tour=null;tourPause=0;button(dialog,'tour').textContent='Start tour';schedule();}
  function setMode(n){
    uniforms.mode.value=n;dialog.querySelector('select').value=n;
    scene.background=c.set(n===1?0x071725:0x14282e).clone();
    legend.textContent=['Standard · light roofs, slate roads, blue water','Digital twin · cyan structures and scan pulse',`Elevation · blue 0 m to amber ${Math.round(uniforms.maxY.value)} m (scene-relative)`,'Coverage · teal sourced, amber estimates, grey unresolved'][n];
    schedule();
  }
  function setProjection(v){projection=v;button(dialog,'plan').setAttribute('aria-pressed',String(v===1));button(dialog,'perspective').setAttribute('aria-pressed',String(v===0));schedule();}
  function reset(){stopTour();angle=-.73;tilt=.7;userMoved=false;distance=initialDistance();target.set(0,0,0);schedule();}
  function inspect(f){
    selection=f;if(f){focus.set(...f.focus);uniforms.hasFocus.value=1;}else{focus.set(0,0,0);uniforms.hasFocus.value=0;}
    const panel=by(dialog,'inspector');panel.replaceChildren(text('h2',f?.label||'Choose a building'));
    button(dialog,'focus').hidden=!f;
    if(!f){panel.append(text('p','Select a structure in the scene to see its available data.'));schedule();return;}
    const dl=document.createElement('dl'),fmt=(n,unit)=>Number.isFinite(n)?`${n.toFixed(1)} ${unit}`:'Unavailable';
    for(const [name,value] of [['Feature ID',f.id],['Footprint',f.clipped?`${fmt(f.area,'m²')} (clipped at area edge)`:fmt(f.area,'m²')],['Building height',fmt(f.height,'m')],['Base elevation (terrain sample)',fmt(f.elevation,'m AOD')],['Source',f.source],['Confidence',f.confidence],['Address',null],['Roof area / geometry',null],['Annual rainfall / harvest',null],['Harvesting suitability',null],['Flood risk',null],['Catchment',null]])dl.append(text('dt',name),text('dd',value??'Unavailable'));
    panel.append(dl);schedule();
  }
  function pick(e){
    const box=canvas.getBoundingClientRect();pointer.set((e.clientX-box.x)/box.width*2-1,1-(e.clientY-box.y)/box.height*2);
    const camera=stateCamera();camera.updateMatrixWorld();ray.setFromCamera(pointer,camera);
    const hit=ray.intersectObjects(buildingMeshes.filter(m=>m.visible),false)[0];
    const f=hit&&featureAt(hit.object.userData.ranges,hit.faceIndex);selectFeature(f,hit?.object);
  }
  function selectFeature(f,mesh){
    if(outline){scene.remove(outline);outline.geometry.dispose();outline.material.dispose();outline=null;}
    inspect(f);if(!f)return;
    const range=mesh.userData.ranges.find(r=>r.feature===f), g=mesh.geometry, src=g.attributes.position.array,points=[];
    for(let i=range.first*3;i<range.last*3;i++){const j=g.index.array[i]*3;points.push(src[j],src[j+1],src[j+2]);}
    const shape=new T.BufferGeometry();shape.setAttribute('position',new T.Float32BufferAttribute(points,3));
    outline=new T.LineSegments(new T.EdgesGeometry(shape,25),new T.LineBasicMaterial({color:0xffcb68,depthTest:false}));
    shape.dispose();outline.scale.y=heightScale;outline.renderOrder=5;scene.add(outline);schedule();
  }
  const pointers=new Map();
  function zoom(factor){userMoved=true;distance=clamp(distance*factor,14,world.size*3.5);schedule();}
  function pan(dx,dz){userMoved=true;const scale=distance/Math.max(1,canvas.clientHeight),a=projection?0:angle,bound=world.size*(tiles ? .49 : 1);
    target.x=clamp(target.x+(-dx*Math.cos(a)-dz*Math.sin(a))*scale,-bound,bound);
    target.z=clamp(target.z+(dx*Math.sin(a)-dz*Math.cos(a))*scale,-bound,bound);schedule();}
  canvas.onpointerdown=e=>{stopTour();userMoved=true;canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);if(pointers.size===1)pointerMoved=false;else pointerMoved=true;};
  canvas.onpointermove=e=>{
    const p=pointers.get(e.pointerId);if(!p)return;
    const dx=e.clientX-p[0],dy=e.clientY-p[1];if(Math.abs(dx)+Math.abs(dy)>1)pointerMoved=true;
    if(pointers.size>=2){const q=[...pointers].find(([k])=>k!==e.pointerId)[1],d0=Math.hypot(p[0]-q[0],p[1]-q[1]),d1=Math.hypot(e.clientX-q[0],e.clientY-q[1]);if(d1>5)zoom(d0/d1);pan(dx*.5,dy*.5);}
    else if(projection||e.shiftKey||e.buttons===2){pan(dx,dy);}
    else{angle-=dx*.006;tilt=clamp(tilt+dy*.006,.17,1.52);schedule();}
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
  };
  canvas.onpointerup=e=>{if(!pointerMoved&&pointers.size===1&&e.button===0)pick(e);pointers.delete(e.pointerId);};
  canvas.onpointercancel=e=>pointers.delete(e.pointerId);canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onwheel=e=>{e.preventDefault();stopTour();zoom(Math.exp(clamp(e.deltaY,-200,200)*.002));};
  canvas.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-'].includes(e.key))return;
    e.preventDefault();stopTour();if(e.key==='+'||e.key==='=')zoom(.88);else if(e.key==='-')zoom(1.13);
    else if(projection||e.shiftKey)pan(e.key==='ArrowLeft'?18:e.key==='ArrowRight'?-18:0,e.key==='ArrowUp'?18:e.key==='ArrowDown'?-18:0);
    else{angle+=e.key==='ArrowLeft'?.12:e.key==='ArrowRight'?-.12:0;tilt=clamp(tilt+(e.key==='ArrowUp'?.06:e.key==='ArrowDown'?-.06:0),.17,1.52);schedule();}
  };
  button(dialog,'plan').onclick=()=>{stopTour();setProjection(1);};button(dialog,'perspective').onclick=()=>{stopTour();setProjection(0);};
  button(dialog,'reset').onclick=reset;
  button(dialog,'browse').onclick=()=>{if(!features.length||!buildingMeshes[0]?.userData.enabled)return;stopTour();if(cursor<0){let best=Infinity;features.forEach(([f],i)=>{const d=(f.focus[0]-target.x)**2+(f.focus[2]-target.z)**2;if(d<best){best=d;cursor=i;}});}else cursor=(cursor+1)%features.length;const [f,m]=features[cursor];selectFeature(f,m);button(dialog,'focus').click();};
  button(dialog,'focus').onclick=()=>{stopTour();userMoved=true;if(selection){target.set(selection.focus[0],selection.focus[1]*heightScale,selection.focus[2]);distance=clamp(world.size*.22,40,160);schedule();}};
  button(dialog,'pulse').onclick=()=>{setMode(1);if(!media.matches)pulseAt=performance.now();schedule();};
  button(dialog,'tour').disabled=media.matches;button(dialog,'pulse').disabled=media.matches;
  const reduced=()=>{button(dialog,'tour').disabled=media.matches;button(dialog,'pulse').disabled=media.matches;if(media.matches){stopTour();pulseAt=0;uniforms.pulse.value=-1;schedule();}};
  media.addEventListener('change',reduced);
  button(dialog,'tour').onclick=()=>{
    if(media.matches)return;
    if(tour){if(tourPause){tourPause=0;tour.prev=performance.now();button(dialog,'tour').textContent='Pause tour';schedule();}else{tourPause=performance.now();button(dialog,'tour').textContent='Resume tour';}return;}
    const N=world.size,closest=features.find(([f,m])=>f===selection&&m.userData.enabled)||features.filter(([,m])=>m.userData.enabled).reduce((best,item)=>!best||Math.hypot(...item[0].focus)<Math.hypot(...best[0].focus)?item:best,null);setProjection(0);userMoved=true;setMode(0);tour={elapsed:0,prev:performance.now(),scanned:false,feature:closest?.[0],mesh:closest?.[1],path:new T.CatmullRomCurve3([
      new T.Vector3(angle,1.35,N*1.12),new T.Vector3(angle+.6,.86,N*.75),new T.Vector3(angle+1.36,.47,N*.57),new T.Vector3(angle+2.05,.60,N*.80)])};
    button(dialog,'tour').textContent='Pause tour';schedule();
  };
  button(dialog,'stop').onclick=stopTour;
  dialog.querySelector('select').onchange=e=>setMode(Number(e.target.value));
  dialog.querySelector('[data-contour]').onchange=e=>{uniforms.contours.value=Number(e.target.checked);schedule();};
  dialog.querySelector('[aria-label="Height exaggeration"]').oninput=e=>{
    heightScale=Number(e.target.value);for(const list of meshes.values())for(const m of list)m.scale.y=heightScale;
    if(outline)outline.scale.y=heightScale;schedule();
  };
  const contextLost=e=>{e.preventDefault();onFallback();};
  canvas.addEventListener('webglcontextlost',contextLost);
  function installBatches(result){
    const list=[];
    for(const b of result.batches){
      const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(b.position,3));g.setAttribute('shade',new T.BufferAttribute(b.shade,1,true));g.setAttribute('coverage',new T.BufferAttribute(b.coverage,1,true));
      g.setIndex(new T.BufferAttribute(b.index,1));g.computeBoundingSphere();g.computeBoundingBox();uniforms.maxY.value=Math.max(uniforms.maxY.value,g.boundingBox.max.y);
      if(!materials.has(b.kind)){const [,kind,tint]=TILE_LAYERS[b.kind];materials.set(b.kind,new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,uniforms:{...uniforms,tint:{value:new T.Color(...tint)},kind:{value:kind}},side:T.DoubleSide}));}
      const m=new T.Mesh(g,materials.get(b.kind));m.scale.y=heightScale;m.userData.ranges=b.ranges;m.userData.enabled=controls.get(b.kind)?.wanted??true;
      m.visible=m.userData.enabled;scene.add(m);list.push([b.kind,m]);
      if(b.far){
        const coarse=new T.BufferGeometry();for(const [key,attr] of Object.entries(g.attributes))coarse.setAttribute(key,attr);
        coarse.setIndex(new T.BufferAttribute(b.far,1));coarse.boundingSphere=g.boundingSphere;coarse.boundingBox=g.boundingBox;
        m.userData.detail={high:g,low:coarse,highRanges:b.ranges,lowRanges:b.farRanges,center:g.boundingSphere.center,limit:520**2,far:false};detailMeshes.push(m);
      }
      if(!meshes.has(b.kind))meshes.set(b.kind,[]);meshes.get(b.kind).push(m);
      if(b.kind==='building'){buildingMeshes.push(m);for(const r of b.ranges)features.push([r.feature,m]);}
    }
    setMode(uniforms.mode.value);refreshLayers();schedule();
    return ()=>{
      const removed=new Set(list.map(([,mesh])=>mesh));
      if(tour&&removed.has(tour.mesh))stopTour();
      for(const [kind,m] of list){scene.remove(m);disposeGeometries(m);const items=meshes.get(kind);items.splice(items.indexOf(m),1);}
      for(const items of [buildingMeshes,detailMeshes])for(let j=items.length-1;j>=0;j--)if(removed.has(items[j]))items.splice(j,1);
      for(let j=features.length-1;j>=0;j--)if(removed.has(features[j][1]))features.splice(j,1);
      if(selection&&!features.some(([f])=>f===selection))selectFeature(null);
      cursor=-1;refreshLayers();schedule();
    };
  }
  function disposeGeometries(mesh){
    if(mesh.userData.detail){mesh.userData.detail.low.dispose();mesh.userData.detail.high.dispose();}
    else mesh.geometry?.dispose();
  }
  function refreshLayers(){
    for(const [kind,[label]] of Object.entries(TILE_LAYERS)){
      if(!controls.has(kind)){
        const lab=text('label','');lab.className='dt-option';const input=document.createElement('input');input.type='checkbox';input.checked=true;
        const caption=document.createTextNode('');lab.append(input,caption);by(dialog,'layers').append(lab);const control={input,caption,wanted:true};controls.set(kind,control);
        input.onchange=()=>{control.wanted=input.checked;for(const m of meshes.get(kind)||[]){m.visible=input.checked;m.userData.enabled=input.checked;}
          if(kind==='building'&&!input.checked){stopTour();selectFeature(null);}refreshLayers();schedule();};
      }
      const {input,caption,wanted}=controls.get(kind);input.disabled=!(meshes.get(kind)?.length);input.checked=!input.disabled&&wanted;caption.textContent=` ${label}${input.disabled?' (unavailable)':''}`;
    }
    button(dialog,'browse').disabled=!features.length||!controls.get('building').input.checked;
  }
  function baseWorker(data,manifest){
    try{
      worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
      worker.onmessage=({data:message})=>{
        if(expired)return;
        if(message.message){status.textContent=message.message;return;}
        worker.terminate();worker=null;
        if(message.error){status.textContent='The scene could not be prepared. Return to the game.';return;}
        stats=message.result.stats;installBatches(message.result);
        if(!manifest){status.textContent=world.fromPack?`${stats.features} mapped regions · 1 m voxel outlines · EA terrain (where covered)${usingVectors?' · local vector service unavailable':''}`:`${stats.features} OSM outlines · flat terrain (LiDAR unavailable)`;return;}
        tiles=streamTiles({world,manifest,build:vectorGeom.build,install:(_,r)=>installBatches(r),changed:s=>{
          canvas.dataset.tilesLoaded=s.loaded;canvas.dataset.tilesPending=s.loading;canvas.dataset.cachedVectorTiles=s.cached;canvas.dataset.cachedVectorBytes=s.cachedBytes;
          status.textContent=`${features.length} source footprints · ${s.loaded}/${s.wanted} selected tiles${s.failed?' · tile load failed, reopen to retry':''} · local vectors`;
          schedule();
        }});
        schedule();
      };
      worker.onerror=()=>{status.textContent='The geometry worker could not start. Return to the game.';worker?.terminate();worker=null;};
      worker.postMessage(data);
    }catch{status.textContent='The geometry worker is unavailable. Return to the game.';}
  }
  setMode(0);fit();
  const baseData=fromWorld(world);
  if(canUseLocalVectors(location,world)){
    usingVectors=true;status.textContent='Checking the local vector snapshot…';
    getManifest(world,fetch,AbortSignal.any([previewOrigin.signal,AbortSignal.timeout(60000)])).then(manifest=>{
      if(expired)return;
      vectorGeom=tileWorker(world);
      // Preserve the existing terrain and water-cell layer. Only supported
      // building and road/path geometry is replaced by source vectors.
      baseWorker({...baseData,buildings:[],btop:null,bmat:null,lines:[]},manifest);
    }).catch(()=>{if(!expired)baseWorker(baseData,null);});
  }else baseWorker(baseData,null);
  return ()=>{
    expired=true;if(raf)cancelAnimationFrame(raf);previewOrigin.abort();tiles?.close();vectorGeom?.close();worker?.terminate();ro.disconnect();media.removeEventListener('change',reduced);
    scene.traverse(disposeGeometries);for(const material of materials.values())material.dispose();outline?.material.dispose();
    renderer.dispose();canvas.removeEventListener('webglcontextlost',contextLost);renderer.forceContextLoss();
  };
}
