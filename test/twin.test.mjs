// Runtime tests of the real-place digital-twin builder (loadOSM/genRW) with
// mocked postcodes.io + Overpass: projection, rasterisation, road stamping,
// water, trees, materials, spawn finding, native TwinBridge path, query
// fallback ladder and the pack cache.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { gzipSync } from 'node:zlib';

const html = readFileSync(new URL('../assets/game/index.html', import.meta.url), 'utf8');
const block = html.split('const RWQ=')[1].split('const K=(x,y,z)=>')[0].replace(/^/, 'const RWQ=');

const LAT = 51.6, LON = -0.4;
const sq = (la, lo, d) => [
  { lat: la - d, lon: lo - d }, { lat: la - d, lon: lo + d },
  { lat: la + d, lon: lo + d }, { lat: la + d, lon: lo - d }, { lat: la - d, lon: lo - d }];
const overpass = { elements: [
  { type: 'way', tags: { building: 'house', 'building:levels': '2' }, geometry: sq(LAT, LON, 0.00005) },
  { type: 'way', tags: { highway: 'residential' }, geometry: [{ lat: LAT, lon: LON - 0.001 }, { lat: LAT, lon: LON + 0.001 }] },
  { type: 'way', tags: { natural: 'water' }, geometry: sq(LAT + 0.0008, LON, 0.00008) },
  { type: 'node', tags: { natural: 'tree' }, lat: LAT - 0.0008, lon: LON - 0.0008 },
]};

function makeSandbox({ fetchImpl, bridge } = {}) {
  const kv = new Map();
  const sandbox = {
    location: { search: '?place=TE1%201ST' }, window: {},
    URLSearchParams, AbortController, AbortSignal, TextDecoder, console, JSON,
    atob, DecompressionStream, Blob, Response,
    setTimeout, clearTimeout, queueMicrotask,
    fetch: fetchImpl || (async () => { throw new Error('unexpected fetch'); }),
    idb: async () => ({
      transaction: (s, mode) => {
        const tx = { oncomplete: null, onerror: null };
        tx.objectStore = () => ({
          get: (k) => { const r = { onsuccess: null, onerror: null, result: kv.get(k) };
            queueMicrotask(() => r.onsuccess && r.onsuccess()); return r; },
          put: (v, k) => { kv.set(k, v); queueMicrotask(() => tx.oncomplete && tx.oncomplete()); return {}; },
        });
        return tx;
      },
    }),
    __kv: kv, __calls: [],
  };
  if (bridge) sandbox.TwinBridge = bridge(sandbox);
  vm.createContext(sandbox);
  vm.runInContext(block, sandbox);
  return sandbox;
}
const postcodeResp = { result: { latitude: LAT, longitude: LON, postcode: 'TE1 1ST', admin_district: 'Testshire' } };
const fetchOk = (sandbox) => async (u) => {
  sandbox.__calls.push(u);
  if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
  if (u.includes('/api/interpreter')) return { ok: true, status: 200, json: async () => overpass };
  throw new Error('unexpected fetch ' + u);
};

test('loadOSM builds the twin arrays from postcode + OSM data', async () => {
  const s = makeSandbox(); s.fetch = fetchOk(s);
  const w = await s.loadOSM('TE1 1ST');
  assert.equal(w.addr, 'TE1 1ST · Testshire');
  assert.equal(w.nb, 1);
  assert.equal(w.trees.length, 1);
  const c = w.oz * w.size + w.ox;
  assert.ok(w.btop[c] >= 4 && w.btop[c] <= 25);
  assert.equal(w.bmat[c], 3);
  assert.ok([...w.surface].includes(25) && [...w.surface].includes(22));
  assert.equal(w.surface[w.oz * w.size + w.ox + 40], 25);
  assert.ok(s.__calls.some(u => u.includes('api.postcodes.io')));
  assert.ok(s.__calls.some(u => decodeURIComponent(u).includes('way["building"](')), 'bbox building query sent');
});

