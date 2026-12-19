import {createRequire} from 'node:module';
import {readFileSync,readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {buildScene,fromWorld} from '../assets/game/digital-twin/geometry.js';
import {vertex,fragment} from '../assets/game/digital-twin/shaders.js';
import {workload} from './digital-twin-dataset.mjs';
const require=createRequire(import.meta.url),{Vector2,ShapeUtils}=require('../assets/game/vendor/three.min.js');
const tri=(outer,holes)=>ShapeUtils.triangulateShape(outer.map(p=>new Vector2(...p)),holes.map(r=>r.map(p=>new Vector2(...p))));
console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch}));
for(const n of [1000,10000,50000]){
  const w={...workload(n),enableLOD:process.env.WBC_LOD==='1'},vectorBytes=Buffer.from(JSON.stringify(w.twin.features)),start=performance.now();
  const prep=fromWorld(w),geometryStart=performance.now(),r=buildScene(prep,tri),end=performance.now();
  console.log(JSON.stringify({buildings:n,...r.stats,adapterMs:Math.round(geometryStart-start),geometryMs:Math.round(end-geometryStart),syntheticVectors:vectorBytes.byteLength,syntheticVectorsGzip:gzipSync(vectorBytes).length,dtmRaw:w.ground.byteLength,dtmGzip:gzipSync(Buffer.from(w.ground.buffer)).length}));
}
const game=new URL('../assets/game/',import.meta.url);
const summary=paths=>{const bs=paths.map(p=>readFileSync(new URL(p,game)));return {raw:bs.reduce((a,b)=>a+b.length,0),gzip:bs.reduce((a,b)=>a+gzipSync(b).length,0)};};
const app=readdirSync(new URL('digital-twin/',game)).filter(n=>n.endsWith('.js')).map(n=>'digital-twin/'+n);
const preview=summary([...app,'digital-twin/preview.css']);
const baseline=summary(['index.html','npc-models.js','npc.js','vendor/three.min.js']);
const dataset=process.argv[2]?readFileSync(process.argv[2]):null;
console.log(JSON.stringify({previewJavaScript:summary(app),glslSource:Buffer.byteLength(vertex+fragment),three:summary(['vendor/three.min.js']),css:summary(['digital-twin/preview.css']),baselineCore:baseline,incrementalPreview:preview,geospatial:dataset?{raw:dataset.length,gzip:gzipSync(dataset).length}:null,corePlusPreviewPlusDataset:{raw:baseline.raw+preview.raw+(dataset?.length||0),gzip:baseline.gzip+preview.gzip+(dataset?gzipSync(dataset).length:0)}}));
