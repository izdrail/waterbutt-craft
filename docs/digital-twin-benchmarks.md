# Digital twin v2: benchmark snapshot

## Method

Node 22.24.0 on Linux x64 and headless Chrome with ANGLE/SwiftShader CPU graphics, 1280 × 800, DPR 1. The synthetic workload has irregular five-corner footprints of differing heights and 20,000 source line segments per row. No production load, screenshots or fixture data are needed to run the benchmark. Node measures geometry build time and transfer buffer sizes; browser ready time runs from clicking the entry until the first rendered scene. Browser frame samples come from the first 36 animation-frame callbacks during the tour, with the first six excluded. At that point the camera and layer visibility change; reported draw calls are observed visible calls, not total batches.

| Buildings | Geometry build | Browser ready | Batches | Triangles, full scene | Transfer buffers | Draw calls, browser p50/max | Tour frame time p50/p95 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 132 ms | 555 ms | 97 | 107,112 | 3.63 MB | 34 / 34 | 33 / 33 ms |
| 10,000 | 443 ms | 729 ms | 192 | 419,032 | 14.11 MB | 61 / 118 | 67 / 150 ms |
| 50,000 | 1,613 ms | 2,157 ms | 972 | 1,606,192 | 53.91 MB | 519 / 562 | 200 / 767 ms |

The 10k and 50k cases miss the 30 FPS target in this software renderer; 50k is not production-ready. Hardware desktop/integrated/mobile FPS and long-session memory have not been certified. Geometry buffers do not account for peak worker JS allocations or GPU memory. Treat the table as a reproducible snapshot, not a hardware claim. Next steps: explicit viewport/distance budgets and tile streaming, geometric LOD and broader GPU and session profiling before enabling outside loopback.

Actual captured E8 3PN, 800 m: 119,744 bytes pack JSON, 100% DTM coverage reported by upstream, 768 upstream building entries, and 580 selectable raster regions (regions are not buildings). Opening desktop view rendered 180 calls / roughly 305k visible triangles at 1280 × 800; the 390 × 844 mobile-shaped viewport rendered 157 calls / roughly 278k visible triangles. These are single-frame counts, not FPS. The captured payload stays outside git.

## Transfer accounting

Byte counts are from local files. Gzip numbers are the sum of gzip per resource, not production response headers, and count the shared Three.js resource once. The GLSL line is the shader string bytes already included in preview JS, not an extra resource.

| Resource | Raw bytes | Gzip bytes |
| --- | ---: | ---: |
| Preview JavaScript (including worker and shader module) | 34,748 | 13,432 |
| GLSL source, included above | 1,578 | — |
| Preview CSS | 4,472 | 1,583 |
| Vendored Three.js r128, already present | 603,445 | 149,992 |
| Normal game core HTML + NPC JS + Three.js | 692,882 | 185,162 |
| Captured E8 3PN JSON | 119,744 | 88,977 |
| Core + preview + geospatial response | 851,846 | 289,154 |

The estimated total counts core gameplay files, the lazy preview and one pack response. It excludes HTTP overhead, icons, service worker/manifest and local browser cache effects. It is not a claim that initial transfer fits 100 KB.
