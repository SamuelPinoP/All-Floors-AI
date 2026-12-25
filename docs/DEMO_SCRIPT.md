# Demonstration Script — Milestone 3

**Recorded length:** 77.52 seconds at 1600×900.

**Status:** Recorded in [portfolio/videos/m3-demo.webm](../portfolio/videos/m3-demo.webm), also attached to the [v0.3.0 release](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.3.0).

The recording shows the real application and local model. It is one continuous browser capture; model load, inference, scene build and exports are not cut. The meshes are detailed procedural assets, not final game art.

## Preconditions

- Backend running at `http://127.0.0.1:8000`.
- Local model installed and **unloaded** before recording, so the model load is visible.
- The project list contains **Neon Vertigo**, **Glacier Research Valley**, **Whitewashed Harbor**, the three M2 samples and the Neon Harbor sample.
- The three M3 projects have preview version 3 and a working **Blueprint** asset section.
- Browser at 1600×900, 100% zoom, dark room, no notifications.
- A ZIP tool ready to show a terrain archive, and Blender or Godot to open a GLB.
- OBS or another recorder at 1080p/60 or 1440p/60; record the browser window, not a mockup.

## Recorded shot list

| Time | Action | What the viewer sees | Narration |
|---|---|---|---|
| 0:00–0:14 | Open the studio and orbit **Neon Vertigo** | Saved local-AI sample, 18 towers, magenta and cyan lights, water and rain | “All Floors AI turns a sentence into an editable 3D game environment. Everything runs on this laptop.” |
| 0:14–0:21 | Select **Block 01** and focus it | Tower façade, crown and selection bounds | “Buildings are procedural meshes with their own recipe and object identity.” |
| 0:21–0:28 | Scroll **Blueprint** to the asset engine | Palette swatches, archetype and mesh statistics | “Art direction changes real windows, neon and trim.” |
| 0:28–0:34 | Open **Glacier Research Valley** and focus a pine | Green valley, snow peaks, river and layered pine | “The same engine builds a different environment and asset mix.” |
| 0:34–0:39 | Open **Whitewashed Harbor** and focus a residence | White walls, balconies, palms and turquoise bay | “This saved sample uses a light coastal palette.” |
| 0:39–0:43 | Click **GLB** | The object downloads as a 3D model | “Each object exports as a model with its surfaces.” |
| 0:43–0:55 | Create a project, type the prompt and generate | The local model loads on demand; progress and inference remain visible | “The backend starts its own llama.cpp server and runs Qwen3-VL 8B locally.” |
| 0:55–1:02 | Show the new scene and **Checks** | 151 objects; local-AI evidence, measured tokens and timings | “The validated blueprint becomes terrain and detailed assets.” |
| 1:02–1:14 | Select a building; export GLB and terrain ZIP | Selected mesh and both export actions | “The terrain and individual object exports stay on this machine.” |
| 1:14–1:18 | Open **Model** and unload | Model stopped and VRAM returns to 0.0 GB | “Unloading the model frees its GPU memory.” |

The recorded live prompt passed validation on its first attempt. The three saved M3 samples also passed validation on their first attempts.

## Short cut outline

1. Studio, orbit Neon Vertigo, focus a tower.
2. Show art direction, the alpine sample and the harbor residence.
3. Type the prompt, show local generation and export an object and terrain.

## Exact prompts

- `Create an 800m cyberpunk city at night called Neon Vertigo with a dense skyline of 18 towers of different heights, a river through the district, magenta and cyan neon signs, wet streets, 12 vehicles, 36 streetlights, vending machines and a few planters. Use a neon palette with magenta and cyan accents.`
- `Generate a remote alpine research valley at dawn with steep snow-capped peaks, a clear river, a dense pine forest, one small research pavilion with antennas, wooden crates and no roads or vehicles. Use a cinematic palette with cool glacier accents.`
- `Generate a Mediterranean harbor town on a clear late afternoon on lush green coastal hills with 20 whitewashed residential buildings 12-24 m tall with balconies, a curved waterfront road, 90 palm trees, benches, planters, streetlights, a few vehicles and a turquoise bay. Use a natural palette with white walls and turquoise accents.`

## Claims to avoid

- Do not say "photoreal", "production-ready meshes" or "final game assets". The meshes are stylized and low-poly.
- Do not say "PBR materials". Materials are simple colors; PBR materials are planned.
- Export a world as GLB or a Godot project with **Export** at the top. A selected object exports as GLB from its panel. **Game-ready models**, or **For games** on one object, gives a ZIP with detail levels, collision shapes and a picture of each model.
- Do not say "instant" or "real-time" for generation. Inference alone was 7.02–11.77 s in the samples.
- Do not quote FPS from a hidden or captured tab. The field shows `—` when frames are paused.
- Do not say the viewport draws every object separately. It merges geometry by material; the data stays independent.
- Do not say the AI "understands" the scene. It fills a validated blueprint; deterministic engines build the result.
- Do not say the app already generates images or video. Those are roadmap media capabilities.
- Do not say "conversation" for the History tab. Editing by chatting is Milestone 4.

## Recording checklist

- [x] Model unloaded before the first shot.
- [x] Real prompt typed on camera.
- [x] Model loading and inference visible, not cut away.
- [x] Art-direction swatches and asset statistics shown.
- [x] Per-object ZIP export clicked.
- [x] Terrain ZIP export clicked.
- [x] The final VRAM reading reaches 0.0 GB after unload.
- [x] No repair attempt occurred in the recorded run.
- [x] No personal paths, notifications or unrelated windows are visible.
- [x] Video saved to `portfolio/videos/` and `portfolio/videos/README.md` updated.
