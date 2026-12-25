## What & why

The owner asked for related, finished interface tickets to share a pull request. Each one is a commit of its own, so one can be undone without the others.

### Planted shrubs and moss look like plants (#370)

Before: a shrub from the Plants tool was a heap of green blocks with eight corners, and moss a pile of green plates.

After: both are made of real leaves that move in the wind, like the bushes that grow in the wild. Worlds made earlier get them too.

**How:** the leaves that wild bushes had already are used for planted ones, so they also get lighter far away.

### A waterfall looks like falling water (#371)

Before: a waterfall was a flat white board with straight edges and a pattern of dashes, and the drops at its foot were small squares. White water in a steep river had the same dashes.

After: the water leaves the edge, falls ever faster in strands, slides over rock in its way, whitens, and ends in soft mist. White water in a steep river folds over itself.

**How:** the pattern is laid out in seconds since the water left the edge, not in metres, so it stretches as real water does.

### Skies, plants and water in real pictures (#364)

Before: the tiles in Sky, Plants and Water were small drawings that said little about the result and looked childish beside the real pictures in Ground and Add.

After: every tile is a picture that this studio took of its own worlds: one village under all ten skies, each plant, and a river, a waterfall and a lake.

Choosing another sky after **Storm** also takes the storm's wind away. It used to stay.

**How:** 18 small pictures, 194 KB together, come with the app. The drawn ones and the code for them are gone.

Fixes #370
Fixes #371
Fixes #364

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | All checks passed |
| Backend tests (`scripts/run_backend_tests.py`) | @BE@ |
| Studio build (`npm --prefix frontend run build`) | @BUILD@ |
| Studio lint and unit tests | lint clean; @UNIT@ |
| Local-only guard (`scripts/check_local_only.py`) | @LOCAL@ |
| Roadmap check (`scripts/check_roadmap.py`) | not run here: it needs `gh repo view`, which this machine can't use. CI runs it |
| Repository hygiene | passed |
| Demo smoke test (`scripts/smoke_test.py`) | passed |
| Browser end-to-end test (`scripts/e2e_test.py`) | not run here: no browser. CI runs it |

A unit test checks that planted shrubs and moss get leaves, while grass stays as it is.

I looked at both in the real studio, before and after.

Unit tests check that the water speeds up, stays on top of rock in its way, and makes more mist with a higher Splash.

I looked at one on a cliff in the real studio, before and after. I haven't seen it on a real graphics card.

I looked at the three panels in the real studio.

## Demo

- [x] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

- Open a world, press **Plants**, pick **Shrub** or **Moss** and drag on the ground.
- In a world with mountains, press **Water**, pick **Waterfall**, click the top of a cliff and then its foot.
- Open a world and press **Sky**, **Water** and **Plants**.

## Cost and privacy

- Cost: None
- New model or dependency: None
- Data leaving the PC: None

## QA

- [x] Plant some shrubs and go close. *Proves they have leaves.*
- [ ] Select one and change its size and color. *Proves they are still things you can edit.*
- [x] Look at it from the side and from below. *Proves it has no straight edges.*
- [ ] Move **Splash** up. There is more mist. *Proves the slider still works.*
- [x] Open the three tools. *Proves the pictures are there.*
- [ ] Pick **Storm**, then **Clear day**. The trees calm down. *Proves the wind goes with the sky.*

🤖 Generated with [Claude Code](https://claude.com/claude-code)
