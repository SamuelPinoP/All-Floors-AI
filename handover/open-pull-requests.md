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

## State on Dec 26, 10 PM Eastern (03:00 UTC, Dec 27), from Samuel's side

GitHub wins over this list. One task merges, the one that works through the tickets.

**In `main`, each published by itself:**

| Version | What | From |
|---|---|---|
| 0.5.3 | #487: fallen leaves, young trees, ferns | its own branch |
| 0.5.4 | #482: strands of hair, Windows' own voices | its own branch |
| 0.5.5 | #492: trunks and bark, cutting a part out of a model | `trunks`, `cut-parts` |
| 0.5.6 | #493: foothills, brooks, roads past the edge | `foothills` |
| 0.5.7 | #494: the ghost ship | `ghost-ship` |
| 0.5.8 | #496 (download retry), #497 (room for the local AI, part of #462), #499 (longer waits in the browser tests) | |
| 0.5.9 | #498: a sound to another program and back | `smart-exports` |
| 0.5.10 | #500: a model to Blender and back, as a version of the same thing | `smart-exports-models` |
| 0.5.11 | #460: people from a description, four designs to pick from, with a note that today's people are simple stand-ins | its own branch |
| 0.5.12, being published | #501: cacti, bushes and driftwood in exported worlds (closes #301) | `export-plants` |
| 0.5.13, once `main` passes | #503: the clearing on the home screen, worn stones on footpaths | `clearing`, `stone-path` |

**Open:**

| What | State |
|---|---|
| #504: say which part of a spell can't be done yet (#436), a ghost ship's speed and color (part of #433), one line for #502 | checks running |
| #491: React 19 and three.js 0.188, in place of #212 and #214 | on hold, see #495: three.js 0.188 draws worlds wrong |

**Closed because the work was in `main`:** #345, #393, #350.

**What is left** is written on each ticket: #267, #421, #433, #449, #462, #479, #480, #485.

**Nobody has tried yet:** any of this on a real graphics card, the versions since 0.5.1 on a Windows PC, Blender or the sound programs for real, and the real local AI with the shorter description of large worlds (#497).

**Next:** the rests above. The branches `smart-exports`, `smart-exports-models`, `export-plants`, `stone-path`, `clearing`, `trunks`, `cut-parts`, `foothills` and `ghost-ship` hold nothing that `main` lacks. `export-plants`, `stone-path` and `clearing` were taken over commit by commit and changed on the way, so git doesn't show them as merged. Rafael decides about deleting them.

Joining `main` into a branch no longer starts the six-hour object maker trial (#496).
