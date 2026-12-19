import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canUseLocalVectors,getManifest,streamTiles,tileInput} from '../assets/game/digital-twin/vector-stream.js';
const rev='a'.repeat(64),world={addr:'TE1 1ST',size:256,fromPack:true,ground:new Int16Array(256*256),twin:{origin:{easting:500000,northing:200000},base:20}};
const manifest={contract:'wbc-vectors/1.0',revision:rev,postcode:'te11st',size:256,crs:'EPSG:27700',origin:world.twin.origin,axes:['metres east','metres south'],tile_size:128,
  tiles:[{tile:[0,0],bounds:[0,0,126,126]},{tile:[1,0],bounds:[130,0,250,127]},{tile:[1,1],bounds:[130,130,250,250]}]};
const polygon=[[[12,12],[23,12],[23,25],[12,25],[12,12]]];
const one={layer:'buildings',id:'way/123',type:'Polygon',coordinates:polygon,height_m:12,height_kind:'measurement-derived',height_source:'ea-lidar-dsm-dtm',footprint_clipped:true};
const ok=json=>({ok:true,json:async()=>json});
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('vector development source is confined to an explicit loopback flag and matching datum',async()=>{
  assert.equal(canUseLocalVectors(new URL('https://waterbutt.izdrail.com/v2?vectors=1'),world),false);
  assert.equal(canUseLocalVectors(new URL('http://localhost/v2'),world),false);
  assert.equal(canUseLocalVectors(new URL('http://localhost/v2?vectors=1'),world),true);
  const got=await getManifest(world,async(url,opts)=>{
    assert.equal(new URL(url,'http://localhost:3000').pathname,'/api/v2/terrain/game/vectors/v1');assert.equal(opts.cache,'no-store');assert.equal(opts.credentials,'omit');return ok(manifest);
  });assert.equal(got.revision,rev);
  await assert.rejects(getManifest(world,async()=>ok({...manifest,origin:{...manifest.origin,easting:2}})),/does not match/);
});

test('tile adapter preserves actual position, source, clipping and only accepted layer fields',()=>{
  const f=tileInput(world,{features:[one,{...one,id:'<bad>',height_source:'unsupported'},{layer:'roads',type:'MultiLineString',coordinates:[[[1,1],[2,2]],[[2,2],[3,3]]],width_m:8,name:'not forwarded'}]});
  assert.equal(f.terrain,false);assert.equal(f.buildings.length,1);assert.deepEqual(f.buildings[0].coordinates,polygon);
  assert.equal(f.buildings[0].heightLabel,'EA LiDAR DSM minus DTM');assert.equal(f.buildings[0].clipped,true);
  assert.equal(f.lines.length,2);assert.equal(f.lines[1].width,4);assert.equal(f.lines[0].name,undefined);
});

test('viewport requests are revision-pinned, bounded, cancelled and disposed',async()=>{
  const calls=[],attached=[],removed=[];
  const fetcher=(url,{signal})=>new Promise((resolve,reject)=>{
    const q=new URL(url,'http://localhost:3000').searchParams,tx=Number(q.get('tx')),tz=Number(q.get('tz'));
    assert.equal(q.get('revision'),rev);
    const call={tx,tz,signal,finish:()=>resolve(ok({contract:manifest.contract,revision:rev,tile:[tx,tz],features:[one]}))};
    calls.push(call);signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
  });
  const stream=streamTiles({world,manifest,fetcher,workers:1,capacity:2,build:async input=>input,install:(id,input)=>{
    assert.equal(input.buildings[0].id,'way/123');attached.push(id);return ()=>removed.push(id);
  },changed:()=>{}});
  stream.update([0,0,125,125],[10,10]);assert.deepEqual(calls.map(c=>[c.tx,c.tz]),[[0,0]]);
  stream.update([128,0,256,255],[200,20]);assert.equal(calls[0].signal.aborted,true);await tick();
  assert.deepEqual(calls.map(c=>[c.tx,c.tz]),[[0,0],[1,0]]);
  calls[1].finish();await tick();assert.equal(attached.length,1);assert.deepEqual(calls.map(c=>[c.tx,c.tz]),[[0,0],[1,0],[1,1]]);
  stream.close();await tick();assert.equal(calls[2].signal.aborted,true);assert.deepEqual(removed,attached);assert.equal(stream.state().loaded,0);
});

test('a revisited tile uses the bounded snapshot cache, not another network request',async()=>{
  let downloads=0,builds=0,removals=0;
  const stream=streamTiles({world,manifest,fetcher:async url=>{
    downloads++;const q=new URL(url,'http://localhost:3000').searchParams;
    return ok({contract:manifest.contract,revision:rev,tile:[Number(q.get('tx')),Number(q.get('tz'))],features:[one]});
  },build:async input=>{builds++;return input;},install:()=>()=>removals++,changed:()=>{}});
  const shift=async bound=>{stream.update(bound,[bound[0],bound[1]]);await tick();};
  await shift([0,0,125,125]);await shift([129,0,250,125]);await shift([0,0,125,125]);
  assert.equal(downloads,2);assert.equal(builds,3);assert.equal(removals,2);assert.equal(stream.state().cached,2);
  assert.ok(stream.state().cachedBytes<3*1024*1024);stream.close();assert.equal(stream.state().cached,0);
});
