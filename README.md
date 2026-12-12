# Prompt2World

**Local-first AI environment studio.** Describe a 3D game environment in natural language. A local vision-language model returns a validated blueprint, a deterministic planner turns it into registered tasks, and the M2 terrain engine plus blockout engines build an inspectable scene in a Three.js viewport.

**Status:** Milestones 0, 1 and 2 are complete. Milestone 3 (procedural 3D assets) is next.

**No cloud inference. No API keys. No generation credits. No remote 3D services.**

![Prompt2World studio](portfolio/screenshots/11-m2-tropical-island.png)

---

## What works today

- **Projects:** create, rename, save, load, delete and export a project as JSON. Projects live in a local SQLite file.
- **Local AI prompt interpreter:** Qwen3-VL 8B Instruct (Q4_K_M) runs through a managed `llama.cpp` server. The model returns a JSON environment blueprint; the backend validates it with Pydantic and semantic checks.
- **Repair and fallback:** one automatic repair request if the first blueprint is invalid. If the model is unavailable, a deterministic planner runs and is labelled **NOT AI** everywhere.
- **Registered task plan:** 11 operations with explicit dependencies. 9 execute now; 2 are reserved interfaces for Milestones 3 and 7.
- **Terrain engine v2:** a real procedural heightfield at 129×129 by default (33–257 configurable), pure Python. Gradient noise, fBm, ridged multifractal, ten presets, hydraulic and thermal erosion, priority-flood hydrology, D8 flow, rivers, lakes, normals, curvature and five biome masks. Rebuilt from the saved blueprint and seed.
- **Terrain export:** a ZIP with a 16-bit heightmap, an OpenGL-style tangent-space normal map, five masks, an OBJ mesh with UVs and vertex normals, and metadata.
- **Deterministic blockout:** roads, building massing, street props, vehicles and vegetation placed on the terrain. Water, rivers, lighting and fog are included. Every object keeps an ID and can be selected.
- **Interactive viewport:** orbit, zoom, pan, select, focus, wireframe, top view, reset view, biome colors and lake surfaces.
- **Inspector:** Blueprint, Terrain, Plan, Model, Checks and History tabs. The Terrain tab shows a biome canvas, mask thumbnails, erosion, slope/curvature and hydrology statistics, and the Export ZIP action.
- **Live evidence:** measured stage timings, output tokens, tokens/second, model load time, VRAM, RAM, CPU, draw calls and triangles.
- **Model manager:** loads and unloads its own `llama-server`, frees VRAM on unload, and reuses an external server without killing it.
- **Generation history:** every prompt and result is recorded per project (a record, not multi-turn editing yet).
- **Bundled sample:** a curated Neon Harbor project, explicitly labelled as a sample and not AI-generated.

The long-term direction is a local media studio for 3D environments, images, video and other media. Images and video are **not generated in this build**; they are roadmap work. The current product output is a 3D terrain, blockout and terrain export.

---

## Quick start (Windows 11)

### Requirements

- Windows 11, Git Bash.
- Python 3.11+ (tested with 3.14).
- Node.js 20+.
- NVIDIA GPU with 8 GB VRAM for the local model (tested on an RTX 4070 Laptop, 8 GB).
- About 7 GB of free disk space for the runtime and weights.
- The local model is optional. Without it, the app runs with the deterministic planner.

### Install

```bash
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r backend/requirements.txt

cd frontend
npm install
npm run build
cd ..

bash scripts/setup-local-model.sh
```

`scripts/setup-local-model.sh` downloads the pinned `llama.cpp` CUDA 12.4 build (`b13171`) and the Qwen3-VL 8B Instruct Q4_K_M weights plus the F16 vision projector. Files stay in `.runtime/` and are not committed.

### Run

```bash
.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Open **http://127.0.0.1:8000**.

The backend serves the built frontend. For frontend development:

```bash
# terminal 1
.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000

