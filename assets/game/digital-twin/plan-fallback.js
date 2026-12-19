// Independent Canvas 2D fallback for an exhausted second WebGL context or a
// preview context loss. This uses the game's already loaded source grids.
export function mountPlan(stage,world){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  if(!ctx)return ()=>{};
  canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Top-down view of available terrain, roads, water and building cells');
  const N=world.size,image=ctx.createImageData(N,N);
  const p=world.fromPack?1:-1,voids=world.twin?.voidmask;
  for(let z=0;z<N;z++)for(let x=0;x<N;x++){
    const i=z*N+x,j=4*((p===1?z:N-z-1)*N+x),h=world.ground[i]||0,source=world.surface[i];
    const c=world.btop[i]?(world.bmat[i]===8?[183,142,76]:[120,195,200]):source===22?[48,106,148]:source===25?[83,91,98]:voids?.[i]?[50,57,61]:[43+h*1.4,66+h*1.3,64+h];
    image.data[j]=c[0];image.data[j+1]=c[1];image.data[j+2]=c[2];image.data[j+3]=255;
  }
  const overview=document.createElement('canvas');overview.width=overview.height=N;overview.getContext('2d').putImageData(image,0,0);
  stage.append(canvas);
  const draw=()=>{
    canvas.width=stage.clientWidth||1;canvas.height=stage.clientHeight||1;
    const side=Math.min(canvas.width,canvas.height);
    ctx.fillStyle='#14282e';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;
    ctx.drawImage(overview,(canvas.width-side)/2,(canvas.height-side)/2,side,side);
  };
  const ro=new ResizeObserver(draw);ro.observe(stage);draw();
  return ()=>{ro.disconnect();overview.width=0;canvas.remove();};
}
