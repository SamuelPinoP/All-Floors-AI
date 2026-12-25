# Milestone 3 — Procedural 3D Assets and Art Direction

**Status:** Released as [v0.3.0](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.3.0) on 2026-12-18. The [roadmap board](https://github.com/users/SamuelPinoP/projects/6) holds the current plan.

**Engines:** `p2w-assets-v1` + `p2w-terrain-v2`

**Scope:** replace blockout massing with independent, detailed procedural meshes behind the same object contract; add art direction, a per-object export and a richer local-AI blueprint.

This milestone is still about a 3D environment. Images, video and other media remain later roadmap work.

## Goal

The M2 viewport showed terrain with simple massing. M3 keeps the terrain and placement contracts, but every building, tree, streetlight, vehicle, sign and prop now uses a detailed parametric recipe. The recipe carries the archetype, dimensions, materials, seed and variant. The browser builds the real-time mesh; the backend builds the same asset as OBJ + MTL for export.

The AI also gained an **art direction** block. Palette, accent colour and secondary colour now change real materials, windows, lamps, neon and trim. They are not display-only labels.

## Acceptance criteria

| Requirement | Status | Evidence |
|---|---|---|
| Parametric mesh construction | Done | `backend/app/engines/asset_mesh.py` and `frontend/src/viewport/assets.ts` build meshes from recipes, not loaded models; `assets.py` holds the catalog and export |
| At least 10 asset categories | Done | 19 archetypes across 12 category labels: high-rise, residential, industrial, low-rise, conifer, broadleaf, palm, deadwood, street furniture, vehicle, signage and utility |
| Independent objects with IDs, transforms and materials | Done | The M2 object contract is unchanged: stable ID, label, kind, category, position, size, rotation, colour and accent; each object now also has an `asset` recipe |
| Per-object material export | Done | `GET /api/projects/{id}/objects/{object_id}/asset` returns OBJ + MTL + metadata in a ZIP |
| Replace blockout massing behind the same contract | Done | Preview `version: 3`; the viewport reads `object.asset` and builds detailed geometry; selection still maps to the same object ID |
| Asset preview | Done | Browser and Python builders support all 19 archetypes; the three samples exercise 15 and the builder tests cover all 19. The Inspector shows the archetype, category, export triangles and parameters |
| Make `assets.detailed_mesh` executable | Done | Plan reports **11 registered, 10 executable, 1 deferred**; `materials.pbr` stays reserved and is planned |
| Tests, docs, samples and screenshots | Done | Backend suite (304 passed on current main CI), the CI parity check, this report, three real local-AI samples, eleven screenshots |
| Improve the AI's visual direction | Done | New `art_direction` contract, richer prompt guidance and a second alpine example; normalizer repairs palettes and colours; the `no roads` prompt contradiction is fixed |

## Architecture

```text
local AI blueprint (art_direction + environment spec)
  → validation and normalization
  → blockout placement (terrain, roads, objects)
  → asset recipe per object (archetype, params, materials, triangles)
  → preview v3: object contract + recipes + asset stats
  → browser: detailed geometry per archetype
      → merged into material buckets (structure, metal, foliage, wood, glow)
      → one draw call per bucket, not one per object
      → face-index ranges map a raycast hit back to the object ID
  → backend: same recipe → Python mesh builder → OBJ + MTL + metadata ZIP
```

The recipe is the shared contract. (The Python twin described here was deleted in #234, once the studio made every export and picture itself.) `backend/app/engines/asset_mesh.py` is a one-to-one Python twin of the TypeScript builders in `frontend/src/viewport/assets.ts`: the same archetypes, construction steps, shading rule (rounded sRGB channel multiply) and vertex colours. `scripts/check_asset_parity.py` builds direct cases plus every object in the saved samples with both builders and compares triangle counts, 1 mm-quantised positions and sRGB vertex colours. Current CI checks 588 objects / 1,176 meshes across 20 archetypes after the parametric building recipe was added during Milestone 4.

### Asset catalog

| Archetype | Label | Group | Category |
|---|---|---|---|
| `tower_setback` | Tiered tower | building | High-rise |
| `tower_glass` | Curtain-wall tower | building | High-rise |
| `slab_residential` | Balcony residence | building | Residential |
| `hall_industrial` | Industrial hall | building | Industrial |
| `pavilion` | Pitched pavilion | building | Low-rise |
| `pine_tree` | Layered pine | vegetation | Conifer |
| `broadleaf_tree` | Branching broadleaf | vegetation | Broadleaf |
| `palm_tree` | Fanned palm | vegetation | Palm |
| `dead_tree` | Bare snag | vegetation | Deadwood |
| `streetlight` | Streetlight | prop | Street furniture |
| `vehicle` | Road vehicle | prop | Vehicle |
| `neon_sign` | Neon sign | prop | Signage |
| `billboard` | Billboard | prop | Signage |
| `bench` | Park bench | prop | Street furniture |
| `planter` | Planted planter | prop | Street furniture |
| `crate` | Timber crate | prop | Utility |
| `vending_machine` | Vending machine | prop | Utility |
| `dumpster` | Waste dumpster | prop | Utility |
| `antenna` | Antenna mast | prop | Utility |

The building chooser is deterministic and uses style, height and footprint. A lone low-rise residential building becomes a pitched pavilion; a residential district with more than two buildings uses balcony slabs; tall towers use tiered or curtain-wall types. Vegetation uses the species from the blueprint: pine, broadleaf, palm or deadwood.

### Recipes and materials

Every object receives:

- `engine: "p2w-assets-v1"`
- `archetype`, `label`, `group`, `category`, `variant`
- `params` such as floors, bays, tiers, crown, fronds, canopy, wings, roof and seed; builders read only the parameters relevant to their archetype, plus the seed that sets `variant`
- `materials`: body, trim, glass and glow
- `triangles` for the exported mesh

Materials follow the art direction. The body colour is tinted by the palette; trim mixes the palette accent with the art accent; glass stays dark; glow uses the trim colour. If the art accent is near-white, building walls are lightened toward a warm off-white. This is what gives the harbor sample its light-walled residences and the cyberpunk sample its magenta/cyan towers.

### Rendering

- Each archetype builder writes triangles into **solid** and **glow** groups.
- `SceneView` merges solid triangles into material buckets: structure, metal, foliage, wood and glow.
- The merged geometry keeps a per-vertex colour and a list of face ranges per object.
- A raycast hit uses `faceIndex` to find the object ID, so selection and focus are unchanged.
- Objects keep independent transforms for placement. Rendering is merged; data is not.
- Light points, rain, water normals, terrain bump and the moon are drawn separately.

This is a deliberate trade-off. Merging keeps the draw-call count low (8–24 draw calls in the captured views) while the object contract stays editable. Changing one object's material at runtime requires a rebuild of the merged buckets; more selective updates are planned.

### Per-object export

`GET /api/projects/{id}/objects/{object_id}/asset` returns:

```text
asset.obj       geometry for one object, in local object space
asset.mtl       one material per surface group the object uses: body, trim, glass, glow, foliage
metadata.json   project, object ID, label, archetype, params (including seed),
                materials, triangles, groups and engine
```

The endpoint returns 404 when the project or object is missing, and 400 when the object has no M3 asset recipe or the project has no preview. The Inspector shows a **Download OBJ** action for the selected object. Terrain and per-object export run in worker threads so they do not block other requests.

## Art direction and the AI

The blueprint now includes:

```json
"art_direction": {
  "palette": "cinematic",
  "accent_color": "#d0f8f0",
  "secondary_color": "#f0d0d8"
}
```

Supported palettes are cinematic, vivid, muted, noir, neon and pastel. The schema normalizes colour names and hex values. The normalizer repairs common palette aliases and invalid colours, records the repair, and fills defaults when the model omits the block.

Prompt changes:

- The system prompt describes the art-direction contract and requires colours to serve the scene, not random neon.
- Composition guidance covers skyline massing, street-level detail, tree silhouettes and landmarks.
- A second alpine example shows a natural scene with a restrained palette.
- The heuristic fallback also emits art direction, so non-AI runs still get a coherent palette.

The model can still choose an unsuitable archetype. The deterministic chooser reduces that risk; it does not read the prompt. This is an asset engine, not a new model.

### Prompt contradiction fix

The alpine prompt says **no roads or vehicles**. The model correctly returned `roads.network: "none"`. The normalizer then saw the word "road" and restored a grid, because it treated any mention of roads as a request. That was a real bug. The normalizer now recognises `no roads`, `without roads` and `zero roads` and keeps the network at none. A regression test covers it. The rebuilt alpine sample now has `network: none`, `main_roads: 0` and no road scars.

## Samples

All three samples are real local-AI runs with the real Qwen3-VL 8B Instruct Q4_K_M model. Each used **one attempt**: the first blueprint passed validation. Nothing below is a mock.

| Sample | Terrain | Objects | Asset types | Export triangles | Tokens | Tok/s | One-shot |
|---|---|---:|---:|---:|---:|---:|---|
| Neon Vertigo | coastal, 800 m, 60 m relief, 40% water, night rain | 156 | 10 of 19 | 37,842 | 341 | 40.8 | yes |
| Glacier Research Valley | valley, 1,200 m, 350 m relief, 15% water, dawn | 211 | 4 of 19 | 27,858 | 304 | 43.3 | yes |
| Whitewashed Harbor | coastal, 1,200 m, 120 m relief, 30% water, dusk | 178 | 6 of 19 | 60,970 | 517 | 43.9 | yes |

Placed content:

- **Neon Vertigo:** 18 buildings (13 curtain-wall, 5 tiered), 60 trees, 66 props and 12 vehicles. 10 archetypes. 158 objects were requested; 156 passed placement.
- **Glacier Research Valley:** 1 pitched pavilion, 200 pines, 2 antennas and 8 crates. 4 archetypes. No roads, as requested.
- **Whitewashed Harbor:** 20 balcony residences, 90 palms, 30 streetlights, 19 planters, 14 benches and 5 vehicles. 6 archetypes. 180 objects were requested; 178 passed placement.

The request wall time was **22.5 s** for Neon Vertigo (which loaded the model), then **9.2 s** for Glacier Research Valley and **14.0 s** for Whitewashed Harbor with the model already loaded. Inference alone was **7.02–11.77 s**; the asset stage took **19–53 ms** and the full preview build took **1.52–1.65 s**. These are single-machine measurements, not a benchmark of other hardware. The three samples exercise 15 of the 19 archetypes; `hall_industrial`, `dead_tree`, `billboard` and `dumpster` are covered by builder tests and the parity check but do not appear in a saved sample.

Validation passed on the first attempt for all three. Warnings stay visible in the saved Checks tab where they occurred: Glacier Research Valley has a road-access warning because it asks for no roads; Neon Vertigo placed 78 of 80 props; Whitewashed Harbor placed 68 of 70 props and reports 2 buildings on slopes above 0.60.

Prompt texts:

- `Create an 800m cyberpunk city at night called Neon Vertigo with a dense skyline of 18 towers of different heights, a river through the district, magenta and cyan neon signs, wet streets, 12 vehicles, 36 streetlights, vending machines and a few planters. Use a neon palette, a vivid night skyline and no uniform building blocks.`
- `Generate a remote alpine research valley at dawn with steep snow-capped peaks, a clear river, a dense pine forest, one small research pavilion with antennas, wooden crates and no roads or vehicles. Use a cinematic palette with cool glacier accents.`
- `Generate a Mediterranean harbor town on a clear late afternoon on lush green coastal hills with 20 whitewashed residential buildings 12-24 m tall with balconies, a curved waterfront road, 90 palm trees, benches, planters, streetlights, a few vehicles and a turquoise bay. Use a natural palette with white walls and turquoise accents.`

Files:

- `portfolio/sample_projects/m3-neon-vertigo.json` and three per-object ZIPs
- `portfolio/sample_projects/m3-alpine-observatory.json` and three per-object ZIPs
- `portfolio/sample_projects/m3-harbor-terraces.json` and three per-object ZIPs

## UI

- **Blueprint tab:** art direction with two colour swatches, palette name, asset engine version, used archetypes, unique meshes (distinct built geometry), exact export triangles and per-object export note.
- **Selection strip:** **Download OBJ** for the selected object.
- **Plan tab:** 11 registered operations, 10 executable, 1 reserved; the detailed-asset row is done with its measured duration.
- **Viewport badge:** `TERRAIN v2 · ASSETS v1`.
- **Top bar:** `assets v1 · N objects`.
- **Performance panel:** triangles, draw calls, FPS and hardware. FPS is not a benchmark when the browser tab is hidden.

## Evidence

Screenshots are 2000×1125 captures (1600×900 CSS at 1.25× device pixel ratio) from the running app.

| File | What it shows |
|---|---|
| `19-m3-neon-vertigo.png` | Neon Vertigo: 18 towers, water, neon bands, light points, rain, 156 objects |
| `20-m3-neon-tower.png` | Tiered tower closeup: façade grid, crown, selection bounds |
| `21-m3-alpine-valley.png` | Glacier Research Valley: snow peaks, green valley, river, 200 pines, no roads |
| `22-m3-alpine-pines.png` | Layered pine closeup with branches and a lighter crown |
| `23-m3-harbor-town.png` | Harbor town beside the bay: waterfront residences, palms, green hills, 178 objects |
| `24-m3-harbor-palms.png` | Fanned palm beside the bay with leaf blades |
| `25-m3-asset-panel.png` | Art direction swatches and asset-engine statistics |
| `26-m3-plan.png` | Plan summary: 10 executable, 1 reserved, 158 objects |
| `27-m3-plan-detail.png` | Detailed-asset task marked done |
| `28-m3-harbor-residence.png` | Balcony residence closeup: windows, railings and balconies with water behind |
| `29-m3-alpine-station.png` | Pitched research pavilion closeup: roof, porch, antennas, crates |

In the captured views the viewport reported **60.9k–100.2k triangles** including terrain and **8–24 draw calls**. Exact export geometry (the sum of the per-object Python meshes) was **27,858–60,970 triangles**. These are viewport readings, not a frame-rate benchmark. The export counts come from the Python OBJ builder, not from the browser merge.

## Tests

```bash
cd backend
../.venv/Scripts/python.exe -m pytest -q
# 304 passed on the current main CI run; 111 passed when the original M3 PR landed.
```

The 24 tests in `backend/tests/test_assets.py` cover:

- All 19 archetypes are valid and build the expected material buckets.
- Recipes are deterministic for the same object and seed, and `variant` equals `seed % 3`.
- Recipes carry only the builder parameters they read, plus the seed that sets `variant`; `unique_meshes` equals the number of distinct built geometries.
- Towers, residences, vegetation and props have plausible triangle counts.
- Art-direction colours reach body, trim, glow and glass materials.
- A near-white accent lightens building walls.
- Browser-matched shading uses the rounded sRGB channel multiply.
- The gable roof ridge reaches both X ends.
- Every archetype's OBJ has valid vertex and normal indices, every face uses a matching `usemtl`/`newmtl`, the body `Kd` matches the recipe body colour and metadata lists the same groups.
- Export triangle counts equal the built Python mesh counts, not an estimate.
- The steep-site flag survives recipe decoration and produces the steep-sites validation warning.
- The asset validation check reports the exact export triangle count.
- The asset ZIP rejects an object without a recipe.
- The API returns a ZIP for a seeded sample and 404 for an unknown object.
- The API runs terrain and asset export off the event loop (`backend/tests/test_api.py`).
- The three saved M3 samples and nine ZIPs match the current Python builder, metadata and face counts.

The rest of the suite covers the API, planner, normalization, placement, blockout, terrain, noise and the model path. The `no roads` regression test is in `test_normalize.py`. Current CI runs `scripts/check_asset_parity.py` over 588 objects / 1,176 meshes across 20 archetypes, and `scripts/smoke_test.py`, which downloads a per-object OBJ/MTL ZIP from the running app.

Frontend production build:

```text
757.93 kB JS (204.53 kB gzip)
36.28 kB CSS (7.86 kB gzip)
```

Vite reports a chunk-size warning only.

## Limitations

- **Stylized, not photoreal.** The meshes are low-poly procedural shapes. There are no textures, normal maps or PBR materials yet. PBR materials are planned.
- **19 archetypes, not an asset library.** Each archetype has variants, but a request for a stadium, bridge or windmill will fall back to a nearby type or a prop.
- **OBJ + MTL only.** The per-object export is not GLB. GLB export is planned under Milestone 8; engine adapters are planned.
- **Merged rendering.** The viewport merges geometry by material. Independent objects keep IDs and transforms, but changing one material in place requires a rebuild.
- **No LOD or collision.** Every object uses its full preview mesh.
- **The model can still choose the wrong archetype.** The deterministic chooser uses style, height and count; it does not understand every noun.
- **Screenshots are not frame-rate evidence.** FPS in a captured or hidden tab is not a reliable measure.
- **Demo video:** [77-second continuous recording](https://github.com/SamuelPinoP/All-Floors-AI/releases/download/v0.3.0/m3-demo.webm) of the running app and local model, with scene generation, validation, object and terrain exports, and model unload.
- **Art direction is limited to six palettes and two accent colours.** It changes real materials, but it is not a full lighting or post-processing system.

## Reproduce

```bash
# backend tests (111)
cd backend
../.venv/Scripts/python.exe -m pytest -q

# asset builder parity
cd ..
.venv/Scripts/python.exe scripts/check_asset_parity.py

# frontend production build
cd frontend
npm run build

# run the app
cd ..
.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend \
  --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000`, select **Neon Vertigo**, open **Blueprint**, select an object and click **Download OBJ**. To regenerate the samples, start the backend and run:

```bash
.venv/Scripts/python.exe scripts/generate_asset_samples.py
.venv/Scripts/python.exe scripts/capture_m3_screenshots.py
```

The first command needs the local model. The second needs the three sample projects and a running backend.

## Next milestone

Milestone 4, [build by chatting](https://github.com/SamuelPinoP/All-Floors-AI/issues/20), is the next roadmap epic. See the [roadmap board](https://github.com/users/SamuelPinoP/projects/6) for its ordered issues.
