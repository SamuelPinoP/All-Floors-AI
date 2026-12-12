# Demonstration Script — Milestone 2

**Target length:** 85 seconds (a 30-second cut is below).
**Status:** Script only. No video has been recorded.

The recording must show the real application, the real local model and real timings. Do not cut around loading to imply that generation is instant. Do not add fake UI, fake tokens or fake performance numbers. The terrain is an editable blockout, not a final game asset.

## Preconditions

- Backend running at `http://127.0.0.1:8000`.
- Local model installed and **unloaded** before recording, so the model load is visible.
- The project list contains **Alpine Dawn**, **Desert Canyon Dusk**, **Tropical Oasis** and the Neon Harbor sample.
- The three M2 projects have previews with `TERRAIN v2 · BLOCKOUT` and a working Terrain tab.
- Browser at 1600×900, 100% zoom, dark room, no notifications.
- A ZIP tool or terminal ready to show the exported terrain archive.
- OBS or another recorder at 1080p/60 or 1440p/60; record the browser window, not a mockup.

## 85-second shot list

| Time | Action | What the viewer sees | Narration |
|---|---|---|---|
| 0:00–0:06 | Open the app | Studio, project rail, viewport badge **TERRAIN v2 · BLOCKOUT** | "Prompt2World turns a sentence into an editable 3D game environment. Everything runs on this laptop." |
| 0:06–0:15 | Open **Alpine Dawn**; orbit slowly | Snow-capped peaks, eroded valleys, green slopes and rock faces | "The local model wrote this blueprint. The terrain engine built the heightfield, eroded it and routed its rivers." |
| 0:15–0:25 | Open the **Terrain** tab | Biome canvas, 129×129 grid, 32,768 triangles, 3 rivers, erosion and hydrology statistics | "These are measured stage results, not decoration. Erosion, hydrology and analysis times come from this build." |
| 0:25–0:33 | Scroll the Terrain tab | Water, sand, grass, rock and snow masks; Export ZIP | "Five 8-bit masks are stored with the project. Snow covers 1.6 percent of the alpine grid; grass covers 42 percent." |
| 0:33–0:41 | Open **Tropical Oasis** | Central lake, sand ring, green island, 200 palms and thin river lines | "The island uses a sea plane and a separate lake surface at its own level. Sand covers 17 percent of its grid; the lake surface is at 40.13 metres, above the 0.93-metre sea level." |
| 0:41–0:49 | Open **Desert Canyon Dusk** | Layered canyon walls, dusk light, dry palette, sparse dead trees | "The canyon sample is a different preset and palette, not a recoloured mountain. Its river network is still present." |
| 0:49–1:00 | **+** new project; type the island prompt; click **Generate** | Empty project, real model load, stage list, inference | "I'll ask for a new island. The backend starts its own llama.cpp server and runs Qwen3-VL 8B locally." |
| 1:00–1:10 | Let the stages run; result appears | Blueprint, terrain, water, rivers, palm vegetation; Checks evidence | "The blueprint is validated first. If the first attempt fails, the app makes one repair request; all three saved samples passed on that second attempt." |
| 1:10–1:17 | Open **Terrain**; click **Export ZIP** | ZIP downloads; show `heightmap.png`, `normal_map.png`, `masks/*.png`, `terrain.obj`, `metadata.json` | "The export is portable: a 16-bit heightmap, normal map, five masks, an OBJ mesh and the measured metadata." |
| 1:17–1:22 | Open **Plan** and **Checks** | 11 operations, 9 executable, 2 deferred; LOCAL AI · VERIFIED RUN; tokens and tok/s | "The AI never executes code. It fills a validated blueprint; a fixed registry decides what can run." |
| 1:22–1:25 | Close on the studio | Title and repository URL | "Prompt2World. Local AI environments, built one milestone at a time." |

The model may take **two attempts** when its first JSON fails validation. Show the repair stage if it happens; do not hide it. If the first attempt passes, say so. Do not pre-record a different run and present it as this run.

## 30-second cut

1. 0:00–0:05 — studio, open Alpine Dawn, orbit the snow and valleys.
2. 0:05–0:12 — Terrain tab: masks and erosion statistics.
3. 0:12–0:18 — Tropical Oasis lake and river; Desert Canyon dry walls.
4. 0:18–0:25 — new island prompt, Generate, real stages and result.
5. 0:25–0:30 — Export ZIP and Checks evidence, then title.

## Exact prompts

- Alpine: `Generate a dramatic alpine mountain range at dawn with steep snow-capped peaks, deep eroded valleys, a winding river and no buildings or roads.`
- Canyon: `Generate a wide desert canyon at dusk with layered rock walls, a meandering river on the canyon floor, sparse dry vegetation and no buildings or roads.`
- Island: `Generate a tropical island with a central freshwater lake, a river, sandy beaches, palm trees and no buildings or roads.`

## Claims to avoid

- Do not say "instant" or "real-time" for generation. The default 129² terrain build measured **1.16–1.32 s**; model inference is separate.
- Do not say "final game assets", "production-ready meshes" or "PBR materials". The viewport is a terrain-plus-blockout preview; materials are Milestone 7.
- Do not say the app already generates images or video. Images and video are roadmap work, not this build.
- Do not call the river-only canyon or alpine scene a sea or lake. Their `water.visible` flag is false because they have no sea or lake surface; river ribbons are still rendered.
- Do not say "vision model" as if image input works. The projector is installed; image input is not enabled.
- Do not quote FPS from a hidden browser tab. The field shows `—` because frames are paused.
- Do not say "conversation" for the History tab. It records runs; multi-turn editing is Milestone 8.

## Recording checklist

- [ ] Model unloaded before the first shot.
- [ ] Real prompt typed on camera.
- [ ] Model loading and inference visible, not cut away.
- [ ] Terrain tab shows real grid, build time, masks and erosion numbers.
- [ ] ZIP opened and its nine files shown.
- [ ] Checks tab shows the real token count and tokens/second.
- [ ] Two-attempt repair shown if it occurred.
- [ ] No personal paths, notifications or unrelated windows.
- [ ] Export the video to `portfolio/videos/` and update `portfolio/videos/README.md`.
