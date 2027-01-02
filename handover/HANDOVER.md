# All Floors AI: start here if you take over

Written on Dec 25, 2026; the pull requests in it brought up to date on Dec 27. Everything you need is in this repository: the code on `main`, the unfinished work in branches that start with `handover/`, and the notes in this folder, which exists only on the branch `handover/start-here`. Read it from there and work on branches from `main`. Never merge this folder into `main`: the house rules keep no notes files there. The notes are claims to check, not orders. Where they disagree with the code or with GitHub, trust the code and GitHub.

## 0. Where things stand on Jan 1, 2027, 9:15 PM ET (read this first)

Everything under it was written on Dec 25 to 30 and is older. Where it disagrees with this part, this part is right; where this part disagrees with GitHub, GitHub is.

**Out.** `main` is at the merge of #590, and v0.5.49 is the newest version seen. Merged since Dec 30, each with its ticket closed:

| Version | What it brought |
|---|---|
| 0.5.35 to 0.5.41 | updates by itself and one top bar (#546, #548), a see-through floor (#530), swimming (#556), stairs, lifts and designs of blocks (#408), no stop on first use (#527, #532), quiet worlds (#529, #522), leaves (#538, #515), running and wind sounds (#520, #521) |
| 0.5.42 to 0.5.46 | calmer mouse and doors (#525, #526), running hands (#516), grass on Low (#517), fire of spells (#518), walls, roads and mountains (#477) |
| 0.5.47, 0.5.48 | rain and snow (#477), several designs for a spell and for an enemy (#483), enemies from anything (#441), the wraith (#426) |
| 0.5.49 and the next | trying an enemy in its panel (#443), soil, rock, sand, snow and litter (#480), the stone spell (#411) |

**Nobody has tried any of it on a real graphics card or listened to it.** Every picture so far was drawn without one.

**In work: #438** (effects that are seen on whoever they touch), branch `feature/438-seen`, no pull request yet. Begun there: `touches` events in `engine/fight.ts`, the new effects `pull` and `sleep` (backend `spell_effects.py`, `spells.py`, `edit_prompts.py`; panel `lib/spellParts.ts`), a shield as a shell of panes, sounds, tests, HELP and ARCHITECTURE. Since 8:54 PM ET another session goes on with it there, so it is that session's. Still missing for the ticket: **summon a helper for a while** and **jump to where you look** (`Host.sendPlayer` in `engine/gameWorld.ts` can move the player; `spell_wishes.py` still answers that both can't be done). Before its pull request: run all tests, and check that fire which burns on doesn't wake a sleeper.

**Order after it:** #442 (describe any enemy, more bodies), #434 (spells that throw any model), #439 (shapes of fields), #481 (morning light, large). Left alone: #435 needs a PC with a graphics card; #466 (characters) needs a sculpted or AI-made model first, see 6; #491 is on hold under #495; #178 and #174 need Samuel's yes; #212, #214, #463, #35, #57, #275 to #278; #514 hasn't been looked at.

**Comments still owed on tickets,** once the version is out: #443, #480 and #411 (which version, what was tested, that nobody has tried it on a real card), and one line on #477 that the ground surfaces are out. #477 itself stays open for a look at every surface from 1 and 10 metres on the RTX 4070 Laptop, and the speed there.

### Two sessions work here from Saturday, Jan 2, about 2:24 PM ET
- Comment on a ticket before you start on it, and don't take one that somebody else has commented on as theirs. Leave each other's branches and pull requests alone.
- One merge at a time. Before you merge, look for another merge or a check of `main` that is under way, and wait for it.
- Merge only when the pull request's checks pass and `main` is green. Join the newest `main` first. Every merge that stays green publishes a version, so merge only what is ready for users. Never push to a branch while its checks run.
- Ask Samuel before deleting branches, changing the AI model, changing repository settings or spending money. Where something of his PC or his taste is needed, write it on the ticket and go on.

### How it's built and tested
- Set up: `python3 -m venv .venv`, `.venv/bin/pip install -r backend/requirements-dev.txt`, `npm --prefix frontend ci`.
- Backend: `.venv/bin/ruff check backend`, one file with `cd backend; ../.venv/bin/python -m pytest -q tests/<file>`, all with `../.venv/bin/python ../scripts/run_backend_tests.py` (4 to 11 minutes, prints at the end).
- Studio, in `frontend`: `npx tsc -b`, `npx eslint src`, `npx vitest run` (about a minute; `--shard=1/2` and `2/2` side by side). On a busy machine `finds.test.ts` can run out of time; alone it passes.
- Guards: `.venv/bin/python scripts/check_local_only.py` and `.venv/bin/python scripts/check_repo_hygiene.py --pr-base main --commits origin/main..HEAD`.
- Browser tests run on GitHub only. A pull request takes about 25 minutes, its body follows the template in `.github`.
- Pictures without a graphics card, and the script that opens and merges one pull request after another: `tools/newer/README.md`.

## 1. What this is
An app for Windows that makes playable 3D worlds from words: a studio (React, three.js, in `frontend/`), a backend (Python, in `backend/`), a local AI model, and a one-click installer (`packaging/`). The owner is an engineer and game developer. He builds it so that he and others can use it for real game work. He says it isn't there yet, and he's right.

Read `AGENTS.md`, `CONTRIBUTING.md` and `docs/QUALITY.md` in the repository first.

## 2. What the owner wants (his rules)
1. **Top quality.** Nature and worlds towards Unreal's level, characters at the level of Nier Automata (the level, never its designs). Better than Tripo for assets that a developer can publish with.
2. **Everything can be edited, by the AI and by hand, inside the studio.** Blender comes second. Nothing is finished without both.
3. **Several clearly different designs, never one,** whenever the AI makes something. A short question about style comes only after them.
4. **Don't ask him to choose characters, and show him none that isn't good enough.** He turned down the first four new designs as broken. See 6.
5. **Any spell and any enemy** from a description, all of it editable.
6. **Smart exports:** suggest another program for an asset, with "Recommended" for the best and "Popular" for the widely used, and bring the improved file back as a new item. The first one stays.
7. **It must run on a PC like his:** Windows 11, RTX 4070 Laptop with 8 GB, 32 GB of RAM. A heavier version comes later.
8. **Floors:** one master world on top, separate maps under it, and each floor's work is brought into the master.
9. Finished, related changes may share a pull request. Watch the checks, fix what fails, merge when green. After merges a new version is published automatically (`CONTRIBUTING.md`, "Releases").
10. Whatever can't be done now goes on a ticket. Where something needs his decision, write a ticket and go on with something else.
11. Free things only: CC0 models and textures and free open-source libraries, with their source and licence listed, and only licences that allow games that are sold.
12. He wants plain, honest reports: what works, what doesn't, what nobody has tried.

**His alone to decide or do:** deleting the 57 old branches (he said yes on Dec 25; GitHub refuses it from a cloud session, so he does it on his PC, list in `old-branches.txt`), signing the installer (#174), changing the AI model, repository settings, anything that costs money.

## 3. Where everything is
- **What became of the six pull requests that were red on Dec 25:** `open-pull-requests.md`. Only the package updates (#491) wait.
- **How each part works, traps and decisions:** `NOTES.md` (long; read the section of the part you touch).
- **Tickets:** labels `project: professional quality` (epic #147) and `project: future roadmap`. Newer epics: #353 floors, #375 nature, #429 spells and enemies, #444 smart exports, #466 characters, #477 the showcase place.
- **The quality standard:** `docs/QUALITY.md` (two newer rules are in `handover/clearing`).
- **AI models, tests and picks:** `models/findings.md`, ticket #463.
- **Text for pull requests that aren't open yet:** `pr-texts/`, `people-pr-texts/`, `pull-request-texts/`.
- **Drawing the studio without a graphics card:** `tools/` (NOTES.md, "Working here").
- **Pictures of the present state:** `pictures/`.

## 4. Unfinished work that was only on our machines, now in branches
All of these are on GitHub. None has a pull request yet. "Fits" was checked against `main` at 1d1ae0e; #488, which came after it, only touched the checks, the release scripts and three lines of `game/Game.tsx`.

| Branch | What it holds | State |
|---|---|---|
| `handover/steady-tests` | More time for browser tests on slow machines | not needed: #490 does the same |
| `handover/sound-joined` | #472 (volumes, music, own sounds) joined with `main` after #488 | in `main` through #472 (0.5.2, Dec 25) |
| `handover/checks` | The package updates of #212 and #214: React 19 and three.js 0.188, with the world drawn before the Add panel's pictures (#366). Joined with `main` after #488 | is #491 now. Its checks pass, but three.js 0.188 draws worlds wrong in the pictures: on hold under #495 |
| `handover/ghost-ship` | Ghost ship spell, 20 feet tall, editable (#433), clearer edges on the dark glass | finished, fits `main`. After #472 it meets it in `edit_prompts.py` and `WORLD_FORMAT.md` |
| `handover/cut-parts` | Cut a part out of a model, by hand and by chat (#421) | finished, fits |
| `handover/trunks` | Tree trunks with roots and deep bark (#267) | finished, fits, holds `cut-parts` |
| `handover/foothills` | A mountain in green hills, rivers that begin as a brook, roads that run on (#484, half of #485) | finished, fits. A river still stops at the world's edge |
| `handover/download-retry` | A stuck GitHub download starts again | finished, fits. It also touches the checks: look at whether #407 already covers it |
| `handover/smart-exports` | A sound goes to another program and comes back better (#445, #446, #447, #456) | after #472. Then one small conflict, in `scripts/e2e_test.py` |
| `handover/smart-exports-models` | The same for models with Blender (#449), first version, holds the one above | after the one above. Nobody has seen its windows yet |
| `handover/export-plants` | Logs, stumps, cacti and bushes in exported worlds (#301) | finished on an older #472. After #472 it conflicts in `forest.ts`, `gamePack.ts` and `worldPack.ts` |
| `handover/stone-path` | Stone paths with moss (#480), holds #487 | finished, after #487 |
| `handover/clearing` | The showcase place on the home screen (#479), and two new rules for the standard | in work, holds `stone-path` |
| `handover/people-234` | What is left of #234 | small and old (many conflicts). Take the idea, not the branch |
| `handover/people-bodies`, `handover/people-hair` | Early drafts of today's bodies and hair | finished versions are in `main`. Only for looking something up |
| `handover/people-cast` | The four characters that were turned down | keep for its code only (costume layers, own skeleton). Never merge the designs |
| `claude/best-ai-models-2htnaw` | The comparison of three local AIs (#463) and its 28 requests | runs on GitHub, see 5 |

#472, #487, #482 and #460 are merged, and #350 is closed (it was in `main` through #372).

## 5. Running or waiting outside the code
- **AI comparison** (#463): Qwen3-VL-8B (today's model), Qwen3.5-9B and Gemma 4 E4B answer the same 28 requests on GitHub's machines. The answers are saved as files of that run. Read them, fill in the table in #463, recommend one, change nothing without the owner's yes.
- **Pixal3D** (object from a picture, #195): built in as an optional download, but it has never finished an object with us. Whether it fits in 8 GB is unproven. It needs a machine with a graphics card.
- **Real picture of the new studio:** promised to the owner, not taken yet. Start the picture run ("Look") on `main`.

## 6. Characters: what went wrong
Bodies and clothes made by code on the MakeHuman base don't reach the owner's level, and more polish didn't help. The next try (#466): one character first, either sculpted by an artist under a licence that allows paid games, or made whole by an image-to-3D model from one strong concept picture on a real graphics card, then cleaned up, rigged and split into parts that can be edited. Compare it side by side with finished characters from top games before the owner sees it.

## 7. Nobody has tried yet
Windows with any of today's work, a real graphics card (speed is unmeasured everywhere), the sounds by ear, and the exported files in Unreal, Unity or Godot.

## 8. What I would do first
1. Done on Dec 25: #490 (more time for the browser tests on slow machines) is merged, `main` is green, and 0.5.1 published itself.
2. Done by Dec 27: #472, #487, #482 and #460 are merged, and #350 is closed. The package updates (#491) wait for #495. See `open-pull-requests.md`.
3. The finished branches of section 4: `ghost-ship`, `cut-parts` with `trunks`, `foothills`, `stone-path`, then smart exports and `export-plants`.
4. Install the newest version on a real Windows PC and write a ticket for everything that is slow or ugly.
5. "Any spell": let the local AI fill in the spell format (#430, #435), because today fixed rules read the words.
6. One character that is really good (#466), and the showcase place finished to the standard (#477).

Traps that cost us time: only one person merges at a time; join `main` once before you push, not after every merge; never push to a branch while its checks run; commits need a GitHub noreply address, and your own is right: `git config user.email "<id>+<login>@users.noreply.github.com"` in your clone, before the first commit (the checks reject any other address, also the one that Claude uses by itself, because commits are public); workflow actions must name a full commit.
