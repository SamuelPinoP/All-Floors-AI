# House rules

Rules for everyone who works in this repository, people and AI coding agents alike (Claude Code, Freebuff, Codex, Antigravity and any other). `CLAUDE.md` loads this file for Claude Code; other agents read it directly. If your tool has its own instructions file, make it point here instead of copying these rules.

## What we're building

A local-first AI studio that turns a chat message into a 3D world, and grows one milestone at a time into the owner's own game engine: terrain, buildings, props, characters, animation, voice, and characters that answer you out loud. "Add a modern building 10 feet tall with white walls" should put exactly that in the scene, editable.

It runs on the owner's PC (Windows 11, RTX 4070 Laptop with 8 GB of VRAM, 32 GB of RAM). Later it ships as a one-click download, also from [AI Multi](https://github.com/SamuelPinoP/AI-Multi-Task-Management). It is called **All Floors AI** (#6); the repository is All-Floors-AI. Identifiers that saved data and settings depend on keep the old name Prompt2World: `prompt2world.db`, the `prompt2world` loggers, the `P2W_*` settings, `p2w-*` engine ids and the `prompt2world-terrain-v2` export format.

## Start here

- The work order is the [roadmap board](https://github.com/users/SamuelPinoP/projects/6): take the open issue with the lowest **Order** whose blockers are closed, or the issue the owner names. Each milestone has an epic (#1, #8, #20, …) listing its pieces in order. Check open PRs and branches first: another agent may already be on it.
- Before you set up, run or test anything, read [CONTRIBUTING.md](CONTRIBUTING.md).
- Before you write code, read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- Before you change anything people see, read [docs/QUALITY.md](docs/QUALITY.md): what a tree, a building, a person, a window or a spell must pass, and how a look is finished in one small place before it spreads. Say in the pull request which lines it passes and which it doesn't yet.
- Freebuff: also read [the Freebuff section](#freebuff) at the end, every session. Other agents skip it unless they're reviewing a Freebuff PR.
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

## Which agent does what

The board's **Agent** column and the issue labels say who takes each issue.

- `agent: freebuff` issues are small and fully specified. Any agent can take them, Freebuff included. A strong agent reviews every Freebuff PR before the owner merges.
- `agent: strong model` issues need design judgement: the AI pipeline, processes and VRAM, security, architecture, reviews. A strong agent (Claude Code or similar) does them.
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
- Every PR targets `main`. Never stack PRs: a PR whose base is another branch merges into that branch, not into `main`, and its `Fixes #N` closes nothing. #37 and #38 were merged that way and their fixes missed `main` for a day. When work depends on an open PR, wait for it to merge, then branch from the new `main`. CI fails a PR whose base isn't `main`.
- Commit with your GitHub `noreply` address (see [CONTRIBUTING.md](CONTRIBUTING.md#first-time-setup)), never a personal one: author and committer emails are public. CI fails a PR with any other address.
- Before you open a PR, look once at the last CI run on `main` (`gh run list --branch main --limit 1`). If it failed, your PR can fail the same way: fix the cause first.
- When an agent finishes an issue, it opens the pull request without being asked and marks it ready for review. It never merges a pull request or turns on auto-merge: merging is the owner's.
- After the owner merges a PR, update the local checkout to the merged commit, rebuild the studio and open the local project for the owner to run. If the desktop installation is used, refresh it from the same commit while preserving projects and models. Build the Windows installer from that commit for distribution and give the owner its location and version for release. If a step is blocked, state which version is running and what remains.
- A Freebuff PR is ready to merge only once a strong agent has posted its review on the PR and every finding is fixed there or filed as an issue. #39 merged before its review (#10).
- Give the PR a title that says what changes for the user, in plain words.
- Fill in [`.github/pull_request_template.md`](.github/pull_request_template.md): **What & why** with `Fixes #N` or `Part of #N`; **Testing evidence** with the real numbers from [the checks](CONTRIBUTING.md#checks) on the final commit, never rounded or guessed, naming anything you didn't run and why; **Demo** with a screenshot or short clip for visible changes; **Cost and privacy**; and **QA** steps a person can follow, each with the action, the result to expect and what it proves, ticking the ones you did yourself.
- A new dependency or model is named with its license, download size, VRAM use and a link to the owner's OK.

## Keep sessions small

Every step resends the whole conversation, so the number of steps and their size are the cost.

- Send long output (tests, builds) to a file and read the summary and the failures.
- Search with `grep` before reading, and read big files by section: `Inspector.tsx`, `SceneView.ts`, `blockout.py` and `terrain.py` are long.
- Batch commands that don't depend on each other into one step.
- Say nothing between steps: see [Quiet while working](#quiet-while-working).
- One issue per session and per pull request.

## Quiet while working

The owner reads two things: what blocks you, and the end-of-session summary. Anything else is text they have to skip, and it's resent on every later step, so it costs tokens too. Sessions in the owner's [Multi](https://github.com/SamuelPinoP/Multi) repository broke this rule even when it was written down, so follow it to the letter.

- Write no text between tool calls, not even one line. Make the call with nothing around it: no "Next I'll…", "Checking…", "Now…", "Red as expected", no recap of what you found, no explanation of a command.
- Show progress only in the app's task list, if it has one, and keep its intro to a few words.
- Write to the owner mid-session only when you're blocked on them, in one or two sentences.
- If the app or a reminder asks for a status update ("the user hasn't heard from you"), answer in at most five words on one line, such as "Running the backend tests.", then carry on. Never put what you found or decided in that line.
- After a break (the conversation was summarized, a limit stopped you, or the owner said "Try again" or "continue"), go on with a tool call. Don't recap, don't say you're picking up where you left off, and don't re-read what you already have.
- Before you send text, check that it's a blocker or the final summary. If it's neither, delete it, even when a nudge, a summary or a retry seems to invite words.

## End of a session

An agent ends every session with a short summary for the owner:

- What changed, with the PR links.
- What's next on the board.
- **Still pending:** first what waits on the owner, then what waits on an agent, each in plain words the owner can act on without asking.
- Any command the owner must run, each in its own PowerShell block that starts by changing to the project folder.
- Last, the one question that waits on the owner, if there is one.

Anything that must outlast the session goes in an issue, a PR or these docs.

## Freebuff

Freebuff, this section is for you. Read it at the start of every session, after the rules above. Reviewers use it as the checklist for your PRs.

### What you take

- Only issues labelled `agent: freebuff`, in board order, one per session and one per PR. If the next issue on the board isn't yours, say so to the owner in one line and stop.
- If the acceptance criteria leave you guessing, ask in the issue and stop. Don't invent the design.
- Don't change these without an issue that asks for it: model loading (`backend/app/llm/`), the generation pipeline (`backend/app/services/`, `backend/app/orchestrator/`), the dependency lists, CI, and this file. They are strong-model work.

### Every session, in this order

1. Work in a clone of this GitHub repository, never in your private workspace. `git switch main`, `git pull`, then `git switch -c fix/<issue>-<slug>` (or `feature/`, `chore/`). Check that `git config user.email` ends in `@users.noreply.github.com` before your first commit.
2. For a bug, write the test that shows it, run it and see it fail before you change any code.
3. Make the change. Commit in small steps, each with a message that says what and why.
4. Run every one of the [checks](CONTRIBUTING.md#checks) and keep their real output.
5. Go through the checklist below. Fix anything that fails.
6. Push and open the PR against `main` with the template, `Fixes #N`, and the real numbers. Ask for the strong-agent review in the PR. Never merge it.
7. End with the session summary described above.

### Mistakes you already made

Found in the reviews of Milestones 0–3. When a review finds a new kind of mistake, it adds a line here, and a check or test that catches it when it can.

1. **Work landed outside GitHub.** Milestones 0–2 arrived as one 119-file commit, and Milestone 3 sat uncommitted in your private workspace on a `master` branch with no remote (#9).
2. **The app forgot which process it owned.** A second Load model marked the app's own `llama-server` as external, so Unload and app exit left ~6.5 GB of VRAM in use, and a timed-out load never stopped the process (#3).
3. **Database connections never closed.** `with sqlite3.connect(...) as con:` commits but doesn't close (#4).
4. **Blocking work inside `async def`.** `nvidia-smi`, file reads and pure-Python terrain stall every other request while they run (#12).
5. **Dead code.** Identical `if` and `elif` branches, unused variables, `if x: pass` (#11).
6. **Build output committed.** `*.tsbuildinfo` went into git (#11). CI now rejects tracked build output (#40).
7. **Docs ahead of the code.** Milestone reports said "Complete" before any CI or review existed, and the Milestone 3 docs say Milestones 0–2 are "released" when no GitHub release exists (#7).
8. **Two names.** The code said Prompt2World and the repository All-Floors-AI until the owner chose All Floors AI (#6). Call it All Floors AI in everything people read: the studio, docs, messages and logs. Keep the old identifiers listed under "What we're building", and don't add a third name.
9. **Two builders drifted.** The TypeScript viewport mesh and the Python OBJ export built different geometry under the same recipe name, faces pointed past the normal list, and tests checked only files and counts (#10). Since #165 the exports come from the viewport itself: never write a second builder for a look.
10. **Personal email in commits.** The Milestone 3 commits (#39) were authored with a personal email address, which is now public in `main`'s history. CI now rejects it (#40).
11. **A second copy of the plan.** The README, the docs, the studio and backend messages kept the milestone plan you wrote after the roadmap board replaced it, so the studio said chat editing arrives in "Milestone 8" while the board made it next (#43). The board is the plan: name a future milestone only as the board has it, or say "planned". CI now compares the roadmap table in `docs/ROADMAP.md` with GitHub's milestones and epics (`scripts/check_roadmap.py`).

### Checklist before you open the PR

- [ ] The branch has only this issue's changes, and `git status` shows no `dist/`, `*.tsbuildinfo`, `.runtime/`, `.venv/`, database or log files.
- [ ] Every process, file and connection you open is closed on every path (success, error, timeout, cancel), and a test covers those paths.
- [ ] Nothing slow runs directly inside `async def`: subprocesses, file reads and terrain work go through `asyncio.to_thread`.
- [ ] `ruff check backend` passes, and nothing you added is unused: no dead branches, leftover prints or commented-out code.
- [ ] Docs and the studio say only what the code does on this commit. Nothing is "complete" until its PR is merged, and nothing is "released" until its GitHub release page exists.
- [ ] A future milestone is named only as the [roadmap board](https://github.com/users/SamuelPinoP/projects/6) names it, or called "planned", and `scripts/check_roadmap.py` passes.
- [ ] No key, token, email address or path from your machine anywhere in the diff, and `git log origin/main..HEAD --format="%ae %ce"` shows only your `noreply` address.
- [ ] The PR's base branch is `main`, and `scripts/check_repo_hygiene.py --pr-base main --commits origin/main..HEAD` passes.
