# Demonstration Script — Milestone 3

**Target length:** 90 seconds (a 30-second cut is below).

**Status:** Script only. No video has been recorded.

The recording must show the real application, the real local model and real timings. Do not cut around loading to imply that generation is instant. Do not add fake UI, fake tokens or fake performance numbers. The meshes are detailed procedural assets, not final game art.

## Preconditions

- Backend running at `http://127.0.0.1:8000`.
- Local model installed and **unloaded** before recording, so the model load is visible.
- The project list contains **Neon Vertigo**, **Glacier Research Valley**, **Whitewashed Harbor**, the three M2 samples and the Neon Harbor sample.
- The three M3 projects have preview version 3 and a working **Blueprint** asset section.
- Browser at 1600×900, 100% zoom, dark room, no notifications.
- A ZIP tool ready to show a per-object OBJ/MTL archive and a terrain archive.
- OBS or another recorder at 1080p/60 or 1440p/60; record the browser window, not a mockup.

## 90-second shot list

| Time | Action | What the viewer sees | Narration |
|---|---|---|---|
| 0:00–0:06 | Open the app | Studio, project rail, **TERRAIN v2 · ASSETS v1** | "All Floors AI turns a sentence into an editable 3D game environment. Everything runs on this laptop." |
| 0:06–0:15 | Open **Neon Vertigo**; orbit slowly | 18 towers, magenta and cyan bands, water, rain and light points | "The local model wrote this blueprint. The M3 asset engine built every tower, tree, sign and streetlight from a recipe." |
| 0:15–0:23 | Select **Block 01**; focus | Tiered tower closeup; façade grid, crown and selection box | "Buildings are not one box with a texture. This tower has setbacks, window bands, mullions, a lobby and a crown." |
| 0:23–0:32 | Open **Blueprint**; scroll to Art direction and Asset engine | Palette swatches, 10 of 19 archetypes, 100 unique meshes, 37,842 export triangles | "Art direction is part of the blueprint. The accent colours change real windows, neon and trim, not just a label." |
| 0:32–0:40 | Open **Glacier Research Valley**; orbit | Green valley, snow peaks, river, 200 pines, no roads | "A different prompt gives a different palette and a different asset mix: one pitched pavilion and 200 layered pines." |
| 0:40–0:47 | Focus **Pine 001**; then **Residence 01** | Pine branches and crown; pavilion roof, porch and antennas | "The same object contract covers trees and buildings. Each object keeps an ID, transform, materials and a recipe." |
| 0:47–0:55 | Open **Whitewashed Harbor**; orbit, then focus a balcony residence | Bay in front of a green hillside town, 20 light-walled residences, 90 palms | "The harbour asks for white walls and balconies. The asset chooser selects balcony residences, and the palette keeps the walls light." |
| 0:55–1:03 | Select a building; click **Download OBJ** | ZIP downloads; open `asset.obj`, `asset.mtl`, `metadata.json` | "Per-object export is real geometry: OBJ, MTL and the recipe metadata. The viewport is merged for speed; the data stays independent." |
| 1:03–1:13 | **+** new project; type the harbour prompt; click **Generate** | Empty project, real model load, stage list, inference | "I'll ask for a new harbour. The backend starts its own llama.cpp server and runs Qwen3-VL 8B locally." |
| 1:13–1:23 | Let the stages run; result appears | Blueprint, terrain, detailed assets, checks | "The blueprint is validated first. The plan has 11 operations; 10 run now. Detailed asset meshes are one of them." |
| 1:23–1:29 | Open **Plan** | 10 executable, 1 reserved; detailed-asset row done | "Only PBR materials stay reserved for the next material milestone." |
| 1:29–1:34 | Open **Terrain**; click **Export ZIP** | Terrain ZIP contents | "The terrain export is unchanged: heightmap, normal map, masks, mesh and measured metadata." |
| 1:34–1:37 | Close on the studio | Title and repository URL | "All Floors AI. Local AI environments, built one milestone at a time." |

The model may need a repair attempt. Show it if it happens; do not hide it. If the first attempt passes, say so. All three saved M3 samples passed on the first attempt.

## 30-second cut

1. 0:00–0:05 — studio, open Neon Vertigo, orbit the skyline.
2. 0:05–0:11 — tower closeup and art-direction swatches.
3. 0:11–0:17 — alpine valley, pine closeup, pavilion closeup.
4. 0:17–0:23 — harbour town and balcony residence; Download OBJ.
5. 0:23–0:30 — Plan 10/1, terrain export, title.

## Exact prompts

- `Create an 800m cyberpunk city at night called Neon Vertigo with a dense skyline of 18 towers of different heights, a river through the district, magenta and cyan neon signs, wet streets, 12 vehicles, 36 streetlights, vending machines and a few planters. Use a neon palette with magenta and cyan accents.`
- `Generate a remote alpine research valley at dawn with steep snow-capped peaks, a clear river, a dense pine forest, one small research pavilion with antennas, wooden crates and no roads or vehicles. Use a cinematic palette with cool glacier accents.`
- `Generate a Mediterranean harbor town on a clear late afternoon on lush green coastal hills with 20 whitewashed residential buildings 12-24 m tall with balconies, a curved waterfront road, 90 palm trees, benches, planters, streetlights, a few vehicles and a turquoise bay. Use a natural palette with white walls and turquoise accents.`

## Claims to avoid

- Do not say "photoreal", "production-ready meshes" or "final game assets". The meshes are stylized and low-poly.
- Do not say "PBR materials". Materials are simple colors; PBR materials are planned.
- Do not say "GLB export". Per-object export is OBJ + MTL; GLB export is part of Milestone 8, play mode.
- Do not say "instant" or "real-time" for generation. Inference alone was 7.02–11.77 s in the samples.
- Do not quote FPS from a hidden or captured tab. The field shows `—` when frames are paused.
- Do not say the viewport draws every object separately. It merges geometry by material; the data stays independent.
- Do not say the AI "understands" the scene. It fills a validated blueprint; deterministic engines build the result.
- Do not say the app already generates images or video. Those are roadmap media capabilities.
- Do not say "conversation" for the History tab. Editing by chatting is Milestone 4.

## Recording checklist

- [ ] Model unloaded before the first shot.
- [ ] Real prompt typed on camera.
- [ ] Model loading and inference visible, not cut away.
- [ ] Art-direction swatches and asset statistics shown.
- [ ] At least one per-object ZIP opened.
- [ ] Plan shows 10 executable and 1 reserved.
- [ ] Terrain ZIP opened and its files shown.
- [ ] Repair attempt shown if it occurred.
- [ ] No personal paths, notifications or unrelated windows.
- [ ] Export the video to `portfolio/videos/` and update `portfolio/videos/README.md`.