test('genRW emits wall/roof/road/water blocks; spawn avoids buildings', async () => {
  const s = makeSandbox(); s.fetch = fetchOk(s);
  const w = await s.loadOSM('TE1 1ST');
  const W = new Map(), treelog = [];
  const K = (x, y, z) => ((x + 65536) * 131072 + (z + 65536)) * 64 + (y + 16);
  Object.assign(s, { W, K, set: (x, y, z, t) => W.set(K(x, y, z), t), __w: w,
    tree2: (x, y, z, h) => treelog.push([x, y, z, h]), hs: 1, rnd: () => 0.5 });
  vm.runInContext('RW = __w; genRW(0,0); genRW(2,0); genRW(0,5)', s);
  const top = w.btop[w.oz * w.size + w.ox];
  assert.equal(W.get(K(0, 1, 0)), 3);
  assert.equal(W.get(K(0, top, 0)), 4);
  assert.equal(W.get(K(40, 0, 0)), 25);
  assert.equal(W.get(K(0, 0, 88)), 2);
  assert.equal(W.get(K(0, 1, 88)), 22);
  const sp = s.findSpawnOSM(w);
  const cell = (sp.sz + w.oz) * w.size + (sp.sx + w.ox);
  assert.equal(w.btop[cell], 0);
  assert.notEqual(w.surface[cell], 22);
});

test('native TwinBridge is preferred over WebView fetch when present', async () => {
  const bridged = [];
  const s = makeSandbox({
    fetchImpl: fetchOk(null) && undefined,
    bridge: (sb) => ({ postMessage: (m) => {
      const { id, url } = JSON.parse(m); bridged.push(url);
      const body = url.includes('postcodes.io') ? JSON.stringify(postcodeResp) : JSON.stringify(overpass);
      setTimeout(() => sb.window.__twinCb(id, { status: 200, body }), 0);
    } }),
  });
  s.fetch = async () => { throw new Error('WebView fetch must not be used'); };
  const w = await s.loadOSM('TE1 1ST');
  assert.equal(w.nb, 1);
  assert.ok(bridged.some(u => u.includes('api.postcodes.io')));
  assert.ok(bridged.some(u => u.includes('/api/interpreter')));
});

test('falls back to trimmed query at smaller radius when full query fails', async () => {
  const s = makeSandbox();
  s.fetch = async (u) => {
    s.__calls.push(u);
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    if (decodeURIComponent(u).includes('natural')) throw new Error('HTTP 500');
    return { ok: true, status: 200, json: async () => overpass };
  };
  const w = await s.loadOSM('TE1 1ST');
  assert.equal(w.nb, 1);
  assert.equal(w.size, 2 * 200 + 8, 'pack sized to the 200m trimmed fallback');
  const ov = s.__calls.filter(u => u.includes('/api/interpreter'));
  assert.ok(ov.length > 4, 'retried across mirrors before degrading');
  assert.ok(!decodeURIComponent(ov.at(-1)).includes('natural'), 'final query trimmed');
}, { timeout: 30000 });

test('a loaded twin is cached in IndexedDB for a week (offline revisit)', async () => {
  const s = makeSandbox(); s.fetch = fetchOk(s);
  await s.loadOSM('TE1 1ST');
  const before = s.__calls.filter(u => u.includes('/api/interpreter')).length;
  const w2 = await s.loadOSM('TE1 1ST');
  const after = s.__calls.filter(u => u.includes('/api/interpreter')).length;
  assert.equal(after, before, 'second load served from cache');
  assert.equal(w2.nb, 1);
});

test('postcode lookup failure is a readable error', async () => {
  const s = makeSandbox();
  s.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  await assert.rejects(() => s.loadOSM('NOPE'), /Postcode lookup failed/);
});

