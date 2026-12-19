// Scope a revision-pinned Worldpack manifest to a conservative ground viewport.
// Bounds, not owning tile squares, preserve long roads/cross-boundary buildings.
export function planTiles(manifest, viewport, anchor, loaded=new Set(), limit=6){
  if(manifest?.contract!=='wbc-vectors/1.0'||!Array.isArray(manifest.tiles)||!manifest.revision)return {keep:[],fetch:[],evict:[...loaded]};
  const keep=[],needs=[];
  for(const entry of manifest.tiles){
    if(!Array.isArray(entry.tile)||entry.tile.length!==2||!entry.tile.every(Number.isInteger)||!Array.isArray(entry.bounds)||entry.bounds.length!==4||!entry.bounds.every(Number.isFinite))continue;
    const [x0,z0,x1,z1]=entry.bounds;
    if(x1<viewport[0]||z1<viewport[1]||x0>viewport[2]||z0>viewport[3])continue;
    const [tx,tz]=entry.tile,key=`${manifest.revision}:${tx}-${tz}`;
    keep.push(key);
    if(!loaded.has(key))needs.push({key,tx,tz,revision:manifest.revision,distance:Math.hypot(Math.max(x0-anchor[0],0,anchor[0]-x1),Math.max(z0-anchor[1],0,anchor[1]-z1))});
  }
  const set=new Set(keep);needs.sort((a,b)=>a.distance-b.distance||a.tx-b.tx||a.tz-b.tz);
  return {keep,fetch:needs.slice(0,Math.min(12,Math.max(0,limit))),evict:[...loaded].filter(k=>!set.has(k))};
}
