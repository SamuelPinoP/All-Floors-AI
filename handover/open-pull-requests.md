# Open pull requests: what became of each

First written Dec 25, 2026, 23:50 UTC, after #488 was merged. Brought up to date Dec 29, 20:00 UTC. Check the state on GitHub first: it wins over this page.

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

## What comes first from Dec 29: what a player saw on a real PC

The app was played on a Windows PC on Dec 28. It was 0.5.22, as the player describes it. The PC is the one the app is made for: an RTX 4070 Laptop GPU with 8 GB, an i7-14700HX and 32 GB of RAM. The studio's window doesn't ask Windows for the fast card (see #527). These tickets go ahead of the spells and enemies (#434, #435, #441 to #443, #483):

1. **What stops people from playing and making things.** Done up to 0.5.28: the fast graphics card (#527), houses (#523), solid walls and rivers (#536, #531, #537), Add (#534), no wall at the edge (#519), fewer questions (#535); what is left of each stands on its ticket. Next, in this order:
   1. #555 (black and white screens) and #549 (playing lags on the PC the app is made for), with the small ones #551 (the right button can't turn all the way round), #524 (jumping over logs and rocks) and #547 (a white flash when the window comes back)
   2. #557 (the world stands still while the AI works)
   3. #558 (what the AI makes is picked and edited first, then placed), with #550 (an ocean with a bridge that goes to a horror mansion gets nothing)
   4. #546 (the app says that a new version is out and updates itself) and #548 (one bar at the top instead of two)
   5. #552 (a dark line that moves with the camera), #553 (a view of the whole world from outside), #554 (the grass's color by hand), then #556 (swimming) together with #533 (water sounds)
   6. #530 (a gap between the floors), #408 (stairs), #527 (slow opening), #532 (Add, sky and the first spell stutter), #539 (a faster chat), #515 (textures and leaves keep changing), #538 (leaves look flat)
2. **Sounds:** #521 (running), #533 (water, by itself but softer), #520 (wind), #522 (other sounds only when somebody asks).
3. **The rest:** #529 (remove "Create quest"), #528 (say what is loading), #526 (doors go through the player), #525 (the camera is too fast), #524 (jumping over a tree), #516 (hands in a run), #517 (grass), #518 (fire and effects), #466 (characters), #477 (looks in general).

#174 (Windows warns about the installer) waits for the owner's choice. Nothing that costs money starts without a yes.

## State on Dec 28, 6:00 PM Eastern (23:00 UTC), from Samuel's side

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
| 0.5.12 | #501: cacti, bushes and driftwood in exported worlds (closes #301) | `export-plants` |
| 0.5.13 | #503: the clearing on the home screen, worn stones on footpaths | `clearing`, `stone-path` |
| 0.5.14 | #504: a spell's answer says which part can't be done yet and what comes nearest (closes #436), a ghost ship's speed and color (part of #433) | |
| 0.5.15 | #505: a tree that was changed sways with its neighbours (closes #424) | |
| no version of its own | #506: the check on every 3D model also finds places on a picture used twice and pictures of the wrong size (closes #271) | |
| 0.5.16 | #507: choose the point a part turns around, and a marking brush that stops at soft edges and other surfaces (closes #421) | |
| 0.5.17 | #508: rivers go on past the edge of a world, and roads end in turning circles (closes #485) | |
| 0.5.18 | #509: bark that stands out at a trunk's edge, and palms as measured ones are (closes #267) | |
| 0.5.19 | #510: lighter copies for far away of models that people change or bring, and a world that is built before the Add panel's pictures (closes #423, #366) | |
| 0.5.20 | #511: how a spell looks and sounds, by hand and in the chat, a practice ground, spells kept for other worlds, and the knob at a dark glass field's end (closes #440, #432) | |
| 0.5.21 | #512: a spell of up to four parts, and effects that say whom they touch: heal, shield, push and more (closes #430) | |
| 0.5.22 | #513: people who fight at your side, and the ghost ship's last points (closes #437, #433) | |
| 0.5.23 | #540: the app's window asks Windows for the fast graphics card (part of #527). Nobody has tried it on a PC with two cards yet: Details, Speed, "Draws the world" names the card that draws | `fast-card` |
| 0.5.24 | #541: another house, or a scary mansion with a surprise in it, from the chat, in four designs to pick from (part of #523) | `houses` |
| 0.5.25 | #542: solid walls of any height, length and thickness, by hand and in the chat (part of #536 and #537). Picture: `pictures/2026-12-29-walls.jpg` | `walls` |
| 0.5.26 | #543: rivers, lakes and waterfalls that people draw get a bed, banks and depth, and can be waded in; the chat makes and changes them (part of #531 and #537). Picture: `pictures/2026-12-29-rivers.jpg` | `rivers` |
| 0.5.27 | #544: Add asks "What do you want to add?" and has Library and Created (#534); people walk on past the edge of the world (part of #519) | `created` |
| 0.5.28 | #545: no more questions about a style, which spell or a license (part of #535) | `questions` |

**Open:**

| What | State |
|---|---|
| #491: React 19 and three.js 0.188, in place of #212 and #214 | on hold, see #495: three.js 0.188 draws worlds wrong |

**Closed because the work was in `main`:** #345, #393, #350.

Closed after a check of every point against the code and its tests: #397 and #420. #502 was fixed in #504 and only needs one trial run of about three hours, started by hand.

**What is left** is written on each ticket: #449, #462 (only what needs a PC with the graphics card), #479, #480. Spells and enemies come next (#434, #435, #441 to #443, #483): they build on #512 and #513.

**Nobody has tried yet:** any of this on a real graphics card, the versions since 0.5.1 on a Windows PC, Blender or the sound programs for real, and the real local AI with the shorter description of large worlds (#497).

**Next:** the rests above. The branches `smart-exports`, `smart-exports-models`, `export-plants`, `stone-path`, `clearing`, `trunks`, `cut-parts`, `foothills` and `ghost-ship` hold nothing that `main` lacks. `export-plants`, `stone-path` and `clearing` were taken over commit by commit and changed on the way, so git doesn't show them as merged. Rafael decides about deleting them.

Joining `main` into a branch no longer starts the six-hour object maker trial (#496).

## December 30, 2026, 2 PM ET

Branch `feature/549-lag` holds #549, #555, #551, #547 and #524, built and tested by the studio's own tests. No pull request yet. Nobody has tried it in a browser, on Windows or on a real graphics card. The cause of the black screens (#555) is a guess that the code supports, not something anybody saw happen.
