## What & why

**Before:** cars had black, opaque windows, jagged lamps, boxes for mirrors and corners in their wheel arches. In an exported file the whole car was one piece, so its wheels couldn't turn.

**After:** up close you see through real glass to seats, a dashboard and a steering wheel. Head and tail lamps are one smooth piece with a light line, mirrors are round, and wheel arches and the rear trim are clean. In a pack for game engines each wheel is a part of its own that turns around its hub, named `Wheel_FL`, `_FR`, `_RL` and `_RR`.

**How:** everything is built by the same car builder as before (`streets/cars.ts`), so it comes in all four body shapes. The inside is only there at the highest building detail (High and Ultra). Further down the windows stay dark, so slower computers draw no more than before.

Part of #268: doors that open, brake discs and paint with flakes are still to do.

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | RUFF |
| Backend tests (`scripts/run_backend_tests.py`) | BACKEND |
| Studio build (`npm --prefix frontend run build`) | built, no errors |
| Studio lint and unit tests (`npm --prefix frontend run lint`, `npm --prefix frontend test`) | lint clean, UNIT |
| Local-only guard (`scripts/check_local_only.py`) | GUARD |
| 3D models (`art/catalog.py --check`) | MODELS |
| Roadmap check (`scripts/check_roadmap.py`) | not run: it needs GitHub's GraphQL, which isn't available here |
| Repository hygiene (`scripts/check_repo_hygiene.py --pr-base main --commits origin/main..HEAD`) | passed |
| Demo smoke test (`scripts/smoke_test.py`) | SMOKE |
| Browser end-to-end test (`scripts/e2e_test.py`) | not run here (no browser), CI runs it |

**Not checked:** speed on a PC with a graphics card, and a car in Unreal, Unity or Godot. In Blender the front wheels steer around their hubs.

## Demo

- [x] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

![Cars before and now](https://raw.githubusercontent.com/SamuelPinoP/All-Floors-AI/HEAD_SHA/portfolio/progress/268-cars.jpg)

## Cost and privacy

- Cost: None
- New model or dependency: None
- Data leaving the PC: None

## QA

- [ ] Make a village on High, press Play and walk up to a car. *Seats and a steering wheel are behind the glass.*
- [ ] Look at it at night. *A thin line in each lamp shines.*
- [ ] Select a car and press **For games**. *The model holds four wheels, `Wheel_FL` to `Wheel_RR`.*
- [x] Turn a front wheel in Blender. *It turns around its own hub.*

🤖 Generated with [Claude Code](https://claude.com/claude-code)