const bway = (i) => { const la = LAT + 0.0001 * (i % 5), lo = LON + 0.0001 * ((i / 5) | 0);
  return { type: 'way', tags: { building: 'house' }, geometry: sq(la, lo, 0.00003) }; };
const packWith = (n) => ({ elements: Array.from({ length: n }, (_, i) => bway(i)) });
const bbOf = (R) => { const dLa = R / 110540, dLo = R / (111320 * Math.cos(LAT * Math.PI / 180));
  return (LAT - dLa).toFixed(6) + ',' + (LON - dLo).toFixed(6) + ',' + (LAT + dLa).toFixed(6) + ',' + (LON + dLo).toFixed(6); };

test('auto-expands 200 -> 300m when fewer than 10 buildings are mapped', async () => {
  const s = makeSandbox();
  s.fetch = async (u) => {
    s.__calls.push(u);
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    const bb = decodeURIComponent(u).match(/way\["building"\]\(([^)]+)\)/)[1];
    if (bb === bbOf(200)) return { ok: true, status: 200, json: async () => packWith(2) };
    if (bb === bbOf(300)) return { ok: true, status: 200, json: async () => packWith(15) };
    throw new Error('unexpected bbox ' + bb);
  };
  const w = await s.loadOSM('TE1 1ST');
  assert.equal(w.nb, 15, 'expanded pack wins');
  assert.equal(w.size, 2 * 300 + 8, 'pack sized to the widened 300m radius');
  assert.equal(w.widened, 300, 'widened radius recorded for the banner');
  assert.ok(!s.__calls.some(u => decodeURIComponent(u).includes(bbOf(450))), 'stops expanding once >=10 buildings');
});

test('no widening when the 200m pack already has enough buildings', async () => {
  const s = makeSandbox();
  s.fetch = async (u) => {
    s.__calls.push(u);
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    return { ok: true, status: 200, json: async () => packWith(12) };
  };
  const w = await s.loadOSM('TE1 1ST');
  assert.equal(w.nb, 12);
  assert.equal(w.size, 2 * 200 + 8);
  assert.ok(!w.widened, 'no widening note');
  assert.equal(s.__calls.filter(u => u.includes('/api/interpreter')).length, 1, 'single Overpass call');
});

