## What & why

Before: nothing in a world could react. A door was a picture of a door, and the only thing a player could reach was the quest's target.

After: an object can have parts, and rules such as "when the player comes near, open". Select something, open **In Play**, and pick what it does: open like a door, ride up and down, move to and fro, be picked up, switch a light on, say something, or end the game. **Add** has the pieces ready made: a door, a lift, a moving platform, a coin, a button, a flag, a sign, a lamp and a block to stand on. The chat knows it too: "Make the door open when I come near", "Add a lift 6 metres high", "Add 10 coins". It works in Play and in an exported game, where picking up everything can be the goal.

Parts and rules are data that the studio checks, never code: a world can't carry a script, so nothing in it can reach files, the network or the studio. A rule that points at something that's gone, or that would run for ever, stops alone and says why at the edge of the screen. The rest of the game goes on.

How: `backend/app/services/parts.py` says what may be in a part and checks it, `frontend/src/engine/` runs them with a small list of runners, one per kind of part, so a new kind is a new entry in both. `viewport/liveObjects.ts` draws the objects that have parts on their own, and `playStage.ts` lets the player stand on, ride and bump into them. Copies of things that work together, such as a button and its door, keep working together.

Finished models (#310) work with this. A bench or a crate can move, open or be picked up like anything else, in the studio and in exported games, and rocks, bins and barrels stay where they were drawn while things move. #310 also put the rocks into exported games, which closes #307; the test that fails when the viewport starts to fetch something games don't have comes with this one.

Fixes #198
Fixes #199
Fixes #307

Part of #34

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | All checks passed |
| Backend tests (`scripts/run_backend_tests.py`) | 625 passed, 4 skipped in 123.5 s |
| Studio build (`npm --prefix frontend run build`) | Built |
| Studio lint and unit tests (`npm --prefix frontend run lint`, `npm --prefix frontend test`) | Lint clean, 393 tests passed |
| Local-only guard (`scripts/check_local_only.py`) | Passed: 355 source files |
| Roadmap check (`scripts/check_roadmap.py`) | Not run here: it needs GitHub's GraphQL API. CI runs it. |
| Repository hygiene (`scripts/check_repo_hygiene.py --pr-base main --commits origin/main..HEAD`) | Passed |
| Demo smoke test (`scripts/smoke_test.py`) | All 7 steps pass |
| Browser end-to-end test (`scripts/e2e_test.py`) | Not run here: no browser on this machine. It has a new test, `parts`, which CI runs. |

1,000 moving objects: a unit test runs 1,000 moving and turning things at once and fails when a step of all of them takes 4 ms or more (a frame has 16.7) (`src/engine/gameWorld.test.ts`).

## Demo

- [x] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

![A lift, a door, coins and a flag in Play](https://github.com/SamuelPinoP/All-Floors-AI/blob/f61ecaa275446d0dd9deebeef1e3bea7288520cc/portfolio/progress/198-parts.jpg?raw=true)

Drawn from the exported game with a software renderer, in Low quality.

CI ran all four parts of the browser test on the commit before main was merged in again, the new `parts` test included, and they passed.

## Cost and privacy

- Cost: None
- New model or dependency: None
- Data leaving the PC: None

## QA

- [ ] Open a world, press **Add**, choose the door under **For games**, press **Play** and walk up to it: it opens, and closes behind you. *Proves that rules run.*
- [ ] Type "Add 3 coins" and press **Play**: walking into one picks it up and the count goes up. *Proves that the chat makes working pieces.*
- [ ] Add a lamp, choose **Lights up when you're near** under **In Play**, and press **Play** at night. *Proves the check in #198: a lamp made from parts only.*
- [ ] Export > Game, pick **Everything to pick up** as what the player looks for, unzip it, and open `index.html`: the game ends once you have every coin. *Proves that it works without the studio.*
- [ ] Give a button a door to open, delete the door, and press the button in Play: a line says that what it worked is gone, and the rest goes on. *Proves that a broken rule stops alone.*

🤖 Generated with [Claude Code](https://claude.com/claude-code)
