# M2 Terrain Benchmark

**Engine:** `p2w-terrain-v2`  
**Measured:** 2026-12-11  
**Machine:** Windows 11 · RTX 4070 Laptop 8 GB · 32 GB RAM  
**Python:** 3.14.0  
**Raw data:** `m2-terrain.json`

## Method

`scripts/benchmark_terrain.py` builds the same three benchmark cases with `build_terrain` at 97×97, 129×129 and 193×193. Each case uses a fixed TerrainSpec and WaterSpec:

| Case | Preset | Size | Relief | Water |
|---|---|---:|---:|---|
| Alpine Range | mountains | 1200 m | 380 m | river |
| Desert Canyon | canyon | 900 m | 210 m | river |
| Lake Island | island | 900 m | 140 m | sea + river + lake |

The timer covers the full engine pipeline: shape generation, hydraulic and thermal erosion, priority-flood/D8 hydrology, normalization, water-level selection, normals, curvature, masks and river extraction. It does **not** include JSON serialization, base64 encoding, the Three.js preview or ZIP export.

Conditions and limits:

- One run per case; no warm-up run is discarded.
- Same process, in the order 97 → 129 → 193 for each case.
- Pure Python. No NumPy, no Rust, no GPU for terrain generation.
- Single machine. These numbers are not a comparison with other hardware.
- The M2 engine does substantially more work than the M0/M1 97×97 preview. Do not compare these totals with the old preview build times as if they were the same workload.

## Full results

| Case | Grid | Triangles | Total | Terrain | Erosion | Hydrology | Analysis | Rivers | Water |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Alpine Range | 97² | 18,432 | 716 ms | 375 | 286 | 20 | 30 | 3 | river |
| Alpine Range | 129² | 32,768 | 1,187 ms | 626 | 463 | 38 | 54 | 3 | river |
| Alpine Range | 193² | 73,728 | 2,586 ms | 1,399 | 957 | 93 | 123 | 3 | river |
| Desert Canyon | 97² | 18,432 | 707 ms | 412 | 235 | 23 | 30 | 3 | river |
| Desert Canyon | 129² | 32,768 | 1,315 ms | 738 | 464 | 41 | 65 | 3 | river |
| Desert Canyon | 193² | 73,728 | 2,771 ms | 1,614 | 946 | 78 | 118 | 3 | river |
| Lake Island | 97² | 18,432 | 657 ms | 393 | 204 | 20 | 31 | 3 | sea_and_lake |
| Lake Island | 129² | 32,768 | 1,164 ms | 657 | 408 | 34 | 52 | 3 | sea_and_lake |
| Lake Island | 193² | 73,728 | 2,664 ms | 1,411 | 1,008 | 90 | 126 | 3 | sea_and_lake |

Stage columns are milliseconds from the engine's own `stage_ms`. The total can differ from the sum of stages by 1–3 ms of unassigned overhead.

## Default grid (129×129)

| Case | Total | Share of total in erosion | Hydraulic droplets | River threshold |
|---|---:|---:|---:|---:|
| Alpine Range | 1,187 ms | 39.0% | 9,152 | 41.6 |
| Desert Canyon | 1,315 ms | 35.3% | 9,152 | 41.6 |
| Lake Island | 1,164 ms | 35.1% | 9,152 | 41.6 |

Erosion is the largest individual stage after terrain shaping. Hydrology is 34–41 ms because it operates on a 16,641-cell grid with priority-flood and D8 routing.

## Scaling

| Case | 97² → 129² | 129² → 193² |
|---|---:|---:|
| Alpine Range | 1.66× | 2.18× |
| Desert Canyon | 1.86× | 2.11× |
| Lake Island | 1.77× | 2.29× |

The cell counts scale by 1.77× (97² → 129²) and 2.24× (129² → 193²). The measured time growth is close to the cell growth, which is consistent with the per-cell loops in shaping, erosion analysis, normals and masks. This is an observation from one run; it is not a complexity proof.

## Caveats

- Single-run timings are sensitive to CPU frequency, background work and thermal state.
- The benchmark cases are standard cases for the engine, not the three portfolio samples. Sizes and relief differ from the AI samples.
- Material-movement values in the raw JSON are scaled estimates, not surveyed volumes and not net erosion. They are not used as a performance metric.
- The 193×193 grid is supported by the engine but is not the default preview resolution.
- No NumPy or Rust baseline exists. This file is the pure-Python baseline for any future optimization.

## Reproduce

```bash
cd ..  # repository root
.venv/Scripts/python.exe scripts/benchmark_terrain.py \
  --resolutions 97 129 193 \
  --json portfolio/benchmarks/m2-terrain.json
```

The command prints one line per row and writes the raw JSON shown in this report.
