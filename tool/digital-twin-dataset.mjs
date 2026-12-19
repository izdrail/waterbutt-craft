// Deterministic non-production workload. One irregular footprint per grid cell;
// 20k road segments are grouped into multi-segment ways. No personal data.
export function workload(count,roadCount=20000){
  const side=Math.ceil(Math.sqrt(count)),size=side*10+16;
  const ground=new Int16Array(size*size),features=[];
  for(let z=0;z<size;z++)for(let x=0;x<size;x++)ground[z*size+x]=Math.round(6+4*Math.sin(x/110)*Math.cos(z/95));
  for(let i=0;i<count;i++){
    const x=(i%side)*10+3,z=(i/side|0)*10+3;
    features.push({id:i+1,tags:{building:'yes',height:String(4+i%18)},points:[[x,z],[x+6,z],[x+7,z+4],[x+4,z+7],[x,z+5],[x,z]]});
  }
  let remaining=roadCount;
  for(let k=0;remaining>0;k++){
    const n=Math.min(100,remaining);remaining-=n;
    const z=1+(k*23)%(size-4),dx=(size-3)/100;
    features.push({id:count+k+1,tags:{highway:'residential'},width:1.2,points:Array.from({length:n+1},(_,i)=>[1+i*dx,z+Math.sin(i/9)*.6])});
  }
  return {size,ground,addr:`${count.toLocaleString('en-GB')} synthetic buildings`,twin:{features}};
}
