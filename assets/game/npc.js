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
  function mount({T,scene,panel,walkable}){
    panel.hidden=false;
    const bodyGeom=new T.BoxGeometry(.46,.54,.3), headGeom=new T.BoxGeometry(.36,.36,.34);
    const legGeom=new T.BoxGeometry(.15,.43,.17), armGeom=new T.BoxGeometry(.12,.43,.15);
    const eyeGeom=new T.BoxGeometry(.182,.046,.016);
    const boots=new T.MeshLambertMaterial({color:0x22334d}), eyes=new T.MeshBasicMaterial({color:0x202534});
    const readout=panel.querySelector('.npc-sensors'), list=panel.querySelector('ul');
    let hudClock=0;
    function part(group,geo,material,x,y,z){
      const m=new T.Mesh(geo,material); m.position.set(x,y,z); group.add(m); return m;
    }
    const actors=createResidents().map((npc,index)=>{
      const mesh=new T.Group(), figure=new T.Group();
      mesh.add(figure); mesh.visible=false; scene.add(mesh);
      mesh.name=`resident:${npc.name}`;
      const coat=new T.MeshLambertMaterial({color:npc.color});
      const skin=new T.MeshLambertMaterial({color:[0xb57c58,0xddab83,0x976146][index]});
      part(figure,bodyGeom,coat,0,.70,0); part(figure,headGeom,skin,0,1.16,0);
      part(figure,eyeGeom,eyes,0,1.20,.176);
      const legs=[part(figure,legGeom,boots,-.117,.225,0),part(figure,legGeom,boots,.117,.225,0)];
      const arms=[part(figure,armGeom,coat,-.289,.72,0),part(figure,armGeom,coat,.289,.72,0)];
      const canvas=document.createElement('canvas'); canvas.width=192; canvas.height=48;
      const ctx=canvas.getContext('2d'), map=new T.CanvasTexture(canvas);
      ctx.fillStyle='#142940';ctx.fillRect(0,0,192,48);ctx.fillStyle=npc.color;ctx.fillRect(0,44,192,4);
      ctx.fillStyle='#fff';ctx.font='bold 28px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(npc.name,96,22);
      const name=new T.Sprite(new T.SpriteMaterial({map})); name.position.y=1.62+(index===0?.19:0); name.scale.set(.8,.20,1); mesh.add(name);
      const row=document.createElement('li'), who=document.createElement('b'), status=document.createElement('span');
      const meter=document.createElement('span'); meter.className='npc-fatigue'; who.textContent=npc.name; who.style.color=npc.color;
      row.append(who,status,meter); list.append(row);
      return {npc,mesh,figure,legs,arms,status,meter,phase:0};
    });
    return (dt,rainMm,tank)=>{
      const rain=rainMm/60;
      hudClock-=dt;
      const refresh=hudClock<=0;
      if(refresh){hudClock=.24; readout.textContent=`Rain ${Math.max(0,Math.round(rainMm))} mm/h · Tank ${Math.round(clamp(tank)*100)}%`;}
      for(const a of actors){
        const n=a.npc, action=tick(n,dt,rain,tank,walkable);
        a.mesh.visible=n.visible; a.mesh.position.set(n.x,.5,n.z);
        a.figure.rotation.y=n.moving?(n.dir>0?0:Math.PI):n.decision===1?(n.x<3.1?Math.PI/2:-Math.PI/2):Math.PI;
        if(n.moving) a.phase+=dt*12;
        const swing=n.moving?Math.sin(a.phase)*.55:0;
        a.legs[0].rotation.x=a.arms[1].rotation.x=swing;
        a.legs[1].rotation.x=a.arms[0].rotation.x=-swing;
        if(a.status.textContent!==action) a.status.textContent=action;
        if(refresh) a.meter.textContent=`${Math.round(n.fatigue*100)}% tired`;
      }
    };
  }
  return {createBrain,createResidents,tick,mount};
})();