# terminal 2
cd frontend
npm run dev
```

Open **http://127.0.0.1:5173**. Vite proxies `/api` to port 8000.

### First run

1. The app seeds the **Neon Harbor** sample so the viewport is never empty.
2. Click **+** to create a project.
3. Enter a prompt, for example:
   > Generate a tropical island with a central freshwater lake, a river, sandy beaches, palm trees and no buildings or roads.
4. Click **Generate**. The first run loads the model (about 5 seconds on the test machine), then streams real stages.
5. Inspect **Blueprint**, **Terrain**, **Plan**, **Checks** and **History**. Use **Export ZIP** in the Terrain tab to download the heightmap, mesh, normal map, masks and metadata.

### Sample prompts

- `Generate a dramatic alpine mountain range at dawn with steep snow-capped peaks, deep eroded valleys, a winding river and no buildings or roads.`
- `Generate a wide desert canyon at dusk with layered rock walls, a meandering river on the canyon floor, sparse dry vegetation and no buildings or roads.`
- `Generate a tropical island with a central freshwater lake, a river, sandy beaches, palm trees and no buildings or roads.`
- `Create an 800m × 800m cyberpunk city at night with an interconnected road network, 12 futuristic buildings, a river, neon signs, vehicles, streetlights and vending machines.`
- `Generate a foggy pine valley at dawn with a river through the middle, rolling hills, a small research station and 200 trees.`

---

## Architecture

```
React + TypeScript + Three.js
            │  REST + SSE
            ▼
        FastAPI backend
            │
   ┌────────┴─────────┐
   ▼                  ▼
GenerationService   SQLite project store
   │
   ├── LocalModelManager ──► llama.cpp ──► Qwen3-VL 8B (local GPU)
   ├── Pydantic blueprint + semantic validation
   ├── Registered task planner (11 operations, 9 executable)
   └── Deterministic engines
       ├── terrain v2: noise, erosion, hydrology, masks, normals
       ├── roads, building massing, props, vegetation, lighting
       └── terrain export: heightmap, normal map, masks, OBJ, metadata
```

The model never executes code. It emits a validated blueprint; only registered operations can act on it. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full design.

### Repository layout

```
backend/app/          FastAPI app, schemas, store, model manager, engines, orchestrator
backend/tests/        84 backend tests
frontend/src/         React studio, Three.js viewport, Terrain inspector, styles
scripts/              model setup, terrain benchmark, sample and demo helpers
docs/                 architecture, milestone reports, model licenses, demo script, roadmap
portfolio/            screenshots, sample projects, benchmarks, release notes, video script
.runtime/             downloaded llama.cpp and model files (gitignored)
```

---

## Verification

```bash
cd backend
../.venv/Scripts/python.exe -m pytest -q      # 84 passed

