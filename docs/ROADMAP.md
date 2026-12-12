# Roadmap

**Current:** Milestones 0, 1 and 2 complete. Milestone 3 is next.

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

## M3 — Procedural 3D asset generation (next)

- Parametric mesh construction, at least 10 asset categories.
- Independent objects with IDs, transforms, materials and export.
- Replace blockout massing behind the same object contract.
- Asset preview and per-object export.
- Make the deferred `assets.detailed_mesh` operation executable.

## M4 — Local image-to-3D

- Independently replaceable adapter; one large inference at a time.
- Reference preparation, optional segmentation, mesh extraction, validation.
- Procedural fallback when a model cannot fit or fails.
- Verify code and weight licenses before integration.

## M5 — Complete prompt-to-world

- Scene graph, road splines, terrain-aware placement, collision checks.
- Unique asset IDs, dependency tracking, selective regeneration.
- One prompt produces terrain, roads, buildings, props, vegetation, water, materials and lighting.

## M6 — Reference image to environment

- Local vision analysis, classification, depth where useful, detection and segmentation.
- Separate observable facts from inferred geometry.
- Do not claim monocular depth gives accurate ground elevation.
- Drive the same terrain and asset engines from the extracted blueprint.

## M7 — Materials and game-ready optimization

- PBR materials, normal/roughness/metallic/emissive maps, UV validation.
- Mesh simplification, collision geometry, LODs, texture optimization.
- Automated asset-quality report with polygon and texture counts.
- Make the deferred `materials.pbr` operation executable.

## M8 — Conversational environment editing

- Persistent scene memory, object identities, undo/redo, task queues.
- Incremental regeneration and change previews.
- Modify only affected components where possible.
- History becomes a conversation, not a list of runs.

## M9 — Engine integration

- Universal GLB scene format, then Godot, Unreal and Unity adapters.
- Terrain, meshes, placement, supported materials and hierarchy.
- Terrain LOD, streaming and collision meshes for game engines.

## M10 — Installable public release

- Windows installer or portable distribution.
- Guided model setup, hardware compatibility check, memory management.
- Templates, samples, complete docs, screenshots, benchmarks.
- Public demonstration gallery, clearly labelled; inference remains local.
- Video and image outputs are future media work after the 3D pipeline. They are not current features and have no promised date.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| 8 GB VRAM is tight for future models | Sequential model manager, quantization, CPU offload, explicit limits |
| Model output varies across runtime versions | Validate the blueprint; store the seed; test the deterministic engines |
| Terrain quality is hard to judge | Side-by-side presets, masks, erosion metrics and screenshots |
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
