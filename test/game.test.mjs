// Checks the PWA pass on game/index.html: offline self-containment, install
// metadata, persistence, pause, touch. Runs with plain `node --test` (no deps).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const game = join(root, 'assets', 'game');
const html = readFileSync(join(game, 'index.html'), 'utf8');

test('no runtime CDN dependencies remain', () => {
  assert.equal(html.includes('cdnjs.cloudflare.com'), false, 'cdnjs reference still present');
  assert.equal(/src="https?:\/\//.test(html), false, 'remote <script> still present');
});

test('three.js is vendored locally and referenced', () => {
  assert.ok(html.includes('src="./vendor/three.min.js"'));
  const p = join(game, 'vendor', 'three.min.js');
  assert.ok(existsSync(p), 'vendor/three.min.js missing');
  assert.ok(statSync(p).size > 500_000, 'vendored three.js looks truncated');
});

test('PWA manifest is linked, valid and has install icons', () => {
  assert.ok(html.includes('rel="manifest"'));
  const m = JSON.parse(readFileSync(join(game, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.name, 'Water-butt Craft');
  assert.ok(['fullscreen', 'standalone'].includes(m.display));
  for (const icon of m.icons) assert.ok(existsSync(join(game, icon.src.replace('./', ''))), `missing ${icon.src}`);
  assert.ok(m.icons.some(i => i.sizes === '192x192'));
  assert.ok(m.icons.some(i => i.sizes === '512x512'));
});

test('service worker exists, is registered and precaches the game', () => {
  assert.ok(html.includes("serviceWorker") && html.includes("./sw.js"));
  const sw = readFileSync(join(game, 'sw.js'), 'utf8');
  for (const f of ['./index.html', './vendor/three.min.js', './manifest.webmanifest'])
    assert.ok(sw.includes(`'${f}'`), `sw.js does not precache ${f}`);
});

test('world persistence: edits tracked and saved to IndexedDB/localStorage', () => {
  assert.ok(html.includes('const edits=new Map()'), 'edit tracking missing');
  assert.ok(html.includes("indexedDB.open('waterbutt-craft'"), 'IndexedDB save missing');
  assert.ok(html.includes('localStorage.setItem'), 'localStorage fallback missing');
  assert.ok(html.includes('pagehide'), 'save-on-exit missing');
});

test('simulation pauses when the tab/app is hidden', () => {
  assert.ok(html.includes('visibilitychange'), 'visibilitychange handler missing');
  assert.ok(html.includes('if(paused){clk.getDelta();return}'), 'frame() pause gate missing');
});

test('touch controls: joystick, look-drag, tap/hold actions', () => {
  assert.ok(html.includes("id='joy'") || html.includes("joy.id='joy'"), 'joystick missing');
  assert.ok(html.includes('touchstart') && html.includes('touchmove'), 'touch handlers missing');
  assert.ok(html.includes('matchMedia'), 'touch detection missing');
});

test('real-place mode: postcode modal, OSM twin loader and attribution', () => {
  assert.ok(html.includes("id='placeB'") || html.includes('Real place'), 'real-place entry missing');
  assert.ok(html.includes('api.postcodes.io'), 'postcode resolver missing');
  assert.ok(html.includes('OpenStreetMap'), 'OSM attribution missing');
  assert.ok(html.includes('loadOSM') && html.includes('genRW'), 'twin loader/rasteriser missing');
});

test('real-place hardening: native bridge, mirror ladder, query fallback, cache', () => {
  assert.ok(html.includes('TwinBridge'), 'TwinBridge JS channel missing');
  const mirrors = (html.match(/api\/interpreter/g) || []).length;
  assert.ok(mirrors >= 4, `expected >=4 Overpass mirrors, found ${mirrors}`);
  assert.ok(html.includes('overpass.private.coffee') && html.includes('lz4.overpass-api.de'), 'extra mirrors missing');
  assert.ok(html.includes('wbc-raw2|'), 'IndexedDB raw-pack cache missing');
  assert.ok(html.includes('for(const R of[300,450])'), 'auto-expand ladder missing');
  assert.ok(html.includes('widened to '), 'widened-radius banner note missing');
  assert.ok(html.includes('spawnMoved'), 'spawn relocation missing');
  assert.ok(html.includes('RW.marker'), 'postcode marker pole missing');
  assert.ok(html.includes('the pole marks the postcode'), 'spawn-moved banner note missing');
  assert.ok(html.includes('(RW?40:24)') && html.includes('(RW?120:62)'), 'twin-mode fog bump missing');
  assert.ok(html.includes('[[200,1],[200,0],[160,0],[120,0]]'), 'radius/query fallback ladder missing');
  assert.ok(!html.includes('around:'), 'expensive around: query still present');
});
