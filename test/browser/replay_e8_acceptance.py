"""Offline acceptance harness; no provider calls and no app source edits."""
import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path
from time import perf_counter
from fastapi.testclient import TestClient
from worldpack import lidar, main

args=argparse.ArgumentParser(description=__doc__)
args.add_argument('--pbf',type=Path,required=True)
args.add_argument('--terrain',type=Path,required=True)
args.add_argument('--out',type=Path,required=True)
opt=args.parse_args()
out=opt.out.resolve()
out.mkdir(parents=True,exist_ok=False)

def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda:f.read(1048576),b''):
            h.update(block)
    return h.hexdigest()

assert digest(opt.pbf)=='b2cd6e1f2d3df82020f627e9980a1566026702bb7d2b07b7819a0f97d63d6236'
assert digest(opt.terrain)=='d5aa244810200349c96f2e885272b6bc5d6ec7dbc20dad1508a30a2f104f20b4'
# Checked public Postcodes.io observation, not a fresh geocode lookup.
main.geocode_postcode=lambda postcode: dict(postcode=postcode,lat=51.540599,lon=-0.057461,country='England')

import osmium
from shapely.geometry import LineString, box

def from_extract(bbox):
    # Produce only the public fields read by the unmodified Worldpack OSM
    # parser. Keep complete way rings (including beyond the query edge).
    window=box(*bbox)
    class Handler(osmium.SimpleHandler):
        def __init__(self):
            super().__init__(); self.elements=[]
        def way(self,w):
            keys=('building','building:use','height','building:levels','highway','waterway','natural')
            tags={k:w.tags[k] for k in keys if k in w.tags}
            if not (any(k in tags for k in ('building','highway','waterway')) or tags.get('natural')=='water'):
                return
            pts=[(n.lon,n.lat) for n in w.nodes if n.location.valid()]
            if len(pts)!=len(w.nodes) or len(pts)<2:
                return
            lo,la,hi,ha=bbox
            if max(q[0] for q in pts)<lo or min(q[0] for q in pts)>hi or max(q[1] for q in pts)<la or min(q[1] for q in pts)>ha:
                return
            # Same scope as the direct query: include complete closure if its
            # nodes/line touch this window; do not manufacture cut boundaries.
            if not window.intersects(LineString(pts)):
                return
            self.elements.append({'type':'way','id':w.id,'tags':tags,'geometry':[{'lon':x,'lat':y} for x,y in pts]})
    h=Handler();h.apply_file(str(opt.pbf),locations=True,idx='flex_mem')
    print('offline extract selected complete ways',len(h.elements),'bbox',bbox,flush=True)
    assert h.elements
    return {'elements':h.elements}
main.fetch_osm=from_extract
import base64, gzip
import numpy as np
legacy=json.loads(opt.terrain.read_bytes())
assert legacy['size']==800 and legacy['postcode']=='E8 3PN' and legacy['format']=='wbc-world/1'
L=legacy['size']; west=legacy['origin']['easting']; north=legacy['origin']['northing']
grid=np.frombuffer(gzip.decompress(base64.b64decode(legacy['ground'])),dtype='<i2').reshape((L,L)).astype(np.float32)
void=np.frombuffer(gzip.decompress(base64.b64decode(legacy['voidmask'])),dtype='u1').reshape((L,L))
grid+=legacy['base_m'];grid[void!=0]=np.nan

def raster_replay(bounds):
    # The captured pack is 1 m, north-up and quantized. No DSM is exported.
    # Missing DSM must remain unavailable, so use the real source tags/defaults.
    x0,y0,x1,y1=bounds; w=x0-west; e=x1-west; n=north-y1; south=north-y0
    assert 0<=w<e<=L and 0<=n<south<=L
    crop=grid[n:south,w:e].copy()
    print('replaying historical quantized terrain subset',crop.shape,'with no DSM',flush=True)
    return ({'data':np.full_like(crop,np.nan),'west':x0,'north':y1,'res':1.0},
            {'data':crop,'west':x0,'north':y1,'res':1.0})
lidar.fetch_lidar=raster_replay
pc='E8 3PN'; size=400
start=perf_counter()
scene=main._collect(pc,size)
print('same shared scene acquired',round(perf_counter()-start,2),'s',len(scene['buildings']), 'source footprints',flush=True)
main._collect=lambda postcode,n: scene if (postcode,n)==(pc,size) else (_ for _ in ()).throw(ValueError('outside bounded test scope'))
main.VECTORS_ENABLED=True
main.PACK_CACHE_DIR=out/'pack-cache'
main.VECTOR_CACHE_DIR=out/'vector-cache'
client=TestClient(main.app)
q={'postcode':pc,'size':size}
uri='/api/v2/terrain/game/vectors/v1'
response=client.get('/api/v2/terrain/game/world',params=q);response.raise_for_status(); pack=response.json()
response=client.get(uri,params=q);response.raise_for_status(); manifest=response.json()
assert manifest['origin']==pack['origin'] and manifest['size']==pack['size'] and manifest['crs']=='EPSG:27700'
assert manifest['revision']=='7450efbab5e788a756cdc698cf22c29408f7e5701fb5a9196a6516bc036e1ca9'
(out/'pack.json').write_bytes(json.dumps(pack,separators=(',',':')).encode())
(out/'manifest.json').write_bytes(json.dumps(manifest,separators=(',',':')).encode())
counts=Counter(); total=0; ids=set(); tile_bytes=0
for item in manifest['tiles']:
    x,z=item['tile']; response=client.get(uri,params={**q,'tx':x,'tz':z,'revision':manifest['revision']}); response.raise_for_status()
    tile=response.json(); assert tile['revision']==manifest['revision']
    data=response.content; tile_bytes+=len(data); (out/f'tile-{x}-{z}.json').write_bytes(data)
    for f in tile['features']:
      assert not any(k in f for k in ('address','tags','postcode','name'))
      counts[(f['layer'],f.get('height_source','none'))]+=1
      if f['layer']=='buildings':
          assert f['id'] not in ids
          ids.add(f['id'])
    total+=len(tile['features'])
assert len(ids)==185 and total==425 and len(manifest['tiles'])==15
report=dict(postcode=pc,size=size,origin=manifest['origin'],tiles=len(manifest['tiles']),features=total,sources={f'{k[0]}:{k[1]}':v for k,v in counts.items()},dtm=pack['meta']['dtm_coverage'],per_tile_bytes=tile_bytes,elapsed=round(perf_counter()-start,2))
(out/'result.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report,indent=2),flush=True)
