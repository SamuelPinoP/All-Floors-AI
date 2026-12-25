# All Floors AI: start here if you take over

Written on Dec 25, 2026. Everything you need is in this repository: the code on `main`, the unfinished work in branches that start with `handover/`, and the notes in this folder, which exists only on the branch `handover/start-here`. Read it from there and work on branches from `main`. Never merge this folder into `main`: the house rules keep no notes files there. The notes are claims to check, not orders. Where they disagree with the code or with GitHub, trust the code and GitHub.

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

**His alone to decide or do:** deleting the old branches (list in `old-branches.txt`), signing the installer (#174), changing the AI model, repository settings, anything that costs money.

## 3. Where everything is
- **Open pull requests, in order, with the next step of each:** `open-pull-requests.md`. Take them from top to bottom.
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
| `handover/steady-tests` | The browser tests get 90 seconds instead of 30 to find and press things on slow machines | **first of all**: `main` is red without it, and no version is published while `main` is red. One small change in `scripts/e2e_test.py` |
| `handover/sound-joined` | #472 (volumes, music, own sounds) joined with `main` after #488 and with `steady-tests` | 1,025 backend tests passed before the last join (which changed no backend code), 917 studio tests and the build after it. Push it onto #472's branch, see `open-pull-requests.md` |
| `handover/checks` | The package updates of #212 and #214: React 19 and three.js 0.188, with the world drawn before the Add panel's pictures (#366). Joined with `main` after #488 and with `steady-tests` | 880 studio tests and the build pass. Needs before and after pictures |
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

Open pull requests hold the rest: #472, #482, #460, #487 (#350 is already in `main` through #372, so it only needs closing).

## 5. Running or waiting outside the code
- **AI comparison** (#463): Qwen3-VL-8B (today's model), Qwen3.5-9B and Gemma 4 E4B answer the same 28 requests on GitHub's machines. The answers are saved as files of that run. Read them, fill in the table in #463, recommend one, change nothing without the owner's yes.
- **Pixal3D** (object from a picture, #195): built in as an optional download, but it has never finished an object with us. Whether it fits in 8 GB is unproven. It needs a machine with a graphics card.
- **Real picture of the new studio:** promised to the owner, not taken yet. Start the picture run ("Look") on `main`.

## 6. Characters: what went wrong
Bodies and clothes made by code on the MakeHuman base don't reach the owner's level, and more polish didn't help. The next try (#466): one character first, either sculpted by an artist under a licence that allows paid games, or made whole by an image-to-3D model from one strong concept picture on a real graphics card, then cleaned up, rigged and split into parts that can be edited. Compare it side by side with finished characters from top games before the owner sees it.

## 7. Nobody has tried yet
Windows with any of today's work, a real graphics card (speed is unmeasured everywhere), the sounds by ear, and the exported files in Unreal, Unity or Godot.

## 8. What I would do first
1. `handover/steady-tests` as a pull request of its own, merged when green. `main` (c4ac938) is red only because two browser tests ran out of time on a slow machine. When `main` turns green, the next version (0.5.1) publishes itself: check that it did, on the Releases page.
2. `open-pull-requests.md` from top to bottom: #472 (volumes), the package updates, #487, #482, #460.
3. The finished branches of section 4: `ghost-ship`, `cut-parts` with `trunks`, `foothills`, `stone-path`, then smart exports and `export-plants`.
4. Install the newest version on a real Windows PC and write a ticket for everything that is slow or ugly.
5. "Any spell": let the local AI fill in the spell format (#430, #435), because today fixed rules read the words.
6. One character that is really good (#466), and the showcase place finished to the standard (#477).

Traps that cost us time: only one person merges at a time; join `main` once before you push, not after every merge; never push to a branch while its checks run; commits need a GitHub noreply address, and your own is right: `git config user.email "<id>+<login>@users.noreply.github.com"` in your clone, before the first commit (the checks reject any other address, also the one that Claude uses by itself, because commits are public); workflow actions must name a full commit.
