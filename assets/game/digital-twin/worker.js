import '../vendor/three.min.js';
import {buildScene} from './geometry.js';
const {Vector2,ShapeUtils}=globalThis.THREE;
const triangulate=(outer,holes)=>ShapeUtils.triangulateShape(outer.map(p=>new Vector2(...p)),holes.map(r=>r.map(p=>new Vector2(...p))));
self.onmessage=({data})=>{
  try{
    const result=buildScene(data,triangulate,message=>self.postMessage({message}));
    self.postMessage({result},result.batches.flatMap(b=>[b.position.buffer,b.shade.buffer,b.coverage.buffer,b.index.buffer,...(b.far?[b.far.buffer]:[])]));
  }catch(error){self.postMessage({error:error?.message||'Could not prepare scene'});}
};
