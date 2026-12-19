import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createContext,runInContext} from 'node:vm';

const source=readFileSync(new URL('../assets/game/npc.js',import.meta.url),'utf8');
const {createCrew,placeCrew,tickWorker,crewSimulation}=runInContext(source+'\nWbcNpc',createContext({}));
function rng(seed){return ()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;}
const walk=()=>true;
const setup=()=>{
  const random=rng(13), crew=createCrew(random);
  placeCrew(crew,walk,()=>true,random);
  return crew;
};
const simulate=(npc,seconds,context,rain=0)=>{
  const statuses=new Set();
  for(let i=0;i<seconds*20;i++)statuses.add(tickWorker(npc,.05,rain,context));
  return statuses;
};

test('five workers have independent neural weights and react to urgency, fatigue, rain and elapsed time',()=>{
  const workers=Array.from(createCrew(rng(1)));
  assert.equal(new Set(workers.map(n=>n.brain)).size,5);
  assert.equal(new Set(workers.map(n=>JSON.stringify(n.brain.scores([.37,.25,.8,.21])))).size,5);
  for(const {brain} of workers){
    const base=Array.from(brain.scores([.2,.2,.2,.2]));
    for(let i=0;i<4;i++){
      const input=[.2,.2,.2,.2];input[i]=1;
      assert.notDeepEqual(Array.from(brain.scores(input)),base);
    }
    const index=input=>{const s=brain.scores(input);return s.indexOf(Math.max(...s));};
    assert.equal(index([.85,.2,0,.8]),0);
    assert.equal(index([.1,.9,0,.2]),1);
    assert.equal(index([.1,.2,1,.2]),2);
  }
});

test('spawn varies by seed but is repeatable, clear, unique and on the correct worksite',()=>{
  const walkable=(x,z)=>!(Math.round(x)===35&&Math.round(z)<-7)&&!(x>48&&z<-9);
  const scatter=seed=>{
    const random=rng(seed), crew=createCrew(random);
    placeCrew(crew,walkable,()=>false,random);
    assert.ok(crew.every(n=>!n.ready));
    placeCrew(crew,walkable,()=>true,random);
    const points=Array.from(crew,n=>{
      assert.ok(n.ready&&walkable(n.x,n.z));
      const [x0,x1,z0,z1]=n.site.bounds,[sx,sz]=n.job.station;
      assert.ok(n.x>=x0&&n.x<=x1&&n.z>=z0&&n.z<=z1);
      assert.ok(Math.abs(n.x-sx)+Math.abs(n.z-sz)>=2);
      assert.ok(n.site.jobs.includes(n.job));
      return `${n.x},${n.z}`;
    });
    assert.equal(new Set(points).size,5);
    return points;
  };
  assert.deepEqual(scatter(175),scatter(175));
  const rolls=Array.from({length:25},(_,i)=>scatter(i+41));
  for(let i=0;i<5;i++)assert.ok(new Set(rolls.map(r=>r[i])).size>=7);
});

test('workers walk to the correct stations, use tools, finish real jobs and take breaks',()=>{
  for(const npc of setup()){
    const calls=[];
    const states=simulate(npc,25,{walkable:walk,present:()=>true,urgency:()=>.41,perform:j=>{
      assert.equal(npc.x,j.station[0]);assert.equal(npc.z,j.station[1]);
      calls.push(j.id);return 'work done';
    }});
    assert.ok(states.has('Heading to station')&&states.has(npc.job.task)&&states.has('On break'));
    assert.ok(calls.length>=1 && calls.length<=3);
    assert.ok(calls.every(id=>id===npc.job.id));assert.equal(npc.outcome,'work done');
  }
});

test('work pauses, cannot be done remotely or when a station is removed, and recovers after voxel edits',()=>{
  const [npc]=setup();
  let work=0, wall=true, station=true;
  const ctx={walkable:(x,z)=>!wall||!(Math.round(z)===-7),present:()=>station,urgency:()=>.8,perform:()=>++work+''};
  npc.x=34;npc.z=-10;
  let states=simulate(npc,5,ctx);
  assert.ok(states.has('Path blocked'));assert.equal(work,0);assert.ok(npc.z<-7);
  wall=false; station=false;
  states=simulate(npc,8,ctx);assert.ok(states.has('Station unavailable'));assert.equal(work,0);
  station=true;
  states=simulate(npc,8,{...ctx,paused:true});assert.deepEqual([...states],['On hold']);assert.equal(work,0);
  states=simulate(npc,15,ctx);assert.ok(states.has(npc.job.task));assert.ok(work>0);
});

test('maintenance reduces small amounts only, preserves other settings and records live readings',()=>{
  const plant={scr:.4,slu:.7,sl:12,aer:2,chl:2,gate:true}, house={gc:.06,level:.45};
  let dirty=0, passes=false;
  const sim=crewSimulation(plant,house,()=>12,()=>({ok:passes}),()=>dirty++);
  const [screen,sludge,sample,gutter,gauge]=setup().map(n=>n.job);
  assert.equal(sim.perform(screen),'Screen cleared a little');assert.ok(Math.abs(plant.scr-.27)<.001);
  assert.equal(sim.perform(sludge),'Sludge moved to digester');assert.ok(Math.abs(plant.slu-.62)<.001);assert.equal(plant.sl,20);
  assert.equal(sim.perform(gutter),'Some gutter leaves removed');assert.equal(house.gc,0);
  assert.equal(sim.perform(gutter),'Gutter already clear');assert.equal(dirty,3);
  assert.equal(sim.perform(sample),'Effluent: fail');passes=true;assert.equal(sim.perform(sample),'Effluent: pass');
  assert.equal(sim.perform(gauge),'12 mm/h · tank 45%');assert.equal(dirty,3);
  assert.deepEqual([plant.aer,plant.chl,plant.gate,house.level],[2,2,true,.45]);
});

test('roster distinguishes a distant unloaded worksite from a loaded site with no valid path',()=>{
  const crew=createCrew(rng(12));
  const context={walkable:()=>false,present:()=>true,urgency:()=>0,perform:()=>''};
  placeCrew(crew,context.walkable,()=>false);
  assert.deepEqual(Array.from(crew,n=>tickWorker(n,.05,0,context)),['At the treatment works','At the treatment works','At the treatment works','Near the house','Near the house']);
  assert.ok(crew.every(n=>!n.visible));
  placeCrew(crew,context.walkable,()=>true);
  assert.ok(crew.every(n=>tickWorker(n,.05,0,context)==='Waiting for a clear work area'));
  placeCrew(crew,walk,()=>true,rng(12));
  assert.ok(crew.every(n=>n.ready));
  placeCrew(crew,context.walkable,()=>false);
  assert.equal(tickWorker(crew[0],.05,0,context),'At the treatment works');
});