test('spawn relocates next to far-away houses; postcode keeps a marker pole', async () => {
  const s = makeSandbox();
  const far = Array.from({ length: 12 }, (_, i) => {
    const la = LAT + 0.0013 + 0.0001 * (i % 4), lo = LON + 0.0001 * ((i / 4) | 0);
    return { type: 'way', tags: { building: 'house' }, geometry: sq(la, lo, 0.00003) }; });
  s.fetch = async (u) => {
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    return { ok: true, status: 200, json: async () => ({ elements: far }) };
  };
  const w = await s.loadOSM('TE1 1ST');
  assert.equal(w.nb, 12);
  assert.ok(w.spawn, 'relocated spawn present');
  assert.ok(w.spawnMoved > 100, 'moved distance reported, got ' + w.spawnMoved);
  const c0 = w.size >> 1, sx = w.spawn.sx + c0, sz = w.spawn.sz + c0;
  assert.equal(w.btop[sz * w.size + sx], 0, 'spawn cell is not a building');
  assert.notEqual(w.surface[sz * w.size + sx], 22, 'spawn cell is not water');
  const bc = [sx - (c0 + 0), sz - c0];
  // nearest building should be close to the relocated spawn
  let bd = 1e9;
  for (let z = 0; z < w.size; z++) for (let x = 0; x < w.size; x++)
    if (w.btop[z * w.size + x]) { const d = (x - sx) ** 2 + (z - sz) ** 2; if (d < bd) bd = d; }
  assert.ok(Math.sqrt(bd) < 40, 'spawn sits by the houses, nearest ' + Math.sqrt(bd).toFixed(1) + 'm');
  // yaw faces the building cell the game aimed at (nearest to the postcode)
  let bx = 0, bz = 0, cd = 1e9;
  for (let z = 0; z < w.size; z++) for (let x = 0; x < w.size; x++)
    if (w.btop[z * w.size + x]) { const d = (x - c0) ** 2 + (z - c0) ** 2; if (d < cd) { cd = d; bx = x; bz = z; } }
  const dir = [bx - sx, bz - sz];
  const L = Math.hypot(...dir), face = [-Math.sin(w.spawn.yaw), -Math.cos(w.spawn.yaw)];
  assert.ok((face[0] * dir[0] + face[1] * dir[1]) / L > 0.98, 'yaw faces the houses');
  assert.ok(w.marker, 'marker pole placed');
  assert.ok(Math.abs(w.marker[0] - c0) <= 12 && Math.abs(w.marker[1] - c0) <= 12, 'marker at the postcode');
  // genRW builds the pole in the marker chunk
  const W = new Map(), K = (x, y, z) => ((x + 65536) * 131072 + (z + 65536)) * 64 + (y + 16);
  Object.assign(s, { W, K, set: (x, y, z, t) => W.set(K(x, y, z), t), __w: w,
    tree2: () => {}, hs: 1, rnd: () => 0.5 });
  vm.runInContext('RW = __w; genRW(' + ((w.marker[0] - w.ox) >> 4) + ',' + ((w.marker[1] - w.oz) >> 4) + ')', s);
  const px = w.marker[0] - w.ox, pz = w.marker[1] - w.oz;
  assert.equal(W.get(K(px, 1, pz)), 3, 'pole base');
  assert.equal(W.get(K(px, 6, pz)), 4, 'pole cap');
});

test('findSpawnOSM faces the most open direction, not a wall', async () => {
  const s = makeSandbox();
  // buildings only to the north (+z) of the centre: spawn should face south (-z), yaw ~ 0
  const far = Array.from({ length: 12 }, (_, i) => {
    const la = LAT + 0.0002 + 0.0001 * (i % 4), lo = LON + 0.0001 * ((i / 4) | 0);
    return { type: 'way', tags: { building: 'house' }, geometry: sq(la, lo, 0.00003) }; });
  s.fetch = async (u) => {
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    return { ok: true, status: 200, json: async () => ({ elements: far }) };
  };
  const w = await s.loadOSM('TE1 1ST');
  assert.ok(!w.spawn, 'houses within 40m - no relocation');
  const sp = s.findSpawnOSM(w);
  assert.ok(sp.yaw != null, 'spawn carries a facing yaw');
  const face = [-Math.sin(sp.yaw), -Math.cos(sp.yaw)];
  const c0 = w.size >> 1, sx = sp.sx + c0, sz = sp.sz + c0;
  let clear = 0;
  for (let r = 1; r <= 30; r++) {
    const x = Math.round(sx + face[0] * r), z = Math.round(sz + face[1] * r);
    if (x < 0 || z < 0 || x >= w.size || z >= w.size || w.btop[z * w.size + x]) break;
    clear = r;
  }
  assert.equal(clear, 30, 'facing direction is clear of buildings for 30m');
  // and it must beat facing the houses: north from spawn hits a building quickly
  let north = 0;
  for (let r = 1; r <= 30; r++) {
    const z = sz + r;
    if (z >= w.size || w.btop[z * w.size + sx]) break;
    north = r;
  }
  assert.ok(north < 30, 'sanity: north really is blocked');
});

