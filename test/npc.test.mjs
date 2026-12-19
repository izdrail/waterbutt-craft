import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createContext,runInContext} from 'node:vm';

const asset=name=>readFileSync(new URL(`../assets/game/${name}`,import.meta.url),'utf8');
const context=createContext({});
runInContext(`${asset('npc-models.js')}\n${asset('npc.js')}`,context);
const {createResidents,tick}=runInContext('WbcNpc',context);
const walk=()=>true;
function go(n,seconds,rain,tank,walkable=walk){
  let action;
  for(let i=0;i<seconds*40;i++) action=tick(n,.025,rain,tank,walkable);
  return action;
}

test('separate trained networks choose different actions under the same conditions',()=>{
  const residents=Array.from(createResidents());
  assert.equal(new Set(residents.map(n=>n.brain)).size,3);
  residents.forEach(n=>n.fatigue=.25);
  assert.deepEqual(residents.map(n=>go(n,.05,1/3,.15)),['Checking runoff','Checking runoff','Seeking shelter']);
  assert.notDeepEqual(residents[0].brain.scores([1/3,.15,.25]),residents[1].brain.scores([1/3,.15,.25]));
});

test('rain, water-butt level and fatigue each affect neural output',()=>{
  const [nia,iris]=createResidents();
  assert.equal(go(nia,.05,0,0),'Patrolling');
  assert.equal(go(nia,.25,1/3,0),'Checking runoff');
  assert.equal(go(iris,.05,0,.8),'Checking runoff');
  iris.fatigue=.98;
  assert.equal(go(iris,.25,0,.8),'Resting');
  assert.equal(go(iris,.25,1,.8),'Seeking shelter');
});

test('normal decision -> actual arrival at shelter -> dry patrol again',()=>{
  for(const n of createResidents()){
    assert.equal(go(n,.25,0,0),'Patrolling');
    const dryZ=n.z;
    assert.equal(go(n,4,1,.6),'Under shelter');
    assert.notEqual(n.z,dryZ);
    assert.ok(Math.abs(n.z+3.2)<.001);
    assert.equal(go(n,1,0,0),'Patrolling');
    assert.ok(n.z< -3.5);
  }
});

test('blocked ground pauses movement without changing the voxel world',()=>{
  const [n]=createResidents();
  n.z=-6.35;
  assert.equal(go(n,3,1,.6,(_x,z)=>z< -6),'Path blocked');
  assert.ok(n.z< -6 && n.z> -6.1);
  assert.ok(n.visible);
  assert.equal(go(n,.05,1,.6,()=>false),'Path blocked');
  assert.equal(n.visible,false);
  assert.equal(go(n,4,1,.6),'Under shelter');
});

test('rest recovers energy and makes room for another decision, but storms override rest',()=>{
  const [n]=createResidents();
  n.z=-7.45; n.fatigue=.98;
  assert.equal(go(n,1,0,0),'Resting');
  assert.ok(n.fatigue<.78 && n.fatigue>.65);
  assert.equal(go(n,.25,1,0),'Seeking shelter');
  const [other]=createResidents();
  other.z=-7.45; other.fatigue=.98;
  assert.equal(go(other,4,0,0),'Patrolling');
  assert.ok(other.fatigue<.4);
});

test('the demo scripts load in order, are precached, and ship with the Android WebView',()=>{
  const html=asset('index.html'), sw=asset('sw.js');
  for(const name of ['npc-models.js','npc.js?v=12']){
    assert.match(html,new RegExp(`src="\\./${name.replace(/[.?]/g,'\\$&')}"`));
    assert.ok(sw.includes(`'./${name}'`));
  }
  assert.ok(html.indexOf('./npc-models.js')<html.indexOf('./npc.js'));
  assert.match(readFileSync(new URL('../pubspec.yaml',import.meta.url),'utf8'),/ - assets\/game\//);
});
