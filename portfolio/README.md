# All Floors AI Portfolio

The [Milestone 4 chat evaluation](benchmarks/m4-chat.md) records the local
model's results on 50 independent scene edits.
The [street demo](videos/m4-demo.webm), [screenshot](screenshots/32-m4-market-street.png)
and [release notes](release_notes/M4.md) show five local-AI chat edits.

## Milestone 3 release v0.3.0

The [scene chat screenshot](screenshots/30-m4-chat.png) shows a saved edit and its object link. This browser capture uses the labelled deterministic fallback.

The [edit history screenshot](screenshots/31-m4-edit-history.png) shows the saved batch and undo and redo controls.

This folder contains the recruiter-facing evidence for Milestones 0–3. All Floors AI v0.3.0 is published. The screenshots and screen recording were captured from the running application with the local model; [the GIF](demo/prompt-to-scene.gif) is labelled as the deterministic fallback. No mockups or invented performance numbers.

## Milestone 3 screenshots

| File | What it shows |
|---|---|
| `screenshots/19-m3-neon-vertigo.png` | Neon Vertigo: 18 towers, water, neon bands, light points, rain and 156 objects |
| `screenshots/20-m3-neon-tower.png` | Tiered tower closeup: façade grid, crown and selection bounds |
| `screenshots/21-m3-alpine-valley.png` | Glacier Research Valley: snow peaks, green valley, river, 200 pines and no roads |
| `screenshots/22-m3-alpine-pines.png` | Layered pine closeup with branches and a lighter crown |
| `screenshots/23-m3-harbor-town.png` | Harbor town beside the bay: waterfront residences, palms, green hills and 178 objects |
| `screenshots/24-m3-harbor-palms.png` | Fanned palm beside the bay with leaf blades |
| `screenshots/25-m3-asset-panel.png` | Art-direction swatches and asset-engine statistics |
| `screenshots/26-m3-plan.png` | Plan summary: 10 executable, 1 reserved, 158 objects |
| `screenshots/27-m3-plan-detail.png` | Detailed-asset task marked done |
| `screenshots/28-m3-harbor-residence.png` | Balcony residence: windows, railings and balconies with water behind |
| `screenshots/29-m3-alpine-station.png` | Pitched research pavilion: roof, porch, antennas and crates |

Screenshots are 2000×1125 captures (1600×900 CSS pixels at 1.25× device pixel ratio). The viewport reported 60.9k–100.2k triangles including terrain and 8–24 draw calls. Exact export geometry (the sum of the per-object Python meshes) was 27,858–60,970 triangles. The export count comes from the Python OBJ builder, not the browser merge. FPS in a screenshot is not a performance claim; the browser can pause frames in a hidden tab.

## Milestone 3 sample projects

`sample_projects/` contains three real local-AI projects and nine per-object asset ZIPs:

| Project | File | Terrain | Objects | Asset types | Export triangles | Tokens | Tok/s | Attempts |
|---|---|---|---:|---:|---:|---:|---:|---:|
| Neon Vertigo | `m3-neon-vertigo.json` | coastal, 800 m, 60 m, night rain | 156 | 10 | 37,842 | 341 | 40.8 | 1 |
| Glacier Research Valley | `m3-alpine-observatory.json` | valley, 1,200 m, 350 m, dawn | 211 | 4 | 27,858 | 304 | 43.3 | 1 |
| Whitewashed Harbor | `m3-harbor-terraces.json` | coastal, 1,200 m, 120 m, dusk | 178 | 6 | 60,970 | 517 | 43.9 | 1 |

All three used the real Qwen3-VL 8B Instruct Q4_K_M model and passed validation on the first attempt. The request wall time was 22.5 s for Neon Vertigo (which loaded the model), then 9.2 s for Glacier Research Valley and 14.0 s for Whitewashed Harbor with the model loaded; inference alone was 7.02–11.77 s, the asset stage 19–53 ms and the preview build 1.52–1.65 s. These are single-machine measurements. Warnings remain visible in the saved Checks data: the road-access warning on the roadless alpine scene, 78 of 80 props placed in Neon Vertigo, and 68 of 70 props plus 2 steep building sites in Whitewashed Harbor.

Each project has three exported assets. The ZIPs contain `asset.obj`, `asset.mtl` and `metadata.json` for one object. Every `usemtl` group has a matching `newmtl` and the body colour matches the recipe. The original M3 engine introduced 19 archetypes; the current builder also includes the parametric building recipe from M4, for 20 archetypes across 12 category labels. The three saved M3 samples exercise 15 of the original types. The Python export builders mirror the TypeScript viewport builders step for step; the current CI parity check compares 588 objects / 1,176 meshes across 20 archetypes. The plan runs 10 of 11 operations; `materials.pbr` remains reserved and is planned.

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
- `../docs/MILESTONE_3.md` — Milestone 3 report.
- `../docs/MILESTONE_2.md` — Milestone 2 report.

## Release notes

- `release_notes/M3.md` — version 0.3.0 features, fixes, known issues and verification.
- `release_notes/M2.md` — version 0.2.0, retained for history.
- `release_notes/M0-M1.md` — version 0.1.0, retained for history.

## Videos

The 77-second local-AI screen recording is in [`videos/m3-demo.webm`](videos/m3-demo.webm); [videos/README.md](videos/README.md) describes the capture and its measured run.

## Reproduce

```bash
# backend tests
cd backend
../.venv/Scripts/python.exe -m pytest -q

# asset builder parity (needs Node.js and the frontend packages)
cd ..
.venv/Scripts/python.exe scripts/check_asset_parity.py

# frontend production build
cd frontend
npm run build

# run (from the repository folder, in PowerShell; start.bat does the same)
cd ..
powershell -ExecutionPolicy Bypass -File start.ps1
```

Open `http://127.0.0.1:8000`. The model setup is in `../docs/HELP.md` and `../docs/MODELS.md`. To regenerate the three M3 samples after an asset change, run `../.venv/Scripts/python.exe scripts/generate_asset_samples.py` while the backend is running. To refresh the M2 terrain samples, run `../.venv/Scripts/python.exe scripts/refresh_terrain_samples.py`.