// ---- worldpack (wbc-world/1 LiDAR pack) loader ----
const b64gz = (arr) => gzipSync(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)).toString('base64');
function makePack() {
  const SZ = 100, n = SZ * SZ;
  const ground = new Int16Array(n);           // flat local terrain at 0
  const surface = new Uint8Array(n).fill(1);  // grass
  const btop = new Int16Array(n), bmat = new Uint8Array(n);
  ground[55 * SZ + 50] = 5;                    // a 5m hill cell
  surface[10 * SZ + 10] = 22; ground[10 * SZ + 10] = 0;  // pond (carved)
  for (let z = 20; z < 24; z++) for (let x = 20; x < 24; x++) { btop[z * SZ + x] = 8; bmat[z * SZ + x] = 3; }
  return {
    format: 'wbc-world/1', contract: 'wbc-world/1.3', postcode: 'TE1 1ST', size: SZ,
    base_m: 21.0, origin: { easting: 500000, northing: 200000 }, y_max: 47, y0: 7,
    encoding: 'gzip+base64',
    ground: b64gz(ground), surface: b64gz(surface), btop: b64gz(btop), bmat: b64gz(bmat),
    voidmask: b64gz(new Uint8Array(n)), trees: [[40, 40, 5]],
    meta: { provenance: { terrain: 'measured (EA LiDAR DTM)', buildings: { lidar: 8, 'osm-tag': 1, estimate: 2 } },
            warnings: [], attribution: ['EA', 'OSM', 'postcodes.io'] },
  };
}
const fetchPack = (sandbox) => async (u) => {
  sandbox.__calls.push(u);
  if (u.startsWith('https://worldpack.')) return { ok: true, status: 200, json: async () => makePack() };
  if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
  if (u.includes('/api/interpreter')) return { ok: true, status: 200, json: async () => overpass };
  throw new Error('unexpected fetch ' + u);
};

test('loadWorld serves the LiDAR pack when the worldpack route answers', async () => {
  const s = makeSandbox(); s.fetch = fetchPack(s);
  const w = await s.loadWorld('TE1 1ST');
  assert.equal(w.fromPack, true);
  assert.equal(w.size, 100);
  assert.equal(w.y0, 7);
  assert.equal(w.ground[55 * 100 + 50], 5);
  assert.equal(w.surface[10 * 100 + 10], 22);
  assert.equal(w.btop[21 * 100 + 21], 8);
  assert.equal(w.bmat[21 * 100 + 21], 3);
  assert.deepEqual(w.trees, [[40, 40, 5]]);
  assert.equal(w.nb, 11, 'building count from pack provenance');
  assert.ok(!s.__calls.some(u => u.includes('postcodes.io')), 'pack path skips postcodes.io + Overpass');
});

test('pack is cached for a day (second load makes no network calls)', async () => {
  const s = makeSandbox(); s.fetch = fetchPack(s);
  await s.loadWorld('TE1 1ST');
  const n1 = s.__calls.length;
  const w = await s.loadWorld('TE1 1ST');
  assert.equal(s.__calls.length, n1);
  assert.equal(w.fromPack, true);
});

test('loadWorld falls back to the client OSM builder when the pack route fails', async () => {
  const s = makeSandbox();
  s.fetch = async (u) => {
    s.__calls.push(u);
    if (u.startsWith('https://worldpack.')) return { ok: false, status: 502, json: async () => ({}) };
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    if (u.includes('/api/interpreter')) return { ok: true, status: 200, json: async () => overpass };
    throw new Error('unexpected fetch ' + u);
  };
  const w = await s.loadWorld('TE1 1ST');
  assert.equal(w.nb, 1);
  assert.equal(w.fromPack, undefined);
  assert.ok(s.__calls.some(u => u.includes('postcodes.io')), 'client builder ran');
});

test('a malformed pack falls back to the client builder too', async () => {
  const s = makeSandbox();
  s.fetch = async (u) => {
    s.__calls.push(u);
    if (u.startsWith('https://worldpack.')) return { ok: true, status: 200, json: async () => ({ format: 'nope' }) };
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    if (u.includes('/api/interpreter')) return { ok: true, status: 200, json: async () => overpass };
    throw new Error('unexpected fetch ' + u);
  };
  const w = await s.loadWorld('TE1 1ST');
  assert.equal(w.nb, 1);
  assert.equal(w.fromPack, undefined);
});

