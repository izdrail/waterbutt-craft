import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const game = new URL('../assets/game/', import.meta.url);
const client = new URL('./dist/client/', import.meta.url);
const server = new URL('./dist/server/', import.meta.url);
const source = new URL('./src/', import.meta.url);

function replaceOne(text, from, to) {
  const first = text.indexOf(from);
  if (first < 0 || text.indexOf(from, first + from.length) >= 0) {
    throw new Error(`Shared game source changed: expected one match for ${from.slice(0, 100)}`);
  }
  return text.replace(from, () => to);
}

async function bundle() {
  const html = await readFile(new URL('index.html', game), 'utf8');
  const style = html.match(/<style>([\s\S]*?)<\/style>/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!style || !script) throw new Error('Expected a shared game style and script');
  let page = replaceOne(html, style[0], '<link rel="stylesheet" href="game.css">');
  page = replaceOne(page, script[0], '<script type="module" src="game.js"></script>');
  page = replaceOne(page, '<script type="module" src="game.js"></script>', '<script type="module" src="mp-net.js"></script><script type="module" src="game.js"></script>');
  page = replaceOne(page, '<link rel="manifest" href="./manifest.webmanifest">', '');
  page = replaceOne(page, '<script src="./plant-control.js?v=12"></script>', '');
  page = replaceOne(page, '<div class="bt" style="margin-top:6px"><button id="bp">Real place (P)</button></div>', '<div class="bt reddit-tools"><button id="reddit-rain">Rain</button><button id="reddit-water">Water garden</button></div>');
  page = replaceOne(page, '</body>', '<div id="mp-bar"><span id="mp-status">Solo</span><button id="reddit-pc-open" type="button">Postcode</button><input id="reddit-pc" placeholder="UK postcode" maxlength="9" autocomplete="off"><button id="reddit-pc-go">Look up</button><button id="reddit-pc-x" type="button">Close</button></div></body>');
  const place = page.match(/<div id='place'[^\n]*/);
  if (!place) throw new Error('Expected the real-place dialog');
  page = replaceOne(page, place[0], "<div id='place' hidden></div>");
  page = replaceOne(page, '<div id="ov"><div>Click to play<small>R rain · T storm · X x-ray · G god mode · H full guide</small></div></div>', '<div id="ov"><button type="button" id="start">Enter the world<small id="controls">WASD to move · drag or use arrow keys to look</small></button></div>');
  const findBuildings = page.match(/<button id="find-buildings"[^<]*>Find buildings<\/button>/);
  if (!findBuildings) throw new Error('Expected the find-buildings button');
  page = replaceOne(page, findBuildings[0], '');
  page = replaceOne(page, 'Mouse look (arrows too)', 'Drag or use arrow keys to look');
  page = replaceOne(page, 'Shift run, mouse look.', 'Shift run, drag or use arrow keys to look. Touch: left pad to move, drag to look, tap to break, hold to use/place.');
  // Externalize the static HTML styles. The shared game still updates styles via DOM properties.
  const rules = [];
  page = page.replace(/<[^>]+\sstyle=(['"])(.*?)\1[^>]*>/g, (tag, quote, css) => {
    const id = tag.match(/\bid=(['"])([\w-]+)\1/)?.[2];
    const selector = id ? `#${id}` : `[data-wbc-style="${rules.length}"]`;
    rules.push(`${selector}{${css}}`);
    return tag.replace(`style=${quote}${css}${quote}`, id ? '' : `data-wbc-style="${rules.length - 1}"`);
  });

  let js = script[1];
  const apply = (from, to) => { js = replaceOne(js, from, to); };
  apply("const plantControl=!RWQ&&!ROUTE_V2&&typeof TwinBridge==='undefined'&&typeof WbcPlant!=='undefined'?WbcPlant.create():null;", 'const plantControl=null;');
  apply("const useWorkCrews = typeof TwinBridge === 'undefined' && !ROUTE_V2;", 'const useWorkCrews = false;');
  const realPlace = js.match(/\/\/ ---- real-place mode[\s\S]*?(?=const K=)/);
  const realPlaceBoot = js.match(/\nframe\(\);[\s\S]*$/);
  if (!realPlace || !realPlaceBoot) throw new Error('Expected the shared real-place implementation');
  apply(realPlace[0], 'const RWQ=null,RW=null;const SP={x:4,y:3,z:-9};\n');
  apply(realPlaceBoot[0], '\n' + await readFile(new URL('multiplayer.js', source), 'utf8') + '\nframe();\n');
  apply('function gen(a,b){if(RWQ){if(RW)genRW(a,b);return}genDemo(a,b)}', 'function gen(a,b){genDemo(a,b)}');
  const returnToBuildings = js.match(/function goToBuildings\(\)[^\n]*\n[^\n]*onclick=goToBuildings;\n/);
  if (!returnToBuildings) throw new Error('Expected return-to-buildings controls');
  apply(returnToBuildings[0], '');
  apply('placeContext:RW?placeContext(RW):null,', '');
  apply('const recover=RW&&!usablePlacePose(RW,o.P,o.placeContext);if(o.P&&!recover)Object.assign(P,o.P);if(recover)RW.restoredAtBuildings=true;', 'if(o.P)Object.assign(P,o.P);');
  apply("toast(recover?'Saved progress kept. Returned to the buildings because the old position was outside the neighbourhood.':'World restored from your last save.')", "toast('World restored from your last save.')");
  apply("if('serviceWorker'in navigator)addEventListener('load',()=>{navigator.serviceWorker.register(ROUTE_V2?'/sw.js':'./sw.js').catch(()=>{})});", '');
  const placeControls = js.match(/\$\('bp'\)\.onclick=.*\n/);
  if (!placeControls) throw new Error('Expected real-place controls');
  apply(placeControls[0], '');
  apply("$('x1').onclick=$('x2').onclick=$('x3').onclick=closeUI", "$('x1').onclick=$('x2').onclick=closeUI");
  apply("if(c=='KeyP'){if(RW)$('pdemo').style.display='';openUI('place');return}", '');
  // Replace pointer lock with drag-to-look. Reddit's embed does not need pointer-lock permission.
  const pointer = js.match(/const ov=\$\('ov'\);const ovClick=[^\n]*\nlet uiOpen=[^\n]*\naddEventListener\('mousemove'[^\n]*\n/);
  if (!pointer) throw new Error('Expected the shared pointer-lock controls');
  apply(pointer[0], await readFile(new URL('pointer.js', source), 'utf8'));
  apply("function openUI(id){uiOpen=1;try{document.exitPointerLock()}catch(e){}", 'function openUI(id){uiOpen=1;');
  apply("$('ov').innerHTML='<div>Tap to play<small>left pad to move · drag to look · tap to break · hold to place/use</small></div>'}", "$('controls').textContent='Left pad to move · drag to look · tap to break · hold to use/place'}");
  apply("addEventListener('mousedown',e=>{if(uiOpen||ov.style.display!=='none'||e.target.tagName=='BUTTON')return;", "ren.domElement.addEventListener('wbc-world-click',e=>{if(uiOpen||ov.style.display!=='none')return;");
  apply("if(!RWQ){if(c=='KeyR')S.rain=!S.rain;if(c=='KeyN')setMode(!S.leaky);if(c=='KeyE'){S.g=Math.min(1,S.g+S.level*.6);S.level=0}}", "if(c=='KeyR')toggleRain();if(c=='KeyN')setMode(!S.leaky);if(c=='KeyE')waterGarden();");
  apply("$('bs').onclick=()=>setMode(false);", "function toggleRain(){S.rain=!S.rain;dirty=1}function waterGarden(){S.g=Math.min(1,S.g+S.level*.6);S.level=0;dirty=1}\n$('reddit-rain').onclick=toggleRain;$('reddit-water').onclick=waterGarden;\n$('bs').onclick=()=>setMode(false);");
  apply("const SVK0='wbc-save-1'", "const SVK0='wbc-reddit-save-1'");
  apply("const ren=new T.WebGLRenderer({antialias:false});document.body.prepend(ren.domElement);", "let ren;try{ren=new T.WebGLRenderer({antialias:false});}catch(error){$('start').disabled=true;$('start').textContent='This device could not start 3D graphics.';throw error;}document.body.prepend(ren.domElement);");

  apply('function rs(){ren.setSize(innerWidth,innerHeight);', 'function rs(){ren.setPixelRatio(Math.min(1, 480 / Math.max(innerWidth, innerHeight)));ren.setSize(innerWidth,innerHeight);');
  apply('function frame(){requestAnimationFrame(frame);', 'let renderedAt=0;function frame(now=0){requestAnimationFrame(frame);if(now-renderedAt<43)return;renderedAt=now;');
  apply('RD=4,cid=', 'RD=3,cid=');
  await rm(new URL('./dist/', import.meta.url), { recursive: true, force: true });
  await mkdir(client, { recursive: true });
  await mkdir(server, { recursive: true });
  await Promise.all([
    writeFile(new URL('game.html', client), page),
    writeFile(new URL('game.js', client), js),
    writeFile(new URL('game.css', client), style[1] + '\n' + rules.join('\n') + '\n' + await readFile(new URL('game.css', source), 'utf8')),
    ...['npc-models.js','npc.js'].map(name => cp(new URL(name, game), new URL(name, client))),
    cp(new URL('vendor/', game), new URL('vendor/', client), { recursive: true }),
    cp(new URL('icon-192.png', game), new URL('icon-192.png', client)),
    cp(new URL('splash.html', source), new URL('splash.html', client)),
    cp(new URL('splash.css', source), new URL('splash.css', client)),
    build({ entryPoints: [fileURLToPath(new URL('splash.js', source))], outfile: fileURLToPath(new URL('splash.js', client)), bundle: true, platform: 'browser', format: 'esm', target: 'es2022', minify: true }),
    build({ entryPoints: [fileURLToPath(new URL('mp-net.js', source))], outfile: fileURLToPath(new URL('mp-net.js', client)), bundle: true, platform: 'browser', format: 'esm', target: 'es2022', minify: true }),
    build({ entryPoints: [fileURLToPath(new URL('server.js', source))], outfile: fileURLToPath(new URL('index.js', server)), bundle: true, platform: 'node', format: 'cjs', target: 'node22', minify: true }),
  ]);
}

await bundle();
