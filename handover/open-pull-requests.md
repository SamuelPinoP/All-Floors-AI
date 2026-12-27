# Open pull requests: what became of each

First written Dec 25, 2026, 23:50 UTC, after #488 was merged. Brought up to date Dec 27, 02:50 UTC. Check the state on GitHub first: it wins over this page.

`main` passes all its checks, and every merge that passes publishes the next version by itself. 0.5.11, with #460 in it, came out on Dec 27 at 02:42 UTC.

Of the six that were red on Dec 25, #472, #482 and #460 are merged and #350 is closed. #212 and #214 wait in #491. With #490 and #487 that makes eight:

| What | What became of it |
|---|---|
| #490, more time for the browser tests on slow machines | merged first. `main` turned green and 0.5.1 came out |
| #472, sound panel: volumes, music, own sounds | joined from `handover/sound-joined`, merged, in 0.5.2. The owner turns the steps down with the Steps slider in the Sound tool |
| #350, level ground, doors, streets | closed: all of it was already in `main` through #372 |
| #487, fallen leaves, young trees, ferns | joined (`groundCover.ts` gained an `"all"` choice for the forest floor), merged, in 0.5.3 |
| #482, strands of hair, Windows' voices, people exported with their movements | joined, merged |
| #460, people from descriptions, designs to pick from, coats | joined twice and merged on Dec 27 at 02:14 UTC, in 0.5.11. The panel says that today's people are simple stand-ins. Its own people files were baked again for `main`'s body, see `NOTES.md` |
| #212 and #214, React 19 and three.js 0.188 | fixed in #491, from `handover/checks`. All of #491's checks pass, but three.js 0.188 draws worlds wrong in the look pictures, so #491 is a draft on hold under ticket #495. Close #212 and #214 once #491 is in |

Traps from these:
- A merge ahead of a pull request whose checks run gives it a conflict and a new round. Hold the other merges until it is in.
- When `scripts/people/bake.mjs` or the body changes on `main`, every file that `--more` makes has to be baked again, or its pieces no longer fit the body (`build.test.ts`, "has pieces that were all made for this body", says so). The bake gives the same bytes every time and takes about two and a half minutes.
- The object maker's trial goes red after it has made the object, because Windows can't print a character of its log: ticket #502.

## State on Dec 25, 11:20 PM Eastern (04:20 UTC, Dec 26), from Samuel's side

_Since then, by Dec 27 at 02:42 UTC: #498 is in `main` (0.5.9), #500 (0.5.10) and #460 (0.5.11). #491 still waits under #495._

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
