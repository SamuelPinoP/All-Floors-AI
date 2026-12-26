# Open pull requests: why each is red, and what to do

Written Dec 25, 2026, 23:50 UTC, after #488 was merged. Check the state on GitHub first: it wins over this page.

`main` needs four green checks. Wait for "All checks passed" as well: it also covers the browser tests. Take one pull request at a time: join the newest `main`, run the [checks](../CONTRIBUTING.md#checks), push once, merge when green, then take the next. Don't start with "re-run": every one of them has a conflict or a cause, and the old runs test an old `main`.

**Before all of them:** #490. `main` (c4ac938) is red because "Prompt to scene" and "Exports" ran past 30 seconds on a slow machine, and #490 gives them 90. `sound-joined` and `checks` fit it without a conflict.

Red on GitHub are six: #472, #482, #460, #350, #212 and #214. #487 isn't red, but it has a conflict.

| Order | What | Why it's red | The fix is on | Next step |
|---|---|---|---|---|
| 1. #472, `claude/engine-and-games-ev54gp` | Sound panel: volumes (steps too), music, own sounds (#402, #403) | Not broken: its own tests all passed. Only the code scans were stopped by hand. It conflicts with `main` now | `handover/sound-joined`, complete | `git push origin origin/handover/sound-joined:claude/engine-and-games-ev54gp` (it only moves forward), wait for the checks, merge. The owner was promised that he can turn down the steps himself: tell him |
| 2. #212 and #214 | three.js 0.188 and React 19, proposed by Dependabot | Really broken as proposed: the types don't fit (`texture.image` in three.js) and React 19 fails the build by itself | `handover/checks`, complete, both in one | open that branch as a pull request with the label `pictures`, compare the pictures (three.js draws everything), merge, then close #212 and #214 |
| 3. #350, `claude/project-thread-tpjq8u` | Level ground, doors, streets | One part of the browser tests ran out of its 15 minutes | nothing to fix: all of it is in `main` through #372 | close it with a line that says so, and close #345 and #393. Check #195 and #355 to #359 against #372 and #374 |
| 4. #487, `claude/all-floors-ai-quality-0bz6qk` | Fallen leaves, young trees, ferns with real leaflets | Not red. Conflicts with `main` in `groundCover.ts` and `meadow/plants.ts` | not made yet | join `main`, keep both sides, check, push, merge |
| 5. #482, `claude/future-roadmap-d4opp4` | Strands of hair, Windows' own voices, people exported with their movements (#406, #190 in part, #188) | Not broken: its run was stopped by hand to free the machines. Conflicts in `SceneView.ts` and `worldExport.ts` | not made yet | join `main`, check, push, merge |
| 6. #460, `claude/people-from-descriptions-8wakie` | People from descriptions, designs to pick from (#458), shaped by hand, coats (#413 to #415) | Not broken: its run was stopped by hand too. Conflicts in about nine files, `api.py` and `App.tsx` among them | not made yet | first make the panel say that today's people are simple stand-ins: the owner turned down the look of people, and nothing may present them as good designs. Then join `main`, look at the pictures `designs` and `designs-faces`, check, push, merge |

After #472: `handover/smart-exports`, then `handover/smart-exports-models`. The other finished branches are in the table in [HANDOVER.md](HANDOVER.md).

Two traps from today: a push to a branch in checks starts them all again (15 to 35 minutes), and a merge ahead of another pull request in the same files costs that one a new round.

## State on Dec 25, 11:20 PM Eastern (04:20 UTC, Dec 26), from Samuel's side

GitHub wins over this list. One task merges, the one that works through the tickets.

**In `main`, each published by itself:** #487 (0.5.3), #482 (0.5.4), #492 from `trunks` and `cut-parts` (0.5.5), #493 from `foothills` (0.5.6), #494 from `ghost-ship` (0.5.7), #496 in place of `download-retry` (closes #352), #497 (part of #462: the local AI has room to answer in a large world), #499 (browser tests wait 90 seconds for whatever appears). `main` failed once after #497, with nothing broken: a 10-second wait on a slow machine. #499 mends that.

**Open:**

| What | From | State |
|---|---|---|
| #498: take a sound to another program and back (#445, #446, #447, #456) | `handover/smart-exports` | passed its checks, joined with `main` again, checks running |
| #460: people from descriptions | its own branch | needs joining and rebuilding of its people files |
| #491: React 19 and three.js 0.188 | `handover/checks` | on hold, see #495: three.js 0.188 draws worlds wrong |

**Closed because the work was in `main`:** #345, #393, #350.

**What is left** of #267, #421, #433, #462 and #485 is written on each ticket.

**Next:** `smart-exports-models`, `export-plants`, `stone-path`, `clearing`, then #436 and the rests above.

Joining `main` into a branch no longer starts the six-hour object maker trial (#496).
