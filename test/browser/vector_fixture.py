"""Serve deterministic inputs through the real local Worldpack code; never use Internet."""
import tempfile
from pathlib import Path

import numpy as np
import uvicorn
from shapely.geometry import LineString, Polygon
from worldpack import config, main

cache = tempfile.TemporaryDirectory(prefix="wbc-vector-fixture-")
main.PACK_CACHE_DIR = Path(cache.name) / "pack"
main.VECTOR_CACHE_DIR = Path(cache.name) / "vector"
main.VECTORS_ENABLED = True
main.DISABLED = False


def collect(postcode, size):
    west, north = 500000, 200000
    buildings, roads = [], []
    for j, z in enumerate(range(15, size - 32, 31)):
        for i, x in enumerate(range(10, size - 32, 29)):
            pts = [(x, z), (x + 15, z), (x + 16, z + 14), (x + 3, z + 16)]
            hole = [(x + 6, z + 4), (x + 10, z + 4), (x + 10, z + 9), (x + 6, z + 9)]
            poly = Polygon([(west + a, north - b) for a, b in pts],
                           holes=[[(west + a, north - b) for a, b in hole]])
            src = "ea-lidar-dsm-dtm" if (i + j) % 3 else "default-estimate"
            buildings.append(dict(id=f"way/{1 + i + 100 * j}", polygon=poly,
                                  height_m=6 + (i + j) % 8 if src.startswith("ea") else 6,
                                  provenance="lidar" if src.startswith("ea") else "estimate",
                                  height_source=src, commercial=False))
        roads.append((LineString([(west + 2, north - z - 22), (west + size - 2, north - z - 20)]), {"highway": "residential"}))
    grid = np.indices((size, size))
    dtm = (24 + 4 * np.sin(grid[0] / 40) * np.cos(grid[1] / 47)).astype(np.float32)
    return dict(postcode=postcode, size=size, centre=(west + size // 2, north - size // 2), dtm=dtm,
                dtm_transform6=(1., 0., west, 0., -1., north), buildings=buildings, highways=roads,
                waterways=[], water_polys=[], trees=[], lidar_attribution=config.EA_ATTRIBUTION)


main._collect = collect
uvicorn.run(main.app, host="127.0.0.1", port=8000, access_log=True)
