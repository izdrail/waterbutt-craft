import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {buildScene, featureAt, fromWorld, heightOf, localPoint, terrainSampler} from '../assets/game/digital-twin/geometry.js';
const require=createRequire(import.meta.url),{Vector2,ShapeUtils}=require('../assets/game/vendor/three.min.js');
const tri=(outer,holes)=>ShapeUtils.triangulateShape(outer.map(p=>new Vector2(...p)),holes.map(r=>r.map(p=>new Vector2(...p))));
const ring=(x,z,w,h=w)=>[[x,z],[x+w,z],[x+w,z+h],[x,z+h],[x,z]];
const pack=(size=128)=>({fromPack:true,size,ground:new Int16Array(size*size),surface:new Uint8Array(size*size),btop:new Int16Array(size*size),bmat:new Uint8Array(size*size),voidmask:new Uint8Array(size*size),base:12});
const bmesh=r=>r.batches.filter(b=>b.kind==='building');

test('regional origins stay local and both inputs agree on east/south axes',()=>{
  assert.deepEqual(localPoint(405,360,800,true),[5,-40]);
  assert.deepEqual(localPoint(405,440,800,false),[5,-40]);
});
test('height priority, valid units, LiDAR reliability and honest fallback',()=>{
  assert.deepEqual(heightOf({height:12,lidarReliable:true,dsm:30,dtm:6,tags:{height:'10'}}),[12,'validated height']);
  assert.equal(heightOf({lidarReliable:true,dsm:24.5,dtm:11})[0],13.5);
  assert.equal(heightOf({lidarReliable:false,dsm:22,dtm:11,tags:{height:'20 ft'}})[0],6.096);
  assert.equal(heightOf({tags:{height:'3;6','building:levels':'2.5'}})[0],7.5);
  assert.equal(heightOf({tags:{height:'-15'}})[0],6);
  assert.equal(heightOf({lidarReliable:true,dsm:10,dtm:10})[0],6);
});
test('elevation sampler follows the terrain triangles, preserves zero and treats voids as unavailable',()=>{
  const w=pack(8);w.ground[4]=8;w.ground[4*8]=12;w.ground.fill(20,40);
  const s=terrainSampler(w);assert.equal(s(0,0),0);assert.equal(s(1,1),5);assert.equal(s(8,8),20);
  w.voidmask[0]=w.voidmask[4]=w.voidmask[4*8]=1;assert.equal(s(1,1),null);
});
test('extrudes real polygon topology, including courtyard and MultiPolygon; maps ray faces to one ID',()=>{
  const w=pack();w.buildings=[{type:'MultiPolygon',coordinates:[[ring(3,4,20),ring(10,10,5)],[ring(26,4,8)]],id:'way/42',height:11}];
  const res=buildScene(w,tri);const [b]=bmesh(res),range=b.ranges[0];assert.equal(range.feature.area,439);
  assert.equal(featureAt(b.ranges,range.first).id,'way/42');assert.equal(featureAt(b.ranges,range.last),null);
  let roofArea=0;
  for(let i=0;i<b.index.length;i+=3){const p=[0,1,2].map(j=>Array.from(b.position.subarray(b.index[i+j]*3,b.index[i+j]*3+3)));if(p.every(v=>v[1]===11))roofArea+=Math.abs((p[1][0]-p[0][0])*(p[2][2]-p[0][2])-(p[2][0]-p[0][0])*(p[1][2]-p[0][2]))/2;}
  assert.equal(roofArea,439);
});
test('raster regions keep the measured/estimated distinction where available, not fabricated feature IDs',()=>{
  const w=pack();w.btop[0]=w.btop[1]=9;w.bmat[0]=w.bmat[1]=8;w.btop[9]=12;w.bmat[9]=3;w.voidmask[0]=w.voidmask[1]=1;
  const [b]=bmesh(buildScene(w,tri));assert.equal(b.ranges.length,2);assert.equal(b.ranges[0].feature.area,2);
  assert.equal(b.ranges[0].feature.id,null);assert.equal(b.ranges[0].feature.elevation,null);
  assert.match(b.ranges[0].feature.source,/estimated/);assert.match(b.ranges[1].feature.source,/individual source unavailable/);
});
test('batches by district instead of each building, preserves visibility groups',()=>{
  const w=pack(256);w.buildings=Array.from({length:1500},(_,i)=>({type:'Polygon',coordinates:[ring(2+(i%45)*5,2+Math.floor(i/45)*5,3)],id:String(i)}));
  w.surface[0]=22;w.surface[2]=25;w.surface[3]=9;
  const r=buildScene(w,tri);assert.equal(r.stats.features,1500);assert.ok(bmesh(r).length<20);
  for(const kind of ['terrain','roads','paths','water'])assert.ok(r.batches.some(b=>b.kind===kind));
});
test('adapter uses the existing fallback vectors or decoded pack, not a network request',()=>{
  const w=pack();const points=ring(1,1,8),tags={building:'yes'};
  assert.equal(fromWorld({...w,fromPack:false,twin:{features:[{id:12,tags,points}]}}).buildings[0].id,'way/12');
  assert.equal(fromWorld({...w,fromPack:true,twin:{base:42,voidmask:w.voidmask}}).base,42);
  const modules=['preview','geometry','worker','shaders'].map(m=>readFileSync(new URL(`../assets/game/digital-twin/${m}.js`,import.meta.url),'utf8')).join('\n');
  assert.doesNotMatch(modules,/\bfetch\(/);
  assert.match(readFileSync(new URL('../assets/game/index.html',import.meta.url),'utf8'),/\['localhost','127\.0\.0\.1','\[::1\]'\].*get\('twin'\)==='2'/);
});

test('overview uses the same roof positions and feature identity with fewer triangles',()=>{
  const w=pack(256);w.lod=true;w.buildings=[{type:'Polygon',coordinates:[ring(32,32,12),ring(35,35,3)],id:'way/44',height:9}];
  w.lines=[{kind:'roads',width:1.2,points:[[20,20],[57,20]]}];
  const r=buildScene(w,tri),building=bmesh(r)[0],road=r.batches.find(b=>b.kind==='roads');
  assert.ok(building.far.length<building.index.length);assert.ok(road.far.length<road.index.length);
  assert.equal(r.stats.features,1);assert.equal(r.stats.roadSegments,1);
  assert.equal(featureAt(building.ranges,0),featureAt(building.farRanges,0));
  for(const i of building.far)assert.equal(building.position[i*3+1],9);
  assert.ok(r.stats.overviewTriangles<r.stats.triangles);
});

test('tile plan respects intersecting actual bounds and evicts stale revisions',async()=>{
  const {planTiles}=await import('../assets/game/digital-twin/tile-plan.js');
  const manifest={contract:'wbc-vectors/1.0',revision:'new',tiles:[
    {tile:[0,0],bounds:[0,0,20,20]},{tile:[3,0],bounds:[8,8,440,16]},{tile:[1,0],bounds:[10,5,95,30]},{tile:[2,0],bounds:[150,4,170,35]},
  ]};
  const first=planTiles(manifest,[0,0,32,32],[7,7],new Set(['old:0-0','new:0-0']),1);
  assert.deepEqual(first.keep,['new:0-0','new:3-0','new:1-0']);assert.deepEqual(first.evict,['old:0-0']);
  assert.deepEqual(first.fetch.map(f=>f.key),['new:3-0']);
});