test('a sparse pack (<10 buildings) falls back to the client builder', async () => {
  const s = makeSandbox();
  s.fetch = async (u) => {
    s.__calls.push(u);
    if (u.startsWith('https://worldpack.')) {
      const p = makePack(); p.meta.provenance.buildings = { lidar: 3, 'osm-tag': 0, estimate: 0 };
      return { ok: true, status: 200, json: async () => p };
    }
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    if (u.includes('/api/interpreter')) return { ok: true, status: 200, json: async () => overpass };
    throw new Error('unexpected fetch ' + u);
  };
  const w = await s.loadWorld('TE1 1ST');
  assert.equal(w.nb, 1);
  assert.equal(w.fromPack, undefined);
});

test('genRW renders pack terrain: real ground heights, walls from ground to top', async () => {
  const s = makeSandbox(); s.fetch = fetchPack(s);
  const w = await s.loadWorld('TE1 1ST');
  const W = new Map(), treelog = [];
  const K = (x, y, z) => ((x + 65536) * 131072 + (z + 65536)) * 64 + (y + 16);
  Object.assign(s, { W, K, set: (x, y, z, t) => W.set(K(x, y, z), t), __w: w,
    tree2: (x, y, z, h) => treelog.push([x, y, z, h]), hs: 1, rnd: () => 0.5 });
  const l0 = Math.floor(-w.ox / 16), m0 = Math.floor(-w.oz / 16);  // first chunks of the pack window
  const calls = [];
  for (let a = l0; a <= l0 + 7; a++) for (let b = m0; b <= m0 + 7; b++) calls.push(`genRW(${a},${b})`);
  vm.runInContext('RW = __w; ' + calls.join(';'), s);
  // pack cell (50,55) -> world (0,5); ground 5 -> surface block at y0+5=12
  assert.equal(W.get(K(0, 12, 5)), 1, 'grass surface at terrain height');
  assert.equal(W.get(K(0, 11, 5)), 2, 'dirt below surface');
  // building cell (21,21) -> world (-29,-29): ground 0 -> walls y 8..14, roof 15 (=7+8)
  assert.equal(W.get(K(-29, 8, -29)), 3, 'wall sits on ground');
  assert.equal(W.get(K(-29, 15, -29)), 4, 'roof at local top');
  assert.equal(W.get(K(-29, 7, -29)), 1, 'ground block below building');
  // pond cell (10,10) -> world (-40,-40): water above carved bed
  assert.equal(W.get(K(-40, 8, -40)), 22, 'water at bed+1');
  // fenestration: cell (20,22) -> world (-30,-28) has an open west face and even cx+cz -> window;
  // cell (20,21) -> (-30,-29) is exposed but odd-parity -> stays brick (pier rhythm)
  assert.equal(W.get(K(-30, 8, -28)), 6, 'exposed even-parity wall column is a window');
  assert.equal(W.get(K(-30, 8, -29)), 3, 'exposed odd-parity wall column stays a pier');
  assert.equal(W.get(K(-29, 16, -29)), 4, 'interior cells carry a roof ridge one course up');
  assert.ok(treelog.some(([x, y]) => x === -10 && y === 7), 'tree planted at terrain base y0+0');
  const sp = s.findSpawnOSM(w);
  assert.equal(sp.g0, 7 + w.ground[(sp.sz + w.oz) * w.size + (sp.sx + w.ox)], 'spawn y tracks terrain');
});

