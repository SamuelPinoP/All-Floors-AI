# Open pull requests, in the order to take them

Written Dec 25, 2026. Check the state on GitHub first: it wins over this page.

`main` needs four green checks. Wait for "All checks passed" as well: it also covers the browser tests. Take one pull request at a time: join the newest `main`, run the [checks](../CONTRIBUTING.md#checks), push once, merge when green, then take the next.

| Order | What | Branch | State | Next step |
|---|---|---|---|---|
| 1. #488 | Every change to the app is published by itself as the next version, and the browser tests run in five parts | `claude/ci-and-repo-0n70ws` | in its checks when this was written; the one who wrote it finishes it | nothing, unless it's still open |
| 2. #472 | Sound panel: volumes (steps too), music, own sounds (#402, #403) | `claude/engine-and-games-ev54gp` | conflicts with `main`. `handover/sound-joined` is the same work, already joined with `main` and #488: 1,025 backend tests and 917 studio tests, types, lint and build pass on it | `git push origin origin/handover/sound-joined:claude/engine-and-games-ev54gp` (it only moves forward), wait for the checks, merge. The owner was promised that he can turn down the steps himself: tell him |
| 3. #212, #214 | three.js 0.188 and React 19 | both proposed by Dependabot, and neither passes alone | `handover/checks` holds both with the fixes, and #366 (the world is drawn before the Add panel's pictures). 880 studio tests, types, lint and build pass on it | open it as a pull request with the label `pictures`, compare the pictures (three.js draws everything), merge, close #212 and #214 |
| 4. #487 | Fallen leaves, young trees, ferns with real leaflets | `claude/all-floors-ai-quality-0bz6qk` | conflicts with `main` in `groundCover.ts` and `meadow/plants.ts` | join `main`, keep both sides, check, merge |
| 5. #482 | Strands of hair, Windows' own voices, people exported with their movements (#406, #190 in part, #188) | `claude/future-roadmap-d4opp4` | conflicts in `SceneView.ts` and `worldExport.ts`. Its checks were stopped by hand, so the red mark isn't a failure | join `main`, check, merge |
| 6. #460 | People from descriptions, designs to pick from (#458), shaped by hand, coats (#413 to #415) | `claude/people-from-descriptions-8wakie` | conflicts in about nine files, `api.py` and `App.tsx` among them. Its checks were stopped by hand | first make the panel say that today's people are simple stand-ins: The owner turned down the look of people, and nothing may present them as good designs. Then join `main`, look at the pictures `designs` and `designs-faces`, check, merge |
| 7. #350 | Level ground, doors, streets | | everything in it is already in `main` through #372 | close it with a line that says so, and close #345 and #393. Check #195 and #355 to #359 against #372 and #374 |

After #472: `handover/smart-exports`, then `handover/smart-exports-models`. The other finished branches are in the table in [HANDOVER.md](HANDOVER.md).

Two traps from today: a push to a branch in checks starts them all again (25 to 35 minutes when GitHub's 20 machines are busy), and a merge ahead of another pull request in the same files costs that one a new round.
