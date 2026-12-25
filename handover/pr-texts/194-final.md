## What & why

Before: a new world could only start from words. The local model can read pictures and its picture part was downloaded, but nothing used it.

After: press the picture button on the home screen, or drop or paste a photo or a sketch there. The studio says what it sees and writes a request for a world like it. You can change the words before you press **Generate**, and what you typed yourself stays in front.

With the local AI, the model looks at the picture: land, water, plants, buildings, time of day, weather and two accent colours. Without it, or when it fails, the studio reads only the colours: where the sky ends, how high the land goes, snow, water, trees, dusk or night, and an island seen from above. It says plainly that no AI was used and that it can't tell things apart, and it doesn't guess at a line drawing.

How: `services/picture_prompt.py` asks the model and holds the fallback. The model's server starts again with its picture part the first time, which stays in the PC's memory because it wouldn't fit beside the model in 8 GB of VRAM. A model server that runs outside the studio is never stopped for it. The browser makes the picture small before it sends it to the studio's own server on `127.0.0.1`, and nothing is saved. A prompt that names colours as `#rrggbb` now gets them as the world's accent colours.

Part of #194

What's left there: trying it with the real model, with five photos and five sketches. That needs the owner's PC, because the model doesn't run on the machine this was written on.

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | All checks passed |
| Backend tests (`scripts/run_backend_tests.py`) | 708 passed, 4 skipped in 150.1 s |
| Studio build (`npm --prefix frontend run build`) | Built |
| Studio lint and unit tests (`npm --prefix frontend run lint`, `npm --prefix frontend test`) | Lint clean, 548 passed |
| Local-only guard (`scripts/check_local_only.py`) | Passed: 425 source files |
| Roadmap check (`scripts/check_roadmap.py`) | Not run here: it needs GitHub's GraphQL API. CI runs it. |
| Repository hygiene (`scripts/check_repo_hygiene.py --pr-base main --commits origin/main..HEAD`) | Passed |
| Demo smoke test (`scripts/smoke_test.py`) | Passed, 7 of 7 steps |
| Browser end-to-end test (`scripts/e2e_test.py`) | Not run here: no browser on this machine. It has a new test, `picture`, which CI runs. |

The model's part is tested with a stand-in for its server: what is sent, how the server starts, and what happens when it fails. **The real model hasn't looked at a picture yet.** I tried the reading by colours on 25 pictures of the studio's own worlds. It gets water, trees, dusk and most night pictures right, and it takes brown mountains at dawn for a canyon.

## Demo

- [x] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

![A picture on the home screen, and the world made from it](https://github.com/SamuelPinoP/All-Floors-AI/blob/86e8b197e09000bd5a3125a1a69cb57ffcf41713/portfolio/progress/194-picture.jpg?raw=true)

## Cost and privacy

- Cost: None
- New model or dependency: None. The picture part (`mmproj-Qwen3VL-8B-Instruct-F16.gguf`, Apache-2.0, 1.16 GB) is already downloaded with the model and listed in docs/MODELS.md. It uses about 1.2 GB of the PC's memory while it's loaded, and no VRAM.
- Data leaving the PC: None

## QA

- [ ] Without the local AI, drop a photo of a landscape on the prompt: the studio says what its colours show, and that no AI was used. *Proves that it's honest about how it knows.*
- [ ] Press **Generate**: the land, the water and the time of day are like the photo's. *Proves that the world follows the picture.*
- [ ] With the local AI, give it five photos and five sketches, and compare. *This is the ticket's own check, and only the owner's PC can do it.*
- [ ] Give it a text file: it says that it can't read it as a picture. *Proves that a mistake gets a clear answer.*

🤖 Generated with [Claude Code](https://claude.com/claude-code)