test('pack worlds relocate spawn to the houses when the centre is a field', async () => {
  const s = makeSandbox();
  s.fetch = async (u) => {
    s.__calls.push(u);
    if (u.startsWith('https://worldpack.')) {
      const p = makePack();
      const SZ = 100, n = SZ * SZ;
      const btop = new Int16Array(n), bmat = new Uint8Array(n);
      for (let z = 8; z < 12; z++) for (let x = 8; x < 12; x++) { btop[z * SZ + x] = 8; bmat[z * SZ + x] = 3; }
      p.btop = b64gz(btop); p.bmat = b64gz(bmat);  // houses ~57 cells from centre
      return { ok: true, status: 200, json: async () => p };
    }
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    if (u.includes('/api/interpreter')) return { ok: true, status: 200, json: async () => overpass };
    throw new Error('unexpected fetch ' + u);
  };
  const w = await s.loadWorld('TE1 1ST');
  assert.ok(w.spawn, 'relocated spawn set');
  assert.ok(w.spawnMoved > 20, 'moved toward the building');
  assert.equal(JSON.stringify(w.marker), '[50,50]', 'pole marks the postcode cell');
  assert.equal(w.spawn.g0, 7 + w.ground[(w.spawn.sz + w.oz) * w.size + (w.spawn.sx + w.ox)],
    'relocated spawn height tracks terrain');
  assert.equal(w.btop[(w.spawn.sz + w.oz) * w.size + (w.spawn.sx + w.ox)], 0, 'spawn cell is free');
});

test('spaceless postcodes are normalised before the pack request', async () => {
  const s = makeSandbox(); s.fetch = fetchPack(s);
  await s.loadWorld('SS120AX');
  const u = s.__calls.find(u => u.startsWith('https://worldpack.'));
  assert.ok(u.includes('postcode=SS12%200AX'), 'pack request uses the spaced form');
});

test('normPC leaves already-spaced and non-postcodes alone', async () => {
  const s = makeSandbox(); s.fetch = fetchOk(s);
  assert.equal(s.normPC('ss12 0ax'), 'SS12 0AX');
  assert.equal(s.normPC('E8 3PN'), 'E8 3PN');
  assert.equal(s.normPC('not a place'), 'not a place');
});

test('relocated spawn stands on the road side, facing the frontage', async () => {
  const s = makeSandbox();
  const far = Array.from({ length: 12 }, (_, i) => {
    const la = LAT + 0.0013 + 0.0001 * (i % 4), lo = LON + 0.0001 * ((i / 4) | 0);
    return { type: 'way', tags: { building: 'house' }, geometry: sq(la, lo, 0.00003) }; });
  const road = { type: 'way', tags: { highway: 'residential' },
    geometry: [{ lat: LAT + 0.0011, lon: LON + 0.0006 }, { lat: LAT + 0.0019, lon: LON + 0.0006 }] };
  s.fetch = async (u) => {
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    return { ok: true, status: 200, json: async () => ({ elements: [...far, road] }) };
  };
  const w = await s.loadOSM('TE1 1ST');
  assert.ok(w.spawn, 'relocated spawn present');
  const c0 = w.size >> 1, sx = w.spawn.sx + c0, sz = w.spawn.sz + c0;
  let bx = 0, bz = 0, cd = 1e9;
  for (let z = 0; z < w.size; z++) for (let x = 0; x < w.size; x++)
    if (w.btop[z * w.size + x]) { const d = (x - c0) ** 2 + (z - c0) ** 2; if (d < cd) { cd = d; bx = x; bz = z; } }
  let rx = 0, rz = 0, rd = 1e9;
  for (let z = 0; z < w.size; z++) for (let x = 0; x < w.size; x++)
    if (w.surface[z * w.size + x] == 25) { const d = (x - bx) ** 2 + (z - bz) ** 2; if (d < rd) { rd = d; rx = x; rz = z; } }
  assert.ok(rd <= 2500, 'street found near the houses');
  const dot = (sx - bx) * (rx - bx) + (sz - bz) * (rz - bz);
  assert.ok(dot > 0, 'spawn is on the street side of the houses');
  const dir = [bx - sx, bz - sz], L = Math.hypot(...dir), face = [-Math.sin(w.spawn.yaw), -Math.cos(w.spawn.yaw)];
  assert.ok((face[0] * dir[0] + face[1] * dir[1]) / L > 0.98, 'yaw faces the frontage');
});

