# Roadmap

The [roadmap board](https://github.com/users/SamuelPinoP/projects/6) is the plan and the order of work. Each milestone is an epic whose sub-issues are its pieces, in order. This page lists the epics and records what the finished milestones delivered.

## Milestones

| Milestone | Epic | Status |
|---|---|---|
| M0 — Application foundation | — | Merged |
| M1 — Local AI prompt interpreter | — | Merged |
| M2 — Custom procedural terrain | — | Merged |
| M2.5 — Professional foundation | [#1](https://github.com/SamuelPinoP/All-Floors-AI/issues/1) | Done |
| M3 — Procedural assets and polish | [#8](https://github.com/SamuelPinoP/All-Floors-AI/issues/8) | Released as [v0.3.0](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.3.0) |
| M4 — Build by chatting | [#20](https://github.com/SamuelPinoP/All-Floors-AI/issues/20) | [v0.4.0 release](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.4.0), evaluation target met |
| M5 — One-click install | [#29](https://github.com/SamuelPinoP/All-Floors-AI/issues/29) | In progress |
| M6 — Characters and animation | [#30](https://github.com/SamuelPinoP/All-Floors-AI/issues/30) | Planned |
| M7 — Voice and talking characters | [#31](https://github.com/SamuelPinoP/All-Floors-AI/issues/31) | Planned |
| M8 — Play mode | [#32](https://github.com/SamuelPinoP/All-Floors-AI/issues/32) | Done |
| M9 — Images to 3D | [#33](https://github.com/SamuelPinoP/All-Floors-AI/issues/33) | Planned |
| M10 — Own engine core | [#34](https://github.com/SamuelPinoP/All-Floors-AI/issues/34) | Planned |
| M11 — Editable environments, animation and audio | [#91](https://github.com/SamuelPinoP/All-Floors-AI/issues/91) | In progress |

M11 includes materials, foliage, water and weather, which work today, and levels of detail and terrain streaming, which don't yet. No delivery date is promised.

Each milestone must produce a working vertical slice with tests, documentation, screenshots, a sample and a demo script. No milestone is "done" because files exist.

## M0 — Application foundation (complete)

- React/TypeScript/Vite studio, FastAPI backend, SQLite projects.
- Project create/save/load/delete/export.
- Interactive Three.js viewport, hierarchy, status and errors.
- Curated sample, screenshots, tests.

## M1 — Local AI prompt interpreter (complete)

- Qwen3-VL 8B Instruct Q4_K_M through managed llama.cpp.
- Structured JSON, Pydantic validation, one repair attempt.
- Registered 11-operation planner with dependencies.
- Local model load/unload, VRAM reporting, labelled fallback.
- Generation history, evidence panel, three verified prompts.

## M2 — Custom procedural terrain engine (complete)

**Goal:** replace the preview heightfield with the project's own terrain engine, driven by the same blueprint.

Acceptance criteria and delivered evidence:

- **Heightfield grids with configurable resolution.** 129×129 default, 33–257 supported. The default mesh has 32,768 triangles.
- **Perlin/Simplex-style noise, fBm, ridged multifractal.** Pure-Python gradient noise with domain warp, fBm and ridged multifractal in `backend/app/engines/noise.py`.
- **Mountains, hills, valleys, canyons, plateaus, islands and coastlines.** Ten presets: mountains, hills, valley, canyon, plateau, island, mountainous island, coastal, lake and flat.
- **Hydraulic and thermal erosion with visible, measured results.** Droplet erosion plus thermal talus, with moved-material statistics shown in the Terrain tab and exported in metadata. These are approximate material-movement estimates, not exact volumes.
- **River and lake generation with flow direction.** Priority-flood fill, D8 flow, flow accumulation and downstream river polylines. Lakes use a finite disc at their own level; the sea is a global plane.
- **Slope, elevation and curvature analysis; biome, grass and rock masks.** Five 8-bit masks (water, sand, grass, rock, snow), plus normals and curvature.
- **Terrain mesh, normals and normal map.** The Three.js viewport builds the mesh and uses the masks for vertex colors.
- **Export: heightmap, mesh, normal map, masks and metadata.** `GET /api/projects/{id}/terrain/export` returns a ZIP with a 16-bit heightmap, an OpenGL-style tangent-space 8-bit RGB normal map, five 8-bit masks, an OBJ with UVs and vertex normals, and metadata.
- **Three prompts produce visibly different terrain; the viewport shows the result.** Alpine Dawn (mountains), Desert Canyon Dusk (canyon) and Tropical Oasis (island) are real local-AI samples with screenshots and JSON/ZIP exports.
- **Tests for noise, erosion, masks and determinism.** 84 backend tests pass, including 15 terrain tests.
- **Benchmark: generation time and triangle counts.** 97×97: 657–716 ms; 129×129: 1,164–1,315 ms; 193×193: 2,586–2,771 ms. Pure Python, no Rust move.

**Technical result:** the placement contract (`height_at`, `slope`, `is_land`, water queries) is unchanged. The preview payload is version 2 and stores masks as base64 u8. The planner now reports 9 implemented operations and 2 deferred operations. The Terrain tab exposes the biome canvas, masks, erosion, slope/curvature, hydrology and Export ZIP.

**Evidence:** `docs/MILESTONE_2.md`, `portfolio/benchmarks/m2-terrain.md`, `portfolio/sample_projects/m2-*.json`, `portfolio/sample_projects/m2-*-terrain.zip`, and screenshots 11–14 and 16–18.

**Next step inside the 3D pipeline:** detailed procedural assets. Images, video and other media remain future work after the 3D pipeline; no delivery date is promised.

## M3 — Procedural 3D asset generation (released as v0.3.0)

**Goal:** replace blockout massing with independent, detailed procedural meshes behind the same object contract, and make art direction change real materials.

Acceptance criteria and delivered evidence:

- **Parametric mesh construction, at least 10 asset categories.** 19 archetypes across 12 category labels: 5 buildings, 4 vegetation types and 10 props. The Python and TypeScript builders use the same recipes and are checked for parity in CI.
- **Independent objects with IDs, transforms, materials and export.** The M2 object contract is unchanged; each object also carries an asset recipe. `GET /api/projects/{id}/objects/{object_id}/asset` returns OBJ + MTL + metadata.
- **Replace blockout massing behind the same object contract.** Preview version 3, `p2w-assets-v1`; selection still maps to the same object IDs. Rendering merges geometry into material buckets.
- **Asset preview and per-object export.** Three.js shows all 19 archetypes; the Inspector shows art direction, asset statistics and a **Download OBJ** action.
- **Make `assets.detailed_mesh` executable.** Plan: 11 registered, **10 executable, 1 deferred**. Only `materials.pbr` remains, for PBR materials, which are planned.
- **Art direction improves the AI result.** New `art_direction` blueprint block; prompt contract and examples; normalizer repairs palettes and colours; the heuristic fallback also emits art direction.
- **Tests, docs, samples and screenshots.** 111 backend tests, the CI asset parity check (583 objects, 1,166 meshes, 19 archetypes), the M3 report, three real local-AI samples and eleven screenshots.

**Technical result:** the asset stage takes 19–53 ms in the three samples and the preview build 1.52–1.65 s. The samples use 156, 211 and 178 objects, 4–10 archetypes and 27,858–60,970 exact export triangles. Request wall time was 22.5 s on the run that loaded the model, then 9.2 s and 14.0 s with it loaded; inference alone was 7.02–11.77 s. A real normalizer bug was fixed: a `no roads` prompt now clears a road grid even when the model returns one. Review fixes closed builder drift, an OBJ normal-index bug, a lost steep-site warning, incorrect unique-mesh counts, unused recipe parameters and blocking export calls.

**Evidence:** `docs/MILESTONE_3.md`, `portfolio/release_notes/M3.md`, `portfolio/sample_projects/m3-*.json`, nine per-object asset ZIPs, and screenshots 19–29.

**Next:** Milestone 4, build by chatting ([#20](https://github.com/SamuelPinoP/All-Floors-AI/issues/20)).

## Milestone 4 onward

Each epic states its own acceptance criteria, so this file doesn't copy them and the two can't drift (#43). The Unreal project is [#474](https://github.com/SamuelPinoP/All-Floors-AI/issues/474). A Unity adapter and image and video generation remain unassigned pending the decision in [#57](https://github.com/SamuelPinoP/All-Floors-AI/issues/57).

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| 8 GB VRAM is tight for future models | Sequential model manager, quantization, CPU offload, explicit limits |
| Model output varies across runtime versions | Validate the blueprint; store the seed; test the deterministic engines |
| Terrain quality is hard to judge | Side-by-side presets, masks, erosion metrics and screenshots |
| Asset variety is bounded by 19 archetypes | Deterministic type choice, variants, art direction and per-object export; image-to-3D is Milestone 9 |
| Pure-Python terrain is slower at high resolution | Default 129 grid; benchmark 97/129/193; move only measured hot loops later |
| Scope creep across ten milestones | One vertical slice at a time; reserved interfaces instead of stubs |
| Performance claims are easy to fake | Measure on this machine, store raw numbers, state conditions |
| License drift in model weights | Verify each model before integration; record source and license |

## Definition of done (every milestone)

1. Functional implementation.
2. Working visual interface.
3. Automated tests.
4. Example prompts.
5. Generated output.
6. Documentation.
7. Screenshots.
8. Demo script (and video when recording is possible).
9. Runnable build or package.
10. Release notes and a clear next milestone.
