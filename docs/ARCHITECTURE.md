# All Floors AI Architecture

**Last updated:** 2026-12-18

## 1. Context and constraints

All Floors AI turns natural-language requests into editable 3D game environments. The first three milestones establish the application shell, the local AI prompt interpreter and the project's own procedural terrain and asset engines. Milestone 4 adds typed scene edits and parametric buildings; the [roadmap board](https://github.com/users/SamuelPinoP/projects/6) tracks the remaining work.

The long-term product direction includes images, video and other media. The current build produces a 3D terrain, detailed procedural assets, project JSON, a terrain ZIP, and the world or one object as a GLB model. It does not generate images or video.

Hard constraints:

- Windows 11, RTX 4070 Laptop with 8 GB VRAM, 32 GB RAM.
- All inference and generation run locally. No paid APIs, cloud inference or credits.
- Quantized models and sequential model execution.
- The model must never execute arbitrary code.
- The application must remain useful without the model (deterministic fallback, clearly labelled).
- Every generation must be reproducible from a seed.

## 2. Subsystems

The product vision defines five subsystems. Their current state:

| Subsystem | Current implementation | Future |
|---|---|---|
| **A. AI orchestrator** | Prompt parsing, local Qwen3-VL call, normalization, Pydantic validation, repair, semantic checks, registered planner, generation history, saved scene chat and deterministic fallback | Reference images (M9) |
| **B. Terrain engine** | A grid of about 4 m (129 to 257 points a side), ten landforms cut by rain (stream-power, droplet and thermal erosion), priority-flood hydrology, D8 flow, rivers, lakes, masks, normals, curvature and ZIP export | LOD and streaming are planned |
| **C. 3D asset engine** | M3 engine: 19 base archetypes plus the M4 parametric building recipe; art-directed materials | Image-to-3D adapter (M9); PBR materials are planned |
| **D. Environment assembly** | Deterministic placement with slope, water, road and spacing constraints; road splines; stable object IDs; typed add, update, move and delete commands | Selective regeneration (M4), collision (M8); road splines as first-class data are planned |
| **E. Export and preview** | Three.js viewport with merged asset rendering, selection, hierarchy, project JSON, terrain ZIP, GLB models and a Godot project made from what the viewport draws | Unreal and Unity adapters are planned |

## 3. Runtime diagram

```
┌─────────────────────────────────────────────────────────────┐
│ Browser: React 19 + TypeScript + Vite + Three.js            │
│  project rail · viewport · inspector · performance panel    │
└───────────────┬───────────────────────────────┬─────────────┘
                │ REST                          │ SSE
                ▼                               ▼
┌─────────────────────────────────────────────────────────────┐
│ FastAPI (127.0.0.1:8000)                                    │
│  api.py ── GenerationService ── LocalModelManager           │
│              │                       │                      │
│              ├── schemas.py          └── llama-server       │
│              ├── normalize.py            127.0.0.1:8080     │
│              ├── validation.py             │                │
│              ├── planner.py                ▼                │
│              ├── engines/terrain.py    Qwen3-VL 8B Q4_K_M   │
│              ├── engines/erosion.py                         │
│              ├── engines/hydrology.py                       │
│              ├── engines/blockout.py                        │
│              ├── engines/assets.py                           │
│              ├── engines/terrain_export.py                  │
│              └── store.py (SQLite)                          │
└─────────────────────────────────────────────────────────────┘
```

The backend serves the built frontend from `frontend/dist` at `/`. In development, Vite runs on 5173 and proxies `/api` to 8000.

## 4. Backend modules

