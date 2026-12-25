## What & why

Before: steps in Play sounded like somebody chopping wood. The owner heard it at once. Every sound was worked out from noise and tones, and measured against recordings the old steps were one hard hit with a low tone that rang on.

After: a step is a heel that comes down and a sole that rolls after it, on the ground it really is on. Trees rustle in the wind, a crate, a barrel, a boulder and a ball each land the way they should, and the stream, thunder and waves come from real water and a real storm.

Fixes #361. Part of #91.

**How.** `art/sounds.py` builds every file from pinned public-domain (CC0) recordings, whose authors are listed in `docs/MODELS.md` and in the folder's notice. Wind, rain, crickets and birds are still made by code, but once and offline, so there is time to do it well. Each step has eight ways and never comes twice in a row from the same one. `recordings.ts` knows where in a file each way lies, `worldSound.ts` plays it, and exported games carry the files in `sounds.js`, because a page opened from the disk can't fetch. The old recipes in `recipes.ts` are gone.

Steps, measured the same way before and after (the middle of all ways of a ground):

| | 90 % of a step's energy is over after | contacts | how much one tone rings on |
|---|---|---|---|
| A real axe in a log | | 1.4 | 17 |
| Before, stone and wood | 22 to 33 ms | 1.0 | 28 to 33 |
| Now, all grounds | 99 to 209 ms | 2.4 to 4.5 | 5 to 15 |
| Real steps on gravel, dirt and grass | 57 to 276 ms | 1.0 to 4.7 | 8 to 22 |

A hard sole on tiles or boards is over sooner, after 13 to 32 ms in the recordings measured. Nobody who works on this can hear, so these are measurements. The owner has the new recording of the same walk, and each ground's steps on their own, to judge.

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | Passed |
| Backend tests (`scripts/run_backend_tests.py`) | 691 passed, 4 skipped in 130.1 s |
| Studio build (`npm --prefix frontend run build`) | Passed |
| Studio lint and unit tests (`npm --prefix frontend run lint`, `npm --prefix frontend test`) | Lint clean, 522 passed |
| Local-only guard (`scripts/check_local_only.py`) | Passed: 408 source files |
| Roadmap check (`scripts/check_roadmap.py`) | Not run here: it needs GitHub's GraphQL API. CI runs it. |
| Repository hygiene (`scripts/check_repo_hygiene.py --pr-base main --commits origin/main..HEAD`) | Passed |
| Demo smoke test (`scripts/smoke_test.py`) | Passed, 7 of 7 steps |
| Browser end-to-end test (`scripts/e2e_test.py`) | Not run here: no browser on this machine. CI runs it. It now checks that a browser can read every sound that a game takes along, offline, and that the walk is heard. |

## Demo

- [x] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

Nothing changes on screen. The sounds add 4.5 MB to the studio and about 6 MB to each game.

## Cost and privacy

- Cost: None
- New model or dependency: None. The recordings are CC0 and named in `docs/MODELS.md`; the owner allowed free CC0 material on December 25, 2026.
- Data leaving the PC: None

## QA

- [ ] Play a village, walk along the road, then over grass. *Proves that steps sound like shoes and change with the ground.*
- [ ] Stand under trees and turn the wind up in the weather settings. *Proves that leaves rustle with it.*
- [ ] Put a loose crate, a barrel and a ball on a slope or a stack and run into them. *Proves that things land with their own sound.*
- [ ] Export > Game, unzip it, switch the internet off and open `index.html`. *Proves that games have the same sounds.*

🤖 Generated with [Claude Code](https://claude.com/claude-code)
