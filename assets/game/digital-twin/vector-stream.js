import {planTiles} from './tile-plan.js';

const ENDPOINT='/api/v2/terrain/game/vectors/v1';
const normalize=s=>String(s||'').toUpperCase().replace(/\s/g,'');
const REVISION=/^[a-f0-9]{64}$/;
const SOURCE={'ea-lidar-dsm-dtm':'EA LiDAR DSM minus DTM','osm-height':'OSM height tag',
  'osm-levels-estimate':'estimated from OSM building levels','default-estimate':'estimated default height'};
const defer=(fn)=>queueMicrotask(fn);

export function canUseLocalVectors(location,world){
  return ['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&new URLSearchParams(location.search).get('vectors')==='1'&&
    world.fromPack&&Number.isFinite(world.twin?.origin?.easting)&&Number.isFinite(world.twin?.origin?.northing);
}
function requestURL(world,extra={}){
  const params=new URLSearchParams({postcode:world.addr,size:String(world.size),...extra});
  return `${ENDPOINT}?${params}`;
}
async function getJSON(fetcher,url,signal){
  const res=await fetcher(url,{signal,cache:'no-store',credentials:'omit'});
  if(!res.ok)throw new Error(res.status===409?'Vector snapshot expired':'Vector data unavailable');
  const size=Number(res.headers?.get('content-length')||0);if(size>3*1024*1024)throw new Error('Unexpected vector payload size');
  const json=await res.json();
  const bytes=size>0?size:new TextEncoder().encode(JSON.stringify(json)).length;
  if(bytes>3*1024*1024)throw new Error('Unexpected vector payload size');
  return {json,bytes};
}
export async function getManifest(world,fetcher=fetch,signal){
  const {json:m}=await getJSON(fetcher,requestURL(world),signal),o=world.twin.origin;
  if(m?.contract!=='wbc-vectors/1.0'||!REVISION.test(m.revision)||m.crs!=='EPSG:27700'||m.size!==world.size||
     m.origin?.easting!==o.easting||m.origin?.northing!==o.northing||normalize(m.postcode)!==normalize(world.addr)||
     m.tile_size!==128||m.axes?.[0]!=='metres east'||m.axes?.[1]!=='metres south'||!Array.isArray(m.tiles)||m.tiles.length>49)
    throw new Error('Vector snapshot does not match the loaded terrain');
  return m;
}
async function getTile(world,tile,fetcher,signal){
  const {json:f,bytes}=await getJSON(fetcher,requestURL(world,{tx:tile.tx,tz:tile.tz,revision:tile.revision}),AbortSignal.any([signal,AbortSignal.timeout(15000)]));
  if(f?.contract!=='wbc-vectors/1.0'||f.revision!==tile.revision||f.tile?.[0]!==tile.tx||f.tile?.[1]!==tile.tz||
     !Array.isArray(f.features)||f.features.length>12000)throw new Error('Unexpected vector tile');
  return {data:f,bytes};
}
export function tileInput(world,tile){
  const buildings=[],lines=[];
  for(const f of tile.features){
    if(f?.layer==='buildings'&&['Polygon','MultiPolygon'].includes(f.type)&&Object.hasOwn(SOURCE,f.height_source)&&
      Array.isArray(f.coordinates)&&Number.isFinite(f.height_m)&&f.height_m>0&&f.height_m<=200){
      buildings.push({id:/^(way|relation)\/\d+$/.test(f.id)?f.id:null,type:f.type,coordinates:f.coordinates,height:f.height_m,
        heightLabel:SOURCE[f.height_source],heightKind:f.height_kind,clipped:f.footprint_clipped===true});
    }
    if(['roads','paths'].includes(f?.layer)&&['LineString','MultiLineString'].includes(f.type)&&Array.isArray(f.coordinates)){
      const points=f.type==='MultiLineString'?f.coordinates:[f.coordinates];
      const width=Number.isFinite(f.width_m)?Math.max(.1,Math.min(40,f.width_m*.5)):2;
      for(const path of points)if(Array.isArray(path))lines.push({kind:f.layer,width,points:path});
    }
  }
  return {size:world.size,fromPack:true,ground:world.ground,base:world.twin.base,voidmask:world.twin.voidmask,
    terrain:false,buildings,lines,lod:true};
}
export function streamTiles({world,manifest,build,install,changed,fetcher=fetch,capacity=12,workers=3}){
  const loaded=new Map(),jobs=new Map(),failures=new Map(),recent=new Map();
  const RAW_CACHE_BYTES=3*1024*1024,RAW_CACHE_TILES=36;
  let demand=new Map(),disposed=false,rawBytes=0;
  const touch=(key)=>{const hit=recent.get(key);if(hit){recent.delete(key);recent.set(key,hit);}return hit;};
  function remember(key,body){
    if(body.bytes>RAW_CACHE_BYTES)return;
    if(recent.has(key)){rawBytes-=recent.get(key).bytes;recent.delete(key);}
    while(recent.size>=RAW_CACHE_TILES||rawBytes+body.bytes>RAW_CACHE_BYTES){const oldest=recent.keys().next().value;rawBytes-=recent.get(oldest).bytes;recent.delete(oldest);}
    recent.set(key,body);rawBytes+=body.bytes;
  }
  const state=()=>({loaded:loaded.size,loading:jobs.size,cached:recent.size,cachedBytes:rawBytes,failed:[...failures.keys()].filter(key=>demand.has(key)).length,wanted:demand.size});
  const publish=()=>changed(state());
  function fill(){
    if(disposed)return;
    for(const [key,tile] of demand){
      if(jobs.size>=workers)break;
      if(loaded.has(key)||jobs.has(key)||failures.has(key))continue;
      const ctrl=new AbortController();jobs.set(key,ctrl);
      const run=async()=>{
        try{
          let body=touch(key);
          if(!body){body=await getTile(world,tile,fetcher,ctrl.signal);if(!disposed&&!ctrl.signal.aborted)remember(key,body);}
          if(ctrl.signal.aborted||!demand.has(key))return;
          const geometry=await build(tileInput(world,body.data),ctrl.signal);
          if(!disposed&&!ctrl.signal.aborted&&demand.has(key))loaded.set(key,install(key,geometry));
        }catch(e){if(!disposed&&!ctrl.signal.aborted)failures.set(key,e);}
        finally{if(jobs.get(key)===ctrl)jobs.delete(key);if(!disposed){publish();defer(fill);}}
      };
      void run();
    }
    publish();
  }
  function update(viewport,anchor){
    const entries=planTiles(manifest,viewport,anchor,new Set(),capacity).fetch;
    demand=new Map(entries.map(t=>[t.key,t]));
    for(const [key,ctrl] of jobs)if(!demand.has(key))ctrl.abort();
    for(const [key,remove] of loaded)if(!demand.has(key)){remove();loaded.delete(key);}
    for(const key of failures.keys())if(!demand.has(key))failures.delete(key);
    fill();
  }
  function close(){
    disposed=true;for(const c of jobs.values())c.abort();jobs.clear();
    for(const remove of loaded.values())remove();loaded.clear();demand.clear();failures.clear();recent.clear();rawBytes=0;
  }
  return {update,close,state};
}
