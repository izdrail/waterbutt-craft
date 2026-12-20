# E8 3PN: offline real-geography acceptance

This review fixture tests the real data shape without reaching Overpass, EA
or a hosted game. It is not proof of feed recovery, fresh LiDAR height
measurement, hardware performance, or production readiness. It does not
include rainfall, harvesting, flood, catchment or private property information.

## Inputs and attribution

- OpenStreetMap contributors (ODbL 1.0): [Geofabrik Greater London extract,
  2026-12-19](https://download.geofabrik.de/europe/united-kingdom/england/greater-london/greater-london-261219.osm.pbf).
  Replication timestamp `2026-12-19T21:20:56Z`; 131,167,491 bytes;
  SHA-256 `b2cd6e1f2d3df82020f627e9980a1566026702bb7d2b07b7819a0f97d63d6236`.
  [OpenStreetMap copyright and licence](https://www.openstreetmap.org/copyright).
  The fixture keeps complete matching ways and an allowlist of tags. It
  does not include address, mapper or property assessment fields. This is
  not an exhaustive map completeness check; the test adapter omits relations
  and non-rendered point features.
- [Postcodes.io observation](https://api.postcodes.io/postcodes/E8%203PN):
  E8 3PN, England, latitude 51.540599 and longitude -0.057461. The harness
  pins these public coordinates for the offline run; it does not re-query.
- Terrain: retained copy of the existing public Worldpack `wbc-world/1.3`
  E8 3PN 800 m response generated `2026-12-19T06:48:06Z`, SHA-256
  `d5aa244810200349c96f2e885272b6bc5d6ec7dbc20dad1508a30a2f104f20b4`.
  No coordinate or height from the cached building rasters is reused. The
  harness uses only the quantized 1 m terrain elevations plus void flags,
  cropped around the same postcode. No DSM was available. The bounded EA
  check returned HTTP 429; no retry was made.
  [Environment Agency Composite DTM 1 m](https://environment.data.gov.uk/dataset/13787b9a-26a4-4775-8523-806d13af58fc).
  Contains Environment Agency information © Environment Agency copyright
  and/or database right 2022, Open Government Licence v3.0.

Do not add source or derived map payloads to the repository. Keep captures
local; review attribution and any ODbL redistribution requirements before
publishing a derived data download. The two screenshots are review evidence,
not a feature-data export.

## Reproduce

Use the separate local Worldpack branch at `4f2ebe98e0edc6a7fa7557f900f97f248b02e625`
and the game review branch. Prepare the Worldpack development environment as
its README describes, plus Python `osmium==4.4.0` (tested with shapely 2.1.2,
pyproj 3.7.1 and NumPy 2.2.6). Install the game's existing Reddit-only test
packages with `npm --prefix reddit ci`; no application dependency was added.
Supply the two pinned input files above and a new output directory:

```sh
PYTHONPATH=/path/to/worldpack PYTHONDONTWRITEBYTECODE=1 \
  /path/to/worldpack/.venv/bin/python test/browser/replay_e8_acceptance.py \
  --pbf /path/to/greater-london-261219.osm.pbf \
  --terrain /path/to/captured-e8-pack.json --out /tmp/wbc-e8-replay
WBC_REPLAY_DIR=/tmp/wbc-e8-replay WBC_SCREENSHOTS=/tmp/wbc-e8-review \
  node test/browser/digital-twin-e8-replay.cjs
```

The harness pins input hashes, replaces only data acquisition in its process,
and calls the actual Worldpack raster, manifest and tile handlers. Chrome
replays those exact response files and intercepts all requests; production
is not contacted. Expected Worldpack revision:
`7450efbab5e788a756cdc698cf22c29408f7e5701fb5a9196a6516bc036e1ca9`.

## Observed acceptance result

15 tiles contained 185 building footprints, 123 roads and 117 paths in the
400 m window, totalling 102,311 raw vector bytes. Building heights were 136
OSM-level estimates and 49 default estimates. The first view loaded 12 tiles
and 178 building footprints; after panning it displayed 6 active tiles.
Chrome rendered 3D and 2D, selected real OSM way `303057149`, displayed the
estimated-height source and left unprovided assessments unavailable, with no
page errors. These measurements are from local software WebGL, not hardware FPS.

Ready for draft review: default-off vector module, guarded local relay,
versioned cache and viewport logic, unit tests, synthetic regression, and this
real-geography replay. Keep frontend and the private Worldpack review paired
but separate from already-merged PR #4. Before any public use of the new
vector feed, verify fresh upstream ingestion and the DSM measurement path,
settle cache eviction and request rates plus attribution, and measure on
real hardware. None of those gates is waived by the replay.
