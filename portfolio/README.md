# Prompt2World Portfolio — Milestones 0–2

This folder contains the recruiter-facing evidence for the first three milestones. Everything here was produced from the running application on the development machine. No mockups, no fabricated AI output and no invented performance numbers.

## Milestone 2 screenshots

| File | What it shows |
|---|---|
| `screenshots/11-m2-tropical-island.png` | Tropical Oasis: central lake, sand ring, river and 200 palms; 32,768 terrain triangles, 3 rivers |
| `screenshots/12-m2-terrain-panel.png` | Terrain tab: biome canvas, 129×129 grid, 32,768 triangles, 1.1 s build, erosion statistics and the start of the analysis section |
| `screenshots/13-m2-terrain-masks.png` | Analysis, hydrology and biome masks: slope 0.068, curvature abs mean 0.0089, max flow 2,605, water 42%, sand 17%, grass 45%, rock 0%, snow 0%; Export ZIP note |
| `screenshots/14-m2-alpine-dawn.png` | Alpine Dawn: snow-capped peaks, eroded valleys, rock faces and grass slopes |
| `screenshots/16-m2-alpine-top.png` | Alpine top view: ridge and valley network from above |
| `screenshots/17-m2-desert-canyon.png` | Desert Canyon Dusk: layered walls, dry palette, sparse dead vegetation |
| `screenshots/18-m2-desert-canyon-top.png` | Desert canyon top view: canyon plan, layered walls and dry rock |

Screenshots are 2000×1125 captures (1600×900 CSS pixels at 1.25× device pixel ratio). Some captures were made while the browser tab was hidden, so the live FPS field shows `—`; the renderer pauses animation frames when hidden. The performance numbers in the benchmark file were measured separately, not read from a paused frame.

## Milestone 2 sample projects

`sample_projects/` contains full project exports and terrain ZIPs:

| Project | File | Preset | Objects | Rivers | Notable output |
|---|---|---|---:|---:|---|
| Alpine Dawn | `m2-alpine-range.json` · `m2-alpine-range-terrain.zip` | mountains | 120 | 3 | 450 m relief; snow fraction 1.6%; ≈31.3 Mm³ hydraulic movement |
| Desert Canyon Dusk | `m2-desert-canyon.json` · `m2-desert-canyon-terrain.zip` | canyon | 60 | 3 | 300 m relief; dry palette; grass and snow masks 0% |
| Tropical Oasis | `m2-lake-island.json` · `m2-lake-island-terrain.zip` | island | 200 | 3 | sea + lake; lake 40.13 m, radius 163.8 m; sand 17% |

All three are **real local AI** runs: Qwen3-VL 8B through `llama.cpp`, 43.9–44.6 tokens/s. Each needed **2 attempts (one repair)**; the first blueprint failed validation, the repaired blueprint passed. The engine is labelled `llm`, not `heuristic`.

The alpine and canyon samples request rivers but no sea or lake. Their preview has `water.visible: false` and `water.kind: "river"`; river ribbons still render, while no global sea plane is created. The island sample has a sea plane and a separate lake surface.

Each ZIP contains `heightmap.png` (16-bit grayscale), `normal_map.png` (OpenGL-style tangent space), `masks/water.png`, `masks/sand.png`, `masks/grass.png`, `masks/rock.png`, `masks/snow.png`, `terrain.obj` with UVs and vertex normals, and `metadata.json` with settings, erosion, hydrology, rivers and mesh statistics.

## Milestone 0–1 evidence

- `screenshots/01-studio-overview.png` — full studio with the curated Neon Harbor sample.
- `screenshots/02-ai-island.png` — AI Pine Lake Isle, 8/8 buildings and 277 objects.
- `screenshots/03-ai-cyberpunk.png` — AI Neon Harbor, 12/12 buildings and neon materials.
- `screenshots/04-model-runtime.png` — Qwen3-VL 8B loaded, 6.4 GB VRAM, 4.0 s load.
- `screenshots/05-ai-evidence.png` — **LOCAL AI · VERIFIED RUN**, 267 tokens, 41.5 tok/s, 12/12 buildings.
- `screenshots/06-ai-plan.png` — 11 registered operations, 8 executable, 3 reserved at M1.
- `screenshots/07-ai-foggy-valley.png` — AI foggy valley with a river and 200 pines.
- `screenshots/08-empty-project.png` — empty project state; the previous scene is cleared.
- `screenshots/09-history.png` — two recorded local-AI runs.
- `screenshots/10-curated-sample.png` — **CURATED SAMPLE · NOT AI**.
- M1 sample exports: `neon-harbor-sample.json`, `pine-lake-isle.json`, `neon-harbor-ai.json`, `canyon-outpost.json`, `foggy-pine-valley-dawn.json`, `dusk-desert-outpost.json`.

## Benchmarks

- `benchmarks/m2-terrain.md` — Milestone 2 terrain benchmark, stage breakdown and caveats.
- `benchmarks/m2-terrain.json` — raw rows for 97², 129² and 193².

Measured on Windows 11, RTX 4070 Laptop 8 GB, 32 GB RAM, Python 3.14, pure Python (no NumPy):

| Terrain case | 97² | 129² (default) | 193² |
|---|---:|---:|---:|
| Alpine Range | 716 ms | 1,187 ms | 2,586 ms |
| Desert Canyon | 707 ms | 1,315 ms | 2,771 ms |
| Lake Island | 657 ms | 1,164 ms | 2,664 ms |

These are single runs, not a statistical benchmark. They include terrain, erosion, hydrology and analysis. The older M1 preview did less work and is not comparable: it had no erosion, flow routing, masks or terrain export.

## Architecture

- `architecture/README.md` — one-page system summary.
- `../docs/ARCHITECTURE.md` — full design document.
- `../docs/MILESTONE_2.md` — Milestone 2 report.

## Release notes

- `release_notes/M2.md` — version 0.2.0 features, fixes, known issues and verification.
- `release_notes/M0-M1.md` — version 0.1.0, retained for history.

## Videos

No video has been recorded. `videos/README.md` explains the status and links to the shot-by-shot script in `../docs/DEMO_SCRIPT.md`. Do not present a video as existing until it is recorded.

## Reproduce

```bash
# backend tests (84 passed)
cd backend
../.venv/Scripts/python.exe -m pytest -q

# frontend production build
cd ../frontend
npm run build

# run
cd ..
.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000`. The model setup is in `../README.md` and `../docs/MODELS.md`. To refresh the three M2 samples after a terrain change, run `../.venv/Scripts/python.exe scripts/refresh_terrain_samples.py` while the backend is running.
