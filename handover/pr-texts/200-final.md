## What & why

Before: nothing in a world had weight. A crate hung in the air if you put it there, and you couldn't push or knock over anything.

After: things can fall, roll, stack and be pushed. **Add > For games** has a crate, a barrel and a ball, and **Falls and can be pushed** under **In Play** gives any object weight, bounce and a shape. In chat: "Add a stack of 50 crates", "Add a wall of 20 barrels", "Let me push the bench". You push things by walking into them, heavy ones only a little, and ride or get lifted with what moves. Doors and lifts push things too, and things float in water. It works in Play and in exported games.

Now that people walk about (#300), the spot where a walker was put no longer stops the player or a crate.

How: `engine/physics.ts` runs [Rapier](https://rapier.rs), a physics library, in fixed steps of 1/60 second and draws between them, so the same push gives the same fall on every PC. It knows the ground (the very triangles that are drawn), the streets, what stands in the way, boulders and barrels, doors and lifts, and the player. The studio loads the library when a world with falling things is played, and never before. An exported game has it beside the page as `physics.js`, only when something in it falls. A stack that chat adds gets flat, free ground.

On a slow machine, the part of the browser test with the longest tests ran into its limit of ten minutes on this pull request. The tests are now shared out by how long they take, the same way as in #318, and the limit is 15 minutes.

The browser test, in its new order, also found that the home screen didn't show a world that was made in another window. It reads the list again now when you come home.

Fixes #200

Part of #34

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | All checks passed |
| Backend tests (`scripts/run_backend_tests.py`) | 655 passed, 4 skipped in 127.0 s |
| Studio build (`npm --prefix frontend run build`) | Built |
| Studio lint and unit tests (`npm --prefix frontend run lint`, `npm --prefix frontend test`) | Lint clean, 434 tests passed |
| Local-only guard (`scripts/check_local_only.py`) | Passed: 371 source files |
| Roadmap check (`scripts/check_roadmap.py`) | Not run here: it needs GitHub's GraphQL API. CI runs it. |
| Repository hygiene (`scripts/check_repo_hygiene.py --pr-base main --commits origin/main..HEAD`) | Passed |
| Demo smoke test (`scripts/smoke_test.py`) | Passed, 7 of 7 steps |
| Browser end-to-end test (`scripts/e2e_test.py`) | Not run here: no browser on this machine. It has a new test, `falling`: on CI, a crate fell 2.3 m in a game played from the disk, offline. |

The ticket's check, a stack of 50 crates, is a unit test: it stands still until it's pushed, falls when the player walks into it, and ends in the same place every time (`src/engine/physics.test.ts`). 200 falling crates take under 8 ms a step in that test, on a processor.

## Demo

- [x] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

![A wall of crates before and after the player walks into it](https://github.com/SamuelPinoP/All-Floors-AI/blob/7117fbb0aaea8efaabe1be2f07582e12349ba72c/portfolio/progress/200-stack.jpg?raw=true)

Drawn from the exported game with a software renderer, in Low quality.

## Cost and privacy

- Cost: None
- New model or dependency: `@dimforge/rapier3d-deterministic-compat` 0.21.0, **Apache-2.0**, no VRAM. It adds about 4.4 MB (1.7 MB zipped) to a game where things fall, and nothing to other games. The licence travels with the studio and with such a game (`PHYSICS LICENSE.txt`), and it's listed in [docs/MODELS.md](https://github.com/SamuelPinoP/All-Floors-AI/blob/7117fbb0aaea8efaabe1be2f07582e12349ba72c/docs/MODELS.md). The owner said yes to free open-source libraries in the app on 25 December 2026, in the project's chat.
- Data leaving the PC: None

## QA

- [ ] Type "Add a stack of 50 crates", press **Play** and walk into it: it falls over. *Proves the check in #200.*
- [ ] Add a ball on a slope and press **Play**: it rolls down. Leave Play: it's back where you put it. *Proves that playing never changes the world.*
- [ ] Select a bench, choose **Falls and can be pushed**, and push it in Play. *Proves that any object can have weight.*
- [ ] Export > Game with a stack in it and open `index.html`: it falls there too. *Proves that it works without the studio.*
- [ ] Export > Game of a world without falling things: there is no `physics.js` in the ZIP. *Proves that other games stay as small as they were.*

🤖 Generated with [Claude Code](https://claude.com/claude-code)
