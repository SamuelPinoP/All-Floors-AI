# House rules

Rules for everyone who works in this repository, people and AI coding agents alike (Claude Code, Freebuff, Codex, Antigravity and any other). `CLAUDE.md` loads this file for Claude Code; other agents read it directly. If your tool has its own instructions file, make it point here instead of copying these rules.

## What we're building

A local-first AI studio that turns a chat message into a 3D world, and grows one milestone at a time into the owner's own game engine: terrain, buildings, props, characters, animation, voice, and characters that answer you out loud. "Add a modern building 10 feet tall with white walls" should put exactly that in the scene, editable.

It runs on the owner's PC (Windows 11, RTX 4070 Laptop with 8 GB of VRAM, 32 GB of RAM). Later it ships as a one-click download, also from [AI Multi](https://github.com/SamuelPinoP/AI-Multi-Task-Management). The code calls it Prompt2World and the repository All-Floors-AI; the owner picks one name in #6.

## Start here

- The work order is the [roadmap board](https://github.com/users/SamuelPinoP/projects/6): take the open issue with the lowest **Order** whose blockers are closed, or the issue the owner names. Each milestone has an epic (#1, #8, #20, …) listing its pieces in order. Check open PRs and branches first: another agent may already be on it.
- Before you set up, run or test anything, read [CONTRIBUTING.md](CONTRIBUTING.md).
- Before you write code, read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [Mistakes this repo already made](#mistakes-this-repo-already-made).
- Each fact has one home: rules here, how-to in CONTRIBUTING.md, design in `docs/`, plans and decisions in issues and PRs. Link to it instead of copying it, and keep no handoff, plan or notes files. GitHub wins over any copy.

## The three rules that never bend

1. **Zero cost.** Nothing may cost the owner money, now or later: no paid API, API key, cloud inference, hosted model, paid plan, trial or credits. Every model and tool is free, runs on this PC, and has a license that allows it, recorded in [docs/MODELS.md](docs/MODELS.md) before it's used. CI's *Local-only and zero-cost guard* fails a PR that adds a paid AI package, a paid API host or a server that listens beyond this PC. Cloud work waits for the owner's written go (#35).
2. **Always demoable.** At every commit, `main` installs with the documented steps, starts, and turns a prompt into a scene on a clean Windows 11 PC, with or without the local model. CI's smoke test proves it on every PR. Unfinished work stays on its branch or behind a setting that's off by default. Every milestone ends with a GitHub release, fresh screenshots and a short screen recording, so there is always something a recruiter can install, try and watch.
3. **Local and private.** Servers bind to `127.0.0.1`. Prompts, audio, images and projects never leave the machine.

## Rules

- Work the way a strong team would: tickets, reviewed pull requests and tests. The repository is public: never put secrets or personal data in it (keys, tokens, passwords, email addresses, or paths from your own machine).
- Ask the owner, in the issue, before a new dependency or model, a behaviour change nobody asked for, renaming anything, or deleting people's data.
- Never ask for a key, token or password, and never put one in a command, file, PR or issue. When work needs something only the owner can give (an account, a setting, a decision), say so in one line and carry on with what isn't blocked.
- Prove a bug with a failing test before fixing it. Fix causes; never weaken or skip a test to get green. When CI fails, fix the cause; never just rerun it. Don't poll CI.
- Be honest in the studio and in the docs. Label what is local-AI output, what is the deterministic fallback and what is a bundled sample, the way the app already does. Never call something complete, or quote a number (tests, timings, VRAM), that a run on the final commit didn't produce.

## Mistakes this repo already made

Found in the first review of the code Freebuff wrote for Milestones 0–2. Every agent reads this before writing code, and Freebuff reads it at the start of every session. When a review finds a new kind of mistake, add a line here in the same PR.

1. **Work landed outside GitHub.** Milestones 0–2 arrived as one 119-file commit with no history, and Milestone 3 sat uncommitted in the agent's private workspace on a `master` branch with no remote (#9). → Work in a clone of this repository, branch from `main`, commit in small steps, push, and open a PR. One issue per PR.
2. **The app forgot which process it owned.** A second Load model while the model was loading marked the app's own `llama-server` as external, so Unload and app exit left it running with ~6.5 GB of VRAM; a load timeout never stopped the process either (#3). → Track what you start. On every exit path (success, error, timeout, cancel), stop the processes and close the files you opened, and test those paths.
3. **Database connections never closed.** `with sqlite3.connect(...) as con:` commits but doesn't close (#4). → Close every connection you open, for example with `contextlib.closing`.
4. **Blocking work inside `async def`.** `nvidia-smi`, file reads and pure-Python terrain block every other request while they run (#12). → Run them with `asyncio.to_thread`.
5. **Dead code.** Identical `if` and `elif` branches, unused variables, `if x: pass` (#11). → Run `ruff check backend` before every commit and delete what nothing uses.
6. **Build output committed.** `*.tsbuildinfo` is in git (#11). → Never commit `dist/`, `*.tsbuildinfo`, `.runtime/`, `.venv/`, databases or logs.
7. **Docs ahead of the code.** Milestone reports said "Complete" before any CI or review existed. → A milestone is done when its issues are closed by merged PRs with green CI and the owner has tried the release.
8. **Two names.** The code says Prompt2World and the repository All-Floors-AI. → Don't add a third; the owner decides in #6.
9. **Two builders drifted.** The TypeScript viewport mesh and the Python OBJ export built different geometry under the same recipe name, faces pointed past the normal list, and tests checked only files and counts (#10). → Mirror the builders step for step, compare them in CI with `scripts/check_asset_parity.py`, and validate OBJ indices.

## Which agent does what

- `agent: freebuff` issues are small and fully specified. Any agent can take them, Freebuff included.
- `agent: strong model` issues need design judgement: the AI pipeline, processes and VRAM, security, architecture, reviews. A strong agent (Claude Code or similar) does them, or reviews the PR before the owner merges.
- `owner task` issues need the owner: a decision, a recording, a setting, a release.
- Whoever wrote a PR, it gets the same checks and the same template.

## Issues

Every issue is a ticket someone else could pick up without asking questions.

- **Templates:** open issues from a template in [`.github/ISSUE_TEMPLATE/`](.github/ISSUE_TEMPLATE): bug, feature, chore or epic. With `gh issue create`, use the same sections.
- **Title:** the problem or the outcome, in plain words.
- **Body:** Summary; Background with links to code (permalinks), PRs and issues; Acceptance criteria as a checklist someone can test; Out of scope and Open questions when they prevent a misunderstanding; Details with the estimate (S, M, L, XL), the cost (it must be None) and what it's blocked on. Bugs add steps to reproduce, and the expected and actual results.
- **Keep the requester's words.** When rewriting someone's issue, keep their text in a collapsed "Original request" block at the end.
- **Labels:** exactly one `type:` (bug, feature, chore, epic, docs); one or more `area:`; exactly one `priority:` (high, medium, low); one `agent:` label or `owner task`; `status: needs info` while it waits on a decision.
- **Order:** add every new issue to the [roadmap board](https://github.com/users/SamuelPinoP/projects/6) with an **Order** between the issues it comes between, to its milestone, and, when it's part of one, as a sub-issue of the epic. Record blockers with GitHub's "blocked by" link.
- **Size:** one issue fits in one PR. Bigger work is an epic whose pieces are sub-issues.
- **Owner:** every open issue is assigned to the owner (`SamuelPinoP`).
- **Closing:** a PR that finishes an issue says `Fixes #N`; one that does part of it says `Part of #N`. When closing by hand, start with a "Resolution" note naming the PRs and anything left undone, which gets its own issue. Close dropped work as "not planned".

## Pull requests

- Branch from `main`: `feature/<issue>-<slug>`, `fix/<issue>-<slug>` or `chore/<issue>-<slug>`. Never commit to `main` directly.
- Before you open a PR, look once at the last CI run on `main` (`gh run list --branch main --limit 1`). If it failed, your PR can fail the same way: fix the cause first.
- When an agent finishes an issue, it opens the pull request without being asked and marks it ready for review. It never merges a pull request or turns on auto-merge: merging is the owner's.
- Give the PR a title that says what changes for the user, in plain words.
- Fill in [`.github/pull_request_template.md`](.github/pull_request_template.md): **What & why** with `Fixes #N` or `Part of #N`; **Testing evidence** with the real numbers from [the checks](CONTRIBUTING.md#checks) on the final commit, never rounded or guessed, naming anything you didn't run and why; **Demo** with a screenshot or short clip for visible changes; **Cost and privacy**; and **QA** steps a person can follow, each with the action, the result to expect and what it proves, ticking the ones you did yourself.
- A new dependency or model is named with its license, download size, VRAM use and a link to the owner's OK.

## Keep sessions small

Every step resends the whole conversation, so the number of steps and their size are the cost.

- Send long output (tests, builds) to a file and read the summary and the failures.
- Search with `grep` before reading, and read big files by section: `Inspector.tsx`, `SceneView.ts`, `blockout.py` and `terrain.py` are long.
- Batch commands that don't depend on each other into one step.
- Write to the owner mid-session only when you're blocked on them, in one or two sentences. No narration between steps.
- One issue per session and per pull request.

## End of a session

An agent ends every session with a short summary for the owner:

- What changed, with the PR links.
- What's next on the board.
- **Still pending:** first what waits on the owner, then what waits on an agent, each in plain words the owner can act on without asking.
- Any command the owner must run, each in its own PowerShell block that starts by changing to the project folder.
- Last, the one question that waits on the owner, if there is one.

Anything that must outlast the session goes in an issue, a PR or these docs.