| Module | Responsibility |
|---|---|
| `app/main.py` | App factory, lifespan, sample seeding, static mount, CORS |
| `app/api.py` | REST and SSE routes, request models, error mapping, terrain export |
| `app/config.py` | Paths, ports, context size, timeouts, feature flags; all overridable by environment variables |
| `app/store.py` | SQLite schema, project CRUD, generation history, and a copy of the worlds before a new version changes how they are saved |
| `app/world_file.py` | World files: writes, checks and reads the open format of [WORLD_FORMAT.md](WORLD_FORMAT.md) |
| `app/schemas.py` | `EnvironmentBlueprint`, plan, validation and engine contracts |
| `app/llm/client.py` | Managed `llama-server` lifecycle, health probe, inference, unload |
| `app/maker/` | Objects from pictures and words, see [Making objects](#making-objects) |
| `app/llm/prompts.py` | System prompt, JSON schema description, example blueprint |
| `app/llm/edit_prompts.py` | Schema-constrained chat-edit prompt and compact scene summary |
| `app/llm/room.py` | What of a world the model gets to see, so that its answer still fits in its memory |
| `app/orchestrator/signals.py` | Prompt signals, seed derivation, count parsing |
| `app/orchestrator/normalize.py` | Tolerant normalization of model output |
| `app/orchestrator/heuristic.py` | Deterministic fallback blueprint |
| `app/orchestrator/validation.py` | Semantic checks and validation report |
| `app/orchestrator/planner.py` | Registered operations, dependencies, execution status |
| `app/engines/noise.py` | Perlin-style gradient noise, fBm, ridged multifractal, smoothing |
| `app/engines/terrain.py` | M2 heightfield pipeline, presets, water bodies, analysis, masks, normals and stage timings |
| `app/engines/landforms.py` | Base form of each preset, stream-power valleys, rock layers, beaches and fine detail |
| `app/engines/rivers.py` | River courses from source to mouth, water levels, widths, beds and banks |
| `app/engines/erosion.py` | Hydraulic droplet erosion and thermal talus erosion with measured statistics |
| `app/engines/hydrology.py` | Priority-flood fill, D8 flow directions, flow accumulation and river tracing |
| `app/engines/terrain_export.py` | Heightmap, normal map, masks, OBJ and metadata ZIP |
| `app/services/parts.py`, `pieces.py` | What an object does in Play, checked; the pieces that games are made of |
| `app/engines/game_export.py` | A finished game: the player from the studio's build, one world and a page, as a ZIP |
| `app/engines/asset_mesh.py` | An older builder of the same recipes, for triangle counts |
| `app/services/starters.py` | The things the Add panel offers in every world. One line each: a name, a group and what `add_object` would take. `viewport/portrait.ts` draws their pictures from the same models that land in the world |
| `app/engines/assets.py` | 19-archetype catalog, deterministic recipes, art-direction colour use |
| `app/engines/blockout.py` | Roads, placed objects, detailed asset recipes, lighting, preview v3 payload |
| `app/engines/people.py` | Who lives in a world: their bodies, clothes, names and where they stand |
| `app/services/generation.py` | End-to-end pipeline, repair, fallback, placement checks, rebuild |
| `app/engines/figure.py` | What is set exactly about somebody: body, face, haircut, outfit and skin |
| `app/services/designs.py` | Makes several designs from one description, and the next ones from an answer or from one that was liked |
| `app/services/houses.py` | Houses asked for in the chat, read by rules: size, floors, colour, walls, roof, mood and what waits inside. Makes four designs and says what it didn't understand. Nothing is built until one is picked: it goes where the words say (`whereabouts.py`), or somebody carries it to its place, or it waits in Created |
| `app/services/enemy_designs.py` | Several designs of one new enemy, by rules: 16 plans of a body, a way to get about, attacks and colours, of which four go out. What was asked for holds in every one of them. The picker in the studio lets each fight somebody nobody sees (`Duel` in `viewport/magic/practice.ts`, which the panel of an enemy uses too; there, one without a body for fighting is its own model read from a file, moved by `magic/doll.ts`), and the one that is picked is an ordinary thing with a `foe` part |
| `app/engines/creatures.py`, `app/services/creature_words.py`, `creature_ways.py`, `creature_edits.py` | Animals and monsters. The first holds the fifty kinds: their names, sizes, colors, voices and how each fights. The others read how one looks out of a sentence, hold the ways in which several designs of it differ, and read sentences that change one in the world. The bodies are in `viewport/creatures/kinds.ts` under the same names, which a test compares |
| `app/services/wall_chat.py`, `app/engines/walls.py` | Walls asked for in the chat, and sentences like "make the wall taller", read by rules. The second holds what a wall can be made of; `pieces/walls.ts` in the studio has the same words, which a test compares |
| `app/services/wishes.py`, `app/services/oceans.py`, `app/engines/ocean.py` | Several things in one sentence, such as "an ocean with a bridge that goes to a horror mansion": taken apart, land and water first, and what can't be made is named. `ocean.py` lets the sea in along one side of a world that is there and raises an island in it. It changes the land that the preview holds, so nothing else is laid out again; the edit log keeps one ocean, applied where the first one came in the way the last one says. |
| `app/services/bridge_chat.py`, `app/engines/bridges.py` | Bridges asked for in the chat, and where one lies: from one dry bank to the other, over any river, lake or sea. A bridge that is moved keeps both ends on the ground. |
| `app/services/water_chat.py` | Rivers, lakes and waterfalls asked for in the chat, and sentences like "make the river 2 m deeper". It decides where water runs (down the slope, round houses, to the nearest level place or cliff) and how large it is; the studio digs the bed |
| `app/services/created.py` | What people made or brought in, in any world, for the Created list in Add. An entry holds the whole look of a thing in the `created` table, so it outlives its world. Every edit that adds or changes such a thing updates its entry, worlds from before the list are read once, and an `add_asset_instance` that isn't in a world's own library is looked up here |
| `app/services/describe.py` | Reads how somebody should look from words, and changes them that way |
| `app/services/people_chat.py` | People in the chat. Simple sentences ("Send Mara to the lake and back") are read here first, exactly and without the model. The model may answer with the same two directions, `add_person` and `direct_person`, in words. `carry_out` finds the places and people they mean and turns them into ordinary edits |
| `app/engines/seam.py`, `join.py`, `cut.py` | Joining a floor's land to its master's: where one gives way to the other, the lift, rivers and roads that run on, and what stands where. `cut.py` makes a floor's first scene from the master's land |
| `app/services/floors.py`, `floors_chat.py` | The maps under a master: their places, their versions, and replaying the master's edits over newer ones. The second reads sentences like "Bring floor 1 into the master" without the model |
| `app/services/floor_files.py` | A master in a world file, with its floors as world files inside it |
| `app/services/quick_chat.py` | Everyday sentences about single things, read by rules before the local AI is asked: things to add with their number, color, size and place, and what is there made bigger, moved, turned, colored or taken away, and the weather and the hour. A sentence that isn't understood to its last word goes on to the model. Another light goes through `relit` in `engines/blockout.py`, which doesn't make the land again |
| `app/services/chat_edit_fallback.py` | Conservative deterministic parser for simple chat edits when local inference is unavailable or invalid. |
| `app/services/placing.py` | Where the things that chat adds stand, whoever planned them: along the nearest road, on free, dry ground, near what is selected or looked at. It keeps a place that the message asks for, and moves it only as far as it takes to be free |
| `app/services/replies.py` | The one plain sentence that answers a chat edit, and which of its words stand for which objects |
| `app/hardware.py` | VRAM, RAM, CPU and platform telemetry |
| `app/sample.py` | The curated world the studio starts with |

## 5. Generation data flow

1. **Parse.** Validate prompt length; derive a deterministic seed from the prompt.
2. **Model probe.** `LocalModelManager.probe()` checks `127.0.0.1:8080/v1/models`.
3. **Load if needed.** Start `llama-server` with the pinned model, context 8192, `-ngl 99`, one parallel slot. Wait up to 180 s. Reuse an external server without killing it.
4. **Inference.** Send the system prompt and user prompt with `response_format: json_object`, temperature 0.2, fixed seed, max 2000 tokens.
5. **Extract and normalize.** Strip code fences, find the JSON object, repair enums, counts and prop names.
6. **Validate.** `EnvironmentBlueprint.model_validate`. On failure, send the validation messages back once for a repair.
7. **Semantic checks.** Object budget, road access, street props, placement, reproducibility, terrain output and generation scope.
8. **Plan.** Build 12 registered tasks with dependencies. 11 are executable; 1 is reserved for PBR materials, which are planned.
9. **Build preview.** Run the deterministic engines in a worker thread: terrain, erosion, hydrology, analysis, placement, detailed asset recipes, lighting and assembly. Measure each stage.
10. **Execute plan.** Attach measured durations; only implemented tasks become `done`. Preview version 3 stores object recipes and asset statistics.
11. **Save.** Write blueprint, plan, preview, validation, engine and a history entry to SQLite.
12. **Stream.** SSE events for every stage, then a final `result` event with the project.

The terrain ZIP is generated on request from the saved preview. It is not part of the generation stream.

The UI never invents progress. Stage timings come from the backend; the studio says each stage in plain words (`lib/stages.ts`).

When the world arrives, `SceneView.arrive` builds and shows it one part at a time: land, water, plants, buildings (`viewport/arrival.ts`). Each part rises into place once it is built. With reduced motion, or for a world that was saved before, everything shows at once.

Built for the keyboard and screen readers: a control that waits for a save is `aria-disabled` instead of `disabled`, so it keeps the focus (`pressable` in `ui/Button.tsx`, `held` in `ui/Field.tsx`); a closed panel gives the focus back to what opened it (`Dock.tsx`); the world view takes the arrow keys (`viewport/keyView.ts`). Text sizes and breakpoints follow the browser's text size.

## 6. Blueprint contract

`EnvironmentBlueprint` is the only interface between the model and the engines.

- `theme`: cyberpunk, coastal, natural, industrial, fantasy, modern, post_apocalyptic.
- `terrain`: preset, size 100–2000 m, relief 4–450 m, water coverage 0–1, roughness 0–1, seed.
- Terrain presets: mountains, hills, valley, canyon, plateau, island, mountainous island, coastal, lake and flat.
- `buildings`: count 0–60, style, height range, footprint width and optional depth, district. A two-number footprint keeps its width and depth through placement. `gardens` is on by default.
- `roads`: network, width, main roads, sidewalks.
- `props`: up to 10 entries from a fixed prop enum, count 0–120 each.
- `vegetation`: species, count 0–400.
- `people`: count 0–60. Villages, towns and cities have some unless the prompt rules them out.
- `water`: sea, river, lake.
- `lighting`: time of day, weather, fog, neon.
- `art_direction`: palette, accent colour and secondary colour. Supported palettes are cinematic, vivid, muted, noir, neon and pastel. Colours are normalized to hex.
- `key_landmarks`, `assumptions`: display-only text.

Unknown fields are ignored. Out-of-range values are clamped by the normalizer or rejected by Pydantic. The model cannot add new operation names, file paths or code.

## 7. Registered operations

| Operation | Subsystem | Status |
|---|---|---|
| `terrain.heightfield` | Terrain Engine | Implemented (M2) |
| `terrain.hydrology` | Terrain Engine | Implemented (M2) |
| `terrain.erosion` | Terrain Engine | Implemented (M2) |
| `roads.network` | Assembly Engine | Implemented (preview) |
| `assets.buildings` | Asset Engine | Implemented (massing) |
| `props.scatter` | Assembly Engine | Implemented (preview) |
| `vegetation.scatter` | Assembly Engine | Implemented (preview) |
| `people.settle` | Assembly Engine | Implemented |
| `lighting.setup` | Export & Preview | Implemented |
| `preview.assemble` | Export & Preview | Implemented |
| `assets.detailed_mesh` | Asset Engine | Implemented (M3) |
| `materials.pbr` | Asset Engine | Deferred (planned) |

Dependencies are explicit (`t04` depends on `t01` and `t03`, for example). The Plan tab shows the dependency graph, parameters, measured duration and deferred milestone. The summary is **11 implemented, 1 deferred**.

## 8. Engines

### Terrain engine (M2)

- **Grid:** points about 4 m apart: 129 a side up to 550 m, 193 up to about 825 m and 257 above. Rain works on at most 129 points a side, and the finer ground is drawn over it.
- **Shape:** deterministic gradient noise with domain warp, fBm and ridged multifractal. Ten presets: mountains, hills, valley, canyon, plateau, island, mountainous island, coastal, lake and flat.
- **Landforms:** each preset draws a base form from gradient noise (`landforms.base_form`). Then rain cuts it (`carve_by_rain`): the more ground drains through a cell, the deeper it cuts, which leaves ridgelines, faces and side valleys. A mountain range is pushed up a little before each of seven passes. Canyons and plateaus get rock layers, coasts get beaches and low cliffs.
- **Erosion:** hydraulic droplets carry sediment downhill and deposit it; thermal talus moves material off steep slopes. Statistics report moved material in approximate cubic metres, not a net volume.
- **Hydrology:** priority-flood fills closed basins, D8 flow directions route water downhill and flow accumulation finds the largest rivers. `rivers.lay_river` gives each one a level that only falls and a width that grows, and shapes its bed and banks. In a valley or canyon the main river follows the floor. A lake is a disc fitted to its hollow, below the lowest pass out of it; the sea is a global plane.
- **Analysis:** slope, elevation, curvature, vertex normals and five 8-bit masks: water, sand, grass, rock and snow. When the prompt asks for snowy peaks, snow lies on the top of any land, but not on cliffs. The Terrain tab and export metadata report slope mean, curvature mean and mean absolute curvature. Snow requires high absolute elevation and is disabled for warm presets; canyon and plateau presets reduce grass.
- **Mesh:** the viewport builds a terrain mesh from the heightfield and renders rivers and lake discs separately. River-only scenes do not show a sea plane.
- **Ground shape:** a world stores one height every few metres. `viewport/ground/shape.ts` draws a smooth surface through them with a point about every metre, and gives each river a bed of its own width, so shores, banks and ridges are curves. `groundHeight` reads that surface, and so do the water, the plants, the roads and every foot. `ground/tiles.ts` draws it in tiles, with every point near the viewer and every second or fourth further away. `ground/roadbeds.ts` lays every road into it, cut into a slope on one side and banked up on the other, at heights that are smooth and level where two roads meet; `ground/pads.ts` levels it under buildings and in front of their doors, and puts what stands around on the new ground. `onSolidGround` does both when a world is opened or changed, and a road or a building that goes away leaves the land as it was. The world's own heights stay what is saved, edited and sent to the backend.
- **Beds of drawn water:** `viewport/ground/waterbeds.ts` shapes that ground to every river, lake and waterfall that people draw. A river takes its level from the lowest ground across it and never rises, so it lies under both banks on slopes and bumps too; a waterfall leaves a cliff and lands in a pool. The land before it is kept, so moving or removing water leaves nothing behind. The order is always the same: the land, its own rivers, drawn water, roads (`roadbeds.ts`), level ground under buildings (`pads.ts`). The saved height of a drawn point isn't used.
- **Ground surface:** `viewport/groundTextures.ts` draws seven tiling surfaces once on the graphics card (grass, soil, rock, sand, snow, fallen leaves and paving) with colour, height, normals, roughness and shade. Each is a program of its own (`surfaceTextures.ts`), and all are handed to the driver before the first is waited for. `viewport/terrainSurface.ts` blends them per pixel from the biome masks, slope and height, projects rock from the side on cliffs, and wears soil beside roads and buildings (`viewport/groundUse.ts`). This is preview rendering: the terrain ZIP still exports the masks, not these surfaces.
- **Grass that somebody chose:** `preview.grass` holds one look for all of it (colour, height, thickness, dryness, flowers) and the strokes of a brush, each with a look or none, which rubs out (`services/grass.py`, `lib/grass.ts`). `viewport/grassPaint.ts` draws them into a small picture with three layers; a look for the whole land is one point of it. The ground's shader and the places of the plants (`meadow/places.ts`) read it, so blades, soil and far meadows have the same colour, and a land without a choice reads nothing. `components/GrassEditor.tsx` opens on a click on grass (`SceneView.grassAt`), and `services/grass_chat.py` reads sentences about it.
- **Quality level:** `viewport/quality.ts` picks low, medium or high from the graphics card's name; see [Speed](#speed).
- **Placement contract:** `height_at(x, z)`, `slope(x, z)`, `is_land(x, z)` answer for the sea, every lake and every river. A bridge passes `over_rivers=True`.
- **Export:** `GET /api/projects/{id}/terrain/export` creates a ZIP with `heightmap.png` (16-bit grayscale), `normal_map.png` (8-bit OpenGL-style tangent-space RGB), `masks/*.png` (8-bit grayscale), `terrain.obj` (vertices, UVs, vertex normals and triangles) and `metadata.json` (settings, water, erosion, hydrology, rivers and counts, including normal-map space). The handler runs the export in a worker thread.
- **Performance:** pure Python. On one Linux machine, `scripts/benchmark_terrain.py` took 1.6–2.8 s for 129×129 points before the landform rework (#163), and 0.7–1.2 s after it. 193×193 takes 1.1–1.4 s and 257×257 takes 1.5–1.7 s. `portfolio/benchmarks/m2-terrain.md` has the older numbers from the owner's PC.

The preview payload (`version: 3`) stores heights, masks as base64 u8 bytes, erosion and hydrology; water bodies and rivers are top-level preview data. It also stores per-object asset recipes and asset statistics. Normals and curvature stay in the `Heightfield` for placement and display. The export regenerates normals and the normal map from the saved heights. Rebuilds use the saved blueprint and seed.

### Speed

**Budget:** 60 frames per second on average at 1920 × 1080, on High, on the owner's RTX 4070 Laptop, in each of the six worlds of the quality audit (`portfolio/audit`). A change that breaks it is not done.

- **Levels:** Low, Medium, High and Ultra in `viewport/quality.ts` say how much a frame may cost: pixels, shadow maps, grass, trees, reflections and detail. *Automatic* picks one from the graphics card's name. Someone can pick another in Settings, and the PC remembers it.
- **When it's too slow:** on Automatic, `Pace` watches the frame rate. Below 24 frames per second for about three seconds, the picture gets a little softer, twice at most. If that isn't enough, the world goes one level down. That redraws everything, so it waits until Play ends, and the studio says it did.
- **Speed test:** *Test this world* under Details, Speed flies once around the world, right across it while looking left and right as people do, and looks around at eye height (`viewport/speedTest.ts`). It's the same flight every time. It tells the average, the slowest hundredth of the frames, and how long the graphics card worked on each, where the browser tells.
- **While the AI works:** nothing is drawn from the question to the answer, in the chat, in a talk with somebody and while a world is made (`lib/stillWorld.ts`, `hold` in `viewport/SceneView.ts`). The last picture stays, dimmed. *Stop* gives the words back.
- **With and without the AI:** *Compare* under Details, Speed flies the speed test's way with the local AI on the card and without it, and says whether that makes a difference on this PC (`lib/aiCompare.ts`).
- **One top bar:** the studio's window has no title bar of its own. The page's top bar moves it (`app-region: drag`), and minimize, maximize and close lie over its right end (`WindowButtons` in `packaging/windows/installer/StudioChrome.cs`), so they also work when the page hangs. The page says how high its bar is and is told how much room the buttons need (`frontend/src/lib/studioWindow.ts`); Play and the opening screen have a slim bar for the same. The window keeps Windows' own frame styles, so snapping, layouts and the taskbar's menu work, and answers that all of its area is the page's.
- **Updates by itself:** `SelfUpdate.cs` asks for the newest version at each start, beside everything else, so a start never waits for it. It reads the version from where the address of the newest release leads, which needs no account and has no limit an hour. `Updater.cs` gets the setup file, checks its checksum and hands over to it. What was tried is written down, so a start after an update that failed says so instead of trying again in a circle.
- **The right graphics card:** a laptop often has a slow card in its processor and a fast one beside it. A page can only wish for the fast one (`powerPreference`), and on Windows that wish is ignored, so the studio's window and exported games start WebView2 with `--force_high_performance_gpu`. Microsoft doesn't promise that switch for the future. Speed therefore names the card that draws, and warns when it isn't the NVIDIA card that the PC has (`viewport/quality.ts`).
- **What makes it slow:** *Find what's slow* in the same place draws the picture on screen with and without each part (shadows, ground, trees, buildings and so on), one part a frame, and takes the middle of several tries (`viewport/costs.ts`). It waits for the graphics card after each picture, so a part's time holds the processor's and the card's work. The heaviest objects share the time of their part by how many triangles they bring, copies counted together. Every part and object comes with what to do about it.
- **Benchmark:** `scripts/benchmark_viewport.py` runs that test in the six worlds in a 1920 × 1080 window and writes `portfolio/benchmarks/viewport.md`. It needs a PC with a graphics card. CI draws on a processor, so its tests prove that the speed test runs and nothing about speed.

### Asset engine (M3)

- **Catalog:** the M3 base contains 19 archetypes in 12 category labels. Issue #23 adds a parametric building recipe with modern, classic, industrial and futuristic styles, adjustable floors and footprint, wall color and material, window grid, roof and door. The details panel offers the same choices for every building (`components/BuildingEditor.tsx`, `lib/buildingShape.ts`); one that was generated without them takes them from how it is drawn. Vegetation: pine, broadleaf, palm, dead tree. Props: streetlight, vehicle, neon sign, billboard, bench, planter, crate, vending machine, dumpster, antenna.
- **Recipe:** every object carries its archetype, parameters, variant, seed, materials and triangle count. Recipes include only parameters the builders read, plus the seed that sets `variant`; the studio and the Python builder use the same names and values. The preview's `unique_meshes` stat counts distinct built geometry (archetype, dimensions, parameters and materials), not recipe JSON.
- **Materials:** recipe materials are body, trim, glass and glow; builders also emit a foliage surface for trees and palms. Palette and accent colours from `art_direction` are mixed into the materials; a near-white accent lightens building walls. Both builders shade with the same rounded sRGB channel multiply.
- **Builder:** `frontend/src/viewport/assets.ts` builds what you see and what you export. `backend/app/engines/asset_mesh.py` is an older Python builder of the same recipes. Only the triangle counts use it, so a new look needs no second version there.
- **Models that people bring:** the Add panel takes GLB files with their pictures from any 3D program. `app/services/own_models.py` checks one (it must be whole, uncompressed and hold triangles), measures it, and keeps the file once in `models` in the data folder, named after its content. `viewport/models/anyModel.ts` turns it into one shape for each of its materials, uses `_LOD1` and on for further away, and leaves out `UCX_` shapes. A model that came with one level, or was changed in the studio, gets two lighter copies a moment later: `models/simplify.ts` folds its sides away in a worker, the ones that change the surface least first, along hard edges, picture borders and rims only (`models/lighterCopies.ts`). The file stays as it is; the world, exported games and the game pack use the copies. `streets/props.ts` draws it like the studio's own finished models, so it is in every export, in games and in world files.
- **Rendering:** solid triangles merge into structure, metal, foliage and wood buckets, plus a glow pass. A `faceIndex` range maps a raycast hit back to the object ID. This keeps draw calls low (8–24 in the captured views) while objects stay independent data.
- **Export:** the studio makes the file, see [Exports](#exports).
- **Limits:** stylized low-poly meshes, no textures, no PBR, no LOD, no animation. The model can still choose an unsuitable archetype; the deterministic chooser uses style, height and count to reduce this.

### Placement and blockout

`engines/layout.py` holds the choices, `blockout.py` turns them into objects.

- Site: the most level, dry place near the middle, and near water for a waterfront or a village. A settlement faces the shore or lies across the slope.
- Roads: grid, radial, organic, minimal or none. Country roads take the easiest way over the land: round lakes and steep hills, straight across rivers, right through the settlement. A `no roads` prompt keeps the network at none.
- Steep land: no road climbs more than 0.35 m for each metre (`layout.STEEPEST`). Where the easiest way would need more than 3 m of digging, `layout.Climbs` looks for one across the slope, with hairpins as wide as a road needs to turn. `even` then cuts the road into the land and piles it up as little as that takes. Roads that go the same way are one road, and the next one leaves it where the ways part. `lanesOf` in `streets/roads.ts` lays a side road at the height of the one it leaves, for as long as they share the ground. `walkRoads.test.ts` walks a mountain road and a canyon road from end to end with Play's own movement code, in worlds that `scripts/walk_worlds.py` saved.
- Villages: houses stand round a green and along the road, each with its front to it. Homes get a fenced garden with vegetable beds and a path to the door, unless the prompt says "no fences" or "no gardens" (`buildings.gardens`). Beds and paths are `paths` in the preview and are worn into the ground.
- Cities: blocks between streets that cross at right angles, a park next to the centre, and buildings that get lower away from it.
- Ground: `layout.grade` fits the terrain to roads and plots. River beds, banks and shores stay as they are. Buildings that find no lot go wherever they fit near the settlement; steep sites are flagged and their bases extend to the lowest corner.
- Props: streetlights and vehicles are placed along the roads from the centre outwards, benches round the green, the rest against buildings.
- Vegetation: groves with clearings, close and tall inside, thin and low at the edge, plus street, park and garden trees in settlements. Trees avoid water, roads, plots and ground above the tree line.
- Landmark: every preview names one (`landmark`): a village's great tree, a city's tallest tower, a summit, or a great tree on an open rise. `viewport/firstView.ts` frames it; summits use the landscape view.
- The whole world from outside (`SceneView.lookFromOutside`): the camera stands where the whole land fits (`viewport/tableModel.ts`), haze and the finishing steps are left out, and the ground's shader greys the land past the world's edge and draws a line along it (`groundFaint`). `components/WholeWorld.tsx` keeps the names of places over it (`lib/placeNames.ts`), and **Heights** colours the ground by height, in the ground's own shader. Play's map (`components/PlayMap.tsx`) uses the same names.
- Lighting: time-of-day and weather presets, fog, neon accents, rain flag, moon fill, light points.
- Object budget: 1,500 preview objects, and up to 4,000 on 2 km of land, where the usual number of trees grows with the land; truncation is reported.

### A master and its floors

A floor is a project of its own with a `master_id` and a `place` (number, middle, size and quarter turns). Bringing it in is a scene edit of the master, `bring_floor`, that names a **version**: the floor's scene, kept in `floor_versions` under the hash of what it holds. So undo, redo and rebuild work as for any edit, and work on the floor changes nothing in the master until it is brought in again.

- **The join** (`engines/join.py`) starts from the two finished scenes, not from their blueprints. `seam.py` lifts the floor as one piece to the height that needs the least earth, and lets the lands meet along a line that wanders, with slopes that take the room they need. A river that reaches the edge is led on to the nearest water, or out of the world. A road is led to the nearest road over the easiest ground. What stood in the way on the master makes room, and everything goes up and down with its ground. The result has a finer grid, up to 513 points along a side. It is the same every time.
- **Again and again.** Replay takes the newest version of each floor, joins once, and then applies the edits made by hand. They follow a floor that moved, keep their height over the ground, and are left out when their thing is gone. A thing changed by hand in the master keeps that change; `theirs: true` on `bring_floor` drops such changes. Things from floor 2 have ids that begin with `f2_`.
- **Its own look.** `preview.floors` lists the floors with their place, theme, landform and seed. `viewport/lands.ts` says which land a spot is on, and the ground, plants, rocks and wild things ask it, so a red canyon stays red in a green country. A lake or a sea from a floor has an `area` it can't leave.

Every object has a stable ID, label, category, position, size, rotation, colour and asset recipe. The viewport uses these IDs for selection and focus.

### People

- **Data:** a person is a scene object of kind `person` with a `person` block (`Person` in `app/engines/people.py`): age, body, build, hair, hat, top, shoes and colours. `wardrobe` picks clothes that suit the theme and the climate. The same seed gives the same people.
- **What is set exactly:** `figure` in the `person` block (`engines/figure.py`, and `people/figure.ts` in the studio, which a test compares) holds years, weight, muscle, 50 parts of the body and face from -1 to 1, the haircut, outfit, shoes, eyebrows, glasses, the beard's length and colour, and what is on the skin. Whatever isn't set is thrown by dice from the number of the face, so nobody is half made, and a slider starts where the dice left it. `described` keeps the words somebody was made from, for "make a different one".
- **From words:** `services/describe.py` reads a description without the model: `read_looks` takes phrases out of it one kind after another, and what is left at the end is what the reply says it didn't understand. `wear` puts the result on somebody. Steps like "a bigger nose" start from the nose they have, which `now` works out with the same dice as the studio.
- **Designs to pick from:** one new person in chat is answered with four designs and no edit. `services/designs.py` makes them from the words: what was said holds in all four, and what was left open is pushed apart (build, clothes, hair, face, `figure.drawn`). It knows nothing of how people are drawn. The rounds are kept in the chat message (`designs`), so `POST /designs/{message}/more` can add one and `/pick` can place any of them later, as one step to undo. `components/DesignPicker.tsx` only shows designs and reports what was pressed, for whatever makes several of something. Models in it are drawn by the world's own renderer (`viewport/stand.ts`).
- **Houses to pick from:** `services/houses.py` reads "bring another house with something interesting inside" before the model is asked, so it takes no waiting and works without the model. The first design is built at once, because one house is easier to judge in its world than four in a window, and the other three wait in the same `designs` block with `kind: "house"`. A pick replaces the one that stands (`placed`) at its place, as one step to undo. A design holds the whole object (`thing`), which `viewport/stand.ts` draws. Scary houses (`mood` in the building's `params`) and what waits in the front room (`surprise`) are drawn by `buildings/house.ts`, `interior.ts` and `furniture.ts`; `buildings/finds.ts` gives the latter a use rule in Play. `surprises.ts` and `houses.SURPRISES` hold the same names.
- **Offices, towers and flats to pick from:** `services/block_chat.py` does the same for "an office building", "a skyscraper" and "a block of flats" (`kind: "block"`). Its three lists of plans differ in width, height, color and style: `futuristic` is glass, `stepped` gets slimmer as it climbs, `modern` and `classic` are flats. Sizes stay in a range where every design has room for stairs or a lift. A building that somebody asked for wears its color as it is (`Plan.chosen`), where the ones of a generated city are toned to match each other.
- **Walls** are props of the kind `wall`. `viewport/pieces/walls.ts` plans one from its size and four choices (`material`, `top`, `opening`, `at`): where the wall ends under its cap, the hole that is cut right through, and how far it goes into the ground. The drawing, the leaves that hang in it (`hungIn`), and its solid parts for walking, the camera and falling things (`hollowOf` in `rooms.ts`) all follow from that plan. Surfaces are laid in metres, so stones keep their size when a wall is pulled longer. `lib/walls.ts` turns a drawn line into walls that close at the corners. A test looks at every kind from 26 sides and fails when it sees the back of a face.
- **Bridges** are props of the kind `bridge`. `viewport/pieces/bridges.ts` draws one from its size and two choices (`material`, `fall`, how much its right end is higher), and gives the floors and railings that people walk on (`buildings/rooms.ts`). `canWalk` lets feet over deep water where something carries them.
- **By hand:** `components/person/FigureTabs.tsx` has a control for all of it. Changes go through the same preview and undo as any other edit.
- **Files:** bodies, faces, hair and clothes come from MakeHuman, which is in the public domain ([MODELS.md](MODELS.md#free-art)). `scripts/people/bake.mjs` turns its data into `frontend/public/people`: one body with about a hundred ways to change it, clothes and hair that hang on that body, three amounts of detail, and pictures without a colour of their own. What clothes always cover isn't in the files. `--more` makes only what came later (more outfits and haircuts, a felt hat, and `features.bin` with the parts of the face), which leaves the other files as they are. `coats.mjs` sews the long coat and the raincoat: it finds the hem of a jacket, goes on from there with cloth that hangs on the hips and both legs, and paints the folds.
- **Making someone:** `people/recipe.ts` turns a `person` block into a recipe: how much of each change, which outfit, shoes, hair and skin, and the colours. The face follows from the object's id, so it is always the same for one person and different for the next. `people/build.ts` applies the recipe, fits the clothes, leaves out the skin under them and works out the 58 joints. That takes about 20 ms, in a worker (`tailor.ts`). Hats and scarves are sewn row by row in code (`people/woven.ts`), backpacks are modelled there too (`people/extras.ts`), glasses are built to the very face (`people/glasses.ts`), and all of them are fitted to the head and back.
- **Skin:** `people/marks.ts` paints freckles, wrinkles, stubble, dirt, scars and make-up on a copy of the skin's picture for one person. Everybody else shares theirs.
- **Hair:** `people/hair.ts` draws hair twice: first the thick of it, with smooth edges, then its thin ends over whatever is behind. It shines in two bands across the strands, whose direction comes from a small picture beside each haircut (`hair-*-flow.webp`), and lets light from behind through.
- **Crowd:** `people/crowd.ts` shows everyone in the world. Someone within `figureReach` metres is drawn with every picture (`people/pictures.ts` shares them). Someone further away is one simple mesh with the pictures' average colours.
- **What they do:** `doing` in the `person` block is stand, talk, wave or sit. `character/person.ts` works each pose out from the body's own joints, so the same motion suits every body, and blends from one to the next. Feet reach for the ground under them. Eyes blink and wander, and a jaw moves with speech. In a group that talks, one speaks at a time and the others look at whoever does. In Play, someone who stands about looks at a player who comes close and waves once.
- **Walking about:** in Play, whoever has `stroll` walks here and there near home, and whoever has `walk` follows a `route` of up to 24 stops and then turns back, goes round or stays. `people/ground.ts` lays a grid over the world that knows walls, trees, steep and wet ground, roads, pavements and paths, and finds the cheapest way over it. `people/stroll.ts` moves one body along that way and round everyone else. A route is drawn with clicks on the ground, and `people/trail.ts` shows the way it really takes.
- **Talking to the player:** `services/characters.py` answers for one person. It gives the local model who they are (`persona` in the `person` block, or one made up from their name, clothes and world), the hour, the places and people around them with distance and direction, and what was said before. The answer is a sentence and, when they agree to do something, a `DirectPerson` command, which is checked and saved like a chat edit. A plain request such as "go to the well" is understood without the model, and without a model every answer comes from rules over the same facts. Talks are kept in the `talks` table, by project and person. In the studio, `TalkPanel.tsx` shows the talk, `Crowd.talk` holds the person still and turns them to the player, and `SceneView.redirect` shows what they agreed to without leaving Play.
- **Voices:** `lib/voices.ts` uses the speech built into the browser, and only the voices it marks as `localService`: the others send every word to a server. A person's id, age and body pick the voice, its pitch and its pace, and `persona.voice` overrules that. The jaw moves until the voice stops.
- **Exports:** a person goes into a GLB with their skeleton, skin and pictures, and with clips that `character/clips.ts` samples from the same code that moves them on screen: Stand, Walk, Run, Talk, Wave and Sit for one person, and in a whole world what each of them does there. Every clip runs on into its own start. The Godot project plays them. Routes and strolls stay in the studio.


### Making objects

The Add panel can make an object from a picture, or from words by drawing a picture first. It is an optional download, and off on a PC without Windows and an 8 GB NVIDIA card, where the panel says why.

- `app/maker/setup.py` names the files, their makers' addresses and their checksums. The download is the same as the local AI's: it pauses, resumes and checks.
- `app/maker/recipe.py` holds the steps, as ComfyUI takes them: cut the thing out, see how the camera stood, find its shape, work out its form, paint it, then make a closed shape of up to 60,000 triangles with its colour, roughness, metal, bumps and shade baked from the dense one.
- `app/maker/runner.py` starts ComfyUI for one object, on a free port of this PC only, without internet and without add-ons, and ends it afterwards.
- `app/maker/jobs.py` makes one object at a time. An 8 GB card holds the local AI or this, so the local AI is unloaded first and can't load until the object is done (`LocalModelManager.lend`). The result is kept like a model somebody brought, with its source in the library.
- `scripts/check_object_maker.py` checks the steps against the real program. CI runs it on Windows when any of this changes.

## 9. Model manager

- Starts its own `llama-server` process with a fixed command line.
- Writes the runtime log to `.runtime/logs/llama-server.log`.
- Probes `/v1/models`; reuses an external server and marks it `managed: false`.
- `stop()` terminates its own process and frees VRAM; it does not kill an external server.
- Serializes inference with a lock; one request at a time.
- Timeout: 240 s for inference, 180 s for load.
- Reports model file size, context, load time, VRAM hint and license in the UI.

## 10. API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness |
| GET | `/api/system` | App, hardware, model and capability status |
| POST | `/api/system/model/load` | Load the local model |
| POST | `/api/system/model/unload` | Unload the local model |
| POST | `/api/pictures/read` | Say what a photo or a sketch shows, in words that can make a world; the picture isn't kept |
| GET | `/api/projects` | Project summaries |
| POST | `/api/projects` | Create a project |
| GET | `/api/projects/{id}` | Full project document |
| PATCH | `/api/projects/{id}` | Rename |
| DELETE | `/api/projects/{id}` | Delete |
| GET | `/api/projects/{id}/export` | Download project JSON |
| GET | `/api/projects/{id}/terrain/export` | Download terrain ZIP (heightmap, normal map, masks, OBJ, metadata) |
| POST | `/api/projects/{id}/export/godot` | Send the world as GLB, get a Godot 4 project ZIP around it |
| GET | `/api/projects/{id}/world` | The whole world as a `.allfloors` file ([format](WORLD_FORMAT.md)) |
| POST | `/api/worlds` | A new project from a world file, or from a project file of 0.5 and before |
| POST | `/api/sounds` | Keeps a sound file from this PC and says what it is called |
| GET | `/api/sounds/{file}` | A sound that somebody brought |
| POST | `/api/further` | Makes a folder on this PC for a sound that goes to another program |
| GET | `/api/projects/{id}/further` | What went out from a world, and what changed in each folder since |
| GET, DELETE | `/api/further/{place}` | One of those folders. Deleting it leaves whatever somebody made there |
| PUT, GET | `/api/further/{place}/{file}` | A file on its way out, or on its way back |
| POST | `/api/further/{place}/show` | Opens the folder in the PC's own file window |
| GET | `/api/programs` | Which of the suggested programs are on this PC |
| POST | `/api/further/{place}/start/{program}` | Opens what went out in one of them |
| POST | `/api/projects/{id}/export/game` | Title, author, opening words and goal in, a game that plays without the studio out |
| GET | `/api/starters` | What the Add panel offers in every world |
| GET | `/api/projects/{id}/assets` | List what the world was made with and imported models, with recipes, source and license |
| POST | `/api/projects/{id}/assets/import` | Import a local geometry-only OBJ with a name and license |
| POST | `/api/projects/{id}/blueprint` | Generate (non-streaming) |
| POST | `/api/projects/{id}/blueprint/stream` | Generate with SSE stages |
| POST | `/api/projects/{id}/rebuild` | Rebuild the preview from the saved blueprint |
| POST | `/api/projects/{id}/edits` | Apply a validated batch of scene edit commands |
| POST | `/api/projects/{id}/chat/edits` | Interpret one chat message locally, validate its commands, and atomically apply them; reports model or fallback, latency, and token use |
| GET | `/api/projects/{id}/maps` | The master and its floors with their state (`empty`, `new`, `in`, `changed`, `kept`), asked from any of them |
| POST | `/api/projects/{id}/maps` | A new floor: from `words` (empty until it is generated), from the `land` that is there, or from a saved `world` |
| POST | `/api/worlds/together/stream` | Saved worlds, where each comes to lie, and words for the land around them in; a new master with them joined in it out, step by step |
| PUT, DELETE | `/api/projects/{id}/place` | Move a floor, or let it leave its master and stand alone |
| GET | `/api/projects/{id}/people/{person_id}` | Who somebody is, what they say when you walk up, and earlier talks |
| POST | `/api/projects/{id}/people/{person_id}/talk` | Say something to them; returns the answer, its source and the changed project when they agreed to do something |
| DELETE | `/api/projects/{id}/people/{person_id}/talks` | Make them forget |

An edit request is `{ "commands": [...] }`. Commands include `add_object`, `add_asset_instance`, `duplicate_object`, `group_objects`, `update_object`, `move_object`, `delete_objects`, `set_lighting` and `set_terrain`. Length fields accept metres as numbers or phrases with feet, metres, centimetres, or stories/floors; stories use `P2W_STORY_HEIGHT_M` (3.0 m by default). An added object can supply a three-value `size`, or a `height` and `footprint`; updates can provide a full `size` or change only `height` and/or `footprint`. A footprint can be a scalar or a two-number phrase such as `20 by 30 ft`. Values are converted to metres before validation. A successful response contains the updated `project` and a `changes` list. The whole batch is validated against a candidate preview and saved once; a failed command returns HTTP 422 without saving any part of it. Batches contain at most 50 commands, selectors affect at most 100 objects, a world holds up to 1,500 objects, or 6,000 when it is more than a kilometre across or a master with floors, and a project retains at most 5,000 object edit operations. Terrain and lighting values live in the blueprint; object operations are replayed over a rebuilt preview.

The Add panel opens on things for any world (`services/starters.py`), then what this world is made of. Generated recipes and imported geometry remain available after their instances are removed. Imported OBJ files support vertices and faces, up to 4 MB, 20,000 vertices and 40,000 triangles. Export geometry without external materials. Each instance has independent transforms and color. Grouping assigns a shared name and ID for organization. Undo and redo use the scene edit history.

The library's Scene objects tab edits a selected object's surface material. Terrain material edits apply to the terrain surface. Materials support base color, roughness, metalness, normal and opacity PNG maps, plus UV scale, offset and rotation. Base color maps use sRGB. Other maps use linear values. Roughness and opacity use the green channel, and metalness uses the blue channel. The texture painter edits a 256 × 256 base color map. Imported maps support 8-bit non-interlaced PNGs up to 2048 × 2048 and 1 MB. GLB and Godot exports hold the maps as glTF textures.

Chat edits take `{ "message": "...", "selected_object_id": "..." }`; the selection is optional. The local model receives up to 80 relevant scene objects and short river centerlines, and returns schema-constrained edit commands. The backend validates the proposal before applying it atomically, retries one invalid proposal, then tries a labelled deterministic parser for its supported simple phrases. Unsupported or still-invalid requests make no scene changes. The response contains the updated `project`, `changes`, and `engine` metrics including latency and token counts. Its `reply` is one plain sentence, `links` name the objects its words stand for, and `edited_at` is the step in the edit history that the message made, so the studio can undo that step from the answer.

Errors use clear HTTP codes: 400 for invalid prompts or missing terrain output, 404 for missing projects, 422 for invalid edit commands, 503 for model unavailability, 500 for unexpected runtime failures. The SSE stream sends an `error` event instead of a stack trace.

## 11. Storage

SQLite, one file at `backend/data/prompt2world.db` (override with `P2W_DATA_DIR`).

```
projects(
  id TEXT PRIMARY KEY,
  name TEXT,
  prompt TEXT,
  blueprint TEXT,      -- JSON
  plan TEXT,           -- JSON
  preview TEXT,        -- JSON, version 3 with terrain masks, asset recipes and stats
  validation TEXT,     -- JSON
  engine TEXT,         -- JSON
  history TEXT,        -- JSON array, max 20 entries
  picture BLOB,        -- small JPEG for the home screen, with picture_at
  deleted_at TEXT,     -- set by a delete, which can be undone until the app starts again
  base TEXT,           -- the first scene of a world from another program, which has no plan to rebuild it from
  scene_edits TEXT,    -- JSON array of object edits replayed after rebuild
  master_id TEXT,      -- the master this world is a floor of, with its place
  place TEXT,          -- JSON: number, x, z, size_m, turn
  created_at TEXT,
  updated_at TEXT
)
```

`floor_versions(id, content)` keeps the scenes of floors as they were brought into a master, compressed. A version that no edit and no undo step names is dropped when the app starts.

The schema is created on startup. A missing `history` column is added with `ALTER TABLE` for older databases. WAL mode is enabled. Older M1 previews remain readable but do not have masks; rebuilding them upgrades the preview.

## 12. Frontend

- `App.tsx`: project state, SSE consumption, model actions, rebuild, error toast.
- `SceneView.ts`: Three.js scene, M2 terrain mesh, biome colours, water, roads, merged detailed assets, light points, rain, selection, camera and stats. For low-rise coastal towns the reset view frames the densest building cluster from the water side; focusing a low-rise building looks at its front (+Z local axis) from a near-street angle.
- `handles.ts`, `poses.ts`, `mover.ts`: moving, turning and resizing what is selected. `handles.ts` draws three.js' `TransformControls` and the outline over the finished picture and reads the pointer. `poses.ts` is the math: following the ground, staying on the terrain, and the `move_object` or `update_object` commands a drag becomes. They go out as one request, so a drag is one undo step. `mover.ts` moves the object's vertices inside the merged meshes until the saved world comes back.
- **Trying changes out:** `SceneView.tryOut(change)` and `tryObject(object)` draw a change before it is saved, and null goes back. `environment.ts` says which parts differ (world, ground, water, sky, objects), so a slider redraws only its own part and a save doesn't rebuild the terrain. In the panels, `lib/useDraft.ts` shows each value while a slider moves and saves once, as one undo step, when it is let go. `App` saves edits one after the other.
- `marquee.ts`: the frame drawn with Shift held. Lining up, spacing out and turning several things is math in `lib/arrange.ts`, saved as one undo step.
- `steering.ts`, `cameraPath.ts`: the camera in the editor. `steering.ts` sets up three.js' `OrbitControls`, flies while the right button is held, and glides to a view. `cameraPath.ts` is the math: the way from one view to another, and where to stand to see an object with nothing in front of it.
- `brush.ts`: a ring on the ground that paints plants, clears them, or takes the points of a river. While it is out the left button paints and the right one still looks around. A stroke is one `scatter_foliage` or `erase_foliage` command with up to 40 touches in `path`.
- `lib/surfaces.ts`: draws the surfaces in the material panels (brick, wood, gravel and so on) as repeating pictures in the browser: colour, bumps and roughness. Nothing is downloaded. `lib/skies.ts` holds the sky looks.
- `viewport/assets.ts`: builders for the props, on screen and in exports.
- `styles/tokens.css`: the design tokens. Every colour, text size, space, corner, shadow and duration comes from here; `styles/design.test.ts` fails on a colour or size outside them, text under 12 px, contrast under 4.5:1, or a class styled in two stylesheets.
- `ui/`: the shared buttons, fields, sliders, tabs, sections and dialogs. Each component imports its own stylesheet.
- `components/home/`: where the studio opens. A prompt, ideas with pictures of what they really make, and the saved worlds with rename, duplicate and an undoable delete. `lib/worlds.ts` searches and sorts them once there are more than eight. `lib/route.ts` keeps the open world in the address, so Back and reload work.
- `components/maps/`: a master and its floors. `useFloors.tsx` holds what can be done with them, `MapsPanel.tsx` is the panel, `WorldMap.tsx` the map with the floors on it, and `lib/worldMap.ts` draws that map from the land itself, lit from the north west. `components/home/MasterCard.tsx` shows a master with its floors under it.
- `viewport/picture.ts`: takes the small JPEG a world shows on the home screen, a moment after it opens or changes. The backend keeps it with the project (`PUT /api/projects/{id}/picture`).
- `TopBar.tsx`: Home, the world's name, undo and redo, who planned it (local AI, the built-in planner or a sample), Play and Export.
- `ToolStrip.tsx` and `Dock.tsx`: the tools down the left edge and the panels they open. A panel takes room beside the world instead of covering it, and `lib/panels.ts` remembers which ones were open.
- `components/FirstSteps.tsx`: greets a new person once on each PC. `lib/firstSteps.ts` ticks its steps off by listening to the same mouse and keys as the 3D view.
- `components/AxisBall.tsx`: the ball that turns with the view. `SceneView` tells it every new direction, and it moves its six ends itself, so React doesn't draw anything again.
- `components/Finder.tsx`: Ctrl K. `lib/studioActions.ts` lists everything the studio does and has, `lib/find.ts` ranks it. A new tool or action goes on that list too.
- `components/SettingsDialog.tsx`: how the studio works on this PC (`lib/settings.ts`, kept in the browser's storage), every shortcut (`lib/shortcuts.ts`, which buttons and menus use too; a test keeps docs/HELP.md in step) and the version.
- `components/panels/`: Objects, Add, Sky, Water, Plants and the selected object. The rows of Objects come from `lib/outline.ts`: kinds, named groups, stacks of the same thing and single objects. Hidden objects are the editor's own state: `Viewport.tsx` draws the world without them, and with them again for Play and exports. `MaterialEditor.tsx` is Ground and the object's surface.
- `components/panels/DetailsPanel.tsx`: everything technical, in `components/details/`: World, History, Terrain, Checks, Steps, Speed (FPS, triangles, draw calls, memory) and AI.
- `components/details/Terrain.tsx`: the map from above, ground types with percentages, water and erosion statistics, and the terrain export.
- `PromptBar.tsx`: the one place to type. On the home screen it makes a world in a project of its own; in a world it makes changes and shows the conversation.
- `viewport/turntable.ts`: one model by itself, for `AssetWindow`. It shows the very levels, pictures and collision shape that `worldPack.ts` saves, so its numbers are the file's numbers. It draws with the world's own renderer while the world stands still behind the window.
- `viewport/worldLook.ts`: clay, colors only and wireframe. It adds a few lines to the shader pieces that every built-in material shares, and a material draws that way once it defines the look's name, so a new material needs nothing.
- `viewport/wings.ts`: where everything new waits until the graphics card can draw it. Before each picture, `usher` finds what the scene has got since the last one, takes it off the camera's layers, and has its look built with three.js' `compile`, which the card does beside the running world. Pictures and shapes are then sent a few milliseconds' worth at a time, and only after that the thing shows. A world that was just opened shows when all of it is ready (`opening`), and `onLoading` says how far that is (`components/LoadingWorld.tsx`, in exported games too). A world that is put together again after a change doesn't wait for what the card has built before, so it doesn't blink. Looks are never thrown away again. Spells and the finishing steps are built when Play and the view begin (`prepare`). `portrait.ts` does the same for the pictures in Add, which `lib/keptPictures.ts` keeps on the PC for the next start.
- `viewport/buildings/`: every building on screen. `plan.ts` reads the recipe and picks a look (house, villa, apartments, office, tower or works hall); `house.ts`, `blocks.ts` and `towers.ts` build it from `parts.ts` (walls with real openings, windows, doors, balconies, roofs) through `shape.ts`, which sorts parts by how they are drawn, so a world's buildings take four draw calls. `wallSurfaces.ts` draws brick, plaster, wood, stone, concrete, tiles and metal once on the graphics card, with the same painter as the ground (`surfaceTextures.ts`). `materials.ts` traces a furnished room behind each window, with curtains and lamps that go on at dusk. `models.ts` gives the same building to an export, with a picture of each wall, plain dark glass upstairs, the rooms of the street floor and each door as a part of its own.
- Rooms behind doors, in the same folder: every building with a door has a street floor that can be walked into. `frames.ts` says where its walls, windows and doors are, once, for both the outside and the inside. `rooms.ts` divides it (`insideOf(object)`: living room, kitchen, shop, lobby, workshop), furnishes each room, keeps the way from every door free, and gives walls, floors and furniture as boxes for Play and physics. `interior.ts` draws it with the light worked out once per corner: daylight through each window, lamps, and shade in corners and under furniture (`furniture.ts`). Shells are made with the building and furniture when the camera comes within 60 m. `doors.ts` turns each leaf into an object of Play (`<building>/door-0`), so `GameWorld` opens, saves and closes it like any other door; a closed leaf stays in the merged mesh and `openDoors.ts` draws it only while it is ajar. A building without a door, or too small to stand up in, has no rooms and stays solid. A house or villa with more floors has stairs: `stairs.ts` finds where they fit (along a wall, as gently as there is room for, one flight over the other) and lays out the landing and the rooms around it on every floor (`cuts.ts` keeps walls off windows), `flights.ts` draws steps and rails, and each floor is a `Storey` of `insideOf(object)`. From outside, windows up there keep their painted rooms, so nothing of an upper floor is drawn before the camera is within 12 m; then it comes with its walls, one floor a frame. Blocks of flats use the same stairs for up to six floors (`homes`: whole flats beside the landing) and end in a small house on the roof (`Inside.head`); a villa gets a door onto its lower roof (`terrace`). Storeys are laid out when somebody first asks for them. `lifts.ts` has the lifts of offices, towers and higher blocks: `Inside.stops` says where one stops, each stop has a cabin that looks the same, and a button in it (`<building>/lift-0`, a thing with a `use` rule) sends the player to the next with `send_player`. The floor with desks lies where `lobbyFrame` says (`office`), so the outside, its windows and the inside agree. `Inside.roof` lists what stands on a roof that people walk on, for both the picture and what is in the way. Physics gets `Inside.street`, with everything over the street floor as one block, unless something loose starts up there.
- `viewport/streets/`: roads, cars and street furniture. `roads.ts` takes the way of each road from the ground it was laid into, keeps it above the land all the way across, and draws asphalt, kerbs, pavements, zebra crossings and a country road's soft edge as one mesh; `RoadHeights` tells walkers and cars how high it is. `props.ts` draws finished models: the props of `public/models/props` and the five cars of `public/models/cars` (sedan, hatchback, SUV, van and sports car). A car's file has a node for every part that moves; here they are joined into one shape for each of its three materials, only the paint takes the object's colour, and its lamps glow at night. `cars.ts` lofts a plainer car from cross-sections, for one that wears a surface of its own or whose model didn't arrive. `furniture.ts` holds lamps, benches, signs, planters and the rest. They share the buildings' shapes and materials, so a whole town is still four draw calls. `lampLight.ts` draws every lamp's light into one map seen from above; `worldShading.ts` reads it in every material, so any number of lamps costs as much as one.
- `viewport/waters/`: every sea, lake, river and waterfall. Drawn water is meshed along the bed that was dug for it, a little past its edge, where the bank hides it. `falls.ts` lets the water leave the edge at its own pace and fall ever faster, and lays its pattern out in seconds, so it stretches on the way down as real water does; soft mist rises where it lands. `courses.ts` builds the surfaces: a lake spreads until the ground rises above it, and a river is one mesh that never runs uphill and reaches under its banks. `bed.ts` gives the graphics card the height of the ground, so `surface.ts` knows the depth at every pixel: that decides how much ground shows, the colour, and where foam gathers. `waves.ts` draws the one wave picture that is laid over itself at several sizes.
- `viewport/air.ts`: from medium quality up, light and mist in the air. After the picture is drawn, each line of sight is walked in a few steps at half size: the shadow maps say where the sun reaches, the lamp map where lamps do, and `mistField` where mist lies. It fills hollows and gathers over water, comes at dawn and with rain (`mistiness`), and is almost absent in deserts. The first 46 metres are walked a second time in closer steps, for beams: light between leaves and trunks that has edges, is brightest towards the sun and moves with the leaves, because the shadow maps do. The sky gets less of all this, since it is painted with its own haze. Low quality keeps the plain haze of `worldShading.ts`.
- `viewport/grade.ts` and `viewport/postprocess.ts`: the finished picture, from medium quality up. `ContactShadePass` darkens corners from the depth picture, and adds the small shadows that the sun's shadow maps are too coarse for, by looking a hand's width towards the sun from each place. `GradePass` is the last step: it colours the picture for the hour (`gradeOf`: dawn, noon, sunset, clouds and night, blended) and keeps drawing in the darkest and the brightest places. It took the place of three.js's own last step, so there is no step more than before. Skin, cloth, hair and leaves let the sun through at their edges (`sunThrough` and `LEAF_THROUGH` in `worldShading.ts`).
- `viewport/reflections.ts`: from medium quality up, one extra picture per frame shows the land upside down for the shiny surface nearest to the viewer: water in view, or a wet street. Water, roads and paving read the same picture; `WET_GLSL` lays the film of water over the last two. Streets are wet when it rains, and always in a neon city.
- `viewport/skyline.ts`: a neon city goes on beyond the ground you can edit, as one draw call of boxes with lit windows. Like the hills around other worlds it is scenery: it can't be picked, saved or exported.
- Play fills the window. `playStart.ts` picks where it begins: it scores a few hundred dry, level, open spots and 16 directions at each for depth, a skyline, water, buildings that no hill hides, and light from the side. `walker.ts` moves the player with acceleration, slides along walls, stops below slopes steeper than about 47 degrees, falls off edges and swims. `followCamera.ts` keeps the camera out of walls and the ground, and in the room with the player. The mouse looks around without a button (pointer lock), and Esc opens a menu (`PlayScreen.tsx`) with first and third person, daylight, a quest and one saved place. Quest text uses the local model when available and a labelled fallback otherwise.
- Swimming starts where the water is more than `WADE` over the ground (`water.ts`, whose `waterOver` says where a surface is seen). `walker.ts` hangs the body from the surface: it floats, dives, goes along with a river (`currentAt`), falls where the water ends, and climbs a bank up to `CLIMB` over the water. `character/swimming.ts` is the crawl, the breaststroke under water and treading water, as angles without a clock of their own. `waters/traces.ts` turns what a body does into moments (a step, a stroke, a fall), and rings and drops (`waters/wake.ts`) and sounds (`WorldSound.splash`) both follow those. While the camera is under the surface, `waters/below.ts` takes the place of the sky and `LightRig.dive` that of the haze. `preview.swimming` holds what somebody changed about it: speed, how deep they dive and how long a breath lasts (`services/swimming.py`).
- **Take a photo** in Play's menu stops the world and frees the camera. `components/PhotoPanel.tsx` has the lens, focus, blur, hour and exposure, and `viewport/photo.ts` their optics. `takePhoto` in `SceneView.ts` opens the same moment in a second, hidden view at the best quality and draws it at up to 4K, or smaller when the graphics card has too little memory. The photo is saved on this PC. It can also become the world's picture on the home screen (`lib/chosenPicture.ts`), and then the app stops taking its own.
- `viewport/scenery/`: what nature left in a world. `rockPlaces.ts` works out from the land where rocks lie: cliffs on the steepest ground, boulders on slopes and below them, stones along rivers and rocky shores, pillars in deserts. The same world always has the same rocks, and they make room for buildings, roads and trees, so nothing is stored. `rocks.ts` draws them as copies of a few models, lighter ones further away, and lays the ground's own snow, sand or moss on their tops. `playWorld.ts` keeps a walker out of the big ones.
- `viewport/models/`: opens the models that were sculpted ahead of time ([art/README.md](../art/README.md)) and lists their sizes in `catalog.json`. `copies.ts` draws one model many times in a few calls, lighter further away.
- `viewport/streets/props.ts`: benches, crates, waste containers, planters, drinks machines and street lamps as copies of finished models. `furniture.ts` still makes their light and cloth, and draws the whole thing from simple shapes when it has a material of its own or its model can't be opened. `clutter.ts` adds bins, hydrants, pallets, barrels and barriers around them by rule, so nothing is stored.

#### Exports

`viewport/worldExport.ts` makes the GLB file in the browser, from the same shapes and surfaces the viewport draws, so a new look is in the export without a second builder. three.js' `GLTFExporter` writes it.

- Every object is a node with its own name, place and turn. Equal objects share one mesh, and trees share the studio's own tree shapes and leaf pictures.
- The ground's surface is worked out by the graphics card, so `TerrainSurface.picture` draws it from straight above into a picture that the file carries. The land around the world gets one too.
- Water, roads, paving, kerbs, shrubs and the sun go along. Materials that people made keep their maps.
- Every wall, roof, road and street thing carries three tiling pictures, `T_<wall>_BaseColor`, `_Normal` (OpenGL, green up) and `_ORM`. `wallPictures` in `buildings/models.ts` draws them for the file with the same code as the viewport's own surfaces, at the size picked in the export window (512 to 4096 pixels), so larger pictures hold more detail. A tile covers the metres in `WALL_METRES`, whatever the object. three.js turns pictures over for glTF but not what they say, so `toGlb` turns the green of the bumps.
- For Godot, the studio sends that file to `POST /api/projects/{id}/export/godot`, and `engines/play_export.py` puts a project around it: a player, a sky in the world's colours, and collisions that Godot makes when it starts. Water and leaves have none.
- **Game-ready models** (`viewport/worldPack.ts`, `gamePack.ts`) is a ZIP with each model of the world once: up to three levels of detail (`_LOD0` to `_LOD2`, from the same detail levels the viewport draws), a convex shape around it (`UCX_..._01`; buildings have a box for each wall, floor and piece of furniture), a picture, and `placements.json` with where every copy stands. A car goes in as its own file (`models/dress.ts` changes its name and paint), so its wheels, doors, bonnet, boot and steering wheel are nodes with their origin where they turn. Pictures that several models use are saved once, in `Models/Textures` (`sharedPictures.ts`). The world's own GLB keeps one level of detail, so nothing overlaps when it is opened.
- The export window (`components/ExportDialog.tsx`) says what each format leaves out: grass and flowers, which are never stored, movement, and for a plain model the sky.


The viewport adds a procedural sky, water reflections, shoreline foam, ground detail and building-site paving for presentation. These effects are preview rendering.

Trees are drawn by `viewport/forest.ts`: copies of a few shapes per kind (`treeShapes.ts`, pine, broadleaf, palm and dead), with fewer, larger leaves further away. A broadleaf tree grows: `foliage/crown.ts` scatters buds through the masses of its crown, and branches reach for them, fork where there is room and get thinner outwards. Its leaves are modelled one by one (`foliage/sprigs.ts`: ribs, a fold, a toothed edge) and photographed on the graphics card when a world opens, once as sprigs for trees close by and once as whole boughs for trees further away. A second picture keeps which way each leaf faces, so the sun picks out single leaves: the upper side is waxy, the underside dull, and sun on the far side shines through, yellower than what a leaf throws back (`LEAF_THROUGH` in `worldShading.ts`). Deep in a crown little of the sky is in sight, and a little low sun still finds its way through. Bushes use the same pictures. Trees, bushes and grass share one wind (`wind.ts`): a gust crosses the land and bends whatever it reaches, first the grass and then the tree behind it. A trunk leans, each limb swings around the place where it's joined (`hinge`), and leaves tremble on their twigs. Needles (`needles.ts`) and palm leaves (`palms.ts`) are made the same way; close by, each leaflet of a palm's feather is cut out and moves on its own. Bark (`treeBark.ts`) is a picture of colour and height for each kind. For the trunks that the camera is next to (`barkReach` in `quality.ts`), `closeBark.ts` divides the wood near the ground into finer triangles and the shader lifts them by that height, so ridges change the outline and not only the light. Where the camera is nearer than the picture is sharp, the same bark is read a second time in small. Each tree is still one object of the scene: `Forest.raycast` tells which one a click hits. When a world has a dozen trees or more, the same kinds also grow on the hills around it, as scenery that can't be picked. A tree with a material of its own is drawn as the simpler tree of the shared recipe (`viewport/assets.ts`). A tree that was changed in the editor, or brought from another program, is an own model: `ownTrees.ts` knows it by a surface named Leaves, Needles or Foliage, bends it by where each point is, in the same wind, and lets light through its leaves.

A tree goes over from one shape into the next bit by bit. For a few metres both stand there: each card of leaves grows out of its middle, or shrinks into it, at a distance of its own (`grown`), and wood and palm leaflets change point by point. Next to the camera (`closeLeaves` in `quality.ts`: 6, 8 and 11 m, never in Low), `foliage/closeLeaves.ts` puts the very leaves that were photographed in place of the cards, with a sixth of their corners. At the edge of that distance they lie flat on the card and have its colours, so nobody sees them come, and they rise out of it as somebody walks up. Only the nearest sprigs get them, 260, 600 or 1,100 at most, whatever stands there. The cards go on throwing the shadows.

Grass, flowers, ferns and stones grow around the camera and the player (`viewport/groundCover.ts`). Nothing is stored for them: the graphics card works out what stands at each spot from the terrain's height, its masks and what people built there (`viewport/groundUse.ts`), with the same rules the ground itself is drawn with. They follow the wind settings, bend away from the player, and are left out of exports. `viewport/meadow/` holds the parts: `places.ts` works out, once for each spot and not for each corner of each blade, where a plant stands, how much room it needs and what kind it is, and does so again only when the camera has walked on or the ground has changed. `field.ts` cuts each plant's spots into tiles that keep their place in the world, draws only the ones in view, and reads back which spots grow anything, so that bare ground costs nothing and distant tiles draw fewer plants. `plants.ts` has the shapes: three sorts of grass that grow in bunches, old grass on the ground, clover, and stalks with seed heads. `flowers.ts` models five flowers with curved petals, leaves and buds (daisy, dandelion, poppy, bellflower, lavender), each in its own parts of a meadow; past a few steps a simpler flower takes over in the same spot. `forestFloor.ts` has what lies under trees: curled leaves, twigs and young trees under leafy ones, needles, cones and twigs under firs, thicker near the trunk (the map that the fallen-leaf ground is drawn with); moss grows over stones there. Within a few steps bare soil is made of things: crumbs and small stones lie in the joints of a footpath, spill over its edge and lie in patches on open soil, and tufts of grass lean out over the path. The map of what people did to the ground is too coarse for that edge, so `Places` tells the graphics card of the nearest straight parts of paths themselves. Grass also shades itself: each corner of a blade works out how much sun reaches it from how high the grass stands around it and towards the sun (`coverLight`), because blades are too fine for a shadow map. `viewport/wind.ts` says how hard it blows at any place: gusts are wide fronts that cross the land, and whoever asks for the same place gets the same gust. How thick and how far they grow is part of the quality level (`viewport/quality.ts`).

Reeds along rivers and lakes, mushrooms under trees and shells on beaches are drawn the same way. `groundUse.ts` also writes how far each spot is from the edge of a river, so the ground shader can draw an even bank of sand and bare soil.

Footpaths have worn stones (`viewport/streets/pathStones.ts`). Points lie at random along the strip and each stone fills the ground nearest to its point, less a joint of soil, so the stones fit together and no two are alike. They follow the ground, and moss grows in from their rims. Rain darkens their pits first. A saved world holds them too, without moss or rain. Low draws trodden soil only.

Fallen trunks, stumps, driftwood, cacti and bushes are `viewport/wild/`. `places.ts` decides where they belong from the slope, the masks, the water and the trees nearby, always the same way for the same world, and keeps them off roads, buildings, rivers and rocks. `shapes.ts` models a few of each in three levels of detail, and `wild.ts` draws them as copies, with moss on top. Trunks, stumps and broken branches are models sculpted by `art/wood.py`: `fallen.ts` picks and stretches one for each, and the simple shapes stand in until it arrives. Bushes go to `forest.ts`, which moves their leaves in the wind. `WildBlocks` stops the player at anything solid. Like grass they are scenery: they can't be picked. Exports have them all the same: `wildModels.ts` gives each kind as one model with its places, for the ZIP of models and for the world's GLB.

The explorer and the guide of Play are made from the same files as everyone else ([People](#people)); `viewport/character/cast.ts` has their looks. `gait.ts` says where feet, hips and arms go at any speed: a foot that is down moves back exactly as fast as the body moves on. `person.ts` bends the bones to match, puts each foot on the ground under it, and blends standing, walking, running, jumping and landing.

The land doesn't stop at the edge of the editable terrain. In Play people walk on into it, as far again as the world is wide: `groundHeight` answers with the height that is drawn there. `viewport/surroundings.ts` continues it in its own style (mountain ranges, rolling hills, mesas, a coast that runs on, or open sea with far islands) until haze hides it. It is scenery: nothing can be placed or walked on there, and exports leave it out. Roads that reach the edge go on over it (`streets/beyond.ts`), and so do rivers (`waters/beyond.ts`): one that leaves runs downhill to the sea or into the haze, and one that comes in is followed back up to where it rises. A river cuts a valley into that land, whose triangles are divided where its bed lies. A road that ends inside the world ends in a turning circle, a small round road of its own that `engines/blockout.py` lays where there is room.

Light comes from one place. `viewport/skyModel.ts` turns the atmosphere settings (hour, cloud, haze and any colours someone picked) into the colours and strengths of the sun or moon, sky and haze. The stock colours mean "follow the sun". `viewport/lightRig.ts` applies them: the sky dome (`skyDome.ts`), reflections, and up to three shadow maps, each covering a wider area around the camera or player. `viewport/worldShading.ts` teaches every built-in material to use the sharpest map that covers it, and to fade into haze that meets the sky's horizon. From medium quality up, `viewport/postprocess.ts` adds contact shading, bloom and film-like colour, and `viewport/clouds.ts` draws clouds with depth. Walking through a whole sky of cloud takes too long for one frame, so a picture of the sky is drawn a strip at a time over 40 frames, and the last two pictures blend into each other. A change of weather shows a small picture at once. One map from above holds the clouds' shadows; it reaches every material as the picture of a spotlight, like the street lamps' light, and moves with the wind. Low quality keeps a flat layer of clouds without shadows. Building façades and roof details are part of the objects' geometry. New parametric recipes carry a detail version so saved recipes retain their original geometry. Coastal placement groups buildings and vegetation near streets where terrain permits.

Light bounces from high quality up (`viewport/bounce/`), so shade takes light and colour from what is lit around it: a white wall turns warm beside a red one, and a narrow street is darker than a field. The world around the viewer becomes a box of 112 × 112 × 48 spots, one metre wide close up and coarser from above. `bodies.ts` says what fills it (the land, walls and roofs, crowns, bridges), as plain shapes. In `shaders.ts`, each spot gets the sun, the lamps and what bounced before, and probes between the spots look around for that light in 48 directions, reading coarser copies further away. `worldShading.ts` gives the result to every material in place of the sky's even light, and dims reflections where little light comes. The probes stay at fixed places in the world, so shade holds still while the camera moves. It is drawn in full when the box moves, a sixteenth per frame while the sun does, and not at all once it has settled. A small share of the even light is always kept, because an eye gets used to shade and a camera doesn't.

Rain, snow and storms are `viewport/weather.ts`. The graphics card moves every drop and flake, around the viewer only. A map of the topmost thing at each place, drawn from above when the viewer has walked a few steps, stops them at roofs and branches and says where drops splash. What the weather leaves behind follows slowly (`lie`): ground soaks, hollows fill with puddles, snow settles, melts and leaves wet ground. The ground, the water and the roads draw that in their own way, and `worldShading.ts` lays it on every other material that uses the standard lighting: the picture of the clouds' shadows and the depth of snow and water travel with one spotlight, because a light reaches every material without touching it. In a world that is nearly all snow, like "a village in winter", snow lies on roofs and trees in any weather. Storms flash, at most three times a second, and not at all for people who ask their system for less motion. On low quality there are fewer drops and no splashes.

**What things do.** `engine/` runs a world while it's played. It draws nothing and knows no three.js, so tests play whole worlds without a graphics card. An object's `parts` say what it does: `motion`, `light`, `item`, `body`, `sound`, `foe` and `rules`. `parts.ts` is what they may hold, and `backend/app/services/parts.py` checks the same on every edit. Parts are data and never code: a rule names a moment and a list of acts, and `GameWorld` carries those out, so a world can't reach files, the network or the studio.

- `runners.ts` has one small function per kind of part, which makes it run. A new kind is one more function there, a class in `parts.py` and its fields in `BehaviourEditor.tsx`; the world file, undo, saves and the viewport take it as it is.
- Each part runs by itself. One that fails, or sets itself off over and over, is switched off with a sentence that says why, and the rest goes on.
- `GameWorld.solid` is what stands in the way now. `walker.ts` walks through that, so the player stands on a lift, rides it, steps onto low things and passes an open door.
- `physics.ts` moves everything with a `body` at once, with [Rapier](https://rapier.rs). It counts time in steps of 1/60 second, so the same start gives the same result at any frame rate, and uses the build that promises the same on every computer. The land is the same triangles that are drawn, streets included; doors and lifts push and carry what they touch; whatever lies still costs nothing. The library loads when a world has a `body` (`rapier.ts`), and an exported game holds it only then, as `physics.js`.
- `viewport/playStage.ts` joins it to the viewport. While a world is played, objects that can change are hidden in the big shared meshes and drawn by `viewport/liveObjects.ts`: things that look alike in one draw call, however many, and the four nearest lamps as real lights.
- **Fights.** An object with a `foe` part is an enemy (`foes.ts`): a golem, a person, a chest. It sees and hears, and picks one of its attacks for how far away somebody is. What a charge, a stone or an enemy's spell hits is where somebody was when it began, so whoever steps aside is missed. `puppet.ts` moves a body that nobody gave joints as one piece: it hops, crawls, floats, leans into a run and falls over. A world's `spells` are data too (`spells.ts`): element, key, count, way, aim, damage, reach and cooldown, with more parts for the same press and effects of their own where somebody chose them. `partsOf` turns each part into a spell that shares the key and the aim, and a cast holds one of them, so what draws and sounds needs to know nothing about parts. `fight.ts` plays both without drawing: who is aimed at, when each shard forms, leaves and lands, health, cold, fire that goes on after a hit, being stunned, blows, and a list of what happened in each step. `layOut` fixes the time and curve when a cast begins, so all of them land, however an enemy moves. A spell with `moves` gets other places to wait, other moments to leave and another way there, and `moveBolt` carries it out. Somebody that a spell calls is an `Ally` (`allies.ts`) with a body that isn't in the world: `summon` puts them where the first piece lands, `help` lets them fight up close or from afar, and they are gone when their time is over, so nothing of them is saved. `jump` asks the host to put the player somewhere else, the way a rule does.
- `viewport/magic/` shows it. `ice.ts`, `fire.ts`, `lightning.ts`, `stone.ts`, `dark.ts` and `ghost.ts` follow the steps of the fight, one for each element; rocks are the one thing of a spell that is part of the world itself (`Magic.solid`), with the sun on them and shadows under them, and `boulder` strikes flat faces off a ball to make one; `shipShape.ts` builds the ghost ship plank by plank; `darkGlass.ts` works out how much light a field of dark glass takes on its way to the eye, whatever its outline. `engine/fields.ts` has the outlines (line, wall, ring, dome, cone, path): what each covers, where it stands and whom it holds back, and the fight and every drawing ask it, so an outline is written once. `spaces.ts` fills one with crystals, flames or bolts, and `vapour.ts` with mist or fire by stepping through it. `fieldPreview.ts` shows a field while it is set up, with the lines and knobs of `fieldFrame.ts`; `glass.ts` draws the shards by tracing light through the flat sides of a crystal, with the finished picture of the world behind it; `motes.ts` (mist, sparks, and smoke that is a flame while it is hot), `flames.ts` (balls of fire, drawn by stepping through them), `arcs.ts` (forks of lightning, written down once and left to flash in the shader), `trails.ts` and `marks.ts` (frost, soot, burnt forks and torn earth on the ground) are one draw call each. `dye.ts` turns the light of a spell into the color somebody gave it: each spark, flame, arc and shard carries its spell's dye, so two spells of one kind can shine side by side in two colors. `things.ts` shows a model that a spell sends: `models.ts` brings it by the same way that a model file is saved, `remade.ts` adds to any material a way to come and go in shreds and to be ice, fire or stone, or draws it twice as a ghost, and `topple.ts` lets it bounce, tip over and come to lie; `engine/things.ts` says where it is at any moment and whom it runs over. Creatures, golems and wraiths come with their own bodies and move as enemies do. `touches.ts` shows an effect on whoever it came to, whatever spell brought it: the fight tells of each as `touches`, and of somebody who comes or goes, and of a jump, by names of their own. Whoever was called stands in a ring of light, and `foes/foes.ts` gives them the body that an enemy of their kind has. `practice.ts` casts one spell again and again on a ground of its own beside the Spells panel, with the same fight and the same drawing as Play; `reel.ts` does it for several designs at once with one renderer, which draws them in turn onto the pages of the design picker, while the world behind it stands still; `fieldPull.ts` lets a field be pulled longer, wider and higher in the world. `pass.ts` lays all of it over the picture before the haze and the glow, and adds the light of a spell from the depth picture, so no material of the world knows about spells and nothing has to be built again when the first one is cast. Low quality draws them straight into the world, without refraction and frost.
- `viewport/foes/` moves an enemy's stones by what the fight says: it walks with its feet on the ground, flinches like a spring, freezes over and falls apart into its stones. Its model is made in `art/golem.py`. `wraith.ts` is the second one. It has no model file: `wraithShape.ts` sews its cloak, hood and sleeves and carves its mask, hands and ring in code, the same for a world at rest (`pieces/wraith.ts`) and for Play, where a shader lets the cloth trail, ripple, fray and fall. Both share `skin.ts`, which lets any surface freeze over or char. Animals and monsters are in `viewport/creatures/`, below. Other enemies are drawn where their kind is, things by `liveObjects.ts` and people by `viewport/people/crowd.ts`; `stones.ts` draws the stones that any of them throws. `components/FightHud.tsx` shows health, the spells and the mark, in the studio and in exported games.
- `viewport/relics/` models the things made of iron, such as the anvil and the sword, with no model file: `shapes.ts` shapes them in three levels of detail and `stuff.ts` paints their iron, wood and leather.
- `viewport/creatures/` models an animal or a monster from its recipe, with no model file. `kinds.ts` says what each kind is built like, and `beast.ts`, `biped.ts`, `bugs.ts` and `others.ts` turn that into bones, lumps of muscle on them, claws, horns, wings and weapons. `clay.ts` presses the lumps together into one skin with soft joins, finer at the head, and `build.ts` makes three meshes of it, for close by, further off and far away. That takes a moment, so `den.ts` lets a worker do it, once for all that are alike. `coat.ts` is the surface: fur in sixteen layers, hide, scales, shell, bone, bark, stone, ice, jelly or metal that rusts, all worked out in the shader. `creature.ts` moves the bones: feet stay where they step, whatever the ground does, and a blow, a leap, a shot with a bow, a hit, sleep, ice and the end each have a movement of their own.
- `services/spells.py` checks spells, and `services/spell_chat.py` reads sentences about them before the local AI is asked, so a number or a key is never a guess. `services/spell_wishes.py` knows what people ask of a spell that none can do yet, so the answer names it with the nearest thing that works, `services/spell_looks.py` reads how one should look and sound ("slower and heavier", "dark green"), and `services/spell_effects.py` what it does and to whom ("that heals me 30"). `services/spell_calls.py` reads who it calls and where it takes the player, with the code that reads enemies, and `services/spell_helpers.py` says what somebody like that is. `services/spell_fields.py` reads a space that a spell fills ("a ring of fire around the enemy, 20 meters across"): of what, which outline, where and how large. `services/spell_moves.py` reads how it gets there ("out of the ground"), and `services/spell_designs.py` turns one new spell into several designs, which live in the chat message until one is picked. `services/spell_thing_words.py` finds the model that a sentence sends ("my dragon flies at the golem"), first in the world, then among one's own, then among the studio's, puts a stand-in word in its place so that everything else is read as for any other spell, and names the nearest when there is none; `services/spell_things.py` says what a model in a spell is and checks it. The local AI can answer with the same command when a sentence is too free for that, and then rules make the designs from its spell. `panels/SpellsPanel.tsx` sends that command too.
- `services/enemy_words.py` reads sentences that make an enemy of something, change what it does or let it be.
- `services/pieces.py` lists the ready-made doors, lifts and coins, `viewport/pieces/` draws them, and `services/play_words.py` reads chat sentences about all this without a model.

**Sound.** `sound/` makes what a world sounds like in Play and in games. The sounds are files in `frontend/public/sounds`, made by [`art/sounds.py`](../art/README.md#sounds) from public-domain recordings ([Free art](MODELS.md#free-art)); wind, rain, crickets, birds and the notes of chimes are made by that script alone. `files.json` says where in a file each way of a sound lies, and which part of a lasting one goes round, and `recordings.ts` reads it. A game has the files in `sounds.js` beside its page. `hearing.ts` says what is heard at a place (wind by weather and height, leaves by trees and wind, water by distance and side, birds and crickets by hour and plants) and what a foot comes down on. `worldSound.ts` sends it to the speakers. A step is heard when the foot of the body on screen comes down, and never twice in a row from the same recording. Fires, fountains and motors sound from where they are: `GameWorld.sounding()` says which go on now, and the eight loudest are played. `fightSound.ts` picks the sounds of a fight from what `engine/fight.ts` says happened: softer with distance, from the side it comes from, and at most three of a kind in one frame. A PC without sound only stays quiet.

**Quiet at first.** A new blueprint has `heard`, the sounds of nature that its prompt asked for (`asked_for` in `services/sound_mix.py`). `build_preview` turns the others off in `preview.sound`. A blueprint without that list is from before, and its world sounds as it did. `set_sound` with `on` brings one of them, or all.

**How loud.** `preview.sound` keeps what somebody changed: a volume and a pitch for a kind of sounds (`steps`, `nature`, `things`, `fights`) or for a single one, 1 being how it came. `sound/mix.ts` lists them with the recordings behind each, `WorldSound` counts them in whenever it plays something, and `services/sound_mix.py` checks them and reads sentences like "make the steps quieter" without a model. A slider's number is squared, so that half of it sounds half as loud. What somebody does in deep water (`swim`) comes in three sets, and `set` says which one is heard.

**Recordings that people bring** are kept in `data/sounds` as they came, named after their content (`services/own_sounds.py`), and served at `/api/sounds/<file>`. `preview.sound_files` lists what a world knows about each: name, seconds, license and source. A sound's `takes` say which file is heard, from where to where, and how it fades; the music has one `take`. `sound/wave.ts` cuts and shapes them, lets the end of what goes round run into its beginning, and writes WAV files. A game has them in `sounds.js` as `own/<file>`, and a world file in its folder `sounds`.

**Other programs.** A sound or the music can go to a program that does more with it, and come back as a new version. `sound/further.ts` says which files go out, one for each way a sound is heard, with the cut, the fades and the pitch in them and the volume left out, because the volume still counts when they are back. They are WAV files with 32 bits for each sample. `services/handover.py` puts them in a folder under `data/further` with a record beside it, looks which ones changed by their content, opens the folder, and reads only plain files that lie in it. On Windows, `services/programs.py` finds Audacity, REAPER and iZotope RX when they are installed and starts them with those files. It takes a name from its own short list, never a path. Nothing is sent anywhere. A model goes the same way, as a GLB file at its real size. What comes back becomes a version of the object (`services/model_versions.py`): each keeps everything that makes the object look the way it does, and the place, the turn, the size, the name and the behaviour stay the object's own.

**Versions.** What comes back is one more item in `preview.sound_versions`, a list for each sound with its files, volume, pitch, the program and the version it was made from (`services/sound_versions.py`). What was heard before joins the list as the first one. The version that is heard is the one whose files `sound` or `music` name, so choosing one is an edit like any other, and Undo works. A take may say in `heard` which recording it stands in for, such as a door that opens, so that a better one leaves the door that closes alone. A new version starts as loud as the one before it: `loudnessOf` measures both.

**Which programs are suggested** stands in `frontend/src/studios/studios.json`, with what each is best at, its price, the formats it reads and gives, and the day somebody looked that up. A label needs a reason and a source that anybody can open. **Recommended** is our pick for a job, one for each: experts gave it a prize for that job, or studios that make games ask for it most. **Popular** has a number behind it that says how many use it. Nobody pays for a place in the list. `studios.test.ts` fails when a label has no reason, when a job has two recommendations, or when a program can't open what the studio writes. Once a month `scripts/check_studios.py` looks for entries older than six months on GitHub and opens a ticket for them.

**Music.** `preview.music` names one of the pieces in `frontend/public/sounds/music`, and `services/music.py` picks the one that fits when somebody only asks for music. [`art/music.py`](../art/README.md#music) holds the notes and plays them with recordings of an orchestra. `WorldSound` lets the piece go round with a volume of its own, softer under a menu or a talk. A game takes along only the piece it plays.

**Games.** `game/` is the player inside every exported game: `Game.tsx` is its title screen, menus, goal and ending around the same `SceneView` the studio uses, `session.ts` its saves and settings, `gamepad.ts` and `TouchPad.tsx` the other ways to steer. `vite.game.config.js` builds it as one classic script with its workers inside, because a browser lets a page opened from the disk load neither modules nor data files. For the same reason the world travels as a script, `world.js`, and so do the files its people are made from, `people.js`: `lib/gamePeople.ts` finds out which ones a world needs, and `game/peopleFiles.ts` reads them in place of the studio's server. The finished models it shows go the same way: `models.js`, `lib/gameModels.ts` and `game/modelFiles.ts`. Whatever else the viewport fetches one day needs the same, and a test says so. The backend writes that file from the saved preview, without what only the studio needs. `viewport/walkable.ts` checks that a player can walk to the goal before the studio offers it. A Windows app is the same folder with a small program beside it: `packaging/windows/game/GameWindow.cs` shows the folder in WebView2, keeps the saves in the user's own folder and lets the page go nowhere else. `scripts/build_installer.py` builds it on Windows into `frontend/dist/game-windows` of the installed studio, so a studio that runs from its source code only offers the browser.

The viewport clears when a project has no preview, so an empty project never shows the previous scene. A viewport that draws nothing reports **Idle** in Details instead of a misleading frame rate.

## 13. Determinism and reproducibility

- The seed is derived from the prompt (or supplied by the blueprint) and stored.
- The same blueprint and seed produce the same terrain heights, masks, normals, rivers, water level and object JSON across runs; tests compare them.
- The hydraulic erosion random generator is seeded from the terrain seed.
- Rebuilds use the saved blueprint and do not append a history entry.
- Model sampling uses a fixed seed, but model output can still vary across runtime versions. The blueprint is the reproducibility boundary.

## 14. Security and robustness

- The model emits data, never code. Only the fixed operation registry can run.
- All paths are local and configurable; no user-supplied file paths reach the model.
- The server binds to `127.0.0.1`; CORS allows localhost origins only.
- The model process is started with a fixed binary and arguments; no shell interpolation.
- Project JSON is parsed defensively; malformed JSON is treated as missing data, and the blueprint is re-validated on rebuild.
- Terrain export rejects a project without a complete M2 terrain grid and returns HTTP 400 with a rebuild hint.
- The UI never claims AI when the fallback ran.

## 15. Decisions and trade-offs

| Decision | Reason |
|---|---|
| `llama.cpp` instead of PyTorch for inference | Fits 8 GB VRAM with Q4_K_M, fast startup, no Python CUDA stack, MIT license |
| Qwen3-VL 8B instead of a larger model | Fits the hardware; Apache-2.0 weights; vision capability for M9 |
| Blueprint + registered planner instead of model-generated code | Safety, determinism, testability |
| Pure-Python terrain and erosion at 129×129 | No NumPy/Rust dependency yet; measured 1.16–1.32 s is acceptable for preview and keeps the build simple |
| Terrain engine before detailed assets | Terrain drives placement, water, roads and masks; it is the base contract for every later asset |
| The studio builds the exports | What you see is what the file holds, and a look is written once. The price: an export needs the world open in the studio |
| Merge geometry by material | Keeps draw calls at 8–24 in captured views while objects stay independent data; selective material edits wait for M4 |
| Lake at one level and sea as a plane | Keeps the preview readable; full water simulation is not required for M2 |
| SQLite instead of a server database | Local-first, zero installation, inspectable |
| SSE instead of WebSockets | One-way progress, simpler recovery, works through the Vite proxy |
| Separate generation history and scene chat | Generation history records builds; scene chat records edits and their changed objects |

## 16. Interfaces for future milestones

- **M3 (merged, #39):** 19 detailed archetypes replace blockout massing behind the same object contract; per-object OBJ + MTL export; art direction; preview v3; `assets.detailed_mesh` is executable.
- **M4, build by chatting ([#20](https://github.com/SamuelPinoP/All-Floors-AI/issues/20)):** typed edit commands over stable object IDs, unit conversion, parametric buildings, local edit interpretation and a saved chat panel. The studio streams progress and links answers to the changed objects. Edit history stores batch boundaries and replays edits for undo and redo. The [local evaluation](../portfolio/benchmarks/m4-chat.md) measures 50 commands.
- **M5, one-click install ([#29](https://github.com/SamuelPinoP/All-Floors-AI/issues/29)):** a portable Windows build with embedded Python and a prebuilt studio, and a first-run model download.
- **M6, characters and animation ([#30](https://github.com/SamuelPinoP/All-Floors-AI/issues/30)), and M7, voice ([#31](https://github.com/SamuelPinoP/All-Floors-AI/issues/31)):** each new model gets a slot in the one-at-a-time model manager.
- **M8, play mode ([#32](https://github.com/SamuelPinoP/All-Floors-AI/issues/32)):** collisions against terrain and objects, save and load of play state, GLB and Godot export.
- **M9, images to 3D ([#33](https://github.com/SamuelPinoP/All-Floors-AI/issues/33)):** the vision projector reads photos and sketches for a new world (`services/picture_prompt.py`); an image-to-3D adapter sits behind a model-manager slot, with the procedural asset engine as the fallback.
- **M10, own engine core ([#34](https://github.com/SamuelPinoP/All-Floors-AI/issues/34)):** a versioned scene format separate from the studio, entities and components, scripting, physics and standalone export.
- **M11, editable environments, animation and audio ([#91](https://github.com/SamuelPinoP/All-Floors-AI/issues/91)):** editable environment assets, PBR materials, vegetation, water, atmosphere, scene animation, music, spatial sound, levels of detail and terrain streaming.
- **Planned without a milestone ([#57](https://github.com/SamuelPinoP/All-Floors-AI/issues/57)):** Unreal and Unity adapters and image or video generation. No delivery date is promised.
