# Local Worldpack vector and viewport integration

This is an engineering experiment separate from the hosted `/v2` preview. It
accepts a versioned scene from a locally checked-out Worldpack vector branch
only when both the game is reached through loopback and `vectors=1` is set.
The production flag, serving sites and backend remain unchanged.

Start the private local Worldpack checkout separately:

```sh
WORLDPACK_ENABLE_VECTOR_PREVIEW=1 uvicorn worldpack.main:app --host 127.0.0.1 --port 8000
```

Start the game checkout's local-only relay:

```sh
python3 tool/serve-twin-vectors.py --port 3000
```

Open `http://127.0.0.1:3000/v2?place=E8%203PN&vectors=1`. The relay forwards only
the versioned vector GET to a fixed loopback URL; it doesn't relay credentials,
access unknown hosts, follow redirects, or store payloads. Using a same-origin
relay avoids Chrome's local-network CORS prompt. No hosted script can enable
this backend route with its query parameters. The existing postcode load still
gets the configured raster pack, so the vector manifest must match the pack's
postcode, size, BNG origin, EPSG:27700 and local east/south axes. A mismatch or
unavailable manifest falls back to the existing raster scene. A first local
manifest for an uncached area may take up to a minute and can fall back safely.

After validation, only the visible building and road/path data is replaced
from revision-pinned vector tiles. Terrain and the existing water raster are
kept. One worker receives the terrain arrays once; each tile request sends only
its feature data to that worker. The viewport keeps at most 12 selected tiles
with up to 3 simultaneous fetch/geometry jobs. Out-of-view requests are
cancelled or discarded, and their installed GPU geometry is disposed on
eviction or close. Shapes crossing districts are selected using true manifest
feature bounds. At overview scale the visible tile budget can leave parts of
the wider area unloaded; the status reports active tiles rather than implying
full coverage. A failed tile is reported; reopen to retry a changed snapshot.
The inspector carries original OSM feature IDs, exact clipped geometry where
applicable, and building-height provenance (LiDAR-derived, tagged or estimated).
Rendered base elevation is a terrain-grid sample, not a measured property value.

## Offline reproducible verification

```sh
node --test test/vector-stream.test.mjs
WBC_PYTHON=/path/to/worldpack/.venv/bin/python \
WBC_WORLDPACK_SOURCE=/path/to/worldpack \
WBC_SCREENSHOTS=/tmp/wbc-vectors \
node test/browser/digital-twin-vectors.cjs
```

This boots the actual local FastAPI handlers and separate same-origin game
relay, substituting only public-data acquisition with deterministic synthetic
geometry. The test exercises a matching 800 m raster and vectors, actual
Chrome rendering, outer contours and courtyard holes, panning under the tile
budget, a measured/estimated source inspector, and fallback when the raster
origin differs by 1 m. It makes no real public geodata calls and does not
publish the synthetic payload. Long-session hardware GPU behavior, city-scale
network delivery, real-property assessment, flood modelling and catchments
remain unverified and are not enabled.

Sample local run (synthetic geometry, software-WebGL 1200 × 780): 43 tiles in
manifest, 12 first-view tiles (75,872 raw JSON bytes), 204 loaded footprint
regions, 82 draw calls and 93,736 visible triangles. The first view took
8.8 seconds including game boot, synthetic data preparation and worker work.
After panning, 12 tiles remained active and 21 unique tiles had been requested
in total. The rendered viewport used 32 draw calls and 26,082 triangles after
panning. Chrome tracked 82 geometries initially and 85 after that pan. This
single measurement is not a long-session memory claim or a hardware FPS test.

## Longer-pan check and real-source limitation

`WBC_LONG_PAN=1` runs 14 alternating gestures, returning to the same home
camera afterward. On one software-WebGL run the gestures took 19.0 s (308
sampled browser animation frames, 66.6 ms p50 and 116.7 ms p95). A bounded
in-memory JSON tile cache eliminated repeated network fetches when revisiting
recent viewports: 9 tile requests during that run versus 211 in the equivalent
trace before caching. There was one manifest request, up to 12 resident tiles,
and 30 cached vector payloads totalling 177,785 JSON bytes afterward (cap 36
payloads or 3 MiB). Chrome's geometry count at the home camera was 87 before
and 91 after; observed peak was 96. This is a short session, not a memory
stability or hardware benchmark. Default Chrome's GPU report identifies
SwiftShader and this environment has no hardware graphics device.

One bounded live-data check for public E8 3PN (400 m) was attempted through the
local Worldpack branch. Geocoding succeeded, but its Overpass mirrors returned
an HTTP 502 or malformed server-error pages, and the existing browser
fallback mirror timed out. No complete OpenStreetMap result was available, so
the pipeline did not attempt EA LiDAR or produce a real vector snapshot. The
synthetic integration and the live raster preview are not substitutes for
this source validation. No new provider or production request route was added.

See [E8 offline real-geography acceptance](digital-twin-e8-acceptance.md) for
pinned inputs, attribution, the reproducible replay and its release limits.
