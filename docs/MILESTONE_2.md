# Milestone 2 — Procedural Terrain Engine

> Milestone numbers after M3 in this dated report follow the original plan. The [roadmap board](https://github.com/users/SamuelPinoP/projects/6) now holds the plan (#43).

**Status:** Complete (2026-12-11)  
**Engine:** `p2w-terrain-v2`  
**Scope:** replace the M0/M1 preview heightfield with a deterministic terrain pipeline, while keeping the blueprint contract and the placement queries `height_at`, `slope` and `is_land`.

This milestone is about 3D terrain. The product direction also includes images, video and other media; those are later roadmap work, not part of M2.

## Goal

Turn the terrain section of a validated environment blueprint into a reproducible heightfield with landforms, erosion, rivers and lakes, biome masks, normals and exportable data. The Three.js viewport must show the result, and the same blueprint must rebuild the same terrain.

## Acceptance criteria

| Requirement | Status | Evidence |
|---|---|---|
| Configurable heightfield | Done | `resolution` defaults to 129 and is clamped to 33–257 in `build_terrain`; tests build 65 and 97 grids |
| Perlin/Simplex-style noise, fBm, ridged multifractal | Done | `backend/app/engines/noise.py` provides gradient noise, `fbm_perlin`, `ridged` and value-noise primitives |
| Mountains, hills, valleys, canyons, plateaus, islands, coastlines | Done | Ten presets in `_shape`; `test_presets_produce_distinct_landforms` checks six presets, including plateau |
| Hydraulic and thermal erosion with measured results | Done | `backend/app/engines/erosion.py`; duration and moved-material estimates in the Terrain tab and export |
| Rivers and lakes with flow direction | Done | Priority-flood + D8 hydrology, downstream river polylines, lake bodies; `test_rivers_run_downhill_and_report_flow_direction` and `test_lake_body_is_above_the_sea_when_both_are_requested` |
| Slope, elevation and curvature | Done | `Heightfield.slope`, `height_at`, per-cell normals and curvature; slope and curvature summaries in the Terrain tab and export metadata |
| Biome, grass, rock and sand masks | Done | Five u8 masks (`water`, `sand`, `grass`, `rock`, `snow`) in the preview and ZIP |
| Mesh, normals, normal map | Done | Three.js terrain mesh; exported OBJ has UVs and vertex normals; `normal_map.png` is OpenGL-style tangent space, flat = 128,128,255 |
| Export heightmap, mesh, normal map, masks, metadata | Done | `terrain_export.py`; `GET /api/projects/{id}/terrain/export` |
| Three prompts produce visibly different terrain | Done | Alpine Dawn, Desert Canyon Dusk and Tropical Oasis; real local-AI samples and screenshots |
| Tests for noise, erosion, masks, determinism and export | Done | 84 backend tests pass; 15 terrain tests |

## Pipeline

```text
validated blueprint (TerrainSpec, WaterSpec)
  → shape: domain warp + fBm + ridged multifractal
  → optional lake depression
  → hydraulic droplet erosion
  → thermal talus erosion
  → optional lake depression refresh
  → priority-flood depressions + D8 flow + river carving
  → normalize shape to the requested relief
  → choose sea level / lake level
  → normals, curvature, slope and biome masks
  → downstream river polylines and measured statistics
  → Heightfield (heights, masks, normals, rivers, water bodies, stages)
  → blockout preview + terrain ZIP
```

Every stage writes a measured duration. The Terrain tab shows the terrain, erosion, hydrology and analysis stages; the top-level build also includes preview assembly.

## Noise and landforms

- The base shape uses warped `fbm_perlin` plus a ridged multifractal term. Roughness controls the warp strength and the shape character.
- A small amount of gradient/value noise is used for coastline and lake placement variation. The same seed always gives the same lattice hashes and the same result.
- Presets: `mountains`, `hills`, `valley`, `canyon`, `plateau`, `island`, `mountainous_island`, `coastal`, `lake`, `flat`.
- `island` and `mountainous_island` use a noisy radial coast. `canyon` uses a sinuous central gorge and stepped terraces. `plateau` raises a broad central top with an edge falloff. `lake` forms a central bowl.
- Size is 100–2000 m and relief is 4–450 m. Resolution defaults to 129 and is clamped to 33–257 for the preview.

## Erosion

Two passes run before hydrology:

1. **Hydraulic droplets.** Up to 9,152 droplets at 129×129 (the count scales with grid area, between 5,000 and 18,000). Each droplet follows the gradient, carries sediment and deposits it when capacity drops.
2. **Thermal talus.** Two iterations move material from slopes above the talus threshold to the lowest neighbour.

The engine reports droplets, simulation steps, iteration count, duration and an approximate moved-material volume. The volume is scaled from normalized height changes by `relief_m × cell_area`. It is an estimate of material moved (cut and fill), not an exact survey and not a net change. The UI labels it with `≈` and “measured material movement”.

For the three real samples, the estimates were:

| Sample | Hydraulic droplets / steps | Hydraulic moved (≈ m³) | Thermal moved (≈ m³) |
|---|---:|---:|---:|
| Alpine Dawn | 9,152 / 227,906 | 31,257,562.8 | 1,415,492.1 |
| Desert Canyon Dusk | 9,152 / 224,963 | 36,100,356.7 | 5,666,950.4 |
| Tropical Oasis | 9,152 / 203,332 | 4,217,196.7 | 1,410,778.9 |

These are single runs on the test machine, not a comparison of erosion settings.

## Hydrology and water

- **Depression fill:** priority-flood raises closed basins to their spill level.
- **Flow routing:** D8 chooses the steepest-downhill neighbour. Flow accumulation routes one unit of rain from every cell.
- **Rivers:** cells above the flow threshold are traced from source cells downstream. Up to three rivers are returned, sorted by accumulated flow. Each river has world-space points, width, length, source accumulation, `flow: "downhill"` and a normalized `flow_direction` in X/Z.
- **Carving:** river cells are lowered by a small normalized depth before the heightfield is scaled to metres.
- **Lakes:** a finite disc at its own level, with a centre and radius. A lake is not a global water plane.
- **Sea:** a global water plane at the requested coverage quantile. Coverage is approximate because it is sampled from the generated height distribution.

A river-only scene has `water.visible = false` because there is no sea or lake plane. The river ribbons still render in the viewport, and `water.kind` is `"river"`. This distinction is visible in Alpine Dawn and Desert Canyon Dusk.

## Analysis and biome masks

- Normals use central differences on the final metre heightfield.
- Curvature is the discrete Laplacian of the heightfield.
- Slope is available through `Heightfield.slope` for placement and through the mask summary. The summary also reports mean curvature and mean absolute curvature; both are shown in the Terrain tab and written to `metadata.json`.
- Masks are 8-bit values, base64-encoded in the preview (`mask_encoding: "u8-base64"`) and written as grayscale PNGs on export.
- `water`: submerged cells.
- `sand`: shore band near sea or lake water.
- `grass`: low-slope, above-water, non-snow cells; canyon and plateau presets reduce grass to 25% to keep dry terrain dry.
- `rock`: slope-driven exposed rock.
- `snow`: high, cold cells. Warm presets (`island`, `coastal`, `lake`, `flat`, `canyon`, `plateau`) use a 500 m snowline, so a 50 m tropical island has no snow. Mountain presets use a lower snowline based on relief.

The masks drive the viewport colours, but they are not an ecological simulation. Snow, grass and sand are visual and data masks, not climate models.

## Mesh and viewport

- The terrain is a regular indexed grid; at 129×129 it has 32,768 triangles.
- The viewport uses vertex colours derived from elevation and the masks. Canyon and plateau presets use a dry sand/rock palette.
- Lakes are rendered as discs at their own level; the sea is a larger water plane.
- Rivers are ribbons that follow the downstream points. They use the water material and a small vertical offset.
- Vertex normals come from the heightfield. The exported normal map is regenerated from saved heights, so it matches the exported mesh.

## Export

`GET /api/projects/{id}/terrain/export` returns a ZIP generated from the saved preview:

```text
heightmap.png       16-bit grayscale, min/max normalized
normal_map.png      8-bit OpenGL-style tangent-space RGB (flat = 128,128,255)
masks/water.png     8-bit grayscale
masks/sand.png
masks/grass.png
masks/rock.png
masks/snow.png
terrain.obj         grid mesh with UVs and vertex normals
metadata.json       engine, seed, size, relief, water, erosion, hydrology, rivers, masks, mesh stats
```

The endpoint returns 400 when the project has no M2 terrain output. The export regenerates normals and the ZIP from the saved heights; it does not re-run the AI model.

## API and UI

- API: `GET /api/projects/{id}/terrain/export`.
- Plan: 11 registered operations, **9 executable and 2 deferred**. `terrain.erosion` is now implemented; `assets.detailed_mesh` (M3) and `materials.pbr` remain deferred. PBR materials are planned.
- Terrain tab: biome canvas, grid and triangle counts, build time, river count, erosion statistics, slope/curvature analysis, hydrology statistics, mask thumbnails and the Export ZIP link.
- The viewport badge reads `TERRAIN v2 · BLOCKOUT`; the TopBar reads `terrain v2 · N objects`.
- The Blueprint Terrain section reports the M2 engine, not the old preview heightfield.

## Real local-AI samples

All three runs used the real local Qwen3-VL 8B Instruct Q4_K_M model. All used **two attempts: the first blueprint failed validation and the one repair succeeded**. The saved projects are labelled `kind: "llm"` / `ai: true`; nothing below is a mock.

| Sample | Preset / size / relief | Output tokens | Tokens/s | Objects | Rivers | Masks | Lake |
|---|---|---:|---:|---:|---:|---|---|
| Alpine Dawn | mountains · 1500 m · 450 m | 249 | 44.3 | 120 trees | 3 | snow 1.6%, grass 42.1%, sand 0% | none |
| Desert Canyon Dusk | canyon · 1500 m · 300 m | 231 | 44.6 | 60 dead trees | 3 | grass 0%, snow 0% | none |
| Tropical Oasis | island · 1500 m · 50 m | 241 | 43.9 | 200 palms | 3 | grass 44.8%, sand 17.1%, snow 0% | level 40.13 m, radius 163.8 m |

All three are 129×129 and 32,768 terrain triangles. Alpine Dawn and Desert Canyon Dusk are river-only (`water.kind: "river"`); Tropical Oasis is `sea_and_lake`.

Prompts:

- `Generate a dramatic alpine mountain range at dawn with steep snow-capped peaks, deep eroded valleys, a winding river and no buildings or roads.`
- `Generate a wide desert canyon at dusk with layered rock walls, a meandering river on the canyon floor, sparse dry vegetation and no buildings or roads.`
- `Generate a tropical island with a central freshwater lake, a river, sandy beaches, palm trees and no buildings or roads.`

Samples are in `portfolio/sample_projects/`:

- `m2-alpine-range.json` and `m2-alpine-range-terrain.zip`
- `m2-desert-canyon.json` and `m2-desert-canyon-terrain.zip`
- `m2-lake-island.json` and `m2-lake-island-terrain.zip`

## Benchmark

Full methodology and all rows: `portfolio/benchmarks/m2-terrain.md`. Raw data: `portfolio/benchmarks/m2-terrain.json`.

At the default 129×129, measured total build time was **1.16–1.32 s** across the three benchmark cases. At 193×193 it was **2.59–2.77 s**. The engine is pure Python, single-run, no warm-up, no NumPy and no Rust.

| Case | 97² | 129² | 193² |
|---|---:|---:|---:|
| Alpine Range | 716 ms | 1,187 ms | 2,586 ms |
| Desert Canyon | 707 ms | 1,315 ms | 2,771 ms |
| Lake Island | 657 ms | 1,164 ms | 2,664 ms |

Triangles are 18,432 / 32,768 / 73,728 at the three grids. The benchmark is a baseline for a possible future optimization, not evidence of a speedup.

## Tests

```bash
cd backend
../.venv/Scripts/python.exe -m pytest -q
# 84 passed
```

The 15 tests in `backend/tests/test_terrain.py` cover:

- Perlin and fBm determinism and bounds.
- Hydraulic and thermal erosion move material.
- Terrain reproducibility from the seed (heights, masks, normals, rivers, water level).
- Resolution and placement queries (`height_at`, `slope`, `is_land`, `normal_at`).
- Sea coverage close to the requested coverage.
- Distinct landforms for six presets, including plateau.
- Downhill rivers and normalized flow direction.
- Lake body above sea level when both are requested.
- Rock mask follows slope, snow is present on high mountains, water is absent on dry terrain.
- All masks are valid u8 arrays of the right size.
- Export ZIP contains 16-bit heightmap, RGB normal map, five masks, OBJ mesh and metadata.
- The tangent-space normal map encodes a flat surface as 128,128,255.
- The export rejects a missing mask or a mask with the wrong size.
- The export endpoint serves the seeded sample.
- Preview masks are base64-encoded u8 data.

The full suite also covers the API, planner, normalization, placement and blockout. The frontend production build passes.

## Evidence

- `portfolio/screenshots/11-m2-tropical-island.png` — Tropical Oasis: green island, sand ring, lake, river, 200 palms.
- `portfolio/screenshots/12-m2-terrain-panel.png` — Terrain tab: 129 grid, 32,768 triangles, 3 rivers, 1.1 s build and erosion statistics.
- `portfolio/screenshots/13-m2-terrain-masks.png` — analysis, hydrology and mask thumbnails: slope/curvature, max flow, river length and five masks.
- `portfolio/screenshots/14-m2-alpine-dawn.png` — Alpine Dawn: snow-capped peaks, eroded valleys, rock and grass.
- `portfolio/screenshots/16-m2-alpine-top.png` — Alpine top view of the full heightfield and eroded valleys.
- `portfolio/screenshots/17-m2-desert-canyon.png` — Desert Canyon Dusk: layered walls, dusk light, dead trees.
- `portfolio/screenshots/18-m2-desert-canyon-top.png` — canyon top view.

Screenshots are captures of the running application. The browser pauses animation when the tab is hidden, so the live FPS field can show `—`; no FPS number is claimed from these captures.

## Limitations

- **Pure Python.** The 129×129 build takes about 1.2–1.3 s; 193×193 takes about 2.7 s. This is acceptable for a preview, not for real-time streaming or large production grids.
- **No LOD or chunking.** The viewport builds one regular grid per scene.
- **No PBR or GLB.** Materials are simple mesh materials and vertex colours. PBR, GLB and engine adapters are planned; see the roadmap board for current ordering.
- **No collision or physics.** Placement uses height, slope and land queries only.
- **Rivers can be thin at map scale.** A 4–18 m river on a 1500 m terrain is a narrow line; it is clearer in the Terrain tab and export than in a wide perspective shot.
- **Biome masks are heuristics.** Snowline and grass rules are deterministic art direction, not climate simulation.
- **Two attempts for each sample.** The first blueprint failed validation and the repair succeeded. The repair path is visible in the engine metadata (`attempts: 2`).
- **Images and video are not implemented.** They remain roadmap work beyond the current 3D environment studio.

## Reproduce

```bash
# backend tests (84)
cd backend
../.venv/Scripts/python.exe -m pytest -q

# benchmark
cd ..
.venv/Scripts/python.exe scripts/benchmark_terrain.py --resolutions 97 129 193 \
  --json portfolio/benchmarks/m2-terrain.json

# rebuild the saved samples from their blueprints (backend must be running)
.venv/Scripts/python.exe scripts/refresh_terrain_samples.py

# run the app
.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend \
  --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000`, select a sample, open **Terrain**, and use **Export ZIP**.

## Next milestone

**M3 — procedural 3D assets.** Replace blockout massing with independent procedural meshes, keep object IDs and transforms, and add per-object export. The terrain interfaces stay stable: `height_at`, `slope`, `is_land`, the mask payload and the terrain ZIP contract.
