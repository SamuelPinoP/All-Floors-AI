# All Floors AI

All Floors AI turns a natural-language prompt into an inspectable 3D game environment on your PC.

[![CI](https://github.com/SamuelPinoP/All-Floors-AI/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/SamuelPinoP/All-Floors-AI/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/SamuelPinoP/All-Floors-AI)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/SamuelPinoP/All-Floors-AI?display_name=tag&label=latest%20release)](https://github.com/SamuelPinoP/All-Floors-AI/releases)

<p align="center">
  <img src="portfolio/demo/prompt-to-scene.gif" alt="A prompt becomes a cyberpunk city scene in All Floors AI. This demo uses the deterministic planner, labelled NOT AI." width="1200">
</p>
<p align="center"><em>This short demo uses the deterministic planner and is labelled NOT AI in the studio.</em></p>

[Watch the 77-second local-AI Milestone 3 demo in the v0.3.0 release](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.3.0).

[Watch the 70-second street-building demo in the v0.4.0 release](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.4.0).

## Download for Windows 11

<img src="packaging/windows/installer/tower.png" alt="All Floors AI ancient tower icon" width="96">

[Open the All Floors AI Windows desktop preview on GitHub](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.5.0-preview.5)

Open the newest Windows preview and download `All-Floors-AI-Setup.exe` under **Assets**. Open it. It installs for
your Windows user, puts an icon on the desktop and in the Start menu, and opens the studio.
**Options** in the setup window lets you pick another folder.

The desktop launcher opens the studio in its own All Floors AI window.
Closing that window stops the local service it started. The desktop window
requires Microsoft Edge WebView2 Runtime, normally present on Windows 11.
If it is missing, install the [Evergreen Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) from Microsoft.
The first launch displays the WebView2 notice. It remains available in
`licenses/webview2` and under **Help → Third-party notices**.

Opening a newer setup file updates the studio and keeps its projects and local AI. If the studio is open, setup
asks before closing it. The studio also offers an **Update** button when a newer version is out. It checks the
download against its published checksum before using it.

To remove the studio, open Windows **Settings > Apps > Installed apps**. It asks whether to keep your worlds.

The installer does not include the optional local model. The earlier
[portable ZIP preview](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.5.0-preview.1)
remains available.

### Portable ZIP alternative

Extract the whole ZIP and double-click `Install All Floors AI.bat`. The installer
opens the studio and adds a Start menu shortcut for your Windows user. Keep the
launcher window open while using the studio. To run from the extracted folder,
double-click `start.bat` instead.

The preview includes Python and the studio. The optional local model is not
included. Without it, the studio labels its deterministic results **NOT AI**.
First-run model installation is planned in [#77](https://github.com/SamuelPinoP/All-Floors-AI/issues/77).

## Try it in two commands

Needs Windows 11, Python 3.11+ and Node.js 20+. In PowerShell, from the repository folder:

```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1
powershell -ExecutionPolicy Bypass -File start.ps1
```

`setup.ps1` offers the optional local model download (more than 6 GB). Choose **N** to start without it; the studio still creates a scene and labels the deterministic result **NOT AI**. The app opens at http://127.0.0.1:8000.

## Portable Windows build

Contributors can [build and test the portable ZIP](CONTRIBUTING.md#build-the-portable-windows-package). The package needs no system Python, Node.js or administrator rights.

## How it works

```mermaid
flowchart LR
    Prompt[Chat prompt] --> Model[Local Qwen3-VL]
    Model --> JSON[Constrained JSON blueprint]
    JSON --> Check[Normalize and validate]
    Check -->|invalid: one repair| Repair[Repair request]
    Repair --> Model
    Check --> Plan[Registered task plan]
    Plan --> Engines[Terrain and procedural asset engines]
    Engines --> Scene[Editable 3D scene]
    Prompt --> Fallback[Deterministic planner]
    Fallback --> Plan
    Fallback -. shown as .-> Label[NOT AI]
```

- **Constrained output:** the local model returns a JSON object, never executable code. The backend normalizes it and checks its schema and meaning; it asks for one repair if validation fails.
- **Fallback:** when the model is unavailable, a deterministic planner can build a simpler scene. The UI labels that result **NOT AI**.
- **VRAM management:** the app owns its local `llama-server`, runs one model request at a time, and stops its server on unload or app exit. The server binds to `127.0.0.1`.
- **Evaluation:** CI checks the API and blueprint rules, fake-model paths, deterministic fallback, matching browser/Python asset geometry and a real browser render. The [chat evaluation](portfolio/benchmarks/m4-chat.md) measures the local model on 50 independent scenes.

### Chat evaluation

Measured 2026-12-18 with Qwen3-VL 8B Instruct Q4_K_M on Windows 11, RTX 4070 Laptop 8 GB and 32 GB RAM.

| Commands passed | p50 wall time | p95 wall time | Model output | Repairs | Fallbacks |
|---|---:|---:|---:|---:|---:|
| 50/50 (100%) | 1,056.5 ms | 1,941.95 ms | 41.11 tokens/s | 0 | 0 |

Passes require the requested scene assertions and a local-AI response. Six responses were normalized. See the [method and raw results](portfolio/benchmarks/m4-chat.md) for limitations.

## Real today vs planned

The [roadmap board](https://github.com/users/SamuelPinoP/projects/6) is the source of the plan.

| Real today | Planned |
|---|---|
| One prompt generates terrain and detailed procedural assets. Chat saves conversations, applies edits and supports undo and redo. [Milestone 4](https://github.com/SamuelPinoP/All-Floors-AI/issues/20) met the owner's 100% evaluation target. | [Milestone 5](https://github.com/SamuelPinoP/All-Floors-AI/issues/29) is adding the one-click installation experience. |
| A local model is optional; the labelled deterministic fallback keeps the studio usable without one. | Later milestones cover one-click installation, characters, play mode and image-guided worlds; their status is on the [roadmap board](https://github.com/users/SamuelPinoP/projects/6). |

## What works today

- **Projects:** create, rename, save, load, delete and export a project as JSON. Projects live in a local SQLite file.
- **Local AI prompt interpreter:** Qwen3-VL 8B Instruct (Q4_K_M) runs through a managed `llama.cpp` server. The model returns a JSON environment blueprint; the backend validates it with Pydantic and semantic checks.
- **Repair and fallback:** one automatic repair request if the first blueprint is invalid. If the model is unavailable, a deterministic planner runs and is labelled **NOT AI** everywhere.
- **Registered task plan:** 11 operations with explicit dependencies. **10 execute now; 1 is reserved** for PBR materials, which are planned.
- **Detailed procedural assets:** **24 archetypes** replace the old blockout massing. They include four parametric building styles with configurable floors, footprint, wall colour and material, window grid, roof and door. The browser and backend build matching meshes, and the backend exports OBJ + MTL.
- **Builder parity:** an automated check builds 43 direct cases plus every object in the saved samples (588 objects, 1,176 meshes) with both the TypeScript viewport builders and the Python export builders. It compares triangle counts, bounds, 1 mm-quantised positions and sRGB vertex colours. CI runs it on every pull request.
- **Art direction:** palette, accent colour and secondary colour now drive real materials, windows, lamps, neon and trim. Six palettes are supported.
- **Terrain engine v2:** a real procedural heightfield with a point about every 4 m, pure Python. Ten landforms cut by rain: mountain ridges, layered canyons, coves and beaches, rolling hills. Rivers in their own beds, lakes, normals, curvature and five biome masks. Rebuilt from the saved blueprint and seed.
- **Terrain export:** a ZIP with a 16-bit heightmap, an OpenGL-style tangent-space normal map, five masks, an OBJ mesh with UVs and vertex normals, and metadata.
- **Per-object export:** select any object and download its detailed mesh as a ZIP with `asset.obj`, `asset.mtl` and `metadata.json`.
- **Places that make sense:** villages gather round a green with gardens and fences, cities have blocks, a centre and a park, woods grow in groves, and roads go round lakes and hills. Every world has a landmark that the first view shows. Placement is deterministic, with slope, water, road and spacing checks, and every object keeps an ID, transform and materials.
- **Interactive viewport:** orbit, zoom, pan, select, focus, wireframe, top view, reset view, biome colours, water, rain, light points and a moon.
- **Inspector:** Blueprint, Terrain, Plan, Model, Checks and History tabs. The Blueprint tab shows art direction, the asset engine and per-object export.
- **Live evidence:** measured stage timings, output tokens, tokens/second, model load time, VRAM, RAM, CPU, draw calls and triangles.
- **Model manager:** loads and unloads its own `llama-server`, frees VRAM on unload, and reuses an external server without killing it.
- **History and chat:** generation history and scene conversations are saved per project. Chat replies include object links that select and focus the changed object.
- **Edit history:** undo and redo whole edit batches with the buttons or Ctrl+Z and Ctrl+Y. The History tab can restore any saved batch boundary.
- **Bundled sample:** a curated Neon Harbor project, explicitly labelled as a sample and not AI-generated.

The long-term direction is a local media studio for 3D environments, images, video and other media. Images and video are **not generated in this build**; they are roadmap work. The current output is a 3D terrain, detailed procedural assets, project JSON, terrain ZIP and per-object OBJ.

---

## Development and troubleshooting

### Frontend development mode

Use two terminals.

```bash
# terminal 1 — backend
.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000

# terminal 2 — Vite
cd frontend
npm run dev
```

Open **http://127.0.0.1:5173**. Vite proxies `/api` to port 8000.

### Test it

The checks, and what each proves, are in [CONTRIBUTING.md](CONTRIBUTING.md#checks).

### Try a prompt

1. Click **+** in the project rail.
2. Type a prompt, for example:
   > Create an 800m cyberpunk city at night with a dense skyline of 18 towers, a river, magenta and cyan neon signs, wet streets, 12 vehicles, 36 streetlights and vending machines. Use a neon palette with magenta and cyan accents.
3. Click **Generate**. Watch the real stages: model load, inference, validation, terrain, assets, placement.
4. Open **Blueprint** to see art direction and the asset engine.
5. Select a building or tree. Click **Download OBJ** in the selection strip to export that object.
6. Open **Terrain** and click **Export ZIP** for the heightmap, normal map, masks, terrain mesh and metadata.

If the model is missing or fails, the app still runs with the deterministic planner and labels the result **NOT AI**.

### Troubleshooting

- **Port 8000 is busy.** Stop the other program, or start on another port: `powershell -ExecutionPolicy Bypass -File start.ps1 -Port 8001`. For frontend development mode on another port, change the Vite proxy in `frontend/vite.config.ts`.
- **Model not found.** Run `powershell -ExecutionPolicy Bypass -File setup.ps1 -Model`. The files must be in `.runtime/models`.
- **Out of VRAM.** Unload the model from the Model tab. Use one generation at a time.
- **No AI output.** Check the Model tab and `.runtime/logs/llama-server.log`. The app falls back and says why.
- **Blank viewport.** Select a project with a preview, or click **Rebuild**.
- **Frontend changes do not show.** Run `setup.ps1` again to rebuild the studio, or use `npm run dev` on port 5173.

---

## Sample prompts

- `Create an 800m cyberpunk city at night called Neon Vertigo with a dense skyline of 18 towers of different heights, a river through the district, magenta and cyan neon signs, wet streets, 12 vehicles, 36 streetlights, vending machines and a few planters. Use a neon palette with magenta and cyan accents.`
- `Generate a remote alpine research valley at dawn with steep snow-capped peaks, a clear river, a dense pine forest, one small research pavilion with antennas, wooden crates and no roads or vehicles. Use a cinematic palette with cool glacier accents.`
- `Generate a Mediterranean harbor town on a clear late afternoon on lush green coastal hills with 20 whitewashed residential buildings 12-24 m tall with balconies, a curved waterfront road, 90 palm trees, benches, planters, streetlights, a few vehicles and a turquoise bay. Use a natural palette with white walls and turquoise accents.`
- `Generate a dramatic alpine mountain range at dawn with steep snow-capped peaks, deep eroded valleys, a winding river and no buildings or roads.`
- `Generate a wide desert canyon at dusk with layered rock walls, a meandering river on the canyon floor, sparse dry vegetation and no buildings or roads.`
- `Generate a tropical island with a central freshwater lake, a river, sandy beaches, palm trees and no buildings or roads.`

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
   ├── Registered task planner (11 operations, 10 executable)
   └── Deterministic engines
       ├── terrain v2: noise, erosion, hydrology, masks, normals
       ├── assets v1: procedural archetypes, recipes, OBJ + MTL export
       ├── roads, placement, lighting
       └── terrain export: heightmap, normal map, masks, OBJ, metadata
```

The model never executes code. It emits a validated blueprint; only registered operations can act on it. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full design.

### Repository layout

```
backend/app/          FastAPI app, schemas, store, model manager, engines, orchestrator
backend/tests/        backend tests (pytest)
frontend/src/         React studio, Three.js viewport, detailed asset builders, styles
scripts/              model setup, benchmarks, sample generation, screenshot capture, asset parity check
docs/                 architecture, milestone reports, model licences, demo script, roadmap
setup.ps1, start.ps1  one-command setup and start; start.bat starts on double-click
portfolio/            screenshots, sample projects, benchmarks, release notes, video script
.runtime/             downloaded llama.cpp and model files (gitignored)
```

---

## Verification

```bash
cd backend
../.venv/Scripts/python.exe -m pytest -q      # 304 passed on CI

cd ..
.venv/Scripts/python.exe -m ruff check backend
.venv/Scripts/python.exe scripts/check_asset_parity.py
.venv/Scripts/python.exe scripts/check_local_only.py
.venv/Scripts/python.exe scripts/smoke_test.py

cd frontend
npm run build                                  # production build passes
```

The production build passes in CI. Vite reports a chunk-size warning.

The asset parity check rebuilds the saved samples and direct recipes with both builders and reports **618 objects, 1,236 meshes, 24 archetypes; Python export and browser builders match**. The smoke test starts the real app with the local model off, generates a scene and downloads both the terrain export and one per-object OBJ + MTL ZIP.

The UI was exercised in a real browser against the real local model. Screenshots in `portfolio/screenshots/` are captures of the running application, not mockups. Watch the [77-second Milestone 3 demo](https://github.com/SamuelPinoP/All-Floors-AI/releases/download/v0.3.0/m3-demo.webm); the [shot list and measured run](docs/DEMO_SCRIPT.md) are documented.

### Measured performance — M3 assets

Test machine: Windows 11, RTX 4070 Laptop 8 GB, 32 GB RAM. Model: Qwen3-VL 8B Instruct Q4_K_M, 8192-token context, `-ngl 99`. All numbers are single-machine measurements, not benchmarks of other hardware.

| Run | Output tokens | Tokens/s | Inference | Objects | Asset types | Export triangles | Attempts |
|---|---:|---:|---:|---:|---:|---:|---:|
| Neon Vertigo | 341 | 40.8 | 8.35 s | 156 | 10 of 19 | 37,842 | 1 |
| Glacier Research Valley | 304 | 43.3 | 7.02 s | 211 | 4 of 19 | 27,858 | 1 |
| Whitewashed Harbor | 517 | 43.9 | 11.77 s | 178 | 6 of 19 | 60,970 | 1 |

- The asset stage (recipe generation plus exact export-mesh triangle counts) took **19–53 ms** in these runs. The full preview build took **1.52–1.65 s**.
- The full request wall time was **22.5 s** for Neon Vertigo, which loaded the model, then **9.2 s** for Glacier Research Valley and **14.0 s** for Whitewashed Harbor with the model already loaded. Inference alone was 7.02–11.77 s. All figures include preview assembly, save and sample export.
- In the captured views the viewport reported **60.9k–100.2k triangles** including terrain and **8–24 draw calls**. Export triangles are the exact Python mesh counts for the summed per-object meshes, not the browser merge count.
- All three samples passed validation on the first attempt. The Checks tab keeps the warnings visible: road access on the roadless alpine scene, a few unplaced props in the two dense scenes, and two steep building sites in Whitewashed Harbor.
- FPS is measured live in the performance panel; it is not quoted here because screenshot captures can pause animation frames.

#### M2 terrain samples (reference)

| Run | Output tokens | Tokens/s | Objects | Preview build | Terrain result |
|---|---:|---:|---:|---:|---|
| Alpine Dawn | 249 | 44.3 | 120 | 1,303 ms | mountains, 450 m relief, 3 rivers |
| Desert Canyon Dusk | 231 | 44.6 | 60 | 1,298 ms | canyon, 300 m relief, 3 rivers |
| Tropical Oasis | 241 | 43.9 | 200 | 1,132 ms | island, 50 m relief, 3 rivers, lake at 40.13 m |

All three M2 samples used **two attempts (one repair)**. The M2 engine and export are unchanged in M3.

#### M2 terrain benchmark

| Grid | Triangles | Total terrain build |
|---:|---:|---:|
| 97×97 | 18,432 | 657–716 ms |
| 129×129 | 32,768 | 1,164–1,315 ms |
| 193×193 | 73,728 | 2,586–2,771 ms |

Pure Python, one run per case, no warm-up. Full stage timings are in [portfolio/benchmarks/m2-terrain.md](portfolio/benchmarks/m2-terrain.md).

---

## Local-only guarantees

- `llama-server` binds to `127.0.0.1:8080` and is started and stopped by the backend.
- No inference request leaves the machine. The model setup script downloads from the official `ggml-org/llama.cpp` and `Qwen/Qwen3-VL-8B-Instruct-GGUF` repositories.
- When the studio opens, it checks the public GitHub Releases API for a newer version. The request contains no project or prompt data. The studio continues normally when the check is unavailable.
- The UI labels every run as **LOCAL AI · VERIFIED RUN**, **CURATED SAMPLE · NOT AI**, or **NOT AI · DETERMINISTIC FALLBACK**.
- Unloading the model frees VRAM; the app keeps working with the deterministic planner.

---

## Limitations (honest list)

- The meshes are **stylized and low-poly**, not photoreal. There are no textures, normal maps or PBR materials yet. PBR materials are planned, without a milestone yet.
- The asset catalog has **24 archetypes**, not a full asset library. Parametric buildings support modern, classic, industrial and futuristic styles; unusual forms can still fall back to a nearby type.
- Per-object export is **OBJ + MTL**. The project inspector also exports the world as GLB or a Godot 4 project.
- Rendering is **merged by material** to keep draw calls low. Independent objects keep IDs and transforms; chat edits update the saved scene and rebuild its preview.
- Play mode supports terrain and object collisions, camera modes, a day/night cycle, interactions and local play saves. LODs and full character animation remain planned.
- The terrain is a heightfield of 129 to 257 points a side, so it has no overhangs or caves. It has no streaming or collision mesh.
- The local model can return JSON that fails validation. The app retries once with the validation messages; unparseable JSON or runtime errors fall back immediately with a visible reason.
- The model can still choose an unsuitable asset archetype. The deterministic chooser reduces this, but it does not understand every noun.
- No image input yet. The vision projector is installed for Milestone 9, images to 3D, but image workflows are not enabled.
- No image or video generation yet. Those are roadmap media capabilities, not current features.
- The [chat evaluation](portfolio/benchmarks/m4-chat.md) passed 50 of 50 commands, including six normalized responses. Other prompts may still need correction.
- Windows-first. The setup script pins a Windows CUDA 12.4 build.
- The [Windows desktop preview](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.5.0-preview.5) includes the setup executable. First-run model download and automatic release attachment remain in [Milestone 5](https://github.com/SamuelPinoP/All-Floors-AI/issues/29).
- The Milestone 3 demonstration video is attached to the [v0.3.0 release](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.3.0).

---

## Roadmap

The [roadmap board](https://github.com/users/SamuelPinoP/projects/6) is the plan and the order of work. Each milestone is an epic whose sub-issues are its pieces, in order; this table mirrors the epics.

| Milestone | Epic | Status |
|---|---|---|
| M0 — Application foundation | — | Merged |
| M1 — Local AI prompt interpreter | — | Merged |
| M2 — Custom procedural terrain | — | Merged |
| M2.5 — Professional foundation | [#1](https://github.com/SamuelPinoP/All-Floors-AI/issues/1) | In progress |
| M3 — Procedural assets and polish | [#8](https://github.com/SamuelPinoP/All-Floors-AI/issues/8) | Released as [v0.3.0](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.3.0) |
| M4 — Build by chatting | [#20](https://github.com/SamuelPinoP/All-Floors-AI/issues/20) | [v0.4.0 release](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.4.0), evaluation target met |
| M5 — One-click install | [#29](https://github.com/SamuelPinoP/All-Floors-AI/issues/29) | Planned |
| M6 — Characters and animation | [#30](https://github.com/SamuelPinoP/All-Floors-AI/issues/30) | Planned |
| M7 — Voice and talking characters | [#31](https://github.com/SamuelPinoP/All-Floors-AI/issues/31) | Planned |
| M8 — Play mode | [#32](https://github.com/SamuelPinoP/All-Floors-AI/issues/32) | Planned |
| M9 — Images to 3D | [#33](https://github.com/SamuelPinoP/All-Floors-AI/issues/33) | Planned |
| M10 — Own engine core | [#34](https://github.com/SamuelPinoP/All-Floors-AI/issues/34) | Planned |
| M11 — Editable environments, animation and audio | [#91](https://github.com/SamuelPinoP/All-Floors-AI/issues/91) | Planned |

M11 includes PBR materials, levels of detail and terrain streaming. Unreal and Unity adapters and image or video generation remain unassigned in [#57](https://github.com/SamuelPinoP/All-Floors-AI/issues/57). No delivery date is promised.

[docs/ROADMAP.md](docs/ROADMAP.md) records what M0–M3 delivered, the risks and the definition of done. Each epic holds its own acceptance criteria.

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Milestone 0 report](docs/MILESTONE_0.md)
- [Milestone 1 report](docs/MILESTONE_1.md)
- [Milestone 2 report](docs/MILESTONE_2.md)
- [Milestone 3 report](docs/MILESTONE_3.md)
- [Model and licence verification](docs/MODELS.md)
- [Demo script](docs/DEMO_SCRIPT.md)
- [Roadmap](docs/ROADMAP.md)
- [Portfolio index](portfolio/README.md)
- [M0–M1 benchmarks](portfolio/benchmarks/m0-m1.md)
- [M2 terrain benchmark](portfolio/benchmarks/m2-terrain.md)
- [M0–M1 release notes](portfolio/release_notes/M0-M1.md)
- [M2 release notes](portfolio/release_notes/M2.md)
- [M3 release notes](portfolio/release_notes/M3.md)

---

## Licences

- All Floors AI application code: MIT (see [LICENSE](LICENSE)).
- Qwen3-VL-8B-Instruct weights: Apache-2.0.
- llama.cpp: MIT.
- React, Three.js, FastAPI, Pydantic, Vite: MIT/BSD-style licences; see the dependency manifests.

Model files are downloaded by the setup script and are not redistributed in this repository. See [docs/MODELS.md](docs/MODELS.md) for the verification record.
