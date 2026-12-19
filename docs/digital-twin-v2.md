# Water-butt Craft digital twin v2: local preview

Start from the repo root:

```sh
python3 -m http.server 3000 --bind 127.0.0.1 --directory assets/game
```

For a local static-server test open `http://localhost:3000/?place=E8%203PN&twin=2`. The
browser image maps **`/v2`** to a dedicated postcode entry, or loads a saved link
such as `/v2?place=E8%203PN` directly into the preview. `/v2/` also serves the same game document without a redirect. **Change postcode** returns to the dedicated entry and
**Back to game** opens `/`. On the hosted origin, adding `twin=2` to `/` does
nothing. The root game, Android bridge, stores and save format are unchanged.
The browser service worker caches v2 assets on demand and keeps the root
navigation cache separate from v2 responses, including post-rollback errors. A compatibility rollback serves the exact prior NPC HTML for both v2 spellings instead of a 404 or redirect, protecting existing v9 caches.
Devvit strips the v2 boot path; its generated files match the baseline.

Python's static server does not implement the `/v2` alias. To exercise the
exact browser route, use `docker build -t waterbutt-local .` and
`docker run --rm -p 127.0.0.1:3000:80 waterbutt-local` instead.

## What is included

- Orthographic 2D plan and perspective 3D from the same postcode scene; touch/mouse orbit, pan and zoom, keyboard controls, and a property list shortcut (**Next building**). A lost or unavailable *preview* WebGL context uses an independent Canvas 2D source map with navigation back to the game. The legacy game itself still requires WebGL to start.
- One existing pack load per ordinary cached visit, not a new tile or property feed. Pack terrain uses the available EA-derived 1 m elevation cells with a 4 m rendering grid; the cell masks supply water, roads and paths. Voxel outlines are grouped by contiguous cells with matching roof level and material. These visual regions can merge adjacent structures or split a building. Do not interpret the preview count as a census or its raster areas as surveys.
- When the existing fallback already loads raw OSM ways, the preview retains their unrounded outlines, identifiers and height tags and drapes roads on the flat substitute terrain. The geometry builder supports holes and MultiPolygon, but the legacy fallback only queries ways. A height tag or levels is not a LiDAR measurement. No geographic address or confidence is guessed.
- Shared shaders switch between standard, digital twin, elevation and data coverage without rebuilding geometry or requesting data. Contours are scene-relative. The digital twin supports a timed scan; the camera tour reveals actual terrain, structures and roads before moving to a mapped structure. Reduced-motion preferences disable scans and automatic tours.
- Live rendering is predominantly on demand. A worker builds indexed district and layer buffers and transfers typed arrays. Three.js frustum culls district meshes; only one additional geometry is produced for a selected outline. Closing the preview disposes GPU buffers/materials and the renderer, terminates the worker and removes listeners. The existing game render is paused while the preview is open.

## Data and release gaps

The current pack does not export original vectors, per-building LiDAR confidence or IDs, or raw DSM, and has no protected property/assessment, rainfall, catchment, or flood contract. Unsupported modes are labelled and disabled. No Storm Lab value is used as real-world risk. Exact vector join and roof data need an additive Worldpack contract; dynamic assessments should come from an agreed data source, separately from static geographic tiles. Cross-repo implementation, enabling by default, and APK/Reddit delivery are outside this preview.

District culling is not viewport-based network loading. True city-scale operation still needs streaming, distance-based LOD, a stable source feature index, and hardware profiling. The existing pack service covers England and limits each square to 800 m; do not load experimental city data into that server to exercise the renderer.

See [discovery](digital-twin-discovery.md) and [benchmark](digital-twin-benchmarks.md).

## Verification

```sh
node --test test/*.test.mjs
npm --prefix reddit ci
npm --prefix reddit test
WBC_SCREENSHOTS=/tmp/wbc-v2-proof node test/browser/digital-twin.cjs
WBC_OSM=1 node test/browser/digital-twin.cjs
WBC_PACK=/tmp/worldpack.json WBC_SCREENSHOTS=/tmp/wbc-v2-real node test/browser/digital-twin.cjs
node tool/benchmark-digital-twin.mjs /tmp/worldpack.json
node test/browser/digital-twin-benchmark.cjs
```

Browser verification needs Chrome (`CHROME_PATH` can override) and the existing Reddit Playwright dependency. An optional captured pack must be kept outside git; default entity and postcode responses in the browser test are controlled fixtures. The raw Worldpack payload used for visual validation is not part of the deliverable.

This draft passed the 46 Node game tests, 17 Devvit build/unit tests, and local
real-WebGL checks for the captured Worldpack and controlled OSM data on desktop
and touch layouts. The legacy Devvit mobile touch-scroll test reproduced the
same failure on baseline and branch; generated Devvit outputs compared
byte-for-byte. Native Android and an exact container image rebuild are not
certified by this test run.
