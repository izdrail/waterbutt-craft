// Geometry worker data contract: metres relative to the loaded area's centre;
// positive X east, positive Z south. Materials and cameras live in the view.
const TERRAIN_STEP=4;
const finite=Number.isFinite;
export function heightOf(props={}){
  const positive=v=>typeof v==='number'&&finite(v)&&v>0&&v<=500;
  if(positive(props.height))return [props.height,props.heightLabel||'validated height'];
  if(props.lidarReliable&&finite(props.dsm)&&finite(props.dtm)&&positive(props.dsm-props.dtm))
    return [props.dsm-props.dtm,'EA LiDAR DSM minus DTM'];
  const m=/^(\d+(?:\.\d+)?)\s*(m|ft|'|feet)?$/i.exec(String(props.tags?.height??'').trim());
  if(m){const v=Number(m[1])*(m[2]&&m[2].toLowerCase()!=='m'?0.3048:1);if(positive(v))return [v,'OSM height tag'];}
  const raw=String(props.tags?.['building:levels']??'').trim();
  if(/^\d+(?:\.\d+)?$/.test(raw)&&positive(Number(raw)*3))return [Number(raw)*3,'estimated from OSM building levels'];
  return [6,'estimated default height'];
}
export function localPoint(x,z,size,fromPack){return [x-size/2,(z-size/2)*(fromPack?1:-1)];}
export function terrainSampler(w){
  // Sample the same triangulated surface used by terrain mesh so overlays drape.
  const N=w.size,S=TERRAIN_STEP;
  const edge=(v)=>Math.max(0,Math.min(N,v));
  const cell=(x,z)=>{
    const ix=Math.min(N-1,Math.floor(edge(x))),iz=Math.min(N-1,Math.floor(edge(z))),i=iz*N+ix;
    return w.voidmask?.[i]?null:(w.ground[i]??null);
  };
  return (x,z)=>{
    x=edge(x);z=edge(z);
    const x0=Math.min(N-1,Math.floor(x/S)*S),z0=Math.min(N-1,Math.floor(z/S)*S);
    // At the east/south outer corner take the last mesh cell, not a new cell.
    const ax=x===N&&N%S===0?N-S:x0,az=z===N&&N%S===0?N-S:z0;
    const bx=Math.min(N,ax+S),bz=Math.min(N,az+S),u=(x-ax)/(bx-ax),v=(z-az)/(bz-az);
    const coords=u+v<=1?[[ax,az,1-u-v],[bx,az,u],[ax,bz,v]]:[[bx,bz,u+v-1],[ax,bz,1-u],[bx,az,1-v]];
    let h=0,weight=0;
    for(const [i,j,k] of coords){const y=cell(i,j);if(finite(y)){h+=y*k;weight+=k;}}
    return weight>1e-7?h/weight:null;
  };
}
class Batch {
  constructor(kind){this.kind=kind;this.position=[];this.shade=[];this.coverage=[];this.indices=[];this.ranges=[];this.far=[];this.farRanges=[];}
  point(x,y,z,s,c){const n=this.position.length/3;this.position.push(x,y,z);this.shade.push(s);this.coverage.push(c);return n;}
  quad(a,b,c,d){this.indices.push(a,b,c,a,c,d);}
  floor(a,b,c,d){this.indices.push(a,c,b,b,c,d);}
  addRange(first,feature){if(first<this.indices.length/3)this.ranges.push({first,last:this.indices.length/3,feature});}
  pack(){const Index=this.position.length/3<=65536?Uint16Array:Uint32Array;return {kind:this.kind,position:new Float32Array(this.position),shade:new Uint8Array(this.shade),coverage:new Uint8Array(this.coverage),index:new Index(this.indices),ranges:this.ranges,far:this.far.length?new Index(this.far):null,farRanges:this.farRanges};}
}
const validPoint=p=>Array.isArray(p)&&finite(p[0])&&finite(p[1]);
function ringOf(input){
  const r=[];
  for(const v of input||[]){if(!validPoint(v))return [];if(!r.length||v[0]!==r.at(-1)[0]||v[1]!==r.at(-1)[1])r.push(v);}
  if(r.length>1&&r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1])r.pop();
  return r.length>=3?r:[];
}
const area=r=>Math.abs(r.reduce((s,p,i)=>{const q=r[(i+1)%r.length];return s+p[0]*q[1]-q[0]*p[1];},0))/2;
export function featureAt(ranges,face){
  let l=0,r=ranges.length-1;
  while(l<=r){const m=(l+r)>>1,e=ranges[m];if(face<e.first)r=m-1;else if(face>=e.last)l=m+1;else return e.feature;}
  return null;
}
function rasterBuildings(w,add,p,sample){
  const N=w.size,visited=new Uint8Array(N*N),queue=new Int32Array(N*N);
  for(let i=0;i<N*N;i++){
    if(visited[i]||!w.btop[i])continue;
    const roof=w.btop[i],material=w.bmat[i],same=j=>w.btop[j]===roof&&w.bmat[j]===material;
    let tail=1;queue[0]=i;visited[i]=1;
    const source=material===8?'estimated height in Worldpack':'Worldpack: LiDAR or OSM tag (individual source unavailable)';
    const b=add('building',i%N,(i/N)|0),first=b.indices.length/3;
    let min=Infinity,xs=0,zs=0;
    const ink=material===8?2:0;
    for(let k=0;k<tail;k++){
      const j=queue[k],x=j%N,z=(j/N)|0;
      xs+=x+.5;zs+=z+.5;
      if(!w.voidmask?.[j])min=Math.min(min,w.ground[j]);
      const roofPoint=(a,d)=>b.point(...pos(p,a,d,roof),235,ink);
      if(x===0||!same(j-1)){
        let end=x+1;while(end<N&&same(z*N+end))end++;
        b.floor(roofPoint(x,z),roofPoint(end,z),roofPoint(x,z+1),roofPoint(end,z+1));
      }
      const side=(nx,nz,x0,z0,x1,z1,shade)=>{
        if(nx>=0&&nz>=0&&nx<N&&nz<N){const jj=nz*N+nx;if(same(jj)){if(!visited[jj]){visited[jj]=1;queue[tail++]=jj;}return;}}
        wall(b,p,roof,x0,z0,x1,z1,sample,shade,ink);
      };
      side(x-1,z,x,z,x,z+1,129);side(x+1,z,x+1,z+1,x+1,z,192);
      side(x,z-1,x+1,z,x,z,167);side(x,z+1,x,z+1,x+1,z+1,150);
    }
    const [x,z]=p(xs/tail,zs/tail);
    b.addRange(first,{id:null,label:'Mapped structure (voxel outline)',area:tail,height:finite(min)?roof-min:null,
      elevation:finite(min)&&finite(w.base)?min+w.base:null,source,confidence:material===8?'Estimated':'Individual confidence unavailable',focus:[x,roof,z]});
  }
}
function pos(p,x,z,y){const [a,d]=p(x,z);return [a,y,d];}
function wall(b,p,top,x0,z0,x1,z1,sample,shade,cover){
  const point=(x,z,y)=>b.point(...pos(p,x,z,y),shade,cover);
  const y0=Math.min(top-.1,sample(x0,z0)??0),y1=Math.min(top-.1,sample(x1,z1)??0);
  b.quad(point(x0,z0,y0),point(x1,z1,y1),point(x1,z1,top),point(x0,z0,top));
}
function vectorBuildings(w,add,p,sample,triangulate){
  for(const f of w.buildings||[]){
    const polygons=(f.type==='MultiPolygon'?f.coordinates:[f.coordinates]).filter(Array.isArray)
      .map(rings=>rings.map(ringOf)).filter(r=>r[0]?.length)
      .map(r=>[r[0],...r.slice(1).filter(h=>h.length)]);
    if(!polygons.length)continue;
    let a=0,base=null,ax=0,az=0,count=0;
    const anchors=polygons.flatMap(r=>r[0]);
    for(const pt of anchors){const h=sample(...pt);if(finite(h))base=base===null?h:Math.min(base,h);ax+=pt[0];az+=pt[1];count++;}
    const [height,source]=heightOf(f),top=(base??0)+height,cover=(f.heightKind==='estimated'||source.startsWith('estimated'))?2:1;
    const b=add('building',ax/count,az/count),first=b.indices.length/3,farFirst=b.far.length/3;
    for(const rings of polygons){
      const outer=rings[0],holes=rings.slice(1),flat=rings.flat();
      const faces=triangulate(outer,holes);
      if(!faces.length)continue;
      a+=area(outer)-holes.reduce((t,h)=>t+area(h),0);
      const ids=flat.map(([x,z])=>b.point(...pos(p,x,z,top),235,cover));
      for(const [i,j,k] of faces){b.indices.push(ids[i],ids[j],ids[k]);if(w.lod)b.far.push(ids[i],ids[j],ids[k]);}
      for(const ring of rings)for(let i=0;i<ring.length;i++)wall(b,p,top,...ring[i],...ring[(i+1)%ring.length],sample,152,cover);
    }
    const [x,z]=p(ax/count,az/count);
    const feature={id:f.id??null,label:f.id?'OpenStreetMap building':'Mapped building',area:a,height,clipped:!!f.clipped,
      elevation:finite(base)&&finite(w.base)?base+w.base:null,source,confidence:f.heightKind==='measurement-derived'?'Measurement-derived; survey confidence unavailable':cover===2?'Estimated':'Reported; survey confidence unavailable',focus:[x,top,z]};
    b.addRange(first,feature);if(w.lod&&farFirst<b.far.length/3)b.farRanges.push({first:farFirst,last:b.far.length/3,feature});
  }
}
function vectorLines(lines,add,p,sample,lod,substep=3){
  let segments=0;
  for(const {kind,width,points} of lines){
    for(let i=1;i<points.length;i++){
      const a=points[i-1],d=points[i];if(!validPoint(a)||!validPoint(d))continue;
      const dx=d[0]-a[0],dz=d[1]-a[1],dist=Math.hypot(dx,dz);if(dist<.01)continue;
      const nx=-dz/dist*width,nz=dx/dist*width,parts=Math.ceil(dist/substep);
      let old=null,corners=null;
      const flush=()=>{if(lod&&corners)old.far.push(corners[0],corners[2],corners[1],corners[1],corners[2],corners[3]);};
      for(let j=0;j<parts;j++){
        const lo=j/parts,hi=(j+1)/parts,x0=a[0]+dx*lo,z0=a[1]+dz*lo,x1=a[0]+dx*hi,z1=a[1]+dz*hi;
        const b=add(kind,(x0+x1)/2,(z0+z1)/2);
        const v=(x,z)=>b.point(...pos(p,x,z,(sample(x,z)??0)+(substep<3?.36:.24)),222,1);
        const cornersNow=[v(x0+nx,z0+nz),v(x0-nx,z0-nz),v(x1+nx,z1+nz),v(x1-nx,z1-nz)];
        b.floor(...cornersNow);
        if(lod){if(b!==old){flush();old=b;corners=cornersNow;}else{corners[2]=cornersNow[2];corners[3]=cornersNow[3];}}
      }
      flush();segments++;
    }
  }
  return segments;
}
export function buildScene(w,triangulate,progress=()=>{}){
  const keys=new Map(),N=w.size,S=TERRAIN_STEP,DISTRICT=N>=512?128:64,p=(x,z)=>localPoint(x,z,N,w.fromPack);
  const add=(kind,x,z)=>{
    const k=`${kind}/${Math.floor(x/DISTRICT)}/${Math.floor(z/DISTRICT)}`;
    if(!keys.has(k))keys.set(k,new Batch(kind));return keys.get(k);
  };
  const sample=terrainSampler(w);
  if(w.terrain!==false&&w.ground.length){
    for(let z=0;z<N;z+=S)for(let x=0;x<N;x+=S){
      const x1=Math.min(x+S,N),z1=Math.min(z+S,N),b=add('terrain',x,z);
      const v=(a,d)=>{const h=sample(a,d);return b.point(...pos(p,a,d,h??0),215,w.fromPack&&h!==null?1:0);};
      b.floor(v(x,z),v(x1,z),v(x,z1),v(x1,z1));
    }
  }
  progress('Terrain prepared');
  if(w.buildings)vectorBuildings(w,add,p,sample,triangulate);
  else if(w.btop?.length)rasterBuildings(w,add,p,sample);
  progress('Buildings batched');
  const roadSegments=w.lines?vectorLines(w.lines,add,p,sample,w.lod&&!w.preciseRoads,w.preciseRoads?1.5:3):null;
  const layer=(v)=>v===22?'water':v===25?'roads':(w.fromPack&&v===9)||(!w.fromPack&&v===2)?'paths':null;
  // Lay the source mask onto terrain in batches; preserve 1 m feature boundaries.
  if(w.surface)for(let z=0;z<N;z++)for(let x=0;x<N;x++){
    const k=layer(w.surface[z*N+x]);if(!k||(w.lines&&k!=='water'))continue;
    const b=add(k,x,z),end=Math.min(N,(Math.floor(x/S)+1)*S);let x1=x+1;
    while(x1<end&&layer(w.surface[z*N+x1])===k)x1++;
    // Keep the drape accurate where the underlying terrain triangle changes.
    const v=(a,d)=>b.point(...pos(p,a,d,(sample(a,d)??0)+.23),222,1);
    const diagonal=end-(z%S),cuts=[x,...[diagonal-1,diagonal].filter(i=>i>x&&i<x1),x1];
    for(let j=1;j<cuts.length;j++){
      const a=cuts[j-1],d=cuts[j];b.floor(v(a,z),v(d,z),v(a,z+1),v(d,z+1));
    }
    x=x1-1;
  }
  const result=[...keys.values()].filter(b=>b.indices.length).map(b=>b.pack());
  return {batches:result,stats:{features:result.reduce((a,b)=>a+b.ranges.length,0),batches:result.length,roadSegments,
    triangles:result.reduce((a,b)=>a+b.index.length/3,0),overviewTriangles:result.reduce((a,b)=>a+(b.far||b.index).length/3,0),bytes:result.reduce((a,b)=>a+b.position.byteLength+b.index.byteLength+b.shade.byteLength+b.coverage.byteLength+(b.far?.byteLength||0),0)}};
}
export function fromWorld(w){
  const metadata=w.twin||{};
  const vector=w.fromPack?null:(metadata.features||[]).filter(f=>f.tags?.building).map(f=>({
    id:f.id!=null?`way/${f.id}`:null,tags:f.tags,type:'Polygon',coordinates:[f.points]}));
  return {size:w.size,fromPack:!!w.fromPack,ground:w.ground,surface:w.surface,btop:w.btop,bmat:w.bmat,
    base:metadata.base,voidmask:metadata.voidmask,buildings:vector,lod:w.enableLOD===true,lines:w.fromPack?null:(metadata.features||[]).filter(f=>f.tags?.highway).map(f=>({kind:['footway','cycleway','path','steps','track','pedestrian'].includes(f.tags.highway)?'paths':'roads',width:f.width||2,points:f.points}))};
}
