# Architecture at a Glance

Prompt2World is a local-first vertical slice: a React/Three.js studio, a FastAPI backend, a managed llama.cpp runtime, a validated blueprint contract and deterministic generation engines.

```
Prompt
  │
  ▼
Qwen3-VL 8B (local, llama.cpp)
  │  JSON blueprint
  ▼
Pydantic validation + semantic checks
  │  one repair attempt if invalid
  ▼
Registered task planner (11 operations, 9 executable, 2 deferred)
  │
  ▼
Deterministic engines
  terrain v2 (noise · erosion · hydrology · masks) · water · roads ·
  building massing · props · vegetation · lighting
  │
  ▼
Three.js viewport + SQLite project + evidence panel
```

Key boundaries:

- The model emits **data**, never code. Only the fixed operation registry can run.
- The blueprint is the contract between AI and engines. It is validated before any generation.
- The preview is deterministic from the blueprint and seed. The same input produces the same scene.
- The model manager owns the runtime: load, unload, VRAM, one inference at a time. External servers are reused, not killed.
- The fallback is deterministic and labelled **NOT AI** in the UI.
- Every stage reports measured timings; the UI does not simulate progress.

Full details: [../../docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md).

## Current limits

- Terrain-plus-blockout preview, not final assets.
- 129×129 terrain by default; no LOD, streaming or collision mesh.
- No PBR, GLB export, image input, video generation or multi-turn editing yet.
- 320-object preview budget.
