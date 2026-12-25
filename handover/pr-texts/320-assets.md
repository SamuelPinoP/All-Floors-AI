## What & why

**Before:** a model saved from the studio had one flat colour per surface, one level of detail and no shape to collide with. Roof tiles, bricks and wood looked flat in Blender, and somebody making a game had to do the rest by hand.

**After:** every wall, roof, road, street thing and tree trunk carries its colour, its bumps and its shade, roughness and metal, at a size you pick from 512 to 4096 pixels. A new **Game-ready models** download, and **For games** on a single object, give a ZIP with up to three levels of detail, a collision shape and a picture of each model, and a list of where every copy stands.

Garden fences are also real boards now: pointed, a little uneven, with wood grain. They had no surface to export at all.

**How**

- The pictures are drawn for the file with the same code as the studio's own surfaces, so there is no second builder and a larger size holds real detail (`surfacePictures.ts`, `wallPictures`, `barkPictures`).
- glTF files store pictures from the top down, which turned the bumps upside down. `toGlb` corrects that, also for materials people make themselves.
- Pictures that several models of a pack use are saved once, next to the models (`sharedPictures.ts`). A village with 70 models is 36.8 MB.
- Every model of two packs (108 files) and all 25 shipped models pass [Khronos' glTF validator](https://www.npmjs.com/package/gltf-validator) without errors. That check found six shipped models with normals that weren't one long and exported leaves brighter than the format allows. Both are fixed, and `art/catalog.py --check` now refuses such normals.
- Names are what engines read: `SM_`, `_LOD0` to `_LOD2`, `UCX_`, `T_..._BaseColor`, `_Normal`, `_ORM`.

Fixes #270
Part of #269: surfaces repeat a tile, as buildings in games usually do, so they have no second set of UVs without overlaps yet.

These two go together because the pack is made of those pictures.

The browser tests are shared out between CI's machines by how long they take, word for word as in #318, because part 3 ran out of time here on a slower machine.

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | All checks passed |
| Backend tests (`scripts/run_backend_tests.py`) | 641 passed, 4 skipped in 116.7 s |
| Studio build (`npm --prefix frontend run build`) | built, no errors |
| Studio lint and unit tests (`npm --prefix frontend run lint`, `npm --prefix frontend test`) | lint clean, 429 passed in 74 files |
| Local-only guard (`scripts/check_local_only.py`) | passed, 371 source files |
| 3D models (`art/catalog.py --check`) | 25 models, 22.5 MB |
| Roadmap check (`scripts/check_roadmap.py`) | not run: it needs GitHub's GraphQL, which isn't available here |
| Repository hygiene (`scripts/check_repo_hygiene.py --pr-base main --commits origin/main..HEAD`) | passed |
| Demo smoke test (`scripts/smoke_test.py`) | passed: 40 objects from a prompt, terrain and Godot downloads |
| Browser end-to-end test (`scripts/e2e_test.py`) | not run here (no browser). It now downloads a pack for the world and for one object, and CI runs it |

**Not checked:** opening a pack in Unreal, Unity or Godot (#273), and how long an export takes on a PC with a graphics card. Models were opened in Blender 5.3.

## Demo

- [x] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

The same house in Blender, exported before and now:

![A house exported before and now](https://raw.githubusercontent.com/SamuelPinoP/All-Floors-AI/5aaa1a671e33f8e5c1614e30bd660b313417f8c4/portfolio/progress/269-export-pictures.jpg)

A house and a bench from a pack, with their levels of detail and collision shapes:

![Levels of detail and collision shapes](https://raw.githubusercontent.com/SamuelPinoP/All-Floors-AI/5aaa1a671e33f8e5c1614e30bd660b313417f8c4/portfolio/progress/270-pack.jpg)

Garden fences in the studio:

![Garden fences before and now](https://raw.githubusercontent.com/SamuelPinoP/All-Floors-AI/5aaa1a671e33f8e5c1614e30bd660b313417f8c4/portfolio/progress/269-fences.jpg)

## Cost and privacy

- Cost: None
- New model or dependency: None
- Data leaving the PC: None

## QA

- [ ] Make a village, open Export and download **Game-ready models**. *The ZIP has README.txt, placements.json, Models and Previews.*
- [x] Import a house from the pack in Blender. *Roof tiles and stones have depth, and `_LOD0`, `_LOD1` and the `UCX_` shape are there.*
- [ ] Pick 2048 pixels and download the 3D model. *The file is larger and the bricks are sharper up close.*
- [ ] Click a bench and press **For games**. *One model comes out, with its pictures inside.*
- [ ] Walk up to a garden fence in Play. *Pointed boards with wood grain.*

🤖 Generated with [Claude Code](https://claude.com/claude-code)
