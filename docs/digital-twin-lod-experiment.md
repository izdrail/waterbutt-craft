# Local scale experiment (not part of the v2 endpoint release)

This isolated branch adds a distance-based alternate index for large vector
fixtures. Far buildings retain their true roof plan and feature identity, but
omit walls. Far vector roads use one quad per source segment within each
render district; draping detail remains near the camera. Terrain remains at
full detail. Both alternatives share position and metadata buffers. The
prototype is opt-in via the local fixture and not enabled on `/v2`.

The tile planner consumes a versioned Worldpack manifest and ranks intersecting
feature bounds, not tile squares. Requests are limited per plan, revision
changes evict prior tile keys, and a crossing feature stays visible even if
its owner tile square is offscreen. This is a tested planning primitive only:
it is not wired to network retrieval, cancellation, eviction/disposal, or any
production API. Actual streaming is still required.

## Paired software WebGL run

Same viewport and SwiftShader protocol as the existing benchmark, 20,000 road
segments per workload, one run per condition. Control and experiment were run
separately in the same checkout. `WBC_LOD=1` opts the benchmark into overview
indices.

| Buildings | Ready, off / on | Animation frame p50, off / on | p95, off / on | Last visible triangles, off / on |
| ---: | ---: | ---: | ---: | ---: |
| 1,000 | 595 / 542 ms | 33 / 33 ms | 33 / 50 ms | 13,568 / 13,568 |
| 10,000 | 721 / 743 ms | 83 / 83 ms | 167 / 117 ms | 230,730 / 141,670 |
| 50,000 | 2,319 / 2,382 ms | 233 / 233 ms | 483 / 417 ms | 1,258,784 / 619,230 |

The 50k all-overview index represents 832,204 triangles vs 1,606,192 at full
detail. Its 55.1 MB transfer buffers include both index sets. Fewer triangles
and a lower observed tail did not improve median frame time in this sample.
The draw-call cost remains high; this does not meet the 30 FPS target or solve
streaming. Next: load only viewport tiles, cap active district budgets, then
measure again on desktop and integrated GPUs under a fixed camera trace.

```sh
node --test test/digital-twin.test.mjs
node test/browser/digital-twin-benchmark.cjs
WBC_LOD=1 node test/browser/digital-twin-benchmark.cjs
```
