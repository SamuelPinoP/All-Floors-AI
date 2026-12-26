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

## Opened by Samuel's side on Dec 25, 8 PM Eastern (01:30 UTC, Dec 26)

GitHub wins over this list. Two tasks work here: one finishes #491, #487, #482 and #460 and is the only one that merges until then. The other works through the tickets and merges these afterwards, one at a time.

| What | From | State |
|---|---|---|
| #492: trunks with roots and bark, cut a part out of a model | `handover/trunks` with `handover/cut-parts` | joined with `main`, checks running. Part of #267 and #421: the brush doesn't stop at a soft crease or a surface's border yet, and a part's turning point can't be moved |
| #493: foothills, brooks, roads past the edge | `handover/foothills` | joined with `main`, checks running. Finishes #484, part of #485: a river still stops at the edge |
| #494: ghost ship spell | `handover/ghost-ship` | joined with `main`, checks running. Part of #433: speed and colour can't be changed yet |
| #496: a stuck download starts once more (#352) | made anew: `handover/download-retry` no longer fits | checks running. It also keeps the six-hour object maker trial off branches: joining `main` into one started it |
| #497: the local AI has room to answer in a large world | new, part of #462 | checks running. Not tried with the real model |

Closed, because their work is in `main` through #372: #345 and #393.

Next: `smart-exports`, `smart-exports-models`, `export-plants`; after #487 `stone-path` and `clearing`; then #436 and what is left of #421 and #433.
