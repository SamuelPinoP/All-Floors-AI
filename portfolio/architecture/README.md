# Architecture at a Glance

All Floors AI is a local-first vertical slice: a React/Three.js studio, a FastAPI backend, a managed llama.cpp runtime, a validated blueprint contract and deterministic generation engines.

```
Prompt
  │
  ▼
Qwen3-VL 8B (local, llama.cpp)
  │  JSON blueprint + art direction
  ▼
Pydantic validation + semantic checks
  │  one repair attempt if invalid
  ▼
Registered task planner (11 operations, 10 executable, 1 deferred)
  │
  ▼
Deterministic engines
  terrain v2 (noise · erosion · hydrology · masks) · water · roads ·
  assets v1 (19 archetypes · recipes · materials) · placement · lighting
  │
  ▼
Three.js viewport (merged material buckets) + SQLite project + evidence panel
  │
  ├── terrain ZIP: heightmap, normal map, masks, OBJ, metadata
  └── per-object ZIP: OBJ + MTL + metadata
```

Key boundaries:

- The model emits **data**, never code. Only the fixed operation registry can run.
- The blueprint is the contract between AI and engines. It is validated before any generation.
- The preview is deterministic from the blueprint and seed. The same input produces the same scene.
- The asset recipe is shared by the browser builder and the Python exporter. The Python builder in `backend/app/engines/asset_mesh.py` mirrors `frontend/src/viewport/assets.ts` step for step; current CI runs `scripts/check_asset_parity.py` on 588 objects / 1,176 meshes across 20 archetypes to catch drift.
- The model manager owns the runtime: load, unload, VRAM, one inference at a time. External servers are reused, not killed.
- The fallback is deterministic and labelled **NOT AI** in the UI.
- Every stage reports measured timings; the UI does not simulate progress.

Full details: [../../docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md).

## Current limits

- Stylized low-poly assets, not photoreal game art.
- 19 asset archetypes; unusual buildings can fall back to a nearby type.
- 129×129 terrain by default; no LOD, streaming or collision mesh.
- No PBR, textures, GLB export, image input, video generation or multi-turn editing yet.
- Rendering is merged by material; changing one material in place needs a rebuild.
- 320-object preview budget.