test('cold pack: OSM fallback loads, one background retry stashes the LiDAR pack', async () => {
  const s = makeSandbox(); let packCalls = 0;
  s.fetch = async (u) => {
    s.__calls.push(u);
    if (u.startsWith('https://worldpack.')) {
      packCalls++;
      if (packCalls === 1) throw new Error('aborted: first-build budget');
      return { ok: true, status: 200, json: async () => makePack() };
    }
    if (u.startsWith('https://api.postcodes.io/')) return { ok: true, status: 200, json: async () => postcodeResp };
    if (u.includes('/api/interpreter')) return { ok: true, status: 200, json: async () => overpass };
    throw new Error('unexpected fetch ' + u);
  };
  const w = await s.loadWorld('TE1 1ST');
  assert.equal(w.fromPack, undefined, 'fell back to the OSM builder');
  assert.equal(w.nb, 1);
  await new Promise(r => setTimeout(r, 150));
  assert.equal(packCalls, 2, 'exactly one background retry');
  assert.ok(s.__kv.has('wbc-pack1|TE1 1ST'), 'pack stashed for the next visit');
  const w2 = await s.loadWorld('TE1 1ST');
  assert.equal(w2.fromPack, true, 'reload picks up the LiDAR twin');
});

test('historical postcode save cannot override the relocated building start', () => {
  const s = makeSandbox(), size = 240, c = size >> 1;
  const w = { size, fromPack: true, y0: 7, ground: new Int16Array(size * size),
    surface: new Uint8Array(size * size), btop: new Int16Array(size * size) };
  w.btop[c * size + c + 90] = 12;
  s.__w = w;
  s.__pose = { x: 0, y: 9, z: 0, yaw: Math.PI, pitch: -.1 };
  assert.equal(vm.runInContext('usablePlacePose(__w,__pose,null)', s), false);
  s.__pose.x = 75;
  assert.equal(vm.runInContext('usablePlacePose(__w,__pose,null)', s), true);
});

test('current-version exploration is preserved, but invalid and changed-world poses recover', () => {
  const s = makeSandbox(), size = 160;
  s.__w = { size, fromPack: true, y0: 7, ground: new Int16Array(size * size),
    surface: new Uint8Array(size * size), btop: new Int16Array(size * size) };
  s.__pose = { x: 0, y: 9, z: 0, yaw: 0, pitch: 0 };
  vm.runInContext('savedContext=placeContext(__w)', s);
  assert.equal(vm.runInContext('usablePlacePose(__w,__pose,savedContext)', s), true, 'deliberate current-version field exploration');
  for (const p of [{ ...s.__pose, x: NaN }, { ...s.__pose, y: -8 }, { ...s.__pose, x: 900 }]) {
    s.__bad = p;
    assert.equal(vm.runInContext('usablePlacePose(__w,__bad,savedContext)', s), false);
  }
  s.__w.y0 = 8;
  assert.equal(vm.runInContext('usablePlacePose(__w,__pose,savedContext)', s), false, 'world height basis changed');
});

test('return-to-buildings control and restore preserve edits without erasing storage', () => {
  assert.ok(html.includes('id="find-buildings"'));
  assert.ok(html.includes('await load()'));
  const loadBody = html.split('async function load(){')[1].split('if(!RWQ)load();')[0];
  assert.ok(loadBody.includes('!usablePlacePose(RW,o.P,o.placeContext)'));
  assert.ok(loadBody.includes('if(o.P&&!recover)Object.assign(P,o.P)'));
  assert.ok(loadBody.includes('if(o.edits)for(const[k,t]of o.edits)'));
  assert.ok(!loadBody.includes('clear()') && !loadBody.includes('removeItem'));
});
