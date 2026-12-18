# Milestone 1 — Local AI Prompt Interpreter

> Milestone numbers after M3 in this dated report follow the original plan. The [roadmap board](https://github.com/users/SamuelPinoP/projects/6) now holds the plan (#43).

**Status:** Complete (2026-12-11)

## Goal

Turn a natural-language environment request into a validated, structured blueprint and a visual task plan, using a vision-language model that runs entirely on this machine.

## Acceptance criteria

| Requirement | Status | Evidence |
|---|---|---|
| Local vision-language model | Done | Qwen3-VL 8B Instruct Q4_K_M through `llama.cpp` b13171, CUDA 12.4 |
| Natural-language prompt interpretation | Done | system prompt + JSON schema in `backend/app/llm/prompts.py` |
| Structured JSON generation | Done | `response_format: json_object`; tolerant extraction in `generation.py` |
| Pydantic validation | Done | `EnvironmentBlueprint` with enums, ranges and limits in `backend/app/schemas.py` |
| Scene planning | Done | `backend/app/orchestrator/planner.py` |
| Tool registration | Done | fixed `OPERATIONS` registry; the model cannot call arbitrary code |
| Task dependency management | Done | `depends_on` per task; 11 tasks, 8 executable, 3 reserved |
| Local model loading and unloading | Done | `LocalModelManager` starts/stops its own `llama-server`; external servers are reused, never killed |
| Error handling | Done | one repair attempt, labelled fallback, timeouts, clear UI messages |
| Conversation history | Done (generation history) | per-project history of prompts, engines and object counts; chat editing is part of Milestone 4 ([#20](https://github.com/SamuelPinoP/All-Floors-AI/issues/20)) |
| Interface shows prompt, spec, operations, status, validation | Done | composer, Blueprint, Plan, Checks and History tabs |

## Model and runtime

| Item | Value |
|---|---|
| Model | Qwen3-VL-8B-Instruct, Q4_K_M GGUF |
| Vision projector | `mmproj-Qwen3VL-8B-Instruct-F16.gguf` (installed; image input not enabled yet) |
| Runtime | `llama.cpp` `b13171`, Windows CUDA 12.4 build |
| Context | 8192 tokens |
| GPU layers | `-ngl 99` |
| Parallel requests | 1 |
| Sampling | temperature 0.2, top_p 0.9, fixed seed from the prompt |
| Weights license | Apache-2.0 |
| Runtime license | MIT |

See `docs/MODELS.md` for the license verification and file hashes.

## Pipeline

```
prompt
  → parse (length, seed)
  → model probe / load
  → Qwen3-VL JSON blueprint
  → normalize (tolerant enums, counts, props)
  → Pydantic validation
  → one repair request if invalid
  → semantic validation (budget, roads, props, placement, reproducibility, scope)
  → registered task plan
  → deterministic blockout preview
  → SQLite save + history entry
```

Every stage emits an SSE event. The UI shows the real stage status and measured durations; it does not animate a fake progress bar.

## Validation and repair

- The blueprint is validated against `EnvironmentBlueprint`. Unknown fields are ignored; invalid enums and out-of-range values are repaired by the normalizer where possible.
- If validation fails, the backend sends the validation messages back to the model once and asks for a corrected JSON object.
- If the second attempt fails, the deterministic planner runs. The engine card says **NOT AI · DETERMINISTIC FALLBACK** and shows the reason.
- Semantic checks include object budget, road access for street props, building placement, vegetation placement, reproducibility and generation scope.
- Building placement has a relaxed fallback: if steep slopes or water reject every site, the engine widens the search and reports how many buildings were placed. Buildings on slopes above 0.60 are flagged as a warning and their bases extend to the lowest corner.

## Verified runs

All runs below used the real local model on the test machine.

| Project | Prompt theme | Output tokens | Tokens/s | Inference | Attempts | Objects | Buildings placed |
|---|---|---:|---:|---:|---:|---:|---:|
| Pine Lake Isle | mountainous island, lake, rivers, pines, village | 289 | 39.1 | 7.40 s | 1 | 277 | 8 / 8 |
| Neon Harbor · AI | cyberpunk waterfront, 12 buildings, neon, vehicles | 267 | 41.5 | 6.43 s | 1 | 125 | 12 / 12 |
| Canyon Outpost | desert canyon, industrial buildings, antennas, crates | 263 | 44.2 | 5.95 s | 1 | 55 | 6 / 6 |
| Foggy Pine Valley Dawn | foggy valley, river, research station, 200 trees | 259 | 45.1 | 5.75 s | 2 (one repair) | 201 | 1 / 1 |
| Dusk Desert Outpost | desert outpost, 4 buildings, road, 30 crates | 241 | 44.9 | 5.37 s | 1 | 44 | 4 / 4 |

Model load: 3.77–4.06 s. VRAM while loaded: 6.4–6.5 GB / 8.0 GB. VRAM after unload: 0.0 GB.

The Foggy Pine Valley run needed one repair because the model omitted `buildings.district`; the normalizer supplied `core` and the run succeeded. This is visible in the Checks tab as a parser note.

## Demo prompts

1. `Generate a mountainous island with a central lake, three rivers, dense pine forests and a small coastal village.`
2. `Create an 800m × 800m cyberpunk city at night with an interconnected road network, 12 futuristic buildings, a river, neon signs, vehicles, streetlights and vending machines.`
3. `Generate a desert canyon outpost at dusk with a winding access road, six industrial buildings, antenna towers, crates and a few vehicles.`

The three runs produce different terrain presets, themes, object counts and plans. The History tab records each run.

## Evidence

- `portfolio/screenshots/02-ai-island.png` — AI island, 8/8 buildings, 2 roads, 277 objects.
- `portfolio/screenshots/05-ai-evidence.png` — **LOCAL AI · VERIFIED RUN**, 267 tokens, 41.5 tok/s, 12/12 buildings, validation checks.
- `portfolio/screenshots/06-ai-plan.png` — 11 registered operations, 8 executable, 3 reserved, measured durations.
- `portfolio/screenshots/04-model-runtime.png` — model loaded, 6.4 GB VRAM, 4.0 s load.
- `portfolio/screenshots/09-history.png` — two recorded runs with LOCAL AI badges.
- Sample project exports in `portfolio/sample_projects/`.

## Limitations

- The model is a text prompt interpreter in this milestone. The vision projector is installed, but image input is not enabled.
- History is a record of generations, not a multi-turn conversation that edits the scene. Chat-based editing is part of Milestone 4.
- The blockout is deterministic preview geometry, not the final terrain or asset engines.
- The model can still produce a valid but visually weak layout. Validation checks structure, not artistic quality.
- No video was recorded. The script is in `docs/DEMO_SCRIPT.md`.

## Next milestone

Milestone 2 replaces the preview heightfield with the project's own terrain engine: fractal noise, ridged multifractal mountains, erosion, rivers, masks, normals and terrain export.