cd ../frontend
npm run build                                  # production build passes
```

The production build is 735.11 kB JS (197.41 kB gzip) and 35.42 kB CSS. Vite reports a chunk-size warning only.

The UI was exercised in a real browser against the real local model. Screenshots in `portfolio/screenshots/` are captures of the running application, not mockups. A video was **not** recorded; the shot-by-shot script is in [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).

### Measured performance

Test machine: Windows 11, RTX 4070 Laptop 8 GB, 32 GB RAM. Model: Qwen3-VL 8B Instruct Q4_K_M, 8192-token context, `-ngl 99`. All numbers are single-machine measurements, not benchmarks of other hardware.

#### M2 terrain samples (local AI)

| Run | Output tokens | Tokens/s | Inference | Objects | Preview build | Terrain result |
|---|---:|---:|---:|---:|---:|---|
| Alpine Dawn | 249 | 44.3 | 5.62 s | 120 | 1,303 ms | mountains, 450 m relief, 3 rivers |
| Desert Canyon Dusk | 231 | 44.6 | 5.18 s | 60 | 1,298 ms | canyon, 300 m relief, 3 rivers |
| Tropical Oasis | 241 | 43.9 | 5.49 s | 200 | 1,132 ms | island, 50 m relief, 3 rivers, lake at 40.13 m |

- All three M2 samples are real local-AI runs with **one repair** (2 attempts).
- Model load: **5.23 s**. Each sample uses a 129×129 grid, 32,768 terrain triangles and the same local model.
- The lake in Tropical Oasis has a **163.8 m radius**. The engine also reports erosion movement and hydrology statistics; these are approximate material-movement estimates, not exact volumes.
- The "Preview build" column is the complete deterministic preview (terrain plus blockout), not the terrain-only benchmark below.
- The island viewport shows 42.3k triangles and 407 draw calls. FPS is measured live in the performance panel; it is not quoted here because screenshot captures pause animation frames.

#### M2 terrain benchmark

| Grid | Triangles | Total terrain build |
|---:|---:|---:|
| 97×97 | 18,432 | 657–716 ms |
| 129×129 | 32,768 | 1,164–1,315 ms |
| 193×193 | 73,728 | 2,586–2,771 ms |

Pure Python, one run per case, no warm-up. Full stage timings are in [portfolio/benchmarks/m2-terrain.md](portfolio/benchmarks/m2-terrain.md).

#### M1 prompt-interpreter runs (reference)

| Run | Engine | Output tokens | Tokens/s | Inference | Objects | Preview build |
|---|---|---:|---:|---:|---:|---:|
| Pine Lake Isle | local AI | 289 | 39.1 | 7.40 s | 277 | 241 ms |
| Neon Harbor (AI) | local AI | 267 | 41.5 | 6.43 s | 125 | 148 ms |
| Canyon Outpost | local AI | 263 | 44.2 | 5.95 s | 55 | 145 ms |
| Foggy Pine Valley Dawn | local AI (1 repair) | 259 | 45.1 | 5.75 s | 201 | 126 ms |
| Dusk Desert Outpost | local AI | 241 | 44.9 | 5.37 s | 44 | 97 ms |

- M1 model load: **3.77–4.06 s**. VRAM while loaded: **6.4–6.5 GB / 8.0 GB**. VRAM after unload: **0.0 GB**.
- The M1 preview build is the older 97×97 preview. The M2 terrain build includes noise, erosion, hydrology and mask analysis, so the times are not directly comparable.

---

## Local-only guarantees

- `llama-server` binds to `127.0.0.1:8080` and is started and stopped by the backend.
- No inference request leaves the machine. The only network access is the explicit model setup script, which downloads from the official `ggml-org/llama.cpp` and `Qwen/Qwen3-VL-8B-Instruct-GGUF` repositories.
- The UI labels every run as **LOCAL AI · VERIFIED RUN**, **CURATED SAMPLE · NOT AI**, or **NOT AI · DETERMINISTIC FALLBACK**.
- Unloading the model frees VRAM; the app keeps working with the deterministic planner.

---

## Limitations (honest list)

- The viewport shows a **terrain engine plus blockout preview**, not final game assets. Asset massing is still simple; detailed meshes are Milestone 3 and PBR materials are Milestone 7.
- The terrain is a 129×129 heightfield by default. It has no LOD, streaming or collision mesh yet.
- No GLB scene export yet. Project JSON and the terrain ZIP (heightmap, normal map, masks, OBJ, metadata) are available. GLB and engine adapters are Milestone 9.
- No image input yet. The vision projector is installed for Milestone 6, but image workflows are not enabled.
- No image or video generation yet. Those are roadmap media capabilities, not current features.
- No multi-turn scene editing. History records prompts and results; conversational editing is Milestone 8.
- The preview has a 320-object budget. Larger requests are truncated and reported.
- The local model can return JSON that fails validation. The app retries once with the validation messages; unparseable JSON or runtime errors fall back immediately with a visible reason. All three M2 samples needed that one repair.
- Windows-first. The setup script pins a Windows CUDA 12.4 build.
- No installer yet. The app runs from the repository; packaging is Milestone 10.
- No demonstration video was recorded. The script is ready.

---

## Roadmap

| Milestone | Status |
|---|---|
| M0 — Application foundation | Complete |
| M1 — Local AI prompt interpreter | Complete |
| M2 — Custom procedural terrain | Complete |
| M3 — Procedural 3D assets | Next |
| M4 — Local image-to-3D | Planned |
| M5 — Complete prompt-to-world | Planned |
| M6 — Reference image to environment | Planned |
| M7 — Materials and game-ready optimization | Planned |
| M8 — Conversational environment editing | Planned |
| M9 — Engine integration | Planned |
| M10 — Installable public release | Planned |

Images, video and other media are future work after the 3D pipeline. No delivery date is promised.

See [docs/ROADMAP.md](docs/ROADMAP.md) for acceptance criteria and risks.

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Milestone 0 report](docs/MILESTONE_0.md)
- [Milestone 1 report](docs/MILESTONE_1.md)
- [Milestone 2 report](docs/MILESTONE_2.md)
- [Model and license verification](docs/MODELS.md)
- [Demo script](docs/DEMO_SCRIPT.md)
- [Roadmap](docs/ROADMAP.md)
- [Portfolio index](portfolio/README.md)
- [M0–M1 benchmarks](portfolio/benchmarks/m0-m1.md)
- [M2 terrain benchmark](portfolio/benchmarks/m2-terrain.md)
- [M0–M1 release notes](portfolio/release_notes/M0-M1.md)
- [M2 release notes](portfolio/release_notes/M2.md)

---

## Licenses

- Prompt2World application code: MIT (see [LICENSE](LICENSE)).
- Qwen3-VL-8B-Instruct weights: Apache-2.0.
- llama.cpp: MIT.
- React, Three.js, FastAPI, Pydantic, Vite: MIT/BSD-style licenses; see the dependency manifests.

Model files are downloaded by the setup script and are not redistributed in this repository. See [docs/MODELS.md](docs/MODELS.md) for the verification record.
