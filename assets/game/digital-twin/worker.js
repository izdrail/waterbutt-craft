import '../vendor/three.min.js';
import {buildScene} from './geometry.js';
const {Vector2,ShapeUtils}=globalThis.THREE;
const triangulate=(outer,holes)=>ShapeUtils.triangulateShape(outer.map(p=>new Vector2(...p)),holes.map(r=>r.map(p=>new Vector2(...p))));
let area=null;
self.onmessage=({data})=>{
  if(data.type==='prime'){area=data.area;return;}
  const id=data.id??null,input=data.type==='tile'?{...area,...data.features,terrain:false}:data;
  try{
    const result=buildScene(input,triangulate,message=>self.postMessage({id,message}));
    self.postMessage({id,result},result.batches.flatMap(b=>[b.position.buffer,b.shade.buffer,b.coverage.buffer,b.index.buffer,...(b.far?[b.far.buffer]:[])]));
  }catch(error){self.postMessage({id,error:error?.message||'Could not prepare scene'});}
};
