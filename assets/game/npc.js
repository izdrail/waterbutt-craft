// Demo residents. Inference and movement are independent of the renderer and saves.
const WbcNpc = (() => {
  const actions = ['Patrolling', 'Checking runoff', 'Seeking shelter', 'Resting'];
  const profiles = [
    {name:'Nia', color:'#ef8764', x:2.61, z:-5.72, speed:1.34, fatigue:.11},
    {name:'Iris', color:'#55cddd', x:3.5, z:-5.46, speed:1.48, fatigue:.19},
    {name:'Moss', color:'#a6d071', x:4.4, z:-6.55, speed:1.26, fatigue:.28},
  ];
  const clamp = n => Number.isFinite(n) ? Math.max(0,Math.min(1,n)) : 0;
  const dot = (row,x) => row[x.length] + x.reduce((sum,v,i)=>sum+v*row[i],0);
  function createBrain(model){
    // Every resident gets a separate 3 -> 12 -> 4 weight set. No network traffic.
    const hidden=model.hidden.map(row=>row.slice()), outputs=model.outputs.map(row=>row.slice());
    return {
      scores(input){
        const x=input.map(clamp), h=hidden.map(row=>Math.max(0,dot(row,x)));
        return outputs.map(row=>dot(row,h));
      },
    };
  }
  function createResidents(){
    return profiles.map(p=>({...p,brain:createBrain(WBC_NPC_MODELS[p.name]),think:0,decision:-1,goal:-6.75,dir:1,blocked:false,moving:false,visible:false}));
  }
  function tick(npc,delta,rain,tank,walkable){
    const dt=Math.min(.05,clamp(delta));
    npc.visible=walkable(npc.x,npc.z);
    npc.moving=false;
    npc.think-=dt;
    if(npc.think<=0){
      npc.think=.24;
      const scores=npc.brain.scores([rain,tank,npc.fatigue]);
      // Keep the last choice if the new score only just beats it.
      let best=0;
      for(let i=1;i<scores.length;i++) if(scores[i]>scores[best]) best=i;
      const current=npc.decision;
      const resting=current===3&&Math.abs(npc.goal-npc.z)<.001&&npc.fatigue>.28;
      const stay=current>=0&&(scores[best]-scores[current]<.25||(resting&&best!==2));
      const choice=stay?current:best;
      if(npc.decision!==choice){
        npc.decision=choice;
        npc.goal=[npc.z>-5.7?-6.8:-4.75,-5.45,-3.2,-7.45][choice];
      }
    }
    npc.blocked=!npc.visible;
    const dx=npc.goal-npc.z;
    if(npc.visible&&Math.abs(dx)>.001){
      const dz=Math.sign(dx)*Math.min(Math.abs(dx),dt*npc.speed);
      if(walkable(npc.x,npc.z+dz)){
        npc.z+=dz; npc.dir=Math.sign(dx); npc.moving=dz!==0;
      }else npc.blocked=true;
    }else if(npc.visible&&npc.decision===0){
      npc.goal=npc.z>-5.7?-6.8:-4.75;
    }
    const arrived=Math.abs(npc.goal-npc.z)<.001&&!npc.blocked;
    const resting=arrived&&npc.decision===3;
    const shelter=arrived&&npc.decision===2;
    npc.fatigue=clamp(npc.fatigue+dt*(resting?-.24:shelter?-.06:npc.moving?.023:npc.decision===1?.014:0));
    return npc.blocked?'Path blocked':shelter?'Under shelter':actions[npc.decision];
  }
  // Workers use bounded, live voxel navigation. A site owns its jobs and tools;
  // nothing is inferred from a postcode or from arbitrary player-built blocks.
  const sites = [
    {id:'works', name:'Treatment works', bounds:[29,50,-13,-6], jobs:[
      {id:'screen', name:'Rae', color:'#ffb557', tool:'Screen rake', station:[34,-6], target:[34,1,-5,28], rest:[32,-10], task:'Raking the inlet', done:'Screen cleared a little', gain:.13},
      {id:'sludge', name:'Sol', color:'#fc925d', tool:'Pump controller', station:[37,-6], target:[37,1,-5,29], rest:[39,-10], task:'Pumping sludge', done:'Sludge moved to digester', gain:.08},
      {id:'sample', name:'Tess', color:'#ffdd7e', tool:'Sample bottle', station:[48,-6], target:[48,1,-5,32], rest:[46,-11], task:'Taking an effluent sample', gain:0},
    ]},
    {id:'house', name:'Demo house', bounds:[-1,11,-12,-1], jobs:[
      {id:'gutter', name:'Fern', color:'#9dda79', tool:'Gutter pole', station:[1,-3], target:[0,5,-2,24], rest:[2,-2], task:'Clearing leaves', done:'Some gutter leaves removed', gain:.13},
      {id:'gauge', name:'Ash', color:'#70deda', tool:'Rain gauge', station:[8,-5], target:null, rest:[6,-2], task:'Reading rain and tank level', gain:0},
    ]},
  ];
  const pointKey=([x,z])=>`${x},${z}`;
  const neighbors=[[1,0],[-1,0],[0,1],[0,-1]];
  function routesFrom(start, [minX,maxX,minZ,maxZ], walkable){
    const startKey=pointKey(start), previous=new Map(), queue=[];
    if(walkable(...start)){previous.set(startKey,null);queue.push(start);}
    for(let i=0;i<queue.length;i++){
      const point=queue[i], [x,z]=point, key=pointKey(point);
      for(const [dx,dz] of neighbors){
        const nx=x+dx,nz=z+dz, next=[nx,nz], nKey=pointKey(next);
        if(nx<minX||nx>maxX||nz<minZ||nz>maxZ||previous.has(nKey)||
           !walkable(nx,nz)||!walkable(x+dx*.5,z+dz*.5)) continue;
        previous.set(nKey,point);queue.push(next);
      }
    }
    return {points:queue,pathTo(end){
      const path=[]; let key=pointKey(end);
      if(!previous.has(key))return null;
      for(let point=end;key!==startKey;point=previous.get(key),key=pointKey(point))path.push(point);
      return path.reverse();
    }};
  }
  // An independent hand-tuned 4 -> 6 -> 3 policy per worker, with individual
  // weights. Sensors: job urgency, fatigue, precipitation, and time since work.
  // The output is a choice between the workstation, a break, and storm stand-down.
  function createWorkerBrain(index){
    const [drive, stamina, caution]=[
      [2.35,1.1,2.05],[2.2,1.5,2.10],[1.9,1.2,2.24],[2.4,1.3,2.06],[2.05,1.4,2.26],
    ][index];
    return createBrain({hidden:[
      [1,0,0,0,0],[0,1,0,0,0],[0,0,1,0,0],[0,0,0,1,0],
      [0,0,2.4,0,-1.3],[0,2,0,0,-.95],
    ],outputs:[
      [drive,-1.1,-.19,1.65,-1.4,-1.6,-.36],
      [0,stamina,0,-.25,0,1.6,.35],
      [0,0,0,0,caution,0,-.63],
    ]});
  }
  function createCrew(random=Math.random){
    let index=0;
    return sites.flatMap(site=>site.jobs.map(job=>({
      site,job, name:job.name,color:job.color, x:0,z:0,speed:1.55+index*.11,
      brain:createWorkerBrain(index++),fatigue:.07+random()*.16, think:0, since:11+random()*5,
      work:0, completed:0, outcome:'', motion:0, path:[], areaLoaded:false, ready:false, visible:false, moving:false,
    })));
  }
  function placeCrew(crew, walkable, loaded, random=Math.random){
    const used=new Set(crew.filter(n=>n.ready).map(n=>pointKey([Math.round(n.x),Math.round(n.z)])));
    for(const n of crew){
      n.areaLoaded=loaded(n.site.bounds);
      if(n.ready||!n.areaLoaded)continue;
      const [sx,sz]=n.job.station;
      // If the station square was edited, a work approach may open again later.
      const connected=routesFrom(n.job.station,n.site.bounds,walkable);
      const choices=connected.points.filter(p=>{
        const dist=Math.abs(p[0]-sx)+Math.abs(p[1]-sz);
        return dist>=2&&dist<=8&&!used.has(pointKey(p))&&
          !n.site.jobs.some(j=>pointKey(p)===pointKey(j.station)||pointKey(p)===pointKey(j.rest))&&
          // The original residents use x=2.61..4.4, z=-7.45..-3.2.
          !(n.site.id==='house'&&p[0]>=2&&p[0]<=5&&p[1]>=-8&&p[1]<=-3);
      });
      if(!choices.length)continue;
      const point=choices[Math.floor(random()*choices.length)];
      [n.x,n.z]=point; used.add(pointKey(point)); n.ready=true;
    }
  }
  function tickWorker(n, delta, weather, {walkable,present,urgency,perform,paused}){
    const dt=Math.min(.05,clamp(delta)), j=n.job;
    n.moving=false;
    n.visible=n.ready&&walkable(n.x,n.z);
    if(!n.areaLoaded&&!n.visible)return n.site.id==='works'?'At the treatment works':'Near the house';
    if(!n.ready)return 'Waiting for a clear work area';
    if(!n.visible){n.path=[];n.goal=null;n.work=0;n.think=0;return 'Path blocked';}
    if(paused){n.work=0;return 'On hold';}
    const hasStation=present(j);
    n.think-=dt;n.since+=dt;
    if(n.think<=0){
      n.think=.55;
      const scores=n.brain.scores([urgency(j),n.fatigue,weather,n.since/16]);
      let choice=scores.indexOf(Math.max(...scores));
      if(choice===0&&(!hasStation||n.since<8))choice=1;
      // Finish the current operation if safe; a storm decision cancels it.
      if(n.work>0&&hasStation&&choice!==2)choice=0;
      const goal=choice===0?j.station:j.rest;
      if(n.goal!==goal||!n.path.length&&Math.hypot(n.x-goal[0],n.z-goal[1])>.01){
        const start=[Math.round(n.x),Math.round(n.z)];
        n.goal=goal;
        const path=routesFrom(start,n.site.bounds,walkable).pathTo(goal);
        n.path=path?(Math.hypot(n.x-start[0],n.z-start[1])>.01?[start,...path]:path):[];
      }
      n.choice=choice;
    }
    if(n.choice!==0||!hasStation)n.work=0;
    if(n.path.length){
      const [gx,gz]=n.path[0],dx=gx-n.x,dz=gz-n.z,d=Math.hypot(dx,dz),step=Math.min(d,dt*n.speed);
      const x=d?n.x+dx/d*step:n.x, z=d?n.z+dz/d*step:n.z;
      if(!walkable(x,z)||!walkable(gx,gz)){n.path=[];n.think=0;return 'Path blocked';}
      if(d>.001){n.heading=Math.atan2(dx,dz);n.moving=step>0;}
      n.x=x;n.z=z;
      if(d-step<.001){n.x=gx;n.z=gz;n.path.shift();}
      if(n.moving)n.fatigue=clamp(n.fatigue+dt*.014);
      return n.choice===0?'Heading to station':n.choice===2?'Storm stand-down':'Heading to break spot';
    }
    if(!n.goal||Math.hypot(n.x-n.goal[0],n.z-n.goal[1])>.01){n.work=0;return 'Path blocked';}
    if(n.choice!==0||!hasStation){
      n.fatigue=clamp(n.fatigue-dt*.10);
      return !hasStation?'Station unavailable':n.choice===2?'Storm stand-down':'On break';
    }
    n.heading=j.id==='gutter'?Math.PI/4:0;
    n.work+=dt;n.motion+=dt;
    if(n.work>=1.65){
      n.outcome=perform(j);n.completed++;n.since=0;n.work=0;n.think=0;
      n.fatigue=clamp(n.fatigue+.21);
    }
    return j.task;
  }
  function crewSimulation(plant, house, rain, quality, markDirty){
    return {
      urgency({id}){
        if(id==='sample')return quality().ok?.14:.58;
        if(id==='gauge')return rain()/86;
        return id==='gutter'?house.gc:id==='sludge'?plant.slu:plant.scr;
      },
      perform(j){
        if(j.id==='sample')return `Effluent: ${quality().ok?'pass':'fail'}`;
        if(j.id==='gauge')return `${Math.round(rain())} mm/h · tank ${Math.round(clamp(house.level)*100)}%`;
        const [record,key]=j.id==='gutter'?[house,'gc']:j.id==='sludge'?[plant,'slu']:[plant,'scr'];
        const amount=Math.min(clamp(record[key]),j.gain);
        if(!amount)return j.id==='gutter'?'Gutter already clear':j.id==='sludge'?'No sludge to pump':'Inlet already clear';
        record[key]-=amount;
        if(j.id==='sludge')plant.sl+=amount*100;
        markDirty();
        return j.done;
      },
    };
  }
  function mount({T,scene,panel,walkable,staff}){
    panel.hidden=false;
    const bodyGeom=new T.BoxGeometry(.46,.54,.3), headGeom=new T.BoxGeometry(.36,.36,.34);
    const legGeom=new T.BoxGeometry(.15,.43,.17), armGeom=new T.BoxGeometry(.12,.43,.15);
    const eyeGeom=new T.BoxGeometry(.182,.046,.016);
    const boots=new T.MeshLambertMaterial({color:0x22334d}), eyes=new T.MeshBasicMaterial({color:0x202534});
    const readout=panel.querySelector('.npc-sensors'), list=panel.querySelector('ul');
    let hudClock=0, placementClock=0, paused=false;
    const crew=staff?createCrew():[];
    const crewLists=new Map();
    if(staff){
      document.body.classList.add('npc-crew-enabled');
      const bar=document.createElement('div');bar.className='npc-crew-bar';
      const heading=document.createElement('b');heading.textContent='Work crews';
      const button=document.createElement('button');button.type='button';button.textContent='Pause jobs';
      button.onclick=()=>{paused=!paused;button.textContent=paused?'Resume jobs':'Pause jobs';};
      bar.append(heading,button);panel.append(bar);
      for(const site of sites){
        const h=document.createElement('h4'), ul=document.createElement('ul');
        h.textContent=site.id==='works'?site.name+' · east of the house':site.name;
        panel.append(h,ul);crewLists.set(site,ul);
      }
    }
    function part(group,geo,material,x,y,z){
      const m=new T.Mesh(geo,material); m.position.set(x,y,z); group.add(m); return m;
    }
    const itemGeom=new T.BoxGeometry(1,1,1);
    const handles=new T.MeshLambertMaterial({color:0x65432c});
    const metal=new T.MeshLambertMaterial({color:0xb9d6ee});
    const yellow=new T.MeshLambertMaterial({color:0xffca62});
    function toolFor(arm,id){
      const tool=new T.Group();tool.position.set(.015,-.22,.11);arm.add(tool);
      function box(material,x,y,z,w,h,d){part(tool,itemGeom,material,x,y,z).scale.set(w,h,d);}
      if(id==='screen'||id==='gutter'){
        box(handles,0,.05,.025,.06,.74,.055);
        if(id==='screen'){
          box(metal,0,-.31,.04,.33,.055,.07);
          for(const x of [-.13,0,.13])box(metal,x,-.35,.04,.04,.09,.045);
        }else box(yellow,0,.42,.025,.16,.08,.1);
      }else if(id==='sludge'){
        box(yellow,0,0,.04,.17,.24,.09);box(boots,0,.13,.04,.055,.09,.045);
      }else{
        box(id==='sample'?metal:yellow,0,0,.04,.12,.23,.12);box(boots,0,.13,.04,.10,.05,.10);
      }
      return tool;
    }
    const actors=[...createResidents(),...crew].map((npc,index)=>{
      const mesh=new T.Group(), figure=new T.Group();
      mesh.add(figure); mesh.visible=false; scene.add(mesh);
      mesh.name=`resident:${npc.name}`;
      const coat=new T.MeshLambertMaterial({color:npc.color});
      const skin=new T.MeshLambertMaterial({color:[0xb57c58,0xddab83,0x976146][index%3]});
      part(figure,bodyGeom,coat,0,.70,0); part(figure,headGeom,skin,0,1.16,0);
      part(figure,eyeGeom,eyes,0,1.20,.176);
      const legs=[part(figure,legGeom,boots,-.117,.225,0),part(figure,legGeom,boots,.117,.225,0)];
      const arms=[part(figure,armGeom,coat,-.289,.72,0),part(figure,armGeom,coat,.289,.72,0)];
      const tool=npc.job?toolFor(arms[1],npc.job.id):null;
      const canvas=document.createElement('canvas'); canvas.width=192; canvas.height=48;
      const ctx=canvas.getContext('2d'), map=new T.CanvasTexture(canvas);
      ctx.fillStyle='#142940';ctx.fillRect(0,0,192,48);ctx.fillStyle=npc.color;ctx.fillRect(0,44,192,4);
      ctx.fillStyle='#fff';ctx.font='bold 28px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(npc.name,96,22);
      const name=new T.Sprite(new T.SpriteMaterial({map})); name.position.y=1.62+(index===0?.19:0); name.scale.set(.8,.20,1); mesh.add(name);
      const row=document.createElement('li'), who=document.createElement('b'), status=document.createElement('span');
      const meter=document.createElement('span'); meter.className='npc-fatigue'; who.textContent=npc.name; who.style.color=npc.color;
      let note=null;
      if(npc.job){
        row.className='npc-worker';
        note=document.createElement('small');
        row.append(who,status,note);
        crewLists.get(npc.site).append(row);
      }else{row.append(who,status,meter);list.append(row);}
      return {npc,mesh,figure,legs,arms,status,meter,phase:0,tool,note};
    });
    return (dt,rainMm,tank)=>{
      const rain=rainMm/60;
      hudClock-=dt;
      const refresh=hudClock<=0;
      if(refresh){hudClock=.24; readout.textContent=`Rain ${Math.max(0,Math.round(rainMm))} mm/h · Tank ${Math.round(clamp(tank)*100)}%`;}
      placementClock-=dt;
      if(staff&&placementClock<=0){
        placementClock=1;placeCrew(crew,walkable,staff.loaded);
      }
      const crewContext=staff?{...staff,walkable,paused:paused||staff.labActive()}:null;
      for(const a of actors){
        const n=a.npc, action=n.job?tickWorker(n,dt,rain,crewContext):tick(n,dt,rain,tank,walkable);
        a.mesh.visible=n.visible; a.mesh.position.set(n.x,.5,n.z);
        a.figure.rotation.y=n.job?(n.heading||0):(n.moving?(n.dir>0?0:Math.PI):n.decision===1?(n.x<3.1?Math.PI/2:-Math.PI/2):Math.PI);
        if(n.moving) a.phase+=dt*12;
        const swing=n.moving?Math.sin(a.phase)*.55:0;
        a.legs[0].rotation.x=a.arms[1].rotation.x=swing;
        a.legs[1].rotation.x=a.arms[0].rotation.x=-swing;
        if(a.tool)a.arms[1].rotation.x=n.work>0?-.71-.51*Math.sin(n.motion*7):(swing-.26);
        if(a.status.textContent!==action) a.status.textContent=action;
        if(refresh){
          if(a.note){
            const note=n.job.tool+(n.outcome?` · ${n.outcome}`:'');
            if(a.note.textContent!==note)a.note.textContent=note;
          }else a.meter.textContent=`${Math.round(n.fatigue*100)}% tired`;
        }
      }
    };
  }
  return {createBrain,createResidents,tick,mount,createCrew,placeCrew,tickWorker,crewSimulation};
})();
